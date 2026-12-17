import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parse } from '../src/formats';
import { BGR, colourAt, maskAt, pixelAt, pixelBytes } from '../src/core/raster';

const load = (path: string) => new Uint8Array(readFileSync(path));
const hex = (c: number[] | null) => (c ? c.map((v) => v.toString(16).padStart(2, '0')).join('') : null);

/** One-image ICO: w × w pixels at `bpp`, a palette of `pal` BGRX entries, XOR bytes, then an all-zero AND mask. */
function ico(w: number, bpp: number, pal: number[], xor: number[]) {
  const and = Math.floor((w + 31) / 32) * 4 * w;
  const size = 40 + pal.length + xor.length + and;
  const b = new Uint8Array(22 + size);
  const v = new DataView(b.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, 1, true);
  b[6] = w;
  b[7] = w;
  v.setUint32(14, size, true);
  v.setUint32(18, 22, true);
  v.setUint32(22, 40, true);
  v.setInt32(26, w, true);
  v.setInt32(30, w * 2, true);
  v.setUint16(34, 1, true);
  v.setUint16(36, bpp, true);
  b.set(pal, 62);
  b.set(xor, 62 + pal.length);
  return b;
}

describe('ICO and CUR pixels', () => {
  const DRAWN = ['samples/ico/sample.ico', 'samples/ico/presets/cursor.cur', 'samples/ico/presets/two-sizes.ico'];

  test('every pixel maps to bytes inside the XOR bitmap, and those bytes map back to it', () => {
    for (const p of DRAWN) {
      const b = load(p);
      const r = parse(b).raster!;
      expect(r).toBeDefined();
      for (let y = 0; y < r.h; y++)
        for (let x = 0; x < r.w; x++) {
          const { o, n } = pixelBytes(r, x, y);
          expect(o >= r.o && o + n <= r.o + r.stride * r.h && o + n <= b.length).toBe(true);
          const back = pixelAt(r, o)!;
          expect(back.y).toBe(y);
          expect(x >= back.x && x < back.x + back.k).toBe(true);
        }
    }
  });

  test('the largest DIB is drawn, PNG entries are skipped', () => {
    // sample.ico: a 16×16 DIB and a 32×32 PNG
    const r = parse(load('samples/ico/sample.ico')).raster!;
    expect([r.w, r.h, r.o, r.bpp]).toEqual([16, 16, 0x26 + 40, 32]);
    const two = parse(load('samples/ico/presets/two-sizes.ico')).raster!;
    expect([two.w, two.h]).toEqual([8, 8]);
  });

  test('colours match the stored bytes (checked against an independent decoder)', () => {
    const at = (p: string, x: number, y: number) => {
      const b = load(p);
      return hex(colourAt(b, parse(b).raster!, x, y));
    };
    expect(at('samples/ico/presets/cursor.cur', 0, 7)).toBe('2f6bffff');
    expect(at('samples/ico/presets/two-sizes.ico', 0, 7)).toBe('2f6bffff');
  });

  test('32-bit with every alpha byte 0 is drawn opaque', () => {
    const b = ico(1, 32, [], [0x10, 0x20, 0x30, 0]);
    const r = parse(b).raster!;
    expect(r.m).toEqual(BGR);
    expect(hex(colourAt(b, r, 0, 0))).toBe('302010ff');
  });

  test('the AND mask makes pixels transparent when there is no alpha, bottom row first', () => {
    // 2×2, 24 bit: rows of 6 bytes padded to 8; the AND rows are 4 bytes each, right after
    const b = ico(2, 24, [], Array(16).fill(0x40));
    b[62 + 16] = 0x80; // first stored mask row: bottom row, leftmost pixel
    const r = parse(b).raster!;
    expect(r.and).toEqual({ o: 78, stride: 4 });
    expect(maskAt(b, r, 0, 1)).toEqual({ o: 78, clear: true });
    const alpha = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => colourAt(b, r, x!, y!)![3]);
    expect(alpha).toEqual([255, 255, 0, 255]);
  });

  test('a 32-bit icon uses its alpha and ignores the mask, unless every alpha byte is 0', () => {
    const withAlpha = ico(1, 32, [], [1, 2, 3, 0x80]);
    withAlpha[66] = 0x80;
    expect(colourAt(withAlpha, parse(withAlpha).raster!, 0, 0)![3]).toBe(0x80);
    const none = ico(1, 32, [], [1, 2, 3, 0]);
    none[66] = 0x80;
    expect(colourAt(none, parse(none).raster!, 0, 0)![3]).toBe(0);
  });

  test('a mask cut off by the end of the file leaves pixels opaque', () => {
    const b = ico(2, 24, [], Array(16).fill(0x40)).slice(0, 78);
    expect(colourAt(b, parse(b).raster!, 0, 1)![3]).toBe(255);
  });

  test('a 1-bit icon reads its palette', () => {
    // row 0 stored is the bottom row: pixel 0 is index 1
    const b = ico(2, 1, [0, 0, 0, 0, 0xff, 0x80, 0x00, 0], [0x80, 0, 0, 0, 0x40, 0, 0, 0]);
    const r = parse(b).raster!;
    expect(r.enc).toBe('pal');
    expect(hex(colourAt(b, r, 0, 1))).toBe('0080ffff');
    expect(hex(colourAt(b, r, 1, 0))).toBe('0080ffff');
    expect(hex(colourAt(b, r, 0, 0))).toBe('000000ff');
  });

  test('an entry whose size ends inside its XOR bitmap is not drawn from the next image', () => {
    const b = load('samples/ico/presets/two-sizes.ico');
    // entry 1 (8×8) claims 100 bytes; its 256 XOR bytes would run into the 4×4 image
    new DataView(b.buffer).setUint32(14, 100, true);
    const r = parse(b).raster!;
    expect([r.w, r.h]).toEqual([4, 4]);
  });

  test('every cut of a sample parses, and a cut inside the pixels keeps the raster', () => {
    const full = load('samples/ico/sample.ico');
    for (let n = 0; n <= full.length; n++) expect(() => parse(full.slice(0, n))).not.toThrow();
    const r = parse(full.slice(0, 0x26 + 40 + 64 * 4)).raster!;
    expect([r.w, r.h]).toEqual([16, 16]);
  });

  test('PNG-only icons get no raster', () => {
    expect(parse(load('samples/ico/presets/png-icon.ico')).raster).toBeUndefined();
  });
});
