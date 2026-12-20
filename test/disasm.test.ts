// The disassembler against a reference: test/fixtures/disasm holds small clang-built programs (f.c) and
// what llvm-objdump 19 printed for them (*.objdump). The first 32 instructions of each function must
// agree on address, length and text, after spelling differences of the two printers are evened out.
import { beforeAll, describe, expect, test } from 'bun:test';
import { decoderFrom } from '../src/client/disasm';
import type { Decode } from '../src/client/disasm';
import { findCode, findCodes, listingHtml, readListing } from '../src/view/disasm';

const DIR = 'test/fixtures/disasm/';
const WASM = 'wasm/target/wasm32-unknown-unknown/release/fa_disasm.wasm';
let dec: Decode;

beforeAll(async () => {
  const { instance } = await WebAssembly.instantiate(await Bun.file(WASM).arrayBuffer());
  dec = decoderFrom(instance);
});

const bytesOf = async (f: string) => new Uint8Array(await Bun.file(f).arrayBuffer());

/** Functions in an objdump listing: name to [address, text] lines. */
function objdump(txt: string) {
  const fns = new Map<string, [number, string][]>();
  let cur: [number, string][] | null = null;
  for (const line of txt.split('\n')) {
    const h = /^[0-9a-f]+ <(.+)>:$/.exec(line);
    if (h) fns.set(h[1]!, (cur = []));
    const m = /^\s*([0-9a-f]+):\s+(.*)$/.exec(line);
    if (m && cur) cur.push([parseInt(m[1]!, 16), m[2]!]);
  }
  return fns;
}

/** Evens out what differs only in spelling: comments and <symbol+off> after targets, spacing, aliases. */
const norm = (s: string) =>
  s
    .replace(/\s*(#|;|\/\/).*$/, '')
    .replace(/\s*<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^xchg ax, ax$/, 'nop') // 66 90: both are the two-byte no-op
    .replace(/^nop (word|dword) ptr .*$/, 'nop')
    .trim();

const CASES: [string, string[]][] = [
  ['x86_64.elf', ['mix', 'sum', 'start']],
  ['aarch64.elf', ['mix', 'sum', 'start']],
  ['x86_64.macho', ['_mix', '_sum', '_start']],
  ['arm64.macho', ['_mix', '_sum', '_start']],
  ['x64.exe', ['mix', 'sum']],
];

describe('disassembly matches llvm-objdump', () => {
  for (const [file, names] of CASES)
    test(file, async () => {
      const b = await bytesOf(DIR + file);
      const ref = objdump(await Bun.file(DIR + file + '.objdump').text());
      const c = findCode(b)!;
      expect(c).not.toBeNull();
      for (const name of names) {
        const fn = c.fns.find((f) => f.name === name && !f.entry)!;
        expect(fn, name).toBeDefined();
        const want = ref.get(name)!.slice(0, 32);
        const got = readListing(dec(c.arch, b.subarray(fn.o, fn.end), fn.addr, 256), fn).slice(0, want.length);
        // the listing stops at the return; objdump goes on into padding, so compare what both have
        expect(got.length).toBeGreaterThan(3);
        for (let i = 0; i < got.length; i++) {
          expect(got[i]!.addr.toString(16), `${name} #${i}`).toBe(want[i]![0].toString(16));
          expect(norm(got[i]!.text), `${name} @${want[i]![0].toString(16)}`).toBe(norm(want[i]![1]));
          if (i + 1 < want.length) expect(got[i]!.n).toBe(want[i + 1]![0] - want[i]![0]);
          // the byte range the line selects is where the instruction is in the file
          expect(got[i]!.o).toBe(fn.o + (got[i]!.addr - fn.addr));
        }
      }
    });
});

describe('code locations from the headers', () => {
  test('entry points', async () => {
    const entry = async (f: string) => findCode(await bytesOf(f))!.fns.find((x) => x.entry)!;
    expect((await entry(DIR + 'x86_64.elf')).name).toBe('start'); // ELF e_entry through PT_LOAD
    expect((await entry(DIR + 'arm64.macho')).name).toBe('_start'); // Mach-O LC_UNIXTHREAD pc
    expect((await entry(DIR + 'x64.exe')).addr).toBe(0x140001070); // PE AddressOfEntryPoint + ImageBase
    const mainEntry = await entry('samples/macho/hello.macho'); // Mach-O LC_MAIN
    expect(mainEntry.name).toBe('_main');
    const pe = await entry('samples/pe/hello.exe');
    expect([pe.o, pe.end]).toEqual([0x400, 0x410]); // ends at the section's virtual size, not its padding
  });

  test('a fat Mach-O file gives every decodable slice, at the slice\'s place in the file', async () => {
    const b = await bytesOf('samples/macho/presets/universal.o');
    const all = findCodes(b);
    expect(all.map((c) => [c.cpu, c.arch, c.fns.map((f) => f.name)])).toEqual([['x86', 'x86-32', ['_add']], ['x86-64', 'x86-64', ['_add']], ['ARM64', 'arm64', ['_add']]]);
    expect([all[0]!.fns[0]!.o, all[0]!.fns[0]!.end]).toEqual([488, 499]);
    for (const c of all) {
      const f = c.fns[0]!;
      const ins = readListing(dec(c.arch, b.subarray(f.o, f.end), f.addr, 256), f);
      expect(ins.at(-1)!.text, c.cpu).toMatch(/^ret/); // each slice decodes to its own return
    }
    const only64 = b.slice();
    only64[11] = 18; // the first record now says PowerPC
    only64[80 + 4] = 18; // and so does its slice
    expect(findCodes(only64).map((c) => c.arch)).toEqual(['x86-64', 'arm64']);
    expect(findCodes(await bytesOf('samples/class/Anatomy.class'))).toEqual([]);
    expect(findCodes(await bytesOf('samples/macho/hello.macho')).length).toBe(1);
  });

  test('PE exports name functions', async () => {
    const c = findCode(await bytesOf(DIR + 'x64.exe'))!;
    expect(c.fns.filter((f) => !f.entry).map((f) => f.name)).toEqual(['mix', 'sum']);
  });

  test('an ELF object file has no entry point (e_entry 0, .text at address 0)', async () => {
    // x86_64.o: clang --target=x86_64-linux-gnu -O1 -c f.c
    const c = findCode(await bytesOf(DIR + 'x86_64.o'))!;
    expect(c.fns.some((f) => f.entry)).toBe(false);
    expect(c.fns.map((f) => f.name)).toContain('mix');
  });

  test('a Mach-O load command of size 0 with a huge ncmds ends at once', () => {
    for (const cmd of [0, 0x19]) {
      const b = new Uint8Array(64);
      const v = new DataView(b.buffer);
      v.setUint32(0, 0xfeedfacf, true);
      v.setUint32(4, 0x01000007, true); // x86-64
      v.setUint32(16, 0xffffffff, true); // ncmds
      v.setUint32(32, cmd, true); // cmdsize stays 0
      const t0 = performance.now();
      findCode(b);
      expect(performance.now() - t0).toBeLessThan(100);
    }
  });

  test('other files have no code to show', async () => {
    expect(findCode(await bytesOf('samples/png/' + (await Array.fromAsync(new Bun.Glob('*.png').scan('samples/png')))[0]))).toBeNull();
    expect(findCode(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1]))).toBeNull(); // truncated header
    expect(findCode(new Uint8Array(0))).toBeNull();
  });
});

describe('listing', () => {
  test('stops at the return, an indirect jump or a trap; a jump inside the function goes on', async () => {
    const b = await bytesOf('samples/pe/hello.exe');
    const c = findCode(b)!;
    const ins = readListing(dec(c.arch, b.subarray(c.fns[0]!.o, c.fns[0]!.end), c.fns[0]!.addr, 256), c.fns[0]!);
    expect(ins.map((x) => x.text)).toEqual(['sub rsp, 0x28', 'mov ecx, 0x2a', 'call qword ptr [rip + 0xff1]', 'int3']);
    const fn = { name: 'f', addr: 0x1000, o: 0, end: 7 };
    // jmp +0 (to 0x1002, inside), then jmp rax
    expect(readListing(dec('x86-64', new Uint8Array([0xeb, 0x00, 0xff, 0xe0, 0x90, 0x90, 0x90]), 0x1000, 256), fn).length).toBe(2);
    // jmp to 0x2000: leaves the function
    expect(readListing(dec('x86-64', new Uint8Array([0xe9, 0xfb, 0x0f, 0x00, 0x00, 0x90, 0x90]), 0x1000, 256), fn).length).toBe(1);
    // x86-32 decodes too: push ebp; mov ebp, esp; ret
    const x32 = readListing(dec('x86-32', new Uint8Array([0x55, 0x89, 0xe5, 0xc3]), 0x1000, 256), { name: 'g', addr: 0x1000, o: 0, end: 4 });
    expect(x32.map((x) => x.text)).toEqual(['push ebp', 'mov ebp, esp', 'ret']);
  });

  test('rows carry their byte ranges, names and stop reason in both languages', async () => {
    const b = await bytesOf(DIR + 'arm64.macho');
    const c = findCode(b)!;
    const fn = c.fns[0]!;
    const ins = readListing(dec(c.arch, b.subarray(fn.o, fn.end), fn.addr, 256), fn);
    const en = listingHtml(c, ins, b, 'en');
    expect(en).toContain(`data-o="${fn.o}" data-n="4"`);
    expect(en).toContain('&lt;_mix&gt;');
    expect(en).toContain('Stopped at the return.');
    expect(listingHtml(c, ins, b, 'tr')).toContain('Dönüş komutunda durdu.');
  });

  test('a function decodes in well under 10 ms', async () => {
    const b = await bytesOf(DIR + 'x86_64.elf');
    const c = findCode(b)!;
    const t0 = performance.now();
    for (const fn of c.fns) readListing(dec(c.arch, b.subarray(fn.o, fn.end), fn.addr, 256), fn);
    expect((performance.now() - t0) / c.fns.length).toBeLessThan(10);
  });
});
