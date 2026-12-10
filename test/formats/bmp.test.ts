import { describe, expect, test } from 'bun:test';
import { bmp } from '../../src/formats/bmp';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('BMP', () => {
  test('sample: file header, DIB header, palette, pixels', async () => {
    const b = await load('sample.bmp');
    const m = run(bmp, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['File header', 'DIB header', 'Pixel data']);
    expect(field(m, 'File size')?.val).toBe('94 byte');
    expect(field(m, 'Header size')?.val).toBe('40 · BITMAPINFOHEADER');
    expect(field(m, 'Width')?.val).toBe('5 px');
    expect(field(m, 'Height')?.val).toBe('3 px');
    expect(field(m, 'Bits per pixel')?.val).toBe('8');
    expect(field(m, 'Horizontal resolution')?.val).toBe('2835 px/m · 72 DPI');
    expect(field(m, 'Colour 2')?.val).toBe('#E04030');
    expect(field(m, 'Pixel array')?.val).toBe('24 byte · 3 rows × 8 byte');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.bmp');
    const en = run(bmp, b);
    const tr = run(bmp, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Dosya başlığı');
    expect(field(tr, 'Genişlik')?.val).toBe('5 px');
    expect(field(tr, 'Piksel dizisi')?.val).toBe('24 byte · 3 satır × 8 byte');
  });

  test('V5 header with top-down rows and an embedded profile', () => {
    const b = new Uint8Array(14 + 124 + 16 + 8);
    const v = new DataView(b.buffer);
    b.set([66, 77]);
    v.setUint32(2, b.length, true);
    v.setUint32(10, 14 + 124 + 8, true);
    v.setUint32(14, 124, true);
    v.setInt32(18, 2, true);
    v.setInt32(22, -2, true);
    v.setUint16(26, 1, true);
    v.setUint16(28, 32, true);
    v.setUint32(14 + 56, 0x4d424544, true);
    v.setUint32(14 + 112, 124, true);
    v.setUint32(14 + 116, 8, true);
    const m = run(bmp, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Height')?.val).toBe('-2 px · top-down');
    expect(field(m, 'Colour space')?.val).toBe('MBED');
    expect(field(m, 'ICC profile')?.o).toBe(138);
    expect(field(m, 'Pixel array')?.n).toBe(16);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('regression: bpp 0 (BI_PNG) has no colour table and keeps its pixel data', async () => {
    const b = (await load('sample.bmp')).slice();
    const v = new DataView(b.buffer);
    v.setUint16(28, 0, true);
    v.setUint32(30, 5, true);
    v.setUint32(46, 0, true);
    v.setUint32(10, 54, true);
    const m = run(bmp, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Colour 0')).toBeUndefined();
    expect(field(m, 'Pixel array')?.o).toBe(54);
    expect(field(m, 'Pixel array')?.n).toBe(24);
    expect(field(m, 'After pixel data')?.n).toBe(16);
  });

  test('regression: an oversized colour count stops at the pixel data offset', async () => {
    const b = (await load('sample.bmp')).slice();
    new DataView(b.buffer).setUint32(46, 300, true);
    const m = run(bmp, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Colour table')?.n).toBe(16);
    expect(field(m, 'Pixel array')?.o).toBe(70);
  });

  test('regression: a negative width does not lose the pixel data', async () => {
    const b = (await load('sample.bmp')).slice();
    new DataView(b.buffer).setInt32(18, -5, true);
    const m = run(bmp, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'After pixel data')?.o).toBe(70);
  });

  test('every truncation parses and stays covered', async () => {
    const b = await load('sample.bmp');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(bmp, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('sample.bmp');
    for (const c of mutations(b, 300)) expectCoverage(run(bmp, c), c.length);
  });

  test('20 MB image and a huge declared palette stay fast', async () => {
    const s = await load('sample.bmp');
    const b = new Uint8Array(20_000_000);
    b.set(s);
    const v = new DataView(b.buffer);
    v.setInt32(18, 5000, true);
    v.setInt32(22, 1000, true);
    v.setUint16(28, 32, true);
    v.setUint32(46, 0xffffffff, true);
    const t0 = performance.now();
    const m = run(bmp, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
  });
});
