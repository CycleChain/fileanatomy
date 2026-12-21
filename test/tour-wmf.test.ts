import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { wmf } from '../src/formats/wmf';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/wmf/' + path));
/** Runs the WMF parser directly: a cut file may no longer match WMF, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  wmf(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.wmf', 'presets/dib.wmf', 'presets/plain.wmf', 'presets/shapes.wmf'];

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

/** A metafile without a placeable header: META_HEADER (file size and largest record filled in), then the records. */
function file(objects: number, records: [number, number[]][]) {
  const recs = records.map(([fn, ps]) => [3 + ps.length, fn, ...ps]);
  const words = 9 + recs.reduce((a, r) => a + r[0]! + 0, 0);
  const b = new Uint8Array(words * 2);
  put16(b, 0, 1);
  put16(b, 2, 9);
  put16(b, 4, 0x300);
  put32(b, 6, words);
  put16(b, 10, objects);
  put32(b, 12, Math.max(...recs.map((r) => r[0]!)));
  let p = 18;
  for (const [n, fn, ...ps] of recs) {
    put32(b, p, n!);
    put16(b, p + 4, fn!);
    ps.forEach((v, i) => put16(b, p + 6 + i * 2, v));
    p += n! * 2;
  }
  return b;
}
const HEADER = [[0x16, 6], [0x1c, 4], [0x20, 2], [0x22, 4]];

describe('WMF read-order tour', () => {
  test('sample: the placeable header, META_HEADER, then record by record to META_EOF', () => {
    const b = load('sample.wmf');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 4], [6, 10], [0x14, 2], ...HEADER,
      [0x28, 8], [0x30, 10], [0x3a, 10], [0x44, 16], [0x54, 8], [0x5c, 14], [0x6a, 8], [0x72, 14], [0x80, 14],
      [0x8e, 10], [0x98, 10], [0xa2, 8], [0xaa, 24], [0xc2, 8], [0xca, 8], [0xd2, 6]]);
    const s = say(b);
    expect(s[0]).toContain('0x9AC6CDD7, the Aldus placeable key');
    expect(s[1]).toContain('from (0, 0) to (1,000, 1,000), 1,000 × 1,000 logical units. At 1,440 units per inch the picture is 1,000 / 1,440 ≈ 0.6944 by');
    expect(s[2]).toContain('XOR the ten 16-bit words before the checksum: 0x52B1. The stored checksum is the same');
    expect(s[3]).toContain('type 1 (in memory), header size 9 words = 18 bytes, version 0x0300');
    expect(s[4]).toContain('97 words, counted from 0x16: 0x16 + 97 × 2 = 0xD8, the end of the file');
    expect(s[5]).toContain('The object count is 2');
    expect(s[6]).toContain('12 words = 24 bytes');
    expect(s[7]).toBe('At 0x28: 4 words, function 0x0103 META_SETMAPMODE: map mode 8 (MM_ANISOTROPIC). The next record is at 0x28 + 4 × 2 = 0x30.');
    expect(s[9]).toContain('META_SETWINDOWEXT: 100 × 100, stored Y first');
    expect(s[10]).toContain('colour #C02020. It takes slot 0, the lowest free one');
    expect(s[11]).toContain('META_SELECTOBJECT: slot 0, the pen created at 0x44');
    expect(s[13]).toContain('slot 1, the brush created at 0x5C');
    expect(s[14]).toContain('META_RECTANGLE from (10, 10) to (90, 60)');
    expect(s[15]).toContain('META_ELLIPSE from (20, 65) to (80, 95)');
    expect(s[17]).toContain('META_LINETO to (100, 100)');
    expect(s[18]).toContain('transparent background');
    expect(s[19]).toContain('12 bytes of text, “File Anatomy”');
    expect(s[20]).toContain('slot 0, the pen created at 0x44, is free again');
    expect(s[22]).toBe('At 0xD2: 3 words, function 0x0000, META_EOF. Playback stops here, at 0xD2 + 3 × 2 = 0xD8, where the header’s file size ends. The largest record had 12 words, as the header says.');
    expect(say(b).length).toBe(23);
    same(b);
  });

  test('presets: a stretched DIB, a metafile without a placeable header, polygons and a round rectangle', () => {
    const dib = load('presets/dib.wmf');
    expect(at(dib).slice(7)).toEqual([[0x28, 10], [0x32, 84], [0x86, 6]]);
    expect(say(dib)[1]).toContain('500 / 1,000 = 0.5 by 500 / 1,000 = 0.5 inches');
    expect(say(dib)[5]).toContain('The object count is 0: the object table has no slots');
    expect(say(dib)[8]).toContain('draw into 50 × 50 at (0, 0) with raster operation 0x00CC0020 (SRCCOPY). The bitmap at 0x4E starts with a 40-byte header: 2 × 2 pixels, 24 bits each');
    const plain = load('presets/plain.wmf');
    expect(at(plain)).toEqual([[0, 6], [6, 4], [10, 2], [12, 4], [0x12, 8], [0x1a, 16], [0x2a, 8], [0x32, 14], [0x40, 6]]);
    expect(say(plain)[0]).toContain('At 0x0 the META_HEADER: type 1 (in memory), header size 9 words = 18 bytes, version 0x0100, which does not support device-independent bitmaps');
    expect(say(plain)[4]).toContain('map mode 1 (MM_TEXT)');
    const sh = load('presets/shapes.wmf');
    expect(at(sh).length).toBe(17);
    const s = say(sh);
    expect(s[8]).toContain('META_SETBKCOLOR: #FFFFFF');
    expect(s[12]).toContain('META_POLYGON: 3 points of 4 bytes each, X first; the first is (10, 10)');
    expect(s[13]).toContain('META_POLYLINE: 4 points of 4 bytes each, X first; the first is (0, 100)');
    expect(s[14]).toContain('META_ROUNDRECT from (120, 120) to (190, 190) with 20 × 20 corners');
    for (const b of [dib, plain, sh]) same(b);
  });

  test('Turkish names the same bytes with its own sentences', () => {
    const b = load('sample.wmf');
    const s = tour(b, 'tr').map((x) => x.say);
    expect(s[4]).toBe('Dosya boyutu 0x16 konumundan sayılan 97 sözcük: 0x16 + 97 × 2 = 0xD8, dosyanın sonu.');
    expect(s[11]).toContain('0 numaralı yuva, 0x44 konumunda oluşturulan kalem');
    expect(s[1]).toContain('1.000 / 1.440 ≈ 0,6944');
  });

  test('a cut file says where it stops', () => {
    const b = load('sample.wmf');
    expect(last(b.slice(0, 3))).toContain('only 3 bytes long; a metafile header needs 18');
    expect(at(b.slice(0, 10))).toEqual([[0, 4]]);
    expect(last(b.slice(0, 10))).toContain('But the file is only 10 bytes long');
    expect(last(b.slice(0, 30))).toBe('The META_HEADER needs 18 bytes at 0x16, but the file ends at 0x1E.');
    expect(at(b.slice(0, 22)).at(-1)).toEqual([0, 22]);
    const cut = b.slice(0, 0x50);
    expect(say(cut)[4]).toContain('but the file ends at 0x50, 136 bytes sooner');
    expect(at(cut).at(-1)).toEqual([0x44, 12]);
    expect(last(cut)).toContain('The record at 0x44 says 8 words: 0x44 + 8 × 2 = 0x54, but the file ends at 0x50');
    expect(last(b.slice(0, 0xd4))).toContain('Only 2 bytes remain at 0xD2, too few for a 6-byte record start: the file ends without META_EOF');
    expect(last(b.slice(0, 0xd2))).toContain('The record at 0xCA ends at the end of the file, and it is not META_EOF');
    expect(last(b.slice(0, 0x28))).toContain('there are no records, not even META_EOF');
    for (const x of [b.slice(0, 3), b.slice(0, 10), b.slice(0, 30), cut, b.slice(0, 0xd4), b.slice(0, 0xd2), b.slice(0, 0x28)]) same(x);
  });

  test('damaged headers and records are said as they are', () => {
    const b = load('sample.wmf');
    put16(b, 20, 0x1234);
    expect(say(b)[2]).toContain('The stored checksum is 0x1234, so they do not match');
    put16(b, 14, 0);
    expect(say(b)[1]).toContain('Units per inch is 0, so the printed size cannot be worked out');
    put16(b, 0x16, 7);
    put16(b, 0x18, 5);
    put16(b, 0x1a, 0x200);
    expect(say(b)[3]).toContain('type 7, not 1 or 2, header size 5 words, not the 9 words its 18 bytes make, version 0x0200, not 0x100 or 0x300');
    put32(b, 0x22, 40);
    expect(last(b)).toContain('The largest record had 12 words; the header says 40');
    put32(b, 0x30, 1);
    expect(last(b)).toContain('The record at 0x30 says 1 word, below the 3 of a size and a function');
    expect(at(b).at(-1)).toEqual([0x30, 4]);
    same(b);
    const tail = new Uint8Array(load('sample.wmf').length + 5);
    tail.set(load('sample.wmf'));
    expect(say(tail)[4]).toContain('; the file goes on to 0xDD');
    expect(at(tail).at(-1)).toEqual([0xd8, 5]);
    expect(last(tail)).toContain('META_EOF is followed by 5 bytes outside the metafile; no part of the metafile points there.');
    same(tail);
  });

  test('the object table: full, empty and out-of-range slots; unnamed functions', () => {
    const b = file(1, [[0x02fa, [0, 1, 0, 0xff, 0]], [0x02fc, [0, 0, 0, 0]], [0x01f0, [0]], [0x012d, [0]], [0x012d, [3]], [0x4242, [1]], [0, []]]);
    const s = say(b);
    expect(s[4]).toContain('colour #FF0000. It takes slot 0');
    expect(s[5]).toContain('META_CREATEBRUSHINDIRECT, colour #000000. None of the 1 slots is free for it');
    expect(s[6]).toContain('slot 0, the pen created at 0x12, is free again');
    expect(s[7]).toContain('META_SELECTOBJECT: slot 0, which is empty');
    expect(s[8]).toContain('slot 3, past the 1-slot table');
    expect(s[9]).toContain('function 0x4242, which this site does not name; skip it by its size');
    expect(s[10]).toContain('META_EOF. Playback stops here');
    same(b);
    const poly = file(0, [[0x0324, [5, 1, 2]], [0x0521, [3, 0x4241, 0x43]], [0x0f43, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], [0, [1]]]);
    expect(say(poly)[4]).toContain('5 points of 4 bytes each, but the record holds only 1');
    expect(say(poly)[5]).toContain('3 bytes of text, “ABC”');
    expect(say(poly)[6]).toContain('raster operation 0x00000000. The record ends at 0x46, before the 4-byte size of the bitmap header at 0x46');
    expect(last(poly)).toContain('4 words, function 0x0000, META_EOF, more than the 3 words its size and function take');
    same(poly);
  });

  test('a long file steps through the first 28 records and sums up the rest', () => {
    const recs: [number, number[]][] = Array.from({ length: 100 }, () => [0x0214, [1, 2]]);
    const b = file(0, [...recs, [0, []]]);
    const a = at(b);
    expect(a.length).toBe(4 + 28 + 2);
    expect(a[32]).toEqual([18 + 28 * 10, 72 * 10]);
    expect(say(b)[32]).toBe(`Walk the next 72 records the same way, size by size, from 0x${(18 + 280).toString(16).toUpperCase()} to 0x${(18 + 1000).toString(16).toUpperCase()}.`);
    expect(last(b)).toContain('META_EOF');
    same(b);
    // without META_EOF the summary still comes before the last word
    same(b.slice(0, b.length - 6));
    expect(last(b.slice(0, b.length - 6))).toContain('and it is not META_EOF');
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
      const base = b[0] === 0xd7 ? 22 : 0;
      put16(b, base + 10, 0xffff);
      put32(b, base + 6, 0xffffffff);
      put32(b, base + 12, 0xffffffff);
      put32(b, base + 18, 0xffffffff);
      const start = performance.now();
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const big = file(0xffff, Array.from({ length: 200_000 }, () => [0x02fa, [0, 0, 0, 0, 0]] as [number, number[]]));
    const start = performance.now();
    same(big);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test('negative counts, odd bitmap header sizes and single bytes are said as they are', () => {
    const neg = file(0, [[0x0324, [0xffff, 1, 2]], [0x0521, [0x8000, 0x4241]], [0x0102, [5]], [0, []]]);
    expect(say(neg)[4]).toContain('META_POLYGON: the point count is −1, below 0, so there are no points');
    expect(say(neg)[5]).toContain('META_TEXTOUT: the text length is −32,768, below 0, so there is no text');
    expect(say(neg)[6]).toContain('META_SETBKMODE: background mode 5');
    expect(tour(neg, 'tr')[4]!.say).toContain('nokta sayısı −1, 0’ın altında; nokta yok');
    same(neg);
    const rop = [0x0020, 0x00cc, 0, 2, 2, 0, 0, 50, 50, 0, 0];
    const odd = file(0, [[0x0f43, [...rop, 14, 0, 2, 0, 2, 0, 1, 0, 24, 0]], [0x0f43, [...rop, 0xffff, 0xffff]], [0, []]]);
    expect(say(odd)[4]).toContain('The bitmap header at 0x2E gives its size as 14 bytes: not the 12 of a BITMAPCOREHEADER');
    expect(say(odd)[5]).toContain('The bitmap header at 0x5E gives its size as 4,294,967,295 bytes, but the record ends at 0x62');
    same(odd);
    const b = load('sample.wmf');
    expect(say(b)[6]).toBe('The largest record is 12 words = 24 bytes, so one buffer of that size should hold every record.');
    const one = new Uint8Array(b.length + 1);
    one.set(b);
    expect(last(one)).toBe('META_EOF is followed by 1 byte outside the metafile; no part of the metafile points there.');
    expect(last(b.slice(0, 0xd3))).toContain('Only 1 byte remains at 0xD2');
    for (const x of [one, b.slice(0, 0xd3)]) same(x);
  });
});
