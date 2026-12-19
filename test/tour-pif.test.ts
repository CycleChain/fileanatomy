import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { pif } from '../src/formats/pif';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/pif/' + path));
/** Runs the PIF parser directly: a cut file no longer matches PIF, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  pif(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.pif', 'presets/bw.pif', 'presets/rgb16c.pif', 'presets/rgb565-rle.pif', 'presets/rgb888.pif'];
const HEADER = [[0, 4], [4, 4], [8, 4], [12, 2], [14, 2], [16, 4], [20, 4], [24, 2], [26, 2]];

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

/** A 28-byte header with no colour table, then `rest` at 0x1C. */
function file(type: number, bpp: number, w: number, h: number, comp: number, rest: number[]) {
  const b = new Uint8Array(28 + rest.length);
  b.set([0x50, 0x49, 0x46, 0]);
  put32(b, 4, b.length);
  put32(b, 8, 28);
  put16(b, 12, type);
  put16(b, 14, bpp);
  put16(b, 16, w);
  put16(b, 18, h);
  put32(b, 20, rest.length);
  put16(b, 26, comp);
  b.set(rest, 28);
  return b;
}

describe('PIF read-order tour', () => {
  test('3-bit pixels are packed in 4-bit slots', () => {
    // 3 × 2 pixels, two to a byte: the second row starts in the high half of the second byte
    expect(last(file(0x4942, 3, 3, 2, 0, [0x10, 0x32, 0x54]))).toContain('in byte 0x1C + ⌊3 / 2⌋ = 0x1D at bit 4,');
  });

  test('sample: the headers, the colour table, a seek to 0x28, the RLE packets and the first lookup', () => {
    const b = load('sample.pif');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x1c, 12], [0x28, 2], [0x1f, 3], [0x2a, 9], [0x33, 2], [0x35, 2], [0x37, 2]]);
    const s = say(b);
    expect(s[1]).toContain('57 bytes, the real length');
    expect(s[2]).toContain('0x28');
    expect(s[3]).toContain('0x4952 (indexed, RGB888 colour table)');
    expect(s[5]).toContain('8 × 4 = 32 pixels');
    expect(s[7]).toContain('12 / 3 = 4 colours. 8-bit indexes can name 256 entries');
    expect(s[2]).toContain('after it has read the colour table');
    expect(s[4]).toBe('8 bits per pixel: each pixel takes 1 byte.');
    expect(s[9]).toContain('entry 0 is 00 00 00');
    expect(s[10]).toContain('count 0x8 = 8 is positive, so the next pixel, 0x1, repeats 8 times');
    expect(s[11]).toContain('entry 1 at 0x1F is FF 00 00');
    expect(s[12]).toContain('0xF8 = −8 is negative, so 8 raw pixels follow');
    expect(s[15]).toContain('last of 5 packets: they give 32 pixels, and 8 × 4 needs 32, so the image is complete');
    same(b);
  });

  test('raw presets: the first row, the first pixel, the last row', () => {
    const rgb = load('presets/rgb888.pif');
    expect(at(rgb)).toEqual([...HEADER, [0x1c, 12], [0x1c, 3], [0x28, 12]]);
    expect(say(rgb)[8]).toContain('The image size, 24 bytes, is what the rows need');
    expect(say(rgb)[10]).toContain('FF 00 00');
    expect(last(rgb)).toContain('0x1C + (2 − 1) × 12 = 0x28 and ends the pixels at 0x34');

    const bw = load('presets/bw.pif');
    expect(at(bw)).toEqual([...HEADER, [0x1c, 2], [0x1c, 1], [0x22, 2]]);
    expect(say(bw)[4]).toContain('1 bit per pixel: 8 pixels to a byte');
    expect(say(bw)[5]).toContain('Each row takes 16 / 8 = 2 bytes');
    expect(say(bw)[2]).toMatch(/seeks there for the pixels\.$/);
    expect(say(bw)[10]).toContain('0x55 & 0x1 = 1');

    const c16 = load('presets/rgb16c.pif');
    expect(at(c16)).toEqual([...HEADER, [0x1c, 4], [0x1c, 1], [0x20, 4]]);
    expect(say(c16)[10]).toContain('its low 4 bits are the first pixel: 0x10 & 0xF = 0');
    for (const p of PRESETS) same(load(p));
  });

  test('RLE RGB565: 2-byte pixels in runs and raw packets', () => {
    const b = load('presets/rgb565-rle.pif');
    expect(at(b)).toEqual([...HEADER, [0x1c, 3], [0x1f, 5], [0x24, 3]]);
    const s = say(b);
    expect(s[9]).toContain('the next pixel, 0xF800, repeats 8 times');
    expect(s[10]).toContain('2 raw pixels follow, the first 0x7E0; 10 pixels so far');
    expect(s[11]).toContain('last of 3 packets: they give 16 pixels, and 8 × 2 needs 16');
  });

  test('a long RLE stream: six packets, a summary, then the last packet', () => {
    const rest = Array.from({ length: 20 }, (_, i) => [1, i]).flat();
    const b = file(0x1e53, 8, 4, 5, 0x7dde, rest);
    const a = at(b);
    expect(a.slice(9)).toEqual([[0x1c, 2], [0x1e, 2], [0x20, 2], [0x22, 2], [0x24, 2], [0x26, 2], [0x28, 26], [0x42, 2]]);
    expect(say(b)[15]).toContain('Read packets 7 to 19 the same way, up to 0x42; with the first 6 they give 19 pixels');
    expect(last(b)).toContain('last of 20 packets: they give 20 pixels, and 4 × 5 needs 20');
    same(b);
  });

  test('damaged files: cut, bad offset, zero count, unknown type, too few pixels', () => {
    const s = load('sample.pif');
    for (const n of [0, 3, 4, 20, 27]) {
      const b = s.slice(0, n);
      if (n) same(b);
      if (n) expect(last(b)).toContain(`only ${n} byte`);
    }
    for (const n of [28, 0x22, 0x28, 0x29, 0x2c, 0x38]) same(s.slice(0, n));
    expect(last(s.slice(0, 0x2c))).toContain('The packet is cut off at 0x2C');
    expect(last(s.slice(0, 0x2c))).toContain('runs past the end of the file at 0x2C');
    expect(say(s.slice(0, 0x22))[9]).toContain('before the table does');

    const off = s.slice();
    put32(off, 8, 0x1000);
    expect(say(off)[2]).toContain('past the end of the file at 0x39');
    expect(say(off)[10]).toContain('The offset 0x1000 cannot be used, so take the pixels right after the colour table, at 0x28');
    same(off);

    const zero = s.slice();
    zero[0x28] = 0;
    expect(say(zero)[10]).toContain('a count of 0 is not allowed');
    same(zero);

    const type = s.slice();
    put16(type, 12, 0x1234);
    expect(say(type)[3]).toContain('not one of the eight codes');
    expect(at(type)).toEqual(HEADER);
    same(type);

    const bpp = s.slice();
    put16(bpp, 14, 0);
    expect(say(bpp)[4]).toContain('that is not 1 to 24, so the pixel size is unknown');
    expect(at(bpp)).toEqual(HEADER);
    same(bpp);

    const few = s.slice();
    put16(few, 18, 9);
    expect(last(few)).toContain('8 × 9 needs 72, so 40 are missing');
    same(few);

    const none = file(0x433c, 24, 2, 2, 0, []);
    expect(last(none)).toContain('offset, 0x1C: there is no pixel data to read');
    same(none);
    const comp = file(0x433c, 24, 1, 1, 5, [1, 2, 3]);
    expect(last(comp)).toContain('Compression 0x5 is neither 0 nor 0x7DDE');
    same(comp);
  });

  test('verifier regressions: singular counts, one summarised packet, no pixels, odd widths, a cut first run', () => {
    const eight = file(0x1e53, 8, 4, 2, 0x7dde, Array.from({ length: 8 }, (_, i) => [1, i]).flat());
    expect(say(eight)[9]).toContain('repeats once; 1 pixel so far');
    expect(say(eight)[15]).toContain('Read packet 7 the same way, up to 0x2A; with the first 6 it gives 7 pixels');
    same(eight);

    const empty = file(0x433c, 24, 2, 0, 0, [1, 2, 3]);
    expect(last(empty)).toContain('offset, 0x1C: with no pixels in the header, there is nothing to read there');
    expect(say(empty).join(' ')).not.toContain('first row');
    same(empty);

    // 5 two-bit pixels per row: the reference encoder packs them on from row to row with no padding
    const odd = file(0x7daa, 2, 5, 2, 0, [0x09, 0xe4, 0x01]);
    expect(say(odd)[5]).toContain('5 is not a multiple of 4, so rows do not end on a byte boundary: the pixels run on from row to row and need ⌈5 × 2 / 4⌉ = 3 bytes');
    expect(say(odd)[8]).toContain('The image size, 3 bytes, is what the rows need');
    expect(last(odd)).toContain('starts with pixel (2 − 1) × 5 = 5, in byte 0x1C + ⌊5 / 4⌋ = 0x1D at bit 2, and ends the pixels at 0x1F');
    expect(at(odd).at(-1)).toEqual([0x1d, 2]);
    same(odd);

    const oddRle = file(0x7daa, 1, 3, 3, 0x7dde, [2, 0xff]);
    expect(last(oddRle)).toContain('they give 2 bytes, and 3 × 3 needs 2 (⌈3 × 3 / 8⌉ bytes), so the image is complete');
    same(oddRle);

    // the run's pixel lies past the image size: nothing to look up
    const cut = file(0x4942, 8, 1, 1, 0x7dde, [5, 0, 1, 2]);
    put32(cut, 8, 30);
    put32(cut, 20, 1);
    put16(cut, 24, 2);
    expect(say(cut).join(' ')).not.toContain('Look up');
    expect(last(cut)).toContain('Seek to the pixel data offset, 0x1E, and read packet 1: count 0x1 = 1 is positive, so the next pixel, cut off, repeats once');
    same(cut);
  });
});
