import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { dune2pak } from '../src/formats/dune2pak';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/dune2pak/' + path));
/** Runs the PAK parser directly: a cut archive no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  dune2pak(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.pak', 'presets/single.pak', 'presets/sizeend.pak'];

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity|= -/);
  }
}

/** A PAK from (offset, name) entries, an end offset, then `data` bytes. */
function pak(ents: [number, string][], end: number | null, data: number[]) {
  const parts: number[] = [];
  for (const [o, n] of ents) parts.push(o & 255, (o >> 8) & 255, (o >> 16) & 255, o >>> 24, ...Array.from(n, (c) => c.charCodeAt(0)), 0);
  if (end !== null) parts.push(end & 255, (end >> 8) & 255, (end >> 16) & 255, end >>> 24);
  return new Uint8Array([...parts, ...data]);
}

describe('Dune II PAK read-order tour', () => {
  test('sample: entry by entry, each offset closing the file before it, the 0 end, then the files', () => {
    const b = load('sample.pak');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 13], [0xd, 15], [0x1c, 16], [0x2c, 4], [0x30, 49], [0x61, 39], [0x88, 48]]);
    const s = say(b);
    expect(s[0]).toContain('read the offset, 0x30, then the name up to its 0 byte at 0xC: TEST.VOC');
    expect(s[0]).toContain('this first offset should also be the table’s length');
    expect(s[1]).toContain('This offset ends file 1, TEST.VOC: 0x61 − 0x30 = 49 bytes');
    expect(s[2]).toContain('This offset ends file 2, README.TXT: 0x88 − 0x61 = 39 bytes');
    expect(s[3]).toBe('Read the offset at 0x2C: 0, which ends the table at 0x2C + 4 = 0x30, where the first file starts, as the first offset said.');
    expect(s[4]).toContain('Follow entry 1, TEST.VOC, to 0x30: its 49 bytes run up to 0x61');
    expect(s[5]).toContain('File 2, README.TXT, comes next, from 0x61 up to 0x88');
    expect(s[6]).toBe('The last file, PALETTE.PAL, runs from 0x88 to the end of the archive: 0xB8 − 0x88 = 48 bytes.');
    expect(say(b.slice()).join(' ')).not.toContain('8.3');
    expect(tour(b, 'tr')[1]!.say).toContain('Bu ofset 1. dosyayı (TEST.VOC) bitirir: 0x61 − 0x30 = 49 byte');
    same(b);
  });

  test('one file: it runs to the end of the archive', () => {
    const b = load('presets/single.pak');
    expect(at(b)).toEqual([[0, 14], [0xe, 4], [0x12, 28]]);
    expect(last(b)).toContain('It is the only file, so it runs to the end of the archive: 0x2E − 0x12 = 28 bytes');
    same(b);
  });

  test('a table ended by the archive size: that offset also ends the last file', () => {
    const b = load('presets/sizeend.pak');
    expect(at(b)).toEqual([[0, 13], [0xd, 13], [0x1a, 4], [0x1e, 32], [0x3e, 8]]);
    const s = say(b);
    expect(s[2]).toContain('Read the offset at 0x1A: 0x46, the size of the archive. It sits right before the first file, which starts at 0x1E');
    expect(s[2]).toContain('It also ends file 2, ZERO.BIN: 0x46 − 0x3E = 8 bytes');
    expect(last(b)).toContain('0x46 − 0x3E = 8 bytes');
    same(b);
  });

  test('cuts: inside a name, before the end offset, inside it, and inside the data', () => {
    const b = load('sample.pak');
    expect(last(b.slice(0, 2))).toContain('only 2 bytes long');
    const name = b.slice(0, 0x20);
    expect(at(name).at(-1)).toEqual([0x1c, 4]);
    expect(last(name)).toContain('the file ends at 0x20 before a 0 byte ends its name');
    const noEnd = b.slice(0, 0x2c);
    expect(at(noEnd).at(-1)).toEqual([0x1c, 16]);
    expect(last(noEnd)).toContain('right after entry 3: the offset that ends the table is missing');
    const half = b.slice(0, 0x2e);
    expect(at(half).at(-1)).toEqual([0x2c, 2]);
    expect(last(half)).toContain('Only 2 bytes of the next 4-byte offset at 0x2C are here');
    const data = b.slice(0, 0x50);
    expect(at(data).slice(4)).toEqual([[0x30, 32], [0x1c, 4]]);
    expect(say(data)[4]).toContain('The archive ends at 0x50, so only 32 bytes of them are here');
    expect(last(data)).toContain('points to 0x88: that is past the end of the archive at 0x50');
    expect(last(data)).toContain('Of the 3 offsets, 2 point past the end of the archive');
    for (const x of [name, noEnd, half, data]) same(x);
  });

  test('an empty table, a gap after the table, and a table that runs into the first file', () => {
    const empty = new Uint8Array(4);
    expect(last(empty)).toContain('it is 0, which ends the table at once');
    const gap = load('sample.pak');
    put32(gap, 0, 0x31);
    expect(say(gap)[3]).toContain('The first offset, 0x31, does not point there: no entry points to the 1 byte from 0x30 up to 0x31');
    const run = pak([[10, 'A.B'], [12, 'C']], null, [1, 2, 3, 4, 5, 6]);
    expect(at(run).slice(2)).toEqual([[0, 4], [10, 2], [12, 8]]);
    expect(say(run)[2]).toContain('After entry 2 the table has reached 0xE, past 0xA, where the first offset says the first file starts');
    expect(say(run)[3]).toContain('That offset lies inside the table');
    for (const x of [empty, gap, run]) same(x);
  });

  test('offsets past the end, going down, and names that are not 8.3', () => {
    const b = load('sample.pak');
    put32(b, 0xd, 0xffffffff);
    b[0x1c + 4] = 0x20;
    const s = say(b);
    expect(s[1]).toContain('That is past the end of the archive at 0xB8');
    expect(s[2]).toContain('It is lower than file 2’s offset, 0xFFFFFFFF, so file 2 has no size');
    expect(s[2]).toContain('not in DOS 8.3 form');
    expect(last(b)).toContain('1 point past the end of the archive. 1 offset is lower than the one before');
    const down = load('sample.pak');
    put32(down, 0xd, 0x20);
    expect(say(down)[4]).toContain('The next offset, 0x20, is lower, so where the file ends is not known');
    expect(say(down)[4]).not.toContain('0x20 − 0x30');
    for (const x of [b, down]) same(x);
  });

  test('a long table is summed up and still ends with the last entry and the last file', () => {
    const n = 30;
    const tableEnd = 4 * n + 6 * n + 4;
    const b = pak(Array.from({ length: n }, (_, i) => [tableEnd + i * 2, `F${String(i).padStart(2, '0')}.X`] as [number, string]), 0, Array(n * 2).fill(7));
    const s = say(b);
    expect(s.length).toBe(12 + 2 + 4);
    expect(s[12]).toContain('Entries 13 to 29 follow in the same layout');
    expect(s[13]).toContain('Entry 30 at');
    expect(s[13]).toContain(`This offset ends file 29, F28.X: ${'0x' + (tableEnd + 58).toString(16).toUpperCase()}`);
    expect(s[16]).toContain('Files 2 to 29 come next');
    expect(last(b)).toContain('The last file, F29.X');
    same(b);
  });

  test('a last offset past the end is not called the start of the last file', () => {
    const b = pak([[0x1f, 'A.BC'], [0x27, 'B.BC'], [0x1000, 'C.BC']], 0, Array(32).fill(9));
    expect(at(b).slice(4)).toEqual([[0x1f, 8], [0x12, 4]]);
    expect(say(b).join(' ')).not.toContain('where the last file starts');
    same(b);
  });

  test('bytes after the table are unreferenced only up to the lowest offset any entry gives', () => {
    const b = pak([[0x1e, 'A.BC'], [0x18, 'B.BC']], 0, Array(16).fill(9));
    expect(say(b)[2]).toContain('The first offset, 0x1E, does not point there: no entry points to the 2 bytes from 0x16 up to 0x18.');
    expect(tour(b, 'tr')[2]!.say).toContain('0x16 konumundan 0x18 konumuna kadarki 2 byte’ı hiçbir girdi göstermiyor');
    same(b);
  });

  test('a table that reaches the first offset exactly is not said to pass it', () => {
    const b = pak([[0x8, 'A.BC'], [0x9, 'B']], null, Array(8).fill(9));
    put32(b, 0, 0xf);
    expect(say(b)[2]).toBe('After entry 2 the table has reached 0xF, where the first offset says the first file starts, with no offset of 0 to end it, so the table stops at these 2 entries.');
    const one = pak([[5, 'A.BC']], null, Array(8).fill(9));
    expect(say(one)[1]).toContain('so the table stops at this entry');
    for (const x of [b, one]) same(x);
  });

  test('a name with no 0 byte in 256 bytes stops the table', () => {
    const b = new Uint8Array(300).fill(0x41);
    put32(b, 0, 0x100);
    expect(last(b)).toContain('no 0 byte ends its name within 256 bytes');
    same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('a huge table does not run long', () => {
    const b = new Uint8Array(4 << 20);
    for (let p = 0; p + 6 <= b.length; p += 6) b.set([1, 0, 0, 0, 0x41, 0], p);
    put32(b, 0, 0xffffffff);
    const start = performance.now();
    same(b);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
