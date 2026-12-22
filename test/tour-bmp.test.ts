import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/bmp/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const PRESETS = ['sample.bmp', 'presets/mono.bmp', 'presets/rgb24.bmp', 'presets/rgb565.bmp', 'presets/argb32.bmp', 'presets/rle8.bmp'];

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

/** A BITMAPINFOHEADER bitmap: `bpp` bits, `w` × `h`, a palette of `pal` BGRX bytes and the pixel bytes. */
function info(w: number, h: number, bpp: number, pal: number[], px: number[]) {
  const off = 54 + pal.length;
  const b = new Uint8Array(off + px.length);
  b.set([0x42, 0x4d]);
  put32(b, 2, b.length);
  put32(b, 10, off);
  put32(b, 14, 40);
  put32(b, 18, w);
  put32(b, 22, h);
  put16(b, 26, 1);
  put16(b, 28, bpp);
  put32(b, 46, pal.length / 4);
  b.set(pal, 54);
  b.set(px, off);
  return b;
}

describe('BMP read-order tour', () => {
  test('8-bit palette: file header, DIB header, colour table, the bottom row, its first pixel and its colour, the top row', () => {
    const b = load('sample.bmp');
    expect(at(b)).toEqual([[0, 2], [2, 4], [0xa, 4], [0xe, 4], [0x12, 8], [0x1a, 4], [0x1e, 8], [0x36, 16], [0x46, 8], [0x46, 1], [0x36, 4], [0x56, 8]]);
    const s = say(b);
    expect(s[1]).toContain('94 bytes, the real length');
    expect(s[3]).toContain('40: BITMAPINFOHEADER');
    expect(s[4]).toContain('stored bottom-up');
    expect(s[6]).toContain('24 bytes, is what the rows need');
    expect(s[7]).toContain('0x36 + 4 × 4 = 0x46. The pixels start right there');
    expect(s[8]).toContain('floor((8 × 5 + 31) / 32) × 4 = 8 bytes: 5 of pixels and 3 of padding');
    expect(s[9]).toContain('bottom-left pixel, byte 00, is index 0');
    expect(s[10]).toContain('#000000');
    expect(s[11]).toContain('0x46 + 2 × 8 = 0x56, is the top row');
    expect(s[11]).toContain('0x5E, the end of the file');
    same(b);
  });

  test('1-bit: a pixel is the top bit of its byte', () => {
    const b = load('presets/mono.bmp');
    const s = say(b);
    expect(s[5]).toContain('1 bit per pixel');
    expect(s[8]).toContain('floor((1 × 8 + 31) / 32) × 4 = 4 bytes: 1 of pixels and 3 of padding');
    expect(s[9]).toContain('top 1 bit of byte 00: index 0');
    expect(at(b).at(-1)).toEqual([0x5a, 4]);
  });

  test('24-bit: no colour table, a pixel is blue, green, red', () => {
    const b = load('presets/rgb24.bmp');
    expect(at(b).slice(7)).toEqual([[0x36, 24], [0x36, 3], [0xde, 24]]);
    expect(say(b)[8]).toContain('FF 6B 2F, is blue, green, red: #2F6BFF');
    expect(say(b)[7]).toContain('24 of pixels, a multiple of 4 already');
  });

  test('BITFIELDS: the masks at 0x36 decode the pixel', () => {
    const b = load('presets/rgb565.bmp');
    expect(at(b).slice(7)).toEqual([[0x36, 16], [0x8a, 16], [0x8a, 2], [0xfa, 16]]);
    const s = say(b);
    expect(s[3]).toContain('124: BITMAPV5HEADER');
    expect(s[7]).toContain('red 0xF800, green 0x7E0, blue 0x1F');
    expect(s[9]).toContain('0x335F read little-endian. Through the masks: red 6 of 31, green 26 of 63, blue 31 of 31, so #3169FF');
    const a = load('presets/argb32.bmp');
    expect(say(a)[9]).toContain('alpha 128 of 255, so #2F6BFF, alpha 128');
    same(b);
    same(a);
  });

  test('a 52-byte header has three masks even with compression 6', () => {
    const b = load('presets/rgb565.bmp');
    put32(b, 14, 52);
    put32(b, 30, 6);
    expect(tour(b).find((s) => s.o === 0x36)).toMatchObject({ n: 12 });
    same(b);
  });

  test('RLE8: the first pair and the end-of-bitmap escape', () => {
    const b = load('presets/rle8.bmp');
    expect(at(b).slice(6)).toEqual([[0x1e, 8], [0x36, 1024], [0x436, 2], [0x45c, 2]]);
    const s = say(b);
    expect(s[6]).toContain('The image size, 40 bytes, is the length of that compressed data');
    expect(s[8]).toContain('08 01: a run of 8 pixels of index 1 (#4D67DB)');
    expect(s[9]).toContain('0x436 + 40 = 0x45E. Its last two bytes are 00 01');
    // an absolute run, and an end without the escape
    b.set([0, 3, 1, 2, 3, 0], 0x436);
    expect(say(b)[8]).toContain('absolute mode: the next 3 pixels');
    expect(at(b)[8]).toEqual([0x436, 6]);
    b[0x45d] = 7;
    expect(last(b)).toContain('not the 00 01');
    same(b);
  });

  test('a negative height stores rows top-down', () => {
    const b = load('sample.bmp');
    put32(b, 22, -3);
    const s = say(b);
    expect(s[4]).toContain('height −3. The height is negative');
    expect(s[8]).toContain('is the top row of the image');
    expect(s[9]).toContain('top-left pixel');
    expect(s[11]).toContain('is the bottom row of the image');
    same(b);
  });

  test('a colour count of 0 means 2^bits, and a table past the pixel offset is cut there', () => {
    const b = load('sample.bmp');
    put32(b, 46, 0);
    expect(say(b)[7]).toContain('Colours used is 0, which means the full 2^8 = 256');
    expect(say(b)[7]).toContain('only the 4 entries before it count');
  });

  test('an index past the colour table has no colour', () => {
    const b = load('sample.bmp');
    b[0x46] = 9;
    expect(say(b)[9]).toContain('index 9. The table has only 4 entries');
    expect(at(b).at(-1)).toEqual([0x56, 8]);
    same(b);
  });

  test('16-bit BI_RGB is 5-5-5', () => {
    const b = info(1, 1, 16, [], [0x1f, 0x7c, 0, 0]);
    expect(last(b)).toContain('0x7C1F read little-endian; BI_RGB stores 16 bits as 5-5-5. Through the masks: red 31 of 31, green 0 of 31, blue 31 of 31, so #FF00FF');
    same(b);
  });

  test('the OS/2 core header: 16-bit sizes, no colour count, 3-byte entries', () => {
    const b = new Uint8Array(40);
    b.set([0x42, 0x4d]);
    put32(b, 2, 40);
    put32(b, 10, 32);
    put32(b, 14, 12);
    put16(b, 18, 2);
    put16(b, 20, 2);
    put16(b, 22, 1);
    put16(b, 24, 1);
    b.set([0, 0, 0, 0xff, 0xff, 0xff], 26);
    b[32] = 0x40;
    expect(at(b)).toEqual([[0, 2], [2, 4], [0xa, 4], [0xe, 4], [0x12, 4], [0x16, 4], [0x1a, 6], [0x20, 4], [0x20, 1], [0x1a, 3], [0x24, 4]]);
    const s = say(b);
    expect(s[3]).toContain('BITMAPCOREHEADER');
    expect(s[6]).toContain('The core header has no colour count, so a reader takes 2^1 = 2: the colour table at 0x1A');
    expect(s[6]).toContain('entries of 3 bytes (blue, green, red)');
    same(b);
  });

  test('a cut file, a pointer past the end and an unknown header size are said, not passed over', () => {
    const cut = load('sample.bmp').slice(0, 0x50);
    expect(say(cut)[1]).toContain('it is 14 bytes shorter than the header says');
    expect(last(cut)).toContain('0x46 + 3 × 8 = 0x5E, but the file ends at 0x50: only 1 whole row is here, so the top of the image is missing');
    const far = load('sample.bmp');
    put32(far, 10, 0x1000);
    expect(tour(far).at(-1)).toMatchObject({ o: 10, n: 4 });
    expect(last(far)).toContain('the file ends at 0x5E: there are none to read');
    const odd = load('sample.bmp');
    put32(odd, 14, 41);
    expect(at(odd).at(-1)).toEqual([14, 4]);
    expect(last(odd)).toContain('41, which no version uses');
    const head = load('presets/rgb565.bmp').slice(0, 40);
    expect(last(head)).toContain('The file ends at 0x28, before the fields up to 0x36');
    for (const b of [cut, far, odd, head]) same(b);
  });

  test('a mask of 0 or of all 32 bits gives no broken colour or negative value', () => {
    const b = load('presets/argb32.bmp');
    put32(b, 54, 0);
    put32(b, 58, 0xffffffff);
    expect(say(b)[9]).toContain('no red bits, green 2150591487 of 4294967295, blue 255 of 255');
    expect(say(b)[9]).toContain('so #0000FF, alpha 128');
    same(b);
  });

  test('OS/2 2.x numbers 3 as Huffman 1D and 4 as RLE24, not bit fields or JPEG', () => {
    const b = load('presets/mono.bmp');
    put32(b, 14, 64);
    put32(b, 30, 3);
    expect(say(b)[6]).toContain('Compression 3 (OS/2 Huffman 1D): this walk does not decode such pixels');
    expect(say(b).join()).not.toContain('bit masks');
    put32(b, 30, 4);
    expect(say(b)[6]).toContain('Compression 4 (OS/2 RLE24)');
    expect(say(b).join()).not.toContain('JPEG');
    same(b);
  });

  test('odd depths, counts of 1 and RLE without an image size are said as they are', () => {
    const odd = load('sample.bmp');
    put16(odd, 28, 3);
    expect(say(odd)[5]).toContain('3 bits per pixel: not a depth BMP defines');
    put16(odd, 28, 0);
    expect(say(odd)[5]).toContain('0 bits per pixel: 0 leaves the depth to the JPEG or PNG stream');
    const one = load('sample.bmp');
    put32(one, 46, 1);
    expect(say(one)[7]).toContain('holds 1 entry of 4 bytes');
    const rle = load('presets/rle8.bmp');
    put32(rle, 34, 0);
    rle.set([0, 2, 1, 1], 0x436);
    expect(say(rle)[6]).toContain('The image size should give the length of that compressed data, but it is 0');
    expect(say(rle)[8]).toContain('a delta escape: move 1 pixel right and 1 row on');
    rle.set([1, 1], 0x436);
    expect(say(rle)[8]).toContain('a run of 1 pixel of index 1');
    for (const b of [odd, one, rle]) same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 18; n <= whole.length; n += n < 0x90 ? 1 : 7) same(whole.slice(0, n));
    }
  });

  test('hostile sizes do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      put32(b, 18, 0x7fffffff);
      put32(b, 22, 0x80000000);
      put32(b, 46, 0xffffffff);
      const start = performance.now();
      same(b);
      put16(b, 28, 0xffff);
      same(b);
      put32(b, 34, 0xffffffff);
      put32(b, 2, 0);
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });

  test('RLE data padded after its end marker is not told as cut short', () => {
    const b = info(1, 1, 8, Array(1024).fill(0), [1, 0, 0, 1, 0, 0]);
    put32(b, 30, 1);
    put32(b, 34, 6);
    expect(last(b)).toContain('00 01, the escape that ends the bitmap, and 2 bytes of padding follow it');
    expect(last(b)).not.toContain('cut short');
    same(b);
  });
});
