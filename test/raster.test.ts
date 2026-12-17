import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { FORMATS, parse } from '../src/formats';
import { formatPage } from '../src/site/page';
import { BGR, colourAt, pixelAt, pixelBytes } from '../src/core/raster';
import type { Raster } from '../src/core/raster';

const load = (path: string) => new Uint8Array(readFileSync(path));
const hex = (c: number[] | null) => (c ? c.map((v) => v.toString(16).padStart(2, '0')).join('') : null);

const DRAWN = [
  'samples/bmp/sample.bmp',
  'samples/bmp/presets/argb32.bmp',
  'samples/bmp/presets/mono.bmp',
  'samples/bmp/presets/rgb24.bmp',
  'samples/bmp/presets/rgb565.bmp',
  'samples/tga/presets/alpha.tga',
  'samples/tga/presets/grey.tga',
  'samples/tga/presets/palette.tga',
  'samples/tga/presets/truecolor.tga',
];

describe('pixels and their bytes', () => {
  test('every pixel maps to bytes inside the pixel data, and those bytes map back to it', () => {
    for (const p of DRAWN) {
      const b = load(p);
      const r = parse(b).raster!;
      expect(r).toBeDefined();
      for (let y = 0; y < r.h; y++)
        for (let x = 0; x < r.w; x++) {
          const { o, n } = pixelBytes(r, x, y);
          expect(o >= r.o && o + n <= r.o + r.stride * r.h && o + n <= b.length).toBe(true);
          const back = pixelAt(r, o)!;
          expect(back.y).toBe(y);
          expect(x >= back.x && x < back.x + back.k).toBe(true);
        }
    }
  });

  test('colours match the stored bytes (checked against an independent decoder)', () => {
    const at = (p: string, x: number, y: number) => {
      const b = load(p);
      return hex(colourAt(b, parse(b).raster!, x, y));
    };
    // sample.bmp is stored bottom-up: its first stored row is the bottom one
    expect(at('samples/bmp/sample.bmp', 0, 0)).toBe('e04030ff');
    expect(at('samples/bmp/sample.bmp', 0, 2)).toBe('000000ff');
    expect(at('samples/bmp/presets/argb32.bmp', 0, 0)).toBe('ff4f0080');
    expect(at('samples/bmp/presets/rgb565.bmp', 0, 0)).toBe('ff5100ff');
    expect(at('samples/tga/presets/grey.tga', 0, 0)).toBe('6f6f6fff');
    expect(at('samples/tga/presets/palette.tga', 1, 3)).toBe('885f92ff');
  });

  test('a 1-bit pixel shares its byte with seven others', () => {
    const r = parse(load('samples/bmp/presets/mono.bmp')).raster!;
    expect(pixelAt(r, pixelBytes(r, 3, 5).o)).toEqual({ x: 0, y: 5, k: 8 });
    // row padding (4-byte rows, 1 byte of pixels) belongs to no pixel
    expect(pixelAt(r, r.o + 1)).toBeNull();
    expect(pixelAt(r, r.o - 1)).toBeNull();
  });

  test('right-to-left rows are mirrored both ways', () => {
    const r: Raster = { w: 3, h: 1, o: 0, stride: 9, bpp: 24, top: true, rtl: true, enc: 'masks', m: BGR };
    const b = new Uint8Array([0, 0, 255, 0, 255, 0, 255, 0, 0]);
    expect(pixelBytes(r, 0, 0)).toEqual({ o: 6, n: 3 });
    expect(hex(colourAt(b, r, 0, 0))).toBe('0000ffff');
    expect(pixelAt(r, 6)).toEqual({ x: 0, y: 0, k: 1 });
  });

  test('compressed or embedded images get no raster', () => {
    expect(parse(load('samples/bmp/presets/rle8.bmp')).raster).toBeUndefined();
    expect(parse(load('samples/tga/sample.tga')).raster).toBeUndefined();
    expect(parse(load('samples/tga/presets/rle.tga')).raster).toBeUndefined();
    // a PNG-compressed icon has no plain pixel rows
    expect(parse(load('samples/ico/presets/png-icon.ico')).raster).toBeUndefined();
  });

  test('a file cut inside the pixels keeps its raster; missing pixels have no colour', () => {
    const b = load('samples/bmp/presets/rgb24.bmp').slice(0, 54 + 30);
    const r = parse(b).raster!;
    // bottom-up: the last stored rows are the top ones, and they are gone
    expect(colourAt(b, r, 0, 7)).not.toBeNull();
    expect(colourAt(b, r, 0, 0)).toBeNull();
  });

  test('the BMP page shows the Pixels tab with a canvas of the image size; RLE TGA hides it', async () => {
    const bmp = await formatPage('en', FORMATS.find((f) => f.key === 'bmp')!, load('samples/bmp/sample.bmp'));
    expect(bmp).toMatch(/id="tab-px"[^>]*>Pixels/);
    expect(bmp).not.toMatch(/id="tab-px"[^>]*hidden/);
    expect(bmp).toContain('width=5 height=3');
    const tga = await formatPage('tr', FORMATS.find((f) => f.key === 'tga')!, load('samples/tga/sample.tga'));
    expect(tga).toMatch(/id="tab-px"[^>]*hidden/);
  });
});
