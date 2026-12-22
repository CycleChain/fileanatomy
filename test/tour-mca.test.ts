import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { translator } from '../src/core/i18n';
import { builder, MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { mca } from '../src/formats/mca';

const load = (p: string) => new Uint8Array(readFileSync('samples/mca/' + p));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  mca(b, B);
  return B.done(b).tour ?? [];
};

test('sample: tables, then each chunk from its entry to its data, then the free sector', () => {
  const b = load('sample.mca');
  expect(parse(b).tour).toEqual(tour(b));
  const s = tour(b);
  expect(s.map((x) => [x.o, x.n])).toEqual([[0, 4096], [4, 4], [0x1004, 4], [0x2000, 5], [0x2005, 178], [0x10c, 4], [0x110c, 4], [0x4000, 5], [0x4005, 174], [0x3000, 4096]]);
  expect(s[1]!.say).toBe('Entry 1 is chunk x = 1 mod 32 = 1, z = 1 div 32 = 0. Its first 3 bytes give sector 2, and 2 × 4096 = 0x2000; its last byte reserves 1 sector, 4,096 bytes.');
  expect(s[4]!.say).toContain('inflates to 221 bytes of NBT with xPos 33 and zPos -32');
  expect(s[9]!.say).toContain('it is free');
});

test('chunks past the third are one step; a lost entry says why', () => {
  const s = tour(load('presets/compression.mca')).map((x) => x.say);
  expect(s.at(-1)).toBe('The other 3 chunks are found and read the same way, between 0x5000 and 0x8000.');
  expect(tour(load('presets/damaged.mca')).at(-1)!.say).toContain('Sector 99 would start at 0x63000, past the end of the file.');
});

test('both languages take the same steps, inside the file, whole and cut', () => {
  for (const p of ['sample.mca', 'presets/compression.mca', 'presets/mcregion.mcr', 'presets/damaged.mca']) {
    const whole = load(p);
    for (const n of [3, 4000, 4096, 6000, 8192, 8194, 8200, 8300, 12288, 16390, 20481, whole.length]) {
      const b = whole.slice(0, n);
      const [en, tr] = [tour(b), tour(b, 'tr')];
      expect(en.length).toBeLessThan(MAX_STEPS);
      expect(tr.map((x) => [x.o, x.n])).toEqual(en.map((x) => [x.o, x.n]));
      en.forEach((x, i) => {
        expect(x.o + x.n).toBeLessThanOrEqual(b.length);
        expect(tr[i]!.say).not.toBe(x.say);
        expect(x.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
      });
    }
  }
});
