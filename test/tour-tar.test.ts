import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/tar/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const join = (...a: Uint8Array[]) => new Uint8Array(a.flatMap((x) => [...x]));
const ascii = (s: string) => new TextEncoder().encode(s);
const Z = new Uint8Array(512);

/** A POSIX ustar header with a valid checksum; base256 writes the size the GNU way. */
function header(name: string, size: number, tf = '0', base256 = false) {
  const h = new Uint8Array(512);
  h.set(ascii(name));
  h.set(ascii('0000644\0'), 100);
  if (base256) {
    h[124] = 0x80;
    for (let i = 135, x = size; i > 124; i--, x = Math.floor(x / 256)) h[i] = x % 256;
  } else h.set(ascii(size.toString(8).padStart(11, '0') + '\0'), 124);
  h[156] = tf.charCodeAt(0);
  h.set(ascii('ustar\x0000'), 257);
  h.fill(0x20, 148, 156);
  const sum = h.reduce((s, x) => s + x, 0);
  h.set(ascii(sum.toString(8).padStart(6, '0') + '\0 '), 148);
  return h;
}
/** Data padded to whole blocks. */
const data = (b: Uint8Array) => join(b, new Uint8Array((512 - (b.length % 512)) % 512));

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

describe('tar read-order tour', () => {
  test('ustar: checksum, magic, type, name and size of every header, the next one by arithmetic, two zero blocks', () => {
    const b = load('sample.tar');
    expect(at(b)).toEqual([
      [0, 512], [0x101, 8], [0x9c, 1], [0, 100], [0x7c, 12],
      [0x200, 512], [0x29c, 1], [0x27c, 12], [0x400, 36],
      [0x600, 512], [0x69c, 1], [0x600, 100], [0x67c, 12], [0x800, 26],
      [0xa00, 512], [0xa9c, 1], [0xa00, 100], [0xa9d, 100], [0xa7c, 12],
      [0xc00, 1024],
    ]);
    const s = says(b);
    expect(s[0]).toContain('octal 011737 = 5,087');
    expect(s[0]).toContain('is 5,087: they match');
    expect(s[1]).toContain('“ustar\\0” with version “00”');
    expect(s[2]).toContain('“5”: directory');
    expect(s[4]).toContain('next header is at 0x0 + 512 = 0x200');
    expect(s[7]).toContain('octal 00000000044 = 36 bytes');
    expect(s[7]).toContain('36 / 512, rounded up, = 1 block, so the next header is at 0x200 + 512 + 1 × 512 = 0x600');
    expect(s[8]).toContain('“comment=made for fileanatomy.com”');
    expect(s[13]).toContain('486 bytes of padding');
    expect(s[17]).toContain('points to “hello.txt”');
    expect(s[19]).toContain('0xC00 and 0xE00');
    expect(tour(b, 'tr')[7]!.say).toContain('yukarı yuvarlanınca 1 blok tutar; sonraki başlık 0x200 + 512 + 1 × 512 = 0x600 konumunda');
    same(b);
  });

  test('presets: ustar prefix, GNU L long name, pax path', () => {
    const prefix = load('presets/prefix.tar');
    expect(at(prefix)).toEqual([[0, 512], [0x101, 8], [0x9c, 1], [0x159, 155], [0x7c, 12], [0x200, 11], [0x400, 1024]]);
    expect(says(prefix)[3]).toContain('Join the prefix at 0x159, “docs/a-directory-name-long-enough-to-need-the-prefix-field”');
    const gnu = load('presets/gnu.tar');
    expect(at(gnu)).toEqual([[0, 512], [0x101, 8], [0x9c, 1], [0x7c, 12], [0x200, 126], [0x400, 512], [0x49c, 1], [0x400, 100], [0x47c, 12], [0x600, 11], [0x800, 1024]]);
    expect(says(gnu)[1]).toContain('“ustar  \\0”: the old GNU format');
    expect(says(gnu)[2]).toContain('“L”');
    expect(says(gnu)[4]).toContain('It replaces the name of the next entry');
    expect(says(gnu)[7]).toContain('the L entry before it gave the full name');
    const pax = load('presets/pax.tar');
    expect(at(pax)).toEqual([[0, 512], [0x101, 8], [0x9c, 1], [0x7c, 12], [0x200, 135], [0x400, 512], [0x49c, 1], [0x400, 100], [0x47c, 12], [0x600, 11], [0x800, 1024]]);
    expect(says(pax)[4]).toContain('“path=docs/a-file-name');
    expect(says(pax)[7]).toContain('the path record of the pax header before it overrides it');
    for (const b of [prefix, gnu, pax]) same(b);
  });

  test('a pax size record and a base-256 size field change where the next header is', () => {
    const rec = ascii('12 size=700\n');
    const pax = join(header('PaxHeader/x', rec.length, 'x'), data(rec), header('x', 3), new Uint8Array(1024), Z, Z);
    const s = says(pax);
    expect(s[8]).toContain('The pax size record before it overrides that: 700 bytes');
    expect(s[8]).toContain('0x400 + 512 + 2 × 512 = 0xA00');
    expect(at(pax).at(-1)).toEqual([0xa00, 1024]);
    const big = join(header('big.bin', 2 ** 40, '0', true), new Uint8Array(1024));
    expect(last(big)).toContain('starts with 0x80, high bit set: GNU base-256, not octal, so the size is 1,099,511,627,776 bytes');
    expect(last(big)).toContain('the file ends at 0x600: the entry is cut');
    same(pax);
    same(big);
  });

  test('a directory with a size has no data blocks', () => {
    const b = join(header('d/', 1024, '5'), Z, Z);
    expect(says(b)[2]).toContain('its size field (1,024) is ignored');
    expect(says(b)[4]).toContain('the next header is at 0x0 + 512 = 0x200');
    expect(at(b).at(-1)).toEqual([0x200, 1024]);
    same(b);
  });

  test('a checksum that does not match is named', () => {
    const b = load('sample.tar');
    b[0x10] = 1;
    expect(says(b)[0]).toContain('is 5,088: they differ, so the header is damaged');
  });

  test('the end: record padding, a lone zero block, appended data, a missing end', () => {
    const pad = join(header('a', 0), Z, Z, Z, Z);
    expect(at(pad).slice(-2)).toEqual([[0x200, 1024], [0x600, 1024]]);
    expect(last(pad)).toContain('The 2 blocks of zeros after them only pad the file to 0xA00');
    const lone = join(header('a', 0), Z, ascii('trailing'));
    expect(last(lone)).toContain('8 bytes after the end of the archive are not tar blocks');
    expect(says(lone).at(-2)).toContain('A single block of zeros at 0x200, where POSIX asks for two');
    const between = join(header('a', 0), Z, header('b', 0), Z, Z);
    expect(says(between)[5]).toContain('After the single zero block at 0x200, where GNU tar stops unless run with -i');
    const junk = join(header('a', 0), new Uint8Array(512).fill(7));
    expect(last(junk)).toContain('The block at 0x200 has no ustar magic');
    const none = join(header('a', 5), ascii('hello'));
    expect(says(none).at(-2)).not.toContain('padding');
    expect(last(none)).toContain('without the two zero blocks that close an archive, before the last data block is filled to 512 bytes');
    for (const b of [pad, lone, between, junk, none]) same(b);
  });

  test('many entries: the middle ones are summed up, the last is walked, and the tour ends at the zero blocks', () => {
    const b = join(...Array.from({ length: 50 }, (_, i) => header(`f${i}`, 0)), Z, Z);
    const s = says(b);
    expect(s).toContainEqual('Entries 4 to 49 are read the same way: checksum, type, name, size, then on to the next header. The last entry starts at 0x6200.');
    expect(at(b).at(-1)).toEqual([0x6400, 1024]);
    same(b);
  });

  test('truncated anywhere: the tour stops where the bytes stop and says why', () => {
    const b = load('sample.tar');
    expect(last(b.slice(0, 0x300))).toContain('Only 256 bytes are left at 0x200, fewer than a 512-byte header');
    expect(last(b.slice(0, 0x810))).toContain('The data needs 26 bytes from 0x800, but the file ends at 0x810: the entry is cut');
    expect(last(b.slice(0, 0xe00))).toContain('A single block of zeros at 0xC00');
    expect(last(b.slice(0, 0xe00))).toContain('the archive may have been cut');
    expect(last(b.slice(0, 0xc00))).toContain('without the two zero blocks');
    for (let n = 262; n <= b.length; n += 7) same(b.slice(0, n));
  });
  test('a link target from a K entry or a pax linkpath record wins over the link name field', () => {
    const target = 'dir/' + 'x'.repeat(120);
    const k = join(header('././@LongLink', target.length + 1, 'K'), data(ascii(target + '\0')), header('././@LongLink', 3, 'L'), data(ascii('ln\0')), header('ln', 0, '2'), Z, Z);
    expect(says(k)).toContainEqual(expect.stringContaining('but the K entry before it gave the target, and that wins: “dir/'));
    const rec = ` linkpath=${target}\n`;
    const n = rec.length + String(rec.length + 3).length;
    const x = join(header('PaxHeader/ln', n, 'x'), data(ascii(n + rec)), header('ln', 0, '2'), Z, Z);
    expect(says(x)).toContainEqual(expect.stringContaining('but the linkpath record of the pax header before it gave the target'));
    same(k);
    same(x);
  });

  test('GNU tar skips a damaged header but accepts a signed checksum; a lone zero block among the summed-up entries is named', () => {
    const bad = load('sample.tar');
    bad[0x10] = 1;
    expect(says(bad)[0]).toContain('GNU tar skips it (“Skipping to next header”)');
    const h = header('a', 0);
    h[1] = 0xe9;
    h.fill(0x20, 148, 156);
    h.set(ascii((h.reduce((s, x) => s + (x > 127 ? x - 256 : x), 0)).toString(8).padStart(6, '0') + '\0 '), 148);
    expect(says(join(h, Z, Z))[0]).toContain('equals the sum with bytes read as signed');
    const lone = join(...Array.from({ length: 6 }, (_, i) => header(`f${i}`, 0)), Z, header('g', 0), header('h', 0), Z, Z);
    expect(says(lone)).toContainEqual(expect.stringContaining('Among them is a single zero block at 0xC00, where GNU tar stops unless run with -i'));
    for (const b of [bad, lone]) same(b);
  });

  test('a base-256 size past 2^53 is not printed as a rounded number', () => {
    const h = header('big', 0, '0', true);
    h.fill(0xff, 125, 136);
    h.fill(0x20, 148, 156);
    h.set(ascii(h.reduce((s, x) => s + x, 0).toString(8).padStart(6, '0') + '\0 '), 148);
    const b = join(h, ascii('data'));
    expect(last(b)).toContain('so the size is over 2^53 bytes. The data needs over 2^53 bytes from 0x200');
    same(b);
  });
});
