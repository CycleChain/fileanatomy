import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { vpp } from '../src/formats/vpp';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/vpp/' + path));
/** Runs the VPP parser directly, so cut and damaged files keep their tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  vpp(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.vpp_pc', 'presets/compressed.vpp_pc', 'presets/three-files.vpp_pc'];
const HEADER = [[0, 8], [8, 321], [0x14c, 4], [0x154, 8], [0x15c, 12], [0x168, 8], [0x17c, 1668], [0x800, 28], [0x1000, 7], [0x1800, 4]];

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

describe('VPP_PC read-order tour', () => {
  test('sample: the header, the block arithmetic, the first file from entry to data, the second file, the padding', () => {
    const b = load('sample.vpp_pc');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x2000, 29], [0x2020, 45], [0x204d, 1971]]);
    const s = say(b);
    expect(s[0]).toContain('CE 0A 89 51 is the magic 0x51890ACE, then version 4');
    expect(s[1]).toContain('the short name “sample.vpp_pc” in 65 bytes and an empty path name');
    expect(s[2]).toContain('Flags 0x0: bit 0 is clear, so the data block is stored');
    expect(s[3]).toContain('File count 2, package size 10,240 bytes: the length of this file');
    expect(s[4]).toContain('directory 56 bytes, 2 × 28; file names 16 bytes; extensions 9 bytes');
    expect(s[5]).toContain('0xFFFFFFFF, the mark of stored data');
    expect(s[7]).toContain('name offset 0x0, extension offset 0x0, data offset 0x0, size 29 bytes, compressed size 0xFFFFFFFF (stored)');
    expect(s[8]).toContain('starts at 0x1000: 0x800 + 56 bytes = 0x838, rounded up to a multiple of 2048. The name is at 0x1000 + 0x0: “readme”, up to its NUL byte');
    expect(s[9]).toContain('0x1000 + 16 bytes = 0x1010');
    expect(s[9]).toContain('So the first file is “readme.txt”');
    expect(s[10]).toContain('starts at 0x2000: 0x1800 + 9 bytes = 0x1809, rounded up to a multiple of 2048. Jump to 0x2000 + 0x0 = 0x2000 and read “readme.txt”, 29 bytes');
    expect(s[11]).toContain('Entry 1 at 0x81C: “settings.xtbl”. Read its 45 bytes at 0x2000 + 0x20 = 0x2020');
    expect(s[12]).toContain('The data ends at 0x204D. The 1,971 bytes from there to the package end at 0x2800 belong to no file');
    expect(say(load('sample.vpp_pc'))).toHaveLength(13);
    same(b);
  });

  test('compressed: the data block is one zlib stream, and the other entries point into its inflated bytes', () => {
    const b = load('presets/compressed.vpp_pc');
    expect(at(b)).toEqual([...HEADER, [0x2000, 71], [0x81c, 28], [0x2047, 1977]]);
    const s = say(b);
    expect(s[2]).toContain('Flags 0x3: bit 0 is set, so the data is zlib-compressed, as one stream, since bit 1 is set too; bit 1 is set');
    expect(s[5]).toContain('holds 77 bytes once inflated, from 71 bytes of zlib stream');
    expect(s[7]).toContain('compressed size 0xFFFFFFFF.');
    expect(s[10]).toContain('It holds 71 bytes of one zlib stream, opening with 0x78: deflate');
    expect(s[10]).toContain('The header says it inflates to 77 bytes; data offsets count into those inflated bytes, so “readme.txt” is the 29 bytes from 0x0 of the result');
    expect(s[11]).toContain('Entry 1 at 0x81C: “settings.xtbl”, 45 bytes at data offset 0x20 of the inflated block');
    // a stream cut by the package end, and one with no zlib header
    put32(b, 0x16c, 0x900);
    expect(say(b)[10]).toContain('cut off: the header gives 2,304 bytes');
    b[0x2000] = 0;
    expect(say(b)[10]).toContain('does not open with a valid zlib header');
    same(b);
  });

  test('three files: the path name, the third file shares the first one’s extension', () => {
    const b = load('presets/three-files.vpp_pc');
    expect(at(b)).toEqual([...HEADER, [0x2000, 29], [0x2020, 45], [0x2050, 44], [0x207c, 1924]]);
    const s = say(b);
    expect(s[1]).toContain('the path name “packfiles\\pc\\”');
    expect(s[4]).toContain('directory 84 bytes, 3 × 28; file names 22 bytes');
    expect(s[12]).toContain('Entry 2 at 0x838: “notes.txt”. Read its 44 bytes at 0x2000 + 0x50 = 0x2050');
    same(b);
  });

  test('a cut file says where the reading stops', () => {
    const b = load('sample.vpp_pc');
    expect(last(b.slice(0, 6))).toContain('only 6 bytes long');
    expect(last(b.slice(0, 0x100))).toContain('the file ends at 0x100: the header is cut short, and every block starts at 0x800 or later');
    const head = b.slice(0, 0x500);
    expect(say(head)[3]).toContain('but the file is only 1,280 bytes: 8,960 bytes are missing');
    expect(last(head)).toContain('the package ends at 0x500: there is no entry to read');
    expect(at(head).at(-1)).toEqual([0x4ff, 1]);
    const dir = b.slice(0, 0x820);
    expect(last(dir)).toContain('The header counts 2 entries, but the package ends at 0x820 after 1');
    expect(say(dir)[8]).toContain('Name offset 0x0 puts the name at 0x1000, past the package end at 0x820');
    const name = b.slice(0, 0x1003);
    expect(say(name)[8]).toContain('“rea”, with no NUL byte to end it');
    const data = b.slice(0, 0x2010);
    expect(say(data)[10]).toContain('29 bytes as they are; only 16 bytes are here before the package ends');
    expect(say(data)[11]).toContain('Entry 1 at 0x81C: “settings.xtbl”, 45 bytes at data offset 0x20, which is 0x2020, past the package end');
    for (const x of [b.slice(0, 6), b.slice(0, 0x100), head, dir, name, data]) same(x);
  });

  test('bad magic, other versions, zero files, a short package size, trailing data', () => {
    const b = load('sample.vpp_pc');
    const bad = b.slice();
    bad[0] = 0;
    expect(say(bad)).toEqual([expect.stringContaining('0x51890A00, not 0x51890ACE')]);
    const v6 = b.slice();
    put32(v6, 4, 6);
    expect(say(v6)).toEqual([expect.stringContaining('the version is 6, not 4')]);
    const none = b.slice();
    put32(none, 0x154, 0);
    expect(last(none)).toContain('The file count is 0');
    expect(at(none).at(-1)).toEqual([0x154, 4]);
    const tiny = b.slice();
    put32(tiny, 0x158, 0x10);
    expect(say(tiny)[3]).toContain('less than the 2048-byte header, so the package is taken to run to the end of the file');
    const tail = new Uint8Array(b.length + 16);
    tail.set(b);
    expect(say(tail)[3]).toContain('the 16 bytes after it in this file belong to no block');
    expect(at(tail).at(-1)).toEqual([0x2800, 16]);
    expect(last(tail)).toContain('the 16 bytes after it are trailing data');
    for (const x of [bad, v6, none, tiny, tail]) same(x);
  });

  test('offsets outside their blocks are said, not followed', () => {
    const b = load('sample.vpp_pc');
    put32(b, 0x800, 0x40);
    put32(b, 0x804, 0x9);
    put32(b, 0x80c, 0x10000);
    const s = say(b);
    expect(at(b).slice(8, 11)).toEqual([[0x800, 4], [0x804, 4], [0x80c, 8]]);
    expect(s[8]).toContain('It holds 16 bytes, and name offset 0x40 falls outside it: the first file has no name');
    expect(s[9]).toContain('extension offset 0x9 falls outside it: the first file has no extension');
    expect(s[10]).toContain('Data offset 0x10000 puts the file at 0x12000, past the package end at 0x2800');
    put32(b, 0x15c, 0x40);
    expect(say(b)[4]).toContain('directory 64 bytes, though 2 entries of 28 bytes need 56 bytes');
    same(b);
  });

  test('a long directory: 20 files one by one, the rest in one step, and the tour still ends at the padding', () => {
    const n = 300;
    // the directory takes 300 × 28 = 0x20D0 bytes, so names, extensions (both empty) and data start at 0x3000
    const dataAt = 0x3000;
    const b = new Uint8Array(dataAt + n * 16 + 0x100);
    b.set(load('sample.vpp_pc').subarray(0, 0x180));
    put32(b, 0x154, n);
    put32(b, 0x158, b.length);
    put32(b, 0x15c, n * 28);
    put32(b, 0x160, 0);
    put32(b, 0x164, 0);
    for (let i = 0; i < n; i++) {
      put32(b, 0x800 + i * 28 + 12, i * 16);
      put32(b, 0x800 + i * 28 + 16, 16);
    }
    const s = tour(b);
    expect(s.length).toBe(32);
    expect(s[30]!.say).toContain(`The other 280 entries, up to ${'0x' + (0x800 + n * 28).toString(16).toUpperCase()}`);
    expect([s[31]!.o, s[31]!.n]).toEqual([dataAt + n * 16, b.length - dataAt - n * 16]);
    same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x180 ? 7 : 61) same(whole.slice(0, n));
    }
  });

  test('hostile counts and sizes do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      for (const o of [0x154, 0x158, 0x15c, 0x160, 0x164, 0x16c, 0x800, 0x804, 0x80c, 0x810]) put32(b, o, 0xffffffff);
      const start = performance.now();
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const big = new Uint8Array(4 << 20);
    big.set(load('sample.vpp_pc').subarray(0, 0x180));
    put32(big, 0x154, 0xffffffff);
    put32(big, 0x158, big.length);
    const start = performance.now();
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('regressions: claims that only hold for some damaged files', () => {
    const b = load('sample.vpp_pc');
    // a header cut after the counts: they are there, only the header’s end is missing
    expect(last(b.slice(0, 0x160))).toContain('the file ends at 0x160: the header is cut short');
    // offsets inside their pools, but the pools start past the package end
    const cut = b.slice(0, 0x900);
    expect(say(cut)[8]).toContain('Name offset 0x0 puts the name at 0x1000, past the package end at 0x900');
    expect(say(cut)[9]).toContain('Extension offset 0x0 puts the extension at 0x1800, past the package end at 0x900');
    expect(say(cut)[11]).toContain('Entry 1 at 0x81C: no name to read');
    // a name longer than the 256 bytes read is not called unterminated
    const long = b.slice();
    long.fill(0x41, 0x1000, 0x1200);
    put32(long, 0x160, 0x300);
    expect(say(long)[8]).toContain('”, its first 256 bytes.');
    expect(at(long)[8]).toEqual([0x1000, 256]);
    // a per-file compressed size in a stored package is named as a conflict
    const cs = b.slice();
    put32(cs, 0x814, 20);
    expect(say(cs)[7]).toContain('compressed size 20 bytes, although bit 0 says the data is stored');
    // no file’s bytes in the package: the last step does not say where data ends
    const away = b.slice();
    put32(away, 0x80c, 0x10000);
    put32(away, 0x828, 0x10000);
    expect(last(away)).toContain('No file has bytes here: the 2,048 bytes from the data block start at 0x2000');
    // a zlib stream of 0 or 1 byte has no zlib header to check
    const z = load('presets/compressed.vpp_pc');
    put32(z, 0x16c, 0);
    expect(say(z)[10]).toContain('It holds 0 bytes of one zlib stream, but it does not open with a valid zlib header');
    const one = load('presets/compressed.vpp_pc').slice(0, 0x2001);
    expect(say(one)[10]).toContain('It holds 1 byte of one zlib stream, but it does not open with a valid zlib header');
    for (const x of [b.slice(0, 0x160), cut, long, cs, away, z, one]) same(x);
  });

  test('bit 0 without bit 1: each file is its own zlib stream in the stored block', () => {
    const b = load('sample.vpp_pc');
    b[0x14c] = 1;
    put32(b, 0x16c, 0x800);
    put32(b, 0x800 + 20, 25);
    put32(b, 0x81c + 20, 40);
    const s = say(b);
    expect(s[2]).toContain('each file as its own stream, since bit 1 is clear');
    expect(s[10]).toContain('“readme.txt” is the 25 bytes at 0x2000 + 0x0 = 0x2000, which inflate to 29 bytes.');
    expect(s[11]).toContain('Read its 40 bytes of zlib stream at 0x2000 + 0x20 = 0x2020, which inflate to 45 bytes.');
    expect(at(b).slice(10)).toEqual([[0x2000, 25], [0x2020, 40], [0x2048, 0x7b8]]);
    const B = builder(translator('en'));
    vpp(b, B);
    const f = B.done(b).fields.find((x) => x.name === 'readme.txt')!;
    expect([f.o, f.n, f.desc]).toEqual([0x2000, 25, 'The zlib stream of one file.']);
    same(b);
  });
});
