import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { tiff } from '../src/formats/tiff';
import { mutations } from './helpers';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/tiff/' + path));
/** Runs the TIFF parser directly, so damaged files the matcher turns away still get a tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  tiff(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.tif', 'presets/bigendian.tif', 'presets/blob.exif', 'presets/pages.tif', 'presets/strips.tif'];
const HEADER = [[0, 2], [2, 2], [4, 4]];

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

/** A little-endian TIFF: the header, then each IFD of [tag, type, count, inline value] entries in turn, chained by next-IFD offsets, then `tail` zero bytes. */
function make(ifds: [number, number, number, number][][], tail = 0) {
  const at: number[] = [];
  let o = 8;
  for (const es of ifds) {
    at.push(o);
    o += 2 + es.length * 12 + 4;
  }
  const b = new Uint8Array(o + tail);
  b.set([0x49, 0x49, 42, 0]);
  put32(b, 4, 8);
  ifds.forEach((es, k) => {
    put16(b, at[k]!, es.length);
    es.forEach(([tag, type, count, v], i) => {
      const e = at[k]! + 2 + i * 12;
      put16(b, e, tag);
      put16(b, e + 2, type);
      put32(b, e + 4, count);
      put32(b, e + 8, v);
    });
    put32(b, at[k]! + 2 + es.length * 12, at[k + 1] ?? 0);
  });
  return { b, at };
}

describe('TIFF read-order tour', () => {
  test('sample: header, IFD0 count, the image tags inline or by offset, the Exif and GPS pointers, the strip, the end of the chain', () => {
    const b = load('sample.tif');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [8, 2], [0xa, 12], [0x16, 12], [0x22, 12], [0xc2, 6], [0x2e, 12], [0x3a, 12], [0x52, 12], [0x6a, 12], [0x76, 12], [0xa6, 12], [0xb2, 12], [0x190, 96], [0xbe, 4]]);
    const s = say(b);
    expect(s[0]).toContain('II (Intel), so every number in the file is little-endian');
    expect(s[1]).toContain('2A 00, read little-endian give 42');
    expect(s[2]).toContain('The IFD0 offset at 0x4 is 0x8: jump there');
    expect(s[3]).toContain('entry count, 15: entries of 12 bytes each');
    expect(s[3]).toContain('run from 0xA to 0xBE');
    expect(s[4]).toContain('Entry 1 at 0xA: tag 0x100 ImageWidth, type 4 LONG, count 1. 1 × 4 = 4 bytes fit in the 4-byte value field, so the value is inline: the image is 8 pixels wide.');
    expect(s[6]).toContain('3 × 2 = 6 bytes do not fit in 4, so the field holds an offset: 0xC2.');
    expect(s[7]).toContain('Read the 3 SHORT values of BitsPerSample at 0xC2: 8, 8, 8 bits per sample, so 24 bits per pixel.');
    expect(s[8]).toContain(': 1, none.');
    expect(s[9]).toContain(': 2, RGB.');
    expect(s[10]).toContain('the only strip starts at 0x190');
    expect(s[11]).toContain('4 rows per strip, so floor((4 + 4 − 1) / 4) = 1 strip.');
    expect(s[12]).toContain('it is 96 bytes long');
    expect(s[13]).toContain('the Exif IFD is at 0x104, with 5 entries');
    expect(s[14]).toContain('the GPS IFD is at 0x16A, with 2 entries');
    expect(s[15]).toBe('Follow StripOffsets[0] to 0x190 for the first strip: 96 bytes by StripByteCounts[0], holding rows 0 to 3 of the image. Uncompressed, so 4 rows × ceil(8 × 24 / 8) = 96 bytes, which matches.');
    expect(s[16]).toBe('After the last entry, the 4 bytes at 0xBE are the next-IFD offset: 0, so IFD0 ends the chain.');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[15]).toContain('görüntünün 0. ile 3. satırlarını tutar');
    expect(tr[16]).toContain('0, yani zincir IFD0 ile biter');
    same(b);
  });

  test('big-endian: 00 2A, and a 16-bit strip sized by the arithmetic', () => {
    const b = load('presets/bigendian.tif');
    expect(at(b)).toEqual([...HEADER, [8, 2], [0xa, 12], [0x16, 12], [0x22, 12], [0x2e, 12], [0x3a, 12], [0x46, 12], [0x52, 12], [0x5e, 12], [0x7a, 32], [0x76, 4]]);
    const s = say(b);
    expect(s[0]).toContain('MM (Motorola), so every number in the file is big-endian');
    expect(s[1]).toContain('00 2A, read big-endian give 42');
    expect(s[6]).toContain('16 bits per sample.');
    expect(s[8]).toContain(': 1, BlackIsZero.');
    expect(s[12]).toContain('4 rows × ceil(4 × 16 / 8) = 32 bytes, which matches');
    same(b);
  });

  test('PackBits strips: both arrays read at their offsets, the first and the last strip', () => {
    const b = load('presets/strips.tif');
    expect(at(b).slice(3)).toEqual([[0xd0, 2], [0xd2, 12], [0xde, 12], [0xea, 12], [0x14e, 6], [0xf6, 12], [0x102, 12], [0x10e, 12], [0x164, 16], [0x126, 12], [0x132, 12], [0x154, 16], [8, 50], [0x9e, 50], [0x14a, 4]]);
    const s = say(b);
    expect(s[2]).toContain('is 0xD0: jump there');
    expect(s[8]).toContain(': 32773, PackBits.');
    expect(s[11]).toContain('Read the 4 LONG values of StripOffsets at 0x164: 4 strips, starting at 0x8, 0x3A, 0x6C, 0x9E.');
    expect(s[12]).toContain('floor((8 + 2 − 1) / 2) = 4 strips.');
    expect(s[14]).toContain('4 byte counts, 50, 50, 50, 50.');
    expect(s[15]).toContain('holding rows 0 to 1 of the image. Compression 32773 (PackBits): decompress it to get the pixels.');
    expect(s[16]).toBe('Read the other strips the same way, up to the last, StripOffsets[3], at 0x9E: 50 bytes by StripByteCounts[3], holding rows 6 to 7 of the image.');
    same(b);
  });

  test('two pages: the next-IFD offset leads to IFD1, whose 0 ends the chain', () => {
    const b = load('presets/pages.tif');
    const a = at(b);
    expect(a.slice(13, 16)).toEqual([[0x8c, 24], [0x82, 4], [0xb8, 2]]);
    expect(a.slice(-2)).toEqual([[0x12a, 8], [0x126, 4]]);
    const s = say(b);
    expect(s[14]).toContain('the 4 bytes at 0x82 are the next-IFD offset: 0xB8, so another directory follows: jump there for IFD1');
    expect(s[15]).toContain('IFD1 at 0xB8 starts with its entry count, 9');
    expect(s.at(-2)).toContain('2 rows × ceil(4 × 8 / 8) = 8 bytes, which matches');
    expect(last(b)).toContain('0, so IFD1 ends the chain');
    same(b);
  });

  test('Exif blob: offsets count from 0x6, and IFD0 names no pixels', () => {
    const b = load('presets/blob.exif');
    expect(at(b)).toEqual([[0, 6], [6, 2], [8, 2], [0xa, 4], [0xe, 2], [0x28, 12], [0xe, 2], [0x34, 4]]);
    const s = say(b);
    expect(s[0]).toContain('every offset in it counts from 0x6');
    expect(s[3]).toContain('The IFD0 offset at 0xA is 0x8 (0xE in the file)');
    expect(s[5]).toContain('the Exif IFD is at 0x54 (0x5A in the file), with 2 entries');
    expect(s[6]).toContain('IFD0 has no StripOffsets, TileOffsets or JPEGInterchangeFormat entry');
    same(b);
  });

  test('tiles: the top-left tile and the last, with the tile grid', () => {
    // 20 × 10 pixels in 16 × 16 tiles: 2 × 1 = 2 tiles, offsets and counts as two SHORTs inline
    const { b, at: ifd } = make([[[0x100, 3, 1, 20], [0x101, 3, 1, 10], [0x142, 3, 1, 16], [0x143, 3, 1, 16], [0x144, 3, 2, 0x60 | (0x70 << 16)], [0x145, 3, 2, 8 | (8 << 16)]]], 0x30);
    expect(ifd[0]).toBe(8);
    const s = say(b);
    expect(s[6]).toContain('tiles are 16 pixels wide, so ceil(20 / 16) = 2 across.');
    expect(s[7]).toContain('ceil(10 / 16) = 1 down.');
    expect(s[8]).toContain('2 tiles, starting at 0x60, 0x70.');
    expect(at(b).slice(-3)).toEqual([[0x60, 8], [0x70, 8], [0x52, 4]]);
    expect(s.at(-3)).toBe('Follow TileOffsets[0] to 0x60 for the first tile: 8 bytes by TileByteCounts[0], the top-left tile of 16 × 16 pixels.');
    expect(s.at(-2)).toContain('up to the last, TileOffsets[1], at 0x70');
    same(b);
  });

  test('a JPEG thumbnail in IFD1, and an uncompressed strip whose count disagrees', () => {
    const { b } = make([[[0x100, 4, 1, 2], [0x101, 4, 1, 2], [0x102, 3, 1, 8], [0x111, 4, 1, 0x60], [0x117, 4, 1, 3]], [[0x201, 4, 1, 0x64], [0x202, 4, 1, 6]]], 0x30);
    const s = say(b);
    expect(s.find((x) => x.startsWith('Follow StripOffsets'))).toContain('holding rows 0 to 1 of the image. Uncompressed, so 2 rows × ceil(2 × 8 / 8) = 4 bytes, but the count is 3.');
    expect(at(b).at(-2)).toEqual([0x64, 6]);
    expect(s.at(-2)).toBe('Follow JPEGInterchangeFormat to 0x64: the thumbnail is a complete JPEG file of 6 bytes, read as one.');
    expect(last(b)).toContain('0, so IFD1 ends the chain');
    same(b);
  });

  test('one pixel, one row, one entry: singular nouns', () => {
    // 1 × 2 pixels, one row per strip, two 1-byte strips
    const { b } = make([[[0x100, 3, 1, 1], [0x101, 3, 1, 2], [0x102, 3, 1, 8], [0x111, 3, 2, 0x60 | (0x61 << 16)], [0x116, 3, 1, 1], [0x117, 3, 2, 1 | (1 << 16)], [0x8769, 4, 1, 0x70]]], 0x30);
    put16(b, 0x70, 1);
    const s = say(b).join('\n');
    expect(s).toContain('the image is 1 pixel wide.');
    expect(s).toContain(': 1 row per strip, so floor((2 + 1 − 1) / 1) = 2 strips.');
    expect(s).toContain('Uncompressed, so 1 row × ceil(1 × 8 / 8) = 1 byte, which matches.');
    expect(s).toContain('the Exif IFD is at 0x70, with 1 entry.');
    expect(s).not.toMatch(/\b1 (pixels|rows|bytes|entries)\b/);
    const cut = make([[[0x100, 3, 1, 1], [0x101, 3, 1, 1]]]).b.slice(0, 0x19);
    expect(say(cut)[3]).toContain('only 1 whole entry is here.');
    same(b);
    same(cut);
  });

  test('a zero count, a non-SHORT array and pointers into the header are not misread', () => {
    const { b } = make([[[0x100, 3, 0, 0], [0x102, 1, 5, 0x40], [0x8769, 4, 1, 0], [0x8825, 4, 1, 4]]], 0x10);
    const s = say(b);
    expect(s[4]).toContain('count 0. 0 × 2 = 0 bytes fit in the 4-byte value field, so the value is inline. The count is 0, so there is no value.');
    // the BYTE values get no step of their own: there is nothing read there
    expect(s[5]).toContain('5 × 1 = 5 bytes do not fit in 4, so the field holds an offset: 0x40. The values are not SHORT or LONG, so they are not read here.');
    expect(s.some((x) => x.startsWith('Read the 5 BYTE'))).toBe(false);
    expect(say(make([[[0x103, 1, 1, 1]]]).b)[4]).toContain('1 × 1 = 1 byte fits in the 4-byte value field');
    expect(s[6]).toContain('the Exif IFD is at 0x0, inside the 8-byte header, so there is no such directory.');
    expect(s[7]).toContain('the GPS IFD is at 0x4, inside the 8-byte header');
    same(b);
  });

  test('the strip size check needs one BitsPerSample value per sample, one plane and no YCbCr', () => {
    const strip = (extra: [number, number, number, number][]) => make([[[0x100, 3, 1, 2], [0x101, 3, 1, 1], [0x102, 3, 1, 8], ...extra, [0x111, 4, 1, 0x60], [0x117, 4, 1, 6]]], 0x30).b;
    const first = (b: Uint8Array) => say(b).find((x) => x.startsWith('Follow StripOffsets'))!;
    // one 8-bit value for three samples: readers differ on the row size, so no verdict
    expect(first(strip([[0x115, 3, 1, 3]]))).toBe('Follow StripOffsets[0] to 0x60 for the first strip: 6 bytes by StripByteCounts[0], holding row 0 of the image.');
    expect(first(strip([[0x106, 3, 1, 6]]))).not.toContain('Uncompressed');
    expect(first(strip([]))).toContain('= 2 bytes, but the count is 6.');
    // PlanarConfiguration 2 comes after RowsPerStrip, and the strip count is per plane
    const planar = make([[[0x101, 3, 1, 2], [0x116, 3, 1, 2], [0x11c, 3, 1, 2]]]).b;
    expect(say(planar)[5]).toContain('= 1 strip for each sample plane.');
    for (const x of [strip([[0x115, 3, 1, 3]]), planar]) same(x);
  });

  test('more strip offsets than byte counts: the last strip is the last offset', () => {
    const { b } = make([[[0x111, 3, 2, 0x40 | (0x41 << 16)], [0x117, 3, 1, 1]]], 0x30);
    expect(at(b).at(-2)).toEqual([0x41, 1]);
    expect(say(b).at(-2)).toBe('Read the other strips the same way, up to the last, StripOffsets[1], at 0x41; with no StripByteCounts value its length is unknown.');
    same(b);
  });

  test('an Exif blob lists strip offsets with their file positions', () => {
    const { b } = make([[[0x111, 3, 2, 0x40 | (0x41 << 16)], [0x117, 3, 2, 1 | (1 << 16)]]], 0x30);
    const blob = new Uint8Array(6 + b.length);
    blob.set([0x45, 0x78, 0x69, 0x66, 0, 0]);
    blob.set(b, 6);
    expect(say(blob)[5]).toContain('2 strips, starting at 0x40 (0x46 in the file), 0x41 (0x47 in the file).');
    same(blob);
  });

  test('a long chain is summarised and still ends on the last next-IFD offset', () => {
    const page: [number, number, number, number][] = [[0x100, 4, 1, 1], [0x101, 4, 1, 1]];
    const { b, at: ifd } = make(Array(30).fill(page));
    const steps = tour(b);
    expect(steps.length).toBeLessThanOrEqual(MAX_STEPS);
    const lastAt = ifd.at(-1)! + 2 + 2 * 12;
    expect([steps.at(-1)!.o, steps.at(-1)!.n]).toEqual([lastAt, 4]);
    expect(last(b)).toMatch(/^Follow the next-IFD offsets the same way through \d+ more directories, IFD\d+ to IFD29;/);
    expect(last(b)).toContain(`The last, at ${'0x' + ifd.at(-1)!.toString(16).toUpperCase()}, has its next-IFD offset at 0x${lastAt.toString(16).toUpperCase()}: 0, the end of the chain.`);
    same(b);
    // a loop back to IFD1 inside the summarised run stops the walk
    put32(b, lastAt, ifd[1]!);
    expect(last(b)).toContain(`0x${ifd[1]!.toString(16).toUpperCase()}, a directory already read, so the chain loops and stops here.`);
    same(b);
  });

  test('a chain of thousands of directories stops at the cap, quickly', () => {
    const { b } = make(Array(12_000).fill([]));
    const start = performance.now();
    expect(last(b)).toContain('the walk stops after 10,000 directories');
    same(b);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('damaged headers and next-IFD offsets say why the walk stops', () => {
    const b = load('sample.tif');
    const loop = b.slice();
    put32(loop, 0xbe, 8);
    expect(last(loop)).toContain('0x8, a directory already read: following it would loop, so the chain stops here.');
    const far = b.slice();
    put32(far, 0xbe, 0x10000);
    expect(last(far)).toContain('0x10000, but the file ends at 0x1F0: the next directory is missing.');
    const head = b.slice();
    put32(head, 0xbe, 4);
    expect(last(head)).toContain('0x4, inside the 8-byte header, so no directory follows.');
    const ifd0 = b.slice();
    put32(ifd0, 4, 0x9999);
    expect(at(ifd0)).toEqual(HEADER);
    expect(last(ifd0)).toContain('but the file ends at 0x1F0: IFD0 is missing');
    const big = b.slice();
    big[2] = 43;
    expect(at(big)).toEqual(HEADER.slice(0, 2));
    expect(last(big)).toContain('give 43: a BigTIFF');
    const odd = b.slice();
    odd[2] = 7;
    expect(last(odd)).toContain('give 7, not 42');
    const order = b.slice();
    order[0] = 0x58;
    expect(say(order)).toEqual(['The byte order at 0x0 is 58 49, neither II nor MM, so no number after it can be read.']);
    for (const x of [loop, far, head, ifd0, big, odd, order]) same(x);
  });

  test('a cut file says where it ends: in the header, the entries, the arrays and the strip', () => {
    const b = load('sample.tif');
    expect(say(b.slice(0, 6))[0]).toContain('The TIFF header needs 8 bytes from 0x0, but the file ends at 0x6');
    const entries = b.slice(0, 0x40);
    expect(say(entries)[3]).toContain('But the file ends at 0x40: only 4 whole entries are here.');
    expect(at(entries).at(-1)).toEqual([0x3f, 1]);
    expect(last(entries)).toContain('The next-IFD offset should follow the 15 entries at 0xBE, but the file ends at 0x40: the chain stops here.');
    const arr = b.slice(0, 0xc4);
    expect(say(arr)[6]).toContain('but the file ends at 0xC4: the values are not all here.');
    const strip = b.slice(0, 0x1a0);
    expect(say(strip).at(-2)).toContain('The file ends at 0x1A0, inside it.');
    const st = load('presets/strips.tif');
    const gone = st.slice();
    put32(gone, 0x170, 0x5000);
    expect(at(gone).at(-2)).toEqual([0x170, 4]);
    expect(say(gone).at(-2)).toContain('StripOffsets[3] is 0x5000, past the end of the file at 0x174: those pixels are missing.');
    for (const x of [b.slice(0, 6), entries, arr, strip, gone]) same(x);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('hostile counts and mutations do not throw or run long', () => {
    const start = performance.now();
    for (const p of PRESETS) {
      const b = load(p);
      for (const c of mutations(b, 200)) same(c);
    }
    // 65,535 entries, and a strip array of 2^32 - 1 values
    const { b } = make([[[0x111, 4, 0xffffffff, 8], [0x117, 4, 0xffffffff, 8], [0x116, 4, 1, 0], [0x101, 4, 1, 0xffffffff]]], 0x10);
    same(b);
    const many = new Uint8Array(8 + 2 + 65535 * 12 + 4);
    many.set([0x49, 0x49, 42, 0, 8]);
    put16(many, 8, 0xffff);
    same(many);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
