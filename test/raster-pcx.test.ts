import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from '../src/formats';
import { colourAt, pixelAt, pixelBytes } from '../src/core/raster';

const hex = (c: number[] | null) => (c ? c.map((v) => v.toString(16).padStart(2, '0')).join('') : null);
const W = 5;
const H = 3;
// same generator as the files checked against PIL (RLE and planar twins of these, since PIL reads only RLE PCX)
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 255;
const hdr = (enc: number, bpp: number, planes: number, bpl: number) => {
  const h = new Uint8Array(128);
  h.set([0x0a, 5, enc, bpp]);
  const v = new DataView(h.buffer);
  v.setUint16(4, 2, true);
  v.setUint16(6, 1, true);
  v.setUint16(8, 2 + W - 1, true);
  v.setUint16(10, 1 + H - 1, true);
  h[65] = planes;
  v.setUint16(66, bpl, true);
  return h;
};
const cat = (...a: ArrayLike<number>[]) => new Uint8Array(a.flatMap((x) => Array.from(x)));
const idx8 = Array.from({ length: W * H }, () => rnd());
const pal = Array.from({ length: 768 }, () => rnd());
// 6-byte rows: one byte of padding after the 5 pixels
const rows8 = idx8.flatMap((x, i) => (i % W === W - 1 ? [x, 0] : [x]));
const u8 = cat(hdr(0, 8, 1, 6), rows8, [0x0c], pal);
const idx4 = Array.from({ length: W * H }, () => rnd() & 15);
const u4h = hdr(0, 4, 1, 4);
u4h.set(Array.from({ length: 48 }, () => rnd()), 16);
const rows4: number[] = [];
for (let y = 0; y < H; y++) {
  const r = [0, 0, 0, 0];
  for (let x = 0; x < W; x++) r[x >> 1]! |= idx4[y * W + x]! << (x & 1 ? 0 : 4);
  rows4.push(...r);
}
const u4 = cat(u4h, rows4);

describe('PCX pixels and their bytes', () => {
  test('every pixel maps to bytes inside the pixel data, and those bytes map back to it', () => {
    for (const b of [u8, u4]) {
      const r = parse(b).raster!;
      expect(r).toMatchObject({ w: W, h: H, o: 128, top: true, enc: 'pal' });
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const { o, n } = pixelBytes(r, x, y);
          expect(o >= 128 && o + n <= 128 + r.stride * H).toBe(true);
          const back = pixelAt(r, o)!;
          expect(back.y).toBe(y);
          expect(x >= back.x && x < back.x + back.k).toBe(true);
        }
      // row padding belongs to no pixel
      expect(pixelAt(r, 128 + r.stride - 1)).toBeNull();
    }
  });

  test('colours match PIL on the same pixels', () => {
    const at = (b: Uint8Array, x: number, y: number) => hex(colourAt(b, parse(b).raster!, x, y));
    expect(at(u8, 0, 0)).toBe('3053d6ff');
    expect(at(u8, 4, 2)).toBe('ef1865ff');
    expect(at(u4, 0, 0)).toBe('c2e935ff');
    expect(at(u4, 4, 2)).toBe('9cadd1ff');
  });

  test('RLE, planar, 1-bit and paletteless images get no raster', () => {
    for (const f of ['samples/pcx/sample.pcx', ...readdirSync('samples/pcx/presets').filter((f) => f.endsWith('.pcx')).map((f) => `samples/pcx/presets/${f}`)])
      expect(parse(new Uint8Array(readFileSync(f))).raster).toBeUndefined();
    expect(parse(cat(hdr(0, 1, 1, 2), new Array(2 * H).fill(0x55))).raster).toBeUndefined();
    expect(parse(cat(hdr(0, 1, 4, 2), new Array(8 * H).fill(0x55))).raster).toBeUndefined();
    expect(parse(cat(hdr(0, 8, 1, 6), rows8)).raster).toBeUndefined();
    for (const v of [0, 3]) {
      const f = u4.slice();
      f[1] = v;
      expect(parse(f).raster).toBeUndefined();
    }
  });
});
