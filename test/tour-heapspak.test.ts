import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { heapspak } from '../src/formats/heapspak';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/heapspak/' + path));
/** Runs the parser directly: a cut pak may no longer match, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  heapspak(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const HEADER = [[0, 3], [3, 1], [4, 4], [8, 4]];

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

/** A pak with a root directory of `n` files named "f", each 0 bytes at position 0; header size fits the tree exactly. */
function many(n: number) {
  const tree = 6 + n * 15;
  const b = new Uint8Array(12 + tree + 4);
  b.set([0x50, 0x41, 0x4b, 0]);
  put32(b, 4, tree + 16);
  b[13] = 1;
  put32(b, 14, n);
  for (let i = 0; i < n; i++) b.set([1, 0x66, 0], 18 + i * 15);
  b.set([0x44, 0x41, 0x54, 0x41], 12 + tree);
  return b;
}

describe('Heaps PAK read-order tour', () => {
  test('sample: header, the tree entry by entry, DATA, the first file at header size + position, the last file', () => {
    const b = load('sample.pak');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0xc, 6], [0x12, 10], [0x1c, 23], [0x33, 23], [0x4a, 4], [0x4e, 25], [0x67, 16]]);
    const s = say(b);
    expect(s[2]).toContain('78 − 16 = 62 bytes');
    expect(s[2]).toContain('78 − 4 = 0x4A');
    expect(s[3]).toContain('78 + 41 = 0x77, the end of the file');
    expect(s[4]).toContain('no name (the root), flags 0x1: a directory with 2 entries');
    expect(s[5]).toContain('“text”, flags 0x1: a directory with 1 entry, which follows');
    expect(s[6]).toContain('“hello.txt” (path text/hello.txt), flags 0x0: a file with a 32-bit data position: 0, size 25 bytes, Adler-32 checksum 0x7353088D');
    expect(s[8]).toContain('“DATA” closes the header');
    expect(s[9]).toContain('78 + 0 = 0x4E. Read its 25 bytes. Their Adler-32 is 0x7353088D, the stored checksum');
    expect(s[10]).toContain('“tiles.bin”: 78 + 25 = 0x67, 16 bytes up to 0x77');
    expect(tour(b, 'tr')[5]!.say).toContain('1 girdili bir dizin; girdisi hemen');
    same(b);
  });

  test('aligned: the zero padding before DATA, positions on 16-byte steps', () => {
    const b = load('presets/aligned.pak');
    expect(at(b)).toEqual([...HEADER, [0xc, 6], [0x12, 10], [0x1c, 23], [0x33, 23], [0x4a, 2], [0x4c, 4], [0x50, 25], [0x70, 16]]);
    expect(say(b)[8]).toContain('Skip the 2 bytes from 0x4A to the DATA marker: zero bytes');
    expect(tour(b, 'tr')[8]!.say).toContain('DATA işaretçisine kadar olan 2 byte’ı atla');
    expect(last(b)).toContain('80 + 32 = 0x70');
    same(b);
  });

  test('wide: an 8-byte double position', () => {
    const b = load('presets/wide.pak');
    expect(at(b)).toEqual([...HEADER, [0xc, 6], [0x12, 25], [0x2b, 27], [0x46, 4], [0x4a, 24], [0x62, 16]]);
    expect(say(b)[6]).toContain('flags 0x2: a file whose data position is an 8-byte double (bit 1): 24, size 16 bytes');
    same(b);
  });

  test('nested: children follow their directory, the empty directory, the file that ends last', () => {
    const b = load('presets/nested.pak');
    expect(at(b)).toEqual([...HEADER, [0xc, 6], [0x12, 9], [0x1b, 8], [0x23, 25], [0x3c, 10], [0x46, 23], [0x5d, 11], [0x68, 4], [0x6c, 24], [0x84, 25]]);
    const s = say(b);
    expect(s[6]).toContain('“ui” (path res/ui)');
    expect(s[10]).toContain('“empty”, flags 0x1: an empty directory, 0 entries');
    expect(last(b)).toContain('“res/text/hello.txt”: 108 + 24 = 0x84');
    same(b);
  });

  test('cut: inside the header, the tree, the DATA marker and the file data', () => {
    const b = load('sample.pak');
    expect(at(b.slice(0, 8))).toEqual([[0, 8]]);
    expect(last(b.slice(0, 8))).toContain('only 8 bytes long');
    for (const n of [12, 13, 16, 20, 0x25, 0x29, 0x40, 0x4b, 0x50, 0x70, b.length - 1]) same(b.slice(0, n));
    expect(say(b.slice(0, 0x25)).at(-2)).toContain('“hello.tx” (path text/hello.tx); then the file ends at 0x25, before its flags byte');
    expect(say(b.slice(0, 0x29)).at(-2)).toContain('a file, but the file ends at 0x29 before its position, size and checksum are complete');
    expect(say(b.slice(0, 0x14))[4]).toContain('claims 2 entries, but at 6 bytes or more each only 0 fit in the tree');
    expect(last(b.slice(0, 0x40))).toContain('The DATA marker should be at 78 − 4 = 0x4A, but the file ends at 0x40');
    expect(say(b.slice(0, 0x4b)).at(-3)).toContain('the file ends before the 4-byte DATA marker is complete');
    expect(last(b.slice(0, 0x4b))).toContain('“tiles.bin”: it lies at 78 + 25 = 0x67, past the end of the file at 0x4B');
    expect(say(b.slice(0, 0x50))[3]).toContain('but the file ends at 0x50: 39 bytes are missing');
    expect(say(b.slice(0, 0x50)).at(-2)).toContain('The file holds only 2 bytes of them');
    // tiles.bin starts at 0x67, past the cut: its step points at its position field
    expect(at(b.slice(0, 0x60)).slice(-2)).toEqual([[0x4e, 18], [0x3e, 4]]);
  });

  test('hostile: a tiny header size, a huge entry count, a bad checksum, a position past the end, trailing bytes', () => {
    const b = load('sample.pak');
    const small = b.slice();
    put32(small, 4, 20);
    same(small);
    expect(say(small)[2]).toContain('That is less than 22');
    const big = b.slice();
    put32(big, 14, 0xffffffff);
    same(big);
    expect(say(big)[4]).toContain('claims 4294967295 entries, but at 6 bytes or more each only 9 fit in the tree');
    const sum = b.slice();
    sum[0x4e] ^= 1;
    expect(say(sum)[9]).toContain('Their Adler-32 is 0x736C088E, not the stored 0x7353088D');
    const far = b.slice();
    put32(far, 0x27, 1000);
    same(far);
    expect(say(far)[9]).toContain('78 + 1000 = 0x436, past the end of the file at 0x77');
    expect(at(far)[9]).toEqual([0x27, 4]);
    const tail = new Uint8Array([...b, 1, 2, 3]);
    same(tail);
    expect(at(tail).at(-1)).toEqual([0x77, 3]);
    expect(last(tail)).toContain('78 + 41 = 0x77; the last 3 bytes lie outside the data size');
    const flags = b.slice();
    flags[0x26] = 0x10;
    expect(say(flags)[6]).toContain('Bits other than 0 and 1 are set');
    const nan = load('presets/wide.pak');
    nan.set([0, 0, 0, 0, 0, 0, 0xf8, 0x7f], 0x36);
    same(nan);
    expect(say(nan)[6]).toContain('(bit 1): not a usable number, size 16 bytes');
    expect(say(nan)[6]).toContain('That position is not a whole, non-negative number of bytes');
    const neg = load('presets/wide.pak');
    new DataView(neg.buffer).setFloat64(0x36, -5, true);
    same(neg);
    expect(say(neg)[6]).toContain('(bit 1): -5, size 16 bytes');
    expect(say(neg)[6]).toContain('not a whole, non-negative number');
    const exp = load('presets/wide.pak');
    new DataView(exp.buffer).setFloat64(0x36, 2 ** 60, true);
    same(exp);
    expect(say(exp)[6]).toContain('(bit 1): about 1.153e+18, size 16 bytes');
    expect(last(exp)).toContain('“tiles.bin”: it lies at 74 + about 1.153e+18, past the end of the file at 0x72');
  });

  test('the last file step names the other file that ends last, even when the first file ends later', () => {
    const b = load('sample.pak');
    // hello.txt at 16 (ends at 41), tiles.bin at 0 (ends at 16): the first file ends last
    put32(b, 0x27, 16);
    put32(b, 0x3e, 0);
    same(b);
    expect(last(b)).toContain('Of them, the one whose bytes end last is “tiles.bin”: 78 + 0 = 0x4E');
    expect(tour(b, 'tr').at(-1)!.say).toContain('Bunlardan byte’ları en son biten “tiles.bin”');
  });

  test('long trees are summarised and end with the last entry; past 5,000 entries the rest is one step', () => {
    const b = many(30);
    same(b);
    const s = tour(b);
    expect(s[16]!.say).toContain('Entries 13 to 30 follow the same layout: 0 directories and 18 files');
    expect([s[16]!.o, s[16]!.n]).toEqual([18 + 11 * 15, 18 * 15]);
    expect(s[17]!.say).toContain('The last entry, number 31.');
    expect(last(b)).toContain('“f”: its size is 0, so there are no bytes to read at 472 + 0 = 0x1D8');
    expect(last(many(0))).toContain('The tree names no file');
    same(many(0));
    const huge = many(5_100);
    same(huge);
    const h = tour(huge);
    expect(h.find((x) => x.say.includes('Only the first 5,000 entries'))!.o).toBe(18 + 4_999 * 15);
    // more entries follow the 5,000th, so it is not called the last
    expect(h.some((x) => x.say.includes('The last entry'))).toBe(false);
    expect(h.find((x) => x.o === 18 + 4_998 * 15)!.say).toContain('Entry number 5000.');
  });
});
