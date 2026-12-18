import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { gtvol } from '../src/formats/gtvol';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/gtvol/' + path));
/** Runs the GT volume parser directly: a cut file no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  gtvol(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.vol', 'presets/one.vol', 'presets/full.vol'];
const HEAD = [[0, 8], [8, 2], [10, 2], [12, 4]];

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

/** A volume with the directory at 0x800 and `files` blocks of data from 0x1000; entry flags given per name. */
function vol(entries: [string, number, number][], files: number) {
  const nf = files + 3;
  const b = new Uint8Array(0x1000 + files * 0x800);
  b.set([0x47, 0x54, 0x46, 0x53]);
  put16(b, 8, nf);
  put16(b, 10, entries.length);
  put32(b, 16, 0x7ff);
  put32(b, 20, 0x800 + 0x800 - entries.length * 32);
  for (let i = 0; i < files; i++) put32(b, 24 + i * 4, 0x1000 + i * 0x800 + 0x700);
  put32(b, 16 + (nf - 1) * 4, b.length);
  entries.forEach(([name, idx, fl], k) => {
    const q = 0x800 + k * 32;
    put16(b, q + 4, idx);
    b[q + 6] = fl;
    for (let j = 0; j < name.length; j++) b[q + 7 + j] = name.charCodeAt(j);
  });
  return b;
}

describe('Gran Turismo VOL read-order tour', () => {
  test('sample: header, offset table, directory, three entries, the first file through its offsets, the end of the volume', () => {
    const b = load('sample.vol');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEAD, [0x10, 20], [0x14, 4], [0x800, 96], [0x800, 32], [0x820, 32], [0x840, 32], [0x18, 8], [0x1000, 67], [0x20, 4]]);
    const s = say(b);
    expect(s[1]).toContain('offset count at 0x8: 5. The offset table holds 5 × 4 = 20 bytes from 0x10');
    expect(s[1]).toContain('offset 4 the end of the volume; the 2 in between are for file data');
    expect(s[2]).toContain('3 × 32 = 96 bytes');
    expect(s[3]).toContain('0x0, zero as in the documented files');
    expect(s[4]).toContain('5 offsets of 4 bytes from 0x10 to 0x24');
    expect(s[5]).toContain('0xFA0 & ~0x7FF = 0x800');
    expect(s[6]).toContain('3 entries of 32 bytes, up to 0x860');
    expect(s[7]).toBe('Entry 1 at 0x800: “.”, flags 0x1: a directory whose listing starts at directory entry index 1.');
    expect(s[8]).toBe('Entry 2 at 0x820: “readme.txt”, flags 0x0: a file whose data starts at offset 2.');
    expect(s[9]).toContain('“data.bin”, flags 0x80: a file whose data starts at offset 3, the last entry of its listing');
    expect(s[10]).toContain('offset 2 at 0x18: 0x17BD, and the next one: 0x1FC0 & ~0x7FF = 0x1800. The data starts at 0x17BD & ~0x7FF = 0x1000 and holds 0x1800 − 0x17BD = 67 bytes');
    expect(s[11]).toContain('67 bytes from 0x1000 to 0x1043');
    expect(s[11]).toContain('0x7BD, count the 1,981 bytes of padding after it up to the block at 0x1800');
    expect(s[12]).toBe('The other file entry is read the same way, through its own pair of offsets. Read the last offset, 4, the end of the volume: 0x2000. The file is exactly that long.');
    expect(say(load('sample.vol').slice()).length).toBe(13);
    expect(tour(b, 'tr')[10]!.say).toContain('“readme.txt” girdisinden 0x18 konumundaki 2. ofsete git: 0x17BD; sonraki ofset: 0x1FC0 & ~0x7FF = 0x1800.');
    same(b);
  });

  test('presets: one file after a root entry; a block-sized file with no padding and no root entry', () => {
    const one = load('presets/one.vol');
    expect(at(one)).toEqual([...HEAD, [0x10, 16], [0x14, 4], [0x800, 64], [0x800, 32], [0x820, 32], [0x18, 8], [0x1000, 20], [0x1c, 4]]);
    expect(say(one)[1]).toContain('the 1 in between is for file data');
    expect(say(one)[9]).toContain('0x1800 − 0x17EC = 20 bytes');
    expect(last(one)).toBe('Read the last offset, 3, the end of the volume: 0x1800. The file is exactly that long.');
    const full = load('presets/full.vol');
    expect(at(full)).toEqual([...HEAD, [0x10, 16], [0x14, 4], [0x800, 32], [0x800, 32], [0x18, 8], [0x1000, 2048], [0x1c, 4]]);
    expect(say(full)[6]).toContain('1 entry of 32 bytes, up to 0x820');
    expect(say(full)[9]).toContain('the low 11 bits of its offset, 0x0, count the 0 bytes of padding');
    for (const b of [one, full]) same(b);
  });

  test('a long directory: six entries, a summary, the last one, and the first file after the directories', () => {
    const ents: [string, number, number][] = [['.', 1, 1], ['sub', 2, 1], ...Array.from({ length: 10 }, (_, i): [string, number, number] => [`f${i}`, 2 + (i % 2), i === 9 ? 0x80 : 0])];
    ents[7]![2] = 1;
    const b = vol(ents, 2);
    const a = at(b);
    expect(a.slice(7, 15)).toEqual([[0x800, 32], [0x820, 32], [0x840, 32], [0x860, 32], [0x880, 32], [0x8a0, 32], [0x8c0, 160], [0x960, 32]]);
    const s = say(b);
    expect(s[13]).toBe('Entries 7 to 11 follow the same layout: 1 directory and 4 files.');
    expect(s[14]).toContain('Entry 12 at 0x960, the last: “f9”, flags 0x80');
    expect(s[15]).toContain('Follow “f0” to offset 2 at 0x18: 0x1700');
    expect(a[16]).toEqual([0x1000, 0x100]);
    expect(last(b)).toContain('The other 8 file entries are read the same way');
    expect(last(b)).toContain('end of the volume: 0x2000. The file is exactly that long');
    same(b);
  });

  test('no file entry, an empty directory, a non-zero reserved word', () => {
    const dirs = vol([['.', 1, 1], ['sub', 1, 0x81]], 1);
    expect(last(dirs)).toBe('No directory entry is a file, so there is no data to follow. Read the last offset, 3, the end of the volume: 0x1800. The file is exactly that long.');
    const empty = vol([], 1);
    expect(last(empty)).toContain('The entry count is 0: the directory is empty, so there is no file to read');
    expect(at(empty).at(-1)).toEqual([0x14, 4]);
    const b = load('sample.vol');
    put32(b, 12, 7);
    expect(say(b)[3]).toContain('0x7, not zero, unlike the documented files');
    for (const x of [dirs, empty, b]) same(x);
  });

  test('pointers that lead nowhere say so', () => {
    const past = load('sample.vol');
    put32(past, 20, 0x5000);
    expect(last(past)).toContain('0x5000 & ~0x7FF = 0x5000. That is at or past the end of the file at 0x2000: there is no directory');
    const idx = load('sample.vol');
    put16(idx, 0x824, 9);
    expect(at(idx)[10]).toEqual([0x824, 2]);
    expect(say(idx)[10]).toBe('Follow “readme.txt”: its data needs offsets 9 and 10, but the table has only 5: its data cannot be found.');
    const neg = load('sample.vol');
    put32(neg, 0x18, 0x1fff);
    expect(say(neg)[10]).toContain('0x1800 − 0x1FFF is not above zero: the file has no data');
    expect(at(neg)[11]).toEqual([0x20, 4]);
    const far = load('sample.vol');
    put32(far, 0x18, 0x9000);
    put32(far, 0x1c, 0xa000);
    expect(say(far)[10]).toContain('That starts past the end of the file at 0x2000: none of its bytes are here');
    const one = load('presets/one.vol');
    put16(one, 8, 1);
    expect(say(one)[1]).toContain('with fewer than 2 there is no directory and no file can be found');
    expect(at(one).at(-1)).toEqual([12, 4]);
    const two = load('presets/one.vol');
    put16(two, 8, 2);
    expect(say(two)[1]).toContain('there is no end-of-volume offset');
    expect(last(two)).toContain('the table has only 2');
    const three = load('presets/one.vol');
    put16(three, 8, 3);
    expect(say(three)[1]).toContain('offset 2 the end of the volume; no offset is left for file data');
    expect(tour(three, 'tr')[1]!.say).toContain('dosya verisine ofset kalmıyor');
    const bad = load('sample.vol');
    bad[3] = 0x58;
    expect(at(bad)).toEqual([[0, 8]]);
    expect(last(bad)).toContain('not “GTFS” and four zero bytes');
    for (const x of [past, idx, neg, far, one, two, three, bad]) same(x);
  });

  test('a cut file says where it stops', () => {
    const b = load('sample.vol');
    expect(last(b.slice(0, 5))).toContain('only 5 bytes long');
    expect(last(b.slice(0, 12))).toContain('the file ends at 0xC: the counts are cut');
    expect(say(b.slice(0, 0x18))[4]).toContain('Only 2 fit before the end of the file at 0x18: the table is cut.');
    expect(last(b.slice(0, 0x18))).toContain('That is at or past the end of the file at 0x18: there is no directory');
    expect(last(b.slice(0, 0x16))).toContain('Offset 1, the directory, is not there');
    expect(last(b.slice(0, 0x810))).toContain('Only 0 fit before the end of the file at 0x810: the directory is cut');
    const dir = b.slice(0, 0x830);
    expect(say(dir)[6]).toContain('Only 1 fit before the end of the file at 0x830');
    expect(at(dir).slice(-2)).toEqual([[0x800, 32], [0x20, 4]]);
    expect(last(dir)).toBe('The only entry before the cut is not a file, so there is no data to follow. Read the last offset, 4, the end of the volume: 0x2000. The file ends at 0x830, 6,096 bytes short: the volume is cut.');
    const data = b.slice(0, 0x1020);
    expect(say(data)[11]).toContain('The file ends at 0x1020, so only 32 bytes of it are here');
    expect(last(data)).toContain('end of the volume: 0x2000. The file ends at 0x1020, 4,064 bytes short: the volume is cut');
    const tail = new Uint8Array(b.length + 3);
    tail.set(b);
    expect(last(tail)).toContain('The 3 bytes from there on lie past the end of the volume');
    expect(tour(dir, 'tr').at(-1)!.say).toStartWith('Kesikten önceki tek girdi dosya değil');
    // a cut right at 0x8 or 0x10 would put the next step past the end, so the step before says it
    expect(at(b.slice(0, 8))).toEqual([[0, 8]]);
    expect(last(b.slice(0, 8))).toContain('the file ends at 0x8: the counts are cut');
    expect(at(b.slice(0, 16))).toEqual(HEAD);
    expect(last(b.slice(0, 16))).toContain('The file ends there, at 0x10: the offset table is missing');
    for (const x of [b.slice(0, 5), b.slice(0, 8), b.slice(0, 16), dir, data, tail]) same(x);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x40 || (n > 0x7f0 && n < 0x880) ? 1 : 37) same(whole.slice(0, n));
    }
  });

  test('hostile counts do not throw or run long', () => {
    const b = new Uint8Array(4 << 20);
    b.set([0x47, 0x54, 0x46, 0x53]);
    put16(b, 8, 0xffff);
    put16(b, 10, 0xffff);
    put32(b, 20, 0x40000);
    const start = performance.now();
    same(b);
    expect(at(b).at(-2)).toEqual([0, 0x40000]);
    expect(last(b)).toContain('The other 65,534 file entries are read the same way');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
