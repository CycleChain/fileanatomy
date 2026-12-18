import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { fallout1dat } from '../src/formats/fallout1dat';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/fallout1dat/' + path));
/** Runs the parser directly, so damaged files the matcher turns away still get their tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  fallout1dat(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, false);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, false);
const PRESETS = ['sample.dat', 'presets/empty.dat', 'presets/lzss.dat'];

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

/** An archive of `dirs`, each [name, files]; each file [name, attr, data], stored back to back after the index. */
function pack(dirs: [string, [string, number, number[]][]][]) {
  const ascii = (s: string) => [s.length, ...Array.from(s, (c) => c.charCodeAt(0))];
  const head = new Uint8Array(16);
  put32(head, 0, dirs.length);
  put32(head, 4, 10);
  const idx: number[] = [...head, ...dirs.flatMap(([n]) => ascii(n))];
  const fix: [number, number[]][] = [];
  for (const [, files] of dirs) {
    const blk = new Uint8Array(16);
    put32(blk, 0, files.length);
    put32(blk, 4, 10);
    put32(blk, 8, 16);
    idx.push(...blk);
    for (const [n, attr, data] of files) {
      idx.push(...ascii(n));
      fix.push([idx.length, data]);
      const e = new Uint8Array(16);
      put32(e, 0, attr);
      put32(e, 8, data.length);
      put32(e, 12, attr === 0x20 ? 0 : data.length);
      idx.push(...e);
    }
  }
  const out = new Uint8Array(idx.length + fix.reduce((a, [, d]) => a + d.length, 0));
  out.set(idx);
  let p = idx.length;
  for (const [q, d] of fix) (put32(out, q + 4, p), out.set(d, p), (p += d.length));
  return out;
}

describe('Fallout 1 DAT read-order tour', () => {
  test('sample: header, names, each directory block, the first entry field by field, its data, the data that ends the file', () => {
    const b = load('sample.dat');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 4], [4, 12], [0x10, 2], [0x12, 5], [0x17, 16], [0x27, 11], [0x32, 4], [0x36, 4], [0x3a, 8], [0x42, 16], [0x52, 0x34], [0x86, 29], [0xaf, 19]]);
    const s = say(b);
    expect(s[0]).toContain('big-endian u32: 2. So 2 directory names follow the 16-byte header, then 2 directory blocks');
    expect(s[1]).toContain('Unknown 1 (0xA), Unknown 2 (0x0)');
    expect(s[2]).toContain('the name after it: “.”, the archive root');
    expect(s[3]).toContain('at 0x12, 4, and the name after it: “TEXT”');
    expect(s[4]).toContain('a file count of 1, then 0xA, 0x10 and a timestamp. 0x10 is the 16 bytes');
    expect(s[5]).toContain('the length byte, 10, and the name “README.TXT”');
    expect(s[6]).toContain('0x20: plain');
    expect(s[7]).toContain('0x86, from the start of the archive');
    expect(s[8]).toContain('stores its 29 bytes as is, 0x86 to 0xA3');
    expect(s[9]).toContain('“TEXT” at 0x42: 2 files');
    expect(s[10]).toContain('HELLO.TXT, NOTES.TXT; 2 plain, 0 packed. The index ends at 0x86: 3 files in 2 directories');
    expect(s[11]).toContain('read its 29 bytes as stored: “File Anatomy sample archive.”');
    expect(s[12]).toContain('TEXT\\NOTES.TXT, at 0xAF, ending at 0xC2, the end of the file');
    expect(say(b)[3]).not.toBe(tour(b, 'tr')[3]!.say);
    same(b);
  });

  test('empty preset: one directory with no files ends the walk at its block', () => {
    const b = load('presets/empty.dat');
    expect(at(b)).toEqual([[0, 4], [4, 12], [0x10, 2], [0x12, 16]]);
    expect(last(b)).toContain('This directory is empty. The index ends at 0x22: 0 files in 1 directory');
    same(b);
  });

  test('LZSS preset: the block words, the first block, the other blocks up to the packed end', () => {
    const b = load('presets/lzss.dat');
    expect(at(b)).toEqual([[0, 4], [4, 12], [0x10, 2], [0x12, 16], [0x22, 7], [0x29, 4], [0x2d, 4], [0x31, 8], [0x39, 2], [0x3b, 5], [0x40, 5]]);
    const s = say(b);
    expect(s[0]).toContain('1 directory name follows the 16-byte header, then 1 directory block');
    expect(s[5]).toContain('0x40: LZSS blocks');
    expect(s[7]).toContain('stores 12 bytes, 0x39 to 0x45, that unpack to 11 bytes. The index ends at 0x39: 1 file in 1 directory');
    expect(s[8]).toContain('first block word: 0x5. Bit 15 is clear, and the low 15 bits give 5 bytes of input after the word, one LZSS stream');
    expect(s[9]).toContain('Decode those 5 bytes, 0x3B to 0x40, as LZSS; this page does not unpack them');
    expect(s[10]).toContain('Read the other block the same way: 1 stored, 0 LZSS, ending exactly at the packed end, 0x45');
    expect(s[10]).toContain('it ends at 0x45, the end of the file');
    same(b);
    // a first block that claims past the packed end
    put16(b, 0x39, 0x8020);
    expect(at(b).slice(8)).toEqual([[0x39, 2], [0x3b, 10]]);
    expect(say(b)[8]).toContain('Bit 15 is set, and the low 15 bits give 32 bytes of input after the word, stored as is');
    expect(last(b)).toContain('The first block runs past the packed end at 0x45 to 0x5B');
    same(b);
    // a later block that runs past it
    const c = load('presets/lzss.dat');
    c[0x41] = 0x09;
    expect(last(c)).toContain('the last one runs past the packed end at 0x45 to 0x4B');
    same(c);
  });

  test('one LZSS stream, a zero word, an unknown mode', () => {
    const b = pack([['.', [['A.BIN', 0x10, [1, 2, 3]]]]]);
    expect(say(b)[5]).toContain('0x10: one LZSS stream');
    expect(last(b)).toContain('its 3 bytes are one LZSS stream that unpacks to 3 bytes; this page does not unpack it');
    put32(b, 0x28, 0);
    expect(say(b)[5]).toContain('A zero word means 0x10: one LZSS stream');
    put32(b, 0x28, 0x80);
    expect(say(b)[5]).toContain('Bits 4-7 hold 0x80, which names no storage mode the format defines');
    expect(last(b)).toContain('in a storage mode the format does not define');
    same(b);
  });

  test('many directories and files: names and blocks summarised, the walk still ends at the last data', () => {
    const dirs = Array.from({ length: 12 }, (_, i): [string, [string, number, number[]][]] => [`D${i}`, Array.from({ length: 5 }, (_, k): [string, number, number[]] => [`F${k}.TXT`, 0x20, [65 + k]])]);
    const b = pack(dirs);
    const s = say(b);
    expect(s.length).toBeLessThan(MAX_STEPS);
    expect(s[6]).toContain('Read the other 8 names the same way');
    expect(s.find((x) => x.includes('Read the other 6 directory blocks the same way'))).toContain('The index ends at');
    expect(s.find((x) => x.includes('entries of “D0”'))).toContain('F1.TXT, F2.TXT, F3.TXT and 1 more; 4 plain, 0 packed');
    expect(last(b)).toContain('D11\\F4.TXT');
    expect(last(b)).toContain('the end of the file');
    same(b);
  });

  test('offsets past the end, empty files and trailing bytes are said', () => {
    const b = pack([['.', [['A.TXT', 0x20, [1, 2]], ['B.TXT', 0x20, [3]]]]]);
    put32(b, 0x2c, 0x1000);
    expect(say(b).at(-2)).toContain('A.TXT would start at 0x1000, at or past the end of the file');
    same(b);
    const e = pack([['.', [['A.TXT', 0x20, []]]]]);
    expect(last(e)).toContain('A.TXT stores no bytes: there is no data to read');
    same(e);
    const tail = new Uint8Array([...load('sample.dat'), 0, 0, 0]);
    expect(last(tail)).toContain('the 3 bytes after it, up to 0xC5, belong to no entry');
    same(tail);
  });

  test('cuts say where the archive stops', () => {
    const b = load('sample.dat');
    expect(last(b.slice(0, 2))).toBe('The file is only 2 bytes long: the directory count needs 4.');
    expect(at(b.slice(0, 10))).toEqual([[0, 4], [4, 6]]);
    expect(last(b.slice(0, 10))).toContain('The rest of the 16-byte header at 0x4 does not fit: the file ends at 0xA');
    expect(last(b.slice(0, 0x14))).toContain('the name needs 4 bytes, but the file ends at 0x14, inside it');
    expect(last(b.slice(0, 0x20))).toContain('The 16-byte block of “.” at 0x17 does not fit');
    expect(last(b.slice(0, 0x30))).toContain('Read entry 1 of 1 in “.” at 0x27: it needs 27 bytes, but the file ends at 0x30');
    expect(last(b.slice(0, 0x90))).toContain('The file ends at 0x90: only 10 bytes of them are here');
    expect(last(load('presets/lzss.dat').slice(0, 0x42))).toContain('The file ends at 0x42: only 9 bytes of them are here');
  });

  test('a cut inside the LZSS blocks is a cut, not a block that misses the packed end', () => {
    const b = load('presets/lzss.dat').slice(0, 0x41);
    expect(last(b)).not.toContain('does not end at the packed end');
    expect(last(b)).toContain('The file ends at 0x41: only 8 bytes of them are here');
    const c = load('presets/lzss.dat');
    put16(c, 0x39, 0x8020);
    expect(last(c)).toContain('The first block runs past the packed end at 0x45 to 0x5B');
    same(c);
  });

  test('attribute bits outside 4-7 are named apart from the mode bits 4-7 give', () => {
    const b = load('sample.dat');
    put32(b, 0x32, 0x21);
    expect(say(b)[6]).toContain('0x20: plain, the bytes are stored as is. Bits outside 4-7 are also set (0x1)');
    expect(say(b)[6]).not.toContain('no storage mode');
    same(b);
  });

  test('data inside the index: the bytes after it are not called entry-free', () => {
    const b = pack([['.', [['A.TXT', 0x20, [1, 2]]]]]);
    put32(b, 0x2c, 0);
    expect(last(b)).toContain('it ends at 0x2, before the index ends at 0x38; the 2 bytes after the index, up to 0x3A, belong to no entry');
    same(b);
  });

  test('a first file past the sixth directory comes after the blocks before it, in file order', () => {
    const dirs = Array.from({ length: 9 }, (_, i): [string, [string, number, number[]][]] => [`D${i}`, i === 7 ? [['A.TXT', 0x20, [65]], ['B.TXT', 0x20, [66]]] : []]);
    const b = pack(dirs);
    const os = at(b).map(([o]) => o!);
    expect(os.slice(0, -2)).toEqual([...os.slice(0, -2)].sort((x, y) => x - y));
    expect(say(b).find((x) => x.includes('an empty one, then the block of “D7”'))).toContain('2 files');
    expect(say(b).find((x) => x.includes('Read the rest of the index'))).toContain('the other entries of “D7” and 1 more directory block');
    same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('hostile counts and sizes do not throw or run long', () => {
    const b = load('sample.dat');
    put32(b, 0, 0xffffffff);
    same(b);
    const c = load('sample.dat');
    put32(c, 0x17, 0xffffffff);
    put32(c, 0x3a, 0xffffffff);
    put32(c, 0x3e, 0xffffffff);
    same(c);
    // a long run of LZSS block words
    const big = pack([['.', [['A', 0x40, Array.from({ length: 1 << 20 }, () => 0)]]]]);
    const start = performance.now();
    same(big);
    expect(last(big)).toContain('other 524287 blocks the same way: 0 stored, 524287 LZSS');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
