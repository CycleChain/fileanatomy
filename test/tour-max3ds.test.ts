import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { max3ds } from '../src/formats/max3ds';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/max3ds/' + path));
/** Runs the 3DS parser directly: a cut file may no longer match 3DS, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  max3ds(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.3ds', 'presets/camera-light.3ds', 'presets/keyframer.3ds', 'presets/textured.3ds'];
/** A chunk: 2-byte ID, 4-byte length that counts the 6-byte header, then the body. */
const chunk = (id: number, ...body: number[][]) => {
  const d = body.flat();
  return [id & 255, id >> 8, ...[0, 8, 16, 24].map((s) => ((6 + d.length) >>> s) & 255), ...d];
};
const f32 = (...v: number[]) => [...new Uint8Array(new Float32Array(v).buffer)];
const u16 = (...v: number[]) => [...new Uint8Array(new Uint16Array(v).buffer)];
const str = (s: string) => [...new TextEncoder().encode(s), 0];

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

describe('3DS read-order tour', () => {
  test('sample: main, version, editor, the material and its name, then the object down to its faces and matrix', () => {
    const b = load('sample.3ds');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 6], [6, 10], [0x10, 6], [0x16, 10], [0x20, 6], [0x26, 13], [0x33, 15], [0x42, 10], [0x4c, 18], [0x5e, 6], [0x64, 8], [0x6c, 12], [0xcc, 8], [0x114, 8], [0x11c, 8], [0x17c, 39], [0x1a3, 54]]);
    const s = say(b);
    expect(s[0]).toContain('a length of 473, exactly the file length');
    expect(s[1]).toContain('It holds the version: 3');
    expect(s[2]).toContain('457 bytes');
    expect(s[5]).toContain('names it “Orange”');
    expect(s[6]).toContain('1 more chunk from 0x33 to 0x42: 0xA020 Diffuse colour');
    expect(s[8]).toContain('“FileAnatomy”, then its subchunks from 0x5E');
    expect(s[10]).toContain('8 vertices, then 8 × 12 = 96 bytes');
    expect(s[11]).toContain('x, y, z = -1, -1, -1');
    expect(s[12]).toContain('That matches the vertex count, 8');
    expect(s[13]).toContain('12 faces of 8 bytes');
    expect(s[13]).toContain('12 × 8 = 96 bytes. Subchunks follow from 0x17C');
    expect(s[14]).toContain('vertices 0, 1, 3, flags 0x7. All are below the vertex count 8');
    expect(s[15]).toContain('“Orange”, the name of the material at 0x20, to 12 faces');
    expect(s[16]).toContain('the origin, 0, 0, 0. 0x1D9 is where the main chunk and the file end');
    expect(say(b).length).toBe(17);
    expect(tour(b, 'tr')[15]!.say).toContain('“Orange” malzemesini (0x20 konumundaki malzemenin adı)');
    same(b);
  });

  test('textured: the texture map names its image file, the UVs match the vertices', () => {
    const b = load('presets/textured.3ds');
    expect(at(b)).toEqual([[0, 6], [6, 10], [0x10, 6], [0x16, 10], [0x20, 10], [0x2a, 6], [0x30, 11], [0x3b, 15], [0x4a, 29], [0x67, 11], [0x72, 6], [0x78, 8], [0x80, 12], [0xb0, 8], [0xd8, 8], [0xe0, 8], [0xf0, 17]]);
    const s = say(b);
    expect(s[4]).toContain('the master scale, 10 bytes. It holds one float32: 1');
    expect(s[8]).toContain('a texture map, 29 bytes. Its 0xA300 subchunk names the image file “wood.png”');
    expect(s[13]).toContain('4 × 8 = 32 bytes of float32 u, v');
    expect(last(b)).toContain('“Wood”, the name of the material at 0x2A, to 2 faces');
    expect(last(b)).toContain('0x101 is where the main chunk and the file end');
    same(b);
  });

  test('camera-light: three objects, a mesh, a light position and a camera', () => {
    const b = load('presets/camera-light.3ds');
    expect(at(b)).toEqual([[0, 6], [6, 10], [0x10, 6], [0x16, 10], [0x20, 10], [0x2a, 11], [0x35, 6], [0x3b, 8], [0x43, 12], [0x73, 8], [0x7b, 8], [0x8b, 11], [0x96, 18], [0xa8, 13], [0xb5, 38]]);
    const s = say(b);
    expect(s[11]).toContain('“Lamp”');
    expect(s[12]).toContain('position x, y, z = 2, -2, 3');
    expect(s[13]).toContain('“Camera”');
    expect(last(b)).toContain('position 4, -4, 3, target 0, 0, 0, roll 0°, lens 45 mm. 0xDB is where');
    same(b);
  });

  test('keyframer: after the editor, the frame range and the node that names the mesh', () => {
    const b = load('presets/keyframer.3ds');
    expect(at(b).slice(-4)).toEqual([[0x8b, 6], [0x91, 14], [0x9f, 6], [0xa5, 17]]);
    const s = say(b);
    expect(s.at(-3)).toContain('Frames 0 to 30');
    expect(last(b)).toContain('names the object “Quad”, the one at 0x2A; parent 0xFFFF: it has no parent node. 0xB6 is where');
    same(b);
  });

  test('every cut of every preset keeps a tour that says where it stops', () => {
    for (const p of PRESETS) {
      const b = load(p);
      for (let n = 1; n < b.length; n++) {
        same(b.subarray(0, n));
        expect(last(b.subarray(0, n))).toMatch(/cut short|Reading stops|too short/);
      }
    }
    const b = load('sample.3ds');
    expect(at(b.subarray(0, 5))).toEqual([[0, 5]]);
    expect(last(b.subarray(0, 5))).toContain('too short for the 6-byte header of the main chunk');
    expect(last(b.subarray(0, 6))).toContain('Reading stops at 0x6, the end of the file, 467 bytes before');
    expect(at(b.subarray(0, 40)).at(-1)).toEqual([0x26, 2]);
    expect(last(b.subarray(0, 40))).toContain('Only 2 bytes remain at 0x26');
    expect(say(b.subarray(0, 40))[0]).toContain('a length of 473, but the file has only 40 bytes: it is cut short');
    expect(last(b.subarray(0, 100))).toContain('Reading stops at 0x64, the end of the file, 373 bytes');
    expect(last(b.subarray(0, 0x1d0))).toContain('It is too short for its 48 bytes');
  });

  test('damaged lengths and counts', () => {
    const tiny = load('sample.3ds');
    put32(tiny, 0x44, 3);
    expect(last(tiny)).toContain('The chunk at 0x42, 0x0100 Master scale, gives a length of 3, less than its own 6-byte header');
    same(tiny);

    const over = load('sample.3ds');
    put16(over, 0x6a, 9);
    expect(say(over)[10]).toContain('9 vertices, then 9 × 12 = 108 bytes');
    expect(say(over)[10]).toContain('Only 8 fit before the chunk ends at 0xCC');
    expect(say(over)[12]).toContain('The vertex count is 9, so the counts differ');
    same(over);

    const idx = load('sample.3ds');
    put16(idx, 0x11e, 8);
    expect(say(idx)[14]).toContain('vertices 0, 8, 3');
    expect(say(idx)[14]).toContain('8 is not below the vertex count 8: no such vertex');
    same(idx);

    const past = load('sample.3ds');
    put32(past, 0x35, 32);
    expect(at(past)[6]).toEqual([0x33, 15]);
    expect(say(past)[6]).toContain('0x33 + 32 = 0x53 runs past its parent’s end at 0x42: the length is wrong');
    same(past);

    const plural = load('sample.3ds');
    put16(plural, 0x11e, 8);
    put16(plural, 0x120, 9);
    expect(say(plural)[14]).toContain('8, 9 are not below the vertex count 8: no such vertices');
    same(plural);

    // a whole file whose chunk claims too much: its length is wrong, the file is not cut
    const huge = load('sample.3ds');
    put32(huge, 0x66, 0xffff);
    expect(say(huge)[10]).toContain('0x64 + 65,535 = 0x10063 runs past its parent’s end at 0x1D9: the length is wrong');
    expect(say(huge).join(' ')).not.toContain('cut short');
    same(huge);

    const left = load('sample.3ds');
    put32(left, 0x60, 0xffff);
    put32(left, 0x4e, 0x1a6 - 0x4c);
    expect(say(left)[16]).toContain('The 3 bytes at 0x1A3 are too few for a 6-byte chunk header, so they are not a chunk');
    expect(say(left).join(' ')).not.toContain('cut short');
    same(left);

    const extra = new Uint8Array([...load('sample.3ds'), 1, 2, 3]);
    expect(at(extra).at(-1)).toEqual([0x1d9, 3]);
    expect(last(extra)).toContain('the 3 bytes after it are outside the chunk tree');
    expect(say(extra)[0]).toContain('the file has 476 bytes, so 3 bytes lie after the main chunk');
    same(extra);
  });

  test('a long scene: the first object of each kind in detail, the rest in one step, and the walk still ends', () => {
    const scene: number[][] = [];
    for (let k = 0; k < 300; k++) {
      scene.push(chunk(0x4000, str(`O${k}`), chunk(0x4100, chunk(0x4110, u16(1), f32(k, 0, 0)), chunk(0x4120, u16(1, 0, 0, 0, 0)))));
      scene.push(chunk(0xafff, chunk(0xa000, str('M'))));
      scene.push(chunk(0x4000, str(`L${k}`), chunk(0x4600, f32(1, 2, 3))));
    }
    const b = new Uint8Array(chunk(0x4d4d, chunk(0x0002, [3, 0, 0, 0]), chunk(0x3d3d, ...scene), chunk(0xb000, chunk(0xb008, [0, 0, 0, 0, 100, 0, 0, 0]))));
    const s = say(b);
    expect(s.find((x) => x.includes('897 more chunks'))).toBeDefined();
    expect(last(b)).toContain('Frames 0 to 100');
    expect(last(b)).toMatch(/is where the main chunk and the file end/);
    same(b);
  });

  test('a mesh opened on the last detail step, with a summary and loose bytes at every level, still ends inside the step cap', () => {
    const X = chunk(0x4150);
    for (let pad = 0; pad < 40; pad++) {
      const faces = chunk(0x4120, u16(1, 0, 0, 0, 0), chunk(0x4130, str('M'), u16(0)), X, [1, 2]);
      const obj = chunk(0x4000, str('O'), chunk(0x4100, chunk(0x4110, u16(1), f32(0, 0, 0)), faces, X, [1, 2]), X, [1, 2]);
      const scene = [...Array.from({ length: pad }, () => chunk(0x4000, [65])), obj, X, [1, 2]];
      const b = new Uint8Array([...chunk(0x4d4d, chunk(0x0002, [3, 0, 0, 0]), chunk(0x3d3d, ...scene), X, [1, 2]), 9, 9, 9]);
      same(b);
      expect(last(b)).toContain('the 3 bytes after it are outside the chunk tree');
    }
  });
});
