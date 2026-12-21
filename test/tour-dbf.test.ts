import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { dbf } from '../src/formats/dbf';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/dbf/' + path));
/** Runs the DBF parser directly: a cut table no longer matches DBF, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  dbf(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.dbf', 'presets/empty.dbf', 'presets/memo.dbf', 'presets/vfp.dbf'];
const HEADER = [[0, 1], [1, 3], [4, 4], [8, 2], [10, 2]];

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

describe('DBF read-order tour', () => {
  test('sample: header, descriptors to 0x0D, the first record field by field, record 2, the last record, 0x1A', () => {
    const b = load('sample.dbf');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [29, 1], [0x20, 32], [0x40, 32], [0x60, 32], [0x80, 1], [0x81, 1], [0x82, 10], [0x8c, 5], [0x91, 8], [0x99, 24], [0xb1, 24], [0xc9, 1]]);
    const s = say(b);
    expect(s[0]).toContain('0x03: dBASE III, no memo.');
    expect(s[1]).toContain('year 126 + 1900 = 2026, month 12, day 11');
    expect(s[3]).toContain('129 (0x81)');
    expect(s[5]).toContain('0x00: not set');
    expect(s[7]).toContain('“COUNT”, type N (numeric), 5 bytes. In a record it takes bytes 11 to 15');
    expect(s[9]).toContain('32 + 3 × 32 + 1 = 129, the header length. 1 + 10 + 5 + 8 = 24, the record length.');
    expect(s[10]).toContain('20: a space, so the record is live');
    expect(s[11]).toBe('NAME is at 0x81 + 1 = 0x82 (the 1 skips the deletion flag), 10 bytes: “Byte”.');
    expect(s[12]).toContain('0x81 + 11 = 0x8C, 5 bytes: 42');
    expect(s[13]).toContain('2026-12-11');
    expect(s[14]).toContain('0x81 + 1 × 24 = 0x99. Its flag is 2A: *, so the record is marked deleted');
    expect(s[15]).toContain('The last of the 3 records is at 0x81 + 2 × 24 = 0xB1');
    expect(s[16]).toBe('At 0x81 + 3 × 24 = 0xC9 the 0x1A end-of-file marker closes the table. That is the end of the file.');
    expect(say(b)[0]).not.toBe(tour(b, 'tr')[0]!.say);
    same(b);
  });

  test('empty table: no records, the marker right at the header length', () => {
    const b = load('presets/empty.dbf');
    expect(at(b)).toEqual([...HEADER, [29, 1], [0x20, 32], [0x40, 32], [0x60, 1], [0x61, 1]]);
    expect(say(b)[8]).toContain('32 + 2 × 32 + 1 = 97, the header length. 1 + 4 + 8 = 13');
    expect(last(b)).toBe('There are no records. At 0x61 the 0x1A end-of-file marker closes the table. That is the end of the file.');
    // without the marker the header length points at the end of the file
    const cut = b.slice(0, 0x61);
    expect(last(cut)).toContain('there are no records, and no 0x1A end-of-file marker');
    expect(at(cut).at(-1)).toEqual([8, 2]);
    for (const x of [b, cut]) same(x);
  });

  test('memo: bit 7 names the .dbt, the M cell is a block number into it, a 1-byte logical', () => {
    const b = load('presets/memo.dbf');
    expect(at(b).slice(10)).toEqual([[0xa0, 1], [0xa1, 1], [0xa2, 12], [0xae, 10], [0xb8, 1], [0xb9, 6], [0xbf, 30], [0xdd, 30], [0xfb, 1]]);
    const s = say(b);
    expect(s[0]).toContain('0x8B: dBASE IV, memo. Bit 7 is set, which says a .dbt memo file goes with the table; that is a separate file');
    expect(s[5]).toContain('0x57: the current ANSI code page, assumed Western here, code page 1252');
    expect(s[8]).toContain('1 byte. In a record it takes byte 23.');
    expect(s[9]).toContain('6 bytes, 2 decimals');
    expect(s[13]).toContain('0xA1 + 13 = 0xAE, 10 bytes: block 1. It is a block number in the .dbt file; the memo itself is in that separate file');
    expect(s[14]).toContain('1 byte: T (true)');
    expect(s[15]).toContain('6 bytes: 1.50');
    same(b);
  });

  test('FoxBASE 0xFB uses the whole version byte: no memo flag is read from bit 7', () => {
    const b = load('presets/memo.dbf');
    b[0] = 0xfb;
    expect(say(b)[0]).toContain('0xFB: FoxBASE.');
    expect(say(b)[0]).not.toContain('Bit 7');
    same(b);
  });

  test('Visual FoxPro: table flags, 263-byte backlink in the header length, binary cells', () => {
    const b = load('presets/vfp.dbf');
    expect(at(b)).toEqual([...HEADER, [28, 1], [29, 1], [0x20, 32], [0x40, 32], [0x60, 32], [0x80, 32], [0xa0, 1], [0xa1, 263], [0x1a8, 1], [0x1a9, 4], [0x1ad, 8], [0x1b5, 8], [0x1bd, 6], [0x1c3, 27], [0x1de, 1]]);
    const s = say(b);
    expect(s[5]).toContain('Bit 1 is clear: no .fpt memo file');
    expect(s[11]).toContain('32 + 4 × 32 + 1 + 263 = 424, the header length. 1 + 4 + 8 + 8 + 6 = 27');
    expect(s[12]).toContain('Its first byte is 00: a free table');
    expect(s[15]).toContain('8 bytes: 19.9900');
    expect(s[16]).toContain('8 bytes: 2026-12-11 09:30:00');
    expect(s[17]).toContain('6 bytes: “AX-100”');
    expect(last(b)).toContain('At 0x1A8 + 2 × 27 = 0x1DE the 0x1A end-of-file marker');
    b[28] = 2;
    b.set([...'DB.DBC'].map((c) => c.charCodeAt(0)), 0xa1);
    expect(say(b)[5]).toContain('Bit 1 is set: a .fpt memo file goes with the table');
    expect(say(b)[12]).toContain('belongs to the database “DB.DBC”');
    same(b);
  });

  test('mismatched lengths, a missing marker, trailing bytes, too few records', () => {
    const b = load('sample.dbf');
    put16(b, 10, 25);
    expect(say(b)[9]).toContain('1 + 10 + 5 + 8 = 24, but the record length says 25.');
    same(b);
    const noEof = load('sample.dbf').slice(0, 0xc9);
    expect(last(noEof)).toContain('0xB1. Its flag is 20: a space, so the record is live. The file ends at 0xC9, right after the last record, without the 0x1A end-of-file marker');
    const extra = new Uint8Array([...load('sample.dbf'), 1, 2]);
    expect(last(extra)).toContain('closes the table; the 2 bytes after it are not part of it.');
    const other = load('sample.dbf');
    other[0xc9] = 0x41;
    expect(at(other).at(-1)).toEqual([0xc9, 1]);
    expect(last(other)).toBe('After the last record, at 0xC9, the byte is 41, not the 0x1A end-of-file marker: the 1 byte from here is not part of the table.');
    const more = load('sample.dbf');
    put32(more, 4, 5);
    expect(at(more).at(-1)).toEqual([0xc9, 1]);
    expect(last(more)).toBe('The header counts 5 records, but after 3 whole ones the file ends at 0xCA; the 1 byte left at 0xC9 is not a whole record.');
    for (const x of [noEof, extra, other, more]) same(x);
  });

  test('regressions: no records but data, a header length in the fixed header, a padded last record, a bad flag, too few whole records', () => {
    const none = load('sample.dbf');
    put32(none, 4, 0);
    expect(last(none)).toBe('The header counts no records; at 0x81, the byte is 20, not the 0x1A end-of-file marker: the 73 bytes from here are not part of the table.');
    const low = load('sample.dbf');
    put16(low, 8, 0x10);
    expect(last(low)).toBe('The header length, 0x10, points before the end of the column descriptors at 0x81: the records cannot start there.');
    // the record length is 6 bytes longer than the columns: the file ends after that padding, not after the last cell
    const pad = load('sample.dbf');
    put32(pad, 4, 1);
    put16(pad, 10, 30);
    const one = pad.slice(0, 0x81 + 30);
    expect(last(one)).toContain('2026-12-11. The file ends at 0x9F, right after the last record');
    const flag = load('sample.dbf');
    flag[0x99] = 0x41;
    expect(say(flag)[14]).toContain('Its flag is 41: neither a space nor *: not a flag the format defines.');
    const more = load('sample.dbf');
    put32(more, 4, 5);
    expect(say(more).at(-2)).toContain('The last of the 3 whole records is at 0x81 + 2 × 24 = 0xB1');
    expect(tour(more, 'tr').at(-2)!.say).toContain('3 tam kaydın sonuncusu');
    const extra1 = new Uint8Array([...load('sample.dbf'), 0]);
    expect(last(extra1)).toContain('closes the table; the 1 byte after it is not part of it.');
    for (const x of [none, low, one, flag, more, extra1]) same(x);
  });

  test('a cut file says where it stops', () => {
    const b = load('sample.dbf');
    expect(last(b.slice(0, 10))).toBe('The file is only 10 bytes long; the header needs 32.');
    expect(at(b.slice(0, 0x50)).at(-1)).toEqual([0x40, 16]);
    expect(last(b.slice(0, 0x50))).toBe('Column descriptor 2 at 0x40 needs 32 bytes, but the file ends at 0x50.');
    expect(last(b.slice(0, 0x80))).toContain('After 3 column descriptors the file ends at 0x80 before the 0x0D');
    expect(last(b.slice(0, 0x81))).toContain('all 3 records are missing');
    expect(last(b.slice(0, 0x90))).toBe('The header counts 3 records, but the file ends at 0x90 before the first whole one; the 15 bytes left at 0x81 are not a whole record.');
    expect(last(b.slice(0, 0xa0))).toContain('after 1 whole one the file ends at 0xA0; the 7 bytes left at 0x99 are not a whole record');
    expect(at(b.slice(0, 0xa0)).slice(-2)).toEqual([[0x91, 8], [0x99, 7]]);
  });

  test('many columns are summed up; the first record names 6 and counts the rest', () => {
    const n = 14;
    const hl = 32 + n * 32 + 1;
    const b = new Uint8Array(hl + 1 + n + 1);
    b[0] = 3;
    b.set([126, 12, 11], 1);
    put32(b, 4, 1);
    put16(b, 8, hl);
    put16(b, 10, n + 1);
    for (let i = 0; i < n; i++) {
      b.set([0x41 + i], 32 + i * 32);
      b[32 + i * 32 + 11] = 0x43;
      b[32 + i * 32 + 16] = 1;
    }
    b[hl - 1] = 0x0d;
    b.fill(0x20, hl, hl + n + 1);
    b[hl + n + 1] = 0x1a;
    const p = at(b);
    expect(p.slice(6, 17)).toEqual([...Array.from({ length: 10 }, (_, i) => [32 + i * 32, 32]), [32 + 320, 128]]);
    expect(say(b)[16]).toBe('Read the other 4 descriptors the same way, 32 bytes each, up to 0x1E0.');
    expect(say(b)[17]).toContain('1 + the 14 column lengths = 15, the record length.');
    expect(say(b)[24]).toContain('The other 8 columns follow the same way, to the end of the record at 0x1F0.');
    same(b);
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
      const start = performance.now();
      put32(b, 4, 0xffffffff);
      same(b);
      put16(b, 10, 0);
      same(b);
      put16(b, 8, 0xffff);
      same(b);
      put16(b, 8, 33);
      same(b);
      b[0] = 0xff;
      b[32] = 0x0d;
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
    // no terminator anywhere: the walk stops after MAX_COLS descriptors
    const big = new Uint8Array(1 << 20);
    big[0] = 3;
    put32(big, 4, 0xffffffff);
    put16(big, 10, 1);
    const start = performance.now();
    same(big);
    expect(last(big)).toContain('After 1,024 column descriptors there is still no 0x0D, so this walk stops.');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
