import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { mdl } from '../src/formats/mdl';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/mdl/' + path));
/** Runs the MDL parser directly: a cut file no longer matches MDL, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  mdl(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setInt32(o, v, true);
const HEADER = [[0, 4], [4, 4], [8, 24], [48, 24], [72, 8]];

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

describe('MDL read-order tour', () => {
  test('sample: header, the single skin, texture coordinates, triangles, then the one frame and its first vertex', () => {
    const b = load('sample.mdl');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x54, 68], [0x98, 48], [0xc8, 64], [0x108, 4], [0x10c, 24], [0x124, 4], [0x124, 16]]);
    const s = say(b);
    expect(s[3]).toContain('1 skin of 8 × 8 pixels, 4 vertices, 4 triangles, 1 frame');
    expect(s[3]).not.toContain('stops');
    expect(s[5]).toContain('0x54 + 4 + 64 = 0x98');
    expect(s[6]).toContain('4 × 12 bytes (on-seam flag, s, t) = 48 bytes, up to 0xC8');
    expect(s[7]).toContain('joins vertices 0, 2, 1');
    expect(s[9]).toContain('“tetra1”');
    expect(s[10]).toContain('x 0 × 0.125 + 0 = 0');
    expect(last(b)).toContain('0x108 + 4 + 24 + 4 × 4 = 0x134, the end of the file.');
    expect(tour(b, 'tr')[10]!.say).toContain('x 0 × 0,125 + 0 = 0');
    same(b);
  });

  test('frame group: the count, the intervals, the first pose decoded and the other pose summed', () => {
    const b = load('presets/frame-group.mdl');
    expect(at(b).slice(5)).toEqual([[0x54, 68], [0x98, 48], [0xc8, 64], [0x108, 16], [0x118, 8], [0x120, 24], [0x138, 4], [0x138, 16], [0x148, 40]]);
    const s = say(b);
    expect(s[4]).toContain('Sync type 1');
    expect(s[4]).toContain('0x8: EF_ROTATE');
    expect(s[8]).toContain('a group of 2 poses');
    expect(s[9]).toContain('0.1 s, 0.2 s');
    expect(s[10]).toContain('“grow1”');
    expect(s[11]).toContain('x 32 × 0.125 + 0 = 4');
    expect(s[12]).toContain('0x120 + 24 + 4 × 4 = 0x148.');
    expect(last(b)).toContain('The other pose follows the same way, 40 bytes per pose; the group ends at 0x148 + 1 × 40 = 0x170, the end of the file.');
    same(b);
  });

  test('skin group: the count, the intervals and the images, then the sections after them', () => {
    const b = load('presets/skin-group.mdl');
    expect(at(b).slice(5)).toEqual([[0x54, 8], [0x5c, 8], [0x64, 128], [0xe4, 48], [0x114, 64], [0x154, 4], [0x158, 24], [0x170, 4], [0x170, 16]]);
    const s = say(b);
    expect(s[4]).toContain('0x1: EF_ROCKET');
    expect(s[5]).toContain('type 1, a group of 2 images');
    expect(s[6]).toContain('when its image ends');
    expect(s[7]).toContain('0x64 + 2 × 64 = 0xE4');
    expect(last(b)).toContain('= 0x180, the end of the file.');
    same(b);
  });

  test('more skins and frames are walked and summed; bytes after the model are named', () => {
    const s0 = load('sample.mdl');
    const skin = s0.subarray(0x54, 0x98);
    const frame = s0.subarray(0x108);
    const b = new Uint8Array([...s0.subarray(0, 0x98), ...skin, ...s0.subarray(0x98), ...frame, 1, 2, 3]);
    put32(b, 48, 2);
    put32(b, 68, 2);
    const a = at(b);
    expect(a[6]).toEqual([0x98, 68]);
    expect(a.at(-2)).toEqual([0x178, 44]);
    expect(a.at(-1)).toEqual([0x1a4, 3]);
    const s = say(b);
    expect(s[6]).toContain('Walk skins 1 to 1 the same way, each sized by its type; they end at 0xDC.');
    expect(s.at(-2)).toContain('the last ends at 0x1A4.');
    expect(last(b)).toContain('The model ends at 0x1A4; the 3 bytes after it');
    same(b);
  });

  test('cut at every section: the tour says where the file ends', () => {
    const s0 = load('sample.mdl');
    for (const n of [1, 40, 83, 84, 90, 0x98, 0xa0, 0xc8, 0xd0, 0x108, 0x10a, 0x110, 0x124, 0x126, 0x130]) {
      const b = s0.slice(0, n);
      same(b);
      if (n >= 84) expect(last(b)).toMatch(/file ends at 0x[0-9A-F]+/);
    }
    expect(at(s0.slice(0, 40))).toEqual([[0, 40]]);
    expect(last(s0.slice(0, 40))).toContain('only 40 bytes long; the header needs 84');
    expect(last(s0.slice(0, 84))).toContain('The file ends at 0x54, before skin 0 is read.');
    expect(last(s0.slice(0, 90))).toContain('0x54 + 4 + 64 = 0x98. The file ends at 0x5A, inside it.');
    expect(last(s0.slice(0, 0xa0))).toContain('up to 0xC8. The file ends at 0xA0, inside it.');
    expect(last(s0.slice(0, 0xa4))).toContain('up to 0xC8. Vertex 0 sits at s 0, t 0. The file ends at 0xA4, inside it.');
    expect(last(s0.slice(0, 0x124))).toContain('The file ends at 0x124, before the vertices.');
    expect(last(s0.slice(0, 0xc8))).toContain('The file ends at 0xC8, before the triangles.');
    expect(last(s0.slice(0, 0x98))).toContain('The file ends at 0x98, before the texture coordinates.');
    expect(last(s0.slice(0, 0x108))).toContain('The file ends at 0x108, before frame 0 is read.');
    expect(last(s0.slice(0, 0x110))).toContain('16-byte name. The file ends at 0x110, inside it.');
    expect(last(s0.slice(0, 0x130))).toContain('= 0x134. The file ends at 0x130, inside it.');
    const g = load('presets/frame-group.mdl');
    for (const n of [0x10c, 0x11a, 0x11e, 0x120, 0x140, 0x150]) same(g.slice(0, n));
    expect(last(g.slice(0, 0x11a))).toContain('Read the 2 interval floats; each');
    expect(last(g.slice(0, 0x11e))).toContain('Read the 2 interval floats: 0.1 s, …; each is when its pose ends');
    expect(last(g.slice(0, 0x150))).toContain('= 0x170. The file ends at 0x150, inside it.');
    const k = load('presets/skin-group.mdl');
    for (const n of [0x58, 0x60, 0x70, 0xe4]) same(k.slice(0, n));
    expect(last(k.slice(0, 0x70))).toContain('= 0xE4. The file ends at 0x70, inside it.');
  });

  test('bad header values: Quake’s loader refusals, a wrong magic and an index past the vertices', () => {
    const b = load('sample.mdl');
    put32(b, 4, 7);
    put32(b, 52, 6);
    put32(b, 60, 0);
    put32(b, 64, -3);
    put32(b, 72, 5);
    const s = say(b);
    expect(s[1]).toContain('Version 7: Quake’s loader stops on any version but 6.');
    expect(s[3]).toContain('Quake’s loader stops on a skin width of 6, not a multiple of 4, no vertices, no triangles.');
    expect(s[4]).toContain('which Quake does not define');
    same(b);
    const x = load('sample.mdl');
    put32(x, 0xc8 + 8, 9);
    expect(say(x)[7]).toContain('joins vertices 0, 9, 1; 9 is not below the vertex count 4');
    const g = load('presets/frame-group.mdl');
    put32(g, 0x118, 0);
    g.fill(0, 0x128, 0x138);
    expect(say(g)[9]).toContain('0 s, 0.2 s; each is when its pose ends, in seconds from the start of the cycle. Quake’s loader stops on an interval of 0 or less.');
    expect(say(g)[10]).toContain('16-byte name, empty.');
    same(g);
    const m = load('sample.mdl');
    m[0] = 0x41;
    expect(at(m)).toEqual([[0, 4]]);
    expect(last(m)).toContain('“ADPO”, not IDPO');
    same(m);
  });

  test('every cut ends on a step that says where the file ends, even when the cut step itself falls outside the file', () => {
    for (const f of ['sample.mdl', 'presets/frame-group.mdl', 'presets/skin-group.mdl']) {
      const s0 = load(f);
      for (let n = 84; n < s0.length; n++) {
        const b = s0.slice(0, n);
        same(b);
        expect(say(b).join(' ')).toContain('ends at 0x' + n.toString(16).toUpperCase());
      }
    }
    expect(last(load('sample.mdl').slice(0, 0x10c))).toContain('The file ends at 0x10C, inside frame 0.');
    expect(last(load('presets/skin-group.mdl').slice(0, 0x5c))).toContain('The file ends at 0x5C, inside skin 0.');
  });

  test('a group whose count is cut off names no count; more skins cut short say which one', () => {
    const k = load('presets/skin-group.mdl').slice(0, 0x5a);
    expect(say(k)[5]).toContain('Skin 0 at 0x54: type 1, a group. The file ends at 0x5A, inside it.');
    const g = load('presets/frame-group.mdl').slice(0, 0x10e);
    expect(say(g)[8]).toContain('Frame 0: type 1, a group. The file ends at 0x10E, inside it.');
    const s0 = load('sample.mdl');
    const b = new Uint8Array([...s0.subarray(0, 0x98), ...s0.subarray(0x54, 0x98)]);
    put32(b, 48, 3);
    expect(say(b)[6]).toContain('the file ends at 0xDC, before skin 2 is complete.');
    same(b);
  });

  test('a NaN interval passes Quake’s interval<=0 check, so no refusal is claimed; sync covers skin groups too', () => {
    const g = load('presets/frame-group.mdl');
    new DataView(g.buffer).setFloat32(0x118, NaN, true);
    expect(say(g)[9]).toContain('not a finite number s, 0.2 s');
    expect(say(g)[9]).not.toContain('stops');
    expect(say(g)[4]).toContain('each copy starts its skin and frame groups at a random time');
    same(g);
  });

  test('hostile counts stay bounded and cheap', () => {
    for (const [o, v] of [[48, 0x7fffffff], [52, 0x7fffffff], [60, 0x7fffffff], [64, 0x7fffffff], [68, 0x7fffffff], [0x58 - 4, 1]] as const) {
      const b = load('sample.mdl');
      put32(b, o, v);
      if (o === 0x54) put32(b, 0x58, 0x7fffffff);
      const t0 = performance.now();
      same(b);
      expect(performance.now() - t0).toBeLessThan(200);
    }
    const g = load('presets/frame-group.mdl');
    put32(g, 0x10c, 0x7fffffff);
    same(g);
    const z = new Uint8Array(1 << 20);
    z.set(load('sample.mdl').subarray(0, 0x108));
    put32(z, 68, 0x7fffffff);
    const t0 = performance.now();
    same(z);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
