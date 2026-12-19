import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { rws } from '../src/formats/rws';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/rws/' + path));
/** Runs the RenderWare parser directly: a cut file no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  rws(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.dff', 'presets/empty.txd', 'presets/rw31.dff'];
/** A chunk: type, body size, the 3.6.0.3 stamp of the sample, then the body. */
const chunk = (type: number, body: number[] | Uint8Array = [], id = 0x1803ffff) => {
  const c = new Uint8Array(12 + body.length);
  put32(c, 0, type);
  put32(c, 4, body.length);
  put32(c, 8, id);
  c.set(body, 12);
  return c;
};
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of xs) (out.set(x, p), (p += x.length));
  return out;
};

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

describe('RenderWare read-order tour', () => {
  test('sample: the clump header and stamp, then frame list, geometry list and atomic, struct by struct', () => {
    const b = load('sample.dff');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([
      [0, 12], [8, 4], [0x18, 12], [0x24, 12], [0x3c, 4], [0x40, 56], [0x78, 12], [0x84, 12], [0x9c, 4], [0xa0, 12], [0xb8, 16], [0xe0, 8], [0xe8, 24],
      [0x124, 12], [0x13c, 8], [0x144, 12], [0x15c, 28], [0x178, 12], [0x184, 12], [0x190, 12], [0x1a8, 8], [0x1b8, 12], [0x1c4, 12],
    ]);
    const s = say(b);
    expect(s[0]).toContain('type 0x10, Clump, with a body of 452 bytes, so its chunks run from 0xC to 0xC + 452 = 0x1D0');
    expect(s[1]).toContain('0x1803FFFF uses its high 16 bits');
    expect(s[1]).toContain('major 3 + 0 from bits 30-31, minor 6 from bits 26-29, revision 0 from bits 22-25, binary version 3 from bits 16-21 and build 0xFFFF');
    expect(s[1]).toContain('RenderWare 3.6.0.3');
    expect(s[2]).toContain('1 atomic, 0 lights and 0 cameras');
    expect(s[4]).toContain('1 frame, 56 bytes each, ending at 0x40 + 1 × 56 = 0x78');
    expect(s[5]).toContain('parent -1, so it is the root');
    expect(s[10]).toContain('format 0x10006, 1 triangle, 3 vertices, 1 morph target. The format asks for 1 texture coordinate set.');
    expect(s[11]).toContain('0xB8 + 16 + 1 × 3 × 8 = 0xE0: 1 × 8 = 8 bytes');
    expect(s[11]).toContain('vertices 0, 1, 2 and material 0');
    expect(s[12]).toContain('0xE0 + 1 × 8 = 0xE8: a bounding sphere of radius 0.75, then positions: yes, normals: no; so 1 × 3 × 12 = 36 bytes of positions follow');
    expect(s[14]).toContain('The first index is -1, so a Material chunk follows');
    expect(s[16]).toContain('colour RGBA 192, 128, 64, 255 at 0x160, textured no, then ambient 1');
    expect(s[20]).toContain('frame index 0 and geometry index 0');
    expect(s[22]).toBe('The Extension at 0x1C4 is empty: a body of 0 bytes, so this Clump has no plugin data.');
    expect(tour(b, 'tr')[2]!.say).toContain('Sürüm RenderWare 3.6.0.3, yani 3.3.0.0’dan sonra');
    same(b);
  });

  test('empty texture dictionary: the struct counts 0 textures, then an empty Extension', () => {
    const b = load('presets/empty.txd');
    expect(at(b)).toEqual([[0, 12], [8, 4], [0x18, 4], [0x1c, 12]]);
    expect(say(b)[2]).toContain('0 textures in 16 bits, then device ID 0 in 16 bits. No Texture Native chunk follows.');
    // a device the dictionary names, and a count that promises chunks
    b[0x18] = 2;
    b[0x1a] = 2;
    expect(say(b)[2]).toContain('2 textures in 16 bits, then device ID 2 (Direct3D 9) in 16 bits. 2 Texture Native chunks follow.');
    same(b);
  });

  test('RenderWare 3.1 stamp: the old form, one clump count, lighting in the geometry', () => {
    const b = load('presets/rw31.dff');
    expect(at(b).slice(0, 4)).toEqual([[0, 12], [8, 4], [0x18, 4], [0x1c, 12]]);
    expect(at(b)).toHaveLength(23);
    const s = say(b);
    expect(s[1]).toContain('0x310 fits in the low 16 bits, the form before RenderWare 3.1.0.1: the version is 0x310 << 8 = 0x31000, so RenderWare 3.1.0.0, with no build number');
    expect(s[2]).toContain('1 atomic. RenderWare 3.1.0.0 is not after 3.3.0.0, so the atomic count is the only one');
    expect(s[10]).toContain('before RenderWare 3.4, 12 bytes of lighting come first');
    expect(s[11]).toContain('0xB0 + 16 + 12 + 1 × 3 × 8 = 0xE4');
    same(b);
  });

  test('repeated chunks are summed up; Extensions list their plugin chunks', () => {
    const b = load('sample.dff');
    const atomic = b.slice(0x190, 0x1c4);
    const ext = chunk(3, cat(chunk(0x50e, [0, 0, 0, 0]), chunk(0x116), chunk(0x120), chunk(0x11e)));
    const body = cat(b.slice(12, 0x1c4), atomic, atomic, ext);
    const c = cat(chunk(0x10, body), new Uint8Array(0));
    expect(at(c).slice(-2)).toEqual([[0x1f8, 12], [0x22c, 64]]);
    expect(say(c).at(-2)).toBe('2 more Atomic chunks follow, each where the one before ends; the last starts at 0x1F8.');
    expect(last(c)).toContain('holds 52 bytes of plugin data in 4 chunks: 0x50E Bin Mesh PLG, 0x116 Skin PLG, 0x120 Material Effects PLG and 1 more');
    same(c);
  });

  test('more top-level chunks and trailing bytes come last', () => {
    const c = cat(load('sample.dff'), load('presets/empty.txd'), new Uint8Array([1, 2, 3]));
    expect(at(c).slice(-2)).toEqual([[0x1d0, 12], [0x1f8, 3]]);
    expect(say(c).at(-2)).toContain('Another top-level chunk follows at 0x1D0: Texture Dictionary');
    expect(last(c)).toContain('The 3 bytes from 0x1F8 to the end do not start another top-level chunk');
    const two = cat(load('presets/empty.txd'), load('presets/empty.txd'), load('presets/empty.txd'));
    expect(say(two).at(-1)).toBe('2 more top-level chunks follow, each where the one before ends; the last, Texture Dictionary at 0x50, ends at 0x78.');
    for (const x of [c, two]) same(x);
  });

  test('a cut file says where it stops', () => {
    const b = load('sample.dff');
    expect(last(b.slice(0, 10))).toContain('Only 10 bytes remain at 0x0 before the file ends; a chunk header needs 12');
    const head = b.slice(0, 0x20);
    expect(say(head)[0]).toContain('But the file ends at 0x20: the chunk is cut.');
    expect(last(head)).toContain('The Clump struct at 0xC has only 8 bytes of body, short of the 12 bytes its fields need');
    expect(last(b.slice(0, 0x2a))).toContain('Only 6 bytes remain at 0x24 before the file ends');
    const frames = b.slice(0, 0x50);
    expect(last(frames)).toContain('ending at 0x40 + 1 × 56 = 0x78, past the struct’s end at 0x50');
    const geo = b.slice(0, 0xe4);
    expect(last(geo)).toBe('The triangles would start at 0xB8 + 16 + 1 × 3 × 8 = 0xE0, but the struct ends at 0xE4: they are missing.');
    const many = b.slice();
    put32(many, 0xbc, 100);
    expect(say(many)[11]).toContain('100 × 8 = 800 bytes, four 16-bit values each. The first names vertices 0, 1, 2 and material 0; but the struct ends at 0x124, before the list does');
    expect(say(many)[12]).toBe('Morph target 0 would start at 0xE0 + 100 × 8 = 0x400, but the struct ends at 0x124: it is missing.');
    same(many);
    expect(last(b.slice(0, 0xf0))).toContain('Morph target 0 would start at 0xE0 + 1 × 8 = 0xE8, but the struct ends at 0xF0: it is missing');
    expect(last(b.slice(0, 0x110))).toContain('But the struct ends at 0x110, before they do.');
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('a stamp that is not RenderWare 3, native geometry and a struct of a chunk this walk does not split', () => {
    const b = load('sample.dff');
    put32(b, 8, 0xffffffff);
    expect(say(b)[1]).toContain('0xFFFFFFFF is not a RenderWare 3 stamp, so the version is unknown');
    put32(b, 0xb8, 0x01000006);
    expect(say(b)[10]).toContain('Bit 24 of the format is set: the vertex data is native');
    expect(at(b)[11]).toEqual([0x124, 12]);
    const tex = chunk(0x16, cat(chunk(0x01, [1, 0, 2, 0]), chunk(0x15, cat(chunk(0x01, [1, 2, 3, 4]), chunk(0x02, [0x61, 0x62, 0, 0])))));
    expect(say(tex).slice(3)).toEqual([
      'Read the chunk header at 0x1C: type 0x15, Texture Native, with a body of 32 bytes, so its chunks run from 0x28 to 0x28 + 32 = 0x48.',
      'The Texture Native struct at 0x28 holds 4 bytes; this walk does not read its fields.',
      'The String at 0x38 holds "ab" in 4 bytes, ended by a zero byte.',
    ]);
    for (const x of [b, tex]) same(x);
  });

  test('a tree too wide for 40 steps ends on its real last chunk', () => {
    const kids = Array.from({ length: 60 }, (_, i) => chunk(0x100 + i));
    const w = chunk(0x0b, cat(...kids));
    const s = tour(w);
    expect(s).toHaveLength(37);
    expect(s.at(-1)!.o).toBe(12 + 59 * 12);
    expect(s.at(-1)!.say).toBe('Follow the sizes through the rest of the World: its last chunk, Unknown chunk 0x13B at 0x2D0, ends at 0x2DC.');
    same(w);
  });

  test('Frame List Extensions belong to the frames; damaged values are named as such', () => {
    const b = load('sample.dff');
    expect(say(b)[6]).toBe('The Extension at 0x78 is empty: a body of 0 bytes, so frame 0 has no plugin data.');
    expect(tour(b, 'tr')[6]!.say).toBe('0x78 konumundaki Uzantı boş: gövde 0 byte, yani 0. çerçeve için eklenti verisi yok.');
    put32(b, 0xf4, 0x7fc00000);
    expect(say(b)[12]).toContain('a bounding sphere of radius 0x7FC00000 (not a finite float), then');
    expect(tour(b, 'tr')[12]!.say).toContain('0x7FC00000 (sonlu bir kayan noktalı sayı değil) yarıçaplı');
    same(b);
  });

  test('a pre-3.4 geometry struct too short for its lighting does not place the triangles without it', () => {
    const b = load('presets/rw31.dff').slice();
    // the geometry struct at 0xA4 shrinks to 24 bytes and drops its UVs: room for a triangle only if the lighting is left out
    put32(b, 0xa8, 24);
    put32(b, 0xb0, 0x02);
    expect(say(b)[11]).toBe('The triangles would start at 0xB0 + 16 + 12 = 0xCC, but the struct ends at 0xC8: they are missing.');
    same(b);
  });

  test('a material struct without the lighting its version asks for says so', () => {
    const m = chunk(0x07, chunk(0x01, new Uint8Array(16)));
    expect(last(m)).toBe('Read the material struct at 0x18: colour RGBA 0, 0, 0, 0 at 0x1C, textured no. RenderWare 3.6.0.3 puts 12 bytes of lighting after these, but the struct ends at 0x28: they are missing.');
    same(m);
  });

  test('a long String says it shows only the start', () => {
    const tex = chunk(0x16, cat(chunk(0x01, [0, 0, 0, 0]), chunk(0x02, new Uint8Array(60).fill(0x41))));
    expect(last(tex)).toBe(`The String at 0x1C holds "${'A'.repeat(40)}" and more in 60 bytes.`);
    same(tex);
  });

  test('a cut chained chunk and an overrunning last chunk are not said to end in the file', () => {
    const t = load('presets/empty.txd');
    const cut = cat(t, t, t.slice(0, 30));
    put32(cut, 0x54, 500);
    expect(last(cut)).toBe('2 more top-level chunks follow, each where the one before ends; the last, Texture Dictionary at 0x50, would end at 0x250. But the file ends at 0x6E: the chunk is cut.');
    same(cut);
    const kids = Array.from({ length: 60 }, (_, i) => chunk(0x100 + i));
    const w = chunk(0x0b, cat(...kids));
    put32(w, 12 + 59 * 12 + 4, 99);
    expect(last(w)).toBe('Follow the sizes through the rest of the World: its last chunk, Unknown chunk 0x13B at 0x2D0, asks to end at 0x33F, past the 0x2DC where the walk stops.');
    same(w);
  });

  test('hostile sizes and counts do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      for (let o = 4; o + 4 <= b.length; o += 4) {
        const x = b.slice();
        put32(x, o, 0xffffffff);
        same(x);
      }
    }
    // nesting deeper than the walk follows
    let deep = chunk(0x03);
    for (let i = 0; i < 40; i++) deep = chunk(0x10, deep);
    same(deep);
    const big = new Uint8Array(4 << 20);
    put32(big, 0, 0x10);
    put32(big, 4, big.length - 12);
    put32(big, 8, 0x1803ffff);
    const start = performance.now();
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('before 3.6 a texture dictionary has a 32-bit count; before 3.0.4.0 an atomic has no geometry index', () => {
    const txd = chunk(0x16, chunk(0x01, [1, 0, 2, 0], 0x1003ffff), 0x1003ffff); // 3.4.0.3
    expect(say(txd)[2]).toContain('131073 textures in 32 bits; the device ID field exists only from RenderWare 3.6 on.');
    const atomic = chunk(0x14, chunk(0x01, [2, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0], 0x302), 0x302); // 3.0.2.0
    const s = tour(atomic)[2]!;
    expect([s.o, s.n]).toEqual([0x18, 12]);
    expect(s.say).toContain('frame index 2, so this atomic sits at frame 2 of the frame list');
    expect(s.say).toContain('there is no geometry index');
    const names = (b: Uint8Array) => {
      const B = builder(translator('en'));
      rws(b, B);
      return B.done(b).fields.map((f) => f.name);
    };
    expect(names(txd)).not.toContain('Device ID');
    expect(names(atomic)).not.toContain('Geometry index');
    expect(names(atomic)).toContain('Atomic flags');
    for (const b of [txd, atomic]) same(b);
  });
});
