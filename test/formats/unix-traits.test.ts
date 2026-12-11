import { describe, expect, test } from 'bun:test';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import type { Builder } from '../../src/core/model';
import { elf } from '../../src/formats/elf';
import { macho } from '../../src/formats/macho';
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

  test('UPX: the "UPX!" header is the evidence', async () => {
    const b = (await fixture('clang-stripped.elf')).slice();
    b.set([0x55, 0x50, 0x58, 0x21], 1600);
    const m = parse(elf, b);
    expect(m.traits.find((x) => x.kind === 'packer')).toMatchObject({ name: 'UPX', o: 1600, n: 4 });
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
    // with no sections the whole file is scanned, so the toolchain strings are still found
    expect(brief(m).map((x) => x[1])).toContain('clang');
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

  test('truncations parse and stay covered', async () => {
    const b = await fixture('adhoc-entitlements.macho');
    for (let n = 16000; n < b.length; n += 13) expectCoverage(parse(macho, b.subarray(0, n)), n);
  });
});
