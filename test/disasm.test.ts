// The disassembler against a reference: test/fixtures/disasm holds small clang-built programs (f.c) and
// what llvm-objdump 19 printed for them (*.objdump). The first 32 instructions of each function must
// agree on address, length and text, after spelling differences of the two printers are evened out.
import { beforeAll, describe, expect, test } from 'bun:test';
import { decoderFrom } from '../src/client/disasm';
import type { Decode } from '../src/client/disasm';
import { findCode, findCodes, fnOptions, listingHtml, readListing } from '../src/view/disasm';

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
  const fns = new Map<string, [bigint, string][]>();
  let cur: [bigint, string][] | null = null;
  for (const line of txt.split('\n')) {
    const h = /^[0-9a-f]+ <(.+)>:$/.exec(line);
    if (h) fns.set(h[1]!, (cur = []));
    const m = /^\s*([0-9a-f]+):\s+(.*)$/.exec(line);
    if (m && cur) cur.push([BigInt('0x' + m[1]!), m[2]!]);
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
          if (i + 1 < want.length) expect(got[i]!.n).toBe(Number(want[i + 1]![0] - want[i]![0]));
          // the byte range the line selects is where the instruction is in the file
          expect(got[i]!.o).toBe(fn.o + Number(got[i]!.addr - fn.addr));
        }
      }
    });
});

describe('code locations from the headers', () => {
  test('entry points', async () => {
    const entry = async (f: string) => findCode(await bytesOf(f))!.fns.find((x) => x.entry)!;
    expect((await entry(DIR + 'x86_64.elf')).name).toBe('start'); // ELF e_entry through PT_LOAD
    expect((await entry(DIR + 'arm64.macho')).name).toBe('_start'); // Mach-O LC_UNIXTHREAD pc
    expect((await entry(DIR + 'x64.exe')).addr).toBe(0x140001070n); // PE AddressOfEntryPoint + ImageBase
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
    // sections of an object file share addresses, so its jumps are named by file offset; those of a program by address
    expect(c.refs).toBeDefined();
    expect(findCode(await bytesOf('samples/elf/exit42.elf'))!.refs).toBeUndefined();
  });

  test('addresses above 2^53 stay exact', () => {
    const b = new Uint8Array(0x130);
    const v = new DataView(b.buffer);
    b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
    v.setUint16(18, 62, true);
    v.setBigUint64(24, 0xffffffff81000123n, true); // e_entry
    v.setBigUint64(32, 64n, true); // e_phoff
    v.setUint16(54, 56, true);
    v.setUint16(56, 1, true);
    v.setUint32(64, 1, true); // PT_LOAD
    v.setBigUint64(64 + 16, 0xffffffff81000000n, true); // p_vaddr
    v.setBigUint64(64 + 32, 0x130n, true); // p_filesz
    b.set([0x90, 0xeb, 0x00, 0xc3], 0x123); // nop; jmp to the ret; ret
    const c = findCode(b)!;
    expect(c.fns[0]).toMatchObject({ o: 0x123, addr: 0xffffffff81000123n });
    const ins = readListing(dec(c.arch, b.subarray(0x123, 0x130), c.fns[0]!.addr, 256), c.fns[0]!);
    expect(ins.map((x) => [x.o, x.addr])).toEqual([[0x123, 0xffffffff81000123n], [0x124, 0xffffffff81000124n], [0x126, 0xffffffff81000126n]]);
    expect(ins[1]!.target).toBe(0xffffffff81000126n);
    expect(fnOptions(c, 'en')).toContain('ffffffff81000123');
  });

  test('a function after thousands of debug symbols in a Mach-O file is found', () => {
    const N = 4001;
    const [text, syms] = [0x200, 0x210];
    const b = new Uint8Array(syms + (N + 1) * 16 + 4);
    const v = new DataView(b.buffer);
    [0xfeedfacf, 0x01000007, 3, 6, 2].forEach((x, i) => v.setUint32(i * 4, x, true));
    let q = 32;
    [0x19, 72 + 80].forEach((x, i) => v.setUint32(q + i * 4, x, true)); // LC_SEGMENT_64 with one section
    v.setUint32(q + 64, 1, true);
    q += 72;
    v.setBigUint64(q + 32, 0x1000n, true);
    v.setBigUint64(q + 40, 16n, true);
    v.setUint32(q + 48, text, true);
    v.setUint32(q + 64, 0x80000400, true);
    q += 80;
    [2, 24, syms, 0xffffffff, syms + (N + 1) * 16, 4].forEach((x, i) => v.setUint32(q + i * 4, x, true)); // nsyms also runs past the end
    for (let i = 0; i < N; i++) b[syms + i * 16 + 4] = 0x64;
    const f = syms + N * 16;
    b[f + 4] = 0x0f;
    b[f + 5] = 1;
    v.setBigUint64(f + 8, 0x1004n, true);
    b.set([0, 0x5f, 0x66, 0], f + 16);
    v.setUint32(f, 1, true);
    expect(findCode(b)!.fns).toEqual([{ name: '_f', addr: 0x1004n, o: text + 4, end: text + 16 }]);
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
    const fn = { name: 'f', addr: 0x1000n, o: 0, end: 7 };
    // jmp +0 (to 0x1002, inside), then jmp rax
    expect(readListing(dec('x86-64', new Uint8Array([0xeb, 0x00, 0xff, 0xe0, 0x90, 0x90, 0x90]), 0x1000n, 256), fn).length).toBe(2);
    // jmp to 0x2000: leaves the function
    expect(readListing(dec('x86-64', new Uint8Array([0xe9, 0xfb, 0x0f, 0x00, 0x00, 0x90, 0x90]), 0x1000n, 256), fn).length).toBe(1);
    // x86-32 decodes too: push ebp; mov ebp, esp; ret
    const x32 = readListing(dec('x86-32', new Uint8Array([0x55, 0x89, 0xe5, 0xc3]), 0x1000n, 256), { name: 'g', addr: 0x1000n, o: 0, end: 4 });
    expect(x32.map((x) => x.text)).toEqual(['push ebp', 'mov ebp, esp', 'ret']);
  });

  test('rows carry their byte ranges, names and stop reason in both languages', async () => {
    const b = await bytesOf(DIR + 'arm64.macho');
    const c = findCode(b)!;
    const fn = c.fns[0]!;
    const ins = readListing(dec(c.arch, b.subarray(fn.o, fn.end), fn.addr, 256), fn);
    const en = listingHtml(c, ins, b, 'en');
    // a narrow screen hides the byte column by class: the heading must go with its cells
    expect(en).toContain('<th scope=col class=db>Bytes</th>');
    expect(en).toContain('<td class=db>');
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
