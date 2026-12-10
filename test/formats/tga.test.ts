import { describe, expect, test } from 'bun:test';
import { tga, tgaMatch } from '../../src/formats/tga';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** An uncompressed header with no footer. */
function raw(type: number, w: number, h: number, depth: number, cm = 0, cmLen = 0, cmBits = 0) {
  const pix = w * h * Math.ceil(depth / 8) + cmLen * Math.ceil(cmBits / 8);
  const b = new Uint8Array(18 + pix);
  const v = new DataView(b.buffer);
  b[1] = cm;
  b[2] = type;
  v.setUint16(5, cmLen, true);
  b[7] = cmBits;
  v.setUint16(12, w, true);
  v.setUint16(14, h, true);
  b[16] = depth;
  return b;
}

describe('tga', () => {
  test('sample: header, image ID, RLE packets, extension area, footer', async () => {
    const b = await load('tga/sample.tga');
    expect(tgaMatch(b)).toBe(true);
    const m = run(tga, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Image type')?.val).toBe('10 (true-colour, RLE)');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Height')?.val).toBe('4 px');
    expect(field(m, 'Image descriptor')?.val).toBe('0x20: 0 alpha bits, top to bottom');
    expect(field(m, 'Image ID')?.val).toBe('File Anatomy');
    expect(m.fields.filter((f) => f.name === 'RLE packet')).toHaveLength(8);
    expect(field(m, 'RLE packet')?.val).toBe('run of 8 × 1 pixel');
    expect(field(m, 'Date and time')?.val).toBe('2026-01-01 00:00:00');
    expect(field(m, 'Software ID')?.val).toBe('File Anatomy');
    expect(field(m, 'Extension area offset')?.val).toBe('0x47');
    expect(field(m, 'Signature')?.val).toBe('TRUEVISION-XFILE.');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Image ID', 'Pixel data', 'Extension area', 'Footer']);
  });

  test('uncompressed true-colour and colour-mapped files without a footer', () => {
    const a = raw(2, 3, 2, 24);
    expect(tgaMatch(a)).toBe(true);
    const m = run(tga, a);
    expectCoverage(m, a.length);
    expect(field(m, 'Pixels')?.n).toBe(18);
    const c = raw(1, 2, 2, 8, 1, 4, 24);
    expect(tgaMatch(c)).toBe(true);
    const mc = run(tga, c);
    expectCoverage(mc, c.length);
    expect(field(mc, 'Colour map')?.n).toBe(12);
    expect(field(mc, 'Pixels')?.n).toBe(4);
  });

  test('matcher rejects inconsistent headers and every other sample', async () => {
    expect(tgaMatch(raw(4, 2, 2, 24))).toBe(false); // unknown type
    expect(tgaMatch(raw(2, 0, 2, 24))).toBe(false); // zero width
    expect(tgaMatch(raw(2, 2, 2, 12))).toBe(false); // odd depth
    expect(tgaMatch(raw(2, 2, 2, 24, 1, 4, 24))).toBe(false); // palette on true-colour
    expect(tgaMatch(raw(2, 200, 200, 24).subarray(0, 100))).toBe(false); // too short for its pixels
    for (const f of FORMATS) {
      if (f.key === 'tga') continue;
      expect(tgaMatch(await load(f.sample))).toBe(false);
    }
  });

  test('a long RLE stream is capped and still covered', () => {
    const n = 5000;
    const b = new Uint8Array(18 + n * 4);
    const v = new DataView(b.buffer);
    b[2] = 10;
    v.setUint16(12, n, true);
    v.setUint16(14, 1, true);
    b[16] = 24;
    for (let i = 0; i < n; i++) b[18 + i * 4] = 0x80; // runs of one pixel
    const m = run(tga, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'RLE packet')).toHaveLength(2000);
    expect(field(m, 'More RLE packets')?.n).toBe(3000 * 4);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('tga/sample.tga');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(tga, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(tga, c), c.length);
  });
});
