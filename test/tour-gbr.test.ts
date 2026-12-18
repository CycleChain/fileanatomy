import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { gbr } from '../src/formats/gbr';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/gbr/' + path));
/** Runs the GBR parser directly: a cut brush no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  gbr(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0);
const PRESETS = ['sample.gbr', 'presets/rgba.gbr', 'presets/utf8-name.gbr', 'presets/version1.gbr'];
const HEAD = [[0, 4], [4, 4], [8, 8], [16, 4]];
const V2 = [...HEAD, [0x14, 4], [0x18, 4]];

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

describe('GBR read-order tour', () => {
  test('sample: header, magic, spacing, name, then the pixels at the header size', () => {
    const b = load('sample.gbr');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...V2, [0x1c, 19], [0x2f, 144], [0x2f, 1], [0xb3, 12]]);
    const s = say(b);
    expect(s[0]).toContain('big-endian like every number in the header: 47 bytes');
    expect(s[1]).toContain('Version 2: the magic and the spacing follow the common fields, so the fixed header is 28 bytes');
    expect(s[2]).toBe('Width 12, height 12: 12 × 12 = 144 pixels.');
    expect(s[3]).toContain('1 byte per pixel: a greyscale mask');
    expect(s[4]).toContain('“GIMP”');
    expect(s[5]).toContain('Spacing 25: by default, stamps along a stroke are 25 % of the brush width apart');
    expect(s[6]).toBe('The name fills 0x1C up to the header size, 47 − 28 = 19 bytes: “File Anatomy round”, ended by the zero byte at 0x2E.');
    expect(s[7]).toContain('12 × 12 × 1 = 144 bytes, row by row from the top, and end at 0x2F + 144 = 0xBF');
    expect(s[8]).toContain('00, is the top-left pixel: 0 of 255, so the brush paints nothing there');
    expect(s[9]).toBe('The last row, at 0x2F + 11 × 12 = 0xB3, is the bottom of the brush. The pixel data ends at 0xBF, the end of the file.');
    expect(tour(b, 'tr')[6]!.say).toContain('47 − 28 = 19 byte: “File Anatomy round”; 0x2E konumundaki sıfır byte onu bitirir');
    same(b);
  });

  test('RGBA: four bytes per pixel and the first pixel’s channels', () => {
    const b = load('presets/rgba.gbr');
    expect(at(b)).toEqual([...V2, [0x1c, 20], [0x30, 144], [0x30, 4], [0xa8, 24]]);
    const s = say(b);
    expect(s[3]).toContain('4 bytes per pixel: red, green, blue and alpha');
    expect(s[5]).toContain('Spacing 50');
    expect(s[7]).toContain('6 × 6 × 4 = 144 bytes');
    expect(s[8]).toBe('The first 4 bytes, 00 00 C8 00, are the top-left pixel: red 0, green 0, blue 200, alpha 0.');
    expect(s[9]).toContain('0x30 + 5 × 24 = 0xA8');
    same(b);
  });

  test('UTF-8 name: the header size counts its bytes, not its letters', () => {
    const b = load('presets/utf8-name.gbr');
    expect(at(b)).toEqual([...V2, [0x1c, 20], [0x30, 16], [0x30, 1], [0x3c, 4]]);
    expect(say(b)[6]).toContain('48 − 28 = 20 bytes: “Fırça çiçek ✿”, ended by the zero byte at 0x2F');
    expect(say(b)[8]).toContain('FF, is the top-left pixel: the brush paints there at strength 255 of 255');
    same(b);
  });

  test('version 1: no magic and no spacing, the name at 0x14', () => {
    const b = load('presets/version1.gbr');
    expect(at(b)).toEqual([...HEAD, [0x14, 10], [0x1e, 64], [0x1e, 1], [0x56, 8]]);
    const s = say(b);
    expect(s[1]).toContain('Version 1: the old layout without the magic and the spacing, so the fixed header is 20 bytes');
    expect(s[4]).toContain('30 − 20 = 10 bytes: “Old brush”, ended by the zero byte at 0x1D');
    expect(s[7]).toContain('0x1E + 7 × 8 = 0x56');
    same(b);
  });

  test('a cut brush says where it stops', () => {
    const b = load('sample.gbr');
    expect(last(b.slice(0, 0x40))).toBe('The 12 rows need up to 0xBF, but the file ends at 0x40: only 1 whole row is here, so the bottom of the brush is missing.');
    expect(at(b.slice(0, 0x40)).at(-1)).toEqual([0x3b, 5]);
    expect(at(b.slice(0, 0x2f)).at(-1)).toEqual([0, 4]);
    expect(last(b.slice(0, 0x2f))).toContain('but the file ends there: there are none to read');
    expect(last(b.slice(0, 0x24))).toBe('The name fills 0x1C up to the header size, 47 − 28 = 19 bytes, but the file ends at 0x24, inside it, after “File Ana”.');
    expect(at(b.slice(0, 0x1a)).at(-1)).toEqual([0x14, 6]);
    expect(last(b.slice(0, 0x1a))).toContain('the file ends at 0x1A');
    expect(last(b.slice(0, 10))).toContain('only 10 bytes long');
    for (let n = 1; n <= b.length; n++) same(b.slice(0, n));
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n++) same(whole.slice(0, n));
    }
  });

  test('trailing bytes, no pixels, a bad magic, an unknown version and odd header sizes', () => {
    const tail = new Uint8Array([...load('sample.gbr'), 1, 2, 3]);
    expect(at(tail).slice(-2)).toEqual([[0xb3, 12], [0xbf, 3]]);
    expect(last(tail)).toContain('The file goes on for 3 bytes after the last pixel, up to 0xC2');
    const empty = load('sample.gbr');
    put32(empty, 8, 0);
    expect(say(empty)[2]).toContain('the brush has no pixels');
    expect(at(empty).at(-1)).toEqual([0x2f, 144]);
    expect(last(empty)).toContain('With no pixel bytes, the brush ends at the header size, 0x2F; the 144 bytes after it');
    const gpat = load('sample.gbr');
    gpat.set([0x47, 0x50, 0x41, 0x54], 20);
    expect(last(gpat)).toContain('read “GPAT”, but a version 2 brush must have “GIMP” there');
    expect(at(gpat).length).toBe(5);
    const v3 = load('sample.gbr');
    put32(v3, 4, 3);
    expect(at(v3)).toEqual(HEAD);
    expect(say(v3)[1]).toContain('a CinePaint variant of version 2 that gbr.txt describes');
    expect(say(v3)[3]).toBe('Data format 1: gbr.txt names only 18, 16-bit floats, for version 3.');
    const small = load('sample.gbr');
    put32(small, 0, 10);
    expect(last(small)).toContain('The header size, 10 bytes, is smaller than the 28-byte fixed header');
    const bare = load('sample.gbr');
    put32(bare, 0, 28);
    expect(say(bare)[6]).toContain('there are no name bytes');
    expect(at(bare)[7]).toEqual([0x1c, 144]);
    const nozero = load('presets/version1.gbr');
    nozero[0x1d] = 0x21;
    expect(say(nozero)[4]).toContain('“Old brush!”, with no zero byte at its end; GIMP’s loader drops the last name byte');
    const pad = load('sample.gbr');
    pad[0x2a] = 0;
    expect(say(pad)[6]).toContain('“File Anatomy r”, ended by the zero byte at 0x2A. The 4 bytes after it, up to the header size, are not part of the name');
    const odd = load('sample.gbr');
    put32(odd, 16, 3);
    expect(say(odd)[3]).toContain('3 bytes per pixel: the format defines 1 (greyscale) and 4 (RGBA)');
    expect(at(odd).at(-1)).toEqual([0xbe, 1]);
    expect(last(odd)).toContain('The 12 rows need up to 0x1DF, but the file ends at 0xBF: only 4 whole rows are here');
    for (const b of [tail, empty, gpat, v3, small, bare, nozero, pad, odd]) same(b);
  });

  test('regressions: unknown version, a header size past the end, one cut row, a .gpb pattern tail', () => {
    const v4 = load('sample.gbr');
    put32(v4, 4, 4);
    expect(say(v4)[1]).toContain('gbr.txt describes only versions 1, 2 and 3');
    // the name ends cleanly but the header size runs past the file: the tour must say the pixels are missing
    const far = load('sample.gbr');
    put32(far, 0, 0xffffffff);
    expect(last(far)).toContain('4,294,967,295 − 28 = 4,294,967,267 bytes');
    expect(last(far)).toContain('The file ends at 0xBF, before the header size, so the pixels are missing.');
    expect(tour(far, 'tr').at(-1)!.say).toContain('4.294.967.295 − 28');
    const one = load('sample.gbr');
    put32(one, 8, 144);
    put32(one, 12, 1);
    expect(last(one.slice(0, 0x40))).toContain('The single row needs up to 0xBF');
    const gpb = new Uint8Array([...load('sample.gbr'), ...new Uint8Array(20), 0x47, 0x50, 0x41, 0x54]);
    expect(last(gpb)).toContain('“GPAT” at 0xD3 starts a GIMP pattern, the old .gpb layout');
    for (const b of [v4, far, one, one.slice(0, 0x40), gpb]) same(b);
  });

  test('hostile sizes do not throw or run long, and keep exact arithmetic', () => {
    const b = load('sample.gbr');
    put32(b, 0, 0xffffffff);
    put32(b, 8, 0xffffffff);
    put32(b, 12, 0xffffffff);
    put32(b, 16, 0xffffffff);
    const start = performance.now();
    same(b);
    const h = load('sample.gbr');
    put32(h, 8, 0xffffffff);
    put32(h, 12, 0xffffffff);
    put32(h, 16, 4);
    expect(say(h)[7]).toContain('4,294,967,295 × 4,294,967,295 × 4 = 73,786,976,260,478,468,100 bytes');
    expect(last(h)).toContain('only 0 whole rows are here');
    same(h);
    const big = new Uint8Array(4 << 20);
    big.set(load('sample.gbr').subarray(0, 0x2f));
    put32(big, 8, 0xffff);
    put32(big, 12, 0xffff);
    same(big);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
