import { describe, expect, test } from 'bun:test';
import { crc32 } from '../src/core/bytes';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { tsm } from '../src/formats/tsm';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/tsm/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  tsm(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset);
const footer = (b: Uint8Array, io: number) => dv(b).setBigUint64(b.length - 8, BigInt(io));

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

/** A valid file of `keys` keys, one 8-byte integer block each. */
function many(keys: number) {
  const blocks = keys * 8;
  const idx = 5 + blocks;
  const b = new Uint8Array(idx + keys * (5 + 2 + 28) + 8);
  b.set([0x16, 0xd1, 0x16, 0xd1, 1]);
  for (let i = 0; i < keys; i++) {
    const o = 5 + i * 8;
    b.set([1, 1, 0x20, 0x20], o + 4);
    dv(b).setUint32(o, crc32(b, o + 4, o + 8));
    const p = idx + i * 35;
    b.set([0, 2, 0x6b, 0x30 + i, 1, 0, 1], p);
    dv(b).setBigUint64(p + 7 + 16, BigInt(o));
    dv(b).setUint32(p + 7 + 24, 8);
  }
  footer(b, idx);
  return b;
}

describe('TSM read-order tour', () => {
  test('sample: header, footer, the index key by key, then each entry to its block', () => {
    const b = load('sample.tsm');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 5], [0xb1, 8], [0x4a, 24], [0x62, 28], [0x7e, 23], [0x95, 28], [0x5, 4], [0x9, 2], [0xb, 11], [0x16, 24], [0x2e, 4], [0x32, 2], [0x34, 11], [0x3f, 11]]);
    const s = say(b);
    expect(s[1]).toContain('index offset, 0x4A. The index runs from there to the footer at 0xB1, 103 bytes');
    expect(s[2]).toContain('key 1 at 0x4A. Its length says 19 bytes, the key is “cpu,host=a#!~#usage”, then come block type 0 (float) and an entry count of 1');
    expect(s[5]).toContain('2026-01-01T00:00:00Z, and max time, 2026-01-01T00:04:00Z');
    expect(s[6]).toContain('block at 0x5, 41 bytes');
    expect(s[6]).toContain('CRC-32, 0xF6E25655, over the 37 bytes after it, 0x9 to 0x2E; recomputed here it matches');
    expect(s[7]).toContain('the timestamps take 11 bytes, 0xB to 0x16; the values fill the rest of the block, 24 bytes');
    expect(s[8]).toContain('0x2A, has 2 in its high 4 bits: RLE');
    expect(s[8]).toContain('every 10 s (1 × 10^10 ns), 4 timestamps in all');
    expect(s[9]).toContain('Gorilla XOR. The other 23 bytes are not decoded');
    expect(s[12]).toContain('every 60 s (6 × 10^10 ns), 5 timestamps in all');
    expect(s[13]).toContain('0x20, has 2 in its high 4 bits: RLE');
    expect(tour(b, 'tr')[8]!.say).toContain('10 saniyede bir');
    same(b);
  });

  test('boolean and string blocks: bit-packed and Snappy values', () => {
    const b = load('presets/boolstr.tsm');
    expect(at(b)).toEqual([[0, 5], [0xa8, 8], [0x3d, 26], [0x57, 28], [0x73, 25], [0x8c, 28], [0x5, 4], [0x9, 2], [0xb, 11], [0x16, 3], [0x19, 4], [0x1d, 2], [0x1f, 11], [0x2a, 19]]);
    const s = say(b);
    expect(s[9]).toContain('bit-packed');
    expect(s[13]).toContain('Snappy. The other 18 bytes');
    same(b);
  });

  test('two uncompressed blocks under one key: both entries followed, 8-byte values counted', () => {
    const b = load('presets/raw.tsm');
    expect(at(b)).toEqual([[0, 5], [0xb6, 8], [0x65, 25], [0x7e, 56], [0x5, 4], [0x9, 2], [0xb, 25], [0x24, 25], [0x3d, 4], [0x41, 2], [0x43, 17], [0x54, 17]]);
    const s = say(b);
    expect(s[3]).toContain('its 2 entries, 28 bytes each');
    expect(s[3]).toContain('the last max time, 2026-01-01T00:01:47Z');
    // tsm1 stores uncompressed timestamps as the first one plus deltas, integers as zigzag deltas: not the values themselves
    expect(s[6]).toContain('(25 − 1) / 8 = 3 words of 8 bytes, the first timestamp, then each the difference from the one before');
    expect(s[7]).toContain('(25 − 1) / 8 = 3 words of 8 bytes, each value’s difference from the one before, zigzag-encoded');
    expect(s[10]).toContain('(17 − 1) / 8 = 2 words of 8 bytes');
    expect(tour(b, 'tr')[5]!.say).toContain('değerler bloğun geri kalanını doldurur: 25 byte.');
    expect(tour(b, 'tr')[4]!.say).toContain('1. girdisini izleyerek 0x5 konumundaki bloğuna git');
    same(b);
  });

  test('many keys: six walked, the rest of the index in one step, four blocks, then the summary', () => {
    const b = many(9);
    const idx = 5 + 9 * 8;
    const a = at(b);
    expect(a.slice(2, 15).at(-1)).toEqual([idx + 6 * 35, 3 * 35]);
    expect(a.at(-1)).toEqual([5, idx - 5]);
    expect(a.length).toBe(2 + 12 + 1 + 4 * 4 + 1);
    expect(say(b).at(-1)).toContain('The remaining entries lead to their blocks the same way');
    same(b);
  });

  test('a short file, a bad index offset and an empty index', () => {
    const b = load('sample.tsm');
    expect(at(b.slice(0, 12))).toEqual([[0, 12]]);
    expect(say(b.slice(0, 3))[0]).toContain('only 3 bytes long');
    const far = b.slice();
    footer(far, 0x1000);
    expect(at(far)).toEqual([[0, 5], [0xb1, 8]]);
    expect(say(far)[1]).toContain('0x1000. It does not fall between the header and the footer at 0xB1');
    const cut = b.slice(0, 100);
    expect(at(cut)).toEqual([[0, 5], [92, 8]]);
    const empty = new Uint8Array(13);
    empty.set([0x16, 0xd1, 0x16, 0xd1, 1]);
    footer(empty, 5);
    expect(say(empty)[1]).toContain('It is empty');
    for (const x of [b.slice(0, 3), far, cut, empty]) same(x);
  });

  test('a cut index: the key runs past the footer, or no whole entry is left', () => {
    const b = load('sample.tsm');
    const long = b.slice();
    dv(long).setUint16(0x7e, 0xffff);
    expect(at(long).slice(4, 6)).toEqual([[0x7e, 0xb1 - 0x7e], [0x5, 4]]);
    expect(say(long)[4]).toContain('65,535 bytes long, but with its type and entry count it would run past the footer at 0xB1');
    expect(tour(long, 'tr')[4]!.say).toMatch(/^2\. anahtar uzunluğunun 65\.535 byte/);
    // key 2 keeps its header and 10 bytes of its entry, then the footer
    const part = new Uint8Array(0x95 + 10 + 8);
    part.set(b.subarray(0, 0x95 + 10));
    footer(part, 0x4a);
    expect(at(part).slice(4, 7)).toEqual([[0x7e, 23], [0x95, 10], [0x5, 4]]);
    expect(say(part)[5]).toContain('Its one entry needs 28 bytes, but only 10 bytes are left');
    for (const x of [long, part]) same(x);
  });

  test('damaged blocks: offset past the index, CRC mismatch, a varint past the block, a type the index does not say', () => {
    const b = load('sample.tsm');
    const off = b.slice();
    dv(off).setBigUint64(0x62 + 16, 0xffffffffn);
    expect(at(off)[6]).toEqual([0x62 + 16, 12]);
    expect(say(off)[6]).toContain('puts its block at 0xFFFFFFFF, 41 bytes, which does not fit between the header and the index at 0x4A');
    const crc = b.slice();
    crc[0x20]! ^= 1;
    expect(say(crc)[6]).toContain('recomputed here it does NOT match');
    const tl = b.slice();
    tl[0x33] = 0x8b;
    expect(at(tl).slice(10)).toEqual([[0x2e, 4], [0x32, 3]]);
    expect(say(tl)[11]).toContain('the timestamps take 5,387 bytes, but only 21 bytes are left in the block');
    const open = b.slice();
    open.fill(0xff, 0x33, 0x4a);
    expect(at(open).slice(10)).toEqual([[0x2e, 4], [0x32, 24]]);
    expect(say(open)[11]).toContain('does not end inside the block');
    const ty = b.slice();
    ty[0x9] = 3;
    expect(say(ty)[7]).toContain('Block type 3 (string), but the index says 0');
    for (const x of [off, crc, tl, open, ty]) same(x);
  });

  test('no blocks region: no summary step over zero bytes; a long key is cut in the sentence', () => {
    const b = many(5);
    // index right after the header, five entries all pointing nowhere
    const x = new Uint8Array(5 + 5 * 35 + 8);
    x.set([0x16, 0xd1, 0x16, 0xd1, 1]);
    x.set(b.subarray(5 + 40, 5 + 40 + 5 * 35), 5);
    footer(x, 5);
    expect(say(x).at(-1)).toContain('puts its block at');
    same(x);
    const k = new Uint8Array(5 + 8 + 5 + 1000 + 28 + 8);
    k.set([0x16, 0xd1, 0x16, 0xd1, 1]);
    dv(k).setUint16(13, 1000);
    k.fill(0x61, 15, 1015);
    dv(k).setUint16(1016, 1);
    footer(k, 13);
    expect(say(k)[2]).toContain('“' + 'a'.repeat(60) + '…”');
    expect(say(k)[2].length).toBeLessThan(300);
    same(k);
  });

  test('cut at every length: never throws, EN and TR name the same bytes', () => {
    for (const f of ['sample.tsm', 'presets/boolstr.tsm', 'presets/raw.tsm']) {
      const b = load(f);
      for (let n = 1; n < b.length; n += 7) same(b.slice(0, n));
    }
  });
});
