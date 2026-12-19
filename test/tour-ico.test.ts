import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { ico } from '../src/formats/ico';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/ico/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const PRESETS = ['sample.ico', 'presets/two-sizes.ico', 'presets/png-icon.ico', 'presets/cursor.cur'];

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

describe('ICO and CUR read-order tour', () => {
  test('BMP + PNG icon: the directory, the larger entry, then its PNG signature and IHDR', () => {
    const b = load('sample.ico');
    expect(at(b)).toEqual([[0, 4], [4, 2], [6, 16], [0x16, 16], [0x22, 4], [0x48e, 8], [0x496, 25]]);
    const s = say(b);
    expect(s[1]).toContain('6 + 2 × 16 = 0x26');
    expect(s[2]).toContain('16×16 pixels');
    expect(s[2]).toContain('its 1,128 bytes start at 0x26');
    expect(s[4]).toContain('The largest here is entry 2, 32×32 at 32 bits; follow its offset to 0x48E');
    expect(s[5]).toContain('stored as a PNG file of 233 bytes');
    expect(s[6]).toContain('gives 32×32, bit depth 8, colour type 6, as the directory says');
    same(b);
  });

  test('two BMP sizes: the 8×8 DIB, its XOR rows and AND mask with their strides', () => {
    const b = load('presets/two-sizes.ico');
    expect(at(b).slice(4)).toEqual([[0x12, 4], [0x26, 4], [0x2a, 8], [0x32, 8], [0x4e, 256], [0x14e, 32]]);
    const s = say(b);
    expect(s[4]).toContain('entry 1, 8×8 at 32 bits; follow its offset to 0x26');
    expect(s[5]).toContain('40 (BITMAPINFOHEADER)');
    expect(s[6]).toContain('16 / 2 = 8 rows, as the directory says');
    expect(s[8]).toContain('floor((32 × 8 + 31) / 32) × 4 = 32 bytes, bottom row first, ending at 0x4E + 8 × 32 = 0x14E');
    expect(s[8]).toContain('Some alpha bytes are not 0');
    expect(s[9]).toContain('floor((8 + 31) / 32) × 4 = 4 bytes per row, 8 × 4 = 32 bytes from 0x14E to 0x16E');
    expect(s[9]).toContain('exactly where the entry’s 328 bytes end');
    // with every alpha byte 0 the mask gives the transparency
    for (let i = 0x4e + 3; i < 0x14e; i += 4) b[i] = 0;
    expect(say(b)[8]).toContain('Every alpha byte is 0, so the transparency comes from the AND mask');
    same(b);
  });

  test('PNG only: no DIB header and no AND mask', () => {
    const b = load('presets/png-icon.ico');
    expect(at(b)).toEqual([[0, 4], [4, 2], [6, 16], [0x12, 4], [0x16, 8], [0x1e, 25]]);
    expect(say(b)[3]).toContain('There is one image');
    expect(say(b)[4]).toContain('has no AND mask');
    same(b);
  });

  test('cursor: the entry gives the hotspot, not planes and depth', () => {
    const b = load('presets/cursor.cur');
    const s = say(b);
    expect(s[0]).toContain('type 2, a cursor');
    expect(s[2]).toContain('hotspot (3, 4); its 328 bytes start at 0x16');
    expect(s[2]).not.toContain('bits per pixel');
    expect(at(b).at(-1)).toEqual([0x13e, 32]);
    same(b);
  });

  test('a palette DIB: the colour table comes before the XOR rows', () => {
    const b = new Uint8Array(22 + 40 + 8 + 4 * 2 + 4 * 2);
    put16(b, 2, 1);
    put16(b, 4, 1);
    b[6] = 2;
    b[7] = 2;
    put32(b, 14, b.length - 22);
    put32(b, 18, 22);
    put32(b, 22, 40);
    put32(b, 26, 2);
    put32(b, 30, 4);
    put16(b, 34, 1);
    put16(b, 36, 1);
    expect(at(b).slice(-3)).toEqual([[0x3e, 8], [0x46, 8], [0x4e, 8]]);
    expect(say(b).at(-3)).toContain('2 entries of 4 bytes, so it ends at 0x3E + 2 × 4 = 0x46');
    expect(say(b).at(-2)).toContain('2 rows of floor((1 × 2 + 31) / 32) × 4 = 4 bytes');
    expect(last(b)).toContain('transparent where the XOR colour is black');
    same(b);
  });

  test('count 0, an offset past the end, inside the directory, or shared with another entry', () => {
    const none = load('sample.ico');
    put16(none, 4, 0);
    // the format check wants a count above 0, so the parser is called directly here
    const B = builder(translator('en'));
    ico(none, B);
    const steps = B.done(none).tour!;
    expect(steps.map((x) => [x.o, x.n])).toEqual([[0, 4], [4, 2]]);
    expect(steps[1]!.say).toContain('The image count is 0: there is no image to show');
    const far = load('presets/two-sizes.ico');
    put32(far, 6 + 12, 0x10000);
    expect(tour(far).at(-1)).toMatchObject({ o: 0x12, n: 4 });
    expect(last(far)).toContain('past the end of the file at 0x1E6: the image is missing');
    const inDir = load('presets/two-sizes.ico');
    put32(inDir, 6 + 12, 0x10);
    expect(last(inDir)).toContain('inside the directory, which ends at 0x26');
    const shared = load('presets/two-sizes.ico');
    put32(shared, 0x16 + 12, 0x26);
    expect(say(shared)[4]).toContain('Entry 2 points into the same bytes');
    for (const b of [far, inDir, shared]) same(b);
  });

  test('a directory longer than the file, and images cut in the header, XOR rows or mask', () => {
    const b = load('presets/two-sizes.ico');
    put16(b, 4, 300);
    expect(say(b)[1]).toContain('The file ends at 0x1E6, so only 30 entries are whole');
    expect(at(b)[8]).toEqual([0x66, 24 * 16]);
    expect(say(b)[8]).toContain('Entries 7 to 30 read the same way');
    const c = load('presets/cursor.cur');
    expect(say(c.slice(0, 0x20)).at(-2)).toContain('would end at 0x15E, past the end of the file at 0x20');
    expect(last(c.slice(0, 0x20))).toContain('header size, 40 (BITMAPINFOHEADER), with no 14-byte file header before it. The data ends at 0x20, inside it');
    expect(last(c.slice(0, 0x100))).toContain('The data ends at 0x100, inside it');
    expect(last(c.slice(0, 0x150))).toContain('But the data ends at 0x150: the mask is cut short');
    const p = load('presets/png-icon.ico').slice(0, 0x28);
    expect(last(p)).toContain('The data ends before its IHDR chunk is whole');
    for (const x of [b, c.slice(0, 0x20), c.slice(0, 0x100), c.slice(0, 0x150), p]) same(x);
  });

  test('a DIB with no AND mask, a mask cut before the next image, a header cut short, and a cursor picked by size', () => {
    // some writers store 32-bit icons without the mask: the entry ends with the XOR rows
    const none = load('presets/two-sizes.ico').slice(0, 0x14e);
    put32(none, 6 + 8, 0x14e - 0x26);
    put16(none, 4, 1);
    expect(at(none).at(-1)).toEqual([0x4e, 256]);
    expect(last(none)).toContain('The entry’s data ends right there, so it has no AND mask');
    const cut = load('presets/two-sizes.ico');
    put32(cut, 6 + 8, 300);
    expect(at(cut).at(-1)).toEqual([0x14e, 4]);
    expect(last(cut)).toContain('But the data ends at 0x152: the mask is cut short');
    const head = load('presets/two-sizes.ico');
    put32(head, 0x26, 124);
    put32(head, 6 + 8, 30);
    expect(at(head).at(-1)).toEqual([0x26, 30]);
    expect(last(head)).toContain('The 124-byte header would end at 0xA2, but the data ends at 0x44, inside it');
    const cur = load('presets/two-sizes.ico');
    cur[2] = 2;
    expect(say(cur)[4]).toContain('a reader takes the size closest to what it will draw. The largest here is entry 1, 8×8; follow');
    for (const b of [none, cut, head, cur]) same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 7; n <= whole.length; n += n < 0x60 ? 1 : 5) same(whole.slice(0, n));
    }
  });

  test('hostile sizes do not throw or run long', () => {
    const b = load('presets/two-sizes.ico');
    put32(b, 6 + 8, 0xffffffff);
    put32(b, 0x26 + 4, 0x7fffffff);
    put32(b, 0x26 + 8, 0x80000000);
    put16(b, 0x26 + 14, 0xffff);
    const start = performance.now();
    same(b);
    put16(b, 0x26 + 14, 8);
    put32(b, 0x26 + 32, 0xffffffff);
    same(b);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
