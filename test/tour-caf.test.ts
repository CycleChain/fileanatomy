import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';

const load = (p: string) => new Uint8Array(readFileSync('samples/caf/' + p));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const PRESETS = ['sample.caf', 'presets/aac.caf', 'presets/ima4.caf', 'presets/stream.caf', 'presets/surround.caf', 'presets/sampler.caf'];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

describe('CAF read-order tour', () => {
  test('PCM: header, desc, its sums, chan, info, data, first and last frame', () => {
    const b = load('sample.caf');
    expect(at(b)).toEqual([[0, 8], [8, 44], [36, 16], [52, 12], [76, 12], [137, 16], [153, 2], [951, 2]]);
    const s = tour(b).map((x) => x.say);
    expect(s[2]).toContain('1 × 2 = 2');
    expect(s[2]).toContain('They match');
    expect(s[5]).toContain('800 / 2 = 400 frames. Duration: 400 / 8,000 = 0.05 s');
    expect(s[7]).toContain('0x99 + 399 × 2 = 0x3B7');
    expect(s[7]).toContain('0x3B9, the end of the file');
    b.set([0x80, 0x00], 153);
    expect(tour(b)[6]!.say).toContain('80 00 = −32,768');
    expect(tour(b, 'tr')[6]!.say).toContain('80 00 = −32.768');
  });

  test('AAC: the packet table splits the audio', () => {
    const s = tour(load('presets/aac.caf')).map((x) => x.say);
    expect(s[2]).toContain('only the packet table');
    expect(s[5]).toContain('6,144 in all. Duration: 3,200 / 16,000 = 0.2 s');
    expect(s[6]).toContain('The first entry, 04, is 4 bytes. The 6 entries add up to 777 bytes.');
    expect(s[7]).toContain('adds up to exactly that');
    expect(s.at(-1)).toContain('The last of the 6 takes 154 bytes');
  });

  test('data before its packet table is remembered and read last', () => {
    const b = load('presets/aac.caf');
    // swap pakt (at 127, 45 bytes) and data
    const c = new Uint8Array([...b.subarray(0, 127), ...b.subarray(172), ...b.subarray(127, 172)]);
    const s = tour(c);
    expect(s.find((x) => x.o === 127)!.say).toContain('remember where it starts');
    expect(s.at(-1)!.say).toContain('The last of the 6 takes 154 bytes');
    same(c);
  });

  test('IMA: constant packets need no table; a stream has no size; 5.1 frames', () => {
    expect(tour(load('presets/ima4.caf'))[2]!.say).toContain('packet k starts at k × 68');
    expect(tour(load('presets/ima4.caf'))[5]!.say).toContain('476 / 68 = 7 packets; × 64 = 448 frames');
    const st = tour(load('presets/stream.caf')).map((x) => x.say);
    expect(st[4]).toContain('its size is −1, which means not known');
    expect(st.at(-1)).toContain('The chunk ends at the end of the file');
    expect(tour(load('presets/surround.caf')).at(-2)!.say).toContain('channel 6 ');
  });

  test('missing pieces are said', () => {
    const b = load('sample.caf');
    expect(tour(b.slice(0, 137)).at(-1)!.say).toContain('no audio to play');
    expect(tour(new Uint8Array([...b.subarray(0, 8), ...b.subarray(137)])).at(-1)!.say).toContain('Without a desc chunk');
    const a = load('presets/aac.caf');
    expect(tour(new Uint8Array([...a.subarray(0, 127), ...a.subarray(172)])).at(-1)!.say).toContain('There is no pakt chunk');
  });

  test('every cut of every sample, and long runs, keep both languages on the same bytes', () => {
    for (const p of PRESETS) {
      const b = load(p);
      same(b);
      for (let n = 9; n < b.length; n += n < 220 ? 1 : 29) same(b.slice(0, n));
    }
    const b = load('sample.caf');
    const free = [...Array.from('free', (c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, 0];
    const many = new Uint8Array([...b.subarray(0, 52), ...Array.from({ length: 50 }, () => free).flat(), ...b.subarray(137)]);
    expect(tour(many)[8]!.say).toContain('The next 45 chunks (free)');
    same(many);
  });
});
