import { describe, expect, test } from 'bun:test';
import { crc32 } from '../src/core/bytes';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/sevenzip/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const SIG = [[0, 6], [6, 2], [8, 4], [12, 16]];

/** Rewrites the next header fields and both CRCs, so a test reaches the header walk. */
function seal(b: Uint8Array, off?: number, size?: number) {
  const v = new DataView(b.buffer, b.byteOffset);
  if (off !== undefined) v.setBigUint64(12, BigInt(off), true);
  if (size !== undefined) v.setBigUint64(20, BigInt(size), true);
  const hs = 32 + Number(v.getBigUint64(12, true));
  const he = hs + Number(v.getBigUint64(20, true));
  if (he <= b.length) v.setUint32(28, crc32(b, hs, he), true);
  v.setUint32(8, crc32(b, 12, 32), true);
  return b;
}
/** A 7z with no packed data and the given plain header bytes. */
const archive = (header: number[]) => {
  const b = new Uint8Array(32 + header.length);
  b.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]);
  b.set(header, 32);
  return seal(b, 0, header.length);
};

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

describe('7z read-order tour', () => {
  test('sample: the signature header, a jump to the plain header at the end, its sections and properties, then the packed stream', () => {
    const b = load('sample.7z');
    expect(at(b)).toEqual([...SIG, [0x52, 154], [0x52, 1], [0x53, 1], [0x54, 6], [0x5a, 12], [0x66, 16], [0x77, 2], [0x79, 3], [0x7c, 3], [0x7f, 61], [0xbc, 2], [0xbe, 28], [0xda, 16], [0x20, 50]]);
    const s = says(b);
    expect(s[2]).toContain('CRC-32 of bytes 0xC to 0x1F is 0xC57D25EE, and the field holds 0xC57D25EE: they match');
    expect(s[3]).toContain('NextHeaderOffset 0x32 and NextHeaderSize 154');
    expect(s[3]).toContain('0x20 + 0x32 = 0x52, up to 0x52 + 154 = 0xEC');
    expect(s[4]).toContain('Its CRC-32 is 0xB1D2AB67, and NextHeaderCRC at 0x1C holds 0xB1D2AB67: they match');
    expect(s[5]).toContain('property ID 0x01, Header');
    expect(s[7]).toContain('0x20 + 0x0 = 0x20. There is 1 packed stream of 50 bytes, up to 0x52');
    expect(s[8]).toContain('Folder 0: LZMA2 (method ID 21, dictionary 4 KB), 46 bytes unpacked');
    expect(s[9]).toContain('Only the first size is stored, 21; the last is what is left of the folder’s 46 bytes: 46 − 21 = 25');
    expect(s[10]).toContain('FilesInfo: 3 entries');
    expect(s[11]).toContain('1 of 3 has no data');
    expect(s[13]).toContain('3 UTF-16LE names, each ending in 00 00: “docs”, “docs/notes.md”, “hello.txt”');
    expect(s[15]).toContain('3 FILETIME values');
    expect(s[16]).toContain('3 values; 1 of them sets 0x10');
    expect(last(b)).toContain('unpack the 50 bytes of packed data with LZMA2 into 46 bytes, then cut the output into the files in order: “docs/notes.md” (21 bytes), “hello.txt” (25 bytes)');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[9]).toContain('sonuncusu klasörün 46 byte verisinden kalandır: 46 − 21 = 25');
    expect(tr.at(-1)).toContain('50 byte paketli veriyi LZMA2 ile 46 byte olarak aç');
    same(b);
  });

  test('presets: Copy, folders with an empty file, an encoded header, an AES-encrypted header', () => {
    const copy = load('presets/copy.7z');
    expect(at(copy)).toEqual([...SIG, [0xa4, 90], [0xa4, 1], [0xa5, 1], [0xa6, 7], [0xad, 11], [0xb8, 8], [0xc1, 2], [0xc3, 14], [0xd1, 23], [0xe8, 12], [0xf4, 8], [0x20, 132]]);
    expect(says(copy)[8]).toContain('Folder 0: Copy (method ID 00), 132 bytes unpacked');
    expect(last(copy)).toContain('“hello.txt” (132 bytes)');

    const empty = load('presets/empty.7z');
    expect(at(empty).slice(10, 13)).toEqual([[0x48, 2], [0x4a, 3], [0x4d, 3]]);
    expect(says(empty)[11]).toContain('3 of 4 have no data');
    expect(says(empty)[12]).toContain('1 of them is an empty file; the rest are folders');
    expect(last(empty)).toContain('“docs/notes.md” (7 bytes)');

    const encoded = load('presets/encoded.7z');
    expect(at(encoded)).toEqual([...SIG, [0x14e, 34], [0x14e, 1], [0x14f, 7], [0x156, 25], [0x9a, 180], [0x20, 122]]);
    expect(says(encoded)[5]).toContain('property ID 0x17, EncodedHeader');
    expect(says(encoded)[6]).toContain('0x20 + 0x7A = 0x9A. There is 1 packed stream of 180 bytes, up to 0x14E');
    expect(says(encoded)[7]).toContain('LZMA (method ID 03 01 01, dictionary 4 KB), 350 bytes unpacked');
    expect(says(encoded)[8]).toContain('unpack the 180 bytes there with LZMA into the real header, 350 bytes. Its CRC-32 is 0xDACE7A7C, the value the streams info holds.');
    expect(says(encoded)[8]).toContain('lists 8 entries: “alpha.txt”, “bravo.txt”, “charlie.txt”, “delta.txt” and 4 more');
    expect(last(encoded)).toContain('with LZMA2 into 546 bytes, then cut the output into the files in order: “alpha.txt” (68 bytes)');

    const enc = load('presets/encrypted.7z');
    expect(at(enc)).toEqual([...SIG, [0xd0, 46], [0xd0, 1], [0xd1, 6], [0xd7, 38], [0x60, 112]]);
    expect(says(enc)[7]).toContain('AES-256 (method ID 06 F1 07 01), 106 bytes unpacked');
    expect(last(enc)).toContain('AES-256 encrypted: without the password not even the file names can be read');
    const bcj2 = load('presets/bcj2.7z');
    expect(says(bcj2)[7]).toContain('There are 4 packed streams, 230 + 10 + 70 + 8 = 318 bytes');
    expect(says(bcj2)[8]).toContain('BCJ2 (method ID 03 03 01 1B), 1,481 bytes unpacked. BCJ2 unpacks from four streams');
    for (const b of [copy, empty, encoded, enc, bcj2]) same(b);
  });

  test('an empty archive: NextHeaderSize 0 ends the tour', () => {
    const b = archive([]);
    expect(at(b)).toEqual(SIG);
    expect(last(b)).toContain('NextHeaderSize 0. A size of 0 means there is no header');
    same(b);
  });

  test('cut files: inside the signature header, before the header, inside the header', () => {
    const b = load('sample.7z');
    expect(at(b.slice(0, 20))).toEqual([[0, 6], [6, 14]]);
    expect(last(b.slice(0, 20))).toContain('the file ends at 0x14');
    expect(at(b.slice(0, 0x40))).toEqual(SIG);
    expect(last(b.slice(0, 0x40))).toContain('past the end of the file at 0x40: the archive is cut');
    expect(last(b.slice(0, 0x60))).toContain('The file ends before that, at 0x60: the header is cut short');
    for (let n = 6; n <= b.length; n++) same(b.slice(0, n));
  });

  test('damage: a wrong CRC or version stops the reader where it notices', () => {
    const v = load('sample.7z');
    v[6] = 1;
    expect(at(seal(v))).toEqual([[0, 6], [6, 2]]);
    expect(last(v)).toContain('Major version 1 is not 0');
    const s = load('sample.7z');
    s[12] ^= 1;
    expect(at(s)).toEqual([[0, 6], [6, 2], [8, 4]]);
    expect(last(s)).toContain('they differ, so the offset and size that follow cannot be trusted');
    const h = load('sample.7z');
    h[100] ^= 1;
    expect(at(h)).toEqual([...SIG, [0x52, 154]]);
    expect(last(h)).toContain('they differ, so the header is damaged');
    const top = load('sample.7z');
    top[0x52] = 0x02;
    expect(at(seal(top))).toEqual([...SIG, [0x52, 154], [0x52, 1]]);
    expect(last(top)).toContain('It is neither');
    // a header 100 bytes long ends inside the Names property at 0x7F
    const short = seal(load('sample.7z'), 0x32, 100);
    expect(at(short).at(-1)).toEqual([0x7f, 0x52 + 100 - 0x7f]);
    expect(last(short)).toContain('At 0x7F the header runs out before this property is complete: NextHeaderSize ends it at 0xB6');
    const far = seal(load('sample.7z'), 2 ** 62, 154);
    expect(last(far)).toContain('past the end of the file');
    for (const b of [v, s, h, top, short, far]) same(b);
  });

  test('hostile headers: no false sum, value or silent stop', () => {
    // past 2^53 a Number would print 0x20 + 0x1000000000000000 = 0x1000000000000000
    const far = seal(load('sample.7z'), 2 ** 60 + 1, 154);
    new DataView(far.buffer).setBigUint64(12, 2n ** 60n + 1n, true);
    seal(far);
    expect(last(far)).toContain('0x20 + 0x1000000000000001 = 0x1000000000000021, up to 0x1000000000000021 + 154 = 0x10000000000000BB');
    // NextHeaderSize 0 with an offset is not an empty archive: 7-Zip rejects it
    const off = seal(new Uint8Array(37).fill(0x61), 5, 0);
    off.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]);
    seal(off);
    expect(last(off)).toContain('the offset must be 0 as well; it is 0x5, so this is not a valid archive');
    // FilesInfo with no entries, then the header ends without its closing 0x00
    const noEnd = archive([0x01, 0x05, 0x00]);
    expect(at(noEnd).at(-1)).toEqual([0x22, 1]);
    expect(last(noEnd)).toContain('at least the 0x00 (End) that closes it');
    // LZMA2 dictionary byte 0xFF is out of range: no dictionary is named
    const dict = archive([0x01, 0x04, 0x06, 0x00, 0x01, 0x09, 0x04, 0x00, 0x07, 0x0b, 0x01, 0x00, 0x01, 0x21, 0x21, 0x01, 0xff, 0x0c, 0x05, 0x00, 0x00, 0x00]);
    expect(says(dict).join(' ')).not.toContain('dictionary');
    // pack position past 2^53, and pack position past the end
    const pos = archive([0x01, 0x04, 0x06, 0xff, 1, 0, 0, 0, 0, 0, 0, 0x10, 0x01, 0x09, 0x04, 0x00, 0x07, 0x0b, 0x01, 0x00, 0x01, 0x01, 0x00, 0x0c, 0x04, 0x00, 0x00, 0x00]);
    expect(says(pos).join(' ')).toContain('point past 2^53 bytes');
    expect(last(pos)).toContain('PackInfo puts it past the end of the file at 0x3C: there is nothing to unpack');
    // a pack stream of 0x40 bytes from 0x20 runs past the end at 0x34
    const cut = archive([0x01, 0x04, 0x06, 0x00, 0x01, 0x09, 0x40, 0x00, 0x07, 0x0b, 0x01, 0x00, 0x01, 0x01, 0x00, 0x0c, 0x04, 0x00, 0x00, 0x00]);
    expect(last(cut)).toContain('The file ends at 0x34, before the packed data does, so it cannot be unpacked whole');
    // Names whose last name has no 00 00, and times with room for 1 of 3 values
    const names = archive([0x01, 0x05, 0x02, 0x11, 0x06, 0x00, 0x61, 0x00, 0x00, 0x00, 0x62, 0x00, 0x00]);
    expect(says(names).join(' ')).toContain('the property ends before the last one does, so it is cut');
    const times = archive([0x01, 0x05, 0x03, 0x14, 0x0a, 0x01, 0x00, 1, 2, 3, 4, 5, 6, 7, 8, 0x00, 0x00]);
    expect(says(times).join(' ')).toContain('3 entries should have a value here, but its size leaves room for only 1');
    for (const b of [far, off, noEnd, dict, pos, cut, names, times]) same(b);
  });

  test('1,000 folders of 100,000 files with all CRCs defined do not allocate a flag per file', () => {
    const n = 1000;
    const b = archive([0x01, 0x04, 0x07, 0x0b, 0x83, 0xe8, 0x00, ...Array(n).fill([0x01, 0x01, 0x00]).flat(), 0x0c, ...Array(n).fill(0x01), 0x00, 0x08, 0x0d, ...Array(n).fill([0xc1, 0xa0, 0x86]).flat(), 0x0a, 0x01, 0x00, 0x00, 0x00]);
    const t0 = performance.now();
    expect(last(b)).toContain('the header runs out before this property is complete');
    expect(performance.now() - t0).toBeLessThan(500);
    same(b);
  });

  test('a long FilesInfo is summed up and the tour still ends inside the cap', () => {
    // Header, FilesInfo with 0 entries, then 30 empty Padding properties
    const b = archive([0x01, 0x05, 0x00, ...Array.from({ length: 30 }, () => [0x19, 0x00]).flat(), 0x00, 0x00]);
    const s = tour(b);
    expect(s.length).toBe(6 + 24 + 1);
    expect(at(b).at(-1)).toEqual([32 + 3 + 2 * 23, 2 * 7]);
    expect(last(b)).toContain('The other 7 sections and properties are read the same way, up to 0x5F');
    same(b);
  });

  test('every cut and a byte flip in each header byte keep both languages on the same bytes', () => {
    for (const f of ['sample.7z', 'presets/copy.7z', 'presets/empty.7z', 'presets/encoded.7z', 'presets/encrypted.7z', 'presets/bcj2.7z']) {
      const b0 = load(f);
      const hs = 32 + Number(new DataView(b0.buffer, b0.byteOffset).getBigUint64(12, true));
      for (let i = hs; i < b0.length; i++) {
        const b = b0.slice();
        b[i] ^= 0x41;
        same(seal(b));
      }
    }
  });
});
