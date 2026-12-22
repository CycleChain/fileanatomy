import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { ico } from '../../src/formats/ico';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('ICO', () => {
  test('sample: directory, BMP image, PNG image', async () => {
    const b = await load('sample.ico');
    const m = run(ico, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Icon directory',
      'Directory entry 1',
      'Directory entry 2',
      'Image 1 · BMP header',
      'Image 1 · Pixels',
      'Image 2 · PNG signature',
      'Image 2 · IHDR chunk',
      'Image 2 · IDAT chunk',
      'Image 2 · IEND chunk',
    ]);
    expect(field(m, 'Type')?.val).toBe('1 · icon (.ico)');
    expect(field(m, 'Image count')?.val).toBe('2');
    expect(field(m, 'Header size')?.val).toBe('40 · BITMAPINFOHEADER');
    expect(field(m, 'XOR (colour) bitmap')?.n).toBe(1024);
    expect(field(m, 'AND (transparency) mask')?.n).toBe(64);
    const crcs = m.fields.filter((f) => f.name === 'CRC-32');
    expect(crcs).toHaveLength(3);
    for (const c of crcs) expect(c.val).toEndWith('valid');
    expect(m.fields.filter((f) => f.name === 'Width').map((f) => f.val)).toEqual(['16 px', '32 px', '16 px', '32 px']);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.ico');
    const en = run(ico, b);
    const tr = run(ico, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Simge dizini');
    expect(tr.groups.at(-1)!.name).toBe('Görüntü 2 · IEND bloğu');
    expect(field(tr, 'Tür')?.val).toBe('1 · simge (.ico)');
  });

  test('cursor entries show the hotspot', async () => {
    const b = (await load('sample.ico')).slice();
    b[2] = 2;
    const m = run(ico, b);
    expect(field(m, 'Type')?.val).toBe('2 · cursor (.cur)');
    expect(field(m, 'Hotspot X')?.val).toBe('1 px');
  });

  test('regression: a BMP image stays inside its declared size, even with a negative width', async () => {
    const b = (await load('sample.ico')).slice();
    const v = new DataView(b.buffer);
    v.setUint32(14, 20, true);
    v.setInt32(42, -16, true);
    const m = run(ico, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.o < 58 && f.o + f.n > 58)).toBe(false);
    expect(field(m, 'Header size')?.o).toBe(38);
    expect(field(m, 'Image size')).toBeUndefined();
  });

  test('every truncation parses and stays covered', async () => {
    const b = await load('sample.ico');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(ico, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('sample.ico');
    for (const c of mutations(b, 300)) expectCoverage(run(ico, c), c.length);
  });

  test('huge entry count with entries pointing at one offset stays fast', () => {
    const b = new Uint8Array(20_000_000);
    const v = new DataView(b.buffer);
    v.setUint16(2, 1, true);
    v.setUint16(4, 0xffff, true);
    for (let i = 0; i < 0xffff; i++) {
      v.setUint32(6 + i * 16 + 8, 19_000_000, true);
      v.setUint32(6 + i * 16 + 12, 1_000_000, true);
    }
    const t0 = performance.now();
    const m = run(ico, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
  });

  test('an image at or past the end of the file makes the icon cut', () => {
    const b = new Uint8Array(38 + 48);
    const v = new DataView(b.buffer);
    v.setUint16(2, 1, true);
    v.setUint16(4, 2, true);
    b.set([1, 1, 0, 0, 1, 0, 32, 0, 48, 0, 0, 0, 38, 0, 0, 0], 6);
    b.set([1, 1, 0, 0, 1, 0, 32, 0, 48, 0, 0, 0, 86, 0, 0, 0], 22);
    v.setUint32(38, 40, true);
    v.setInt32(42, 1, true);
    v.setInt32(46, 2, true);
    v.setUint16(50, 1, true);
    v.setUint16(52, 32, true);
    const status = (c: Uint8Array) => diagnose(run(ico, c), c, translator('en')).status;
    expect(status(b)).toBe('broken');
    // the same directory with both entries on the image that is there
    v.setUint32(34, 38, true);
    expect(status(b)).toBe('healthy');
    expect(status(b.slice(0, 82))).toBe('broken');
    expect(field(run(ico, b), 'Palette colours')?.val).toBe('0 · no palette, or 256 or more colours');
  });
});
