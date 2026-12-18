import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { pcx } from '../src/formats/pcx';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/pcx/' + path));
/** Runs the PCX parser directly: a cut file may no longer match PCX, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  pcx(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const HEADER = [[0, 1], [1, 1], [2, 1], [3, 1], [4, 8], [65, 1], [66, 2]];
const PRESETS = ['sample.pcx', 'presets/grey.pcx', 'presets/mono.pcx', 'presets/rgb.pcx'];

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

/** The sample’s header with `rest` as the image data, edited by `f`. */
function file(rest: number[], f: (b: Uint8Array, v: DataView) => void = () => {}) {
  const b = new Uint8Array(128 + rest.length);
  b.set(load('sample.pcx').subarray(0, 128));
  b.set(rest, 128);
  f(b, new DataView(b.buffer));
  return b;
}

describe('PCX read-order tour', () => {
  test('sample: the header, the first run, the last line, then the 256-colour palette at the end', () => {
    const b = load('sample.pcx');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x80, 2], [0x80, 8], [0xd0, 16], [0xe0, 1], [0xe1, 3]]);
    const s = say(b);
    expect(s[0]).toContain('0x0A, is the ZSoft manufacturer mark');
    expect(s[4]).toContain('width 15 − 0 + 1 = 16, height 7 − 0 + 1 = 8');
    expect(s[5]).toContain('an index into a 256-colour palette');
    expect(s[6]).toContain('1 plane × 16 = 16 bytes. A plane needs ceil(16 × 8 / 8) = 16, exactly that');
    expect(s[7]).toContain('C4, has its top two bits set: a run of 0xC4 & 0x3F = 4 copies of the next byte, 00');
    expect(s[8]).toContain('4 runs and 0 literals in 8 bytes fill the line’s 1 × 16 = 16 bytes, up to 0x88');
    expect(s[9]).toContain('Line 8, the bottom row, starts at 0xD0; the 8 lines give 8 × 16 = 128 bytes from 96 bytes and end at 0xE0, right where the palette marker sits');
    expect(s[10]).toContain('993 − 769 = 0xE0');
    expect(s[11]).toContain('index 0, is entry 0 at 0xE1 + 0 × 3 = 0xE1: 00 00 00, #000000');
    expect(say(b).length).toBe(tour(b, 'tr').length);
    expect(tour(b, 'tr')[7]!.say).toContain('sonraki byte, 00, 0xC4 & 0x3F = 4 kez yazılır');
  });

  test('grey starts with a literal; mono reads its two colours from the header; rgb has three planes and no palette', () => {
    const grey = load('presets/grey.pcx');
    expect(at(grey)).toEqual([...HEADER, [0x80, 1], [0x80, 20], [0x10c, 20], [0x120, 1], [0x121, 3]]);
    expect(say(grey)[7]).toContain('00, is below 0xC0: one literal byte');
    expect(say(grey)[8]).toContain('4 runs and 12 literals in 20 bytes');

    const mono = load('presets/mono.pcx');
    expect(at(mono)).toEqual([...HEADER, [0x10, 6], [0x80, 2], [0x80, 2], [0x8e, 2]]);
    const m = say(mono);
    expect(m[5]).toContain('a two-colour image');
    expect(m[7]).toContain('for a two-colour image the specification does not say whether it applies. Entries 0 and 1 are 00 00 00, #000000 and 00 00 00, #000000. They are the same colour');
    expect(m[7]).not.toContain('The colours come from');
    expect(m[8]).toContain('2 copies of the next byte, 33');
    expect(m[10]).toContain('end at 0x90, the end of the file');

    const rgb = load('presets/rgb.pcx');
    expect(at(rgb)).toEqual([...HEADER, [0x80, 2], [0x80, 16], [0x15b, 53]]);
    expect(say(rgb)[5]).toContain('3 colour planes of 8 bits: each line stores the red bytes of the row, then the green, then the blue');
    expect(say(rgb)[8]).toContain('8 runs and 0 literals in 16 bytes fill the line’s 3 × 16 = 48 bytes, the planes one after another');
    expect(say(rgb)[9]).toContain('8 × 48 = 384 bytes from 272 bytes and end at 0x190, the end of the file');
    for (const p of PRESETS) same(load(p));
  });

  test('a cut file: no header, no scan lines, a cut first line, missing rows, a lost palette', () => {
    const b = load('sample.pcx');
    expect(at(b.slice(0, 50))).toEqual([[0, 50]]);
    expect(say(b.slice(0, 50))[0]).toContain('only 50 bytes long; the header needs 128');
    expect(at(b.slice(0, 128))).toEqual([...HEADER, [0, 128]]);
    expect(say(b.slice(0, 128))[7]).toContain('the file ends there: there are none to read');
    expect(at(b.slice(0, 133))).toEqual([...HEADER, [0x80, 2], [0x80, 5], [132, 1]]);
    expect(say(b.slice(0, 133))[8]).toContain('3 runs and 0 literals in 5 bytes give only 12 of the line’s 16 bytes: the data ends at 0x85');
    expect(say(b.slice(0, 133))[9]).toContain('the file is only 133 bytes: there is no palette');
    expect(at(b.slice(0, 200))).toEqual([...HEADER, [0x80, 2], [0x80, 8], [0xc0, 8], [199, 1]]);
    expect(say(b.slice(0, 200))[9]).toContain('the data ends at 0xC8 after 6 whole lines: the bottom of the image is missing');
    const short = b.slice(0, b.length - 1);
    expect(at(short).slice(-2)).toEqual([[0xd0, 16], [0xdf, 1]]);
    expect(say(short).at(-2)).toContain('the 768 bytes after them are not image data');
    expect(say(short).at(-1)).toContain('at 0xDF, is 0x04, not the 0x0C marker');
    for (const n of [0, 1, 50, 127, 128, 129, 133, 200, 224, 500, 992]) same(b.slice(0, n || 1));
  });

  test('hostile headers: an empty window, no bytes per line, a huge height, version 3, planes of bits, plain lines, a run past the line', () => {
    expect(say(file([], (b) => b.set([5, 0, 0, 0, 0, 0], 4))).join(' ')).toContain('Xmax is below Xmin, so the image has no pixels');
    const zero = file([1, 2, 3], (_, v) => v.setUint16(66, 0, true));
    expect(at(zero)).toEqual(HEADER);
    const tall = file([0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc0], (_, v) => v.setUint16(10, 65535, true));
    expect(say(tall).join(' ')).toContain('The image needs 65,536, but the data ends at 0x89 after 1 whole line');
    const v3 = file([0x12, 0xc8, 0x34], (b, v) => { b[1] = 3; b[3] = 4; v.setUint16(66, 8, true); });
    expect(at(v3)[7]).toEqual([16, 48]);
    expect(say(v3)[7]).toContain('Version 3 stores no palette information');
    expect(say(v3)[8]).toContain('12, is below 0xC0: one literal byte');
    const ega = file([0x12, 0xc8, 0x34], (b, v) => { b[3] = 1; b[65] = 4; v.setUint16(66, 2, true); });
    expect(at(ega)[7]).toEqual([16, 3]);
    expect(say(ega)[5]).toContain('4 bits per pixel, one from each plane, an index into 16 colours of the header palette');
    const raw = file([...Array(32).keys()], (b, v) => { b[2] = 0; v.setUint16(10, 1, true); });
    expect(at(raw).slice(7)).toEqual([[0x80, 16], [0x90, 16], [159, 1]]);
    expect(say(raw)[8]).toContain('Read the other lines the same way');
    const spill = file([0xff, 7, 1], (_, v) => v.setUint16(10, 1, true));
    expect(say(spill)[8]).toContain('The last run gives 47 bytes more than the line needs');
    expect(say(spill)[9]).toContain('the 1 byte after them is not image data');
    const cut = file([0xc4]);
    expect(say(cut)[7]).toContain('but the data ends before that byte');
    for (const b of [zero, tall, v3, ega, raw, spill, cut]) same(b);
  });

  test('regressions: a run cut before its value byte, a short plain line, CGA, bits per plane, 0 bits, too many planes', () => {
    const lost = load('sample.pcx').slice(0, 135);
    expect(say(lost)[8]).toContain('end inside a run: the data ends at 0x87 before the value byte of the last run, so the line is cut short');
    expect(say(lost).join(' ')).not.toContain('fill the line');
    expect(at(lost)).toEqual([...HEADER, [0x80, 2], [0x80, 7], [0x86, 1]]);
    const lost2 = file([0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc4, 0, 0xc4], (_, v) => v.setUint16(10, 1, true));
    expect(say(lost2)[9]).toContain('after 1 whole line, before the value byte of the last run of line 2');
    const plain = file([1, 2, 3], (b) => { b[2] = 0; });
    expect(say(plain)[7]).toContain('is stored as it is from 0x80, but there are only 3 of the line’s 16 bytes');
    expect(tour(plain, 'tr')[7]!.say).toContain('ama satırın 16 byte’ından yalnızca 3 tanesi var');
    const cga = file([0x12], (b, v) => { b[3] = 2; b[16] = 0x30; b[19] = 0xa0; v.setUint16(66, 4, true); });
    expect(at(cga)[7]).toEqual([16, 4]);
    expect(say(cga)[7]).toContain('CGA settings, not RGB entries. The top 4 bits of 0x10 give the background colour, 3; the top 3 bits of 0x13, 5,');
    const p2 = file([0x12], (b, v) => { b[3] = 2; b[65] = 2; v.setUint16(66, 4, true); });
    expect(say(p2)[5]).toContain('4 bits per pixel, 2 from each plane');
    const none = file([0x12], (b) => { b[3] = 0; });
    expect(say(none)[5]).toContain('0 bits per pixel: the pixels carry no value');
    expect(say(none).join(' ')).not.toContain('header palette');
    const many = file([0x12], (b) => { b[65] = 9; });
    expect(say(many)[5]).toContain('72 bits per pixel in all');
    for (const b of [lost, lost2, plain, cga, p2, none, many]) same(b);
  });
});
