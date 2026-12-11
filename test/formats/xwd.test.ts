import { describe, expect, test } from 'bun:test';
import { xwd, xwdMatch } from '../../src/formats/xwd';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A 100-byte XWD 7 header (big-endian) with a 1-byte window name, `extra` bytes after it. */
function hdr(set: Record<number, number> = {}, extra = 0) {
  const b = new Uint8Array(101 + extra);
  const v = new DataView(b.buffer);
  // header size, version, ZPixmap, depth 8, 2×2, MSBFirst, unit 32, bit order, pad 32, 8 bpp, 4 bytes/line, PseudoColor
  const f = [101, 7, 2, 8, 2, 2, 0, 1, 32, 1, 32, 8, 4, 3, 0, 0, 0, 8, 0, 0, 2, 2, 0, 0, 0];
  for (const [i, x] of Object.entries(set)) f[Number(i)] = x;
  f.forEach((x, i) => v.setUint32(i * 4, x));
  return b;
}

describe('xwd', () => {
  test('sample: header, window name, colour map, scan lines', async () => {
    const b = await load('xwd/sample.xwd');
    expect(xwdMatch(b)).toBe(true);
    const m = run(xwd, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Window name', 'Colour map', 'Pixel data']);
    expect(field(m, 'Header size')?.val).toBe('113 byte');
    expect(field(m, 'Bits per RGB')?.val).toBe('8 bit'); // what X servers report; 16 would confuse it with the colour map intensities
    expect(field(m, 'File version')?.val).toBe('7');
    expect(field(m, 'Pixmap format')?.val).toBe('2 (ZPixmap)');
    expect(field(m, 'Depth')?.val).toBe('8 bit');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Height')?.val).toBe('4 px');
    expect(field(m, 'Byte order')?.val).toBe('1 (MSBFirst)');
    expect(field(m, 'Bytes per line')?.val).toBe('8 byte');
    expect(field(m, 'Visual class')?.val).toBe('3 (PseudoColor)');
    expect(field(m, 'Number of colours')?.val).toBe('4');
    expect(field(m, 'Window name')?.val).toBe('File Anatomy');
    expect(field(m, 'Colour 0')?.val).toBe('pixel 0: #FF0000');
    expect(field(m, 'Colour 3')?.val).toBe('pixel 3: #FFFFFF');
    const flags = field(m, 'Flags');
    expect(flags?.n).toBe(1);
    expect(flags?.bits?.map((x) => x.name)).toEqual(['DoRed', 'DoGreen', 'DoBlue']);
    expect(m.fields.filter((f) => f.name === 'Scan line')).toHaveLength(4);
    expect(field(m, 'Scan line')?.o).toBe(113 + 48);
  });

  test('presets: true colour, XYBitmap and XYPixmap planes', async () => {
    const tc = await load('xwd/presets/truecolor.xwd');
    const a = run(xwd, tc);
    expectCoverage(a, tc.length);
    expect(field(a, 'Visual class')?.val).toBe('4 (TrueColor)');
    expect(field(a, 'Red mask')?.val).toBe('0xFF0000');
    expect(field(a, 'Byte order')?.val).toBe('0 (LSBFirst)');
    expect(a.groups.map((g) => g.name)).toEqual(['Header', 'Window name', 'Pixel data']);
    const bm = await load('xwd/presets/bitmap.xwd');
    const c = run(xwd, bm);
    expectCoverage(c, bm.length);
    expect(field(c, 'Pixmap format')?.val).toBe('0 (XYBitmap)');
    expect(c.fields.filter((f) => f.name === 'Scan line')).toHaveLength(4);
    const pl = await load('xwd/presets/planes.xwd');
    const d = run(xwd, pl);
    expectCoverage(d, pl.length);
    expect(d.fields.filter((f) => f.name === 'Bit plane')).toHaveLength(2);
    expect(field(d, 'Bit plane')?.n).toBe(8);
    for (const x of [a, c, d]) expect(x.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a little-endian header and appended bytes', () => {
    const b = hdr({}, 8 + 3);
    const v = new DataView(b.buffer);
    for (let i = 0; i < 25; i++) v.setUint32(i * 4, v.getUint32(i * 4), true);
    expect(xwdMatch(b)).toBe(true);
    const m = run(xwd, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Width')?.val).toBe('2 px');
    expect(m.fields.filter((f) => f.name === 'Scan line')).toHaveLength(2);
    expect(m.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    expect(xwdMatch(hdr({}, 8))).toBe(true);
    expect(xwdMatch(hdr({ 1: 6 }, 8))).toBe(false); // X10 dump
    expect(xwdMatch(hdr({ 0: 40 }, 8))).toBe(false); // header too small
    expect(xwdMatch(hdr({ 2: 3 }, 8))).toBe(false); // pixmap format
    expect(xwdMatch(hdr({ 4: 0 }, 8))).toBe(false); // zero width
    expect(xwdMatch(hdr({ 13: 6 }, 8))).toBe(false); // visual class
    expect(xwdMatch(hdr({ 11: 12 }, 8))).toBe(false); // bits per pixel
    expect(xwdMatch(new Uint8Array(50))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'xwd') continue;
      expect(xwdMatch(await load(f.sample))).toBe(false);
    }
  });

  test('huge counts are clamped to the file', () => {
    const b = hdr({ 0: 0xffffffff, 19: 0xffffffff, 5: 0xffffffff }, 64);
    const m = run(xwd, b);
    expectCoverage(m, b.length);
    const many = hdr({ 5: 5000, 12: 1, 4: 1, 11: 8 }, 5000);
    const n = run(xwd, many);
    expectCoverage(n, many.length);
    expect(n.fields.filter((f) => f.name === 'Scan line')).toHaveLength(2000);
    expect(field(n, 'More scan lines')?.n).toBe(3000);
  });

  test('Turkish run keeps the same offsets', async () => {
    const b = await load('xwd/sample.xwd');
    const en = run(xwd, b);
    const tr = run(xwd, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Başlık', 'Pencere adı', 'Palet', 'Piksel verisi']);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('xwd/sample.xwd');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(xwd, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(xwd, c), c.length);
  });
});
