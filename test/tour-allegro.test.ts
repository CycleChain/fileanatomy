import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { allegro } from '../src/formats/allegro';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/allegro/' + path));
/** Runs the Allegro parser directly: a cut file may no longer match, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  allegro(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const PRESETS = ['sample.dat', 'presets/nested.dat', 'presets/packed.dat', 'presets/props.dat'];
const HEAD = [[0, 4], [4, 4], [8, 4]];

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

const be = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** One object: its NAME property (when given), type, sizes and data. */
const obj = (name: string, type: string, data: number[], raw = data.length) => [...(name ? [...ascii('propNAME'), ...be(name.length), ...ascii(name)] : []), ...ascii(type), ...be(data.length), ...be(raw), ...data];
const dat = (count: number, ...objs: number[][]) => new Uint8Array([...ascii('slh.ALL.'), ...be(count), ...objs.flat()]);

describe('Allegro datafile read-order tour', () => {
  test('sample: the two magics, the big-endian count, then each object’s property, header and data', () => {
    const b = load('sample.dat');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEAD, [0xc, 16], [0x1c, 12], [0x28, 25], [0x41, 16], [0x51, 12], [0x5d, 6]]);
    const s = say(b);
    expect(s[0]).toContain('“slh.”: the file as a whole is not packed');
    expect(tour(b, 'tr')[3]!.say).toContain('1. nesne 0xC konumunda bir özellikle başlar');
    expect(s[2]).toContain('00 00 00 02, big-endian like every count and size in a datafile, so 2 objects follow');
    expect(s[3]).toContain('Object 1 starts at 0xC with a property: NAME “NOTE”');
    expect(s[4]).toContain('“DATA” (binary data), 25 bytes stored, 25 after loading.');
    expect(s[5]).toContain('It ends at 0x28 + 25 = 0x41');
    expect(s[6]).not.toContain('Each is “prop”');
    expect(s[8]).toBe('Read the bitmap header at 0x5D: depth 8, width 4, height 4. The other 22 − 6 = 16 bytes are pixels. It ends at 0x5D + 22 = 0x73. The datafile ends here, at 0x73, the end of the file.');
    expect(say(b).join()).not.toBe(tour(b, 'tr').map((x) => x.say).join());
    same(b);
  });

  test('nested: the FILE’s own count, then its objects before anything after it', () => {
    const b = load('presets/nested.dat');
    expect(at(b)).toEqual([...HEAD, [0xc, 18], [0x1e, 12], [0x2a, 4], [0x2e, 15], [0x3d, 12], [0x49, 16], [0x59, 16], [0x69, 12], [0x75, 6]]);
    const s = say(b);
    expect(s[5]).toContain('the count at 0x2A says 2 objects');
    expect(s[5]).toContain('0x2A + 85 = 0x7F');
    expect(s[6]).toContain('Object 1.1 starts at 0x2E');
    expect(tour(b, 'tr')[6]!.say).toContain('1.1. nesne 0x2E konumunda');
    expect(last(b)).toContain('ends at 0x75 + 10 = 0x7F. The datafile ends here, at 0x7F');
    same(b);
  });

  test('packed: the magic, then one LZSS stream the walk does not open', () => {
    const b = load('presets/packed.dat');
    expect(at(b)).toEqual([[0, 4], [4, 125]]);
    expect(last(b)).toContain('The 125 bytes from 0x4 to the end are one LZSS stream');
    same(b);
  });

  test('props: three properties, a -32 bitmap, and an object packed on its own', () => {
    const b = load('presets/props.dat');
    expect(at(b)).toEqual([...HEAD, [0xc, 66], [0x4e, 12], [0x5a, 6], [0x70, 16], [0x80, 12], [0x8c, 21]]);
    const s = say(b);
    expect(s[3]).toContain('3 properties: NAME “SPRITE”, ORIG “sprite.bmp”, DATE “1-1-2026, 0:00”');
    expect(s[5]).toContain('depth -32 (32 bits with alpha), width 2, height 2');
    expect(s[7]).toContain('21 bytes stored, -18 after loading. The second is negative, so this object alone is LZSS-packed and unpacks to 18 bytes');
    expect(s[8]).toContain('Allegro unpacks the 21 bytes at 0x8C with LZSS; this walk does not. It ends at 0x8C + 21 = 0xA1');
    same(b);
  });

  test('many objects: four walked, the middle summed up, the last walked to the end of the file', () => {
    const objs = Array.from({ length: 50 }, (_, i) => obj(i % 2 ? '' : 'N' + i, 'DATA', [i, i]));
    const b = dat(50, ...objs);
    const steps = tour(b);
    expect(steps.length).toBeLessThan(25);
    const sum = steps.find((s) => s.say.startsWith('Objects 5 to 49'))!;
    expect(sum.say).toContain('(45 in all)');
    // object 50 has no property: 14 bytes from the end
    expect(at(b).slice(-2)).toEqual([[b.length - 14, 12], [b.length - 2, 2]]);
    expect(say(b).at(-2)).toContain('Object 50 starts at');
    expect(say(b).at(-2)).toContain('with no properties');
    expect(last(b)).toContain(`The datafile ends here, at 0x${b.length.toString(16).toUpperCase()}`);
    same(b);
  });

  test('a cut file says where it stops', () => {
    const b = load('sample.dat');
    expect(last(b.slice(0, 3))).toContain('only 3 bytes long; the pack magic needs 4');
    expect(last(b.slice(0, 6))).toContain('ends at 0x6, before the 4-byte datafile magic');
    expect(last(b.slice(0, 10))).toContain('ends at 0xA, before the 4-byte object count');
    expect(last(b.slice(0, 12))).toContain('The count says 2, but the file ends at 0xC after 0: the other objects are missing');
    expect(at(b.slice(0, 0x14)).at(-1)).toEqual([0xc, 8]);
    expect(last(b.slice(0, 0x14))).toContain('Object 1 starts at 0xC, but the file ends at 0x14 inside a property: the object is cut');
    expect(last(b.slice(0, 0x20))).toContain('with NAME “NOTE”, but the file ends at 0x20 before its 12-byte type and size header is whole');
    expect(last(b.slice(0, 0x28))).toContain('Its data needs 0x28 + 25 = 0x41, but the file ends at 0x28');
    expect(last(b.slice(0, 0x30))).toContain('It needs 0x28 + 25 = 0x41, but the file ends at 0x30: only 8 bytes are here');
    expect(last(b.slice(0, 0x41))).toContain('The count says 2, but the file ends at 0x41 after 1: the other objects are missing');
    const n = load('presets/nested.dat').slice(0, 0x59);
    expect(last(n)).toContain('FILE object 1’s count says 2, but the file ends at 0x59 after 1');
    expect(say(n)[5]).toContain('It needs 0x2A + 85 = 0x7F, but the file ends at 0x59: only 47 bytes are here');
    for (const x of [3, 6, 10, 12, 0x14, 0x20, 0x28, 0x30, 0x41]) same(b.slice(0, x));
    same(n);
  });

  test('a FILE too small for its count, trailing bytes, an empty list and a wrong magic', () => {
    const inner = [...be(3), ...obj('', 'DATA', [1])];
    const b = dat(2, obj('', 'FILE', inner), obj('', 'DATA', [2]));
    const s = say(b);
    expect(s).toContainEqual('FILE object 1’s count says 3, but its bytes end at 0x29 after 1: the other objects are missing.');
    expect(at(b)).toContainEqual([0x18, 4]);
    expect(last(b)).toContain('The datafile ends here');
    same(b);
    const tail = new Uint8Array([...load('sample.dat'), 9, 9, 9]);
    expect(at(tail).at(-1)).toEqual([0x73, 3]);
    expect(last(tail)).toBe('3 bytes remain from 0x73 to the end: Allegro stops after the 2 objects the count names and does not read them.');
    const empty = dat(0);
    expect(last(empty)).toContain('so 0 objects follow. The datafile ends here, at 0xC');
    const bad = new Uint8Array([...ascii('slh.XXXX'), 0, 0, 0, 0]);
    expect(at(bad)).toEqual([[0, 4], [4, 4]]);
    expect(last(bad)).toContain('“XXXX”, should be “ALL.”');
    const neither = new Uint8Array(ascii('abcdALL.'));
    expect(last(neither)).toContain('neither “slh!” (LZSS-packed) nor “slh.”');
    for (const x of [tail, empty, bad, neither]) same(x);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('hostile counts and sizes do not throw or run long', () => {
    const big = new Uint8Array(4 << 20);
    big.set([...ascii('slh.ALL.'), 0xff, 0xff, 0xff, 0xff]);
    let start = performance.now();
    same(big);
    expect(last(big)).toContain('This walk stops after 5,000 objects');
    expect(performance.now() - start).toBeLessThan(1000);
    // a size past the end, a FILE nested past the depth limit, a huge property size
    const huge = dat(1, [...ascii('DATA'), ...be(0xffffffff), ...be(0xffffffff), 1, 2]);
    expect(last(huge)).toContain('0x18 + 4,294,967,295 = 0x100000017, but the file ends at 0x1A: only 2 bytes are here');
    let deep = obj('', 'DATA', [7]);
    for (let i = 0; i < 12; i++) deep = obj('', 'FILE', [...be(1), ...deep]);
    const d = dat(1, deep);
    const hp = dat(1, [...ascii('propNAME'), ...be(0xfffffff0), 1, 2, 3]);
    expect(last(hp)).toContain('inside a property');
    start = performance.now();
    for (const x of [huge, d, hp]) same(x);
    for (const p of PRESETS) {
      const b = load(p);
      b.set(be(0xffffffff), 8);
      same(b);
    }
    expect(performance.now() - start).toBeLessThan(500);
  });

  test('verifier regressions: per-object packing, differing sizes, a short FILE inside the summary or last, an empty count with trailing bytes', () => {
    // “slh.” does not mean nothing is packed: the second object of props.dat is LZSS-packed on its own
    expect(say(load('presets/props.dat'))[0]).not.toContain('nothing is packed');
    // an unpacked object whose two sizes differ: pack_fopen_chunk reads the second one
    const diff = dat(1, obj('', 'DATA', [1, 2, 3, 4], 2));
    expect(say(diff)[3]).toContain('4 bytes stored, 2 after loading. The two sizes differ: Allegro reads 2 bytes of an object that is not packed');
    expect(tour(diff, 'tr')[3]!.say).toContain('İki boyut farklı: Allegro paketsiz bir nesneden 2 byte okur');
    same(diff);
    const ones = Array.from({ length: 9 }, (_, i) => obj('', 'DATA', [i]));
    const shortFile = obj('', 'FILE', [...be(2), ...obj('', 'DATA', [1, 2])]);
    // a FILE short of its count inside the summed-up middle is still mentioned
    const mid = dat(10, ...ones.slice(0, 5), shortFile, ...ones.slice(5));
    const sum = say(mid).find((x) => x.startsWith('Objects 5 to 9'))!;
    expect(sum).toContain('(6 in all, nested ones included)');
    expect(sum).toContain('the bytes of 1 FILE object run out before its count is reached');
    expect(tour(mid, 'tr').find((x) => x.say.startsWith('5 ile 9'))!.say).toContain('Bu arada 1 FILE nesnesinin byte’ları');
    same(mid);
    // the last FILE is short and bytes follow it: its last object is walked, then the shortfall, then the trailing bytes
    const end = new Uint8Array([...dat(8, ...ones.slice(0, 7), obj('', 'FILE', [...be(3), ...obj('', 'DATA', [1, 2])])), 9, 9]);
    expect(at(end).slice(-4)).toEqual([[0x77, 12], [0x83, 2], [0x73, 4], [0x85, 2]]);
    expect(say(end).at(-2)).toBe('FILE object 8’s count says 3, but its bytes end at 0x85 after 1: the other objects are missing.');
    expect(tour(end, 'tr').at(-2)!.say).toBe('8. nesnenin (FILE) sayısı 3 diyor, ama byte’ları 0x85 konumunda 1 nesneden sonra bitiyor: diğer nesneler eksik.');
    same(end);
    const none = new Uint8Array([...dat(0), 1, 2, 3]);
    expect(last(none)).toBe('3 bytes remain from 0xC to the end: the count names no objects, so Allegro stops at once and does not read them.');
    same(none);
  });
});
