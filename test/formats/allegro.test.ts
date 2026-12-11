import { describe, expect, test } from 'bun:test';
import { allegro, allegroMatch } from '../../src/formats/allegro';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const enc = (s: string) => new TextEncoder().encode(s);

describe('allegro', () => {
  test('sample: header, DATA object with a NAME property, 4×4 8-bit BMP object', async () => {
    const b = await load('allegro/sample.dat');
    expect(allegroMatch(b)).toBe(true);
    const m = run(allegro, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Object 1: NOTE (DATA)', 'Object 2: TILE (BMP )']);
    expect(field(m, 'Pack magic')?.val).toBe('slh. (not packed)');
    expect(field(m, 'Datafile magic')?.val).toBe('ALL.');
    expect(field(m, 'Object count')?.val).toBe('2');
    expect(field(m, 'Property type')?.val).toBe('NAME (object name)');
    expect(field(m, 'Property value')?.val).toBe('NOTE');
    expect(field(m, 'Object type')?.val).toBe('DATA (binary data)');
    expect(field(m, 'Compressed size')?.val).toBe('25 byte');
    expect(field(m, 'Uncompressed size')?.val).toBe('25 byte');
    expect(field(m, 'Object data')?.n).toBe(25);
    expect(field(m, 'Bit depth')?.val).toBe('8 bit');
    expect(field(m, 'Width')?.val).toBe('4 px');
    expect(field(m, 'Height')?.val).toBe('4 px');
    expect(field(m, 'Pixels')?.n).toBe(16);
    expect(m.short).toBeUndefined();
  });

  test('presets: LZSS-packed file, nested datafile, extra properties and a packed object', async () => {
    const p = await load('allegro/presets/packed.dat');
    expect(allegroMatch(p)).toBe(true);
    const mp = run(allegro, p);
    expectCoverage(mp, p.length);
    expect(field(mp, 'Pack magic')?.val).toBe('slh! (LZSS-packed)');
    expect(field(mp, 'Packed datafile')?.n).toBe(p.length - 4);

    const n = await load('allegro/presets/nested.dat');
    const mn = run(allegro, n);
    expectCoverage(mn, n.length);
    expect(mn.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(mn.groups.map((g) => g.name)).toEqual(['Header', 'Object 1: LEVEL1 (FILE)', 'Object 1.1: MAP (DATA)', 'Object 1.2: ICON (BMP )']);
    expect(field(mn, 'Object type')?.val).toBe('FILE (nested datafile)');
    // a FILE object's data is the object count and the objects, with no second "ALL."
    expect(mn.fields.filter((f) => f.name === 'Datafile magic')).toHaveLength(1);
    expect(mn.fields.filter((f) => f.name === 'Object count').map((f) => f.val)).toEqual(['1', '2']);

    const r = await load('allegro/presets/props.dat');
    const mr = run(allegro, r);
    expectCoverage(mr, r.length);
    expect(mr.fields.filter((f) => f.name === 'Property type').map((f) => f.val)).toEqual(['NAME (object name)', 'ORIG (original file)', 'DATE (modification date)', 'NAME (object name)']);
    expect(field(mr, 'Bit depth')?.val).toBe('32 bit with alpha (-32)');
    expect(mr.fields.find((f) => f.name === 'Uncompressed size' && f.val.includes('LZSS'))?.val).toBe('18 byte (LZSS-packed object)');
    expect(field(mr, 'Packed object data')?.n).toBe(21);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    for (const f of FORMATS) if (f.key !== 'allegro') expect(allegroMatch(await load(f.sample))).toBe(false);
    expect(allegroMatch(enc('slh.ALL.'))).toBe(true);
    expect(allegroMatch(enc('slh.XXXX'))).toBe(false);
    expect(allegroMatch(enc('slh!'))).toBe(false);
    expect(allegroMatch(enc('ALL.\0\0\0\0'))).toBe(false);
    expect(allegroMatch(enc('slh'))).toBe(false);
  });

  test('a count past the objects present marks the file short; trailing bytes are trailing', async () => {
    const b = (await load('allegro/sample.dat')).slice();
    b[11] = 3;
    const m = run(allegro, b);
    expectCoverage(m, b.length);
    expect(m.short).toBe(b.length);
    const t = new Uint8Array([...(await load('allegro/sample.dat')), 1, 2, 3]);
    const mt = run(allegro, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.tail).toBe(true);
  });

  test('Turkish run has the same offsets', async () => {
    const b = await load('allegro/presets/nested.dat');
    const en = run(allegro, b);
    const tr = run(allegro, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[0]?.name).toBe('Başlık');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['allegro/sample.dat', 'allegro/presets/nested.dat', 'allegro/presets/props.dat']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(allegro, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(allegro, c), c.length);
    }
  });
});
