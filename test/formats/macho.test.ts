import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { macho } from '../../src/formats/macho';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('Mach-O', () => {
  test('sample: header, load commands, sections, __LINKEDIT tables, code signature', async () => {
    const b = await load('hello.macho');
    const m = run(macho, b);
    expectCoverage(m, b.length);
    const groups = m.groups.map((g) => g.name);
    expect(groups.slice(0, 3)).toEqual(['Mach-O header', 'Load command #0 · LC_SEGMENT_64 __PAGEZERO', 'Load command #1 · LC_SEGMENT_64 __TEXT']);
    for (const g of ['Section header · __TEXT,__text', 'Load command #11 · LC_MAIN', 'Section · __TEXT,__cstring', 'Symbol table', 'String table', 'Code signature · CodeDirectory'])
      expect(groups).toContain(g);
    expect(field(m, 'cputype')?.val).toBe('0x100000C · ARM64');
    expect(field(m, 'filetype')?.val).toBe('0x2 · EXECUTE');
    expect(field(m, 'ncmds')?.val).toBe('16');
    expect(field(m, 'flags')?.val).toBe('0x200085 · NOUNDEFS | DYLDLINK | TWOLEVEL | PIE');
    expect(field(m, 'entryoff')?.val).toBe('0x378');
    expect(field(m, 'Path')?.val).toBe('/usr/lib/dyld');
    expect(field(m, 'Library')?.val).toBe('/usr/lib/libSystem.B.dylib');
    expect(field(m, 'platform')?.val).toBe('0x1 · macOS');
    expect(field(m, '__cstring')?.val).toBe('Hello from File Anatomy');
    expect(field(m, '__text')).toMatchObject({ o: 0x378, n: 20 });
    expect(m.fields.filter((f) => f.name === 'nlist_64').map((f) => f.val.split(' · ')[0])).toEqual(['_msg', '__mh_execute_header', '_main']);
    expect(field(m, 'SuperBlob magic')?.val).toBe('0xFADE0CC0 · CSMAGIC_EMBEDDED_SIGNATURE');
    expect(field(m, 'hashType')?.val).toBe('2 · SHA-256');
    expect(field(m, 'identifier')?.val).toBe('hello.macho');
    expect(field(m, 'Hash slots')?.n).toBe(5 * 32);
    // the rest is zero padding: header pad before __text and page alignment
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.fields.filter((f) => f.name === 'Padding').map((f) => f.n)).toEqual([32, 15364, 8]);
  });

  test('regression: entitlements and DER entitlements are named from cs_blobs.h', async () => {
    const b = (await load('hello.macho')).slice();
    const d = new DataView(b.buffer);
    d.setUint32(0x40dc, 7, false); // slot type
    d.setUint32(0x40e4, 0xfade7171, false); // blob magic
    const m = run(macho, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Slot type')?.val).toBe('0x7 · DER entitlements');
    expect(field(m, 'Blob magic')?.val).toBe('0xFADE7171 · Entitlements');
  });

  test('regression: section relocations and CodeDirectory 0x20500 fields are mapped', async () => {
    const b = (await load('hello.macho')).slice();
    const d = new DataView(b.buffer);
    d.setUint32(0xe8, 0x3fc, true); // __text reloff
    d.setUint32(0xec, 2, true); // __text nreloc
    d.setUint32(0x40ec, 0x20500, false); // CodeDirectory version
    d.setUint32(0x40f8, 0x60, false); // identOffset, leaving room for runtime + preEncryptOffset
    const m = run(macho, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Relocation entries')).toMatchObject({ o: 0x3fc, n: 16 });
    expect(field(m, 'runtime')).toMatchObject({ o: 0x40e4 + 88, n: 4 });
    expect(field(m, 'preEncryptOffset')).toMatchObject({ o: 0x40e4 + 92, n: 4 });
  });

  test('regression: a CodeDirectory too short for its version keeps the fields that fit', async () => {
    const b = (await load('hello.macho')).slice();
    new DataView(b.buffer).setUint32(0x40ec, 0x20500, false);
    const m = run(macho, b);
    expect(field(m, 'execSegFlags')?.val).toBe('0x1');
    expect(field(m, 'runtime')).toBeUndefined();
    expect(field(m, 'identifier')?.val).toBe('hello.macho');
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('hello.macho');
    const en = run(macho, b);
    const tr = run(macho, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Mach-O başlığı');
    expect(tr.groups[1]!.name).toBe('Yükleme komutu #0 · LC_SEGMENT_64 __PAGEZERO');
    expect(field(tr, 'Kütüphane')?.val).toBe('/usr/lib/libSystem.B.dylib');
    expect(field(tr, 'Dolgu')?.n).toBe(32);
  });

  test('every truncation parses and stays covered', async () => {
    const b = await load('hello.macho');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(macho, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('hello.macho');
    const head = b.subarray(0, 1024);
    // mutate the structured part, where the offsets and counts live
    for (const c of mutations(head, 300)) {
      const x = b.slice();
      x.set(c);
      expectCoverage(run(macho, x), x.length);
    }
    for (const c of mutations(b, 300)) expectCoverage(run(macho, c), c.length);
  });

  test('large inputs and huge declared counts stay fast', async () => {
    const s = await load('hello.macho');
    const big = new Uint8Array(20 << 20);
    big.set(s);
    const dv = new DataView(big.buffer);
    dv.setUint32(0x10, 0xffffffff, true); // ncmds
    dv.setUint32(0x214, 0x7fffffff, true); // nsyms
    dv.setUint32(0x40d8, 0xffffffff, false); // SuperBlob count
    const t0 = performance.now();
    const m = run(macho, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
  });

  test('32-bit executable: 28-byte header, 56-byte segments, 68-byte sections, 12-byte symbols', async () => {
    const b = await load('macho/presets/static-i386.macho');
    const m = parse(b);
    expect([m.fmt, m.err]).toEqual(['Mach-O', '']);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'magic')?.val).toBe('0xFEEDFACE · MH_MAGIC');
    expect(field(m, 'cputype')?.val).toBe('0x7 · x86');
    expect(field(m, 'reserved')).toBeUndefined();
    expect(m.groups.slice(0, 4).map((g) => [g.name, g.o, g.n])).toEqual([
      ['Mach-O header', 0, 28], ['Load command #0 · LC_SEGMENT __PAGEZERO', 28, 56], ['Load command #1 · LC_SEGMENT __TEXT', 84, 56], ['Section header · __TEXT,__text', 140, 68],
    ]);
    // as otool -l prints them
    expect(m.fields.filter((f) => f.name === 'vmaddr').map((f) => f.val)).toEqual(['0x0', '0x1000', '0x2000']);
    expect(field(m, 'addr')?.val).toBe('0x1F7D');
    expect(field(m, '__text')).toMatchObject({ o: 3965, n: 27 });
    const syms = m.fields.filter((f) => f.name === 'nlist');
    expect(syms.every((f) => f.n === 12)).toBe(true);
    expect(syms.map((f) => f.val)).toContain('_start · SECT · EXT · 0x1F87');
    expect(diagnose(m, b, translator('en')).status).toBe('healthy');
  });

  test('LC_DYSYMTAB: local and external relocations are mapped, and a file cut inside them is short', () => {
    // header, LC_ID_DYLIB-less dylib with one LC_DYSYMTAB, 2 external and 2 local relocation_info records
    const b = new Uint8Array(32 + 80 + 32);
    const v = new DataView(b.buffer);
    [0xfeedfacf, 0x01000007, 3, 6, 1, 80].forEach((x, i) => v.setUint32(i * 4, x, true));
    [0xb, 80].forEach((x, i) => v.setUint32(32 + i * 4, x, true));
    [112, 2, 128, 2].forEach((x, i) => v.setUint32(32 + 64 + i * 4, x, true));
    for (let i = 0; i < 4; i++) b.set([0, 0x10, 0, 0, 1, 0, 0, 6], 112 + i * 8);
    const m = parse(b);
    expectCoverage(m, b.length);
    const rel = m.fields.filter((f) => f.name === 'Relocation entries');
    expect(rel.map((f) => [f.o, f.n, m.groups[f.gi]!.name])).toEqual([[112, 16, 'Relocations · LC_DYSYMTAB · external'], [128, 16, 'Relocations · LC_DYSYMTAB · local']]);
    expect(rel[0]!.desc).toContain('dyld');
    expect(diagnose(m, b, translator('en')).status).toBe('healthy');
    const cut = b.subarray(0, 136);
    expect(diagnose(parse(cut), cut, translator('en')).status).toBe('broken');
  });

  test('a big-endian 32-bit header is read in its own byte order', () => {
    const b = new Uint8Array(84);
    const v = new DataView(b.buffer);
    [0xfeedface, 18, 0, 2, 1, 56, 1, 1, 56].forEach((x, i) => v.setUint32(i * 4, x));
    v.setUint32(52, 0x1000);
    const m = parse(b);
    expectCoverage(m, b.length);
    expect(field(m, 'cputype')?.val).toBe('0x12 · PowerPC');
    expect(field(m, 'vmaddr')?.val).toBe('0x1000');
    expect(m.short).toBeUndefined();
  });

  test('fat file: the records, then every slice with the fields of the thin file moved to its offset', async () => {
    const b = await load('macho/presets/universal.o');
    const m = parse(b);
    expect([m.fmt, m.err]).toEqual(['Mach-O', '']);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.slice(0, 4).map((g) => [g.name, g.o, g.n])).toEqual([['Fat header', 0, 8], ['Slice record #0 · x86', 8, 20], ['Slice record #1 · x86-64', 28, 20], ['Slice record #2 · ARM64', 48, 20]]);
    const at = m.fields.filter((f) => f.name === 'offset' && f.o < 68).map((f) => Number(f.val));
    const size = m.fields.filter((f) => f.name === 'size' && f.o < 68).map((f) => parseInt(f.val));
    expect(size).toEqual([520, 608, 512]);
    for (const [i, o] of at.entries()) {
      const s = parse(b.slice(o, o + size[i]!));
      const mine = m.fields.filter((f) => f.o >= o && f.o < o + size[i]!);
      expect(mine.map((f) => [f.o - o, f.n, f.name, f.val])).toEqual(s.fields.map((f) => [f.o, f.n, f.name, f.val]));
      expect(m.groups[mine[0]!.gi]!.name).toBe(['x86', 'x86-64', 'ARM64'][i] + ' · Mach-O header');
    }
    expect(diagnose(m, b, translator('en')).status).toBe('healthy');
    const tr = parse(b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(m.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[1]!.name).toBe('Dilim kaydı #0 · x86');
  });

  test('fat_arch_64 records, an ar slice, and a slice past the end or over another one', async () => {
    const thin = await load('macho/presets/object.o');
    const make = (recs: [number, number][], len: number) => {
      const b = new Uint8Array(len);
      const v = new DataView(b.buffer);
      v.setUint32(0, 0xcafebabf);
      v.setUint32(4, recs.length);
      recs.forEach(([o, n], i) => {
        v.setUint32(8 + i * 32, 0x0100000c);
        v.setBigUint64(16 + i * 32, BigInt(o));
        v.setBigUint64(24 + i * 32, BigInt(n));
      });
      b.set(thin, 0x100);
      return b;
    };
    const ok = make([[0x100, thin.length], [0x400, 0x40]], 0x440);
    ok.set(new TextEncoder().encode('!<arch>\n'), 0x400);
    const m = parse(ok);
    expectCoverage(m, ok.length);
    expect(field(m, 'magic')?.val).toBe('0xCAFEBABF · FAT_MAGIC_64');
    expect(field(m, 'Static library')).toMatchObject({ o: 0x400, n: 0x40 });
    expect(m.groups.some((g) => g.name === 'ARM64 · Symbol table')).toBe(true);
    const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en')).findings.filter((x) => x.level !== 'info').map((x) => [x.why, x.o]);
    expect(verdict(ok)).toEqual([]);
    expect(verdict(make([[0x100, thin.length + 1]], 0x100 + thin.length))).toContainEqual(['cut', 24]);
    expect(verdict(make([[0x100, thin.length], [0x180, 0x40]], 0x400))).toContainEqual(['value', 56]);
  });

  test('CA FE BA BE: a small count is a fat file, a version of 45 or more is a Java class', async () => {
    const head = (n: number) => new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, n, ...new Array(60).fill(0)]);
    expect([1, 44, 45, 65].map((n) => parse(head(n)).fmt)).toEqual(['Mach-O', 'Mach-O', 'Java class', 'Java class']);
    expect(parse(await load('Anatomy.class')).fmt).toBe('Java class');
  });

  test('truncated, mutated and hostile fat and 32-bit files parse, stay covered and stay fast', async () => {
    const fat = await load('macho/presets/universal.o');
    const i386 = await load('macho/presets/static-i386.macho');
    for (let n = 0; n <= fat.length; n++) expectCoverage(parse(fat.subarray(0, n)), n);
    for (const b of [fat, i386]) for (const c of mutations(b, 300)) expectCoverage(parse(c), c.length);
    for (const c of mutations(fat.subarray(0, 68), 300)) {
      const x = fat.slice();
      x.set(c);
      const m = parse(x);
      if (!m.raw) expect(m.err).toBe(''); // a mutated magic is another format
      expectCoverage(m, x.length);
    }
    // 44 records that all point at the same slice
    const b = new Uint8Array(8 << 20);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0xcafebabe);
    v.setUint32(4, 44);
    for (let i = 0; i < 44; i++) [7, 3, 0x1000, b.length - 0x1000, 12].forEach((x, k) => v.setUint32(8 + i * 20 + k * 4, x));
    b.set(i386, 0x1000);
    v.setUint32(0x1010, 0xffffffff, true); // ncmds
    const t0 = performance.now();
    expectCoverage(parse(b), b.length);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
