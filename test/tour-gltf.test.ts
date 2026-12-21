import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/gltf/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(2);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

/** A GLB of `doc` as the JSON chunk (space padded) and, unless null, `bin` as the BIN chunk (zero padded). */
function glb(doc: unknown, bin: number[] | null = []) {
  const j = new TextEncoder().encode(typeof doc === 'string' ? doc : JSON.stringify(doc));
  const jl = (j.length + 3) & ~3;
  const bl = bin ? (bin.length + 3) & ~3 : 0;
  const b = new Uint8Array(12 + 8 + jl + (bin ? 8 + bl : 0)).fill(0x20, 20, 20 + jl);
  b.set([0x67, 0x6c, 0x54, 0x46]);
  put32(b, 4, 2);
  put32(b, 8, b.length);
  put32(b, 12, jl);
  put32(b, 16, 0x4e4f534a);
  b.set(j, 20);
  if (bin) {
    put32(b, 20 + jl, bl);
    put32(b, 24 + jl, 0x004e4942);
    b.fill(0, 28 + jl);
    b.set(bin, 28 + jl);
  }
  return b;
}
const f32 = (...x: number[]) => Array.from(new Uint8Array(new Float32Array(x).buffer));
/** One triangle: POSITION accessor 0 in buffer view 0 of buffer 0. */
const tri = (acc: object = {}, view: object = {}, buffer: object = {}) => ({
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', ...acc }],
  bufferViews: [{ buffer: 0, byteLength: 36, ...view }],
  buffers: [{ byteLength: 36, ...buffer }],
});
const TRI = f32(0.5, -2, 3, 1, 0, 0, 0, 1, 0);

describe('glTF read-order tour', () => {
  test('sample GLB: header, both chunk headers, then the JSON from the scene down to the first vertex in BIN', () => {
    const b = load('sample.glb');
    expect(at(b)).toEqual([[0, 8], [8, 4], [0xc, 8], [0x448, 8], [0x14, 1076], [0x15, 73], [0x68, 40], [0x90, 42], [0x17b, 123], [0x1f6, 299], [0x321, 261], [0x426, 30], [0x450, 12]]);
    const s = say(b);
    expect(s[1]).toContain('1,944 bytes, the same as the file');
    expect(s[2]).toContain('0x14 + 1,076 = 0x448');
    expect(s[3]).toContain('0x450 + 840 = 0x798, the end of the file');
    expect(s[4]).toContain('ending in 3 spaces');
    expect(s[5]).toContain('“2.0”');
    expect(s[7]).toContain('Node 0 (“FileAnatomy”) carries mesh 0');
    expect(s[8]).toContain('POSITION from accessor 0');
    expect(s[9]).toContain('24 × VEC3 float, in buffer view 0 at byteOffset 0');
    expect(s[10]).toContain('0 + 24 × 12 = 288 bytes of its 288');
    expect(s[11]).toContain('byteLength 840, chunk length 840.');
    expect(s[12]).toContain('0x450 + 0 + 0 = 0x450');
    expect(s[12]).toContain('x −1, y −1, z 1. The other 23 follow 12 bytes apart, up to 0x570.');
    same(b);
  });

  test('plane and animated GLB: the same path, with their own offsets and padding', () => {
    const p = load('presets/plane.glb');
    expect(at(p).slice(2, 5)).toEqual([[0xc, 8], [0x368, 8], [0x14, 852]]);
    expect(say(p)[4]).toBe('Parse the JSON chunk: 852 bytes of UTF-8 text.');
    expect(at(p).at(-1)).toEqual([0x370, 12]);
    expect(last(p)).toContain('x −1, y 0, z 1. The other 3 follow 12 bytes apart, up to 0x3A0.');
    same(p);
    const a = load('presets/animated.glb');
    expect(at(a)[3]).toEqual([0x5e0, 8]);
    expect(say(a)[4]).toContain('ending in 2 spaces');
    expect(at(a).at(-1)).toEqual([0x5e8, 12]);
    same(a);
  });

  test('a JSON .gltf stays in the JSON: its buffer is a data: URI', () => {
    const b = load('presets/embedded.gltf');
    expect(at(b)).toEqual([[0, 1261], [3, 86], [0x66, 70], [0xac, 57], [0xe5, 171], [0x190, 363], [0x2fb, 278], [0x411, 219]]);
    expect(say(b)[0]).toContain('no GLB header or chunks');
    expect(last(b)).toContain('buffers[0] is a data: URI');
    expect(last(b)).toContain('a reader decodes, byteLength 92.');
    same(b);
    const ext = new TextEncoder().encode(JSON.stringify(tri({}, {}, { uri: 'tri.bin' })));
    expect(last(ext)).toContain('separate file “tri.bin”');
    same(ext);
  });

  test('a cut sample says where it ends, at every stage', () => {
    const b = load('sample.glb');
    const cut = (n: number) => b.slice(0, n);
    expect(at(cut(16)).at(-1)).toEqual([0xc, 4]);
    expect(last(cut(16))).toContain('before chunk 0’s 8-byte header');
    expect(say(cut(0x200))[1]).toContain('1,944 bytes, but the file has 512 bytes: it was cut, and 1,432 bytes are missing');
    expect(say(cut(0x200))[2]).toContain('but the GLB ends at 0x200: the JSON is cut');
    expect(at(cut(0x200)).at(-1)).toEqual([0x14, 492]);
    expect(last(cut(0x200))).toContain('does not parse');
    expect(at(cut(0x44c))[3]).toEqual([0x448, 4]);
    expect(last(cut(0x44c))).toContain('this file has none: the vertices are missing');
    expect(at(cut(0x458)).at(-1)).toEqual([0x448, 8]);
    expect(last(cut(0x458))).toContain('The first vertex would end at 0x45C, but the GLB ends at 0x458: it was cut.');
    expect(at(cut(0x500)).at(-1)).toEqual([0x450, 12]);
    expect(last(cut(0x500))).toContain('up to 0x570, but the GLB ends at 0x500: the rest is cut');
    for (const n of [12, 16, 20, 0x200, 0x447, 0x44c, 0x450, 0x458, 0x500]) same(cut(n));
  });

  test('a built triangle: byteOffsets add up, byteStride spaces the vertices', () => {
    const b = glb(tri(), TRI);
    const d = at(b).at(-1)![0]! - 0;
    expect(last(b)).toContain(`= 0x${d.toString(16).toUpperCase()}. Read the first vertex as three float32 LE: x 0.5, y −2, z 3. The other 2 follow 12 bytes apart`);
    expect(tour(b, 'tr').at(-1)!.say).toContain('x 0,5, y −2, z 3');
    same(b);
    const off = glb(tri({ byteOffset: 4 }, { byteOffset: 8, byteLength: 64, byteStride: 16 }, { byteLength: 72 }), [...Array(12).fill(0), ...f32(7, 8, 9), ...Array(60).fill(0)]);
    const s = say(off);
    expect(s.at(-3)).toContain('4 + (3 − 1) × 16 + 12 = 48 bytes of its 64');
    const bin = at(off).at(-1)![0]! - 12;
    expect(last(off)).toContain(`0x${bin.toString(16).toUpperCase()} + 8 + 4 = 0x${(bin + 12).toString(16).toUpperCase()}`);
    expect(last(off)).toContain('x 7, y 8, z 9. The other 2 follow 16 bytes apart');
    same(off);
  });

  test('hostile values stop the walk with the reason, inside the file', () => {
    const cases: [Uint8Array, string][] = [
      [glb(tri({ count: 1e15 }), TRI), 'more than its 36: the format forbids'],
      [glb(tri({ count: 2 ** 53 - 1 }), TRI), '9,007,199,254,740,991 × 12 = 108,086,391,056,891,892 bytes, more than its 36'],
      [glb(tri({ count: 1 }, { byteOffset: 28, byteLength: 12 }, { byteLength: 40 }), TRI), 'The first vertex would end at 0x'],
      [glb(tri({ count: 0 }), TRI), 'count 0: the format requires a whole number from 1 up'],
      [glb(tri({ byteOffset: -4 }), TRI), 'has byteOffset -4: the format requires a whole number from 0 up'],
      [glb(tri({ bufferView: 3 }), TRI), 'names buffer view 3, which is none of the 1 views'],
      [glb(tri({ componentType: 5123 }), TRI), 'not FLOAT (5126) VEC3'],
      [glb(tri({ bufferView: undefined, sparse: {} }), TRI), 'the format fills it with zeros, then its sparse values replace some of them'],
      [glb(tri({}, { byteOffset: 4000, byteLength: 36 }), TRI), 'past the chunk’s end at'],
      [glb(tri({}, { byteStride: 3 }), TRI), 'These are not valid'],
      [glb(tri({}, { buffer: 5 }), TRI), 'These are not valid'],
      [glb(tri(), null), 'this file has none: the vertices are missing'],
      [glb({ ...tri(), meshes: [] }, TRI), 'There are no meshes'],
      [glb({ ...tri(), meshes: [{ primitives: [{ attributes: { POSITION: 9 } }] }] }, TRI), 'names none of the 1 accessors'],
      [glb({ ...tri(), asset: { version: '1.0' } }, TRI), 'only major version 2, so it stops'],
      [glb({ ...tri(), asset: {} }, TRI), 'asset.version is missing'],
      [glb('{"asset": {"version": "2.0"}, "meshes": [', TRI), 'does not parse'],
      [glb('[1, 2, 3]', TRI), 'does not parse as a JSON object'],
    ];
    for (const [b, want] of cases) {
      expect(last(b)).toContain(want);
      same(b);
    }
  });

  test('verifier regressions: padding beyond 3 spaces, one more vertex, vertices past the BIN chunk, no data: URI size claimed, empty scenes', () => {
    const spaces = glb(tri(), TRI);
    const jl = new DataView(spaces.buffer).getUint32(12, true);
    const wide = new Uint8Array(spaces.length + 8);
    wide.set(spaces.subarray(0, 20 + jl));
    wide.fill(0x20, 20 + jl, 28 + jl);
    wide.set(spaces.subarray(20 + jl), 28 + jl);
    put32(wide, 8, wide.length);
    put32(wide, 12, jl + 8);
    expect(say(wide)[4]).toMatch(/ending in \d+ spaces\.$/);
    same(wide);
    const two = glb(tri({ count: 2 }), TRI);
    expect(last(two)).toContain('The other one follows 12 bytes apart');
    same(two);
    // view and buffer claim 48 bytes, the BIN chunk holds 36, and another chunk follows inside the GLB
    const over = glb(tri({ count: 4 }, { byteLength: 48 }, { byteLength: 48 }), TRI);
    const more = new Uint8Array([...over, 4, 0, 0, 0, 0x58, 0x58, 0x58, 0x58, 0, 0, 0, 0]);
    put32(more, 8, more.length);
    expect(last(more)).toMatch(/The other 3 follow 12 bytes apart, up to 0x[0-9A-F]+, past the chunk’s end at 0x[0-9A-F]+\./);
    same(more);
    const noLen = new TextEncoder().encode(JSON.stringify(tri({}, {}, { uri: 'data:application/octet-stream;base64,AAAA', byteLength: undefined })));
    expect(last(noLen)).toContain('a reader decodes, byteLength missing.');
    same(noLen);
    const empty = glb({ ...tri(), scene: undefined, scenes: [] }, TRI);
    expect(say(empty)[6]).toContain('There is no scene member and no scene in scenes');
    same(empty);
  });

  test('scene choices: no scene member, a bad index, a root node without a mesh', () => {
    const none = glb({ ...tri(), scene: undefined }, TRI);
    expect(say(none)[6]).toContain('There is no scene member, and the format leaves the choice to the reader: take scenes[0] of 1');
    const bad = glb({ ...tri(), scene: 4 }, TRI);
    expect(say(bad)[6]).toContain('scene is 4, but there is 1 scene: the index points at none. Go to mesh 0 directly.');
    expect(last(bad)).toContain('Read the first vertex');
    const bare = glb({ ...tri(), nodes: [{ children: [] }] }, TRI);
    expect(say(bare)[7]).toContain('Node 0 carries no mesh of its own, so this tour takes mesh 0.');
    for (const b of [none, bad, bare]) same(b);
  });

  test('header problems: another version, a short length, a first chunk that is not JSON, padding that does not fit', () => {
    const v = glb(tri(), TRI);
    // the matcher looks at the low byte only
    put32(v, 4, 0x102);
    expect(at(v)).toEqual([[0, 8]]);
    expect(last(v)).toContain('container version: 258. The format defines only version 2');
    const short = new Uint8Array([...glb(tri(), TRI), 1, 2, 3, 4]);
    expect(say(short)[1]).toContain('The GLB ends at');
    expect(say(short)[1]).toContain('the 4 bytes after it are not part of it');
    expect(last(short)).toContain('Read the first vertex');
    same(short);
    const bin = glb(tri(), TRI);
    put32(bin, 16, 0x004e4942);
    expect(last(bin)).toContain('requires chunk 0 to be JSON');
    same(bin);
    const pad = glb(tri({}, {}, { byteLength: 20 }), TRI);
    expect(say(pad).at(-2)).toContain('up to 3 bytes longer, for padding');
    same(pad);
  });
});
