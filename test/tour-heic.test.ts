import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync('samples/heic/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const [en, tr] = [tour(b), tour(b, 'tr')];
  expect(en.length > 0 && en.length <= MAX_STEPS).toBe(true);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

describe('HEIC read-order tour', () => {
  test('sample: the grid is read first, then what hangs on it, then its first tile', () => {
    const b = load('sample.heic');
    const s = says(b);
    const order = ['The heic brand says the image is coded with HEVC', 'handler type pict', 'has item ID 5', 'item 5 has type grid', 'ipma links item 5', 'the image is 120 × 100 pixels', 'colour by code numbers', '3 channels', 'angle 0, so the image is not turned',
      'item 5 is built from 4 items, in this order: 1, 2, 3, 4', 'item 6 is a thumbnail of item 5', 'item 7, of type Exif, holds metadata about item 5', 'iloc (version 1)', 'construction method 1 counts from the start of the idat data',
      'the grid description of item 5 (not pixels)', 'item 1 has type hvc1', 'ipma links item 1', 'HEVC profile 3, 8 luma bits', '64 × 64 pixels', 'colour by code numbers', '3 channels', 'construction method 0', 'the first coded byte of item 1', 'a slice of an IDR picture'];
    expect(s).toHaveLength(order.length + 1); // one step more: meta itself
    order.forEach((text, i) => expect(s[i ? i + 1 : 0]).toContain(text));
    const grid = s.find((x) => x.includes('grid description'))!;
    expect(grid).toContain('2 rows, 2 columns. The whole image is 120 × 100 pixels.');
    expect(grid).toContain('The tiles are 64 × 64 pixels each and are laid out row by row; together they cover 128 × 128, so the reader cuts off what is too much on the right and at the bottom.');
    // the bytes of the last step: a 4-byte length and the 2-byte NAL unit header
    const last = tour(b).at(-1)!;
    expect(last.n).toBe(6);
    expect((b[last.o + 4]! >> 1) & 63).toBe(20);
    same(b);
  });

  test('presets: transforms, light levels, alpha and metadata are told', () => {
    for (const [p, ...texts] of [
      ['single', 'meta has no iref box'],
      ['rotated', 'crop the picture to a clean area of 48 × 40 pixels', 'turn the image 270° anticlockwise', 'mirror the image left to right'],
      ['hdr10', 'The heix brand', '10 luma bits', 'at most 1,000 cd/m², the average at most 400', 'from 0.005 to 1000 cd/m²'],
      ['alpha', 'item 2 is an auxiliary image of item 1, here its alpha plane', 'item 2, the alpha plane'],
      ['metadata', 'item 2, of type Exif, holds metadata', 'item 3, of type mime, holds metadata'],
    ]) {
      const b = load(`presets/${p}.heic`);
      for (const text of texts) expect(says(b).filter((x) => x.includes(text))).toHaveLength(1);
      same(b);
    }
  });

  test('mif1 alone names no codec; behind it a HEVC brand is told instead', () => {
    const b = load('presets/single.heic');
    b.set(chars('mif1'), 8);
    expect(says(b)[0]).toContain('The heic brand says');
    b.set(chars('mif1miafMiHBmiaf'), 16);
    expect(says(b)[0]).toContain('The mif1 brand says this is a HEIF image, without naming a codec');
    expect(parse(b).fmt).toBe('HEIC');
    same(b);
  });

  test('a still image that also has a moov is read as the image', () => {
    const b = new Uint8Array([...load('presets/single.heic'), 0, 0, 0, 8, ...chars('moov')]);
    expect(says(b).some((x) => x.includes('the first coded byte of item 1'))).toBe(true);
    same(b);
  });

  test('truncated and damaged: never throws, both languages on the same bytes', () => {
    const b = load('sample.heic');
    for (let n = 16; n <= b.length; n += 5) same(b.slice(0, n));
    for (const c of mutations(b, 300)) {
      const en = tour(c);
      expect(tour(c, 'tr').map((x) => [x.o, x.n])).toEqual(en.map((x) => [x.o, x.n]));
      for (const x of en) expect(x.o >= 0 && x.n > 0 && x.o + x.n <= c.length && !/undefined|NaN/.test(x.say)).toBe(true);
    }
  });
});
