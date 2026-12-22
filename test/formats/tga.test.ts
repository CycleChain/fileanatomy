import { describe, expect, test } from 'bun:test';
import { tga, tgaMatch } from '../../src/formats/tga';
import { FORMATS } from '../../src/formats';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { colourAt } from '../../src/core/raster';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** An uncompressed header with no footer. */
function raw(type: number, w: number, h: number, depth: number, cm = 0, cmLen = 0, cmBits = 0) {
  const pix = w * h * Math.ceil(depth / 8) + cmLen * Math.ceil(cmBits / 8);
  const b = new Uint8Array(18 + pix);
  const v = new DataView(b.buffer);
  b[1] = cm;
  b[2] = type;
  v.setUint16(5, cmLen, true);
  b[7] = cmBits;
  v.setUint16(12, w, true);
  v.setUint16(14, h, true);
  b[16] = depth;
  return b;
}

describe('tga', () => {
  test('sample: header, image ID, RLE packets, extension area, footer', async () => {
    const b = await load('tga/sample.tga');
    expect(tgaMatch(b)).toBe(true);
    const m = run(tga, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Image type')?.val).toBe('10 (true-colour, RLE)');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Height')?.val).toBe('4 px');
    expect(field(m, 'Image descriptor')?.val).toBe('0x20: 0 alpha bits, top to bottom');
    expect(field(m, 'Image ID')?.val).toBe('File Anatomy');
    expect(m.fields.filter((f) => f.name === 'RLE packet')).toHaveLength(8);
    expect(field(m, 'RLE packet')?.val).toBe('run of 8 × 1 pixel');
    expect(field(m, 'Date and time')?.val).toBe('2026-01-01 00:00:00');
    expect(field(m, 'Software ID')?.val).toBe('File Anatomy');
    expect(field(m, 'Extension area offset')?.val).toBe('0x47');
    expect(field(m, 'Signature')?.val).toBe('TRUEVISION-XFILE.');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Image ID', 'Pixel data', 'Extension area', 'Footer']);
  });

  test('uncompressed true-colour and colour-mapped files without a footer', () => {
    const a = raw(2, 3, 2, 24);
    expect(tgaMatch(a)).toBe(true);
    const m = run(tga, a);
    expectCoverage(m, a.length);
    expect(field(m, 'Pixels')?.n).toBe(18);
    const c = raw(1, 2, 2, 8, 1, 4, 24);
    expect(tgaMatch(c)).toBe(true);
    const mc = run(tga, c);
    expectCoverage(mc, c.length);
    expect(field(mc, 'Colour map')?.n).toBe(12);
    expect(field(mc, 'Pixels')?.n).toBe(4);
  });

  test('matcher rejects inconsistent headers and every other sample', async () => {
    expect(tgaMatch(raw(4, 2, 2, 24))).toBe(false); // unknown type
    expect(tgaMatch(raw(2, 0, 2, 24))).toBe(false); // zero width
    expect(tgaMatch(raw(2, 2, 2, 12))).toBe(false); // odd depth
    expect(tgaMatch(raw(2, 2, 2, 24, 1, 4, 24))).toBe(false); // palette on true-colour
    expect(tgaMatch(raw(2, 200, 200, 24).subarray(0, 100))).toBe(false); // too short for its pixels
    for (const f of FORMATS) {
      if (f.key === 'tga') continue;
      expect(tgaMatch(await load(f.sample))).toBe(false);
    }
  });

  test('a long RLE stream is capped and still covered', () => {
    const n = 5000;
    const b = new Uint8Array(18 + n * 4);
    const v = new DataView(b.buffer);
    b[2] = 10;
    v.setUint16(12, n, true);
    v.setUint16(14, 1, true);
    b[16] = 24;
    for (let i = 0; i < n; i++) b[18 + i * 4] = 0x80; // runs of one pixel
    const m = run(tga, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'RLE packet')).toHaveLength(2000);
    expect(field(m, 'More RLE packets')?.n).toBe(3000 * 4);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('tga/sample.tga');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(tga, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(tga, c), c.length);
  });
});

/** A TGA 2.0 file: `body` after the 18-byte header, then an extension area when `ext` gives its last fields, then the footer. */
function v2(head: Uint8Array, body: number[], ext: { stamp?: number; attr?: number; letter?: number } | null, dev = 0) {
  const at = 18 + body.length;
  const b = new Uint8Array(at + (ext ? 495 : 0) + 26);
  const v = new DataView(b.buffer);
  b.set(head.subarray(0, 18));
  b.set(body, 18);
  if (ext) {
    v.setUint16(at, 495, true);
    v.setUint16(at + 467, 32, true);
    b[at + 469] = ext.letter ?? 0x20;
    v.setUint32(at + 486, ext.stamp ?? 0, true);
    b[at + 494] = ext.attr ?? 0;
    v.setUint32(b.length - 26, at, true);
  }
  v.setUint32(b.length - 22, dev, true);
  b.set(new TextEncoder().encode('TRUEVISION-XFILE.\0'), b.length - 18);
  return b;
}
const check = (b: Uint8Array) => {
  const m = run(tga, b);
  expectCoverage(m, b.length);
  expect(run(tga, b, 'tr').fields.map((f) => [f.o, f.n, f.k])).toEqual(m.fields.map((f) => [f.o, f.n, f.k]));
  return { m, d: diagnose(m, b, translator('en')) };
};

describe('tga 2.0 details', () => {
  test('missing pixels are reported when a footer or an extension area follows them', () => {
    const [plain, rle] = [raw(2, 8, 8, 24), raw(10, 8, 8, 24)];
    for (const ext of [null, {}]) {
      expect(check(v2(plain, Array(24).fill(9), ext)).d.status).toBe('broken');
      expect(check(v2(plain, Array(192).fill(9), ext)).d.status).toBe('healthy');
      expect(check(v2(plain, [], ext)).d.status).toBe('broken');
      expect(check(v2(rle, [0x87, 1, 2, 3], ext)).d.status).toBe('broken');
      expect(check(v2(rle, Array.from({ length: 8 }, () => [0x87, 1, 2, 3]).flat(), ext)).d.status).toBe('healthy');
      expect(check(v2(rle, [...Array.from({ length: 7 }, () => [0x87, 1, 2, 3]).flat(), 0x87, 1], ext)).d.status).toBe('broken');
    }
  });

  test('alpha counts only when the attributes type says so; without an extension area the descriptor decides', () => {
    const colour = (b: Uint8Array) => colourAt(b, parse(b).raster!, 0, 0);
    const say = (b: Uint8Array) => parse(b).tour!.map((s) => s.say).join(' ');
    const h32 = raw(2, 2, 1, 32);
    h32[17] = 8;
    const px = [1, 2, 3, 0, 4, 5, 6, 0];
    for (const attr of [0, 1, 2]) {
      expect([attr, colour(v2(h32, px, { attr }))]).toEqual([attr, [3, 2, 1, 255]]);
      expect(say(v2(h32, px, { attr }))).toContain(`a byte that is not alpha, as the attributes type is ${attr}; so #030201`);
    }
    for (const attr of [3, 4]) expect([attr, colour(v2(h32, px, { attr }))]).toEqual([attr, [3, 2, 1, 0]]);
    expect(colour(v2(h32, px, null))).toEqual([3, 2, 1, 0]);
    const h16 = raw(2, 2, 1, 16);
    h16[17] = 1;
    expect(colour(v2(h16, [0x1f, 0, 0, 0], { attr: 2 }))).toEqual([0, 0, 255, 255]);
    expect(say(v2(h16, [0x1f, 0, 0, 0], { attr: 2 }))).toContain('a top bit that is not alpha, as the attributes type is 2');
    const g16 = raw(3, 2, 1, 16);
    g16[17] = 8;
    expect(colour(v2(g16, [7, 0, 7, 0], { attr: 0 }))).toEqual([7, 7, 7, 255]);
    expect(colour(v2(g16, [7, 0, 7, 0], { attr: 3 }))).toEqual([7, 7, 7, 0]);
    expect(say(v2(g16, [7, 0, 7, 0], { attr: 0 }))).toContain('not alpha, as the attributes type is 0');
  });

  test('a 32-bit colour map keeps its alpha when the descriptor counts 0 alpha bits', () => {
    const h = raw(1, 2, 1, 8, 1, 2, 32);
    const body = [0, 0, 0, 0, 10, 20, 30, 128, 0, 1];
    const b = h.slice();
    b.set(body, 18);
    const r = parse(b).raster!;
    expect([colourAt(b, r, 0, 0), colourAt(b, r, 1, 0)]).toEqual([[0, 0, 0, 0], [30, 20, 10, 128]]);
    expect(parse(b).tour!.map((s) => s.say).join(' ')).toContain('00 00 00 00, #000000, alpha 0');
    // the extension area says there is no alpha: opaque, and the layout text agrees
    const none = v2(h, body, { attr: 0 });
    expect(colourAt(none, parse(none).raster!, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(parse(none).tour!.map((s) => s.say).join(' ')).toContain('(blue, green, red and a byte that is not alpha)');
  });

  test('bytes before the extension area are named for what points to them', () => {
    const h = raw(3, 2, 2, 8);
    const names = (b: Uint8Array) => check(b).m.fields.filter((f) => f.o >= 22 && f.o < 18 + 4 + 8 && f.name !== 'Extension size' && f.name !== 'Author name').map((f) => [f.name, f.o, f.n]);
    expect(names(v2(h, [1, 2, 3, 4, 1, 1, 7], { stamp: 22 }))).toEqual([['Postage stamp', 22, 3]]);
    expect(names(v2(h, [1, 2, 3, 4, 9, 9, 1, 1, 7], { stamp: 24 }, 22))).toEqual([['Developer area', 22, 2], ['Postage stamp', 24, 3]]);
    expect(names(v2(h, [1, 2, 3, 4, 9, 9, 9], {}, 22))).toEqual([['Developer area', 22, 3]]);
    expect(names(v2(h, [1, 2, 3, 4, 9, 9, 9], {}))).toEqual([['Other data', 22, 3]]);
    // a stamp larger than the room it has is clipped
    expect(names(v2(h, [1, 2, 3, 4, 255, 255, 7], { stamp: 22 }))).toEqual([['Postage stamp', 22, 3]]);
  });

  test('a zero version letter means no letter', () => {
    const v = (letter: number) => field(run(tga, v2(raw(3, 1, 1, 8), [1], { letter })), 'Software version')?.val;
    expect([v(0), v(0x20), v(0x62)]).toEqual(['0.32', '0.32', '0.32b']);
  });
});
