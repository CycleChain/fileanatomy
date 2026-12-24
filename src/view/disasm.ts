// Disassembly panel: where the code of a PE, COFF, ELF or Mach-O file starts (entry point and named functions),
// read straight from the headers, and the listing the lazily loaded decoder returns, as HTML.
// Nothing here runs or emulates code: the bytes are only decoded, linearly, from one start address.
import { esc } from '../core/bytes';
import type { Lang } from '../core/i18n';
import { translator } from '../core/i18n';
import { elfCounts } from '../formats/elf';
import { cpuName } from '../formats/macho';

export type Arch = 'x86-64' | 'x86-32' | 'arm64';
/** The decoder's architecture number (see wasm/disasm/src/lib.rs). */
export const ARCH_ID: Record<Arch, number> = { 'x86-64': 0, 'x86-32': 1, arm64: 2 };

/** A place where code starts: its address, its file offset and the file offset where its bytes end. */
export interface Fn {
  name: string;
  /** A bigint: a double keeps steps of 2048 at the addresses of 64-bit kernels. */
  addr: bigint;
  o: number;
  end: number;
  /** The file's entry point rather than a symbol. */
  entry?: true;
}

export interface Code {
  fmt: 'pe' | 'coff' | 'elf' | 'macho';
  arch: Arch;
  fns: Fn[];
  /** The processor a slice of a fat Mach-O file is for. */
  cpu?: string;
  /** Only in an object file, where every section has addresses of its own: the symbol the linker writes into the code at a file offset (read for COFF, not for ELF). */
  refs?: (o: number) => string | undefined;
}

export interface Insn {
  /** File offset and length of the instruction's bytes. */
  o: number;
  n: number;
  addr: bigint;
  text: string;
  /** 0 ordinary (or a jump within the function), 1 return, 2 jump out of the function, 3 indirect jump, 4 not an instruction, 5 trap. */
  flow: number;
  target?: bigint;
}

/** Instructions decoded per function at most. */
export const MAX_INSNS = 256;
/** Functions listed at most; a stripped file has only its entry point. */
const MAX_FNS = 2000;

/** Code locations of every slice of a fat Mach-O file that can be decoded, or of the file itself; empty when there is none. */
export function findCodes(b: Uint8Array): Code[] {
  if (b.length >= 8 && b[0] === 0xca && b[1] === 0xfe && b[2] === 0xba && (b[3] === 0xbe || b[3] === 0xbf)) return fat(b);
  const c = findCode(b);
  return c ? [c] : [];
}

/** Code locations of an x86 or AArch64 PE, COFF, ELF or thin Mach-O file; null for anything else or malformed headers. */
export function findCode(b: Uint8Array): Code | null {
  try {
    if (b[0] === 0x4d && b[1] === 0x5a) return pe(b);
    if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return elf(b);
    const m = b.length >= 4 ? new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true) : 0;
    if (m === 0xfeedfacf || m === 0xfeedface) return macho(b, m === 0xfeedfacf);
    return coff(b, m === 0xffff0000);
  } catch {
    // a header points past the end of the file
  }
  return null;
}

/** Sorts, drops duplicates and ends each function where the next one starts (or its own size says). */
function finish(fmt: Code['fmt'], arch: Arch, entry: Fn | null, syms: (Fn & { size?: number })[], len: number): Code | null {
  const ok = (f: Fn) => f.o >= 0 && f.o < len && f.end > f.o;
  syms = syms.filter(ok).sort((a, z) => a.o - z.o || a.name.localeCompare(z.name));
  const out: Fn[] = [];
  for (let i = 0; i < syms.length; i++) {
    const s = syms[i]!;
    if (out.length && out[out.length - 1]!.o === s.o) continue;
    let end = Math.min(s.end, len);
    if (s.size) end = Math.min(end, s.o + s.size);
    else for (let j = i + 1; j < syms.length; j++) if (syms[j]!.o > s.o) { end = Math.min(end, syms[j]!.o); break; }
    out.push({ name: s.name, addr: s.addr, o: s.o, end });
    if (out.length >= MAX_FNS) break;
  }
  if (entry && ok(entry)) {
    const at = out.find((f) => f.o === entry.o);
    const next = out.find((f) => f.o > entry.o);
    out.unshift({ ...entry, name: at ? at.name : entry.name, end: at ? at.end : Math.min(entry.end, len, next ? next.o : len), entry: true });
  }
  return out.length ? { fmt, arch, fns: out } : null;
}

function cstr(b: Uint8Array, o: number, max = 256) {
  let s = '';
  for (let i = o; i < b.length && i < o + max && b[i]; i++) s += String.fromCharCode(b[i]!);
  return s;
}

function pe(b: Uint8Array): Code | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const h = v.getUint32(0x3c, true);
  if (v.getUint32(h, true) !== 0x4550) return null;
  const mach = v.getUint16(h + 4, true);
  const arch: Arch | null = mach === 0x8664 ? 'x86-64' : mach === 0x14c ? 'x86-32' : mach === 0xaa64 ? 'arm64' : null;
  if (!arch) return null;
  const nsec = v.getUint16(h + 6, true);
  const opt = h + 24;
  const plus = v.getUint16(opt, true) === 0x20b;
  const base = plus ? v.getBigUint64(opt + 24, true) : BigInt(v.getUint32(opt + 28, true));
  const secs: { va: number; vs: number; ptr: number; raw: number; exec: boolean }[] = [];
  for (let i = 0, s = opt + v.getUint16(h + 20, true); i < nsec; i++, s += 40)
    secs.push({ vs: v.getUint32(s + 8, true), va: v.getUint32(s + 12, true), raw: v.getUint32(s + 16, true), ptr: v.getUint32(s + 20, true), exec: !!(v.getUint32(s + 36, true) & 0x20000000) });
  const at = (rva: number, exec = false) => {
    const s = secs.find((x) => rva >= x.va && rva < x.va + Math.max(x.vs, x.raw) && (!exec || x.exec));
    if (!s || rva - s.va >= s.raw) return null;
    // the raw size is rounded up to the file alignment; past the virtual size is zero padding
    return { o: s.ptr + rva - s.va, end: s.ptr + (s.vs ? Math.min(s.vs, s.raw) : s.raw) };
  };
  const fn = (name: string, rva: number, exec = false): Fn | null => {
    const p = at(rva, exec);
    return p && { name, addr: base + BigInt(rva), ...p };
  };
  const syms: Fn[] = [];
  const nd = v.getUint32(opt + (plus ? 108 : 92), true);
  const dirs = opt + (plus ? 112 : 96);
  const ed = nd > 0 ? v.getUint32(dirs, true) : 0;
  const es = nd > 0 ? v.getUint32(dirs + 4, true) : 0;
  const e = ed ? at(ed) : null;
  if (e) {
    const nf = v.getUint32(e.o + 20, true);
    const nn = Math.min(v.getUint32(e.o + 24, true), MAX_FNS);
    const funcs = at(v.getUint32(e.o + 28, true));
    const names = at(v.getUint32(e.o + 32, true));
    const ords = at(v.getUint32(e.o + 36, true));
    for (let i = 0; funcs && names && ords && i < nn; i++) {
      const ord = v.getUint16(ords.o + i * 2, true);
      if (ord >= nf) continue;
      const rva = v.getUint32(funcs.o + ord * 4, true);
      if (rva >= ed && rva < ed + es) continue; // a forwarder names another DLL's function, not code here
      const n = at(v.getUint32(names.o + i * 4, true));
      const f = n && fn(cstr(b, n.o), rva, true);
      if (f) syms.push(f);
    }
  }
  const ep = v.getUint32(opt + 16, true);
  return finish('pe', arch, ep ? fn('entry', ep) : null, syms, b.length);
}

/** Relocations read for their names at most. */
const MAX_REFS = 200_000;

/** An object file for Windows; `big` when it starts like one with an extended header. */
function coff(b: Uint8Array, big: boolean): Code | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (big ? v.getUint16(4, true) < 2 || v.getUint32(12, true) !== 0xd1baa1c7 : v.getUint16(18, true) & 0x3042) return null;
  const mach = v.getUint16(big ? 6 : 0, true);
  const arch: Arch | null = mach === 0x8664 ? 'x86-64' : mach === 0x14c ? 'x86-32' : mach === 0xaa64 || mach === 0xa641 ? 'arm64' : null;
  if (!arch) return null;
  const [nsec, sp, ns] = big ? [v.getUint32(44, true), v.getUint32(48, true), v.getUint32(52, true)] : [v.getUint16(2, true), v.getUint32(8, true), v.getUint32(12, true)];
  const st = big ? 56 : 20 + v.getUint16(16, true);
  const each = big ? 20 : 18;
  const strs = sp + ns * each;
  if (!sp || st + nsec * 40 > b.length || strs > b.length) return null;
  const secs: { va: number; size: number; ptr: number; code: boolean }[] = [];
  for (let i = 0, s = st; i < nsec; i++, s += 40) {
    const ptr = v.getUint32(s + 20, true);
    secs.push({ va: v.getUint32(s + 12, true), size: v.getUint32(s + 16, true), ptr, code: !!ptr && !!(v.getUint32(s + 36, true) & 0x20) });
  }
  const name = (o: number) => (v.getUint32(o, true) ? cstr(b, o, 8) : cstr(b, strs + v.getUint32(o + 4, true)));
  const syms: Fn[] = [];
  for (let i = 0; i < ns && syms.length < MAX_FNS * 2; ) {
    const o = sp + i * each;
    const aux = b[o + each - 1]!;
    i += 1 + aux;
    const sec = secs[(big ? v.getInt32(o + 12, true) : v.getUint16(o + 12, true)) - 1];
    const cls = b[o + each - 2]!;
    const isFn = v.getUint16(o + each - 4, true) >> 4 === 2;
    const val = v.getUint32(o + 8, true);
    // assemblers do not mark functions; a static symbol with an auxiliary record is the section itself, one with “$” a label
    if (!sec?.code || val < sec.va || val - sec.va >= sec.size || (cls !== 2 && cls !== 3) || (!isFn && cls === 3 && (aux || b[o] === 0x24))) continue;
    syms.push({ name: name(o), addr: BigInt(val), o: sec.ptr + val - sec.va, end: sec.ptr + sec.size });
  }
  // place in the code → symbol record; a name is read when it is shown, as hundreds of thousands of long ones take seconds
  const refs = new Map<number, number>();
  for (let i = 0; i < nsec && refs.size < MAX_REFS; i++) {
    const sec = secs[i]!;
    if (!sec.code) continue;
    const rel = v.getUint32(st + i * 40 + 24, true);
    const n = v.getUint16(st + i * 40 + 32, true);
    // past 65,535 the real count is in the first record
    const over = n === 0xffff && v.getUint32(st + i * 40 + 36, true) & 0x1000000 ? v.getUint32(rel, true) : 0;
    for (let k = over ? 1 : 0; k < (over || n) && refs.size < MAX_REFS; k++) {
      const p = rel + k * 10;
      const sym = v.getUint32(p + 4, true);
      if (p + 10 > b.length || sym >= ns) break;
      refs.set(sec.ptr + v.getUint32(p, true) - sec.va, sp + sym * each);
    }
  }
  const c = finish('coff', arch, null, syms, b.length);
  return c && { ...c, refs: (o) => (refs.has(o) ? name(refs.get(o)!) : undefined) };
}

function elf(b: Uint8Array): Code | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = b[4] === 2;
  if (b[5] !== 1) return null; // big-endian: neither x86 nor the usual AArch64
  const mach = v.getUint16(18, true);
  const arch: Arch | null = mach === 62 ? 'x86-64' : mach === 3 ? 'x86-32' : mach === 183 ? 'arm64' : null;
  if (!arch) return null;
  const va = (o: number) => (w ? v.getBigUint64(o, true) : BigInt(v.getUint32(o, true)));
  const u = (o: number) => Number(va(o));
  const entry = va(24);
  const phoff = u(w ? 32 : 28);
  const shoff = u(w ? 40 : 32);
  const phes = v.getUint16(w ? 54 : 42, true);
  const shes = v.getUint16(w ? 58 : 46, true);
  const { phnum: phn, shnum: shn } = elfCounts(b);
  const secs = [];
  for (let i = 0; shoff && i < shn; i++) {
    const s = shoff + i * shes;
    secs.push({
      type: v.getUint32(s + 4, true),
      flags: u(s + 8),
      addr: va(w ? s + 16 : s + 12),
      off: u(w ? s + 24 : s + 16),
      size: u(w ? s + 32 : s + 20),
      link: v.getUint32(w ? s + 40 : s + 24, true),
    });
  }
  let ent: Fn | null = null;
  for (let i = 0; entry && i < phn; i++) {
    const p = phoff + i * phes;
    if (v.getUint32(p, true) !== 1) continue; // PT_LOAD
    const off = u(w ? p + 8 : p + 4);
    const at = va(w ? p + 16 : p + 8);
    const fs = u(w ? p + 32 : p + 16);
    if (entry >= at && entry < at + BigInt(fs)) ent = { name: 'entry', addr: entry, o: off + Number(entry - at), end: off + fs };
  }
  // a narrower end from the section that holds the entry point, when the file has section headers
  // e_entry 0 means no entry point (an object file), even though its .text also starts at address 0
  const es = entry ? secs.find((s) => s.type !== 8 && s.flags & 2 && entry >= s.addr && entry < s.addr + BigInt(s.size)) : undefined;
  if (es) ent = { name: 'entry', addr: entry, o: es.off + Number(entry - es.addr), end: es.off + es.size };
  const syms: (Fn & { size: number })[] = [];
  for (const st of secs) {
    if (st.type !== 2 && st.type !== 11) continue; // SYMTAB, DYNSYM
    const str = secs[st.link];
    if (!str) continue;
    const es = w ? 24 : 16;
    for (let o = st.off; o + es <= st.off + st.size && syms.length < MAX_FNS * 2; o += es) {
      const info = b[w ? o + 4 : o + 12]!;
      const shndx = v.getUint16(w ? o + 6 : o + 14, true);
      const sec = secs[shndx];
      if ((info & 0xf) !== 2 || !sec || shndx >= 0xff00 || !(sec.flags & 4) || sec.type === 8) continue; // STT_FUNC in an executable section
      const val = va(w ? o + 8 : o + 4);
      const size = u(w ? o + 16 : o + 8);
      // in an object file the value is an offset into the section; elsewhere an address
      const off = sec.off + Number(val - sec.addr);
      syms.push({ name: cstr(b, str.off + v.getUint32(o, true)), addr: val, o: off, end: sec.off + sec.size, size });
    }
  }
  const c = finish('elf', arch, ent, syms, b.length);
  return c && v.getUint16(16, true) === 1 ? { ...c, refs: () => undefined } : c;
}

function fat(b: Uint8Array): Code[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const wide = b[3] === 0xbf;
  const count = v.getUint32(4);
  const out: Code[] = [];
  if (count >= 45) return out; // a Java class file: its version, not a slice count
  for (let i = 0, q = 8; i < count && q + 20 <= b.length; i++, q += wide ? 32 : 20) {
    const o = wide ? Number(v.getBigUint64(q + 8)) : v.getUint32(q + 8);
    const n = wide ? Number(v.getBigUint64(q + 16)) : v.getUint32(q + 12);
    const c = findCode(b.subarray(o, o + n));
    if (c) out.push({ ...c, cpu: cpuName(v.getUint32(q), v.getUint32(q + 4)), fns: c.fns.map((f) => ({ ...f, o: f.o + o, end: f.end + o })) });
  }
  return out;
}

function macho(b: Uint8Array, w: boolean): Code | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const cpu = v.getUint32(4, true);
  const arch: Arch | null = cpu === 0x01000007 ? 'x86-64' : cpu === 7 ? 'x86-32' : cpu === 0x0100000c ? 'arm64' : null;
  if (!arch) return null;
  const ncmds = v.getUint32(16, true);
  const va = (o: number) => (w ? v.getBigUint64(o, true) : BigInt(v.getUint32(o, true)));
  const u = (o: number) => Number(va(o));
  const segs: { va: bigint; vs: number; off: number; fs: number; text: boolean }[] = [];
  const secs: { addr: bigint; size: number; off: number; code: boolean }[] = [];
  let mainOff: bigint | null = null;
  let pc: bigint | null = null;
  let symtab: number[] | null = null;
  for (let i = 0, c = w ? 32 : 28; i < ncmds; i++) {
    const cmd = v.getUint32(c, true);
    const size = v.getUint32(c + 4, true);
    if (size < 8 || c + size > b.length) break; // a command is at least 8 bytes and inside the file; cmdsize 0 would loop ncmds times
    if (cmd === 0x19 || cmd === 1) {
      segs.push({ va: va(c + 24), vs: u(w ? c + 32 : c + 28), off: u(w ? c + 40 : c + 32), fs: u(w ? c + 48 : c + 36), text: cstr(b, c + 8, 16) === '__TEXT' });
      const ns = v.getUint32(w ? c + 64 : c + 48, true);
      for (let j = 0, s = c + (w ? 72 : 56); j < ns; j++, s += w ? 80 : 68)
        secs.push({ addr: va(s + 32), size: u(w ? s + 40 : s + 36), off: v.getUint32(w ? s + 48 : s + 40, true), code: !!(v.getUint32(w ? s + 64 : s + 56, true) & 0x80000400) });
    } else if (cmd === 0x80000028) mainOff = v.getBigUint64(c + 8, true);
    else if (cmd === 5 || cmd === 4) {
      // LC_UNIXTHREAD / LC_THREAD: the start-up register state holds the first instruction's address
      const flavor = v.getUint32(c + 8, true);
      const st = c + 16;
      if (arch === 'x86-64' && flavor === 4) pc = v.getBigUint64(st + 16 * 8, true);
      else if (arch === 'arm64' && flavor === 6) pc = v.getBigUint64(st + 32 * 8, true);
      else if (arch === 'x86-32' && flavor === 1) pc = BigInt(v.getUint32(st + 10 * 4, true));
    } else if (cmd === 2) symtab = [v.getUint32(c + 8, true), v.getUint32(c + 12, true), v.getUint32(c + 16, true)];
    c += size;
  }
  const text = segs.find((s) => s.text);
  if (mainOff !== null && text) pc = text.va + mainOff;
  const fnAt = (name: string, addr: bigint): Fn | null => {
    const s = secs.find((x) => x.code && addr >= x.addr && addr < x.addr + BigInt(x.size));
    if (s) return { name, addr, o: s.off + Number(addr - s.addr), end: s.off + s.size };
    const g = segs.find((x) => addr >= x.va && addr < x.va + BigInt(x.fs));
    return g ? { name, addr, o: g.off + Number(addr - g.va), end: g.off + g.fs } : null;
  };
  const syms: Fn[] = [];
  if (symtab) {
    const [symoff, nsyms, stroff] = symtab as [number, number, number];
    const es = w ? 16 : 12;
    for (let i = 0; i < nsyms && syms.length < MAX_FNS * 2; i++) {
      const o = symoff + i * es;
      if (o + es > b.length) break;
      const type = b[o + 4]!;
      const sect = b[o + 5]!;
      if (type & 0xe0 || (type & 0x0e) !== 0x0e || !secs[sect - 1]?.code) continue; // debug entries; only symbols defined in a code section
      const sec = secs[sect - 1]!;
      const addr = va(o + 8);
      if (addr < sec.addr || addr >= sec.addr + BigInt(sec.size)) continue;
      syms.push({ name: cstr(b, stroff + v.getUint32(o, true)), addr, o: sec.off + Number(addr - sec.addr), end: sec.off + sec.size });
    }
  }
  return finish('macho', arch, pc !== null ? fnAt('entry', pc) : null, syms, b.length);
}

/** The symbol the linker puts into the instruction at [o, o + n), if any. */
const refIn = (refs: Code['refs'], o: number, n: number) => {
  let s: string | undefined;
  for (let i = o; refs && s === undefined && i < o + n; i++) s = refs(i);
  return s;
};

/** Reads the decoder's lines for `fn` and stops at a return, an indirect jump, bytes that are not an
 * instruction, or a jump that leaves the function; one the linker still has to fill in (`refs`) leaves it too. */
export function readListing(raw: string, fn: Fn, refs?: Code['refs']): Insn[] {
  const out: Insn[] = [];
  const last = fn.addr + BigInt(fn.end - fn.o);
  let addr = fn.addr;
  for (const line of raw.split('\n')) {
    const m = /^(\d+) (\d) (-|[0-9a-f]+) (.*)$/.exec(line);
    if (!m) continue;
    const n = Number(m[1]);
    const flow = Number(m[2]);
    const target = m[3] === '-' ? undefined : BigInt('0x' + m[3]!);
    // AArch64 PC-relative operands come relative ($+0x10); show the address they reach
    const text = target === undefined ? m[4]! : m[4]!.replace(/\$[+-]0x[0-9a-f]+/, '0x' + target.toString(16));
    const leaves = flow !== 2 || target === undefined || refIn(refs, fn.o + Number(addr - fn.addr), n) !== undefined || target < fn.addr || target >= last;
    // a jump that stays inside the function is followed by more of it, so it does not end the listing
    out.push({ o: fn.o + Number(addr - fn.addr), n, addr, text, flow: leaves ? flow : 0, target });
    addr += BigInt(n);
    if (out.length >= MAX_INSNS || (flow > 0 && leaves)) break;
  }
  return out;
}

const ah = (x: bigint) => x.toString(16).padStart(8, '0');

/** The function picker's options. */
export function fnOptions(c: Code, lang: Lang) {
  const t = translator(lang);
  return c.fns
    .map((f, i) => `<option value="${i}">${f.entry ? esc(t('Entry point', 'Giriş noktası') + (f.name !== 'entry' ? ' · ' + f.name : '')) : esc(f.name)} · ${ah(f.addr)}</option>`)
    .join('');
}

/** The listing rows; each carries its byte range for the hex view. */
export function listingHtml(c: Code, ins: Insn[], b: Uint8Array, lang: Lang) {
  const t = translator(lang);
  // in an object file functions of several sections share an address; what is not left to the linker stays in its own section
  const names = new Map<bigint | number, string>(c.fns.map((f) => [c.refs ? f.o : f.addr, f.name]));
  const named = (x: Insn) => (x.target === undefined ? undefined : names.get(c.refs ? x.o + Number(x.target - x.addr) : x.target));
  const rows = ins.map((x) => {
    const bytes = Array.from(b.subarray(x.o, Math.min(x.o + x.n, x.o + 8)), (y) => y.toString(16).padStart(2, '0')).join(' ') + (x.n > 8 ? ' …' : '');
    // the address in a place the linker still has to fill in is not the real one
    const to = refIn(c.refs, x.o, x.n) ?? named(x);
    const sym = to !== undefined ? ` <span class=dsym>&lt;${esc(to)}&gt;</span>` : '';
    const sp = x.text.indexOf(' ');
    const mn = sp < 0 ? x.text : x.text.slice(0, sp);
    const ops = sp < 0 ? '' : x.text.slice(sp + 1);
    return `<tr data-o="${x.o}" data-n="${x.n}" tabindex="-1"${x.flow === 4 ? ' class=dbad' : ''}><td class=da>${ah(x.addr)}</td><td class=db>${bytes}</td><td class=dm>${esc(mn)}</td><td class=dop>${esc(ops)}${sym}</td></tr>`;
  });
  const lastI = ins[ins.length - 1];
  const stops: Record<number, string> = {
    1: t('Stopped at the return.', 'Dönüş komutunda durdu.'),
    2: t('Stopped at a jump that leaves the function.', 'Fonksiyondan çıkan bir atlamada durdu.'),
    3: t('Stopped at an indirect jump: its target is known only when the code runs.', 'Dolaylı bir atlamada durdu: hedefi ancak kod çalışınca belli olur.'),
    4: t('Stopped at bytes that are not a valid instruction (data, or code for another mode).', 'Geçerli bir komut olmayan byte’larda durdu (veri ya da başka bir moda ait kod).'),
    5: t('Stopped at a trap instruction: code after a call that does not return, or padding.', 'Bir tuzak komutunda durdu: geri dönmeyen bir çağrıdan sonraki kod ya da dolgu.'),
  };
  const why = !lastI
    ? t('No bytes to decode here.', 'Burada çözülecek byte yok.')
    : (stops[lastI.flow] ??
      (ins.length >= MAX_INSNS ? t(`Stopped after ${MAX_INSNS} instructions.`, `${MAX_INSNS} komuttan sonra durdu.`) : t('Stopped at the end of the function’s bytes.', 'Fonksiyonun byte’larının sonunda durdu.')));
  return `<table class=dtab><caption class=vh>${t('Instructions. Arrow keys move between lines, Enter or Space selects a line\u2019s bytes in the hex view.', 'Komutlar. Ok tuşları satırlar arasında gezer, Enter ya da Boşluk satırın byte\u2019larını hex görünümünde seçer.')}</caption><thead><tr><th scope=col>${t('Address', 'Adres')}</th><th scope=col class=db>${t('Bytes', 'Byte’lar')}</th><th scope=col colspan=2>${t('Instruction', 'Komut')}</th></tr></thead><tbody>${rows.join('')}</tbody></table><p class=dnote>${esc(why)}</p>`;
}
