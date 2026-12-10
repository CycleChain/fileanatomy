import { describe, expect, test } from 'bun:test';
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
});
