import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { agg, aggHash } from '../src/formats/agg';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/agg/' + path));
/** Runs the AGG parser directly: a cut archive no longer matches AGG, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  agg(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);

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

/** An archive of `files` (name, data) packed back to back after the table, names at the end. */
function archive(files: [string, number][]) {
  const n = files.length;
  const data = files.reduce((s, f) => s + f[1], 0);
  const b = new Uint8Array(2 + 12 * n + data + 15 * n);
  b[0] = n & 255;
  b[1] = n >> 8;
  let p = 2 + 12 * n;
  const names = b.length - 15 * n;
  files.forEach(([name, size], i) => {
    const no = names + 15 * i;
    b.set(Array.from(name, (c) => c.charCodeAt(0)), no);
    put32(b, 2 + 12 * i, aggHash(b, no, name.length));
    put32(b, 6 + 12 * i, p);
    put32(b, 10 + 12 * i, size);
    b.fill(0x41, p, p + size);
    p += size;
  });
  return b;
}

describe('AGG read-order tour', () => {
  test('sample: count, table, the name block at the end, each name with its hash and entry, file 1, then the last file', () => {
    const b = load('sample.agg');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 2], [2, 36], [0x5b, 45], [0x5b, 13], [2, 4], [6, 8], [0x6a, 13], [0x0e, 4], [0x12, 8], [0x79, 13], [0x1a, 4], [0x1e, 8], [0x26, 25], [0x4f, 12]]);
    const s = say(b);
    expect(s[0]).toContain('3 × 12 = 36 bytes and the names 3 × 15 = 45; together 81, less than the file’s 136 bytes');
    expect(s[2]).toContain('136 − 45 = 0x5B');
    expect(s[3]).toContain('README.TXT');
    expect(s[4]).toContain('shift the hash left by 5 bits and add the hash shifted right by 25');
    expect(s[4]).toContain('README.TXT gives 0x9266B958; entry 1 at 0x2 stores 0x9266B958: they match');
    expect(s[5]).toContain('offset 0x26 and size 25 bytes: README.TXT ends at 0x26 + 25 = 0x3F');
    expect(s[12]).toContain('sends the reader to 0x26 for 25 bytes');
    expect(s[13]).toContain('RAMP.BIN at 0x4F + 12 = 0x5B, exactly where the name block starts. No byte');
    expect(tour(b, 'tr')[4]!.say).toContain('README.TXT için sonuç 0x9266B958');
    same(b);
  });

  test('single: one entry, file 1 is also the last', () => {
    const b = load('presets/single.agg');
    expect(at(b)).toEqual([[0, 2], [2, 12], [0x1a, 15], [0x1a, 13], [2, 4], [6, 8], [0x0e, 12], [0x0e, 12]]);
    expect(say(b)[4]).toContain('HELLO.TXT gives 0xD5D79CE9');
    same(b);
  });

  test('gap: an empty first file and 6 bytes no entry points to', () => {
    const b = load('presets/gap.agg');
    expect(at(b).slice(-3)).toEqual([[6, 8], [0x1a, 6], [0x20, 12]]);
    const s = say(b);
    expect(s.at(-3)).toContain('EMPTY.DAT by name: its size is 0');
    expect(s.at(-2)).toContain('the 6 bytes at 0x1A');
    expect(s.at(-1)).not.toContain('No byte');
    same(b);
  });

  test('badhash: the tour stops at the entry whose hash does not match', () => {
    const b = load('presets/badhash.agg');
    expect(at(b)).toEqual([[0, 2], [2, 24], [0x22, 30], [0x22, 13], [2, 4], [6, 8], [0x31, 13], [0x0e, 4]]);
    expect(last(b)).toContain('TWO.TXT the same way: 0x1DF578AC; entry 2 at 0xE stores 0x1DF522F6: they differ, so fheroes2 rejects');
    same(b);
  });

  test('cut at several points: the size check or a missing name ends the tour', () => {
    const b = load('sample.agg');
    expect(at(b.slice(0, 1))).toEqual([[0, 1]]);
    expect(last(b.slice(0, 1))).toContain('only 1 byte long');
    // 81 bytes are not enough for 3 × 27
    expect(at(b.slice(0, 81))).toEqual([[0, 2]]);
    expect(last(b.slice(0, 81))).toContain('together 81, not less than the file’s 81 bytes, so fheroes2 rejects');
    // cut inside the names: the name block now starts inside file data
    for (const cut of [82, 100, 120, 135]) {
      const c = b.slice(0, cut);
      expect(at(c).slice(0, 3)).toEqual([[0, 2], [2, 36], [cut - 45, 45]]);
      expect(last(c)).toMatch(/no printable, zero-ended 8\.3 name|they differ/);
      same(c);
    }
  });

  test('zero count, duplicate names, an offset past the end, an entry outside the data area', () => {
    const z = new Uint8Array(10);
    expect(at(z)).toEqual([[0, 2]]);
    expect(last(z)).toContain('the archive holds no file');

    const d = archive([['A.TXT', 3], ['A.TXT', 3]]);
    expect(at(d).at(-1)).toEqual([d.length - 15, 13]);
    expect(last(d)).toContain('Name 2 at');
    expect(last(d)).toContain('repeats name 1');
    same(d);

    const p = archive([['A.TXT', 3]]);
    put32(p, 6, 0x1000);
    const s = say(p);
    expect(s[5]).toContain('That is outside the data area, 0xE to 0x11');
    expect(s[6]).toContain('its offset 0x1000 lies past the end of the file at 0x20');
    same(p);
  });

  test('many entries: four checked one by one, the rest in one step, or the first bad one named', () => {
    const files = Array.from({ length: 30 }, (_, i): [string, number] => [`F${i}.BIN`, i % 3]);
    const b = archive(files);
    const s = say(b);
    expect(at(b)[15]).toEqual([2 + 48, 26 * 12]);
    expect(s[15]).toContain('Check entries 5 to 30 the same way against names 5 to 30: all their hashes match');
    expect(s.at(-2)).toContain('F0.BIN by name: its size is 0');
    expect(last(b)).toContain('F29.BIN');
    same(b);

    put32(b, 2 + 12 * 20, 1);
    expect(at(b).slice(-2)).toEqual([[50, 16 * 12], [2 + 12 * 20, 4]]);
    expect(last(b)).toContain('Entry 21 at 0xF2 stores 0x1, but F20.BIN hashes to');
    same(b);

    const big = archive(Array.from({ length: 3000 }, (_, i): [string, number] => [`N${i}.X`, 1]));
    expect(tour(big).length).toBe(18);
    same(big);
  });

  test('verifier regressions: hash is a shift-add, not a rotation; summaries, duplicates, overlaps and Turkish suffixes', () => {
    // fheroes2: hash = (hash << 5) + (hash >> 25); a true 5-bit rotation would give 0x92148408 for README.TXT
    const name = new TextEncoder().encode('README.TXT');
    expect(aggHash(name, 0, name.length)).toBe(0x9266b958);

    const files = Array.from({ length: 8 }, (_, i): [string, number] => [`F${i}.BIN`, 3]);
    // a bad hash on entry 5 needs no summary step: none of zero length
    const b5 = archive(files);
    put32(b5, 2 + 12 * 4, 1);
    expect(at(b5).slice(-2)).toEqual([[0x2a, 8], [0x32, 4]]);
    same(b5);

    // a repeated name past entry 4: its hash is checked first, then the summary and the repeat
    const d = archive(files);
    const no = d.length - 15 * 8 + 15 * 5;
    d.fill(0, no, no + 15);
    d.set(Array.from('F0.BIN', (c) => c.charCodeAt(0)), no);
    put32(d, 2 + 12 * 5, aggHash(d, no, 6));
    expect(at(d).slice(-2)).toEqual([[50, 12], [no, 13]]);
    expect(say(d).at(-2)).toContain('Check entry 5 the same way: its hash matches its name');
    expect(last(d)).toContain('repeats name 1');
    same(d);

    // five files: the summary names one entry
    const f5 = archive(files.slice(0, 5));
    expect(say(f5)).toContainEqual(expect.stringContaining('Check entry 5 the same way'));
    same(f5);

    // the last file runs past the end of the file
    const h = archive(files);
    put32(h, 2 + 12 * 7 + 8, 0x100000);
    expect(last(h)).toContain(`past the end of the file at 0x${h.length.toString(16).toUpperCase()}`);
    same(h);

    // 27n + 1 bytes pass the size check, yet the names share the table's last byte
    const o = new Uint8Array(28);
    o[0] = 1;
    expect(say(o)[2]).toContain('the names share the table’s last 1 byte');
    expect(tour(o, 'tr')[2]!.say).toContain('tablonun son 1 byte’ıyla çakışır');

    expect(tour(load('presets/gap.agg'), 'tr').at(-2)!.say).toContain('0x1A konumundaki 6 byte’lık alanı');
    expect(tour(load('sample.agg'), 'tr')[0]!.say).toContain('boyut denetiminden geçer');
  });
});
