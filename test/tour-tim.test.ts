import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { tim } from '../src/formats/tim';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/tim/' + path));
/** Runs the TIM parser directly: a cut or damaged file may no longer match TIM, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  tim(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put16 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint16(o, v, true);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const HEAD = [[0, 4], [4, 4]];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  if (!b.length) return expect(en).toEqual([]);
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('TIM read-order tour', () => {
  test('sample: the header, the CLUT block and its first colour, the image block, the first pixel byte, the last row', () => {
    const b = load('sample.tim');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEAD, [8, 4], [12, 4], [16, 4], [0x14, 2], [0x34, 4], [0x38, 4], [0x3c, 4], [0x40, 1], [0x78, 8]]);
    const s = say(b);
    expect(s[1]).toContain('pixel mode 0, 4-bit indexed. Bit 3 is set');
    expect(s[2]).toContain('44 bytes');
    expect(s[3]).toContain('x 0, y 480');
    expect(s[4]).toContain('16 colours per CLUT × 1 CLUT = 16 entries of 2 bytes, 32 bytes. That matches the block length: 44 − 12 = 32.');
    expect(s[5]).toContain('0x0: black with the STP bit clear');
    expect(s[6]).toContain('image block starts at 0x34');
    expect(s[8]).toContain('4 × 4 = 16 pixels per row. There are 8 rows of 4 × 2 = 8 bytes, 64 bytes in all');
    expect(s[9]).toContain('the low nibble, 0, is the first pixel’s index, the high nibble, 1');
    expect(s[9]).toContain('index 0 is the colour read at 0x14');
    expect(s[10]).toBe('The last row, row 7, starts at 0x40 + 7 × 8 = 0x78 and ends at 0x80, the end of the file.');
    expect(say(b).join()).not.toBe(tour(b, 'tr').map((x) => x.say).join());
    same(b);
  });

  test('8-bit: a 256-colour CLUT, the first index, the last row', () => {
    const b = load('presets/8bit.tim');
    expect(at(b)).toEqual([...HEAD, [8, 4], [12, 4], [16, 4], [0x14, 2], [0x214, 4], [0x218, 4], [0x21c, 4], [0x220, 1], [0x238, 8]]);
    const s = say(b);
    expect(s[4]).toContain('256 colours per CLUT × 1 CLUT = 256 entries of 2 bytes, 512 bytes');
    expect(s[5]).toContain('0x3E0: red 0, green 31, blue 0 of 31, STP bit 0');
    expect(s[8]).toContain('4 × 2 = 8 pixels per row');
    expect(s[9]).toContain('the top-left pixel’s index, 0');
    same(b);
  });

  test('16-bit and 24-bit: no CLUT, the first pixel decoded from its own bytes', () => {
    const b16 = load('presets/16bit.tim');
    expect(at(b16)).toEqual([...HEAD, [8, 4], [12, 4], [16, 4], [0x14, 2], [0x2c, 8]]);
    expect(say(b16)[1]).toContain('Bit 3 is clear, so the image block starts at 0x8');
    expect(say(b16)[5]).toContain('0x4000: red 0, green 0, blue 16 of 31, STP bit 0');
    same(b16);
    const b24 = load('presets/24bit.tim');
    expect(at(b24)).toEqual([...HEAD, [8, 4], [12, 4], [16, 4], [0x14, 3], [0x20, 12]]);
    expect(say(b24)[4]).toContain('12 bytes; at 3 bytes a pixel that is 12 / 3 = 4 pixels per row.');
    expect(say(b24)[5]).toContain('00 0A 14: red, green, blue, so #000A14');
    same(b24);
  });

  test('a non-zero index looks its colour up in the first CLUT; an index past the CLUT, or no CLUT, is said so', () => {
    const b = load('sample.tim');
    b[0x40] = 0x23;
    expect(at(b).slice(9)).toEqual([[0x40, 1], [0x1a, 2], [0x78, 8]]);
    expect(say(b)[10]).toContain('index 3 is at 0x14 + 3 × 2 = 0x1A: 0x64C6: red 6, green 6, blue 25 of 31');
    same(b);
    const few = load('sample.tim');
    few[0x40] = 0x0f;
    put16(few, 16, 8);
    expect(say(few)[9]).toContain('Index 15 is past the 8 colours of a CLUT.');
    same(few);
    const none = load('sample.tim');
    none[4] = 0;
    expect(say(none)[1]).toContain('Bit 3 is clear');
    same(none);
    const noClut = load('presets/8bit.tim').slice(0x214 - 8);
    noClut.set([0x10, 0, 0, 0, 1, 0, 0, 0]);
    expect(say(noClut)[5]).toContain('The flags name no CLUT block');
    same(noClut);
  });

  test('cut short at every length: the tour stops honestly where the bytes end', () => {
    for (const f of ['sample.tim', 'presets/8bit.tim', 'presets/16bit.tim', 'presets/24bit.tim']) {
      const b = load(f);
      for (let n = 0; n <= b.length; n++) same(b.subarray(0, n));
    }
    const b = load('sample.tim');
    expect(at(b.subarray(0, 6))).toEqual([[0, 6]]);
    expect(last(b.subarray(0, 6))).toContain('only 6 bytes long');
    expect(at(b.subarray(0, 8)).at(-1)).toEqual([7, 1]);
    expect(last(b.subarray(0, 8))).toContain('at 0x8, where the CLUT block should start');
    expect(at(b.subarray(0, 0x10)).at(-1)).toEqual([8, 8]);
    expect(last(b.subarray(0, 0x10))).toContain('needs 12 bytes, but only 8 bytes are left');
    expect(last(b.subarray(0, 0x34))).toContain('at 0x34, where the image block should start');
    expect(say(b.subarray(0, 0x50))[8]).toContain('The data would end at 0x80, but the file ends at 0x50: it is 48 bytes short.');
    expect(at(b.subarray(0, 0x50)).at(-1)).toEqual([0x40, 16]);
    expect(last(b.subarray(0, 0x50))).toContain('16 bytes into the pixels: 2 of the 8 rows are whole');
  });

  test('damage: a wrong ID, an unknown mode, reserved bits, bad lengths, a hostile CLUT length, no pixels, trailing data', () => {
    const s = load('sample.tim');
    const id = s.slice();
    id[1] = 1;
    expect(at(id)).toEqual([[0, 4]]);
    expect(last(id)).toBe('Read the first 4 bytes, 10 01 00 00, as a little-endian 32-bit value: 0x110, not 0x10, the ID of a plain TIM, so the walk stops here.');
    same(id);
    const m = s.slice();
    m[4] = 0x0d;
    m[5] = 1;
    expect(say(m)[1]).toContain('pixel mode 5, which the format does not define (0-4)');
    expect(say(m)[1]).toContain('The bits above bit 3, 0x100, are reserved');
    expect(say(m)[8]).toContain('no fixed number of pixels per unit');
    expect(at(m)[9]).toEqual([0x40, 2]);
    same(m);
    const short = s.slice();
    put32(short, 8, 4);
    expect(say(short)[2]).toContain('shorter than the header itself');
    expect(say(short)[4]).toContain('Take the data size from these instead.');
    expect(at(short)[6]).toEqual([0x34, 4]);
    same(short);
    const off = s.slice();
    put32(off, 0x34, 100);
    expect(say(off)[8]).toContain('The block length leaves 100 − 12 = 88 instead');
    same(off);
    const huge = s.slice();
    put32(huge, 8, 0xffffffff);
    expect(at(huge).at(-1)).toEqual([0x7f, 1]);
    expect(last(huge)).toContain('The image block should start at 0x100000007, but the file ends');
    same(huge);
    const flat = s.slice();
    put16(flat, 0x3e, 0);
    expect(last(flat)).toBe('The image has no pixels, so there is nothing more to read.');
    same(flat);
    const odd = load('presets/24bit.tim');
    put16(odd, 16, 5);
    expect(say(odd)[4]).toContain('10 / 3 = 3 pixels per row, with 1 byte left over.');
    same(odd);
    const tail = new Uint8Array(s.length + 5);
    tail.set(s);
    expect(at(tail).at(-1)).toEqual([0x80, 5]);
    expect(last(tail)).toBe('The image block ends at 0x80; a TIM ends there, so the 5 bytes after it lie outside the block.');
    same(tail);
  });

  test('a CLUT entry is looked up only inside the CLUT block’s own data', () => {
    // CLUT length 12: no entries, the next 4 bytes are the image block's length, not a colour
    const none = load('sample.tim');
    put32(none, 8, 12);
    const b = new Uint8Array([...none.subarray(0, 0x14), ...none.subarray(0x34)]);
    expect(at(b)[5]).toEqual([0x14, 4]);
    expect(say(b)[5]).toContain('image block starts at 0x14');
    expect(say(b)[8]).toContain('Entry 0 of the first CLUT is not in this file’s CLUT data.');
    same(b);
    // CLUT length 16: only entries 0 and 1 are there
    const s = load('sample.tim');
    put32(s, 8, 16);
    s[0x40] = 0x05;
    const two = new Uint8Array([...s.subarray(0, 0x18), ...s.subarray(0x34)]);
    expect(say(two)[9]).toContain('Entry 5 of the first CLUT is not in this file’s CLUT data.');
    expect(at(two)).not.toContainEqual([0x1e, 2]);
    expect(say(two)[5]).toContain('entry 0 at 0x14');
    same(two);
  });

  test('an image length shorter than its rows: the rows still run on, the bytes after the block are only outside the block', () => {
    const b = load('sample.tim');
    put32(b, 0x34, 12 + 32);
    expect(at(b).slice(-2)).toEqual([[0x78, 8], [0x60, 32]]);
    expect(last(b)).toBe('By its length the image block ends at 0x60, before its rows end at 0x80; the 32 bytes after 0x60 lie outside the block.');
    same(b);
  });
});
