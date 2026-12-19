import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { obj } from '../src/formats/obj';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/obj/' + path));
const enc = (s: string) => new TextEncoder().encode(s);
/** Runs the OBJ parser directly: a cut file may no longer match OBJ, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  obj(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;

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

describe('OBJ read-order tour', () => {
  test('sample: comments, object, the v, vn and vt runs, smoothing, the first face and its corners, the other faces, the last line', () => {
    const b = load('sample.obj');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 38], [0x26, 14], [0x34, 31], [0x34, 244], [0x128, 27], [0x128, 159], [0x1c7, 21], [0x1c7, 294], [0x2ed, 4], [0x2f1, 26],
      [0x34, 31], [0x53, 30], [0x91, 31], [0x71, 32], [0x2f1, 161], [0x376, 28]]);
    const s = say(b);
    expect(s[0]).toBe('Skip the 2 comment lines from 0x0: a reader ignores a line that starts with #. The first says “Blender 5.2.2 LTS”.');
    expect(s[1]).toContain('Start object “FileAnatomy” at 0x26');
    expect(s[2]).toBe('Read vertex 1 at 0x34: x -1.000000, y -1.000000, z 1.000000; there is no w, so w is 1.');
    expect(s[3]).toContain('they are vertices 1 to 8');
    expect(s[3]).toContain('These are all the vertices in the file.');
    expect(s[6]).toBe('Read UV 1 at 0x1C7: u 0.375000, v 0.000000.');
    expect(s[8]).toContain('Smoothing off at 0x2ED (s 0)');
    expect(s[9]).toContain('4 corners, a polygon');
    expect(s[9]).toContain('2 triangles: (1 2 4), (1 4 3)');
    expect(s[12]).toBe('Corner 3, “4/3/1”: vertex 4 is the line at 0x91: -1.000000 1.000000 -1.000000, UV 3, normal 1.');
    expect(s[14]).toBe('Read the other faces the same way, up to the last one at 0x376: 6 faces in all (6 quads). As fans they make 12 triangles.');
    expect(s[15]).toBe('The last line at 0x376 ends the file after 38 lines: 8 vertices, 14 UVs, 6 normals and 6 faces. Lines end with LF.');
    const r = tour(b, 'tr').map((x) => x.say);
    expect(r[12]).toBe('Yüzün 3. köşesi, “4/3/1”: 4 numaralı köşe 0x91 konumundaki satır: -1.000000 1.000000 -1.000000, doku 3, normal 1.');
    expect(r[9]).toContain('dizinler 1’den başlar');
    same(b);
  });

  test('presets: two objects with materials, smooth triangles, plain triangles, UVs and normals', () => {
    const m = load('presets/objects-materials.obj');
    expect(at(m)).toEqual([[0, 38], [0x26, 29], [0x43, 7], [0x4a, 30], [0x4a, 122], [0xc4, 4], [0xc8, 11], [0xd3, 10], [0x4a, 30], [0x68, 30], [0xa5, 31], [0x86, 31], [0xdd, 8], [0xd3, 162], [0x16b, 10]]);
    const s = say(m);
    expect(s[1]).toContain('“objects-materials.mtl”: a separate .mtl file');
    expect(s[4]).toContain('The file has 8 in all.');
    expect(s[6]).toBe('Use material “Red” for the faces that follow: a reader looks its definition up in the .mtl library.');
    expect(s[12]).toContain('“Right” at 0xDD');
    expect(s[12]).toContain('4 vertices come before it, so the next one is number 5.');
    expect(s[13]).toContain('2 faces in all (2 quads). As fans they make 4 triangles.');
    expect(s[14]).toContain('8 vertices, 0 UVs, 0 normals and 2 faces');

    const g = load('presets/smooth-groups.obj');
    expect(at(g)).toEqual([[0, 38], [0x26, 12], [0x32, 30], [0x32, 363], [0x19d, 4], [0x1a1, 8], [0x32, 30], [0x50, 30], [0x6e, 31], [0x1a1, 175], [0x245, 11]]);
    expect(say(g)[4]).toContain('Smoothing group 1 at 0x19D');
    expect(say(g)[5]).toBe('Read face 1 at 0x1A1: 3 corners, a triangle.');
    expect(say(g)[9]).toBe('Read the other faces the same way, up to the last one at 0x245: 20 faces in all (20 triangles).');

    const c = load('presets/triangles.obj');
    expect(at(c)).toEqual([[0, 38], [0x26, 7], [0x2d, 31], [0x2d, 244], [0x121, 4], [0x125, 8], [0x4c, 30], [0x6a, 32], [0x2d, 31], [0x125, 96], [0x17d, 8]]);
    expect(say(c)[6]).toContain('Corner 1, “2”: vertex 2 is the line at 0x4C');

    const u = load('presets/uv-normals.obj');
    expect(tour(u).length).toBe(16);
    expect(say(u)[4]).toBe('Read normal 1 at 0x121: x -1.0000, y -0.0000, z -0.0000.');
    for (const b of [m, g, c, u]) same(b);
  });

  test('negative indexes count back from the lines read so far; CR LF and a missing last break are said', () => {
    const b = enc('v 0 0 0\r\nv 1 0 0\r\nv 0 1 0\r\nvt 0 0\r\nf -3/-1 -2/1 -1/5');
    expect(at(b)).toEqual([[0, 9], [0, 27], [27, 8], [35, 17], [0, 9], [9, 9], [18, 9], [35, 17]]);
    const s = say(b);
    expect(s[4]).toBe('Corner 1, “-3/-1”: vertex -3 counts back from the 3 read so far: 3 + 1 − 3 = 1, the line at 0x0: 0 0 0, UV -1 = 1.');
    expect(s[6]).toContain('UV 5 names none of the 1 UV read so far');
    expect(s[7]).toContain('It has no line break at the end. Lines end with CR LF.');
    expect(tour(b, 'tr')[4]!.say).toContain('-3 dizini okunan 3 köşeden geriye sayar: 3 + 1 − 3 = 1');
    same(b);
  });

  test('broken faces, short vertices and nameless groups are said as they are', () => {
    const b = enc('g a\nv 0 0\nf 0 x 9 2//\nf 1\ng\no\n');
    const s = say(b);
    expect(s[1]).toBe('Vertex 1 at 0x4 has only 2 numbers: the format requires x, y and z.');
    expect(s[3]).toBe('Corner 1, “0”: “0” is not a vertex index.');
    expect(s[5]).toContain('vertex 9 names none of the 1 vertex read so far');
    expect(s).toContain('Start an unnamed group at 0x1A: the faces after it belong to it. Vertex numbers do not restart: 1 vertex comes before it, so the next one is number 2.');
    expect(s.join(' ')).toContain('2 faces in all (1 quad, 1 with fewer than 3 corners)');
    same(b);
    // a face before any vertex names nothing; a usemtl with no mtllib has no library
    const f = enc('usemtl M\nf 1 2 3 4 5 6 7\nv 1 2 3 4\n');
    expect(say(f)[0]).toContain('no mtllib comes before it');
    expect(say(f)[1]).toContain('5 triangles: (1 2 3), (1 3 4), (1 4 5), …');
    expect(say(f)[2]).toContain('names none of the 0 vertices read so far');
    expect(say(f)).toContain('Read vertex 1 at 0x19: x 1, y 2, z 3, w 4.');
    same(f);
  });

  test('every cut of the sample keeps an honest tour', () => {
    const b = load('sample.obj');
    for (let n = 1; n <= b.length; n++) same(b.subarray(0, n));
    expect(last(b.subarray(0, 0x2f1 + 10))).toContain('It has no line break at the end.');
    expect(say(b.subarray(0, 0x2f1 + 10))[9]).toBe('Face 1 at 0x2F1 has 2 corners: a face needs at least 3. Each corner is vertex/UV/normal, counted from 1.');
    expect(say(b.subarray(0, 0x34 + 5))[2]).toBe('Vertex 1 at 0x34 has only 1 number: the format requires x, y and z.');
    expect(at(b.subarray(0, 19))).toEqual([[0, 19], [0, 19]]);
    expect(last(b.subarray(0, 19))).toBe('The last line at 0x0 ends the file after 1 line: 0 vertices, 0 UVs, 0 normals and 0 faces. It has no line break at the end.');
    expect(tour(new Uint8Array(0))).toEqual([]);
  });

  test('past the line cap the tour says the counts cover only the lines read, quickly', () => {
    const b = enc('v 0 0 0\n'.repeat(300_000));
    const t0 = performance.now();
    const s = say(b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(s[1]).toContain('The lines read hold 20,000.');
    expect(s.at(-1)).toBe('This page reads only the first 20,000 lines: the 2,240,000 bytes from 0x27100 are not counted, so the 20,000 vertices, 0 UVs, 0 normals and 0 faces cover only those lines.');
    same(b);
  });
  test('a lone comment, extra vertex numbers, several group names, forward indexes, mixed line ends and capped faces are said as they are', () => {
    const b = enc('# one\nv 1 2 3 0.5 0.6 0.7\r\nvn 0 0 1 9\ng a b\nf 1 2 3\nv 4 5 6\nv 7 8 9\n');
    const s = say(b);
    expect(s[0]).toBe('Skip the comment at 0x0: a reader ignores a line that starts with #. It says “one”.');
    expect(s[1]).toBe('Read vertex 1 at 0x6: x 1, y 2, z 3, then 3 more numbers: the format defines only an optional w after z.');
    expect(s[2]).toBe('Read normal 1 at 0x1B: x 0, y 0, z 1, then 1 more number the format does not define.');
    expect(s[3]).toBe('Start groups “a”, “b” at 0x26: the faces after it belong to all of them.');
    expect(s.join(' ')).toContain('vertex 2 names none of the 1 vertex read so far.');
    expect(s.join(' ')).not.toContain('requires an earlier');
    expect(say(enc('v 1 2 3\nf +1 1 1\n'))[2]).toBe('Corner 1, “+1”: vertex 1 is the line at 0x0: 1 2 3.');
    expect(s.at(-1)).toContain('Line endings are mixed: 1 of the 7 line breaks are CR LF, the rest LF.');
    expect(tour(b, 'tr').at(-1)!.say).toContain('Satır sonları karışık: 7 satır sonunun 1 tanesi CR LF, kalanı LF.');
    same(b);
    const c = enc('v 0 0 0\nf 1 1 1\n'.repeat(10_001) + 'f 1 1 1\n');
    const f = say(c).find((x) => x.startsWith('Read the other faces'))!;
    expect(f).toContain('up to the last one in the lines read, at');
    expect(f).not.toContain('in all');
    same(c);
  });

  test('mtllib with several files names them all; one name with a space stays one', () => {
    expect(say(enc('mtllib a.mtl b.mtl\n'))[0]).toContain('Note the material libraries “a.mtl b.mtl”');
    expect(say(enc('mtllib my file.mtl\n'))[0]).toContain('Note the material library “my file.mtl”');
    same(enc('mtllib a.mtl b.mtl\n'));
  });
});
