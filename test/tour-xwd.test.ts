import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { xwd } from '../src/formats/xwd';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/xwd/' + path));
/** Runs the XWD parser directly: a cut or damaged dump may no longer match XWD, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  xwd(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0);
/** Header field `i` of a copy of `b` set to `v`. */
const set = (b: Uint8Array, f: Record<number, number>) => {
  const c = b.slice();
  for (const [i, v] of Object.entries(f)) put32(c, Number(i) * 4, v);
  return c;
};
const HEADER = [[4, 4], [0, 4], [8, 8], [16, 12], [28, 16], [44, 8]];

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

describe('XWD read-order tour', () => {
  test('sample: version, header, name, colour map, pixel data, the first pixel and its entry, the last line', () => {
    const b = load('sample.xwd');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [52, 4], [72, 8], [100, 13], [0x71, 48], [0xa1, 32], [0xa1, 1], [0x71, 12], [0xb9, 8]]);
    const s = say(b);
    expect(s[0]).toContain('read big-endian, is 7');
    expect(s[1]).toContain('113: the 100-byte header plus 13 bytes of window name');
    expect(s[5]).toContain('A line of 8 × 8 = 64 bits, rounded up to a multiple of 32, takes 8 bytes, as stored');
    expect(s[7]).toContain('4 × 12 = 48 bytes');
    expect(s[8]).toContain('“File Anatomy”, ended by its zero byte');
    expect(s[9]).toContain('ends at 0x71 + 48 = 0xA1');
    expect(s[10]).toContain('8 × 4 = 32 bytes');
    expect(s[11]).toContain('pixel value 0');
    expect(s[12]).toContain('entry 0, at 0x71 + 0 × 12 = 0x71, gives red 65535, green 0, blue 0 out of 65535, so #FF0000');
    expect(s[13]).toContain('0xA1 + 3 × 8 = 0xB9, ends the pixel data at 0xC1, the end of the file');
    expect(say(b).join()).not.toBe(tour(b, 'tr').map((x) => x.say).join());
    expect(tour(b, 'tr')[12]!.say).toContain('0. girdi 65535 üzerinden kırmızı 65535');
    same(b);
  });

  test('true colour: no colour map, the first pixel read LSBFirst and cut by the masks', () => {
    const b = load('presets/truecolor.xwd');
    expect(at(b)).toEqual([...HEADER, [52, 16], [72, 8], [100, 10], [0x6e, 64], [0x6e, 4], [0x9e, 16]]);
    const s = say(b);
    expect(s[7]).toContain('256 entries, and 0 are stored: no colour map');
    expect(s[9]).toContain('after the window name, at 0x6E');
    expect(s[10]).toContain('00 00 80 00 at 0x6E, read least significant byte first: pixel value 0x800000');
    expect(s[10]).toContain('red (0x800000 & 0xFF0000) >> 16 = 128/255, green (0x800000 & 0xFF00) >> 8 = 0/255');
    same(b);
  });

  test('XYBitmap: the leftmost bit is the pixel value; XYPixmap: one bit from each plane', () => {
    const bm = load('presets/bitmap.xwd');
    expect(at(bm)).toEqual([...HEADER, [52, 4], [72, 8], [100, 7], [0x6b, 24], [0x83, 16], [0x83, 1], [0x77, 12], [0x8f, 4]]);
    expect(say(bm)[5]).toContain('A line of 0 + 16 = 16 bits, rounded up to a multiple of 32, takes 4 bytes');
    expect(say(bm)[11]).toContain('bit 7 of 0x83: 0xAA gives 1, the pixel value');
    expect(say(bm)[12]).toContain('#FFFFFF');
    const pl = load('presets/planes.xwd');
    expect(at(pl)).toEqual([...HEADER, [52, 4], [72, 8], [100, 7], [0x6b, 48], [0x9b, 16], [0x9b, 1], [0xa3, 1], [0x8f, 12], [0xa7, 4]]);
    const s = say(pl);
    expect(s[10]).toContain('4 × 2 × 2 = 16 bytes');
    expect(s[11]).toContain('Plane 0, bit 1 of every pixel, starts at 0x9B + 0 × 8 = 0x9B');
    expect(s[12]).toContain('0x9B + 1 × 8 = 0xA3');
    expect(s[12]).toContain('0xCC gives 1, so the 2 bits make pixel value 3');
    expect(s[14]).toContain('The last line of plane 1, at 0x9B + 3 × 4 = 0xA7');
    // MSBFirst bytes with LSBFirst bits: the leftmost pixel is bit 0 of the unit's last byte
    const mixed = set(bm, { 9: 0 });
    expect(at(mixed)[11]).toEqual([0x86, 1]);
    expect(say(mixed)[11]).toContain('bit 0 of 0x86, the last byte of its 32-bit unit as bytes are MSBFirst');
    for (const b of [bm, pl, mixed]) same(b);
  });

  test('a cut file says where it stops, at every length', () => {
    const b = load('sample.xwd');
    expect(at(b.slice(0, 99))).toEqual([[0, 99]]);
    expect(last(b.slice(0, 99))).toContain('only 99 bytes long; the XWD header needs 100');
    const name = b.slice(0, 105);
    expect(at(name).at(-1)).toEqual([76, 4]);
    expect(say(name)[8]).toContain('“File ”. The file ends at 0x69, before the header size.');
    expect(last(b.slice(0, 0x80))).toContain('at 0xA1, and holds bytes per line × height = 8 × 4 = 32 bytes. The file ends at 0x80, before it.');
    expect(say(b.slice(0, 0x80))[9]).toContain('The file ends at 0x80, inside it.');
    const pix = b.slice(0, 0xb0);
    expect(at(pix).slice(-3)).toEqual([[0xa1, 15], [0xa1, 1], [0x71, 12]]);
    expect(say(pix)[10]).toContain('The file ends at 0xB0, inside it.');
    for (const f of ['sample.xwd', 'presets/truecolor.xwd', 'presets/bitmap.xwd', 'presets/planes.xwd']) {
      const x = load(f);
      for (let n = 1; n < x.length; n++) same(x.slice(0, n));
    }
    const pl = load('presets/planes.xwd');
    expect(last(pl.slice(0, 0xa0))).toContain('Plane 1 would start at 0xA3, but the file ends at 0xA0');
  });

  test('a little-endian header, trailing bytes, and a pixel the colour map does not name', () => {
    const be = load('sample.xwd');
    const le = new Uint8Array(be.length + 3);
    le.set(be);
    const v = new DataView(le.buffer);
    for (let i = 0; i < 25; i++) v.setUint32(i * 4, be[i * 4]! << 24 | be[i * 4 + 1]! << 16 | be[i * 4 + 2]! << 8 | be[i * 4 + 3]!, true);
    for (let i = 0; i < 4; i++) v.setUint32(0x71 + i * 12, i, true);
    expect(say(le)[0]).toContain('reads 117,440,512 big-endian but 7 little-endian');
    expect(say(le)[12]).toContain('entry 0');
    expect(last(le)).toContain('ends the pixel data at 0xC1; the 3 bytes after it, to 0xC4, are not part of the dump');
    const miss = be.slice();
    miss[0xa1] = 9;
    expect(say(miss)[11]).toContain('pixel value 9. No stored colour map entry has pixel value 9');
    for (const b of [le, miss]) same(b);
  });

  test('damaged headers stop with the reason and never step outside the file', () => {
    const b = load('sample.xwd');
    expect(at(set(b, { 1: 6 }))).toEqual([[4, 4]]);
    expect(last(set(b, { 1: 6 }))).toContain('is 6, not 7: this is not an X11 dump');
    expect(last(set(b, { 2: 3 }))).toContain('not one of the three formats');
    expect(last(set(b, { 10: 12 }))).toContain('not all of these are values X defines');
    expect(say(set(b, { 12: 9 }))[5]).toContain('takes 8 bytes, but the header says 9; this walk follows the stored value');
    expect(last(set(b, { 5: 0 }))).toContain('= 8 × 0 = 0 bytes. There are no pixels to read.');
    expect(say(set(b, { 0: 50 }))[1]).toContain('less than the 100 bytes of the header itself');
    expect(say(set(b, { 11: 4 }))[11]).toContain('Pixels of 4 bits share bytes; this walk does not split them');
    const hostile = set(b, { 0: 0xffffffff, 19: 0xffffffff, 12: 0xffffffff, 5: 0xffffffff });
    expect(say(hostile)[8]).toContain('“File Anatomy”, ended by its zero byte. The file ends at 0xC1, before the header size.');
    const xy = set(load('presets/planes.xwd'), { 3: 12, 6: 3 });
    expect(last(xy)).toContain('3 bits into the line');
    expect(last(set(load('presets/planes.xwd'), { 3: 12 }))).toContain('one bit from each of the 12 planes; this walk assembles at most 8');
    for (const x of [hostile, xy, set(b, { 1: 6 }), set(b, { 2: 3 }), set(b, { 5: 0 }), set(b, { 0: 50 }), set(b, { 11: 4 }), set(b, { 13: 9 })]) same(x);
  });

  test('what Xlib and xwud refuse or ignore: short header, bad depth, short lines, x offset in ZPixmap, bits above the depth', () => {
    const b = load('sample.xwd');
    expect(at(set(b, { 0: 50 }))).toEqual([[4, 4], [0, 4]]);
    expect(last(set(b, { 0: 50 }))).toContain('so the dump is not valid: stop here');
    expect(last(set(b, { 3: 0 }))).toContain('X allows depth 1 to 32: stop here');
    expect(last(set(load('presets/bitmap.xwd'), { 3: 3 }))).toContain('but XYBitmap requires depth 1: stop here');
    expect(last(set(b, { 12: 4 }))).toContain('takes 8 bytes, but the header says only 4: X refuses lines shorter than that, so stop here');
    expect(last(set(b, { 11: 40 }))).toContain('but X allows 1 to 32 bits per pixel: stop here');
    // ZPixmap has no left pad: the x offset neither widens the line nor moves the first pixel
    const off = set(b, { 6: 3 });
    expect(say(off)[3]).toContain('The x offset of 3 applies only to the XY formats');
    expect(say(off)[5]).toContain('A line of 8 × 8 = 64 bits');
    expect(at(off)[11]).toEqual([0xa1, 1]);
    const low = set(b, { 3: 4 });
    low[0xa1] = 0xf3;
    expect(say(low)[11]).toContain('pixel value 243; the depth is 4, so only the low 4 bits count: 3.');
    expect(at(low)[12]).toEqual([0x71 + 3 * 12, 12]);
    // xwud colours a 1-bit image by entry position, and only from a 2-entry colour map
    const bm = load('presets/bitmap.xwd');
    const swapped = bm.slice();
    put32(swapped, 0x6b, 1);
    put32(swapped, 0x77, 0);
    expect(at(swapped)[12]).toEqual([0x77, 12]);
    expect(say(swapped)[12]).toContain('xwud draws 1 bits in entry 1 and 0 bits in entry 0, whatever their pixel values');
    expect(say(set(bm, { 19: 0 })).join()).toContain('with no 2-entry colour map stored, 1 bits are black and 0 bits white');
    for (const x of [set(b, { 0: 50 }), set(b, { 3: 0 }), set(b, { 12: 4 }), set(b, { 11: 40 }), off, low, swapped, set(bm, { 19: 0 }), set(bm, { 3: 3 })]) same(x);
  });
});
