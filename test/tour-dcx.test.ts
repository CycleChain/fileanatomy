import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { dcx } from '../src/formats/dcx';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/dcx/' + path));
/** Runs the DCX parser directly: a cut file may no longer match DCX, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  dcx(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.dcx', 'presets/compact.dcx', 'presets/reordered.dcx', 'presets/single.dcx'];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThanOrEqual(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

/** A DCX with `n` pages of a 1×1, 8-bit, 1-plane PCX header plus 2 data bytes each, right after a short table. */
function many(n: number) {
  const start = 4 + (n + 1) * 4;
  const b = new Uint8Array(start + n * 130);
  put32(b, 0, 0x3ade68b1);
  for (let i = 0; i < n; i++) {
    const o = start + i * 130;
    put32(b, 4 + i * 4, o);
    b.set([0x0a, 5, 1, 8], o);
    b[o + 65] = 1;
    b[o + 66] = 2;
  }
  return b;
}

describe('DCX read-order tour', () => {
  test('sample: magic, table, the zero and the reserved slots, page 1 header and scan lines, page 2 to the end', () => {
    const b = load('sample.dcx');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 4], [4, 8], [12, 4], [0x1004, 128], [0x1084, 12], [0x1090, 146]]);
    const s = say(b);
    expect(s[0]).toContain('B1 68 DE 3A, 0x3ADE68B1 stored little-endian');
    expect(s[1]).toContain('2 offsets of 4 bytes, one per page in page order: 0x1004, 0x1090');
    expect(s[2]).toBe('The 0 at 0xC ends the table after 2 pages. The 1,021 zero slots after it, up to 0x1004, are unused: the writer reserved all 1024.');
    expect(s[3]).toContain('0x0A, version 5, encoding 1, 8 bits per pixel in 3 planes, 4 × 2 px from its window');
    expect(s[4]).toContain('2 lines of 3 planes × 4 bytes decode to 24 bytes; the page stores 12 bytes for them up to 0x1090, where page 2 starts');
    expect(s[5]).toContain('the last page, page 2, at 0x1090');
    expect(s[5]).toContain('3 × 3 px from its window. The page is 146 bytes, up to the end of the file');
    expect(tour(b, 'tr')[5]!.say).toContain('Sayfa dosyanın sonuna kadar 146 byte');
    same(b);
  });

  test('compact: a short table, three pages in a row', () => {
    const b = load('presets/compact.dcx');
    expect(at(b)).toEqual([[0, 4], [4, 12], [16, 4], [0x14, 128], [0x94, 4], [0x98, 146], [0x12a, 140]]);
    const s = say(b);
    expect(s[2]).toBe('The 0 at 0x10 ends the table after 3 pages.');
    expect(s[3]).toContain('1 bit per pixel in 1 plane, 8 × 2 px');
    expect(s[5]).toContain('Go to page 2 at 0x98');
    expect(s[5]).toContain('146 bytes, up to 0x12A, where page 3 starts');
    expect(s[6]).toContain('the last page, page 3, at 0x12A');
    same(b);
  });

  test('reordered: the table order wins over the file order', () => {
    const b = load('presets/reordered.dcx');
    expect(at(b)).toEqual([[0, 4], [4, 8], [12, 4], [0x9c, 128], [0x11c, 18], [0x10, 140]]);
    const s = say(b);
    expect(s[1]).toContain('0x9C, 0x10');
    expect(s[4]).toContain('3 lines of 3 planes × 6 bytes decode to 54 bytes; the page stores 18 bytes for them up to the end of the file');
    expect(s[5]).toContain('The page is 140 bytes, up to 0x9C, where page 1 starts');
    expect(tour(b, 'tr')[5]!.say).toContain('1. sayfanın başladığı 0x9C konumuna kadar 140 byte');
    same(b);
  });

  test('single: one paletted page ends with the 0x0C marker and the palette', () => {
    const b = load('presets/single.dcx');
    expect(at(b)).toEqual([[0, 4], [4, 4], [8, 4], [0x1004, 128], [0x1084, 8], [0x108c, 769]]);
    const s = say(b);
    expect(s[2]).toContain('1,022 zero slots');
    expect(s[4]).toContain('4 lines of 1 plane × 4 bytes decode to 16 bytes; the page stores 8 bytes for them up to the palette marker at 0x108C');
    expect(s[5]).toContain('0x0C marker at 0x108C and a 256-colour palette');
    // without the marker the palette is not claimed
    b[0x108c] = 0;
    expect(at(b).at(-1)).toEqual([0x1084, 777]);
    same(b);
  });

  test('cut files say where they stop', () => {
    const b = load('sample.dcx');
    expect(last(b.slice(0, 3))).toContain('only 3 bytes: the 4-byte magic does not fit');
    expect(last(b.slice(0, 10))).toContain('The file ends at 0xA, inside the table, before the 0 that ends it');
    expect(at(b.slice(0, 10)).at(-1)).toEqual([8, 2]);
    const head = b.slice(0, 0x1004);
    expect(at(head).slice(3)).toEqual([[4, 4], [8, 4]]);
    expect(say(head)[3]).toContain('Page 1’s offset, 0x1004, is the end of the file: the page is missing');
    expect(tour(head, 'tr')[3]!.say).toContain('tam dosyanın sonunu gösteriyor');
    expect(last(head)).toContain('Page 2’s offset, 0x1090, is past the end of the file at 0x1004');
    const mid = b.slice(0, 0x1050);
    expect(say(mid)[3]).toContain('Only 76 bytes are left up to the end of the file, less than the 128-byte PCX header');
    expect(at(mid).at(-1)).toEqual([8, 4]);
    const data = b.slice(0, 0x1088);
    expect(at(data).slice(3)).toEqual([[0x1004, 128], [0x1084, 4], [8, 4]]);
    expect(say(data)[4]).toContain('the page stores 4 bytes for them up to the end of the file');
    const p2 = b.slice(0, 0x10a0);
    expect(last(p2)).toContain('Only 16 bytes are left up to the end of the file');
  });

  test('odd tables: no magic, no pages, an offset inside the table, no PCX mark, no zero in 1024 slots', () => {
    const b = load('presets/compact.dcx');
    b[0] = 0;
    expect(say(b)[0]).toContain('0x3ADE6800, not the 0x3ADE68B1 a DCX file starts with');
    same(b);
    const none = new Uint8Array(16);
    put32(none, 0, 0x3ade68b1);
    expect(at(none)).toEqual([[0, 4], [4, 4]]);
    expect(last(none)).toContain('The first slot at 0x4 is already 0');
    same(none);
    const c = load('presets/compact.dcx');
    put32(c, 8, 6);
    expect(at(c)[5]).toEqual([8, 4]);
    expect(say(c)[5]).toContain('Page 2’s offset, 0x6, points into the magic and the table, which end at 0x14');
    c[0x12a] = 0x0b;
    expect(last(c)).toContain('Its first byte is 0xB, not the 0x0A a PCX header starts with');
    expect(at(c).at(-1)).toEqual([0x12a, 140]);
    same(c);
    const full = new Uint8Array(4 + 1024 * 4 + 8).fill(1);
    put32(full, 0, 0x3ade68b1);
    expect(last(full)).toContain('No 0 ends the table in its 1024 slots, up to 0x1004');
    expect(at(full)).toEqual([[0, 4], [4, 4096], [0x1000, 4]]);
    same(full);
    // a full table that ends right at 0x1004 still marks the whole last slot
    expect(at(full.slice(0, 0x1004)).at(-1)).toEqual([0x1000, 4]);
  });

  test('one-byte counts read in the singular', () => {
    const b = many(2);
    b[16 + 66] = 1;
    expect(say(b)[4]).toContain('1 line of 1 plane × 1 byte decode to 1 byte;');
    const cut = b.slice(0, 16 + 130 + 1);
    expect(last(cut)).toContain('Only 1 byte is left up to the end of the file');
    same(cut);
  });

  test('more than 8 pages: page 2, a summary from the table, then the last page', () => {
    const b = many(12);
    const start = 4 + 13 * 4;
    put32(b, 4 + 5 * 4, 0xffffff);
    expect(at(b)).toEqual([[0, 4], [4, 48], [52, 4], [start, 128], [start + 128, 2], [start + 130, 130], [12, 36], [start + 11 * 130, 130]]);
    const s = say(b);
    expect(s[1]).toContain(`0x38, 0xBA, 0x13C, 0x1BE … and 8 more`);
    expect(s[6]).toBe('Read pages 3 to 11 the same way, each from its offset here in the table: 8 start with a PCX header, 1 points at or past the end of the file.');
    expect(s[7]).toContain('the last page, page 12');
    same(b);
    const big = many(1023);
    expect(tour(big).length).toBe(8);
    same(big);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x40 || (n > 0xff0 && n < 0x10a0) ? 1 : 7) same(whole.slice(0, n));
    }
  });

  test('hostile windows and offsets do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      const o = new DataView(b.buffer).getUint32(4, true);
      b.fill(0xff, o + 4, o + 12);
      b[o + 65] = 0xff;
      b[o + 66] = 0xff;
      b[o + 67] = 0xff;
      const start = performance.now();
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const b = many(1023);
    for (let i = 0; i < 1023; i += 2) put32(b, 4 + i * 4, 0xfffffff0);
    const start = performance.now();
    same(b);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
