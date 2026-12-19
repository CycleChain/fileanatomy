import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { fallout2dat } from '../src/formats/fallout2dat';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/fallout2dat/' + path));
/** Runs the parser directly, so damaged files the matcher turns away still get their tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  fallout2dat(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.dat', 'presets/stored.dat', 'presets/all-compressed.dat', 'presets/empty.dat'];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  if (b.length) expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

/** Keeps `b` up to `cut` as data and tree (the tree starting at `s`), then writes a footer that fits. */
function retree(b: Uint8Array, s: number, cut: number) {
  const out = new Uint8Array(cut + 8);
  out.set(b.subarray(0, cut));
  put32(out, cut, cut - s);
  put32(out, cut + 4, out.length);
  return out;
}

/** An archive with the given data region and one entry per file. */
function dat(data: number[], files: { name: string; flag: number; unp: number; packed: number; off: number }[], spare = 0) {
  const tree: number[] = [0, 0, 0, 0];
  for (const f of files) {
    const e = new Uint8Array(17 + f.name.length);
    put32(e, 0, f.name.length);
    e.set(Array.from(f.name, (c) => c.charCodeAt(0)), 4);
    const q = 4 + f.name.length;
    e[q] = f.flag;
    put32(e, q + 1, f.unp);
    put32(e, q + 5, f.packed);
    put32(e, q + 9, f.off);
    tree.push(...e);
  }
  tree.push(...new Array(spare).fill(0));
  const b = new Uint8Array(data.length + tree.length + 8);
  b.set(data);
  b.set(tree, data.length);
  put32(b, data.length, files.length);
  put32(b, b.length - 8, tree.length);
  put32(b, b.length - 4, b.length);
  return b;
}

describe('Fallout 2 DAT read-order tour', () => {
  test('sample: the footer, the tree it locates, the first entry, the other two, then the first file', () => {
    const b = load('sample.dat');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0xfa, 4], [0xf6, 4], [0x96, 4], [0x9a, 4], [0x9e, 15], [0xad, 1], [0xae, 8], [0xb6, 4], [0xba, 60], [0, 79]]);
    const s = say(b);
    expect(s[0]).toContain('the archive size, 254 bytes, which matches the file length');
    expect(s[1]).toContain('the tree size, 96 bytes');
    expect(s[1]).toContain('254 − 8 − 96 = 0x96');
    expect(s[2]).toContain('file count at 0x96: 3');
    expect(s[3]).toContain('first entry at 0x9A: the name length, 15 bytes');
    expect(s[4]).toContain('“TEXT\\README.TXT”');
    expect(s[5]).toContain('flag is 0: the file is stored as it is');
    expect(s[6]).toBe('Unpacked size 79 bytes, packed size 79 bytes.');
    expect(s[7]).toContain('0x0, from the start of the archive: the file runs from 0x0 to 0x4F');
    expect(s[8]).toBe('Read the other 2 entries the same way; one of them is zlib. The last one ends at 0xF6, right at the footer: the whole tree has been read.');
    expect(s[9]).toContain('To open “TEXT\\README.TXT”, jump to 0x0 and read its 79 bytes exactly as they are');
    same(b);
  });

  test('all compressed: the first file is a zlib stream, header, deflate data and Adler-32', () => {
    const b = load('presets/all-compressed.dat');
    expect(at(b)).toEqual([[0xf6, 4], [0xf2, 4], [0x9a, 4], [0x9e, 4], [0xa2, 10], [0xac, 1], [0xad, 8], [0xb5, 4], [0xb9, 57], [0, 2], [2, 49], [0x33, 4]]);
    const s = say(b);
    expect(s[5]).toContain('flag is 1: the file is a zlib stream');
    expect(s[8]).toContain('2 of them are zlib');
    expect(s[9]).toContain('zlib header 78 DA gives method 8 (deflate), and 0x78 × 256 + 0xDA = 30938 = 31 × 998, as zlib requires');
    expect(s[10]).toBe('Inflate the 49 bytes of deflate data; they should unpack to 270 bytes.');
    expect(s[11]).toContain('big-endian Adler-32 0x81C060EB');
    b[1] = 0xdb;
    expect(say(b)[9]).toContain('= 30939 is not a multiple of 31, so the header is damaged');
    b[0] = 0x77;
    expect(say(b)[9]).toContain('method 7, not 8 (deflate)');
    same(b);
  });

  test('stored and empty presets', () => {
    const st = load('presets/stored.dat');
    expect(at(st)).toEqual([[0x19f, 4], [0x19b, 4], [0x15d, 4], [0x161, 4], [0x165, 10], [0x16f, 1], [0x170, 8], [0x178, 4], [0x17c, 31], [0, 79]]);
    expect(say(st)[8]).toBe('Read the second entry the same way. It ends at 0x19B, right at the footer: the whole tree has been read.');
    const em = load('presets/empty.dat');
    expect(at(em)).toEqual([[8, 4], [4, 4], [0, 4]]);
    expect(say(em)[1]).toContain('12 − 8 − 4 = 0x0');
    expect(last(em)).toBe('Read the file count at 0x0: 0, so the archive holds no files.');
    for (const b of [st, em]) same(b);
  });

  test('a lone entry, spare tree bytes and odd entries say what they are', () => {
    const one = dat([1, 2, 3], [{ name: 'A', flag: 0, unp: 3, packed: 3, off: 0 }], 2);
    expect(at(one).slice(-2)).toEqual([[0x19, 2], [0, 3]]);
    expect(say(one).at(-2)).toBe('That is the only entry. It ends at 0x19; the 2 bytes after it, up to the footer, belong to no entry.');
    const none = dat([], [], 3);
    expect(last(none)).toContain('0, so the archive holds no files. The other 3 bytes of the tree belong to no entry.');
    const odd = dat([1, 2, 3], [{ name: 'A', flag: 2, unp: 9, packed: 3, off: 0 }]);
    expect(say(odd)[5]).toContain('flag is 2, neither 0 (stored) nor 1 (zlib)');
    expect(last(odd)).toContain('with a flag of 2 the format does not say how to read its 3 bytes');
    const short = dat([0x78, 0xda, 0], [{ name: 'A', flag: 1, unp: 9, packed: 3, off: 0 }]);
    expect(last(short)).toContain('its 3 bytes are too few for a zlib stream');
    const mismatch = dat([1, 2, 3], [{ name: 'A', flag: 0, unp: 9, packed: 3, off: 0 }]);
    expect(say(mismatch)[6]).toBe('Unpacked size 9 bytes, packed size 3 bytes; a stored file should have the two equal.');
    const empty = dat([1, 2, 3], [{ name: 'A', flag: 0, unp: 0, packed: 0, off: 0 }]);
    expect(last(empty)).toContain('with a packed size of 0 there is no data to read');
    const past = dat([1, 2, 3], [{ name: 'A', flag: 0, unp: 3, packed: 3, off: 0x1000 }]);
    expect(last(past)).toContain('0x1000 + 3 = 0x1003 runs past the start of the tree at 0x3: the data is not in the data region');
    const noname = dat([1], [{ name: '', flag: 0, unp: 1, packed: 1, off: 0 }]);
    expect(say(noname)[3]).toContain('the name length, 0 bytes, so the name is empty');
    for (const b of [one, none, odd, short, mismatch, empty, past, noname]) same(b);
  });

  test('a tree cut inside an entry names the bytes left, or the footer when none are', () => {
    const b = load('sample.dat');
    const cuts: [number, number[], string][] = [
      [0x9a, [0x9a, 8], 'The first entry at 0x9A needs 4 bytes for its name length. The tree ends at the footer at 0x9A'],
      [0x9c, [0x9a, 2], 'The first entry at 0x9A needs 4 bytes'],
      [0xa0, [0x9e, 2], 'The name would run to 0xAD. The tree ends at the footer at 0xA0, so the entry is cut.'],
      [0xb0, [0xad, 3], 'need 13 bytes from 0xAD'],
      [0xc0, [0xba, 6], 'Entry 2 at 0xBA does not fit before the footer at 0xC0: the tree is too short for the count, and 2 of the 3 entries are missing'],
      [0xe0, [0xba, 31], 'Read the second entry the same way. Entry 3 at 0xD9 does not fit before the footer at 0xE0: the tree is too short for the count, and 1 of the 3 entries is missing'],
    ];
    for (const [cut, step, text] of cuts) {
      const x = retree(b, 0x96, cut);
      expect(at(x)).toContainEqual(step);
      expect(say(x).join(' ')).toContain(text);
      same(x);
    }
  });

  test('a footer that does not fit says why the tree cannot be found', () => {
    const b = load('sample.dat');
    const cut = b.slice(0, 100);
    expect(at(cut)).toEqual([[96, 4]]);
    expect(last(cut)).toContain('but the file is 100 bytes long. The file is cut, has bytes added or a damaged footer. Some readers accept extra bytes in front');
    expect(last(b.slice(0, 5))).toContain('only 5 bytes long; the footer alone needs 8');
    const big = b.slice();
    put32(big, 0xf6, 0xffffffff);
    expect(at(big)).toEqual([[0xfa, 4], [0xf6, 4]]);
    expect(last(big)).toContain('tree size, 4,294,967,295 bytes. It must be at least 4, for the file count, and at most 246 bytes');
    put32(big, 0xf6, 0);
    expect(last(big)).toContain('tree size, 0 bytes');
    expect(tour(new Uint8Array(0))).toEqual([]);
    same(big);
  });

  test('a hostile file count stops at the tree end; a huge tree stops after 5,000 entries', () => {
    const b = load('sample.dat');
    put32(b, 0x96, 0xffffffff);
    expect(at(b)[8]).toEqual([0xba, 60]);
    expect(say(b)[8]).toContain('Entry 4 at 0xF6 does not fit before the footer at 0xF6: the tree is too short for the count, and 4294967292 of the 4294967295 entries are missing');
    same(b);
    const many = dat([7], Array.from({ length: 6000 }, () => ({ name: 'A', flag: 0, unp: 1, packed: 1, off: 0 })));
    const start = performance.now();
    expect(say(many)[8]).toContain('This walk stops after 5000 entries, at 0x');
    expect(performance.now() - start).toBeLessThan(1000);
    same(many);
  });

  test('regressions: names without a folder, unnamed files, a 6-byte zlib file, a rejected zlib header, a preset dictionary', () => {
    expect(say(load('presets/stored.dat'))[4]).toBe('Read the name: “README.TXT”, with no backslash, so no folder.');
    expect(tour(load('presets/stored.dat'), 'tr')[4]!.say).toBe('Adı oku: “README.TXT”; ters eğik çizgi yok, yani klasör de yok.');
    const unnamed = dat([1], [{ name: '', flag: 0, unp: 1, packed: 1, off: 0 }]);
    expect(last(unnamed)).toBe('To open the unnamed file, jump to 0x0 and read its 1 byte exactly as they are.');
    const six = dat([0x78, 0xda, 0, 0, 0, 1], [{ name: 'A', flag: 1, unp: 0, packed: 6, off: 0 }]);
    expect(at(six).at(-1)).toEqual([0, 6]);
    expect(last(six)).toContain('its 6 bytes are too few for a zlib stream, which needs a 2-byte header, deflate data and a 4-byte Adler-32');
    const z = load('presets/all-compressed.dat');
    z[1] = 0xdb;
    expect(at(z).at(-1)).toEqual([0, 2]);
    expect(last(z)).toContain('is not a multiple of 31, so the header is damaged. RFC 1950 tells a decompressor to reject such a header');
    z[0] = 0x77;
    z[1] = 0x09; // 0x7709 = 31 × 983, so only the method is wrong
    expect(last(z)).toContain('method 7, not 8 (deflate)');
    expect(last(z)).toContain('as zlib requires. RFC 1950 tells a decompressor to reject such a header');
    const d = load('presets/all-compressed.dat');
    d[1] = 0xf9; // 0x78F9: preset dictionary bit set, 0x78F9 = 31 × 997
    expect(at(d).slice(-1)).toEqual([[2, 49]]);
    expect(last(d)).toBe('FLG sets the preset dictionary bit, so the first 4 of the next 49 bytes are a dictionary id; inflating needs that dictionary, and the format has no place for one.');
    for (const b of [unnamed, six, z, d]) same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 0; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });
});
