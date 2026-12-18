import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { quakepak } from '../src/formats/quakepak';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/quakepak/' + path));
/** Runs the PAK parser directly: a cut file no longer matches PAK, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  quakepak(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.pak', 'presets/dir-first.pak', 'presets/empty.pak'];
const HEADER = [[0, 4], [4, 4], [8, 4]];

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

/** A 12-byte header, `data` bytes of zeros, then a directory of [name, position, length] entries. */
function pak(files: [string, number, number][], data: number) {
  const dir = 12 + data;
  const b = new Uint8Array(dir + files.length * 64);
  b.set([0x50, 0x41, 0x43, 0x4b]);
  put32(b, 4, dir);
  put32(b, 8, files.length * 64);
  for (const [i, [name, off, n]] of files.entries()) {
    b.set(Array.from(name, (c) => c.charCodeAt(0)), dir + i * 64);
    put32(b, dir + i * 64 + 56, off);
    put32(b, dir + i * 64 + 60, n);
  }
  return b;
}

describe('Quake PAK read-order tour', () => {
  test('sample: the header, the directory at the end, each entry and its bytes, then the file check', () => {
    const b = load('sample.pak');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x85, 192], [0x85, 64], [0xc, 47], [0xc5, 64], [0x3b, 50], [0x105, 64], [0x6d, 24], [0x6d, 24]]);
    const s = say(b);
    expect(s[0]).toContain('“PACK”');
    expect(s[1]).toContain('0x4: 0x85');
    expect(s[2]).toContain('192 / 64 = 3 entries');
    expect(s[3]).toContain('3 × 64 = 192 bytes, up to 0x145');
    expect(s[3]).toContain('0x85 + 192 = 0x145, the end of the file: the directory comes last');
    expect(s[4]).toBe('Entry 1 at 0x85: the name “progs/readme.txt”, file position 0xC, length 47 bytes.');
    expect(s[5]).toContain('Follow entry 1 to 0xC: 47 bytes up to 0x3B');
    expect(s[5]).toContain('It starts as text: "Sample PAK made byte by byte for File An"…');
    expect(s[9]).toContain('"echo \\"hello from a PAK\\"\\n".');
    expect(s[10]).toBe('Check every file against the archive: the one that ends last is “scripts/hello.cfg”, at 0x85, in a file of 325 bytes. No file runs past the end of the archive. None overlaps the header, the directory or another file.');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[2]).toContain('192 / 64 = 3 girdi');
    expect(tr[4]).toBe('0x85 konumundaki 1. girdi: ad “progs/readme.txt”, dosya konumu 0xC, uzunluk 47 byte.');
    same(b);
  });

  test('dir-first: the directory right after the header, the files after it', () => {
    const b = load('presets/dir-first.pak');
    expect(at(b)).toEqual([...HEADER, [0xc, 192], [0xc, 64], [0xcc, 47], [0x4c, 64], [0xfb, 50], [0x8c, 64], [0x12d, 24], [0x12d, 24]]);
    expect(say(b)[3]).toContain('It starts right after the header, so here the directory comes before the files.');
    expect(last(b)).toContain('at 0x145, in a file of 325 bytes');
    same(b);
  });

  test('empty: three header steps and no files', () => {
    const b = load('presets/empty.pak');
    expect(at(b)).toEqual(HEADER);
    expect(last(b)).toContain('0 / 64 = 0 entries. With 0 entries the archive holds no files');
    same(b);
  });

  test('a cut file says where the reading stops', () => {
    const s = load('sample.pak');
    expect(at(s.slice(0, 2))).toEqual([[0, 2]]);
    expect(last(s.slice(0, 2))).toContain('only 2 bytes long');
    expect(at(s.slice(0, 8))).toEqual([[0, 4], [4, 4]]);
    expect(last(s.slice(0, 8))).toContain('the file ends at 0x8: no directory can be found');
    expect(last(s.slice(0, 0x50))).toContain('The offset 0x85 points to or past the end of the file at 0x50');
    const mid = s.slice(0, 0x100);
    expect(at(mid)).toEqual([...HEADER, [0x85, 123], [0x85, 64], [0xc, 47], [0xc, 47]]);
    expect(say(mid)[3]).toContain('3 entries of 64 bytes. Only 1 fits before the end of the file at 0x100, so the directory is cut');
    expect(last(mid)).toContain('74 bytes between them belong to nothing');
    const d = load('presets/dir-first.pak').slice(0, 0x110);
    const ds = say(d);
    expect(ds[7]).toContain('The file ends at 0x110, so only 21 bytes of it are here');
    expect(ds[8]).toContain('position 0x12D, length 24 bytes. That position is past the end of the file at 0x110');
    expect(at(d).at(-1)).toEqual([0xfb, 21]);
    expect(last(d)).toContain('2 files run past the end of the archive');
    for (const b of [s.slice(0, 2), s.slice(0, 8), s.slice(0, 0x50), mid, d]) same(b);
  });

  test('a length that is not a whole number of entries, a directory in the header, and not PACK', () => {
    const b = load('sample.pak');
    put32(b, 8, 200);
    expect(say(b)[2]).toContain('200 / 64 = 3 entries. 8 bytes are left over');
    same(b);
    put32(b, 4, 4);
    expect(at(b)).toEqual(HEADER);
    expect(last(b)).toContain('The offset 0x4 points into the 12-byte header');
    same(b);
    b[0] = 0x51;
    expect(at(b)).toEqual([[0, 4]]);
    expect(last(b)).toContain('51 41 43 4B, not PACK');
    same(b);
  });

  test('a long directory is summarised; empty, misplaced and overlapping files are said', () => {
    const files: [string, number, number][] = [['a.txt', 12, 4], ['empty', 0, 0], ['head', 2, 8], ['far', 0x9999, 4], ['twin', 12, 4], ['b', 16, 4], ['', 20, 8]];
    const b = pak(files, 40);
    const s = say(b);
    expect(at(b)).toEqual([...HEADER, [52, 448], [52, 64], [12, 4], [52 + 64, 320], [52 + 384, 64], [20, 8], [20, 8]]);
    expect(s[6]).toBe('Entries 2 to 6 follow the same layout: 4 with a length above 0, 1 with length 0.');
    expect(s[7]).toContain('Entry 7 at 0x1B4, the last: the name (no name), file position 0x14, length 8 bytes.');
    expect(s[9]).toContain('the one that ends last is (no name), at 0x1C');
    expect(s[9]).toContain('1 file runs past the end of the archive. Files, the header and the directory overlap in 2 places.');
    expect(s[9]).toContain('24 bytes between them belong to nothing.');
    const tail = new Uint8Array(b.length + 5);
    tail.set(b);
    expect(at(tail).at(-1)).toEqual([500, 5]);
    expect(last(tail)).toBe('The last 5 bytes, from 0x1F4, belong to no file and no directory entry: no entry points to them.');
    same(tail);
    same(b);
    const few = pak(files.slice(1, 4), 0);
    expect(say(few).slice(4)).toEqual([
      'Entry 1 at 0xC: the name “empty”, file position 0x0, length 0 bytes. A length of 0 is an empty file: there are no bytes to follow.',
      'Entry 2 at 0x4C: the name “head”, file position 0x2, length 8 bytes. That position points into the 12-byte header, where no file can be.',
      'Entry 3 at 0x8C: the name “far”, file position 0x9999, length 4 bytes. That position is past the end of the file at 0xCC: none of its bytes exist.',
      'Check every file against the archive: the one that ends last is “head”, at 0xA, in a file of 204 bytes. 1 file runs past the end of the archive. Files, the header and the directory overlap in 1 place.',
    ]);
    same(few);
    const long = pak([['n'.repeat(56), 0, 4]], 0);
    put32(long, 12 + 56, 12);
    expect(say(long)[4]).toContain('The name fills all 56 bytes with no NUL after it.');
    expect(say(long)[5]).toContain('It overlaps the directory.');
    same(long);
  });

  test('placement, the last entry and the end of a file are only claimed when the bytes say so', () => {
    // a directory right after the header, but a file that overlaps it: the files do not all come after it
    const first = pak([['a', 12, 100]], 0);
    expect(say(first)[3]).toMatch(/It starts right after the header\.$/);
    expect(tour(first, 'tr')[3]!.say).toMatch(/Dizin başlığın hemen ardından başlıyor\.$/);
    // a directory that ends the file, but a file that runs over it: not "after the files"
    const over = pak([['big', 12, 1000]], 4);
    expect(say(over)[3]).toMatch(/0x10 \+ 64 = 0x50, the end of the file\.$/);
    expect(last(over)).toContain('the one that ends last is “big”, at 0x3F4, in a file of 80 bytes. 1 file runs past the end');
    // 10 entries, 7 in the file: entry 7 is the last that fits, not the last
    const cut = pak(Array.from({ length: 10 }, (_, i): [string, number, number] => ['f' + i, 12, 4]), 4).slice(0, 16 + 7 * 64 + 10);
    expect(say(cut)[3]).toContain('10 entries of 64 bytes. Only 7 fit before');
    expect(say(cut)[7]).toContain('Entry 7 at 0x190, the last that fits:');
    expect(tour(cut, 'tr')[7]!.say).toContain('7. girdi, sığan sonuncusu:');
    same(cut);
    const none = pak([['a', 12, 4]], 4).slice(0, 16 + 30);
    expect(last(none)).toContain('1 entry of 64 bytes. None fits before the end of the file at 0x2E');
    expect(tour(none, 'tr').at(-1)!.say).toContain('hiçbiri sığmıyor');
    same(none);
    // bytes left over inside the directory length are not outside the directory
    const left = new Uint8Array(pak([['a', 12, 4]], 4).length + 8);
    left.set(pak([['a', 12, 4]], 4));
    put32(left, 8, 72);
    expect(last(left)).toBe('The last 8 bytes, from 0x50, belong to no file and no directory entry: no entry points to them.');
    for (const b of [first, over, left]) same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('hostile sizes do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      put32(b, 8, 0xffffffff);
      same(b);
      put32(b, 4, 0xffffffff);
      same(b);
    }
    const big = new Uint8Array(4 << 20);
    big.set([0x50, 0x41, 0x43, 0x4b]);
    put32(big, 4, 12);
    put32(big, 8, 0xffffffc0);
    for (let p = 12; p + 64 <= big.length; p += 64) put32(big, p + 60, 1);
    const start = performance.now();
    same(big);
    expect(last(big)).toContain('Files, the header and the directory overlap in');
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
