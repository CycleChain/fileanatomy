import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { deb } from '../src/formats/deb';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/deb/' + path));
/** Runs the deb parser directly: a file cut before its first member name no longer matches deb, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  deb(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const PRESETS = ['sample.deb', 'presets/plain.deb', 'presets/xz.deb', 'presets/zstd.deb'];

/** An ar archive of the given members, each data padded to an even offset. */
const ar = (members: [string, Uint8Array | string][]) => {
  const parts: Uint8Array[] = [Buffer.from('!<arch>\n')];
  for (const [name, d] of members) {
    const data = typeof d === 'string' ? Buffer.from(d) : d;
    parts.push(Buffer.from(`${name.padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(data.length).padEnd(10)}\`\n`));
    parts.push(data);
    if (data.length & 1) parts.push(Buffer.from('\n'));
  }
  return new Uint8Array(Buffer.concat(parts));
};
const GZ = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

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

describe('deb read-order tour', () => {
  test('sample: signature, debian-binary, then each tarball found by the size in the header before it', () => {
    const b = load('sample.deb');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 8], [8, 60], [0x44, 4], [0x48, 60], [0x84, 310], [0x1ba, 60], [0x1f6, 264]]);
    const s = say(b);
    expect(s[0]).toContain('The first header is at 0x8');
    expect(s[1]).toContain('the name “debian-binary” is the member the format requires first, and the size field at 0x38 says 4 bytes');
    expect(s[2]).toContain('“2.0\\n”. The major version is 2');
    expect(s[2]).toContain('0x8 + 60 + 4 = 0x48');
    expect(s[3]).toContain('“control.tar.gz” is the control tarball, which must come second, and the size field at 0x78 says 310 bytes');
    expect(s[4]).toContain('gzip-compressed, and its data at 0x84 starts with 1F 8B');
    expect(s[4]).toContain('0x48 + 60 + 310 = 0x1BA');
    expect(s[6]).toContain('0x1BA + 60 + 264 = 0x2FE, the end of the file');
    expect(say(b)[3]).not.toBe(tour(b, 'tr')[3]!.say);
    same(b);
  });

  test('presets: plain tar, xz and zstd members, GNU names and a pad byte', () => {
    const plain = load('presets/plain.deb');
    expect(at(plain)).toEqual([[0, 8], [8, 60], [0x44, 4], [0x48, 60], [0x84, 2560], [0xa84, 60], [0xac0, 3584]]);
    expect(say(plain)[1]).toContain('(stored with a closing “/”)');
    expect(say(plain)[4]).toContain('plain tar archive: “ustar” at 0x185 confirms it, and its first entry is “./”');
    expect(say(plain)[6]).toContain('0xA84 + 60 + 3584 = 0x18C0, the end of the file');
    const xz = load('presets/xz.deb');
    expect(at(xz)).toEqual([[0, 8], [8, 60], [0x44, 4], [0x48, 60], [0x84, 256], [0x184, 60], [0x1c0, 208]]);
    expect(say(xz)[6]).toContain('xz-compressed, and its data at 0x1C0 starts with FD 37 7A 58 5A 00');
    const zst = load('presets/zstd.deb');
    expect(at(zst)).toEqual([[0, 8], [8, 60], [0x44, 4], [0x48, 60], [0x84, 192], [0x144, 60], [0x180, 135]]);
    expect(last(zst)).toContain('0x144 + 60 + 135 + 1 = 0x208, the end of the file. The + 1 is the pad byte');
    for (const b of [plain, xz, zst]) same(b);
  });

  test('a cut file says where and what is missing', () => {
    const b = load('sample.deb');
    expect(at(b.slice(0, 0x84 + 10)).at(-1)).toEqual([0x84, 10]);
    expect(last(b.slice(0, 0x84 + 10))).toContain('“control.tar.gz” needs 310 bytes after its header at 0x48, but the file ends at 0x8E, 10 bytes in');
    expect(at(b.slice(0, 0x48 + 30)).at(-1)).toEqual([0x48, 30]);
    expect(last(b.slice(0, 0x48 + 30))).toContain('Only 30 bytes are left at 0x48, too few for a 60-byte member header: the file is cut, and the control tarball is missing');
    expect(at(b.slice(0, 0x1ba)).at(-1)).toEqual([0x48, 60]);
    expect(last(b.slice(0, 0x1ba))).toContain('The file ends at 0x1BA here: the data tarball is missing');
    expect(at(b.slice(0, 0x1ba + 60)).at(-1)).toEqual([0x1ba, 60]);
    expect(last(b.slice(0, 0x1ba + 60))).toContain('but the file ends at 0x1F6, 0 bytes in');
    expect(at(b.slice(0, 8))).toEqual([[0, 8], [0, 8]]);
    expect(last(b.slice(0, 8))).toContain('debian-binary is missing');
    expect(last(b.slice(0, 4))).toContain('are not the ar signature');
    for (const n of [4, 8, 0x44, 0x48 + 30, 0x84 + 10, 0x1ba, 0x1ba + 60]) same(b.slice(0, n));
  });

  test('the order, the version and the suffix decide whether a reader goes on', () => {
    const wrong = ar([['control.tar.gz', GZ], ['debian-binary', '2.0\n']]);
    expect(at(wrong)).toEqual([[0, 8], [8, 60]]);
    expect(last(wrong)).toContain('the name is “control.tar.gz”, but the format requires debian-binary here');
    const v3 = ar([['debian-binary', '3.0\n'], ['control.tar.gz', GZ], ['data.tar.gz', GZ]]);
    expect(last(v3)).toContain('The major version is 3, not 2: the format says a reader must stop here');
    expect(last(ar([['debian-binary', ''], ['control.tar.gz', GZ]]))).toContain('It does not start with a major.minor version number');
    const bz = ar([['debian-binary', '2.0\n'], ['control.tar.bz2', GZ], ['data.tar.gz', GZ]]);
    expect(last(bz)).toContain('The suffix “.bz2” is not a compression the format allows for the control tarball (none, .gz, .xz or .zst)');
    const lie = ar([['debian-binary', '2.0\n'], ['control.tar.xz', GZ], ['data.tar.lzma', GZ]]);
    expect(say(lie)[4]).toContain('but its data at 0x84 does not start with FD 37 7A 58 5A 00: the bytes do not match the name');
    expect(last(lie)).toContain('LZMA-compressed; that format has no signature to check');
    const stray = ar([['debian-binary', '2.0\n'], ['control.tar.gz', GZ], ['extra', 'x'], ['data.tar.gz', GZ]]);
    expect(last(stray)).toContain('the name is “extra”, but the format requires data.tar* here');
    const fmag = ar([['debian-binary', '2.0\n']]);
    fmag[8 + 58] = 0x41;
    expect(last(fmag)).toContain('The header must end with 60 0A, but it ends with 0x41 0xA');
    for (const b of [wrong, v3, bz, lie, stray, fmag]) same(b);
  });

  test('underscore members are skipped, members after data.tar ignored, a bad size field said', () => {
    const b = ar([['debian-binary', '2.0\n'], ['_a', 'xyz'], ['_b', 'q'], ['control.tar.gz', GZ], ['data.tar.gz', GZ], ['tail', 'abc'], ['tail2', '']]);
    expect(at(b)[3]).toEqual([0x48, 126]);
    expect(say(b)[3]).toContain('Skip 2 members from 0x48 to 0xC6');
    expect(say(b)[4]).toContain('at 0xC6');
    expect(at(b).at(-1)).toEqual([0x166, 124]);
    expect(last(b)).toContain('2 more members follow the data tarball, up to 0x1E2');
    const one = ar([['debian-binary', '2.0\n'], ['_sig', 'ab'], ['control.tar.gz', GZ]]);
    expect(say(one)[3]).toContain('Skip “_sig” from 0x48 to 0x86');
    const cutSkip = ar([['debian-binary', '2.0\n'], ['_sig', 'abcdef']]).slice(0, 0x48 + 62);
    expect(last(cutSkip)).toContain('“_sig” needs 6 bytes after its header at 0x48');
    const junk = new Uint8Array([...load('sample.deb'), 1, 2, 3]);
    expect(last(junk)).toContain('The 3 bytes at 0x2FE after the last member are too few for a member header');
    const bad = load('sample.deb');
    bad.set(Buffer.from('abc       '), 0x1ba + 48);
    expect(at(bad).at(-1)).toEqual([0x1ea, 10]);
    expect(last(bad)).toContain('The size field of the member header at 0x1BA, “abc”, is not a decimal number');
    for (const x of [b, one, cutSkip, junk, bad]) same(x);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x100 ? 1 : 7) same(whole.slice(0, n));
    }
  });

  test('regressions: inherited names, size fields with junk, a missing pad byte, short members, the member cap', () => {
    const proto = ar([['debian-binary', '2.0\n'], ['control.tar.gz', GZ], ['data.tartoString', GZ]]);
    expect(last(proto)).toContain('The suffix “toString” is not a compression the format allows');
    const junk = ar([['debian-binary', '2.0\n'], ['control.tar.gz', GZ], ['data.tar.gz', GZ]]);
    junk.set(Buffer.from('20abc'), 0x48 + 48);
    expect(at(junk).slice(-2)).toEqual([[0x48, 60], [0x78, 10]]);
    expect(say(junk).at(-2)).not.toContain('says');
    expect(last(junk)).toContain('“20abc”, is not a decimal number');
    const zst = load('presets/zstd.deb');
    const nopad = zst.slice(0, zst.length - 1);
    expect(last(nopad)).toContain('= 0x208. The + 1 is the pad byte that keeps members at even offsets, but the file ends at 0x207, before it.');
    expect(last(nopad)).not.toContain('the end of the file');
    expect(last(ar([['debian-binary', '2\n'], ['control.tar.gz', GZ]]))).toContain('It does not start with a major.minor version number');
    const empty = ar([['debian-binary', '2.0\n'], ['control.tar', ''], ['data.tar.gz', GZ]]);
    expect(say(empty)[4]).toContain('its 0 bytes are too few to hold a tar header');
    const cap = ar([['debian-binary', '2.0\n'], ...Array.from({ length: 10_000 }, () => ['_x', ''] as [string, string])]);
    expect(last(cap)).toContain('This walk stops after 10,000 members: the member header at');
    for (const b of [proto, junk, nopad, empty, cap]) same(b);
  });

  test('hostile sizes and many members do not throw or run long', () => {
    const b = load('sample.deb');
    b.set(Buffer.from('9999999999'), 0x48 + 48);
    expect(last(b)).toContain('needs 9,999,999,999 bytes');
    same(b);
    const many = ar([['debian-binary', '2.0\n'], ...Array.from({ length: 20_000 }, () => ['_x', ''] as [string, string]), ['control.tar.gz', GZ], ['data.tar.gz', GZ]]);
    const start = performance.now();
    same(many);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
