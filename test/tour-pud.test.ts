import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { pud } from '../src/formats/pud';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/pud/' + path));
/** Runs the PUD parser directly: a cut file may no longer match PUD, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  pud(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const section = (name: string, data: number[]) => [...chars(name.padEnd(4)), data.length & 255, (data.length >> 8) & 255, 0, 0, ...data];
const join = (...x: number[][]) => new Uint8Array(x.flat());
const TYPE = section('TYPE', [...chars('WAR2 MAP'), 0, 0, 10, 255, 1, 2, 3, 4]);
const PRESETS = ['sample.pud', 'presets/allow.pud', 'presets/expansion.pud'];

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

describe('PUD read-order tour', () => {
  test('sample: TYPE first, then section by section by the lengths, the map sizes against DIM, the first and last unit', () => {
    const b = load('sample.pud');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([
      [0, 8], [8, 16], [0x18, 10], [0x22, 40], [0x4a, 24], [0x62, 10], [0x6c, 12], [0x78, 24], [0x90, 40], [0xb8, 40], [0xe0, 40], [0x108, 24],
      [0x120, 2056], [0x928, 2056], [0x1130, 1032], [0x1538, 2056], [0x1d40, 8], [0x1d48, 8], [0x1d50, 8],
    ]);
    const s = say(b);
    expect(s[0]).toContain('the name TYPE and the 32-bit little-endian length 16');
    expect(s[1]).toContain('starts with “WAR2 MAP”');
    expect(s[1]).toContain('The ID tag at 0x14, 0x5D4C3B2A');
    expect(s[1]).toContain('The next section starts at 0x8 + 16 = 0x18.');
    expect(s[2]).toContain('Version 17, a Warcraft II map');
    expect(s[3]).toContain('“Synthetic 32x32 test map”');
    expect(s[4]).toContain('Player 1: human; player 2: computer; players 3-8: nobody.');
    expect(s[5]).toContain('Tileset 0, forest.');
    expect(s[6]).toContain('The map is 32 × 32 = 1,024 tiles');
    expect(s[7]).toContain('Player 1: human; player 2: orc; players 3-8: human.');
    expect(s[8]).toContain('player 1 starts with 2,000 gold');
    expect(s[12]).toContain('32 × 32 × 2 = 2,048 bytes, exactly the section length');
    expect(s[14]).toContain('32 × 32 × 1 = 1,024 bytes');
    expect(s[16]).toContain('16 / 8 = 2 unit records');
    expect(s[16]).toContain('It ends at 0x1D48 + 16 = 0x1D58, the end of the file.');
    expect(s[17]).toBe('Unit 1 at (4, 4): type 0x5E (human start location), owner player 1, value 0, passive.');
    expect(s[18]).toBe('Unit 2 at (26, 26): type 0x5C (gold mine), owner neutral, 4 × 2,500 = 10,000 gold.');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[6]).toContain('Harita 32 × 32 = 1.024 karo');
    expect(tr[18]).toContain('4 × 2.500 = 10.000 altın');
    same(b);
  });

  test('allow preset: ALOW is skipped by its length; expansion preset: ERAX, no OILM, units 2 and 3 summed up', () => {
    const a = load('presets/allow.pud');
    expect(at(a)).toHaveLength(19);
    expect(at(a)[7]).toEqual([0x78, 392]);
    expect(say(a)[7]).toContain('Skip its 384 bytes by the length. The next section starts at 0x80 + 384 = 0x200.');
    expect(say(a)[2]).toContain('Version 19, a Beyond the Dark Portal map');
    expect(say(a)[5]).toContain('Tileset 3, swamp.');
    expect(last(a)).toContain('Unit 2 at (6, 6): type 0x5F (orc start location), owner player 2');
    const x = load('presets/expansion.pud');
    expect(at(x)).toHaveLength(18);
    expect(say(x)[5]).toContain('Tileset 1, winter; game version 1.33 uses ERAX instead of ERA');
    expect(say(x).some((s) => s.includes('OILM'))).toBe(false);
    expect(at(x).slice(-3)).toEqual([[0x738, 8], [0x740, 8], [0x758, 8]]);
    expect(last(x)).toBe('Units 2 to 3 are read the same way. Unit 4 at (3, 3): type 0x3 (peon), owner player 1, value 1, active.');
    for (const b of [a, x]) same(b);
  });

  test('a cut file says where it stops', () => {
    const b = load('sample.pud');
    const head = b.slice(0, 5);
    expect(at(head)).toEqual([[0, 5]]);
    expect(last(head)).toContain('only 5 bytes long; it ends inside the first 8-byte section header');
    const map = b.slice(0, 0x500);
    expect(at(map).at(-1)).toEqual([0x120, 0x500 - 0x120]);
    expect(last(map)).toContain('It ends at 0x128 + 2,048 = 0x928, past the end of the file at 0x500');
    const hdr = b.slice(0, 0x1d44);
    expect(at(hdr).at(-1)).toEqual([0x1d40, 4]);
    expect(last(hdr)).toContain('The file ends at 0x1D44, inside the 8-byte header of the next section.');
    const one = b.slice(0, 0x1d52);
    expect(at(one).slice(-2)).toEqual([[0x1d40, 8], [0x1d48, 8]]);
    expect(say(one).at(-2)).toContain('past the end of the file at 0x1D52');
    const unitCut = load('presets/expansion.pud').slice(0, 0x75a);
    expect(last(unitCut)).toContain('Unit 2 is read the same way. Unit 3 at (8, 8): type 0x5D (oil patch), owner neutral, 2 × 2,500 = 5,000 oil.');
    expect(last(unitCut)).toContain('The file ends after 3 of the 4 records.');
    for (const x of [head, map, hdr, one, unitCut]) same(x);
  });

  test('not TYPE first, trailing bytes, odd sizes and a missing DIM are said', () => {
    expect(last(new Uint8Array(chars('VER \x02\0\0\0\x11\0')))).toContain('does not start with a TYPE section');
    const junk = join(TYPE, section('VER', [17, 0]), [0, 1, 2]);
    expect(at(junk).at(-1)).toEqual([34, 3]);
    expect(last(junk)).toContain('The 3 bytes at 0x22 do not start with a section name');
    const odd = join(TYPE, section('DIM', [4, 0, 2, 0]), section('MTXM', Array(10).fill(0)), section('UNIT', [9, 0, 0, 0, 3, 16, 7, 0, 1]));
    expect(say(odd)[2]).toContain('The map is 4 × 2 = 8 tiles');
    expect(say(odd)[3]).toContain('4 × 2 × 2 = 16 bytes, but the section length is 10.');
    expect(say(odd)[4]).toContain('9 / 8 = 1 unit record of 8 bytes: x, y, type, owner and value. 1 byte is left over.');
    expect(last(odd)).toBe('Unit 1 at (9, 0), outside the 4 × 2 map: type 0x3 (peon), owner player 1 (0x10), value 7.');
    const nodim = join(TYPE, section('SQM', [0, 0]), section('UNIT', []), section('ZZZZ', [1]));
    expect(say(nodim)[2]).toContain('No DIM section gives the map size, so the length 2 cannot be checked.');
    expect(say(nodim)[3]).toContain('No unit records.');
    expect(last(nodim)).toContain('A section this page does not know. Skip its 1 byte by the length.');
    const desc = join(TYPE, section('DESC', chars('hi')), section('VER', [5, 0]));
    expect(say(desc)[2]).toContain('The description is “hi”. The format gives DESC 32 bytes.');
    expect(last(desc)).toContain('Version 5; Warcraft II maps use 17 and Beyond the Dark Portal maps 19.');
    for (const b of [junk, odd, nodim, desc]) same(b);
  });

  test('many sections are summed up so the tour ends with the last one', () => {
    const b = join(TYPE, ...Array.from({ length: 100 }, () => section('AIPL', [])), section('UNIT', [1, 0, 1, 0, 2, 0, 1, 0]));
    const s = say(b);
    expect(s.length).toBe(32);
    expect(last(b)).toContain('72 more sections follow, read the same way; the last one is UNIT at 0x338.');
    expect(at(b).at(-1)).toEqual([0x338, 8]);
    same(b);
  });

  test('regressions: step budget, 31 sections, a cut name, an empty or cut TYPE, a second DIM, an owner past 15', () => {
    const units = join(TYPE, ...Array.from({ length: 35 }, () => section('UNIT', [1, 0, 1, 0, 2, 0, 1, 0, 2, 0, 2, 0, 3, 0, 0, 0])));
    expect(tour(units).length).toBeLessThan(MAX_STEPS);
    expect(last(units)).toContain('more sections follow, read the same way; the last one is UNIT at 0x348.');
    const one = join(TYPE, ...Array.from({ length: 30 }, () => section('AIPL', [])));
    expect(say(one).join(' ')).not.toContain('1 more sections');
    expect(last(one)).toContain('AIPL at 0x100, 0 bytes.');
    expect(last(new Uint8Array(chars('TYP')))).toContain('only 3 bytes long; it ends inside the first 8-byte section header');
    expect(last(join(TYPE, chars('VE')))).toBe('The file ends at 0x1A, inside the 8-byte header of the next section.');
    const empty = join(section('TYPE', []), section('VER', [17, 0]));
    expect(at(empty)).toEqual([[0, 8], [8, 10]]);
    expect(say(empty)[0]).toContain('but the section holds only 0 bytes. The next section starts at 0x8 + 0 = 0x8.');
    const cut = load('sample.pud').slice(0, 8);
    expect(at(cut)).toEqual([[0, 8]]);
    expect(last(cut)).toContain('but the file ends first. It ends at 0x8 + 16 = 0x18, past the end of the file at 0x8');
    const dims = join(TYPE, section('DIM', [4, 0, 4, 0]), section('DIM', [8, 0, 8, 0]));
    expect(last(dims)).toContain('The map is 8 × 8 = 64 tiles; each tile map needs one entry per tile. An earlier DIM gave 4 × 4');
    expect(last(join(TYPE, section('UNIT', [1, 0, 1, 0, 2, 16, 1, 0])))).toContain('owner player 1 (0x10)');
    for (const b of [units, one, empty, cut, dims]) same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x140 ? 1 : 13) same(whole.slice(0, n));
    }
  });

  test('hostile lengths do not throw or run long', () => {
    for (const p of PRESETS) {
      for (const o of [4, 0x1c, 0x26, 0x4e, 0x70, 0x124]) {
        const b = load(p);
        put32(b, o, 0xffffffff);
        same(b);
      }
    }
    const big = new Uint8Array((4 << 20) + 24);
    big.set(TYPE);
    const start = performance.now();
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('oil wells hold resources, tilesets 4 to 255 are forest and races from 3 on are neutral', () => {
    const b = join([...TYPE], section('ERA', [9, 0]), section('SIDE', [0, 7, ...new Array(14).fill(0)]), section('UNIT', [1, 0, 1, 0, 0x56, 0, 1, 0]));
    const s = say(b).join('\n');
    expect(s).toContain('Tileset 9, forest.');
    expect(s).toContain('player 2: neutral');
    expect(s).toContain('type 0x56, owner player 1, 1 × 2,500 = 2,500 oil.');
    same(b);
  });
});
