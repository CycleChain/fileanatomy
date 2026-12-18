import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { mo } from '../src/formats/mo';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/mo/' + path));
/** Runs the MO parser directly: a cut file may no longer match MO, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  mo(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const HEADER = [[0, 4], [4, 4], [8, 4], [12, 8], [20, 8]];
const PRESETS = ['sample.mo', 'presets/big-endian.mo', 'presets/no-hash.mo', 'presets/plural.mo'];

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

describe('MO read-order tour', () => {
  test('sample: the header, the hash lookup of the empty msgid to the PO header, then "Hello" past a collision to its msgstr', () => {
    const b = load('sample.mo');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x5c, 4], [0x1c, 8], [0x3c, 8], [0x8b, 171], [0x107, 13], [0x5c, 4], [0x68, 4], [0x24, 8], [0x71, 6], [0x44, 8], [0x136, 8]]);
    const s = say(b);
    expect(s[0]).toContain('DE 12 04 95, the magic 0x950412DE stored little-endian');
    expect(s[3]).toContain('4 × 8 = 32 bytes');
    expect(s[4]).toContain('5 slots of 4 bytes at 0x5C');
    expect(s[5]).toContain('hashpjw: 0, and 0 mod 5 = 0, so read slot 0 at 0x5C: it holds 1, so string 0, whose msgid matches');
    expect(s[7]).toContain('length 170, offset 0x8B');
    expect(s[8]).toContain('6 “Name: value” lines in 170 bytes up to its NUL at 0x135');
    expect(s[8]).toContain('GNU gettext assumes 2 forms, plural=(n != 1)');
    expect(s[9]).toContain('“charset=” in the header: “UTF-8”');
    expect(s[10]).toContain('Hash “Hello” with hashpjw: 5161775, and 5161775 mod 5 = 0');
    expect(s[10]).toContain('move on by 1 + 5161775 mod 3 = 3 slots');
    expect(s[11]).toContain('Probe 2, slot 3 at 0x68: it holds 2, so string 1, whose msgid matches');
    expect(s[13]).toContain('“Hello”: 5 bytes and a closing NUL');
    expect(s[15]).toBe('The msgstr at 0x136 reads “Merhaba”, 7 bytes and a closing NUL: this is what gettext returns for “Hello”.');
    expect(tour(b, 'tr')[15]!.say).toBe('0x136 konumundaki msgstr “Merhaba” okunur, 7 byte ve sondaki NUL: gettext’in “Hello” için döndürdüğü budur.');
    same(b);
  });

  test('big-endian reads the same values from the swapped bytes', () => {
    const b = load('presets/big-endian.mo');
    expect(at(b)).toEqual(at(load('sample.mo')));
    expect(say(b)[0]).toContain('95 04 12 DE, the magic 0x950412DE stored big-endian');
    expect(say(b).slice(1)).toEqual(say(load('sample.mo')).slice(1));
  });

  test('no hash table: binary search of the sorted originals', () => {
    const b = load('presets/no-hash.mo');
    expect(at(b)).toEqual([...HEADER, [0x1c, 8], [0x3c, 8], [0x77, 171], [0xf3, 13], [0x24, 8], [0x5d, 6], [0x44, 8], [0x122, 8]]);
    const s = say(b);
    expect(s[4]).toContain('Hash table size 0: there is no hash table');
    expect(s[5]).toContain('the 4 sorted originals for the empty msgid: after 3 comparisons, entry 0 at 0x1C matches: length 0, offset 0x5C');
    expect(s[9]).toContain('for “Hello”: after 2 comparisons, entry 1 at 0x24 matches');
    expect(last(b)).toContain('“Merhaba”');
  });

  test('plural: Plural-Forms in the header, msgid_plural and the NUL-separated forms', () => {
    const b = load('presets/plural.mo');
    expect(at(b)).toEqual([...HEADER, [0x4c, 4], [0x1c, 8], [0x34, 8], [0x78, 214], [0x130, 28], [0xf4, 13], [0x50, 4], [0x24, 8], [0x61, 17], [0x3c, 8], [0x14e, 18]]);
    const s = say(b);
    expect(s[8]).not.toContain('assumes');
    expect(s[9]).toContain('“nplurals=2; plural=(n != 1);”. 2 forms');
    expect(s[10]).toContain('“charset=” in the header: “UTF-8”');
    expect(s[11]).toContain('Hash “%d file” with hashpjw: 191287301, and 191287301 mod 5 = 1');
    expect(s[13]).toContain('“%d file”, a NUL byte, then the msgid_plural “%d files”');
    expect(last(b)).toContain('2 forms separated by NUL bytes: “%d dosya”, “%d dosya”');
  });

  test('every preset: same bytes in both languages', () => {
    for (const p of PRESETS) same(load(p));
  });

  test('a hash table of 1 or 2 slots is not used', () => {
    const b = load('sample.mo');
    put32(b, 20, 2);
    expect(say(b)[4]).toContain('only when it has more than 2 slots');
    expect(at(b)[5]).toEqual([0x1c, 8]);
    same(b);
  });

  test('a hash table past the end falls back to binary search', () => {
    const b = load('sample.mo');
    put32(b, 24, 0x150);
    expect(say(b)[4]).toContain('from 0x150 to 0x164, past the end of the file at 0x156');
    expect(at(b)[5]).toEqual([0x1c, 8]);
    same(b);
  });

  test('a full hash chain stops after the slot count, a slot past the strings stops at once', () => {
    const b = load('sample.mo');
    b.set([2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0], 0x5c);
    expect(say(b)[6]).toContain('After 5 probes this walk stops looking');
    same(b);
    put32(b, 0x5c, 99);
    expect(say(b)[5]).toContain('it holds 99, string 98, but there are only 4 strings');
    same(b);
  });

  test('bad magic, unknown major revision, minor revision, no strings', () => {
    const b = load('sample.mo');
    put32(b, 4, 0x20000);
    expect(say(b)).toEqual(['Read the first 4 bytes: DE 12 04 95, the magic 0x950412DE stored little-endian. Every number after it is read in the same byte order.', 'Revision 2.0: only major revisions 0 and 1 exist, so GNU gettext rejects the file.']);
    put32(b, 4, 1);
    expect(say(b)[1]).toContain('minor 1 is not 0');
    put32(b, 4, 0);
    put32(b, 8, 0);
    expect(at(b)).toEqual([[0, 4], [4, 4], [8, 4]]);
    expect(last(b)).toContain('the catalog is empty');
    b[0] = 0;
    expect(at(b)).toEqual([[0, 4]]);
    expect(last(b)).toContain('not 0x950412DE in either byte order');
  });

  test('a huge string count cannot run the tables past the file', () => {
    const b = load('sample.mo');
    put32(b, 8, 0xffffffff);
    expect(last(b)).toContain('would end at 0x800000014, past the end of the file at 0x156');
    same(b);
  });

  test('truncated at every point: honest and bounded', () => {
    const b = load('sample.mo');
    expect(last(b.slice(0, 2))).toContain('only 2 bytes long');
    expect(last(b.slice(0, 0x10))).toContain('The 28-byte header is cut: the file ends at 0x10');
    expect(last(b.slice(0, 0x40))).toContain('The translation table would end at 0x5C, past the end of the file at 0x40');
    expect(say(b.slice(0, 0x70))[5]).toContain('its msgid at 0x70 lies past the end of the file at 0x70');
    expect(last(b.slice(0, 0x70))).toContain('there is no message to look up');
    expect(say(b.slice(0, 0x100))[7]).toContain('would end at 0x135, past the end of the file at 0x100');
    expect(last(b.slice(0, 0x13c))).toContain('would end at 0x13D, past the end of the file at 0x13C');
    for (let n = 2; n <= b.length; n++) same(b.slice(0, n));
  });

  test('a minor revision without a hash table is rejected, and a slot past the strings is a system-dependent string', () => {
    const b = load('presets/no-hash.mo');
    put32(b, 4, 1);
    expect(at(b)).toEqual(HEADER);
    expect(last(b)).toContain('minor revision 1 needs one, so GNU gettext rejects the file');
    same(b);
    const c = load('sample.mo');
    put32(c, 4, 1);
    put32(c, 0x5c, 9);
    expect(last(c)).toContain('it holds 9, past the 4 strings of the original table: a system-dependent string');
    same(c);
  });

  test('strcmp: a msgid whose length matches but whose next byte is not NUL differs', () => {
    const b = load('sample.mo');
    b[0x71 + 5] = 0x41;
    expect(say(b)[10]).toContain('whose msgid differs');
    expect(last(b)).toContain('Probe 4, slot 4 at 0x6C: it is 0, an empty slot, so “Hello” is not in the catalog.');
    same(b);
  });

  test('no closing NUL is claimed where there is none', () => {
    const b = load('sample.mo');
    b[0x135] = 0x41;
    b[0x136 + 7] = 0x41;
    expect(say(b)[8]).toContain('the byte after them, at 0x135, is not a NUL');
    expect(last(b)).toBe('The msgstr at 0x136 reads “Merhaba”, 7 bytes, but the byte after them, at 0x13D, is not a NUL: the string gettext returns runs on past them.');
    same(b);
  });

  test('a header without a number after nplurals= falls back to 2 forms; the plural rule is read before the charset', () => {
    const b = load('presets/plural.mo');
    b[0x130 + 9] = 0x78;
    expect(say(b)[9]).toContain('No number follows “nplurals=”, so GNU gettext ignores the rule and assumes 2 forms');
    same(b);
  });

  test('a long msgid caps the bytes compared along a hash chain', () => {
    const big = 'Q'.repeat(1 << 22);
    const enc = new TextEncoder();
    const hdr = enc.encode('Content-Type: text/plain; charset=UTF-8\n');
    const [a, c] = [enc.encode(big + 'a'), enc.encode(big + 'b')];
    const H = 28 + 3 * 16, slots = 1003, data = H + slots * 4;
    const b = new Uint8Array(data + 1 + a.length + 1 + c.length + 1 + hdr.length + 1 + 2 + 2);
    const v = new DataView(b.buffer);
    const w = (o: number, x: number) => v.setUint32(o, x, true);
    [0x950412de, 0, 3, 28, 28 + 24, slots, H].forEach((x, i) => w(i * 4, x));
    let p = data;
    for (const [i, s] of [new Uint8Array(0), a, c].entries()) (w(28 + i * 8, s.length), w(32 + i * 8, p), b.set(s, p), (p += s.length + 1));
    for (const [i, s] of [hdr, enc.encode('x'), enc.encode('y')].entries()) (w(52 + i * 8, s.length), w(56 + i * 8, p), b.set(s, p), (p += s.length + 1));
    for (let i = 1; i < slots; i++) w(H + i * 4, 3);
    w(H, 1);
    const t0 = performance.now();
    expect(last(b)).toContain('After 3 probes this walk stops looking');
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
