import { describe, expect, test } from 'bun:test';
import { tiff, tiffMatch } from '../../src/formats/tiff';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';
import type { Model } from '../../src/core/model';

const clean = (m: Model, size: number) => {
  expectCoverage(m, size);
  expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
};

describe('tiff', () => {
  test('sample: header, IFD0, Exif and GPS IFDs, one strip', async () => {
    const b = await load('tiff/sample.tif');
    expect(tiffMatch(b)).toBe(true);
    const m = run(tiff, b);
    clean(m, b.length);
    expect(field(m, 'Byte order')?.val).toBe('II · little-endian');
    expect(field(m, 'TIFF magic')?.val).toBe('42');
    expect(field(m, 'IFD0 offset')?.val).toBe('0x8');
    expect(field(m, 'ImageWidth')?.val).toBe('8 px');
    expect(field(m, 'ImageLength')?.val).toBe('4 px');
    expect(field(m, 'BitsPerSample')?.val).toBe('8, 8, 8 bit');
    expect(field(m, 'Compression')?.val).toBe('1 · none');
    expect(field(m, 'PhotometricInterpretation')?.val).toBe('2 · RGB');
    expect(field(m, 'Software')?.val).toBe('File Anatomy');
    expect(field(m, 'ExifIFDPointer')?.val).toBe('0x104 · Exif IFD');
    expect(field(m, 'ExposureTime')?.val).toBe('1/125 (0.008 s)');
    expect(field(m, 'FNumber')?.val).toBe('14/5 (f/2.8)');
    expect(field(m, 'ColorSpace')?.val).toBe('1 · sRGB');
    expect(field(m, 'GPSVersionID')?.val).toBe('2, 3, 0, 0');
    expect(field(m, 'GPSMapDatum')?.val).toBe('WGS-84');
    const strips = m.fields.filter((f) => f.name === 'Strip');
    expect(strips.map((f) => [f.o, f.n])).toEqual([[0x190, 96]]);
    const P = 'Padding and unreferenced bytes';
    expect(m.groups.map((g) => g.name)).toEqual(['TIFF header', 'IFD0', P, P, 'Exif IFD', 'GPS IFD', P, 'IFD0 · pixel data']);
    // each hole is its own group, so a padding group never spans the IFDs between holes
    for (const g of m.groups.filter((g) => g.name === P)) expect(g.fs).toHaveLength(1);
    expect(m.short).toBeUndefined();
  });

  test('presets: big-endian, PackBits strips, two pages, a raw Exif blob', async () => {
    const be = await load('tiff/presets/bigendian.tif');
    expect(tiffMatch(be)).toBe(true);
    const mb = run(tiff, be);
    clean(mb, be.length);
    expect(field(mb, 'Byte order')?.val).toBe('MM · big-endian');
    expect(field(mb, 'BitsPerSample')?.val).toBe('16 bit');

    const st = await load('tiff/presets/strips.tif');
    const ms = run(tiff, st);
    clean(ms, st.length);
    expect(field(ms, 'Compression')?.val).toBe('32773 · PackBits');
    expect(ms.fields.filter((f) => f.name === 'Strip')).toHaveLength(4);

    const pg = await load('tiff/presets/pages.tif');
    const mp = run(tiff, pg);
    clean(mp, pg.length);
    expect(mp.groups.map((g) => g.name)).toContain('IFD1');
    expect(mp.fields.filter((f) => f.name === 'Strip')).toHaveLength(2);

    const ex = await load('tiff/presets/blob.exif');
    expect(tiffMatch(ex)).toBe(true);
    const me = run(tiff, ex);
    clean(me, ex.length);
    expect(field(me, 'Exif identifier')?.val).toBe('Exif\\0\\0');
    expect(field(me, 'Byte order')?.o).toBe(6);
    expect(field(me, 'ExifVersion')?.val).toBe('0232');
    expect(me.groups.map((g) => g.name)).toEqual(['Exif header', 'TIFF header', 'IFD0', 'Padding and unreferenced bytes', 'Exif IFD']);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const h = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    expect(tiffMatch(h('II*\0\x08\0\0\0'))).toBe(true);
    expect(tiffMatch(h('MM\0*\0\0\0\x08'))).toBe(true);
    expect(tiffMatch(h('II+\0\x08\0\0\0'))).toBe(false); // BigTIFF
    expect(tiffMatch(h('MM*\0\0\0\0\x08'))).toBe(false); // mixed byte order
    expect(tiffMatch(h('II*\0\x04\0\0\0'))).toBe(false); // IFD inside the header
    expect(tiffMatch(h('Exif\0\0MM\0*'))).toBe(false); // too short for the offset
    for (const f of FORMATS) {
      if (f.key === 'tiff') continue;
      expect(tiffMatch(await load(f.sample))).toBe(false);
    }
  });

  test('a cycle in the IFD chain ends, an offset past the end is marked', () => {
    // IFD0 at 8 with no entries whose next offset points back to itself
    const loop = Uint8Array.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 8, 0, 0, 0]);
    clean(run(tiff, loop), loop.length);
    const far = Uint8Array.from([0x49, 0x49, 42, 0, 0xff, 0, 0, 0, 1, 2]);
    const m = run(tiff, far);
    expectCoverage(m, far.length);
    expect(field(m, 'IFD0 offset')?.bad).toBe('eof');
    expect(m.short).toBe(far.length);
    // an Exif IFD pointer past the end is marked on its value
    const sub = Uint8Array.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x69, 0x87, 4, 0, 1, 0, 0, 0, 0xff, 0, 0, 0, 0, 0, 0, 0]);
    const ms = run(tiff, sub);
    expectCoverage(ms, sub.length);
    expect(field(ms, 'Value')?.bad).toBe('eof');
  });

  test('Turkish names keep the same offsets', async () => {
    const b = await load('tiff/sample.tif');
    const en = run(tiff, b);
    const tr = run(tiff, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toContain('TIFF başlığı');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['tiff/sample.tif', 'tiff/presets/strips.tif', 'tiff/presets/blob.exif']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(tiff, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(tiff, c), c.length);
    }
  });

  test('an inline NewSubfileType value names its bits', () => {
    const b = Uint8Array.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0xfe, 0, 4, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
    const m = run(tiff, b);
    clean(m, b.length);
    expect(field(m, 'Value')?.bits?.map((x) => x.name)).toEqual(['Reduced resolution', 'Page', 'Transparency mask']);
  });
});
