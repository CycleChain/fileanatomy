import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { wad } from '../src/formats/wad';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/wad/' + path));
/** Runs the WAD parser directly: a cut file no longer matches WAD, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  wad(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.wad', 'presets/dir-first.wad', 'presets/iwad-playpal.wad', 'presets/sprites.wad'];
const HEADER = [[0, 4], [4, 4], [8, 4]];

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

describe('WAD read-order tour', () => {
  test('sample: header, the directory at the end, each entry, then MAP01 in load order, then the file check', () => {
    const b = load('sample.wad');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    const entries = [0xfa, 0x10a, 0x11a, 0x12a, 0x13a, 0x14a].map((p) => [p, 16]);
    expect(at(b)).toEqual([...HEADER, [0xfa, 96], ...entries, [0xfa, 96], [0xd0, 4], [0xe0, 26], [0x58, 30], [0x20, 14], [0xc, 10], [0xe0, 26]]);
    const s = say(b);
    expect(s[0]).toContain('“PWAD”');
    expect(s[1]).toContain('6 × 16 = 96 bytes');
    expect(s[2]).toContain('0xFA + 96 = 0x15A, the end of the file');
    expect(s[4]).toContain('MAP01, size 0: a map marker');
    expect(s[5]).toContain('THINGS: 20 bytes at 0xC, up to 0x20.');
    expect(s[10]).toContain('Missing here: SEGS, SSECTORS, NODES, REJECT, BLOCKMAP');
    expect(s[10]).not.toContain('not in that order');
    expect(s[10]).toContain('Some are not at their position, so a reader that counts positions from the marker would miss them');
    expect(s[11]).toContain('Read VERTEXES at 0xD0 before the lines');
    expect(s[11]).toContain('16 / 4 = 4 vertices. The first is (0, 0)');
    expect(s[12]).toContain('26 / 26 = 1 sector. The first has floor 0, ceiling 128, flats FLOOR01 and CEIL01, light 160');
    expect(s[13]).toContain('middle WALL01, and faces sector 0 (of the 1 in SECTORS)');
    expect(s[14]).toContain('from vertex 0 to 1 (of the 4 in VERTEXES), with right sidedef 0 and left none');
    expect(s[15]).toContain('type 1 (player 1 start) at (64, 64), facing 90°');
    expect(s[16]).toContain('ends last is SECTORS, at 0xFA');
    expect(s[16]).toContain('No lump runs past the end');
    expect(tour(b, 'tr')[13]!.say).toContain('0 numaralı sektöre bakıyor (SECTORS içindeki 1 taneden)');
    same(b);
  });

  test('dir-first: the directory right after the header, the lumps after it', () => {
    const b = load('presets/dir-first.wad');
    expect(at(b).slice(0, 5)).toEqual([...HEADER, [0xc, 96], [0xc, 16]]);
    expect(at(b).slice(-6)).toEqual([[0x130, 4], [0x140, 26], [0xb8, 30], [0x80, 14], [0x6c, 10], [0x140, 26]]);
    expect(say(b)[2]).toContain('right after the header, so here the directory comes before the lumps');
    same(b);
  });

  test('IWAD with PLAYPAL: the first colour of the first palette', () => {
    const b = load('presets/iwad-playpal.wad');
    expect(at(b)).toEqual([...HEADER, [0x30c, 16], [0x30c, 16], [0xc, 3], [0xc, 768]]);
    const s = say(b);
    expect(s[0]).toContain('“IWAD”');
    expect(s[3]).toContain('1 entry × 16 bytes');
    expect(s[5]).toContain('768 / 768 = 1. The first colour of the first palette is #204060 (32, 64, 96)');
    same(b);
  });

  test('sprites: markers around one lump, read as a sprite', () => {
    const b = load('presets/sprites.wad');
    expect(at(b)).toEqual([...HEADER, [0x1c, 48], [0x1c, 16], [0x2c, 16], [0x3c, 16], [0xc, 16], [0xc, 16]]);
    const s = say(b);
    expect(s[4]).toContain('S_START, size 0: a marker that opens the sprite namespace');
    expect(s[6]).toContain('S_END, size 0: a marker that closes the sprite namespace');
    expect(s[7]).toContain('It comes after S_START');
    same(b);
  });

  test('cut files: inside the header, before the directory, inside the directory', () => {
    const b = load('sample.wad');
    expect(at(b.slice(0, 2))).toEqual([[0, 2]]);
    expect(at(b.slice(0, 6))).toEqual([[0, 4], [4, 2]]);
    expect(say(b.slice(0, 10))[2]).toContain('needs 4 bytes, but only 2 bytes are left');
    expect(say(b.slice(0, 0x50))[2]).toContain('past the end of the file at 0x50');
    expect(at(b.slice(0, 0x50))).toEqual(HEADER);
    const d = b.slice(0, 0x110);
    expect(at(d)).toEqual([...HEADER, [0xfa, 22], [0xfa, 16], [0xfa, 16]]);
    expect(say(d)[3]).toContain('Only 1 fit before the end of the file at 0x110');
    for (let n = 1; n <= b.length; n++) same(b.slice(0, n));
    const p = load('presets/iwad-playpal.wad');
    for (let n = 1; n <= p.length; n++) same(p.slice(0, n));
  });

  test('damaged: a lump past the end, overlapping lumps, trailing bytes', () => {
    const b = load('sample.wad');
    put32(b, 0x13a + 4, 0x1000); // VERTEXES size
    put32(b, 0x14a, 0x10); // SECTORS moved onto THINGS
    const s = say(b);
    expect(s[8]).toContain('4,096 bytes at 0xD0, up to 0x10D0. The file ends at 0x15A, so only 138 bytes of it are there. It overlaps the directory.');
    expect(s[9]).toContain('It shares bytes with entry 2, THINGS.');
    expect(s.at(-1)).toContain('1 lump runs past the end of the file. Lumps, the header and the directory overlap in 3 places.');
    same(b);
    const g = new Uint8Array(366);
    g.set(load('sample.wad'));
    expect(at(g).at(-1)).toEqual([0x15a, 20]);
    expect(say(g).at(-1)).toContain('The last 20 bytes, from 0x15A, belong to no lump');
    same(g);
  });

  test('hostile counts: a long directory is summarised and ends with its last entry', () => {
    const n = 30_000;
    const b = new Uint8Array(12 + n * 16);
    b.set([0x50, 0x57, 0x41, 0x44]);
    put32(b, 4, n);
    put32(b, 8, 12);
    put32(b, 12 + (n - 1) * 16 + 4, 0xffffffff);
    const st = at(b);
    expect(st.length).toBe(3 + 1 + 12 + 2);
    expect(st[16]).toEqual([12 + 12 * 16, (n - 13) * 16]);
    expect(st[17]).toEqual([12 + (n - 1) * 16, 16]);
    expect(say(b)[16]).toContain('of the first 19,988, 19,988 are markers');
    expect(say(b)[17]).toContain('the last');
    same(b);
    const z = load('sample.wad');
    put32(z, 4, 0);
    expect(say(z)[2]).toContain('With 0 lumps the directory is empty');
    put32(z, 4, 6);
    put32(z, 8, 4);
    expect(say(z)[2]).toContain('points into the 12-byte header');
    same(z);
  });

  test('regressions: counts from the bytes there, short PLAYPAL, empty names, no one-entry summary', () => {
    const b = load('sample.wad');
    put32(b, 0x14a, 0x1000); // SECTORS starts past the end
    put32(b, 0x13a + 4, 0x1000); // VERTEXES runs past the end, over the directory
    const s = say(b);
    expect(s.find((x) => x.startsWith('Read SIDEDEFS'))).toContain('faces sector 0, but SECTORS has only 0: the reference is broken');
    expect(s[8]).not.toContain('shares bytes');
    expect(s.find((x) => x.startsWith('Read VERTEXES'))).toContain('4,096 / 4 = 1,024 vertices. The first is (0, 0). The file ends at 0x15A: only 34 of them are there.');
    same(b);
    const e = load('sample.wad');
    e.fill(0, 0xe0 + 4, 0xe0 + 20); // SECTORS flats with no name
    expect(say(e)[12]).toContain('flats (empty) and (empty)');
    same(e);
    const p = load('presets/iwad-playpal.wad');
    put32(p, 0x30c + 4, 2);
    expect(at(p)[5]).toEqual([0xc, 2]);
    expect(say(p)[5]).toContain('2 / 768 = 0. 2 bytes are left over. That is less than one 3-byte colour.');
    same(p);
    const n = 14;
    const d = new Uint8Array(12 + n * 16);
    d.set([0x50, 0x57, 0x41, 0x44]);
    put32(d, 4, n);
    put32(d, 8, 12);
    expect(at(d).slice(4)).toEqual(Array.from({ length: n }, (_, i) => [12 + i * 16, 16]));
    same(d);
  });

  test('every preset: EN and TR name the same bytes', () => {
    for (const p of PRESETS) same(load(p));
  });
});
