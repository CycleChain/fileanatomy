import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { tga } from '../src/formats/tga';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/tga/' + path));
/** Runs the TGA parser directly: a cut uncompressed file no longer matches TGA, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  tga(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.tga', 'presets/alpha.tga', 'presets/grey.tga', 'presets/palette.tga', 'presets/rle.tga', 'presets/truecolor.tga'];
const HEADER = [[0, 1], [1, 1], [2, 1], [3, 5], [12, 4], [16, 1], [17, 1]];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

/** A footerless file: an 18-byte header, then `rest` (image ID, colour map and pixels). */
function file(type: number, w: number, h: number, depth: number, desc: number, rest: number[], cm: [number, number, number] | null = null) {
  const b = new Uint8Array(18 + rest.length);
  b[2] = type;
  if (cm) {
    b[1] = 1;
    put16(b, 3, cm[0]);
    put16(b, 5, cm[1]);
    b[7] = cm[2];
  }
  put16(b, 12, w);
  put16(b, 14, h);
  b[16] = depth;
  b[17] = desc;
  b.set(rest, 18);
  return b;
}

describe('TGA read-order tour', () => {
  test('sample: the footer first, the extension area it names, the header, the image ID, then the RLE packets', () => {
    const b = load('sample.tga');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0x23e, 18], [0x236, 8], [0x47, 495], ...HEADER, [0x12, 12], [0x1e, 1], [0x1f, 3], [0x43, 4]]);
    const s = say(b);
    expect(s[0]).toContain('TGA 2.0 file with a footer at 0x236');
    expect(s[1]).toContain('extension area offset, 0x47, and the developer directory offset, 0x0');
    expect(s[2]).toContain('its size, 495, as TGA 2.0 requires');
    expect(s[2]).toContain('the attributes type at 0x235, is 0: no alpha data');
    expect(s[3]).toContain('is 12: an image ID of 12 bytes');
    expect(s[5]).toContain('Image type 10, true-colour, RLE');
    expect(s[9]).toContain('Bit 5 is set, so the first stored row is the top row');
    expect(s[10]).toContain('“File Anatomy”');
    expect(s[11]).toContain('18 + 12 = 0x1E');
    expect(s[11]).toContain('87: bit 7 is set, so it is a run packet: the next pixel repeats (0x87 & 0x7F) + 1 = 8 times');
    expect(s[12]).toContain('00 4F FF: blue, green, red, so #FF4F00');
    expect(s[13]).toContain('after 8 packets (5 run, 3 raw) the 8 × 4 = 32 pixels are complete');
    expect(s[13]).toContain('ends at 0x47, where the extension area starts');
    same(b);
  });

  test('true-colour, 32-bit with alpha and greyscale: the first row, the first pixel, the last row', () => {
    const tc = load('presets/truecolor.tga');
    expect(at(tc)).toEqual([[0xb8, 26], ...HEADER, [0x12, 24], [0x12, 3], [0xba, 24]]);
    const s = say(tc);
    expect(s[0]).toContain('no TGA 2.0 footer and is read as TGA 1.0');
    expect(s[8]).toContain('18 + 0 = 0x12. Each row is 8 × 3 = 24 bytes');
    expect(s[9]).toContain('top-left one: 00 4F FF: blue, green, red, so #FF4F00');
    expect(s[10]).toContain('0x12 + 7 × 24 = 0xBA, is the bottom row of the image. The pixel data ends at 0xD2, the end of the file');
    const a = load('presets/alpha.tga');
    expect(at(a).slice(8)).toEqual([[0x12, 32], [0x12, 4], [0xf2, 32]]);
    expect(say(a)[7]).toContain('Image descriptor 0x28: 8 alpha bits');
    expect(say(a)[9]).toContain('00 4F FF 80: blue, green, red, alpha, so #FF4F00, alpha 128');
    const g = load('presets/grey.tga');
    expect(at(g).slice(8)).toEqual([[0x12, 8], [0x12, 1], [0x4a, 8]]);
    expect(say(g)[9]).toContain('6F, grey level 111: #6F6F6F');
    for (const b of [tc, a, g]) same(b);
  });

  test('colour-mapped: the map arithmetic, the index, and the entry it names', () => {
    const b = load('presets/palette.tga');
    expect(at(b)).toEqual([[0x41, 26], ...HEADER, [0x12, 9], [0x1b, 8], [0x1b, 1], [0x12, 3], [0x53, 8]]);
    const s = say(b);
    expect(s[4]).toContain('first entry 0, 3 entries of 24 bits');
    expect(s[8]).toContain('3 entries of ceil(24 / 8) = 3 bytes (blue, green, red) and ends at 0x12 + 3 × 3 = 0x1B');
    expect(s[9]).toContain('18 + 0 + 3 × 3 = 0x1B');
    expect(s[10]).toContain('00, index 0');
    expect(s[11]).toContain('entry 0 at 0x12 + 0 × 3 = 0x12: 37 55 D2, #D25537');
    // a first entry of 1 shifts the index; an index past the map has no colour
    put16(b, 3, 1);
    b[0x1b] = 2;
    expect(say(b)[10]).toContain('02, index 2, minus first entry 1: entry 1');
    expect(at(b)[11]).toEqual([0x15, 3]);
    b[0x1b] = 9;
    expect(say(b)[10]).toContain('The colour map has only 3 entries, so it has no colour');
    expect(at(b)[11]).toEqual([0x53, 8]);
    same(b);
  });

  test('RLE preset: a run packet; a raw packet names its pixels', () => {
    const b = load('presets/rle.tga');
    expect(at(b).slice(8)).toEqual([[0x12, 1], [0x13, 3], [0x2e, 4]]);
    expect(last(b)).toContain('8 packets (8 run, 0 raw) the 8 × 8 = 64 pixels are complete. The last packet is at 0x2E, and the pixel data ends at 0x32, the end of the file');
    const raw = file(10, 2, 1, 24, 0, [0x01, 1, 2, 3, 4, 5, 6]);
    expect(at(raw).slice(8)).toEqual([[0x12, 1], [0x13, 6], [0x12, 7]]);
    expect(say(raw)[8]).toContain('01: bit 7 is clear, so it is a raw packet: the next (0x1 & 0x7F) + 1 = 2 pixels follow as they are');
    expect(say(raw)[9]).toContain('Read the 2 raw pixels at 0x13; the first is the bottom-left one: 01 02 03');
    for (const x of [b, raw]) same(x);
  });

  test('16-bit pixels: 5-5-5 and the attribute bit only when the descriptor counts it', () => {
    const b = file(2, 1, 1, 16, 1, [0x1f, 0xfc]);
    expect(say(b).at(-2)).toContain('1F FC, 0xFC1F read little-endian: red 31, green 0, blue 31 of 31, and the top bit, 1, is alpha; so #FF00FF');
    b[17] = 0;
    expect(say(b).at(-2)).toContain('a top bit that is not alpha');
    const g = file(3, 1, 1, 16, 8, [0x40, 0x80]);
    expect(say(g).at(-2)).toContain('40 80: grey 64 in the low byte, alpha 128 in the high byte');
    for (const x of [b, g]) same(x);
  });

  test('descriptor bit 4 and a clear bit 5: the first stored pixel is the bottom-right one', () => {
    const b = file(2, 2, 2, 24, 0x10, Array(12).fill(0));
    expect(say(b)[7]).toContain('Bit 5 is clear, so the first stored row is the bottom row of the image, and bit 4 is set');
    expect(say(b)[9]).toContain('the bottom-right one');
    expect(last(b)).toContain('is the top row of the image');
    same(b);
  });

  test('a developer directory is followed; offsets past the footer are said', () => {
    const b = load('sample.tga');
    const ftr = b.length - 26;
    // the directory goes in the developer area, which the sample does not have: point it at the image ID
    b.set([1, 0], 0x12);
    put32(b, ftr + 4, 0x12);
    expect(at(b)[3]).toEqual([0x12, 12]);
    expect(say(b)[3]).toContain('to 0x12: it counts 1 tag of 10 bytes each');
    put32(b, ftr, 0xffffffff);
    put32(b, ftr + 4, ftr);
    expect(at(b).slice(2, 4)).toEqual([[ftr, 4], [ftr + 4, 4]]);
    expect(say(b)[2]).toContain('0xFFFFFFFF does not point before the footer at 0x236');
    expect(last(b)).toContain('ends at 0x47; the 495 bytes after it, up to the footer at 0x236, are not pixels');
    same(b);
  });

  test('a cut file says where the pixels stop', () => {
    const tc = load('presets/truecolor.tga').slice(0, 0x50);
    expect(last(tc)).toContain('The 8 rows need 0x12 + 8 × 24 = 0xD2, but the file ends at 0x50: only 2 whole rows are here, so the bottom of the image is missing');
    const rle = load('presets/rle.tga').slice(0, 0x20);
    expect(last(rle)).toContain('after 4 packets (4 run, 0 raw) and 24 of 64 pixels, the file ends at 0x20, inside the last packet');
    const pal = load('presets/palette.tga').slice(0, 0x14);
    expect(last(pal)).toContain('But the file ends at 0x14: there are none to read');
    expect(at(pal).at(-1)).toEqual([0, 18]);
    const head = load('presets/grey.tga').slice(0, 10);
    expect(last(head)).toContain('only 10 bytes long; the header needs 18');
    for (const b of [tc, rle, pal, head]) same(b);
  });

  test('unknown types, odd depths and empty images stop with the reason', () => {
    const t0 = file(0, 1, 1, 24, 0, [0, 0, 0]);
    expect(say(t0)[3]).toContain('no image data: there are no pixels to read');
    expect(at(t0).at(-1)).toEqual([17, 1]);
    const odd = file(2, 1, 1, 12, 0, [0, 0]);
    expect(say(odd)[6]).toContain('not one of the depths this walk decodes for this image type (15, 16, 24 or 32)');
    expect(last(odd)).toContain('does not decode 12-bit pixels');
    const empty = file(2, 0, 4, 24, 0, []);
    expect(say(empty)[5]).toContain('Width 0, height 4: the image has no pixels to read');
    expect(at(empty).at(-1)).toEqual([17, 1]);
    for (const b of [t0, odd, empty]) same(b);
  });

  test('a cut raw packet counts only its whole pixels; odd map entries get no layout; a cut map says so', () => {
    const raw = file(10, 2, 1, 24, 0x20, [0x01, 1, 2, 3, 4]);
    expect(last(raw)).toContain('and 1 of 2 pixels, the file ends at 0x17, inside the last packet');
    const odd = file(1, 1, 1, 8, 0x20, [0xaa, 0, 0], [0, 2, 8]);
    expect(say(odd)[8]).toBe('The colour map at 0x12 holds 2 entries of ceil(8 / 8) = 1 byte and ends at 0x12 + 2 × 1 = 0x14. Entries of 8 bits are not one of the usual sizes (15, 16, 24 or 32).');
    const cut = file(1, 2, 1, 8, 0x20, [1, 2, 3, 4], [0, 4, 24]);
    expect(say(cut)[8]).toContain('ends at 0x12 + 4 × 3 = 0x1E. The file ends at 0x16, inside it.');
    for (const b of [raw, odd, cut]) same(b);
  });

  test('every attributes type in the extension area reads cleanly', () => {
    for (const a of [0, 1, 2, 3, 4, 9]) {
      const b = load('sample.tga');
      b[0x235] = a;
      same(b);
    }
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x60 ? 1 : 5) same(whole.slice(0, n));
    }
  });

  test('hostile sizes do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      put16(b, 12, 0xffff);
      put16(b, 14, 0xffff);
      put16(b, 5, 0xffff);
      b[0] = 255;
      const start = performance.now();
      same(b);
      b[16] = 255;
      b[7] = 255;
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const big = new Uint8Array((4 << 20) + 18);
    put16(big, 12, 0xffff);
    put16(big, 14, 0xffff);
    big[16] = 8;
    big[2] = 11;
    const start = performance.now();
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
