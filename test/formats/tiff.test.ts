import { describe, expect, test } from 'bun:test';
import { TAGS, jpeg } from '../../src/formats/jpeg';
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

  // CIPA DC-008-2016, section 4.6: the numbers below are the tag codes, types and special values of the standard's text
  test('values the Exif standard sets apart are named, and ordinary ones are not', () => {
    const ALL = 0xffffffff;
    const say = (tag: number, type: number, x: number[] | string, lang: 'en' | 'tr' = 'en') => {
      const w = type === 3 ? 2 : 4;
      const count = typeof x === 'string' ? x.length : type === 3 ? x.length : x.length / 2;
      const data = new Uint8Array(typeof x === 'string' ? x.length : x.length * w);
      if (typeof x === 'string') data.set(new TextEncoder().encode(x));
      else x.forEach((n, i) => (w === 2 ? new DataView(data.buffer).setUint16(i * 2, n) : new DataView(data.buffer).setUint32(i * 4, n)));
      const b = new Uint8Array(26 + data.length);
      const v = new DataView(b.buffer);
      b.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1]);
      v.setUint16(10, tag);
      v.setUint16(12, type);
      v.setUint32(14, count);
      if (data.length > 4) (v.setUint32(18, 26), b.set(data, 26));
      else b.set(data, 18);
      const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, b.length + 8, ...new TextEncoder().encode('Exif\0\0'), ...b, 0xff, 0xd9]);
      const [a, c] = [run(tiff, b, lang), run(jpeg, jpg, lang)].map((m) => m.fields.find((f) => f.name === TAGS[tag])?.val);
      expect(c).toBe(a!);
      return a;
    };
    expect(say(0x9206, 5, [ALL, 1])).toBe('4294967295/1 (infinity)');
    expect(say(0x9206, 5, [ALL, 1], 'tr')).toBe('4294967295/1 (sonsuz)');
    expect(say(0x9206, 5, [0, 1])).toBe('0/1 (unknown)');
    expect(say(0x9206, 5, [5, 2])).toBe('5/2');
    expect(say(0x9203, 10, [ALL, 100])).toBe('-1/100 (unknown)');
    expect(say(0x9203, 10, [0, 100])).toBe('0/100');
    expect(say(0xa432, 5, [24, 1, 70, 1, 0, 0, 0, 0])).toBe('24/1, 70/1, 0/0, 0/0 (0/0: F number unknown)');
    expect(say(0xa432, 5, [24, 1, 70, 1, 28, 10, 28, 10])).toBe('24/1, 70/1, 28/10, 28/10');
    for (const [tag, type] of [[0x9400, 10], [0x9401, 5], [0x9402, 5], [0x9403, 10], [0x9404, 5], [0x9405, 10]] as const) {
      expect(say(tag, type, [25, ALL])).toBe(type === 5 ? '25/4294967295 (unknown)' : '25/-1 (unknown)');
      expect(say(tag, type, [25, 1])).toBe('25/1');
    }
    expect(say(0xa404, 5, [0, 1])).toBe('0/1 (digital zoom not used)');
    for (const tag of [0x8830, 0x9207, 0x9208, 0xa405, 0xa40c]) expect([say(tag, 3, [0]), say(tag, 3, [2])]).toEqual(['0 (unknown)', '2']);
    expect([say(0x8827, 3, [65535]), say(0x8827, 3, [100])]).toEqual(['65535 (65535 or more)', '100']);
    expect(say(0x9003, 2, '    :  :     :  :  \0')).toBe('"    :  :     :  :  " (unknown)');
    expect(say(0x9003, 2, '1998:09:01 09:15:30\0')).toBe('1998:09:01 09:15:30');
    expect(say(0x9291, 2, '        \0')).toBe('"        " (unknown)');
    expect(say(0x010f, 2, '\0')).toBe('"" (unknown)');
    expect(say(0x010e, 2, '\0')).toBe(''); // the standard gives a blank title no meaning
  });
});
