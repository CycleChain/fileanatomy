import { describe, expect, test } from 'bun:test';
import { crc32js } from '../src/core/bytes';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { rar } from '../src/formats/rar';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/rar/' + path));
/** Runs the RAR parser directly, so cut files keep their tour whatever the matcher says. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  rar(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;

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

// RAR 5 archives built by hand: each block gets its CRC-32 and sizes
const SIG = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
const vint = (v: number) => {
  const o: number[] = [];
  do {
    const x = v % 128;
    v = Math.floor(v / 128);
    o.push(v ? x | 128 : x);
  } while (v);
  return o;
};
function block(type: number, body: number[], extra: number[] = [], data: number[] = [], dsize = data.length) {
  const h = [...vint(type), ...vint((extra.length ? 1 : 0) | (dsize ? 2 : 0)), ...(extra.length ? vint(extra.length) : []), ...(dsize ? vint(dsize) : []), ...body, ...extra];
  const all = [...vint(h.length), ...h];
  const c = crc32js(Uint8Array.from(all), 0, all.length);
  return [c & 255, (c >> 8) & 255, (c >> 16) & 255, c >>> 24, ...all, ...data];
}
const file = (name: string, data: number[], comp = 0, extra: number[] = []) => block(2, [0, ...vint(data.length), ...vint(0o100644), ...vint(comp), 1, ...vint(name.length), ...new TextEncoder().encode(name)], extra, data);
const MAIN = block(1, [0]);
const END = block(5, [0]);
const rar5 = (...blocks: number[][]) => Uint8Array.from([...SIG, ...blocks.flat()]);

describe('rar read-order tour', () => {
  test('sample: signature, main header, a directory, two stored files, end of archive', () => {
    const b = load('sample.rar');
    expect(at(b)).toEqual([
      [0, 8],
      [8, 5], [0xd, 2], [0xf, 1],
      [0x10, 5], [0x15, 2], [0x17, 9], [0x20, 1], [0x21, 6],
      [0x27, 5], [0x2c, 3], [0x2f, 13], [0x3c, 1], [0x3d, 15], [0x4c, 22],
      [0x62, 5], [0x67, 3], [0x6a, 13], [0x77, 1], [0x78, 11], [0x83, 25],
      [0x9c, 5], [0xa1, 2], [0xa3, 1],
    ]);
    const s = says(b);
    expect(s[0]).toContain('the 01 before the last byte marks RAR 5');
    expect(s[1]).toContain('header CRC-32, 0x32331AC5, then the header size at 0xC, a vint: 3. The header ends at 0xD + 3 = 0x10');
    expect(s[1]).toContain('the header is intact');
    expect(s[2]).toBe('Header type 1: Main archive header. Header flags 0x0 (none set).');
    expect(s[3]).toContain('the next block starts right after the header, at 0x10');
    expect(s[6]).toContain('File flags 0x3 (Directory, Modification time)');
    expect(s[6]).toContain('attributes ED 83 01 = 109 + 3 × 128 + 1 × 16,384 = 16,877 = 0x41ED');
    expect(s[8]).toContain('a Unix mode, octal 040755');
    expect(s[8]).toContain('the name at 0x23 is “docs”');
    expect(s[10]).toContain('Data size 22: that many bytes follow the header');
    expect(s[11]).toContain('data CRC-32 0x5FF9C93A');
    expect(s[12]).toContain('method 0 (store)');
    expect(s[12]).toContain('holds the bytes as they are');
    expect(s[14]).toContain('22 bytes from 0x4C, the file’s bytes as stored. The next block starts at 0x4C + 22 = 0x62');
    expect(s[20]).toContain('0x83 + 25 = 0x9C');
    expect(s.at(-1)).toBe('End of archive flags 0x0: no volume follows. The archive ends here.');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[1]).toContain('0xD + 3 = 0x10 konumunda biter');
    expect(tr[6]).toContain('1 × 16.384 = 16.877 = 0x41ED');
    expect(tr[12]).toContain('yöntem 0 (saklama)');
    expect(tr.at(-1)).toBe('Arşiv sonu bayrakları 0x0: ardından cilt gelmez. Arşiv burada biter.');
    same(b);
    expect(parse(b, 'en').tour).toEqual(tour(b));
  });

  test('presets: one stored file, an extra area, and RAR 4', () => {
    const stored = load('presets/rar5-stored.rar');
    expect(at(stored)).toEqual([[0, 8], [8, 5], [0xd, 2], [0xf, 1], [0x10, 5], [0x15, 3], [0x18, 13], [0x25, 1], [0x26, 11], [0x31, 25], [0x4a, 5], [0x4f, 2], [0x51, 1]]);
    expect(says(stored)[9]).toContain('0x31 + 25 = 0x4A');

    const extra = load('presets/rar5-extra.rar');
    expect(at(extra)).toEqual([[0, 8], [8, 5], [0xd, 2], [0xf, 1], [0x10, 5], [0x15, 4], [0x19, 13], [0x26, 1], [0x27, 11], [0x32, 7], [0x39, 25], [0x52, 5], [0x57, 2], [0x59, 1]]);
    expect(says(extra)[5]).toContain('Header flags 0x3 (Extra area, Data area). Extra area size 7: the last 7 bytes of the header hold extra records. Data size 25');
    expect(says(extra)[9]).toBe('The extra area at 0x32 holds 1 record: type 3 (file time), size 6.');

    const r4 = load('presets/rar4.rar');
    expect(at(r4)).toEqual([
      [0, 7],
      [7, 7], [9, 11],
      [0x14, 7], [0x16, 34], [0x1b, 8], [0x23, 11], [0x2e, 10],
      [0x38, 7], [0x3a, 43], [0x3f, 8], [0x47, 11], [0x52, 19], [0x65, 33],
      [0x86, 7], [0x88, 39], [0x8d, 8], [0x95, 11], [0xa0, 15], [0xaf, 25],
      [0xc8, 7], [0xca, 5],
    ]);
    const s = says(r4);
    expect(s[0]).toContain('marker block: HEAD_CRC 0x6152, type 0x72, HEAD_SIZE 7');
    expect(s[3]).toContain('HEAD_FLAGS 0x80E0 (Dictionary: directory, Long block), HEAD_SIZE 36');
    expect(s[4]).toContain('low 16 bits are 0xB598, the same as HEAD_CRC');
    expect(s[7]).toContain('the next one starts at 0x14 + HEAD_SIZE 36 = 0x38');
    expect(s[10]).toContain('PACK_SIZE 33');
    expect(s[11]).toContain('UNP_VER 29 (version 2.9 is needed to unpack), METHOD 0x30 (store)');
    expect(s[13]).toContain('The next block starts at 0x38 + HEAD_SIZE 45 + PACK_SIZE 33 = 0x86');
    expect(s.at(-1)).toContain('This is the end of archive block: the archive ends here.');
    expect(tour(r4, 'tr')[11]!.say).toContain('açmak için 2,9 sürümü gerekir');
    for (const b of [stored, extra, r4]) same(b);
  });

  test('RAR 5 cut at every kind of place', () => {
    const b = load('sample.rar');
    expect(last(b.slice(0, 8))).toContain('The file ends right there: no block follows');
    expect(at(b.slice(0, 13)).at(-1)).toEqual([8, 5]);
    expect(last(b.slice(0, 13))).toContain('At 0x8 the file has 5 bytes left, fewer than the 7 bytes');
    expect(last(b.slice(0, 0x40))).toContain('The header ends at 0x2C + 32 = 0x4C. That is past the end of the file at 0x40: the header is cut');
    expect(at(b.slice(0, 0x50)).at(-1)).toEqual([0x4c, 4]);
    expect(last(b.slice(0, 0x50))).toContain('The file ends at 0x50, 18 bytes short: it is cut');
    expect(at(b.slice(0, 0x9c)).at(-1)).toEqual([0x62, 0x3a]);
    expect(last(b.slice(0, 0x9c))).toContain('with no end of archive block: the archive was probably cut');
    expect(last(b.slice(0, 0xa2))).toContain('At 0x9C the file has 6 bytes left');
    for (let n = 8; n < b.length; n++) same(b.slice(0, n));
  });

  test('RAR 4 cut, a short header and a bad CRC', () => {
    const b = load('presets/rar4.rar');
    expect(last(b.slice(0, 7))).toContain('The file ends right there');
    expect(last(b.slice(0, 0x20))).toContain('The header would end at 0x38, past the end of the file at 0x20');
    expect(last(b.slice(0, 0x70))).toContain('From 0x65: 33 bytes of file data, stored as is. The file ends at 0x70, 22 bytes short');
    expect(last(b.slice(0, 0xc8))).toContain('with no end of archive block');
    for (let n = 7; n < b.length; n++) same(b.slice(0, n));
    const short = b.slice();
    short[0x19] = 3;
    expect(last(short)).toContain('HEAD_SIZE 3. A header cannot be shorter than these 7 bytes');
    same(short);
    const bad = b.slice();
    bad[0x58] ^= 1;
    expect(says(bad)[9]).toContain('low 16 bits are 0x');
    expect(says(bad)[9]).toContain('not HEAD_CRC 0x1F11: the header is damaged');
    same(bad);
  });

  test('a bad header CRC, data after the end, and an unknown block type', () => {
    const b = load('sample.rar').slice();
    b[0x35] ^= 1;
    expect(says(b)[9]).toContain('they differ, so the header is damaged');
    const tail = rar5(MAIN, block(9, [7, 7], [], [1, 2, 3]), END, [1, 2, 3]);
    expect(says(tail)[5]).toContain('Header type 9: not a type RAR 5 defines, so this site reads only its sizes');
    expect(says(tail)[6]).toContain('The next block starts at 0x1A + 3 = 0x1D');
    expect(at(tail).at(-1)).toEqual([0x25, 3]);
    expect(last(tail)).toContain('3 bytes follow the end of the archive at 0x25');
    for (const x of [b, tail]) same(x);
  });

  test('many files: the middle is summed up and the tour still ends at the end block', () => {
    const b = rar5(MAIN, ...Array.from({ length: 12 }, (_, i) => file(`f${i}.txt`, [65, 66])), END);
    const s = says(b);
    expect(s.length).toBe(26);
    expect(at(b)[16]).toEqual([0x40, 0x119 - 0x40]);
    expect(s[16]).toContain('The next 9 blocks, 9 of them file headers, are read the same way');
    expect(s[16]).toContain('The block after them starts at 0x119');
    expect(s[21]).toContain('“f11.txt”');
    expect(s.at(-1)).toContain('The archive ends here.');
    same(b);
    const many = rar5(MAIN, ...Array.from({ length: 3000 }, (_, i) => file(`f${i}`, [1], 0, [3, 3, 2, 0, 0])), END);
    expect(last(many)).toContain('The archive ends here.');
    same(many);
  });

  test('multi-byte vints, a packed solid file, an encryption header', () => {
    const b = rar5(MAIN, file('x'.repeat(200), [1, 2], (3 << 7) | 64 | (2 << 10)), END);
    const s = says(b);
    expect(s[4]).toContain('a vint: D5 01 = 85 + 1 × 128 = 213. The header ends at 0x16 + 213 = 0xEB');
    expect(s[7]).toContain('Compression info C0 13 = 64 + 19 × 128 = 2,496 = 0x9C0: algorithm version 0, method 3 (normal), dictionary 512 KB. The solid bit is set');
    expect(s[8]).toContain('Name length C8 01 = 72 + 1 × 128 = 200');
    expect(s[9]).toContain('2 bytes from 0xEB, packed with method 3');
    same(b);
    const enc = rar5(MAIN, block(4, [0, 0, 15, ...Array(16).fill(7)]), [9, 9, 9, 9, 9, 9]);
    expect(says(enc)[6]).toContain('Every header after 0x2A is encrypted');
    expect(at(enc).at(-1)).toEqual([0x2a, 6]);
    expect(last(enc)).toContain('The remaining 6 bytes from 0x2A are encrypted headers and data');
    same(enc);
  });

  test('hostile sizes: a runaway vint, a name past the header, a zero header size, a broken extra record, a huge data size', () => {
    const runaway = rar5(MAIN, [1, 2, 3, 4, ...Array(12).fill(0xff)]);
    expect(at(runaway).at(-1)).toEqual([0x14, 12]);
    expect(last(runaway)).toContain('The header size at 0x14 is not a valid vint');
    const f = file('abc', [1]);
    f[f.length - 5] = 40;
    const name = rar5(MAIN, f, END);
    expect(last(name)).toContain('The fields from 0x20 do not fit: a value is not a valid vint, or a value or the name runs past 0x23, the end of the header.');
    const zero = rar5(MAIN, [0, 0, 0, 0, 0, 1, 2, 3]);
    expect(last(zero)).toContain('The fields from 0x15 do not fit');
    const extra = rar5(MAIN, file('a', [1], 0, [0, 3, 1, 2]), END);
    expect(says(extra)[9]).toContain('The extra area at 0x22 holds 0 records. The record at 0x22 has no valid size or type');
    expect(last(extra)).toContain('The archive ends here.');
    const huge = rar5(MAIN, block(2, [0, 1, 0, 0, 1, 1, 97], [], [1, 2, 3], 2 ** 50));
    expect(last(huge)).toContain(`${(2 ** 50).toLocaleString('en')} bytes from 0x26`);
    expect(last(huge)).toContain('The file ends at 0x29');
    for (const x of [runaway, name, zero, extra, huge]) same(x);
  });

  test('a cut right where the data area starts still says so', () => {
    const b = load('sample.rar').slice(0, 0x4c);
    expect(at(b).at(-1)).toEqual([0x3d, 15]);
    expect(last(b)).toContain('“docs/notes.md”. The data area follows the header: 22 bytes from 0x4C, the file’s bytes as stored. The file ends at 0x4C, 22 bytes short');
    same(b);
    const r4 = load('presets/rar4.rar').slice(0, 0x65);
    expect(last(r4)).toContain('“docs/notes.md”. From 0x65: 33 bytes of file data, stored as is. The file ends at 0x65, 33 bytes short');
    same(r4);
    const enc = rar5(MAIN, block(4, [0, 0, 15, ...Array(16).fill(7)]));
    expect(last(enc)).toContain('The file ends there: the encrypted headers that must follow are missing');
    same(enc);
  });

  test('the dictionary takes bits 10 to 14, and version 1 adds the fraction in bits 15 to 19', () => {
    const b = rar5(MAIN, file('d', [1, 2], 1 | (19 << 10) | (3 << 15)), END);
    expect(says(b)[7]).toContain('algorithm version 1, method 0 (store), dictionary 73,400,320 KB.');
    expect(says(rar5(MAIN, file('d', [1, 2], 16 << 10), END))[7]).toContain('dictionary 8,388,608 KB.');
    same(b);
  });

  test('an end block with a data area ends the archive; an encrypted file is not said to be stored as is', () => {
    const end = rar5(MAIN, block(5, [0], [], [9, 9, 9]));
    expect(last(end)).toBe('The data area follows the header: 3 bytes from 0x19. The archive ends with it.');
    same(end);
    const enc = rar5(MAIN, file('e', [1, 2, 3], 0, [3, 1, 0, 0]), END);
    expect(says(enc)[7]).toBe('Compression info 0: algorithm version 0, method 0 (store), dictionary 128 KB.');
    expect(says(enc)[10]).toContain('3 bytes from 0x26, encrypted');
    same(enc);
    const r4 = load('presets/rar4.rar');
    const e4 = Uint8Array.from([...r4.subarray(0, 0xc8), 0, 0, 0x7b, 0x00, 0x80, 11, 0, 3, 0, 0, 0, 1, 2, 3]);
    expect(last(e4)).toBe('From 0xD3: 3 bytes of block data. This is the end of archive block: the archive ends here.');
    same(e4);
  });

  test('RAR 4 with encrypted headers stops after the main header', () => {
    const r4 = load('presets/rar4.rar');
    const b = Uint8Array.from([...r4.subarray(0, 0x14), ...Array.from({ length: 60 }, (_, i) => (i * 37 + 11) & 255)]);
    b[10] |= 0x80;
    expect(at(b)).toEqual([[0, 7], [7, 7], [9, 11], [0x14, 60]]);
    expect(last(b)).toBe('The remaining 60 bytes from 0x14 are encrypted headers and data; this site stops here.');
    same(b);
  });

  test('an extra area larger than the header, and the block cap reached right at the end of the file', () => {
    const b = rar5(MAIN, file('abc', [1], 0, [2, 3, 0]), END);
    b[0x17] = 100;
    expect(last(b)).toBe('The fields from 0x19 do not fit: the extra area size 100 leaves no room for them in the header. The header is damaged and this site stops reading.');
    same(b);
    const exact = rar5(MAIN, ...Array.from({ length: 19999 }, (_, i) => file(`f${i}`, [1])));
    expect(last(exact)).toContain('The file ends at 0x6D973 after this block, with no end of archive block');
    same(exact);
  });

  test('RAR 4: a CRC mismatch proves no damage in a header with an old comment or in an old authenticity block', () => {
    const b = load('presets/rar4.rar');
    b[10] = b[10]! | 2; // main header flag 0x0002, archive comment inside the header
    expect(says(b).join('\n')).toContain('That does not prove damage here');
    expect(says(b).join('\n')).not.toContain('the header is damaged');
    b[10] = b[10]! & ~2;
    b[9] = 0x76;
    expect(says(b).join('\n')).toContain('type 0x76 (old authenticity)');
    expect(says(b).join('\n')).toContain('That does not prove damage here');
    same(b);
  });

  test('RAR 4: a CRC mismatch proves no damage in an end block whose 7 reserved bytes are zero', () => {
    const r4 = load('presets/rar4.rar');
    const b = (flags: number, last = 0) => Uint8Array.from([...r4.subarray(0, 0x14), 1, 2, 0x7b, flags, 0x40, 14, 0, 0, 0, 0, 0, 0, 0, last]);
    expect(says(b(4)).at(-1)).toContain('not HEAD_CRC 0x201. That does not prove damage here: flag 0x0004 reserves the 7 bytes at 0x1B and they are all zero.');
    expect(says(b(4, 1)).at(-1)).toContain('the header is damaged');
    expect(says(b(0)).at(-1)).toContain('the header is damaged');
    same(b(4));
  });

  test('RAR 4: a CRC mismatch proves no damage in the old Unix owners sub-block, subtype 0x101 only', () => {
    const r4 = load('presets/rar4.rar');
    // type 0x77, ADD_SIZE 4, subtype, level 0, then owner and group name sizes
    const b = (sub: number) => Uint8Array.from([...r4.subarray(0, 0x14), 1, 2, 0x77, 0, 0x80, 18, 0, 4, 0, 0, 0, sub, 1, 0, 2, 0, 2, 0, 97, 98, 99, 100, ...r4.subarray(-7)]);
    const owners = says(b(1)).find((x) => x.startsWith('Take the CRC-32 of the header from the type byte at 0x16'))!;
    expect(owners).toContain('not HEAD_CRC 0x201. That does not prove damage here: the sub-block type at 0x1F is 0x101, the old Unix owners.');
    expect(says(b(1)).join()).not.toContain('is damaged');
    expect(says(b(4)).join()).toContain('not HEAD_CRC 0x201: the header is damaged');
    same(b(1));
    // a header too short for a subtype is still checked
    const short = Uint8Array.from([...r4.subarray(0, 0x14), 1, 2, 0x77, 0, 0x80, 11, 0, 2, 0, 0, 0, 1, 1, ...r4.subarray(-7)]);
    expect(says(short).join()).toContain('the header is damaged');
    same(short);
    for (let n = 0x14; n < b(1).length; n++) same(b(1).slice(0, n));
  });
});
