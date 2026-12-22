import { describe, expect, test } from 'bun:test';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import type { Builder } from '../../src/core/model';
import { elf } from '../../src/formats/elf';
import { parse as parseFile } from '../../src/formats';
import { macho } from '../../src/formats/macho';
import { diagnose } from '../../src/core/diagnose';
import { expectCoverage, field } from '../helpers';

const fixture = async (name: string) => new Uint8Array(await Bun.file(`test/fixtures/${name}`).arrayBuffer());
function parse(parser: (b: Uint8Array, B: Builder) => void, b: Uint8Array, lang: Lang = 'en') {
  const B = builder(translator(lang));
  parser(b, B);
  const { fields, groups, traits = [] } = B.done(b);
  return { fmt: '', err: '', fields, groups, traits };
}
const brief = (m: ReturnType<typeof parse>) => m.traits.map((x) => [x.kind, x.name, x.detail ?? '']);
const text = (b: Uint8Array, o: number, n: number) => new TextDecoder('latin1').decode(b.subarray(o, o + n));
const hex = (b: Uint8Array, o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).padStart(2, '0')).join('');

describe('ELF traits', () => {
  test('clang + LLD with DWARF: notes, interpreter, compiler strings, debug data', async () => {
    const b = await fixture('clang-debug.elf');
    const m = parse(elf, b);
    expectCoverage(m, b.length);
    expect(brief(m)).toEqual([
      ['debug', 'GNU build ID', '2323303bd02b606b'],
      ['compiler', 'clang', '20.1.8'],
      ['linker', 'LLD', '20.1.8'],
      ['debug', 'DWARF', '8 sections'],
      ['debug', 'Symbol table', 'not stripped'],
    ]);
    const [id, cc, ld, dwarf] = m.traits;
    expect(hex(b, id!.o, id!.n)).toBe('2323303bd02b606b');
    expect(text(b, cc!.o, cc!.n)).toBe('Homebrew clang version 20.1.8');
    expect(text(b, ld!.o, ld!.n)).toBe('Linker: Homebrew LLD 20.1.8');
    expect(field(m, '.debug_info')).toMatchObject({ o: dwarf!.o, n: dwarf!.n });
    expect(field(m, 'PT_INTERP')?.val).toBe('/lib64/ld-linux-x86-64.so.2');
    expect(field(m, 'ABI tag')?.val).toBe('Linux 2.0.0');
    expect(field(m, 'n_type')?.val).toBe('1 · NT_GNU_ABI_TAG');
    expect(field(m, 'Build ID')).toMatchObject({ o: id!.o, val: '2323303bd02b606b' });
    expect(m.groups.map((g) => g.name)).toContain('Note · GNU · NT_GNU_BUILD_ID');
  });

  test('a stripped binary says so, pointing at the section header table', async () => {
    const b = await fixture('clang-stripped.elf');
    const m = parse(elf, b);
    expectCoverage(m, b.length);
    expect(brief(m).map((x) => x[1])).toEqual(['GNU build ID', 'clang', 'LLD', 'Stripped']);
    expect(m.traits[3]).toMatchObject({ o: 1720, n: 19 * 64 });
  });

  test('a section named like a method every JavaScript object has still gives a model the page can receive', async () => {
    const b = await fixture('clang-stripped.elf');
    const o = new TextDecoder('latin1').decode(b).lastIndexOf('.comment\0');
    b.set(new TextEncoder().encode('toString'), o);
    const m = parseFile(b, 'en');
    expect(field(m, 'toString')?.desc).toBe('PROGBITS section.');
    expect(() => structuredClone(m)).not.toThrow();
  });

  test('rustc in a relocatable object', async () => {
    const b = await fixture('rust-lib.o');
    const m = parse(elf, b);
    expectCoverage(m, b.length);
    expect(brief(m)).toEqual([
      ['compiler', 'rustc', '1.90.0 (1159e78c4 2025-09-14)'],
      ['debug', 'Symbol table', 'not stripped'],
    ]);
  });

  test('a note owned by Go with type 4 is the Go build ID', async () => {
    const b = (await fixture('clang-debug.elf')).slice();
    b.set([0x47, 0x6f, 0, 0], 696); // owner "Go"
    new DataView(b.buffer).setUint32(692, 4, true); // type 4
    const m = parse(elf, b);
    expect(m.traits[0]).toMatchObject({ kind: 'debug', name: 'Go build ID', o: 700, n: 8 });
    expect(field(m, 'Go build ID')).toBeDefined();
  });

  // upx.elf: real UPX 5.3.1 -9 output of a static x86-64 program (clang --target=x86_64-linux-gnu -ffreestanding, a 24 000-byte
  // table and a raw exit syscall, linked with rust-lld -flavor gnu -static --build-id=none); 25 064 -> 4 208 byte
  test('real UPX ELF: l_info and PackHeader are mapped, segment bytes are not called appended data', async () => {
    const b = await fixture('upx.elf');
    const m = parse(elf, b);
    expectCoverage(m, b.length);
    expect(m.traits.find((x) => x.kind === 'packer')).toMatchObject({ name: 'UPX', detail: '5.31', o: 236, n: 4 });
    expect(field(m, 'UPX l_info')).toMatchObject({ o: 232, n: 12 });
    expect(field(m, 'UPX PackHeader')).toMatchObject({ o: b.length - 36, n: 36 });
    expect(field(m, 'LOAD #0')).toMatchObject({ o: 244 });
    const full = parseFile(b, 'en');
    expect((full.traits ?? []).filter((x) => x.kind === 'overlay')).toEqual([]);
  });

  test('real UPX ELF with every "UPX!" erased: the LOAD segment shape alone makes it likely packed', async () => {
    const b = (await fixture('upx.elf')).slice();
    for (let i = 0; i + 4 <= b.length; i++) if (text(b, i, 4) === 'UPX!') b.set([0, 0, 0, 0], i);
    const p = parse(elf, b).traits.find((x) => x.kind === 'packer')!;
    expect(p).toMatchObject({ name: 'Packed (likely)', o: 64 });
    expect(p.why).toContain('28487 byte of memory for 4096 byte');
  });

  test('UPX: "UPX!" in l_info right after the program headers is the evidence', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    const d = new DataView(b.buffer);
    const l = Number(d.getBigUint64(0x20, true)) + d.getUint16(0x38, true) * d.getUint16(0x36, true); // e_phoff + e_phnum * e_phentsize
    b.set([0x55, 0x50, 0x58, 0x21], l + 4); // l_magic after l_checksum
    const m = parse(elf, b);
    expect(m.traits.find((x) => x.kind === 'packer')).toMatchObject({ name: 'UPX', o: l + 4, n: 4 });
  });

  test('UPX: "UPX!" in the PackHeader at the end of the file is the evidence', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    b.set([0x55, 0x50, 0x58, 0x21], b.length - 36);
    expect(parse(elf, b).traits.find((x) => x.kind === 'packer')).toMatchObject({ name: 'UPX', o: b.length - 36 });
  });

  test('UPX: "UPX!" as a string elsewhere in a file with sections is not a finding', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    b.set([0x55, 0x50, 0x58, 0x21], 1600); // inside .shstrtab, like a string literal in .rodata
    expect(parse(elf, b).traits.find((x) => x.kind === 'packer')).toBeUndefined();
  });

  test('UPX: a loose "UPX!" with no section headers is only likely', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    const d = new DataView(b.buffer);
    d.setBigUint64(0x28, 0n, true); // e_shoff
    d.setUint16(0x3c, 0, true); // e_shnum
    b.set([0x55, 0x50, 0x58, 0x21], 1600);
    const p = parse(elf, b).traits.find((x) => x.kind === 'packer')!;
    expect(p).toMatchObject({ name: 'UPX (likely)', o: 1600, n: 4 });
    expect(p.why).toContain('Likely');
    expect(parse(elf, b, 'tr').traits.find((x) => x.kind === 'packer')!.name).toBe('UPX (olası)');
  });

  test('compiler strings in data sections are not compiler evidence', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    b.set(Uint8Array.from('GCC: (Fake) 1.2.3\0rustc version 9.9.9\0Linker: Fake LLD 99.0\0', (c) => c.charCodeAt(0)), 952); // .eh_frame
    expect(brief(parse(elf, b)).map((x) => x[1])).toEqual(['GNU build ID', 'clang', 'LLD', 'Stripped']);
    expect(parse(elf, b).traits.find((x) => x.name === 'LLD')).toMatchObject({ o: 1502, detail: '20.1.8' });
  });

  test('many overlapping sections are scanned once: a hostile file stays fast', () => {
    const SZ = 4 << 20;
    const N = 512;
    const b = new Uint8Array(SZ).fill(0x47); // 'G' starts "GCC: (", so every byte enters the compare loop
    const d = new DataView(b.buffer);
    b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
    b.fill(0, 8, 64);
    d.setUint16(16, 2, true);
    d.setUint16(18, 62, true);
    d.setUint32(20, 1, true);
    d.setBigUint64(40, 64n, true); // e_shoff
    d.setUint16(52, 64, true);
    d.setUint16(58, 64, true);
    d.setUint16(60, N, true);
    d.setUint16(62, 0, true); // e_shstrndx: section 0 names them all
    const names = 64 + N * 64;
    b.set(Uint8Array.from('\0.comment\0', (c) => c.charCodeAt(0)), names);
    for (let i = 0; i < N; i++) {
      const q = 64 + i * 64;
      b.fill(0, q, q + 64);
      d.setUint32(q, 1, true); // sh_name → ".comment"
      d.setUint32(q + 4, i ? 1 : 3, true); // PROGBITS, section 0 the STRTAB
      d.setBigUint64(q + 24, BigInt(i ? i : names), true);
      d.setBigUint64(q + 32, BigInt(i ? SZ - i : 10), true);
    }
    const t0 = performance.now();
    parse(elf, b);
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  test('no section headers and a LOAD segment far larger in memory than in the file: likely packed', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    const d = new DataView(b.buffer);
    d.setBigUint64(0x28, 0n, true); // e_shoff
    d.setUint16(0x3c, 0, true); // e_shnum
    const q = 0x40 + 2 * 56; // the first PT_LOAD
    expect(d.getUint32(q, true)).toBe(1);
    d.setBigUint64(q + 40, 0x100000n, true); // p_memsz
    const m = parse(elf, b);
    expectCoverage(m, b.length);
    expect(m.traits.find((x) => x.kind === 'packer')).toMatchObject({ name: 'Packed (likely)', o: q, n: 56 });
    expect(m.traits.find((x) => x.kind === 'packer')!.why).toContain('Likely');
    // with no sections the whole file is scanned, so the toolchain strings are still found, but only as likely
    const cc = m.traits.find((x) => x.name === 'clang')!;
    expect(cc.detail).toBe('20.1.8 (likely)');
    expect(cc.why).toStartWith('Likely');
  });

  test('no section headers and a large .bss in a data segment past the headers: not packed', async () => {
    // an sstripped static binary: the RW LOAD (.data + .bss) starts at 0x4a8 and reserves 32 KB for 0x118 byte
    const b = (await fixture('clang-stripped.elf')).slice();
    const d = new DataView(b.buffer);
    d.setBigUint64(0x28, 0n, true); // e_shoff
    d.setUint16(0x3c, 0, true); // e_shnum
    const q = 0x40 + 4 * 56; // the third PT_LOAD
    expect([d.getUint32(q, true), Number(d.getBigUint64(q + 8, true))]).toEqual([1, 0x4a8]);
    d.setBigUint64(q + 40, 0x800cn, true); // p_memsz
    expect(parse(elf, b).traits.find((x) => x.kind === 'packer')).toBeUndefined();
  });

  test('Turkish gives the same fields and evidence', async () => {
    const b = await fixture('clang-debug.elf');
    const en = parse(elf, b);
    const tr = parse(elf, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.traits.map((x) => [x.o, x.n])).toEqual(en.traits.map((x) => [x.o, x.n]));
    expect(tr.traits[4]!.name).toBe('Sembol tablosu');
  });

  test('truncations and mutations parse and stay covered', async () => {
    for (const name of ['clang-debug.elf', 'clang-stripped.elf', 'rust-lib.o']) {
      const b = await fixture(name);
      for (let n = 1; n < b.length; n += 37) expectCoverage(parse(elf, b.subarray(0, n)), n);
    }
  });
});

describe('Mach-O traits', () => {
  test('ad-hoc signature with entitlements: identifier, XML and DER keys, empty CMS', async () => {
    const b = await fixture('adhoc-entitlements.macho');
    const m = parse(macho, b);
    expectCoverage(m, b.length);
    expect(brief(m)).toEqual([
      ['linker', 'ld', '1230.1.0'],
      ['signature', 'Ad-hoc code signature', 'com.example.hello'],
    ]);
    const sig = m.traits[1]!;
    expect(m.fields.find((f) => f.o === sig.o)).toMatchObject({ name: 'flags', n: 4 });
    expect(hex(b, sig.o, 4)).toBe('00000002');
    expect(field(m, 'Entitlements (XML)')?.val).toBe('296 byte · com.apple.security.get-task-allow · com.apple.security.cs.allow-jit');
    expect(field(m, 'Entitlements (DER)')?.val).toBe('85 byte · com.apple.security.cs.allow-jit · com.apple.security.get-task-allow');
    expect(field(m, 'CMS signature data')).toBeUndefined();
    expect(text(b, m.traits[0]!.o, 4)).toBe('\x03\0\0\0');
  });

  test('a team ID and a non-ad-hoc CodeDirectory are reported without a validity claim', async () => {
    const b = (await fixture('adhoc-entitlements.macho')).slice();
    const d = new DataView(b.buffer);
    const cd = 16596;
    d.setUint32(cd + 12, 0, false); // flags: not ad-hoc
    d.setUint32(cd + 48, 0x58 + 4, false); // teamOffset: "example.hello" inside the identifier
    const m = parse(macho, b);
    expectCoverage(m, b.length);
    const sig = m.traits.find((x) => x.kind === 'signature')!;
    expect(sig.detail).toBe('com.example.hello · team example.hello');
    expect(sig.why).toContain('no CMS signature data');
  });

  test('Swift sections', async () => {
    const b = await fixture('swift.macho');
    const m = parse(macho, b);
    expectCoverage(m, b.length);
    expect(brief(m)).toEqual([
      ['linker', 'ld', '1230.1.0'],
      ['language', 'Swift', ''],
      ['signature', 'Ad-hoc code signature', 'swift.macho · linker-signed'],
    ]);
    expect(text(b, m.traits[1]!.o, 9)).toBe('__swift5_');
  });

  test('Objective-C sections', async () => {
    const b = await fixture('objc.macho');
    const m = parse(macho, b);
    expect(brief(m).map((x) => x[1])).toEqual(['ld', 'Objective-C', 'Ad-hoc code signature']);
    expect(text(b, m.traits[1]!.o, 7)).toBe('__objc_');
  });

  test('compiler and linker strings in __const and other data sections are not producer evidence', async () => {
    const b = (await fixture('swift.macho')).slice();
    const put = (s: string, o: number) => b.set(Uint8Array.from(s, (c) => c.charCodeAt(0)), o);
    put('rustc version 9.9.9 (fake)', 1824); // __const, 26 bytes
    put('Linker: Fake LLD 99.0\0GCC: (Fake) 1.2.3\0', 1868); // __unwind_info
    expect(brief(parse(macho, b)).map((x) => x[1])).toEqual(['ld', 'Swift', 'Ad-hoc code signature']);
  });

  test('truncations parse and stay covered', async () => {
    const b = await fixture('adhoc-entitlements.macho');
    for (let n = 16000; n < b.length; n += 13) expectCoverage(parse(macho, b.subarray(0, n)), n);
  });
});

type Sect = { name: string; type?: number; data?: Uint8Array | number[]; al?: number; o?: number };
/** A little-endian ELF file: the header, the program headers, each section's data in turn, .shstrtab, the section headers; `late` puts the last section at the end of the file. */
function mkelf({ c64 = true, type = 1, mach = 62, entry = 0n, segs = [], secs = [], late }: { c64?: boolean; type?: number; mach?: number; entry?: bigint; segs?: { type: number; f: number; o: number; va: bigint; fs: number; al: number }[]; secs?: Sect[]; late?: Sect }) {
  const [EH, PH, SH, A] = c64 ? [64, 56, 64, 8] : [52, 32, 40, 4];
  const all: Sect[] = [{ name: '', type: 0 }, ...secs, ...(late ? [late] : []), { name: '.shstrtab', type: 3 }];
  const names = all.map((x) => x.name).join('\0') + '\0';
  all.at(-1)!.data = Uint8Array.from(names, (c) => c.charCodeAt(0));
  let p = EH + segs.length * PH;
  const at = new Map<Sect, number>();
  for (const x of all) if (x !== late) at.set(x, (p = x.o ?? p)), (p += x.data?.length ?? 0);
  const shoff = Math.ceil(p / 8) * 8;
  if (late) at.set(late, shoff + all.length * SH);
  const b = new Uint8Array(shoff + all.length * SH + (late?.data?.length ?? 0));
  const d = new DataView(b.buffer);
  const word = (o: number, x: number | bigint) => (c64 ? d.setBigUint64(o, BigInt(x), true) : d.setUint32(o, Number(x), true));
  b.set([0x7f, 0x45, 0x4c, 0x46, c64 ? 2 : 1, 1, 1]);
  d.setUint16(16, type, true);
  d.setUint16(18, mach, true);
  d.setUint32(20, 1, true);
  word(24, entry);
  word(24 + A, segs.length ? EH : 0);
  word(24 + 2 * A, shoff);
  [EH, PH, segs.length, SH, all.length, all.length - 1].forEach((x, i) => d.setUint16(28 + 3 * A + i * 2, x, true));
  segs.forEach((g, i) => {
    const q = EH + i * PH;
    d.setUint32(q, g.type, true);
    d.setUint32(q + (c64 ? 4 : 24), g.f, true);
    const w = c64 ? q + 8 : q + 4;
    [g.o, g.va, g.va, g.fs, g.fs].forEach((x, k) => word(w + k * A, x));
    word(q + (c64 ? 48 : 28), g.al);
  });
  let nm = 0;
  all.forEach((x, i) => {
    const q = shoff + i * SH;
    d.setUint32(q, nm, true);
    d.setUint32(q + 4, x.type ?? 1, true);
    word(q + 8 + 2 * A, at.get(x)!);
    word(q + 8 + 3 * A, x.data?.length ?? 0);
    word(q + 16 + 4 * A, x.al ?? 1);
    if (x.data) b.set(x.data, at.get(x)!);
    nm += x.name.length + 1;
  });
  return b;
}
const verdict = (b: Uint8Array) => {
  const m = parseFile(b, 'en');
  expectCoverage(m, b.length);
  return diagnose(m, b, translator('en'));
};

describe('ELF as real tools write it', () => {
  // GNU property note: namesz 4, descsz 16, type 5, "GNU\0", then the descriptor at once
  const NOTE = [4, 0, 0, 0, 16, 0, 0, 0, 5, 0, 0, 0, 0x47, 0x4e, 0x55, 0, 2, 0, 0, 0xc0, 4, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0];

  test('a note in an 8-byte aligned section: the descriptor starts at the aligned end of header and name', () => {
    const note = { name: '.note.gnu.property', type: 7, al: 8, data: [...NOTE, ...NOTE] };
    for (const b of [mkelf({ secs: [note] }), mkelf({ late: note })]) {
      const m = parseFile(b, 'en');
      const o = m.fields.find((f) => f.name === 'n_namesz')!.o;
      expect(m.fields.filter((f) => f.name === 'Descriptor').map((f) => [f.o - o, f.n])).toEqual([[16, 16], [48, 16]]);
      expect(m.fields.some((f) => f.bad)).toBe(false);
      expect(verdict(b).status).toBe('healthy');
    }
  });

  test('more than 512 sections: every header and its contents are read', () => {
    const secs: Sect[] = Array.from({ length: 600 }, (_, i) => ({ name: '.text.f' + i, data: [0xc3] }));
    const b = mkelf({ secs: [...secs, { name: '.symtab', type: 2, al: 8, data: new Uint8Array(24) }] });
    const m = parseFile(b, 'en');
    expect(m.fields.filter((f) => f.name === 'sh_name').length).toBe(603);
    expect(m.traits!.map((x) => x.name)).toContain('Symbol table');
    expect(m.tour!.some((s) => s.say.includes('e_shstrndx is 602'))).toBe(true);
    expect(verdict(b).status).toBe('healthy');
  });

  test('65 535 headers over the same bytes stay fast', () => {
    const b = new Uint8Array(6 << 20).fill(1);
    b.set(mkelf({ secs: [{ name: '.a' }] }).subarray(0, 64));
    const d = new DataView(b.buffer);
    d.setBigUint64(40, 64n, true);
    d.setUint16(60, 0xffff, true);
    d.setUint16(62, 0, true);
    for (const type of [1, 3, 7]) {
      for (let i = 0; i < 0xffff; i++) {
        const q = 64 + i * 64;
        b.fill(0, q, q + 64);
        d.setUint32(q + 4, type, true);
        d.setBigUint64(q + 24, BigInt((4 << 20) + i * 4), true);
        d.setBigUint64(q + 32, 1n << 20n, true);
      }
      const t0 = performance.now();
      parse(elf, b);
      expect(performance.now() - t0).toBeLessThan(3000);
    }
  });

  test('trap instructions that fill the page after the code are padding', () => {
    for (const [c64, fill] of [[false, 0xcc], [false, 0xd4], [true, 0xcc]] as const) {
      const text = { type: 1, f: 5, o: 0, va: 0x1000n, fs: 0x180, al: 0x1000 };
      const data = { type: 1, f: 6, o: 0x380, va: 0x2380n, fs: 0x10, al: 0x1000 };
      const b = mkelf({ c64, type: 3, mach: c64 ? 62 : 3, segs: [text, data], secs: [{ name: '.text', o: 0x140, data: new Uint8Array(0x40).fill(0x90) }, { name: '.data', o: 0x380, data: new Uint8Array(16).fill(7) }] });
      b.fill(fill, 0x180, 0x380);
      expect(field(parseFile(b, 'en'), 'Trap padding')).toMatchObject({ o: 0x180, n: 0x200 });
      expect(verdict(b).status).toBe('healthy');
      b[0x200] = 1; // anything else in there is still reported
      expect(verdict(b).status).toBe('suspicious');
    }
  });

  test('section names: 256 characters, and a cut name says so', () => {
    const name = '.text.' + 'x'.repeat(74);
    const names = (n: string) => parseFile(mkelf({ secs: [{ name: n, data: [1] }] }), 'en').fields;
    expect(names(name).some((f) => f.val === '1 → ' + name)).toBe(true);
    expect(names('y'.repeat(256)).some((f) => f.name === 'y'.repeat(256))).toBe(true);
    expect(names('y'.repeat(300)).some((f) => f.name === 'y'.repeat(256) + '…')).toBe(true);
  });

  test('the gold version is given once in the finding', () => {
    const data = [4, 0, 0, 0, 9, 0, 0, 0, 4, 0, 0, 0, ...Uint8Array.from('GNU\0gold 1.12\0\0\0', (c) => c.charCodeAt(0))];
    const m = parseFile(mkelf({ secs: [{ name: '.note.gnu.gold-version', type: 7, al: 4, data }] }), 'en');
    expect(m.traits!.find((x) => x.name === 'gold')!.detail).toBe('1.12');
    expect(field(m, 'gold version')!.val).toBe('gold 1.12');
  });

  test('machines and section types of the gABI have names', () => {
    for (const [mach, name] of [[2, 'SPARC'], [22, 'S/390'], [43, 'SPARC V9'], [0x9026, 'Alpha']] as const)
      expect(field(parseFile(mkelf({ mach }), 'en'), 'e_machine')!.val).toBe(`${mach} · ${name}`);
    const types = [16, 17, 18, 0x6ffffffd];
    const m = parseFile(mkelf({ secs: types.map((type) => ({ name: '.s' + type, type, data: [1] })) }), 'en');
    expect(m.fields.filter((f) => f.name === 'sh_type').slice(1, 5).map((f) => f.val)).toEqual(['PREINIT_ARRAY', 'GROUP', 'SYMTAB_SHNDX', 'VERDEF']);
  });

  test('the tour keeps 64-bit addresses exact', () => {
    const va = 0xffffffff81000000n;
    const b = mkelf({ type: 2, entry: va + 0x123n, segs: [{ type: 1, f: 5, o: 0, va, fs: 0x200, al: 0x1000 }], secs: [{ name: '.text', o: 0x120, data: new Uint8Array(0xe0).fill(0xc3) }] });
    const step = parseFile(b, 'en').tour!.find((s) => s.say.includes('entry point'))!;
    expect(step.o).toBe(0x123);
    expect(step.say).toContain('0xFFFFFFFF81000123 − 0xFFFFFFFF81000000 + 0x0 = 0x123');
  });
});
