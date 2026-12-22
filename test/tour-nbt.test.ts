import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { nbt } from '../src/formats/nbt';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/nbt/' + path));
/** Runs the NBT parser directly: a cut file may no longer match NBT, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  nbt(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const PRESETS = ['sample.nbt', 'presets/nested.nbt', 'presets/empty.nbt', 'presets/bedrock.mcstructure', 'presets/bedrock-level.dat'];

const u16 = (x: number) => [(x >> 8) & 255, x & 255];
const i32 = (x: number) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const name = (s: string) => [...u16(s.length), ...Array.from(s, (c) => c.charCodeAt(0))];
/** A root compound named `n` holding `body`, closed by its TAG_End. */
const root = (body: number[], n = '') => new Uint8Array([10, ...name(n), ...body, 0]);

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
    // a float tag may hold NaN or Infinity, so only broken values are rejected
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|\[object/);
  }
}

describe('NBT read-order tour', () => {
  test('sample: the root, Data tag by tag, each list header and its elements, the closing TAG_End bytes', () => {
    const b = load('sample.nbt');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([
      [0, 3], [3, 7], [0xa, 25], [0x23, 14], [0x31, 12], [0x3d, 15], [0x4c, 15], [0x5b, 17], [0x6c, 21],
      [0x81, 16], [0x91, 27], [0xac, 28], [0xc8, 11], [0xd3, 8], [0xe3, 8], [0xeb, 12], [0xf7, 9], [0x100, 6],
      [0x106, 17], [0x117, 8], [0x11f, 20], [0x133, 1], [0x134, 1], [0x135, 1],
    ]);
    const s = say(b);
    expect(s[0]).toBe('Read the root tag at 0x0: type 10, TAG_Compound, name length 0, no name; its tags follow at 0x3, up to a TAG_End byte.');
    expect(s[2]).toContain('name “LevelName”; length 11, then the text: “hello world”');
    expect(s[3]).toContain('TAG_Int, name “version”; value (4 bytes): 19133');
    expect(s[7]).toContain('value (4 bytes): 90.5');
    expect(s[10]).toContain('count 4: 4 × 4 = 16 bytes of values, up to 0xAC. The first is 305419896');
    expect(s[11]).toContain('The first is 1234567890123');
    expect(s[12]).toContain('element type 6, TAG_Double, and count 3. Elements carry no type byte or name: 3 × 8 = 24 bytes of bare values follow');
    expect(s[14]).toBe('The last element, Data.Pos[2], is at 0xD3 + 2 × 8 = 0xE3: -12.25.');
    expect(s[16]).toContain('“anatomy”');
    expect(s[17]).toBe('Element Data.Tags[1] is read the same way, from 0x100 up to 0x106.');
    expect(s[21]).toBe('Read the TAG_End at 0x133: it closes Data.Inventory[0] after 2 tags.');
    expect(s[22]).toContain('closes Data after 13 tags');
    expect(s[23]).toContain('holds 1 tag directly; 16 named tags and 6 list elements in all, and the file ends here');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[22]).toBe('0x134 konumundaki TAG_End’i oku: Data compound’unu 13 etiketten sonra kapatır.');
    same(b);
  });

  test('nested preset: list headers down three levels, the int elements, the summarised sibling, the empty TAG_End list', () => {
    const b = load('presets/nested.nbt');
    expect(at(b)).toEqual([[0, 7], [7, 12], [0x13, 5], [0x18, 5], [0x1d, 5], [0x22, 4], [0x26, 4], [0x2a, 9], [0x33, 12], [0x3f, 1]]);
    const s = say(b);
    expect(s[0]).toContain('name “nest”');
    expect(s[3]).toBe('Read element nest.deep[0][0] at 0x18, a TAG_List; element type 9, TAG_List, and count 2.');
    expect(s[7]).toBe('Element nest.deep[0][0][1] is read the same way, from 0x2A up to 0x33.');
    expect(s[8]).toContain('element type 0, TAG_End, and count 0: the list is empty');
    expect(s[9]).toContain('2 named tags and 7 list elements');
    same(b);
  });

  test('Bedrock level.dat: the 8-byte header, then the tree', () => {
    const b = load('presets/bedrock-level.dat');
    expect(at(b).slice(0, 3)).toEqual([[0, 8], [8, 3], [0xb, 27]]);
    expect(say(b)[0]).toContain('version 10, then the size of the NBT data, 177 bytes, so it runs from 0x8 to 0x8 + 177 = 0xB9');
    expect(last(b)).toContain('8 named tags and 5 list elements in all, and the file ends here');
    same(b);
  });

  test('empty preset: the root and its TAG_End', () => {
    const b = load('presets/empty.nbt');
    expect(at(b)).toEqual([[0, 3], [3, 1]]);
    expect(last(b)).toBe('Read the TAG_End at 0x3: it closes the root compound, which is empty, and the file ends here.');
    same(b);
  });

  test('a cut file says where it ends and how many TAG_End bytes are missing', () => {
    const b = load('sample.nbt');
    // inside LevelName’s text
    expect(at(b.slice(0, 0x1a)).at(-1)).toEqual([0xa, 0x10]);
    expect(last(b.slice(0, 0x1a))).toBe('The file ends at 0x1A, inside the tag that starts at 0xA: it is cut short. 2 TAG_End bytes are missing for the compounds still open.');
    // inside the second Tags string
    expect(at(b.slice(0, 0x103)).at(-1)).toEqual([0x100, 3]);
    expect(last(b.slice(0, 0x103))).toContain('inside element Data.Tags[1] that starts at 0x100');
    // right after Inventory[0]’s TAG_End
    expect(at(b.slice(0, 0x134)).at(-1)).toEqual([0x133, 1]);
    expect(last(b.slice(0, 0x134))).toBe('The file ends at 0x134, where the next tag or a TAG_End should start. 2 TAG_End bytes are missing for the compounds still open.');
    // right after a list element: the next element, not a tag, should start there
    expect(at(b.slice(0, 0x100)).at(-1)).toEqual([0xff, 1]);
    expect(last(b.slice(0, 0x100))).toBe('The file ends at 0x100, where element Data.Tags[1] should start. 2 TAG_End bytes are missing for the compounds still open.');
    expect(tour(b.slice(0, 0x100), 'tr').at(-1)!.say).toBe('Dosya, Data.Tags[1] öğesinin başlaması gereken 0x100 konumunda bitiyor. Açık kalan compound’lar için 2 TAG_End byte’ı eksik.');
    // one open compound is named in the singular
    expect(last(b.slice(0, 0x135))).toBe('The file ends at 0x135, where the next tag or a TAG_End should start. 1 TAG_End byte is missing for the compound still open.');
    expect(tour(b.slice(0, 0x135), 'tr').at(-1)!.say).toContain('Açık kalan compound için 1 TAG_End byte’ı eksik.');
    // inside the root header
    expect(last(b.slice(0, 2))).toContain('inside the tag that starts at 0x0');
    expect(say(b.slice(0, 0x1a))[0]).toContain('root tag');
    expect(tour(b.slice(0, 0x1a), 'tr').at(-1)!.say).toBe('Dosya 0x1A konumunda, 0xA konumunda başlayan etiketin içinde bitiyor: kesik kalmış. Açık kalan compound’lar için 2 TAG_End byte’ı eksik.');
    const n = load('presets/nested.nbt');
    expect(last(n.slice(0, 0x2c))).toContain('inside element nest.deep[0][0][1] that starts at 0x2A');
  });

  test('trailing bytes after the root are named last', () => {
    const b = new Uint8Array([...load('presets/empty.nbt'), 1, 2, 3]);
    expect(at(b)).toEqual([[0, 3], [3, 1], [4, 3]]);
    expect(say(b)[1]).not.toContain('file ends here');
    expect(last(b)).toContain('Read the 3 bytes from 0x4 to the end');
    same(b);
  });

  test('odd counts and types: negative, zero, a TAG_End list with elements, unknown types', () => {
    const neg = root([7, ...name('a'), ...i32(-1), 9, ...name('l'), 3, ...i32(-2), 11, ...name('z'), ...i32(0)]);
    const s = say(neg);
    expect(s[1]).toContain('count -1 is negative');
    expect(s[2]).toContain('A negative count names no elements, so the list is read as empty');
    expect(s.join(' ')).not.toContain('not allow');
    expect(s[3]).toContain('count 0, no values');
    same(neg);
    const endList = root([9, ...name('e'), 0, ...i32(5), 1, ...name('b'), 7]);
    expect(say(endList)[1]).toContain('A list of TAG_End can hold no elements, so the walk reads none and goes on at 0xC');
    expect(say(endList)[2]).toContain('value (1 byte): 7');
    same(endList);
    const badTag = root([13, 0, 0]);
    expect(at(badTag)).toEqual([[0, 3], [3, 1]]);
    expect(last(badTag)).toContain('type 13 is not a tag type (0 to 12)');
    same(badTag);
    const badEl = root([9, ...name('q'), 20, ...i32(3), 1, 2, 3]);
    expect(at(badEl).at(-1)).toEqual([3, 9]);
    expect(last(badEl)).toContain('element type 20, and count 3. That is not a tag type');
    same(badEl);
  });

  test('long files keep the steps short: the budget, a skip summary and the real end', () => {
    const body: number[] = [];
    for (let i = 0; i < 200; i++) body.push(3, ...name('t' + i), ...i32(i));
    const b = root(body);
    const s = tour(b);
    expect(s.length).toBe(38);
    expect(s[35]!.say).toContain('name “t34”');
    expect(s[36]!.say).toContain('From 0x' + s[36]!.o.toString(16).toUpperCase() + ' to 0x' + (b.length - 1).toString(16).toUpperCase());
    expect(s[37]!.say).toContain('200 named tags');
    same(b);
    // a list of many compounds: element [0] is walked, the rest summarised in one step
    const els: number[] = [];
    for (let i = 0; i < 1000; i++) els.push(1, ...name('x'), i & 127, 0);
    const list = root([9, ...name('L'), 10, ...i32(1000), ...els]);
    const ls = say(list);
    expect(ls[2]).toContain('name “x”; value (1 byte): 0');
    expect(ls[3]).toContain('closes L[0] after 1 tag');
    expect(ls[4]).toContain('The other 999 elements of L are read the same way');
    expect(ls[5]).toContain('1001 named tags and 1000 list elements');
    same(list);
  });

  test('deep nesting stops at the 512-level limit', () => {
    const deep: number[] = [9, ...name('d'), 9, ...i32(1)];
    for (let i = 0; i < 600; i++) deep.push(9, ...i32(1));
    const b = root(deep);
    expect(last(b)).toContain('Nesting passes 512 levels');
    same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('hostile counts do not throw or run long', () => {
    const b = load('sample.nbt');
    const start = performance.now();
    for (const o of [0x89, 0x98, 0xb4, 0xcf, 0xf3, 0x113]) {
      const x = b.slice();
      x.set([0x7f, 0xff, 0xff, 0xff], o);
      same(x);
    }
    const big = root([7, ...name('a'), ...i32(4 << 20), ...new Array(4 << 20).fill(0)]);
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
