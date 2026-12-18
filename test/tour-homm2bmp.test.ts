import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { homm2bmp } from '../src/formats/homm2bmp';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/homm2bmp/' + path));
/** Runs the parser directly: a cut or padded file no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  homm2bmp(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const PRESETS = ['sample.bmp', 'presets/1x1.bmp', 'presets/tall.bmp'];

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

describe('HoMM II BMP read-order tour', () => {
  test('sample: byte 0, the skipped byte, the size check, the first row, the top-left pixel, the bottom row', () => {
    const b = load('sample.bmp');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 1], [1, 1], [2, 4], [6, 8], [6, 1], [0x1e, 8]]);
    const s = say(b);
    expect(s[0]).toContain('21: fheroes2 keeps it as the palette index (33)');
    expect(s[2]).toContain('Width 8 and height 4');
    expect(s[2]).toContain('6 + 8 × 4 = 38 bytes, exactly this file’s size');
    expect(s[3]).toContain('Row 1 is 8 bytes, left to right: 0 white (1), 2 of value 2, 6 transparent');
    expect(s[4]).toContain('02, so fheroes2 draws it with palette index 33');
    expect(s[5]).toContain('0x6 + (4 − 1) × 8 = 0x1E: 0 white (1), 5 of value 2, 3 transparent');
    expect(s[5]).toContain('The pixels end at 0x26, the end of the file');
    expect(say(b)[3]).not.toBe(tour(b, 'tr')[3]!.say);
    expect(tour(b, 'tr')[5]!.say).toContain('0x6 + (4 − 1) × 8 = 0x1E konumunda başlar');
    same(b);
  });

  test('presets: one row ends on the first row; tall reaches row 7; a white and a transparent first pixel', () => {
    const one = load('presets/1x1.bmp');
    expect(at(one)).toEqual([[0, 1], [1, 1], [2, 4], [6, 1], [6, 1], [6, 1]]);
    expect(last(one)).toContain('only one row. The pixels end at 0x7, the end of the file');
    const tall = load('presets/tall.bmp');
    expect(at(tall)).toEqual([[0, 1], [1, 1], [2, 4], [6, 3], [6, 1], [0x18, 3]]);
    expect(say(tall)[4]).toContain('01, so fheroes2 draws it white, palette index 11');
    expect(last(tall)).toContain('Row 7, the bottom row, starts at 0x6 + (7 − 1) × 3 = 0x18: 2 white (1), 1 of value 2');
    const clear = load('presets/tall.bmp');
    clear[6] = 7;
    expect(say(clear)[4]).toContain('07, neither 1 nor 2, so fheroes2 leaves it transparent');
    for (const b of [one, tall, clear]) same(b);
  });

  test('a cut file says how many whole rows are left', () => {
    const b = load('sample.bmp');
    expect(last(b.slice(0, 3))).toContain('only 3 bytes long; the header needs 6');
    expect(at(b.slice(0, 3))).toEqual([[0, 3]]);
    expect(last(b.slice(0, 6))).toContain('ends at 0x6, right after the header');
    const mid = b.slice(0, 0x10);
    expect(say(mid)[2]).toContain('but this file is 16 bytes, and fheroes2 rejects it');
    const cut = b.slice(0, 0xa);
    expect(say(cut)[3]).toContain('the file ends after 4 of its 8 bytes');
    expect(at(cut).at(-1)).toEqual([6, 4]);
    expect(last(cut)).toContain('only 0 whole rows are here');
    expect(at(mid).at(-1)).toEqual([0xe, 2]);
    expect(last(mid)).toContain('the file ends at 0x10: only 1 whole row is here');
    const two = b.slice(0, 0x16);
    expect(at(two).at(-1)).toEqual([0xe, 8]);
    expect(last(two)).toContain('only 2 whole rows are here');
    const part = b.slice(0, 0x20);
    expect(at(part).at(-1)).toEqual([0x1e, 2]);
    expect(last(part)).toContain('0x6 + 4 × 8 = 0x26, but the file ends at 0x20: only 3 whole rows');
    for (const x of [cut, mid, two, part]) same(x);
  });

  test('bytes after the pixels and empty images are said', () => {
    const b = new Uint8Array([...load('sample.bmp'), 9, 9, 9]);
    expect(at(b).at(-1)).toEqual([0x26, 3]);
    expect(say(b)[2]).toContain('but this file is 41 bytes, and fheroes2 rejects it');
    expect(last(b)).toContain('The pixels end at 0x26, but 3 bytes follow up to 0x29');
    expect(say(b)[5]).not.toContain('the end of the file');
    const empty = load('presets/tall.bmp').slice(0, 6);
    put16(empty, 2, 0);
    expect(at(empty)).toEqual([[0, 1], [1, 1], [2, 4], [2, 4]]);
    expect(last(empty)).toContain('no pixels to read');
    const wide = new Uint8Array([...empty, 5, 5, 5, 5]);
    expect(at(wide).slice(-2)).toEqual([[2, 4], [6, 4]]);
    expect(last(wide)).toContain('The pixels end at 0x6, but 4 bytes follow up to 0xA');
    for (const x of [b, empty, wide]) same(x);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length + 2; n++) same(n <= whole.length ? whole.slice(0, n) : new Uint8Array([...whole, ...Array(n - whole.length).fill(0)]));
    }
  });

  test('hostile sizes do not throw or run long', () => {
    const big = new Uint8Array(4 << 20);
    put16(big, 2, 0xffff);
    put16(big, 4, 0xffff);
    const start = performance.now();
    same(big);
    expect(last(big)).toContain('only 64 whole rows are here');
    for (const p of PRESETS) {
      const b = load(p);
      put16(b, 2, 0xffff);
      put16(b, 4, 0xffff);
      same(b);
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
