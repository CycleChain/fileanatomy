//! Disassembler module of File Anatomy, loaded only when someone opens the Disassembly panel.
//!
//! JavaScript copies code bytes into `buffer()` and calls `decode`, which writes one line per
//! instruction into `out_buffer()`:
//!
//! `<length> <flow> <target hex or -> <text>\n`
//!
//! `flow` is 0 for ordinary instructions, 1 for a return, 2 for an unconditional jump,
//! 3 for an indirect jump, 4 for bytes that are not a valid instruction (length then 1 for x86,
//! 4 for AArch64), 5 for a trap (int3, ud2, hlt, brk, udf), which ends code that does not return. `target` is the absolute address a direct branch or PC-relative operand
//! names. The code is only decoded, never run.
#![cfg_attr(not(test), no_std)]

extern crate alloc;

use alloc::string::String;
use core::fmt::Write;

#[cfg(all(not(test), target_arch = "wasm32"))]
#[global_allocator]
static ALLOC: dlmalloc::GlobalDlmalloc = dlmalloc::GlobalDlmalloc;

#[cfg(all(not(test), target_arch = "wasm32"))]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const IN: usize = 1 << 16;
const OUT: usize = 1 << 17;
static mut BUF: [u8; IN] = [0; IN];
static mut OUTB: [u8; OUT] = [0; OUT];

#[no_mangle]
pub extern "C" fn buffer() -> *mut u8 {
    core::ptr::addr_of_mut!(BUF) as *mut u8
}

#[no_mangle]
pub extern "C" fn out_buffer() -> *const u8 {
    core::ptr::addr_of!(OUTB) as *const u8
}

#[no_mangle]
pub extern "C" fn buffer_size() -> usize {
    IN
}

/// Decodes up to `max` instructions from the first `len` input bytes, the first at address `addr`.
/// `arch`: 0 = x86-64, 1 = x86-32, 2 = AArch64. Returns the number of output bytes.
#[no_mangle]
pub extern "C" fn decode(arch: u32, len: usize, addr: u64, max: u32) -> usize {
    let code = unsafe { core::slice::from_raw_parts(core::ptr::addr_of!(BUF) as *const u8, len.min(IN)) };
    let text = match arch {
        2 => arm(code, addr, max),
        _ => x86(code, addr, max, if arch == 1 { 32 } else { 64 }),
    };
    let n = text.len().min(OUT);
    unsafe { core::ptr::copy_nonoverlapping(text.as_ptr(), core::ptr::addr_of_mut!(OUTB) as *mut u8, n) };
    n
}

fn x86(code: &[u8], addr: u64, max: u32, bits: u32) -> String {
    use iced_x86::{Decoder, DecoderOptions, Formatter, Instruction, IntelFormatter, Mnemonic, OpKind};
    let mut d = Decoder::with_ip(bits, code, addr, DecoderOptions::NONE);
    let mut f = IntelFormatter::new();
    f.options_mut().set_space_after_operand_separator(true);
    f.options_mut().set_hex_prefix("0x");
    f.options_mut().set_hex_suffix("");
    f.options_mut().set_uppercase_hex(false);
    f.options_mut().set_branch_leading_zeros(false);
    f.options_mut().set_rip_relative_addresses(true);
    // closer to what common disassemblers print: sizes on memory operands, no "short", spaced address math
    f.options_mut().set_show_branch_size(false);
    f.options_mut().set_memory_size_options(iced_x86::MemorySizeOptions::Always);
    f.options_mut().set_space_between_memory_add_operators(true);
    f.options_mut().set_scale_before_index(true);
    f.options_mut().set_small_hex_numbers_in_decimal(false);
    f.options_mut().set_add_leading_zero_to_hex_numbers(false);
    let mut out = String::new();
    let mut ins = Instruction::default();
    let mut text = String::new();
    for _ in 0..max {
        if !d.can_decode() {
            break;
        }
        d.decode_out(&mut ins);
        text.clear();
        let near = (0..ins.op_count()).any(|i| matches!(ins.op_kind(i), OpKind::NearBranch16 | OpKind::NearBranch32 | OpKind::NearBranch64));
        // by mnemonic: the flow-control tables would add their own weight to the module
        let flow = if ins.is_invalid() {
            4
        } else {
            f.format(&ins, &mut text);
            match ins.mnemonic() {
                Mnemonic::Ret | Mnemonic::Retf | Mnemonic::Iret | Mnemonic::Iretd | Mnemonic::Iretq => 1,
                Mnemonic::Jmp if near => 2,
                Mnemonic::Jmp | Mnemonic::Jmpe => 3,
                Mnemonic::Int3 | Mnemonic::Ud2 | Mnemonic::Hlt => 5,
                _ => 0,
            }
        };
        let target = if flow == 4 {
            None
        } else if near {
            Some(ins.near_branch_target())
        } else if ins.is_ip_rel_memory_operand() {
            Some(ins.ip_rel_memory_address())
        } else {
            None
        };
        line(&mut out, ins.len(), flow, target, if flow == 4 { "(bad)" } else { &text });
    }
    out
}

fn arm(code: &[u8], addr: u64, max: u32) -> String {
    use yaxpeax_arch::{Decoder, U8Reader};
    use yaxpeax_arm::armv8::a64::{InstDecoder, Opcode, Operand};
    let d = InstDecoder::default();
    let mut out = String::new();
    let mut text = String::new();
    let mut o = 0usize;
    for _ in 0..max {
        if o + 4 > code.len() {
            break;
        }
        let pc = addr.wrapping_add(o as u64);
        let mut r = U8Reader::new(&code[o..o + 4]);
        text.clear();
        match d.decode(&mut r) {
            Ok(ins) => {
                let _ = write!(text, "{}", ins);
                let flow = match ins.opcode {
                    Opcode::RET | Opcode::RETAA | Opcode::RETAB | Opcode::ERET => 1,
                    Opcode::B => 2,
                    Opcode::BR | Opcode::BRAA | Opcode::BRAAZ | Opcode::BRAB | Opcode::BRABZ => 3,
                    Opcode::BRK | Opcode::UDF => 5,
                    _ => 0,
                };
                let target = ins.operands.iter().find_map(|op| match op {
                    // adrp names a 4 KB page: its offset counts from the page of the instruction
                    Operand::PCOffset(off) if ins.opcode == Opcode::ADRP => Some((pc & !0xfff).wrapping_add(*off as u64)),
                    Operand::PCOffset(off) => Some(pc.wrapping_add(*off as u64)),
                    _ => None,
                });
                line(&mut out, 4, flow, target, &text);
            }
            Err(_) => line(&mut out, 4, 4, None, "(bad)"),
        }
        o += 4;
    }
    out
}

fn line(out: &mut String, len: usize, flow: u8, target: Option<u64>, text: &str) {
    let _ = match target {
        Some(t) => write!(out, "{} {} {:x} {}\n", len, flow, t, text),
        None => write!(out, "{} {} - {}\n", len, flow, text),
    };
}
