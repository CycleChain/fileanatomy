import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { md2 } from '../src/formats/md2';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/md2/' + path));
/** Runs the MD2 parser directly, so a file with a broken version still has a tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  md2(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setInt32(o, v, true);
const PRESETS = ['sample.md2', 'presets/fans-no-skin.md2', 'presets/two-frames.md2'];
const HEADER = [[0, 8], [8, 8], [20, 24], [16, 4], [44, 20]];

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

describe('MD2 read-order tour', () => {
  test('sample: the header, then the lumps in the order Quake II loads them, skins last', () => {
    const b = load('sample.md2');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x84, 16], [0x94, 48], [0xc4, 24], [0xdc, 16], [0xec, 4], [0xfc, 4], [0x100, 72], [0x148, 4], [0x44, 64], [64, 4]]);
    const s = say(b);
    expect(s[2]).toBe('Read the counts: 1 skin, 4 vertices, 4 texture coordinates, 4 triangles, 20 GL command words, 1 frame.');
    expect(s[3]).toContain('56 bytes, against 40 + 4 × 4 vertices = 56: they match');
    expect(s[4]).toContain('skins 0x44, texture coordinates 0x84, triangles 0x94, frames 0xC4, GL commands 0xFC');
    expect(s[5]).toContain('The first is s 0, t 0; divided by 64 and 64 that is (0, 0).');
    expect(s[6]).toContain('joins vertices 0, 1, 2 with texture coordinates 0, 1, 2.');
    expect(s[7]).toContain('scale 0.00784314, 0.00784314, 0.00784314, translate −1, −1, −1');
    expect(s[8]).toContain('“tetra01”');
    expect(s[9]).toContain('bytes 255, 255, 255, normal index 3. Position = byte × scale + translate: x 255 × 0.00784314 − 1 = 1');
    expect(s[10]).toContain('6, positive, so a triangle strip of 6 vertices follows');
    expect(s[12]).toBe('After 1 command (1 strip, 0 fans, 6 vertices), the 0 at 0x148 ends the list: it is the last of the 20 words.');
    expect(s[13]).toContain('“models/tetra/skin.pcx”');
    expect(last(b)).toContain('0x14C, against the file size, 332 bytes: they match');
    same(b);
  });

  test('fans, no skin: negative counts are fans, and the skin step names the zero count', () => {
    const b = load('presets/fans-no-skin.md2');
    expect(at(b).slice(5)).toEqual([[0x44, 16], [0x54, 48], [0x84, 24], [0x9c, 16], [0xac, 4], [0xbc, 4], [0xc0, 60], [0x124, 4], [20, 4], [64, 4]]);
    const s = say(b);
    expect(s[10]).toContain('−5, negative, so a triangle fan of 5 vertices follows');
    expect(s[12]).toContain('After 2 commands (0 strips, 2 fans, 8 vertices), the 0 at 0x124 ends the list: it is the last of the 27 words.');
    expect(s[13]).toContain('The skin count is 0');
    same(b);
  });

  test('two frames: the last frame is found by the frame size', () => {
    const b = load('presets/two-frames.md2');
    expect(at(b).slice(10, 12)).toEqual([[0xfc, 40], [0x134, 4]]);
    expect(say(b)[10]).toBe('The other frames follow every 56 bytes. The last, frame 1 at 0xC4 + 1 × 56 = 0xFC, is “tetra02”: scale 0.00784314, 0.00784314, 0.0156863, translate −1, −1, −2.');
    expect(tour(b)).toHaveLength(16);
    same(b);
  });

  test('cut files say where the lumps stop', () => {
    const b = load('sample.md2');
    expect(last(b.slice(0, 40))).toContain('only 40 bytes long; the header needs 68');
    expect(at(b.slice(0, 40))).toEqual([[0, 40]]);
    // cut inside the triangles: 2 of 4 whole, frames and GL commands past the end
    const tri = b.slice(0, 0x94 + 30);
    expect(say(tri)[6]).toContain('They should end at 0xC4, but the file ends at 0xB2: only 2 whole are here.');
    expect(say(tri)[7]).toContain('The frames offset, 0xC4, points past the end of the file at 0xB2');
    expect(at(tri)[7]).toEqual([56, 4]);
    expect(last(tri)).toContain('the model should end 154 bytes past the end of the file, so the file is cut');
    // cut inside frame 0's vertices
    const fr = b.slice(0, 0xee);
    expect(say(fr)).toContainEqual(expect.stringContaining('the file ends at 0xEE before the first whole one'));
    expect(say(fr)).toContainEqual(expect.stringContaining('should end at 0xFC, but the file ends at 0xEE: only 0 whole frames are here'));
    // cut inside the GL commands: no end marker
    const gl = b.slice(0, 0x130);
    expect(say(gl)).toContainEqual('After 1 command (1 strip, 0 fans, 6 vertices), no 0 ends the list inside its 20 words, up to 0x14C; the file ends at 0x130.');
    for (const x of [tri, fr, gl]) same(x);
  });

  test('broken headers: a wrong version stops, zero counts and bad offsets are said', () => {
    const v = load('sample.md2');
    v[4] = 7;
    expect(at(v)).toEqual([[0, 8]]);
    expect(last(v)).toContain('7, not 8. Quake II refuses the model');
    const z = load('sample.md2');
    put32(z, 40, 0); // no frames
    put32(z, 48, 10); // texture coordinates inside the header
    expect(say(z)[2]).toContain('Quake II refuses a model with no frames.');
    expect(say(z)[5]).toContain('The texture coordinates offset, 0xA, points inside the 68-byte header');
    expect(at(z)[5]).toEqual([48, 4]);
    expect(say(z).join(' ')).not.toContain('frame 0');
    const fs = load('sample.md2');
    put32(fs, 16, 20);
    expect(say(fs)[3]).toContain('the frame size is too small');
    expect(say(fs)).toContainEqual(expect.stringContaining('A frame needs at least 40 bytes'));
    const big = load('sample.md2');
    put32(big, 16, 64);
    expect(say(big)[3]).toContain('each frame has 8 bytes past its vertices');
    const tall = load('sample.md2');
    put32(tall, 12, 481);
    expect(say(tall)[1]).toContain('refuses skins taller than 480');
    const ix = load('sample.md2');
    ix[0x94] = 9;
    expect(say(ix)[6]).toContain('but an index is past the 4 vertices or 4 texture coordinates');
    const end = load('sample.md2');
    put32(end, 64, 0x100);
    expect(last(end)).toContain('the 76 bytes after it are not part of the model');
    for (const x of [z, fs, big, tall, ix, end]) same(x);
  });

  test('negative counts and offsets are said as they are, not as hex or zero', () => {
    const b = load('sample.md2');
    put32(b, 20, -1); // skins
    put32(b, 24, -1); // vertices
    put32(b, 36, 1); // one GL word: the first command's vertices lie outside the list
    put32(b, 48, -8); // texture coordinates offset
    put32(b, 64, -4); // end offset
    const s = say(b);
    expect(s.join(' ')).not.toContain('0x-');
    expect(s[3]).toBe('Read the frame size, 56 bytes. With −1 vertices there is no size to check it against.');
    expect(s[4]).toContain('texture coordinates −8,');
    expect(s[5]).toBe('The texture coordinates offset, −8, points before the start of the file, so there are no texture coordinates to read.');
    expect(s).not.toContainEqual(expect.stringContaining('Each vertex is s and t'));
    expect(s).toContainEqual(expect.stringContaining('no 0 ends the list inside its 1 word, up to 0x100.'));
    expect(s).toContainEqual('Load the skins last. The skin count is −1, so the file names no skin image.');
    expect(last(b)).toContain('−4, against the file size, 332 bytes: it points before the end of the 68-byte header');
    same(b);
    const one = load('sample.md2');
    put32(one, 24, 1);
    expect(say(one)[3]).toContain('against 40 + 4 × 1 vertex = 44');
    put32(one, 24, 5);
    expect(say(one)[3]).toContain('the frame size is too small, so each frame’s vertices run past its end.');
    same(one);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('hostile counts, sizes and floats do not throw or run long', () => {
    for (const p of PRESETS) {
      for (const o of [16, 20, 24, 28, 32, 36, 40]) {
        for (const v of [-1, 0x7fffffff, -0x80000000]) {
          const b = load(p);
          put32(b, o, v);
          same(b);
        }
      }
      const b = load(p);
      b.fill(0xff, 0x44); // NaN floats, -1 GL counts
      const start = performance.now();
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const big = new Uint8Array(4 << 20);
    big.set(load('sample.md2').subarray(0, 68));
    put32(big, 36, 1 << 20);
    put32(big, 60, 68);
    const start = performance.now();
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
