import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/rf64/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(1);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

describe('RF64 / BW64 read-order tour', () => {
  test('RF64: the 32-bit size points to ds64, whose values drive the walk', () => {
    const b = load('sample.wav');
    expect(at(b)).toEqual([[0, 12], [4, 4], [0xc, 36], [0x30, 8], [0x2be, 8], [0x2c6, 16], [0x2ce, 8], [0x2d6, 8], [0x2de, 2], [0x5fc, 2]]);
    const s = tour(b).map((x) => x.say);
    expect(s[0]).toContain('“RF64”');
    expect(s[1]).toContain('take the 64-bit value from the ds64 chunk');
    expect(s[2]).toContain('1,526 + 8 = 1,534');
    expect(s[2]).toContain('800 bytes for data and 400 for the sample count');
    expect(s[7]).toContain('800 bytes of audio (the size in ds64)');
    expect(s[9]).toContain('0x5FE, the end of the file');
  });

  test('BW64: the dummy is not read as a sample count; the table names its chunk', () => {
    const s = tour(load('presets/size-table.wav')).map((x) => x.say);
    expect(s[2]).toContain('its table gives the size of axml');
    expect(s[2]).not.toContain('sample count');
    expect(s.at(-1)).toContain('0x430 + 447 + 1 pad byte = 0x5F0, the end of the file');
  });

  test('µ-law: the sample count of fact comes from ds64', () => {
    expect(tour(load('presets/mu-law.wav')).some((x) => x.say.startsWith('fact chunk at 0x4A: 400 samples per channel'))).toBe(true);
  });

  test('a missing ds64 is said, and the walk goes on', () => {
    const b = load('sample.wav');
    b.set([0x78], 12);
    expect(tour(b)[1]!.say).toContain('a strict reader stops here');
    same(b);
  });

  test('an outer size that ends before ds64 leaves no broken step', () => {
    const b = load('sample.wav');
    b.set([1, 0, 0, 0], 20);
    b.set([0xff, 0xff, 0xff, 0x7f], 16);
    same(b);
  });

  test('every sample, and its truncations, name the same bytes in both languages', () => {
    for (const p of ['sample.wav', 'presets/bw64-adm.wav', 'presets/size-table.wav', 'presets/mu-law.wav', 'presets/stereo-24bit.wav']) {
      const b = load(p);
      same(b);
      for (let n = 12; n < 130; n++) same(b.slice(0, n));
    }
  });
});
