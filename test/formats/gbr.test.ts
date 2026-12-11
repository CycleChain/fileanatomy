import { describe, expect, test } from 'bun:test';
import { gbr, gbrMatch } from '../../src/formats/gbr';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('gbr', () => {
  test('sample: version 2 greyscale brush', async () => {
    const b = await load('gbr/sample.gbr');
    expect(gbrMatch(b)).toBe(true);
    const m = run(gbr, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Brush name', 'Pixel data']);
    expect(field(m, 'Header size')?.val).toBe('47 byte');
    expect(field(m, 'Version')?.val).toBe('2');
    expect(field(m, 'Width')?.val).toBe('12 px');
    expect(field(m, 'Height')?.val).toBe('12 px');
    expect(field(m, 'Bytes per pixel')?.val).toBe('1 (greyscale)');
    expect(field(m, 'Magic')?.val).toBe('GIMP');
    expect(field(m, 'Spacing')?.val).toBe('25 %');
    expect(field(m, 'Brush name')?.val).toBe('File Anatomy round');
    expect(field(m, 'Pixels')?.n).toBe(144);
    expect(m.short).toBeUndefined();
  });

  test('presets: RGBA, version 1 and a UTF-8 name', async () => {
    const a = await load('gbr/presets/rgba.gbr');
    const ma = run(gbr, a);
    expectCoverage(ma, a.length);
    expect(field(ma, 'Bytes per pixel')?.val).toBe('4 (RGBA)');
    expect(field(ma, 'Pixels')?.n).toBe(144);
    const v = await load('gbr/presets/version1.gbr');
    expect(gbrMatch(v)).toBe(true);
    const mv = run(gbr, v);
    expectCoverage(mv, v.length);
    expect(field(mv, 'Magic')).toBeUndefined();
    expect(field(mv, 'Brush name')?.val).toBe('Old brush');
    const u = await load('gbr/presets/utf8-name.gbr');
    expect(field(run(gbr, u), 'Brush name')?.val).toBe('Fırça çiçek ✿');
  });

  test('trailing bytes are mapped and marked', async () => {
    const s = await load('gbr/sample.gbr');
    const b = new Uint8Array(s.length + 5);
    b.set(s);
    const m = run(gbr, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Trailing data')?.n).toBe(5);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const s = await load('gbr/sample.gbr');
    const pat = s.slice();
    pat.set([0x47, 0x50, 0x41, 0x54], 20); // GIMP pattern magic
    expect(gbrMatch(pat)).toBe(false);
    const bpp = s.slice();
    bpp[19] = 3;
    expect(gbrMatch(bpp)).toBe(false);
    const w0 = s.slice();
    w0[11] = 0;
    expect(gbrMatch(w0)).toBe(false);
    expect(gbrMatch(s.subarray(0, 10))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'gbr') continue;
      expect(gbrMatch(await load(f.sample))).toBe(false);
    }
  });

  test('truncation at every length and mutations never throw and stay covered', async () => {
    for (const name of ['gbr/sample.gbr', 'gbr/presets/version1.gbr']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) {
        const m = run(gbr, b.subarray(0, n));
        expectCoverage(m, n);
        if (n < b.length) expect(m.short).toBeDefined();
      }
      for (const c of mutations(b, 300)) expectCoverage(run(gbr, c), c.length);
    }
  });

  test('Turkish run has the same offsets', async () => {
    const b = await load('gbr/sample.gbr');
    const en = run(gbr, b);
    const tr = run(gbr, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Başlık', 'Fırça adı', 'Piksel verisi']);
  });
});
