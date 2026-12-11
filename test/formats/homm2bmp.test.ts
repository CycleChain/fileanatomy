import { describe, expect, test } from 'bun:test';
import { homm2bmp, homm2bmpMatch } from '../../src/formats/homm2bmp';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A header and w × h pixel bytes; `extra` adds bytes past the image. */
function image(w: number, h: number, magic = 0x21, extra = 0) {
  const b = new Uint8Array(6 + w * h + extra);
  const v = new DataView(b.buffer);
  v.setUint16(0, magic, true);
  v.setUint16(2, w, true);
  v.setUint16(4, h, true);
  return b;
}

describe('homm2bmp', () => {
  test('sample: header and four rows of eight pixel codes', async () => {
    const b = await load('homm2bmp/sample.bmp');
    expect(b.length).toBe(38);
    expect(homm2bmpMatch(b)).toBe(true);
    const m = run(homm2bmp, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Pixel data']);
    expect(field(m, 'Magic')?.val).toBe('0x0021');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Height')?.val).toBe('4 px');
    const rows = m.fields.filter((f) => f.name.startsWith('Row '));
    expect(rows.map((f) => [f.o, f.n])).toEqual([[6, 8], [14, 8], [22, 8], [30, 8]]);
    expect(field(m, 'Row 1')?.val).toBe('8 byte · 0 white, 2 black, 6 clear');
    expect(field(m, 'Row 3')?.val).toBe('8 byte · 2 white, 2 black, 4 clear');
    expect(m.short).toBeUndefined();
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('homm2bmp/sample.bmp');
    const en = run(homm2bmp, b);
    const tr = run(homm2bmp, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Başlık', 'Piksel verisi']);
    expect(field(tr, 'Genişlik')?.val).toBe('8 px');
    expect(field(tr, 'Satır 1')?.n).toBe(8);
    expect(field(tr, 'Satır 1')?.val).toBe('8 byte · 0 beyaz, 2 siyah, 6 saydam');
  });

  test('presets: 1×1 and non-square', async () => {
    const one = await load('homm2bmp/presets/1x1.bmp');
    expect(homm2bmpMatch(one)).toBe(true);
    const m1 = run(homm2bmp, one);
    expectCoverage(m1, one.length);
    expect(field(m1, 'Row 1')?.val).toBe('1 byte · 0 white, 1 black, 0 clear');
    const tall = await load('homm2bmp/presets/tall.bmp');
    expect(homm2bmpMatch(tall)).toBe(true);
    const mt = run(homm2bmp, tall);
    expectCoverage(mt, tall.length);
    expect(field(mt, 'Width')?.val).toBe('3 px');
    expect(field(mt, 'Height')?.val).toBe('7 px');
    expect(mt.fields.filter((f) => f.name.startsWith('Row '))).toHaveLength(7);
    for (const m of [m1, mt]) expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('bytes past the image are trailing data; missing pixels are a truncation', () => {
    const b = image(2, 2, 0x21, 3);
    const m = run(homm2bmp, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Data after image')?.n).toBe(3);
    expect(m.fields.at(-1)?.tail).toBe(true);
    const cut = image(4, 4).subarray(0, 12);
    const mc = run(homm2bmp, cut);
    expectCoverage(mc, cut.length);
    expect(mc.short).toBe(cut.length);
  });

  test('a tall image is capped and still covered', () => {
    const b = image(2, 3000);
    const m = run(homm2bmp, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name.startsWith('Row '))).toHaveLength(2000);
    expect(field(m, 'More rows')?.n).toBe(2000);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    expect(homm2bmpMatch(image(4, 4))).toBe(true);
    expect(homm2bmpMatch(image(4, 4, 0x4d42))).toBe(false); // Windows BMP "BM"
    expect(homm2bmpMatch(image(4, 4, 0x22))).toBe(false); // other magic
    expect(homm2bmpMatch(image(0, 4))).toBe(false); // zero width
    expect(homm2bmpMatch(image(4, 0))).toBe(false); // zero height
    expect(homm2bmpMatch(image(4, 4, 0x21, 1))).toBe(false); // size is not 6 + w × h
    expect(homm2bmpMatch(image(4, 4).subarray(0, 21))).toBe(false);
    expect(homm2bmpMatch(new Uint8Array([0x21, 0]))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'homm2bmp') continue;
      expect({ key: f.key, m: homm2bmpMatch(await load(f.sample)) }).toEqual({ key: f.key, m: false });
    }
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('homm2bmp/sample.bmp');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(homm2bmp, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(homm2bmp, c), c.length);
  });
});
