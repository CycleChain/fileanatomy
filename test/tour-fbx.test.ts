import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { fbx } from '../src/formats/fbx';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync('samples/fbx/' + path));
/** Runs the FBX parser directly: a file cut before its version no longer matches FBX, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  fbx(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

const u32 = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24];
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const HEAD = [...chars('Kaydara FBX Binary  '), 0, 0x1a, 0, ...u32(7400)];
/** A 7400 node at `o`: props are raw property bytes; children get a 13-byte null record after them. */
function node(o: number, name: string, props: number[], kids: ((o: number) => number[])[] = []): number[] {
  const body = [...chars(name), ...props];
  let q = o + 13 + body.length;
  const sub: number[] = [];
  for (const k of kids) {
    const x = k(q);
    sub.push(...x);
    q += x.length;
  }
  if (kids.length) sub.push(...new Array(13).fill(0));
  const n = props.length ? 1 : 0;
  return [...u32(o + 13 + body.length + sub.length), ...u32(n), ...u32(props.length), name.length, ...body, ...sub];
}
const I = (x: number) => [0x49, ...u32(x)];
/** Top-level nodes from 27, the null record, and no footer. */
function file(...tops: ((o: number) => number[])[]) {
  const a = [...HEAD];
  for (const k of tops) a.push(...k(a.length));
  return new Uint8Array([...a, ...new Array(13).fill(0)]);
}

const SAMPLE = [[0, 23], [0x17, 4], [0x1b, 31], [0x3a, 34], [0x7a2, 19], [0x7b5, 21], [0x7ca, 25], [0x7e3, 28], [0x7ff, 20], [0x813, 49], [0x844, 27], [0x85f, 25], [0xcc2, 22], [0xcd8, 23], [0xdf4, 23], [0xe18, 24], [0xe30, 25], [0x2c1a, 20], [0x2c2e, 58], [0x2cc4, 54], [0x39c6, 24], [0x39de, 39], [0x3a60, 18], [0x3a72, 25], [0x3a98, 13], [0x3aa5, 167]];

describe('FBX read-order tour', () => {
  test('sample: magic, version, each top-level record by its end offset, the null record and the footer', () => {
    const b = load('sample.fbx');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual(SAMPLE);
    const s = says(b);
    expect(s[0]).toContain('00 1A 00. They mark a binary FBX file.');
    expect(s[1]).toContain('7400, FBX 7.4. Below 7500');
    expect(s[1]).toContain('3 × 4 + 1 = 13 bytes');
    expect(s[2]).toContain('at 0x1B: end offset 0x7A2, 0 properties in 0 bytes, name “FBXHeaderExtension”. 6 child records follow, closed by a null record at 0x795.');
    expect(s[3]).toContain('“FBXHeaderVersion” with 1 property: I · 1003.');
    expect(s[5]).toBe('Read its 1 property at 0x7B5: R · 16 bytes.');
    expect(s[14]).toContain('Only a null record follows, at 0xE0B: no children.');
    expect(s[18]).toContain('“Geometry” with 3 properties: L · 813029896, S · "Cube::Geometry", S · "Mesh".');
    expect(s[19]).toContain('“Vertices”, at 0x2CC4, is an array of 24 float64 values with encoding 1: 41 bytes of zlib data for 24 × 8 = 192 bytes of values.');
    expect(s[21]).toContain('“C” with 3 properties: S · "OO", L · 614474673, L · 0.');
    expect(s[22]).toContain('1 child record follows');
    expect(s[24]).toBe('At 0x3A98 the end offset is 0: this 13-byte null record ends the top-level list after 11 records.');
    expect(s[25]).toContain('167 bytes of footer remain; they end in the fixed 16-byte footer magic.');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[2]).toContain('Ardından 6 alt kayıt gelir; 0x795 konumundaki boş kayıt onları kapatır.');
    expect(tr[19]).toContain('24 × 8 = 192 byte değer için 41 byte zlib verisi');
    same(b);
  });

  test('camera and empty: the object records have no array to show', () => {
    for (const [f, n, obj] of [['presets/camera.fbx', 25, 0x3d67], ['presets/empty.fbx', 25, 0x23d4]] as const) {
      const b = load(f);
      expect(at(b).length).toBe(n);
      const s = says(b);
      expect(s[18]).toContain(`Its first child, at ${'0x' + obj.toString(16).toUpperCase()}: “NodeAttribute” with 3 properties`);
      expect(s.some((x) => x.includes('is an array of'))).toBe(false);
      same(b);
    }
  });

  test('7500: 64-bit record headers of 25 bytes and a 25-byte null record', () => {
    const b = load('presets/v7500.fbx');
    expect(at(b)).toEqual([[0, 23], [0x17, 4], [0x1b, 43], [0x46, 46], [0xe6, 39], [0x10d, 37], [0x17c, 32], [0x19c, 36], [0x1c0, 25], [0x1d9, 167]]);
    const s = says(b);
    expect(s[1]).toContain('From 7500 on, EndOffset, NumProperties and PropertyListLen are uint64, so a record header is 3 × 8 + 1 = 25 bytes');
    expect(s[6]).toContain('name “Objects”. It has no child records.');
    expect(s[8]).toContain('this 25-byte null record ends the top-level list after 4 records.');
    same(b);
  });

  test('cut files say where the walk stops', () => {
    const b = load('sample.fbx');
    expect(says(b.subarray(0, 20))).toEqual(['The file is only 20 bytes long: the 23-byte magic and the 4-byte version need 27, so there is no record to read.']);
    expect(at(b.subarray(0, 27)).at(-1)).toEqual([0x17, 4]);
    expect(says(b.subarray(0, 27)).at(-1)).toContain('right where the next record should start');
    expect(at(b.subarray(0, 0x20)).at(-1)).toEqual([0x1b, 5]);
    expect(says(b.subarray(0, 0x20)).at(-1)).toContain('needs 13 bytes, but only 5 bytes remain');
    expect(at(b.subarray(0, 0x800)).at(-1)).toEqual([0x7ff, 1]);
    expect(says(b.subarray(0, 0x800)).at(-1)).toContain('but only 1 byte remains');
    expect(at(b.subarray(0, 0x820)).at(-1)).toEqual([0x7ff, 20]);
    expect(says(b.subarray(0, 0x820)).at(-1)).toContain('“Creator”, end offset 0x844, past the end of the file at 0x820. Either the file is cut inside this record or the offset is damaged');
    const noFooter = b.subarray(0, 0x3aa5);
    expect(at(noFooter).at(-1)).toEqual([0x3a98, 13]);
    expect(says(noFooter).at(-1)).toContain('the footer, which ends in a fixed 16-byte magic, is missing.');
    expect(says(b.subarray(0, 0x3aa5 + 40)).at(-1)).toContain('40 bytes of footer remain, but they do not end in the fixed 16-byte footer magic');
    for (let n = 0; n <= b.length; n += 61) {
      const c = b.subarray(0, n);
      if (n) same(c);
      else expect(tour(c)).toEqual([]);
    }
  });

  test('hostile records: a bad end offset, an unknown type code, a long list summed up', () => {
    const back = file((o) => node(o, 'A', I(1)));
    back.set(u32(10), 27);
    expect(at(back).at(-1)).toEqual([27, 14]);
    expect(says(back).at(-1)).toContain('“A” at 0x1B gives end offset 0xA, not past its own start');
    same(back);

    const odd = file((o) => node(o, 'Q', [0x51, 1, 2, 3]));
    expect(says(odd)[3]).toBe('Read its 1 property at 0x29: type code 0x51 is not one the format defines.');
    same(odd);

    const kids = file((o) => node(o, 'P', [], [(q) => node(q, 'K', I(7))]));
    const bad = kids.slice();
    bad.set(u32(9999), 27 + 14);
    expect(says(kids)[2]).toContain('1 child record follows, closed by a null record at 0x3C.');
    expect(says(bad)[2]).toContain('0 child records follow, then the one at 0x29 gives an end offset outside its parent');
    same(bad);

    const long = file(...Array.from({ length: 60 }, (_, i) => (o: number) => node(o, 'N' + i, I(i))));
    const s = says(long);
    expect(at(long).slice(-2)).toEqual([[0x4e8, 16], [0x4fd, 13]]);
    expect(s.length).toBe(32);
    expect(s[30]).toBe('Walk the next 46 top-level records the same way, each from the end offset of the one before (N14, N15, N16, N17, N18, N19, …); the last, “N59” at 0x4E8, ends at 0x4FD.');
    expect(s[31]).toContain('ends the top-level list after 60 records');
    same(long);
  });

  test('64-bit header fields past 2^53 keep their real value', () => {
    const b = load('presets/v7500.fbx').slice();
    const v = new DataView(b.buffer);
    v.setBigUint64(0x1b + 8, 0xfffffffffffffff1n, true);
    v.setBigUint64(0x1b + 16, 0x7fffffffffffffffn, true);
    expect(says(b)[2]).toContain('18,446,744,073,709,551,601 properties in 9,223,372,036,854,775,807 bytes');
    v.setBigUint64(0x1b, 0xffffffffffffffffn, true);
    expect(says(b).at(-1)).toContain('end offset 0xFFFFFFFFFFFFFFFF, past the end of the file at 0x280');
    same(b);
  });

  test('exactly 50,000 children are not called more than 50,000', () => {
    // built in place: 50,000 spread nodes overflow the call stack
    const n = 50_000;
    const b = new Uint8Array(27 + 14 + n * 14 + 13 + 13);
    const v = new DataView(b.buffer);
    b.set(HEAD);
    v.setUint32(27, 27 + 14 + n * 14 + 13, true);
    b.set([1, 0x50], 39);
    for (let i = 0, q = 41; i < n; i++, q += 14) {
      v.setUint32(q, q + 14, true);
      b.set([1, 0x4b], q + 12);
    }
    expect(says(b)[2]).toContain('At least 50,000 child records follow; this walk counts no further.');
    same(b);
  });

  test('control bytes in a string value do not reach the sentence', () => {
    const b = file((o) => node(o, 'A', [0x53, ...u32(3), 0x61, 10, 0x62]));
    expect(says(b)[3]).toBe('Read its 1 property at 0x29: S · "a·b".');
    same(b);
  });

  test('mutated samples keep a sound tour', () => {
    for (const f of ['sample.fbx', 'presets/v7500.fbx']) for (const c of mutations(load(f), 150)) {
      const en = tour(c);
      expect(en.length).toBeLessThan(MAX_STEPS);
      expect(tour(c, 'tr').map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
    }
  });
});
