import { describe, expect, test } from 'bun:test';
import { builder, MAX_STEPS } from '../src/core/model';
import { translator } from '../src/core/i18n';
import { parse } from '../src/formats';
import { ftldat } from '../src/formats/ftldat';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/ftldat/' + path));
/** Runs the parser directly, so damaged files the matcher turns away still get their tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  ftldat(b, B);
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

/** An archive of `n` slots; `files[k]` goes to slot `order[k]`, entries back to back after the index, `gap` zero bytes between them. */
function pack(n: number, files: [string, string][], order = files.map((_, k) => k), gap = 0) {
  const out = [...new Uint8Array(4 + 4 * n)];
  const b0 = new Uint8Array(out.length);
  put32(b0, 0, n);
  const head = [...b0];
  for (const [k, [path, data]] of files.entries()) {
    if (k) out.push(...new Array(gap).fill(0));
    put32(b0, 0, out.length);
    head.splice(4 + 4 * order[k]!, 4, ...b0.subarray(0, 4));
    const e = new Uint8Array(8);
    put32(e, 0, data.length);
    put32(e, 4, path.length);
    out.push(...e, ...Array.from(path + data, (c) => c.charCodeAt(0)));
  }
  out.splice(0, head.length, ...head);
  return new Uint8Array(out);
}

describe('FTL DAT read-order tour', () => {
  test('sample: index size, slots, the first entry field by field, the hop to each next entry, the end of the file', () => {
    const b = load('sample.dat');
    expect(parse(b, 'en').tour?.map((s) => [s.o, s.n])).toEqual(at(b));
    expect(at(b)).toEqual([[0, 4], [4, 16], [4, 4], [0x14, 4], [0x18, 4], [0x1c, 15], [0x2b, 132], [0xaf, 22], [0xf7, 23], [0x10e, 62]]);
    const s = say(b);
    expect(s[0]).toContain('4 slots of 4 bytes, so the slot table runs from 0x4 to 0x14');
    expect(s[1]).toContain('3 used, 1 empty (0)');
    expect(s[2]).toContain('slot 0, holds 0x14');
    expect(s[3]).toContain('132 bytes');
    expect(s[4]).toContain('15 bytes; the path has no closing zero byte');
    expect(s[5]).toContain('“data/sample.xml”');
    expect(s[6]).toContain('0x1C + 15 = 0x2B to 0xAF');
    expect(s[7]).toContain('0x2B + 132 = 0xAF. The next used slot, slot 1, points right there');
    expect(s[8]).toContain('0xC5 + 50 = 0xF7. The last used slot, slot 3, points right there: data size 62 bytes, path “data/config.xml”');
    expect(s[9]).toContain('0xFF + 15 = 0x10E to 0x14C. That is the end of the file.');
    expect(say(b).join()).not.toContain('slot 2,');
    same(b);
  });

  test('full: no empty slot, the first entry right after a 3-slot index', () => {
    const b = load('presets/full.dat');
    expect(at(b)).toEqual([[0, 4], [4, 12], [4, 4], [0x10, 4], [0x14, 4], [0x18, 15], [0x27, 132], [0xab, 22], [0xf3, 23], [0x10a, 62]]);
    expect(say(b)[1]).toContain('3 slots, each a u32 offset from the start of the file: all used.');
    expect(last(b)).toContain('0x148. That is the end of the file.');
    same(b);
  });

  test('sparse: six empty slots, the first used one is slot 1 and the last slot 7', () => {
    const b = load('presets/sparse.dat');
    expect(at(b)).toEqual([[0, 4], [4, 32], [8, 4], [0x24, 4], [0x28, 4], [0x2c, 14], [0x3a, 50], [0x6c, 22], [0x82, 21]]);
    const s = say(b);
    expect(s[1]).toContain('2 used, 6 empty (0)');
    expect(s[2]).toContain('slot 1, holds 0x24');
    expect(s[7]).toContain('0x3A + 50 = 0x6C. The last used slot, slot 7, points right there: data size 21 bytes, path “img/readme.txt”');
    expect(s[8]).toContain('0x74 + 14 = 0x82 to 0x97. That is the end of the file.');
    same(b);
  });

  test('Turkish names the same bytes', () => {
    const b = load('sample.dat');
    const s = tour(b, 'tr').map((x) => x.say);
    expect(s[1]).toContain('3 dolu, 1 boş (0)');
    expect(s[5]).toContain('0x1C konumundan 15 byte’lık yolu oku: “data/sample.xml”');
    expect(s[7]).toContain('İlk girdi 0x2B + 132 = 0xAF konumunda biter. Sonraki dolu yuva, 1. yuva, tam oraya işaret eder');
    expect(s[9]).toContain('Bu, dosyanın sonudur.');
  });

  test('cut short at every stage', () => {
    const b = load('sample.dat');
    expect(at(b.slice(0, 3))).toEqual([[0, 3]]);
    expect(last(b.slice(0, 3))).toContain('3 bytes long, too short for the 4-byte index size');
    expect(at(b.slice(0, 6))).toEqual([[0, 4]]);
    expect(last(b.slice(0, 6))).toContain('The file ends at 0x6, before the first slot.');
    const idx = b.slice(0, 0x10);
    expect(at(idx)).toEqual([[0, 4], [4, 12]]);
    expect(last(idx)).toContain('4 × 4 = 16 bytes up to 0x14, but the file ends at 0x10: only 3 slots are here');
    expect(last(idx)).toContain('2 leave no room for an 8-byte entry header');
    expect(last(idx)).toContain('No slot leads to an entry that can be read.');
    const path = b.slice(0, 0x20);
    expect(at(path).at(-1)).toEqual([0x1c, 4]);
    expect(last(path)).toContain('it should be 15 bytes, but only 4 bytes are left, so the path is cut and no data follows');
    const nodata = b.slice(0, 0x2b);
    expect(at(nodata).at(-1)).toEqual([0x1c, 15]);
    expect(last(nodata)).toContain('none of the 132 bytes of data are here');
    const data = b.slice(0, 0x60);
    expect(at(data).at(-1)).toEqual([0x2b, 0x35]);
    expect(last(data)).toContain('The file ends at 0x60, 79 bytes short.');
    const second = b.slice(0, 0xc0);
    expect(at(second).at(-1)).toEqual([0xaf, 0x11]);
    expect(last(second)).toContain('The last slot that leads to a new entry, slot 1, points right there: data size 50 bytes, path length 14 bytes, but the file ends 9 bytes into it. The file ends at 0xC0, 55 bytes short.');
    const bare = b.slice(0, 0x1c);
    expect(at(bare).at(-1)).toEqual([0x18, 4]);
    expect(last(bare)).toContain('15 bytes; the path has no closing zero byte. The file ends right after it: the path is missing and no data follows.');
    same(bare);
    for (let n = 0; n <= b.length; n++) {
      const c = b.slice(0, n);
      if (n) same(c);
      else expect(tour(c)).toEqual([]);
    }
  });

  test('zero slots, all slots empty', () => {
    const zero = new Uint8Array(16);
    expect(at(zero)).toEqual([[0, 4]]);
    expect(last(zero)).toContain('0 slots, so there is no slot table and the archive holds no files');
    same(zero);
    const empty = new Uint8Array(24);
    put32(empty, 0, 2);
    expect(at(empty)).toEqual([[0, 4], [4, 8]]);
    expect(last(empty)).toContain('0 used, 2 empty (0). Every slot is empty: the archive holds no files.');
    same(empty);
  });

  test('a duplicate, an offset inside the index and one past the end lead to no new entry', () => {
    const dup = load('sample.dat');
    put32(dup, 12, 0x14);
    expect(say(dup)[1]).toContain('all used. Of the used ones, one repeats an offset listed before, so no new entry is read from it.');
    expect(at(dup).slice(-3)).toEqual([[0xaf, 22], [0xf7, 23], [0x10e, 62]]);
    same(dup);
    const bad = load('sample.dat');
    put32(bad, 4, 8);
    put32(bad, 12, 0xffff);
    expect(say(bad)[1]).toContain('one points inside the index itself, one leaves no room for an 8-byte entry header before the end of the file, so no new entry is read from them');
    expect(at(bad)[2]).toEqual([8, 4]);
    expect(say(bad)[2]).toContain('slot 1, holds 0xAF');
    expect(say(bad)[7]).toContain('The first entry ends at 0xC5 + 50 = 0xF7. The last used slot, slot 3');
    same(bad);
  });

  test('a hostile path length stops at the end of the file', () => {
    const b = load('sample.dat');
    put32(b, 0x18, 0xfffffff0);
    expect(at(b).slice(-2)).toEqual([[0x18, 4], [0x1c, 0x130]]);
    expect(last(b)).toContain('it should be 4,294,967,280 bytes, but only 304 bytes are left');
    same(b);
    const huge = load('sample.dat');
    put32(huge, 0, 0xffffffff);
    expect(say(huge)[1]).toContain('but the file ends at 0x14C: only 82 slots are here');
    same(huge);
  });

  test('trailing bytes, a gap between entries, slots out of file order', () => {
    const b = new Uint8Array([...load('sample.dat'), 1, 2, 3]);
    expect(last(b)).toContain('3 bytes follow up to the end of the file at 0x14F; no slot points to them');
    same(b);
    const gap = pack(2, [['a', 'xy'], ['b', 'z']], [0, 1], 5);
    expect(say(gap).at(-2)).toContain('The first entry ends at 0x15 + 2 = 0x17. The last used slot, slot 1, points 5 bytes further on, to 0x1C (no slot points to the bytes between)');
    same(gap);
    const rev = load('sample.dat');
    put32(rev, 4, 0xf7);
    put32(rev, 16, 0x14);
    expect(at(rev).slice(-3)).toEqual([[0xaf, 22], [0x14, 23], [0x2b, 132]]);
    expect(say(rev)[7]).toContain('0x10E + 62 = 0x14C. The next used slot, slot 1, points back to 0xAF, before that end');
    expect(last(rev)).toContain('An entry of an earlier slot ends further on, at 0x14C. That is the end of the file.');
    same(rev);
  });

  test('many entries: the middle ones in one step, the last one and the end', () => {
    const files = Array.from({ length: 60 }, (_, k): [string, string] => [`data/f${k}.txt`, 'x'.repeat(k % 7)]);
    const b = pack(64, files);
    expect(parse(b, 'en').fmt).toBe(parse(load('sample.dat'), 'en').fmt);
    const s = say(b);
    expect(s.length).toBe(10);
    expect(s[1]).toContain('60 used, 4 empty (0)');
    expect(s[5]).toContain('“data/f0.txt”');
    expect(s[5]).toContain('The data size is 0, so the entry ends at');
    expect(s[7]).toContain('Read the next 57 entries, slots 2 to 58, the same way');
    expect(s[8]).toContain('The last used slot, slot 59');
    expect(s[9]).toContain('That is the end of the file.');
    same(b);
    expect(say(pack(3, [['a', 'p'], ['b', 'q'], ['c', 'r']])).join()).not.toContain('the same way');
    const four = pack(4, [['a', 'p'], ['b', 'q'], ['c', 'r'], ['d', 'st']]);
    expect(say(four)).toContainEqual(expect.stringContaining('Read the next entry, slot 2, the same way: path “c”, 1 byte of data.'));
    same(four);
  });

  test('a slot skipped as unreadable is never called the first, next or last used slot', () => {
    const idx = load('sample.dat');
    put32(idx, 4, 8);
    expect(say(idx)[2]).toContain('The first slot that leads to an entry, slot 1, holds 0xAF');
    expect(tour(idx, 'tr')[2]!.say).toContain('Bir girdiye götüren ilk yuva, 1. yuva');
    const dup = load('sample.dat');
    put32(dup, 16, 0x14);
    expect(say(dup).at(-2)).toContain('The last slot that leads to a new entry, slot 1, points right there');
    expect(tour(dup, 'tr').at(-2)!.say).toContain('Yeni bir girdiye götüren son yuva, 1. yuva');
    same(idx);
    same(dup);
  });

  test('a cut path in a hop gives its length, not the bytes after it', () => {
    const b = load('sample.dat');
    put32(b, 4, 0xaf);
    put32(b, 8, 0x14);
    put32(b, 0x18, 0xfffffff0);
    const s = say(b).find((x) => x.includes('points back to 0x14'))!;
    expect(s).toContain('data size 132 bytes, path length 4,294,967,280 bytes, but the file ends 304 bytes into it.');
    expect(s).not.toContain('<?xml');
    same(b);
  });

  test('bytes said to have no slot pointing at them really have none', () => {
    const between = load('sample.dat');
    put32(between, 8, 0xf7);
    put32(between, 16, 0xaf);
    expect(say(between)[7]).toContain('points 72 bytes further on, to 0xF7: data size 62 bytes');
    expect(say(between).join()).not.toContain('no slot points to the bytes between');
    same(between);
    const tail = new Uint8Array([...load('sample.dat'), 9, 9, 9, 9, 9]);
    put32(tail, 16, 0x14c);
    expect(last(tail)).toContain('90 bytes follow up to the end of the file at 0x151; a slot points into them, with no room for an entry header.');
    same(tail);
  });

  test('one slot, one byte: singular wording', () => {
    const b = new Uint8Array([1, 0, 0, 0, 8, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0x61, 0x62]);
    const s = say(b);
    expect(s[0]).toContain('1 slot of 4 bytes');
    expect(s[1]).toContain('Read the 1 slot, a u32 offset');
    expect(last(b)).toContain('Its 1 byte of data runs from 0x10 + 1 = 0x11 to 0x12. That is the end of the file.');
    same(b);
  });
});
