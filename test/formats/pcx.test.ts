import { describe, expect, test } from 'bun:test';
import { pcx, pcxMatch } from '../../src/formats/pcx';
import { FORMATS } from '../../src/formats';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A 128-byte header with no image data. */
function header(bpp: number, planes: number, w: number, h: number, bpl: number, version = 5, enc = 1) {
  const b = new Uint8Array(128);
  const v = new DataView(b.buffer);
  b.set([0x0a, version, enc, bpp]);
  v.setUint16(8, w - 1, true);
  v.setUint16(10, h - 1, true);
  b[65] = planes;
  v.setUint16(66, bpl, true);
  return b;
}
const cat = (...a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  a.reduce((o, x) => (out.set(x, o), o + x.length), 0);
  return out;
};

describe('pcx', () => {
  test('sample: header, RLE scan lines, VGA palette', async () => {
    const b = await load('pcx/sample.pcx');
    expect(pcxMatch(b)).toBe(true);
    const m = run(pcx, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Image data', 'VGA palette']);
    expect(field(m, 'Manufacturer')?.val).toBe('0x0A (ZSoft)');
    expect(field(m, 'Version')?.val).toBe('5 (PC Paintbrush 3.0 and later)');
    expect(field(m, 'Encoding')?.val).toBe('1 (RLE)');
    expect(field(m, 'Bits per pixel')?.val).toBe('8 bit');
    expect(field(m, 'Xmax')?.val).toBe('15 · width 16 px');
    expect(field(m, 'Ymax')?.val).toBe('7 · height 8 px');
    expect(field(m, 'Horizontal DPI')?.val).toBe('100 dpi');
    expect(field(m, 'Colour planes')?.val).toBe('1');
    expect(field(m, 'Bytes per line')?.val).toBe('16 byte');
    expect(field(m, 'Palette info')?.val).toBe('1 (colour or black and white)');
    const lines = m.fields.filter((f) => f.name.startsWith('Scan line '));
    expect(lines).toHaveLength(8);
    expect(lines[0]!.o).toBe(128);
    expect(lines[0]!.val).toBe('8 byte → 16 byte · 4 runs, 0 literal');
    expect(lines[4]!.val).toBe('16 byte → 16 byte · 0 runs, 16 literal');
    expect(field(m, 'Palette marker')?.o).toBe(b.length - 769);
    expect(field(m, 'Palette')?.n).toBe(768);
    expect(m.short).toBeUndefined();
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('pcx/sample.pcx');
    const en = run(pcx, b);
    const tr = run(pcx, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Başlık');
    expect(field(tr, 'Tarama satırı 1')?.val).toBe('8 byte → 16 byte · 4 tekrar, 0 düz');
  });

  test('presets: 24-bit planar, 1-bit mono, greyscale', async () => {
    const rgb = await load('pcx/presets/rgb.pcx');
    const mr = run(pcx, rgb);
    expectCoverage(mr, rgb.length);
    expect(field(mr, 'Colour planes')?.val).toBe('3');
    expect(field(mr, 'Scan line 1')?.val).toMatch(/→ 48 byte/);
    expect(mr.groups.map((g) => g.name)).toEqual(['Header', 'Image data']);
    const mono = await load('pcx/presets/mono.pcx');
    const mm = run(pcx, mono);
    expectCoverage(mm, mono.length);
    expect(field(mm, 'Bits per pixel')?.val).toBe('1 bit');
    expect(field(mm, 'EGA palette')?.val).toBe('16 × RGB · used at this depth');
    expect(field(mr, 'EGA palette')?.val).toBe('16 × RGB · not used at this depth');
    const grey = await load('pcx/presets/grey.pcx');
    const mg = run(pcx, grey);
    expectCoverage(mg, grey.length);
    expect(field(mg, 'Palette')?.n).toBe(768);
    for (const m of [mr, mm, mg]) expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('uncompressed lines and data after the image', () => {
    const b = cat(header(8, 1, 4, 2, 4, 3, 0), new Uint8Array(8), new Uint8Array([1, 2, 3]));
    expect(pcxMatch(b)).toBe(true);
    const m = run(pcx, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Scan line 2')?.n).toBe(4);
    expect(field(m, 'Data after image')?.n).toBe(3);
    expect(m.fields.at(-1)?.tail).toBe(true);
  });

  test('missing lines are a truncation', () => {
    const b = cat(header(8, 1, 4, 4, 4, 3), new Uint8Array([0xc4, 0]));
    const m = run(pcx, b);
    expectCoverage(m, b.length);
    expect(m.short).toBe(b.length);
  });

  test('a long image is capped and still covered', () => {
    const h = 3000;
    const b = cat(header(8, 1, 2, h, 2, 3), new Uint8Array(h).fill(0xc2).map((x, i) => (i % 2 ? 0 : x)), new Uint8Array(h).fill(0xc2).map((x, i) => (i % 2 ? 0 : x)));
    const m = run(pcx, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name.startsWith('Scan line '))).toHaveLength(2000);
    expect(field(m, 'More scan lines')?.n).toBe(2000);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    expect(pcxMatch(header(8, 1, 4, 4, 4))).toBe(true);
    expect(pcxMatch(header(8, 1, 4, 4, 4, 1))).toBe(false); // unknown version
    expect(pcxMatch(header(8, 1, 4, 4, 4, 5, 2))).toBe(false); // unknown encoding
    expect(pcxMatch(header(3, 1, 4, 4, 4))).toBe(false); // odd depth
    expect(pcxMatch(header(8, 1, 4, 4, 0))).toBe(false); // no bytes per line
    expect(pcxMatch(header(8, 1, 64, 4, 4))).toBe(false); // line shorter than the width
    expect(pcxMatch(header(8, 1, 4, 4, 4).subarray(0, 100))).toBe(false);
    expect(pcxMatch(new TextEncoder().encode('\nhello world'.padEnd(200, ' ')))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'pcx' || f.key === 'pcx_dcx') continue;
      expect({ key: f.key, m: pcxMatch(await load(f.sample)) }).toEqual({ key: f.key, m: false });
    }
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('pcx/sample.pcx');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(pcx, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(pcx, c), c.length);
  });
});

describe('pcx: rows missing before the palette, and whose palette it is', () => {
  const pal = new Uint8Array(769);
  pal[0] = 0x0c;
  const d = (b: Uint8Array) => {
    const m = run(pcx, b);
    expectCoverage(m, b.length);
    return diagnose(m, b, translator('en'));
  };
  test('an 8-bit image whose rows run out before the VGA palette is incomplete', () => {
    const rows = (n: number) => new Uint8Array(Array.from({ length: n }, () => [1, 2, 3, 4]).flat());
    expect(d(cat(header(8, 1, 4, 4, 4), rows(4), pal)).status).toBe('healthy');
    expect(d(cat(header(8, 1, 4, 4, 4), rows(2), pal)).status).toBe('broken');
    expect(d(cat(header(8, 1, 4, 4, 4), pal)).status).toBe('broken');
    // the last run has a count but no value byte
    expect(d(cat(header(8, 1, 4, 4, 4), rows(3), new Uint8Array([0xc4]), pal)).status).toBe('broken');
    expect(d(cat(header(8, 3, 4, 1, 4), new Uint8Array([0xcc]))).status).toBe('broken');
  });

  test('versions 0 and 3 do not use the header palette', () => {
    const label = (version: number, bpp = 1, planes = 3) => field(run(pcx, cat(header(bpp, planes, 8, 1, 2, version), new Uint8Array(6))), 'EGA palette')?.val;
    expect(label(3)).toBe('16 × RGB · not used in version 3');
    expect(label(0)).toBe('16 × RGB · not used in version 0');
    expect(label(5)).toBe('16 × RGB · used at this depth');
    expect(label(3, 8)).toBe('16 × RGB · not used at this depth');
  });

  test('a file cut inside its 256-colour palette is cut', () => {
    const b = cat(header(8, 1, 2, 1, 2), new Uint8Array([1, 2, 0x0c]), new Uint8Array(768).fill(9));
    const status = (x: Uint8Array) => diagnose(run(pcx, x), x, translator('en')).status;
    expect(status(b)).toBe('healthy');
    for (const n of [1, 400, 768]) expect([n, status(b.subarray(0, b.length - n))]).toEqual([n, 'broken']);
  });
});
