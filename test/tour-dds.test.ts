import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { dds } from '../src/formats/dds';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/dds/' + path));
/** Runs the DDS parser directly, so a cut or broken header still gets its tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  dds(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const PRESETS = ['sample.dds', 'presets/dxt1.dds', 'presets/dxt5.dds', 'presets/rgba.dds', 'presets/dx10-cube.dds'];
const HEADER = [[0, 4], [4, 4], [12, 8], [28, 4], [76, 4]];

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

/** A legacy DDS: FourCC (or 0 with an RGB bit count), caps2 and `data` bytes after the 128-byte header. */
function file(w: number, h: number, mips: number, fourcc: string, data: number, o: { caps2?: number; depth?: number; bits?: number; masks?: number[] } = {}) {
  const b = new Uint8Array(128 + data);
  b.set([0x44, 0x44, 0x53, 0x20]);
  put32(b, 4, 124);
  put32(b, 12, h);
  put32(b, 16, w);
  put32(b, 24, o.depth ?? 0);
  put32(b, 28, mips);
  put32(b, 76, 32);
  if (fourcc) {
    put32(b, 80, 4);
    b.set(Array.from(fourcc, (c) => c.charCodeAt(0)), 84);
  } else {
    put32(b, 80, 0x41);
    put32(b, 88, o.bits ?? 32);
    (o.masks ?? []).forEach((m, i) => put32(b, 92 + i * 4, m));
  }
  put32(b, 108, 0x1000);
  put32(b, 112, o.caps2 ?? 0);
  return b;
}

/** A DX10 DDS: DXGI format, misc flag and array size, then `data` bytes after the 148-byte headers. */
function dx10(w: number, h: number, mips: number, fmt: number, misc: number, arr: number, data: number) {
  const b = file(w, h, mips, 'DX10', 20 + data);
  put32(b, 128, fmt);
  put32(b, 132, 3);
  put32(b, 136, misc);
  put32(b, 140, arr);
  return b;
}

describe('DDS read-order tour', () => {
  test('sample: header, DXT1, the first block and five mip levels down to 1 × 1', () => {
    const b = load('sample.dds');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [80, 8], [108, 8], [0x80, 128], [0x80, 8], [0x100, 32], [0x120, 8], [0x128, 8], [0x130, 8]]);
    const s = say(b);
    expect(s[3]).toContain('Mipmap count 5: the full-size level and 4 smaller ones');
    expect(s[5]).toContain('Pixel format flags 0x4: FOURCC. The FourCC is “DXT1”: compressed 4×4 blocks of 8 bytes');
    expect(s[6]).toContain('Caps 0x401008: COMPLEX, TEXTURE, MIPMAP; caps 2 0x0. No cube map and no volume');
    expect(s[7]).toContain('Mip 0 is the full 16 × 16 level: ceil(16 / 4) × ceil(16 / 4) × 8 = 128 bytes.');
    expect(s[8]).toContain('colour 0 is 0xFA80 and colour 1 is 0xD2A6');
    expect(s[8]).toContain('#FF5100 and #D65531');
    expect(s[8]).toContain('As colour 0 is larger, two more colours');
    expect(s[11]).toContain('Below 4 × 4 a level still takes whole blocks');
    expect(last(b)).toBe('Mip 4 at 0x130: 1 × 1, ceil(1 / 4) × ceil(1 / 4) × 8 = 8 bytes. The data ends at 0x138, the end of the file.');
    expect(say(b, )[0]).toContain('DirectDraw Surface');
    expect(tour(b, 'tr').at(-1)!.say).toBe('0x130 konumunda mip 4: 1 × 1, ceil(1 / 4) × ceil(1 / 4) × 8 = 8 byte. Veri 0x138 konumunda biter; dosyanın sonu da orası.');
    same(b);
  });

  test('one-level DXT1 and DXT5: the block, then the only surface closes the walk', () => {
    const d1 = load('presets/dxt1.dds');
    expect(at(d1).slice(5)).toEqual([[80, 8], [108, 8], [0x80, 32], [0x80, 8], [0x80, 32]]);
    expect(say(d1)[7]).toContain('ceil(8 / 4) × ceil(8 / 4) × 8 = 32 bytes.');
    expect(say(d1)[8]).toContain('colour 1 is 0xA2CD');
    expect(last(d1)).toBe('That is the only surface. The data ends at 0xA0, the end of the file.');
    const d5 = load('presets/dxt5.dds');
    expect(at(d5).slice(7)).toEqual([[0x80, 64], [0x80, 8], [0x88, 8], [0x80, 64]]);
    expect(say(d5)[7]).toContain('× 16 = 64 bytes');
    expect(say(d5)[8]).toContain('endpoints 0 and 5');
    expect(say(d5)[8]).toContain('four more values are blended between them, and the last two codes mean 0 and 255');
    expect(say(d5)[9]).toContain('Its colour half at 0x88');
    expect(say(d5)[9]).toContain('Two more colours are always blended');
    // the first colour not larger: three colours and transparent black
    d1[0x80] = 0;
    d1[0x81] = 0;
    expect(say(d1)[8]).toContain('As colour 0 is not larger, one colour is blended halfway, the fourth code means transparent black');
    for (const b of [d1, d5]) same(b);
  });

  test('uncompressed RGBA: bit count and masks, the row arithmetic, the first pixel', () => {
    const b = load('presets/rgba.dds');
    expect(at(b).slice(5)).toEqual([[80, 4], [88, 20], [108, 8], [0x80, 64], [0x80, 4], [0x80, 64]]);
    const s = say(b);
    expect(s[5]).toContain('0x41: ALPHAPIXELS, RGB. The FourCC names no format');
    expect(s[6]).toBe('32 bits per pixel; masks: red 0xFF0000, green 0xFF00, blue 0xFF, alpha 0xFF000000.');
    expect(s[8]).toContain('ceil(4 × 32 / 8) × 4 = 64 bytes');
    expect(s[9]).toBe('The first pixel, the top-left one: 00 4F FF FF, 0xFFFF4F00 read little-endian. The masks give red 255, green 79, blue 0, alpha 255: #FF4F00.');
    // 16-bit 5-6-5 masks: values are out of their own maximum
    const c = file(2, 1, 1, '', 4, { bits: 16, masks: [0xf800, 0x7e0, 0x1f, 0] });
    c.set([0x1f, 0xf8], 128);
    expect(say(c)[9]).toContain('1F F8, 0xF81F read little-endian. The masks give red 31 of 31, green 0 of 63, blue 31 of 31: #FF00FF.');
    expect(say(c)[8]).toContain('ceil(2 × 16 / 8) × 1 = 4 bytes');
    for (const x of [b, c]) same(x);
  });

  test('DX10 cube map: the DX10 header, the first face, the other five, the last', () => {
    const b = load('presets/dx10-cube.dds');
    expect(at(b).slice(5)).toEqual([[80, 8], [108, 8], [128, 20], [0x94, 64], [0xd4, 320], [0x1d4, 64]]);
    const s = say(b);
    expect(s[6]).toContain('With a DX10 header, its misc flags decide');
    expect(s[7]).toBe('Read the DX10 header at 0x80: DXGI format 28 (R8G8B8A8_UNORM), 32 bits per pixel; resource dimension 3, 2D texture; misc flags 0x4, a cube map: six faces per array element; array size 1.');
    expect(s[8]).toContain('The surfaces start at 0x94. Mip 0 (face +X) is the full 4 × 4 level: ceil(4 × 32 / 8) × 4 = 64 bytes.');
    expect(s[9]).toBe('That ends the first chain at 0xD4. 5 more chains follow, one per face, each 64 bytes: 5 × 64 = 320 bytes, up to 0x214.');
    expect(last(b)).toBe('The last surface, mip 0 of face -Z, is 4 × 4: 64 bytes at 0x1D4. The data ends at 0x214, the end of the file.');
    same(b);
  });

  test('DX10 BC7 array of cubes with mips; trailing bytes are said', () => {
    const b = dx10(8, 8, 2, 98, 4, 2, 12 * (64 + 16) + 5);
    expect(at(b).slice(8)).toEqual([[148, 64], [212, 16], [228, 11 * 80], [148 + 12 * 80 - 16, 16]]);
    expect(say(b)[8]).toContain('Mip 0 (array slice 0, face +X)');
    expect(say(b)[10]).toContain('11 more chains follow, one per face of each array slice, each 80 bytes: 11 × 80 = 880 bytes');
    expect(last(b)).toBe(`The last surface, mip 1 of array slice 1, face -Z, is 4 × 4: 16 bytes at ${'0x' + (148 + 12 * 80 - 16).toString(16).toUpperCase()}. The data ends at 0x454; the 5 bytes after it, up to the end of the file at 0x459, are not described by the header.`);
    // BC1 in a DX10 header decodes its first block too
    const bc1 = dx10(4, 4, 1, 71, 0, 0, 8);
    expect(say(bc1)[7]).toContain('DXGI format 71 (BC1_UNORM), 4×4 blocks of 8 bytes');
    expect(say(bc1)[7]).toContain('array size 0, read as 1.');
    expect(at(bc1).slice(8)).toEqual([[148, 8], [148, 8], [148, 8]]);
    for (const x of [b, bc1]) same(x);
  });

  test('legacy cube with three faces, and one with none', () => {
    const b = file(4, 4, 1, 'DXT1', 3 * 8, { caps2: 0x200 | 0x400 | 0x1000 | 0x8000 });
    expect(say(b)[6]).toContain('A cube map with 3 faces (+X, +Y, -Z), stored one after another, each with its own chain of 1 level.');
    expect(last(b)).toContain('The last surface, mip 0 of face -Z');
    const none = file(4, 4, 1, 'DXT1', 8, { caps2: 0x200 });
    expect(say(none)[6]).toContain('no face bits are set');
    expect(last(none)).toBe('With no face listed, the 8 bytes from 0x80 to the end of the file are not surfaces the header describes.');
    for (const x of [b, none]) same(x);
  });

  test('a volume reads its depth; long mip chains are summarised', () => {
    const v = file(4, 4, 2, 'DXT1', 4 * 8 + 2 * 8, { caps2: 0x200000, depth: 4 });
    expect(at(v)[7]).toEqual([24, 4]);
    expect(say(v)[7]).toContain('A volume texture, so read the depth at 0x18: 4 slices at full size');
    expect(say(v)[8]).toContain('ceil(4 / 4) × ceil(4 / 4) × 8 × 4 = 32 bytes');
    expect(last(v)).toContain('2 × 2 × 2, ceil(2 / 4) × ceil(2 / 4) × 8 × 2 = 16 bytes. The data ends at 0xB0, the end of the file.');
    // 2048 × 1 DXT1, 12 levels: 10 shown, the last two in one step
    const sizes = [4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8, 8, 8];
    const long = file(2048, 1, 12, 'DXT1', sizes.reduce((a, x) => a + x));
    const s = say(long);
    expect(at(long).at(-1)).toEqual([128 + 4096 + 2048 + 1024 + 512 + 256 + 128 + 64 + 32 + 16 + 8, 16]);
    expect(last(long)).toContain('Mips 10 to 11, 2 × 1 down to 1 × 1, follow the same way: 16 bytes more');
    expect(last(long)).toContain('the end of the file.');
    expect(s.filter((x) => x.includes('Below 4 × 4'))).toHaveLength(1);
    for (const x of [v, long]) same(x);
  });

  test('a cut file says where the surfaces stop', () => {
    const b = load('sample.dds');
    expect(last(b.slice(0, 0x110))).toBe('Mip 1 at 0x100: 8 × 8, ceil(8 / 4) × ceil(8 / 4) × 8 = 32 bytes. The file ends at 0x110, 16 bytes into it.');
    expect(say(b.slice(0, 0x90))[8]).toBe('The first 4×4 block at 0x80: colour 0 is 0xFA80 and colour 1 is 0xD2A6, read little-endian as 5-6-5 bits of red, green, blue: #FF5100 and #D65531 when widened to 8 bits. As colour 0 is larger, two more colours are blended between them, and 2 bits per pixel in the next 4 bytes pick one of the four.');
    expect(last(b.slice(0, 0x90))).toBe('Mip 0 runs to 0x100. The file ends at 0x90, 16 bytes into it.');
    expect(at(b.slice(0, 0x90)).slice(7)).toEqual([[0x80, 16], [0x80, 8], [0x80, 16]]);
    expect(last(b.slice(0, 0x84))).toContain('The file ends at 0x84, 4 bytes into it.');
    expect(last(b.slice(0, 128))).toBe('The header ends at 0x80, and so does the file: there are no surfaces to read.');
    expect(last(b.slice(0, 100))).toBe('The file is only 100 bytes long; the 4-byte magic and the 124-byte header need 128, so there is no header to read.');
    const cube = load('presets/dx10-cube.dds');
    expect(last(cube.slice(0, 0x1a0))).toContain('The file ends at 0x1A0: only 3 of them are whole.');
    expect(last(cube.slice(0, 0x100))).toContain('The file ends at 0x100: none of them is whole.');
    expect(last(cube.slice(0, 0x150))).toContain('The file ends at 0x150: only 1 of them is whole.');
    expect(last(cube.slice(0, 140))).toBe('The DX10 header should take 20 bytes at 0x80, but the file ends at 0x8C, inside it.');
    expect(at(cube.slice(0, 148)).at(-1)).toEqual([0, 148]);
    for (const x of [b.slice(0, 0x110), b.slice(0, 0x90), b.slice(0, 128), b.slice(0, 100), cube.slice(0, 0x150), cube.slice(0, 140)]) same(x);
  });

  test('a file that stops exactly at the end of a level says what is missing', () => {
    const b = load('sample.dds').slice(0, 0x128);
    expect(at(b).slice(-2)).toEqual([[0x120, 8], [0x120, 8]]);
    expect(last(b)).toBe('The file ends here, at 0x128; the header describes 16 bytes more, which are missing.');
    expect(tour(b, 'tr').at(-1)!.say).toBe('Dosya burada, 0x128 konumunda bitiyor; başlığın tanımladığı 16 byte daha eksik.');
    const cube = load('presets/dx10-cube.dds').slice(0, 0xd4);
    expect(last(cube)).toBe('The file ends here, at 0xD4; the header describes 320 bytes more, which are missing.');
    const sizes = [4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8];
    const long = file(2048, 1, 12, 'DXT1', sizes.reduce((a, x) => a + x));
    expect(last(long)).toBe(`The file ends here, at ${'0x' + long.length.toString(16).toUpperCase()}; the header describes 16 bytes more, which are missing.`);
    for (const x of [b, cube, long]) same(x);
  });

  test('Turkish names the chains of a cube array once, and a huge array says how many slices are counted', () => {
    const b = dx10(4, 4, 1, 71, 4, 2, 12 * 8);
    expect(tour(b, 'tr')[10]!.say).toContain('Ardından her dizi diliminin her yüzü için bir tane');
    const huge = dx10(4, 4, 1, 71, 0, 0x20000, 8);
    expect(say(huge)[7]).toContain('array size 131,072, of which this walk counts the first 65,536.');
    expect(tour(huge, 'tr')[7]!.say).toContain('dizi boyutu 131.072; bu okuma bunların ilk 65.536 tanesini sayar.');
    for (const x of [b, huge]) same(x);
  });

  test('odd headers stop with the reason', () => {
    const bad = load('sample.dds');
    bad[0] = 0x58;
    expect(at(bad)).toEqual([[0, 4]]);
    expect(last(bad)).toContain('58 44 53 20, not “DDS ”');
    const odd = load('sample.dds');
    put32(odd, 4, 100);
    put32(odd, 76, 24);
    expect(say(odd)[1]).toContain('but the format requires 124');
    expect(say(odd)[4]).toContain('but the format requires 32');
    const zero = file(0, 4, 0, 'DXT1', 8);
    expect(say(zero)[2]).toContain('the image has no pixels to read');
    expect(say(zero)[3]).toContain('0 is read as one level');
    expect(last(zero)).toContain('with a width or height of 0 there is no level to size');
    const other = file(4, 4, 1, 'ABCD', 8);
    expect(say(other)[5]).toContain('“ABCD”, which this walk does not size');
    expect(last(other)).toContain('this walk does not size their format');
    for (const x of [bad, odd, zero, other]) same(x);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x60 ? 7 : 1) same(whole.slice(0, n));
    }
  });

  test('hostile sizes do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      put32(b, 12, 0xffffffff);
      put32(b, 16, 0xffffffff);
      put32(b, 28, 0xffffffff);
      put32(b, 24, 0xffffffff);
      put32(b, 112, 0xffffffff);
      if (p.includes('dx10')) put32(b, 140, 0xffffffff);
      const start = performance.now();
      same(b);
      expect(last(b)).toContain('The file ends at');
      expect(tour(b).map((x) => x.say).join(' ')).not.toMatch(/\d{17}|\d,\d{3},\d{3},\d{3},\d{3},\d{3},\d{3}/);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const big = file(0x10000, 0x10000, 40, 'DXT5', 4 << 20);
    const start = performance.now();
    same(big);
    expect(say(big)[3]).toContain('Mipmap count 40: this walk reads at most 32 levels, the full-size level and 31 smaller ones');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
