import { describe, expect, test } from 'bun:test';
import { dune2pak, dune2pakMatch } from '../../src/formats/dune2pak';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A PAK of the given files; the table ends with 0, or with the file size when `sizeEnd`. */
function make(files: [string, number][], sizeEnd = false) {
  const tl = files.reduce((n, [s]) => n + 5 + s.length, 4);
  const size = files.reduce((n, [, z]) => n + z, tl);
  const b = new Uint8Array(size);
  const v = new DataView(b.buffer);
  let p = 0;
  let o = tl;
  for (const [s, z] of files) {
    v.setUint32(p, o, true);
    b.set(new TextEncoder().encode(s), p + 4);
    p += 5 + s.length;
    o += z;
  }
  v.setUint32(p, sizeEnd ? size : 0, true);
  return b;
}

describe('dune2pak', () => {
  test('sample: three entries, zero terminator, three files', async () => {
    const b = await load('dune2pak/sample.pak');
    expect(dune2pakMatch(b)).toBe(true);
    const m = run(dune2pak, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['File table', 'Files']);
    expect(field(m, 'File 1 offset')).toMatchObject({ o: 0, n: 4, val: '0x30 · 49 byte' });
    expect(field(m, 'File 1 name')).toMatchObject({ o: 4, n: 9, val: 'TEST.VOC' });
    expect(field(m, 'File 2 name')?.val).toBe('README.TXT');
    expect(field(m, 'File 3 offset')?.val).toBe('0x88 · 48 byte');
    expect(field(m, 'End of table')).toMatchObject({ o: 0x2c, n: 4, val: '0' });
    expect(field(m, 'TEST.VOC')).toMatchObject({ o: 0x30, n: 49, k: 'dat' });
    expect(field(m, 'README.TXT')).toMatchObject({ o: 0x61, n: 39 });
    expect(field(m, 'PALETTE.PAL')).toMatchObject({ o: 0x88, n: 48 });
    expect(m.short).toBeUndefined();
  });

  test('presets: single file, table ended by the file size', async () => {
    const s = run(dune2pak, await load('dune2pak/presets/single.pak'));
    expect(field(s, 'File 1 name')?.val).toBe('HELLO.TXT');
    expect(s.fields.filter((f) => /^File \d+ offset$/.test(f.name))).toHaveLength(1);
    const z = await load('dune2pak/presets/sizeend.pak');
    const m = run(dune2pak, z);
    expect(field(m, 'End of table')?.val).toBe('0x46 · file size');
    expect(field(m, 'ZERO.BIN')).toMatchObject({ o: 0x3e, n: 8 });
    for (const f of ['single', 'sizeend']) {
      const b = await load(`dune2pak/presets/${f}.pak`);
      expect(dune2pakMatch(b)).toBe(true);
      const x = run(dune2pak, b);
      expectCoverage(x, b.length);
      expect(x.fields.some((f) => f.k === 'gap')).toBe(false);
    }
  });

  test('bad entries: offset past the end, a name that is not 8.3, a cut table', () => {
    const b = make([['A.BIN', 4], ['B.BIN', 4]]);
    new DataView(b.buffer).setUint32(10, 0x9999, true);
    const m = run(dune2pak, b);
    expectCoverage(m, b.length);
    expect(field(m, 'File 2 offset')?.bad).toBe('eof');
    expect(m.short).toBe(b.length);
    const n = make([['TOOLONGNAME.BIN', 4]]);
    expect(dune2pakMatch(n)).toBe(false);
    expect(run(dune2pak, n).fields.find((f) => f.name === 'File 1 name')?.bad).toBe('value');
    const cut = run(dune2pak, b.subarray(0, 8));
    expectCoverage(cut, 8);
    expect(cut.short).toBe(8);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    expect(dune2pakMatch(make([['A.BIN', 4]]))).toBe(true);
    expect(dune2pakMatch(make([['A.BIN', 4]], true))).toBe(true);
    expect(dune2pakMatch(make([]))).toBe(false); // no entries
    const wrongFirst = make([['A.BIN', 4]]);
    wrongFirst[0]! += 1;
    expect(dune2pakMatch(wrongFirst)).toBe(false);
    const desc = make([['A.BIN', 4], ['B.BIN', 4]]);
    new DataView(desc.buffer).setUint32(10, 2, true);
    expect(dune2pakMatch(desc)).toBe(false); // offsets go down
    const lower = make([['a b.bin', 4]]);
    expect(dune2pakMatch(lower)).toBe(false); // space in the name
    expect(dune2pakMatch(new Uint8Array(3))).toBe(false);
    for (const f of FORMATS.filter((f) => f.key !== 'dune2pak')) expect(dune2pakMatch(await load(f.sample))).toBe(false);
  });

  test('Turkish run has the same offsets', async () => {
    const b = await load('dune2pak/sample.pak');
    const en = run(dune2pak, b);
    const tr = run(dune2pak, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Dosya tablosu', 'Dosyalar']);
    expect(tr.fields[0]!.name).toBe('Dosya 1 ofseti');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const s of ['dune2pak/sample.pak', 'dune2pak/presets/sizeend.pak']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(dune2pak, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(dune2pak, c), c.length);
    }
  });
});
