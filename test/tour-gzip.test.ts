import { describe, expect, test } from 'bun:test';
import { gzipSync } from 'fflate';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/gzip/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const join = (...a: Uint8Array[]) => new Uint8Array(a.flatMap((x) => [...x]));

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

describe('gzip read-order tour', () => {
  test('every optional field in the order FLG names them, then the stream and the trailer found after it', () => {
    const b = load('sample.txt.gz');
    expect(at(b)).toEqual([[0, 3], [3, 1], [4, 6], [0xa, 2], [0x14, 12], [0x20, 25], [0x39, 2], [0x3b, 1], [0x3b, 58], [0x75, 8]]);
    const s = says(b);
    expect(s[1]).toContain('0x1E, so FEXTRA, FNAME, FCOMMENT and FHCRC follow');
    expect(s[2]).toContain('MTIME 1,765,324,800 = 2025-12-10 00:00:00 UTC, XFL 2 (maximum compression), OS 3 (Unix)');
    expect(s[3]).toContain('XLEN at 0xA: 8');
    expect(s[3]).toContain('0xC + 8 = 0x14');
    expect(s[4]).toContain('zero byte at 0x1F: “anatomy.txt”');
    expect(s[5]).toContain('“made for fileanatomy.com”');
    expect(s[6]).toContain('bytes 0x0 to 0x38 are 0xFC4E, and the field holds 0xFC4E: they match');
    expect(s[7]).toContain('BFINAL = 1 (the last block) and BTYPE = 01 (fixed Huffman)');
    expect(s[8]).toContain('after 58 bytes, at 0x75. That gives 228 bytes of output');
    expect(s[9]).toContain('CRC-32 0x2D37E57B and ISIZE 228');
    expect(s[9]).toContain('both match');
    expect(s[9]).toContain('last 8 bytes of the file');
    expect(tour(b, 'tr')[1]!.say).toContain('bu sırayla FEXTRA, FNAME, FCOMMENT ve FHCRC izler');
    same(b);
  });

  test('presets: FNAME only, no optional field, a stored block', () => {
    const named = load('presets/named.gz');
    expect(at(named)).toEqual([[0, 3], [3, 1], [4, 6], [0xa, 10], [0x14, 1], [0x14, 75], [0x5f, 8]]);
    expect(says(named)[1]).toContain('0x8, so FNAME follows the 10-byte header');
    const noname = load('presets/noname.gz');
    expect(at(noname)).toEqual([[0, 3], [3, 1], [4, 6], [0xa, 1], [0xa, 75], [0x55, 8]]);
    expect(says(noname)[2]).toContain('MTIME 0 (no time stamp)');
    const stored = load('presets/stored.gz');
    expect(at(stored)).toEqual([[0, 3], [3, 1], [4, 6], [0xa, 5], [0xa, 329], [0x153, 8]]);
    expect(says(stored)[3]).toContain('BTYPE = 00 (stored)');
    expect(says(stored)[3]).toContain('LEN = 324 and NLEN = 0xFEBB, its ones’ complement: copy the next 324 bytes');
    stored[0xe] ^= 1;
    expect(says(stored)[3]).toContain('is not its ones’ complement: the block is damaged');
    for (const b of [named, noname, stored]) same(b);
  });

  test('a dynamic block names its table sizes from the bits', () => {
    const b = gzipSync(new Uint8Array(100000).map((_, i) => (i * 7919) % 251), { mtime: 0 });
    const h = b[10]!;
    expect((h >> 1) & 3).toBe(2);
    const s = says(b)[3]!;
    expect(s).toContain(`HLIT ${h >> 3} + 257 = ${(h >> 3) + 257}`);
    expect(s).toContain(`HDIST ${b[11]! & 31} + 1`);
    same(b);
  });

  test('two members: each is read in turn and gunzip joins their output', () => {
    const b = load('presets/multimember.gz');
    expect(at(b).slice(6, 9)).toEqual([[0x1f, 8], [0x27, 3], [0x2a, 1]]);
    expect(says(b)[7]).toContain('Another member starts at 0x27');
    expect(last(b)).toContain('2 members, 13 + 14 = 27 bytes');
    expect(says(b)[6]).not.toContain('last 8 bytes');
    same(b);
  });

  test('many members: the middle ones are summed up and the last is walked to its trailer', () => {
    const b = join(...Array.from({ length: 30 }, (_, i) => gzipSync(new TextEncoder().encode('member ' + i), { mtime: 0 })));
    const s = says(b);
    const mid = s.findIndex((x) => x.startsWith('Members 3 to 29'));
    expect(mid).toBeGreaterThan(0);
    expect(s[mid]).toContain('together they give 235 bytes');
    expect(last(b)).toContain('30 members, 260 bytes');
    same(b);
  });

  test('bytes after the last trailer: zeros or other data, both ignored with a warning', () => {
    const b = load('sample.txt.gz');
    const z = join(b, new Uint8Array(5));
    expect(at(z).at(-1)).toEqual([0x7d, 5]);
    expect(last(z)).toContain('5 bytes of zeros follow the trailer');
    const g = join(b, new Uint8Array([1, 2, 3]));
    expect(last(g)).toContain('do not start with 1F 8B');
    expect(says(g).at(-2)).not.toContain('last 8 bytes');
    same(z);
    same(g);
  });

  test('a header gunzip rejects: unknown method, reserved flag bits', () => {
    const b = load('sample.txt.gz');
    const cm = b.slice();
    cm[2] = 7;
    expect(says(cm)).toHaveLength(1);
    expect(last(cm)).toContain('7, not 8 (DEFLATE): gunzip rejects the member');
    const fl = b.slice();
    fl[3] |= 0x40;
    expect(at(fl)).toEqual([[0, 3], [3, 1]]);
    expect(last(fl)).toContain('sets reserved bits 5–7 (0x40)');
    same(cm);
    same(fl);
  });

  test('a damaged header CRC and a damaged trailer are named, not passed', () => {
    const b = load('sample.txt.gz');
    const h = b.slice();
    h[0x15] ^= 1;
    expect(says(h)[6]).toContain('they differ, so the header is damaged');
    const crc = b.slice();
    crc[0x75] ^= 1;
    expect(last(crc)).toContain('the CRC-32 differs, so gunzip reports a CRC error');
    const size = b.slice();
    size[0x79] ^= 1;
    expect(last(size)).toContain('the size differs, so gunzip reports a length error');
  });

  test('truncated anywhere: the tour stops where the bytes stop and says why', () => {
    const b = load('sample.txt.gz');
    expect(last(b.slice(0, 6))).toContain('only 6 bytes are left');
    expect(last(b.slice(0, 11))).toContain('before its XLEN');
    expect(last(b.slice(0, 0x10))).toContain('past the end of the file at 0x10');
    expect(last(b.slice(0, 0x18))).toContain('there is none before the end of the file');
    expect(last(b.slice(0, 0x3a))).toContain('before its header CRC-16');
    expect(last(b.slice(0, 0x3b))).toContain('before the DEFLATE stream');
    expect(last(b.slice(0, 0x50))).toContain('the input runs out at 0x50');
    expect(last(b.slice(0, 0x75))).toContain('the 8-byte trailer is missing');
    expect(last(b.slice(0, 0x79))).toContain('Only 4 bytes of the 8-byte trailer');
    const stored = load('presets/stored.gz').slice(0, 13);
    expect(says(stored).at(-2)).toContain('LEN and NLEN, which should follow, are cut off');
    for (let n = 2; n <= b.length; n++) same(b.slice(0, n));
  });
  test('gunzip stops at the first damaged member, also among the summed-up ones', () => {
    const one = gzipSync(new TextEncoder().encode('abc'), { mtime: 0 });
    const crc = one.slice();
    crc[one.length - 8] ^= 1;
    const a = join(crc, one);
    expect(last(a)).toContain('the CRC-32 differs, so gunzip reports a CRC error and stops.');
    expect(says(a).join(' ')).not.toContain('Another member');
    const fl = one.slice();
    fl[3] = 0x20;
    const b = join(one, one, one, fl, one, one);
    const s = says(b);
    expect(s).toContainEqual('Member 3 is read the same way: header, stream and trailer; it gives 3 bytes.');
    expect(last(b)).toContain('sets reserved bits 5–7 (0x20), so gunzip rejects the member and stops');
    expect(s.join(' ')).not.toContain('6 members');
    const c = join(one, one, one, crc, one);
    expect(last(c)).toContain('gunzip reports a CRC error and stops');
    const cm = one.slice();
    cm[2] = 7;
    expect(last(join(one, cm))).not.toContain('appended');
    for (const x of [a, b, c]) same(x);
  });

  test('a header CRC-16 that does not match stops gunzip; trailing zeros warn only with -v', () => {
    const h = load('sample.txt.gz');
    h[0x15] ^= 1;
    expect(at(h).at(-1)).toEqual([0x39, 2]);
    expect(last(h)).toContain('gunzip reports a header checksum error and stops');
    expect(last(join(load('sample.txt.gz'), new Uint8Array(3)))).toContain('gunzip ignores them, and warns only with -v');
    same(h);
  });
});
