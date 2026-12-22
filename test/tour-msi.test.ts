import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { msi } from '../src/formats/msi';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/msi/' + path));
/** Runs the MSI parser directly: a cut file no longer matches MSI, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  try {
    msi(b, B);
  } catch {
    // parse() reports a parser throw; the tour must still be whole
  }
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const HEADER = [[0, 8], [0x18, 6], [0x1e, 4], [0x2c, 4], [0x4c, 4]];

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

describe('MSI read-order tour', () => {
  test('sample: header, DIFAT, FAT, the directory chain, the root and its tree, then the string pool through the mini stream', () => {
    const b = load('sample.msi');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x200, 512], [0x30, 4], [0x204, 4], [0x208, 4], [0x400, 128], [0x600, 128], [0x574, 12], [0x814, 4], [0xa00, 512], [0xb40, 32]]);
    const s = say(b);
    expect(s[2]).toContain('1 << 9 = 512-byte sectors');
    expect(s[5]).toContain('(0 + 1) << 9 = 0x200');
    expect(s[6]).toContain('(1 + 1) << 9 = 0x400');
    expect(s[7]).toContain('holds 2: the chain goes on in sector 2, (2 + 1) << 9 = 0x600');
    expect(s[8]).toContain('FFFFFFFE: the chain ends here. The directory is 2 sectors: 8 entries');
    expect(s[9]).toContain('576 bytes from sector 4');
    expect(s[10]).toContain('5 streams and 0 storages');
    expect(s[11]).toContain('size 32 bytes: under the 4,096-byte cutoff');
    expect(s[13]).toContain('(4 + 1) << 9 = 0xA00, 2 sectors');
    expect(s[14]).toContain('5 × 64 = 320 bytes into the mini stream');
    expect(s[14]).toContain('0xA00 + 0x140 = 0xB40');
    expect(s[14]).toContain('its 7 strings');
    same(b);
    expect(say(b).join(' ')).not.toContain('’’');
    expect(tour(b, 'tr')[14]!.say).toContain('0xA00 + 0x140 = 0xB40 konumunda');
  });

  test('big stream: past the cutoff, through the FAT chain to its last sector', () => {
    const b = load('presets/big-stream.msi');
    expect(at(b).slice(-4)).toEqual([[0x774, 12], [0x218, 4], [0xe00, 512], [0x1e00, 256]]);
    const s = say(b);
    expect(s.at(-4)).toContain('at least the 4,096-byte cutoff');
    expect(s.at(-3)).toContain('holds 7');
    expect(last(b)).toContain('The stream takes 9 sectors; the last, sector 14 at (14 + 1) << 9 = 0x1E00, holds the final 4352 − 8 × 512 = 256 bytes');
    same(b);
    // a chain longer than the stream needs: the reader stops at the size
    const long = b.slice();
    put32(long, 0x200 + 4 * 14, 15);
    put32(long, 0x200 + 4 * 15, 0xfffffffe);
    expect(last(long)).toContain('The stream takes 9 sectors; the last, sector 14');
    same(long);
  });

  test('version 4: 4096-byte sectors, one directory sector', () => {
    const b = load('presets/v4.msi');
    expect(at(b)).toEqual([...HEADER, [0x1000, 4096], [0x30, 4], [0x1004, 4], [0x2000, 128], [0x2200, 128], [0x2174, 12], [0x3014, 4], [0x4000, 4096], [0x4140, 32]]);
    expect(say(b)[7]).toContain('The directory is 1 sector: 32 entries');
    expect(last(b)).toContain('0x4000 + 0x140 = 0x4140');
    same(b);
  });

  test('a cut file says where the walk ends', () => {
    const b = load('sample.msi');
    expect(at(b.subarray(0, 4))).toEqual([[0, 4]]);
    expect(last(b.subarray(0, 4))).toContain('only 4 bytes');
    expect(last(b.subarray(0, 100))).toContain('The header is 512 bytes, but the file ends at 0x64');
    // the FAT sector is gone: no chain past the first directory sector, which is gone too
    expect(last(b.subarray(0, 0x300))).toContain('not all in the file, which ends at 0x300. There is no directory');
    expect(say(b.subarray(0, 0x300))[4]).toContain('That is not a sector inside the file, which ends at 0x300');
    // the second directory sector is cut
    expect(at(b.subarray(0, 0x700)).slice(7, 9)).toEqual([[0x204, 4], [0x400, 128]]);
    expect(say(b.subarray(0, 0x700))[7]).toContain('holds 2, but that sector at 0x600 is not all in the file');
    expect(last(b.subarray(0, 0x700))).toContain('Its child is entry 4, but the directory read here holds only 4 entries');
    expect(last(b.subarray(0, 8))).toContain('the file ends at 0x8');
    // the mini stream is cut
    expect(last(b.subarray(0, 0xb00))).toContain('but the file ends at 0xB00: the stream’s bytes are missing');
    expect(last(b.subarray(0, 0xa00))).toContain('no mini stream');
    const big = load('presets/big-stream.msi');
    expect(last(big.subarray(0, 0x1500))).toContain('needs 9 sectors of 512, but its chain gives only 4');
    for (let n = 0; n <= b.length; n += 37) if (n) same(b.subarray(0, n));
    for (let n = 0; n <= big.length; n += 97) if (n) same(big.subarray(0, n));
  });

  test('hostile values: loops, bad shift, no directory, no root child', () => {
    const b = load('sample.msi');
    const loop = b.slice();
    put32(loop, 0x208, 1);
    expect(say(loop)[8]).toContain('holds 1, a sector already in the chain: it loops');
    same(loop);
    const shift = b.slice();
    shift[30] = 10;
    expect(last(shift)).toContain('sector shift is 10');
    same(shift);
    const nodir = b.slice();
    put32(nodir, 0x30, 0xfffffffe);
    expect(last(nodir)).toContain('0xFFFFFFFE, not a sector number');
    same(nodir);
    const child = b.slice();
    put32(child, 0x44c, 0xffffffff);
    expect(last(child)).toContain('It has no child, so the package lists no streams');
    same(child);
    const notroot = b.slice();
    notroot[0x442] = 2;
    expect(last(notroot)).toContain('its type is 2');
    same(notroot);
    const sig = b.slice();
    sig[0] = 0;
    expect(at(sig)).toEqual([[0, 8]]);
    expect(last(sig)).toContain('not a compound file');
    const cut = b.slice();
    put32(cut, 0x578, 200); // the pool now needs 4 mini sectors, but its mini FAT entry ends the chain
    expect(say(cut)[12]).toContain('FFFFFFFE, but the stream needs 4 mini sectors of 64');
    expect(last(cut)).toContain('Read 64 bytes of 200 bytes');
    same(cut);
    // a stream the parser cannot map (here 1 << 31 mini sectors) must not cut the tour short
    const ms = b.slice();
    ms[32] = 31;
    expect(last(ms)).toContain('Mini sectors of 1 << 31 bytes do not fit in a 512-byte sector');
    same(ms);
    // a pool entry outside the root's tree, or marked unused, is not “found in the tree”
    const orphan = b.slice();
    put32(orphan, 0x580 + 72, 1);
    const unused = b.slice();
    unused[0x500 + 66] = 0;
    for (const c of [orphan, unused]) {
      expect(say(c).join(' ')).not.toContain('Find “!_StringPool”');
      expect(say(c)[11]).toContain('Follow entry 4, “!_Tables”');
      same(c);
    }
    const empty = b.slice();
    put32(empty, 0x474, 0xfffffffe);
    put32(empty, 0x478, 0);
    expect(say(empty)[9]).toContain('the mini stream for small streams, has size 0');
    expect(last(empty)).toContain('starts at 0xFFFFFFFE, not a sector');
    same(empty);
    const nofat = b.slice();
    put32(nofat, 0x2c, 0);
    expect(say(nofat)[3]).toContain('counts 0 FAT sectors, yet its DIFAT at 0x4C names 1 sector in the file; this reading uses it as the FAT');
    same(nofat);
    const many = b.slice();
    put32(many, 0x2c, 200);
    expect(say(many)[5]).toContain('The header counts 200, but only 1 are found in the file.');
    same(many);
    const free = b.slice();
    put32(free, 0x4c, 0xffffffff);
    put32(free, 0x50, 0);
    expect(say(free)[4]).toContain('names the one FAT sector: 0xFFFFFFFF. That is not a sector inside the file');
    same(free);
    const next = b.slice();
    put32(next, 0x814, 6);
    expect(say(next)[12]).toContain('holds 6, but one mini sector already holds the whole stream');
    same(next);
    const cutoff = b.slice();
    put32(cutoff, 0x38, 0);
    expect(say(cutoff).join(' ').split('The format requires a cutoff of 4,096.').length).toBe(2);
    same(cutoff);
    // a storage under the root: its streams are counted with their path
    const nest = b.slice();
    nest[0x480 + 66] = 1;
    put32(nest, 0x480 + 76, 6);
    nest.set([0x58, 0, 0, 0], 0x700);
    nest[0x700 + 64] = 4;
    nest[0x700 + 66] = 2;
    put32(nest, 0x700 + 68, 0xffffffff);
    put32(nest, 0x700 + 72, 0xffffffff);
    put32(nest, 0x700 + 76, 0xffffffff);
    put32(nest, 0x700 + 120, 10);
    expect(say(nest)[10]).toContain('Walking it, and any storage under it, finds 5 streams and 1 storage');
    expect(say(nest)[10]).toContain('“[5]SummaryInformation/X”');
    same(nest);
    // seeded byte flips never break the tour
    let x = 7;
    for (let i = 0; i < 300; i++) {
      const c = b.slice();
      for (let k = 0; k < 4; k++) {
        x = (x * 1103515245 + 12345) >>> 0;
        c[x % c.length] = x >>> 24;
      }
      same(c);
    }
  });
});
