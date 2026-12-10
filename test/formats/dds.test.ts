import { describe, expect, test } from 'bun:test';
import { dds, ddsMatch } from '../../src/formats/dds';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A DX10 header for a w×h texture with the given DXGI format, mips, misc flag and array size. */
function dx10(w: number, h: number, fmt: number, mips: number, misc: number, arr: number, data: number) {
  const b = new Uint8Array(148 + data);
  const v = new DataView(b.buffer);
  b.set([0x44, 0x44, 0x53, 0x20]);
  v.setUint32(4, 124, true);
  v.setUint32(12, h, true);
  v.setUint32(16, w, true);
  v.setUint32(28, mips, true);
  v.setUint32(76, 32, true);
  v.setUint32(80, 4, true);
  b.set([0x44, 0x58, 0x31, 0x30], 84);
  v.setUint32(108, 0x1000, true);
  v.setUint32(128, fmt, true);
  v.setUint32(132, 3, true);
  v.setUint32(136, misc, true);
  v.setUint32(140, arr, true);
  return b;
}

describe('dds', () => {
  test('sample: header, DXT1 pixel format, five mip levels', async () => {
    const b = await load('dds/sample.dds');
    expect(ddsMatch(b)).toBe(true);
    const m = run(dds, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'FourCC')?.val).toBe('DXT1');
    expect(field(m, 'Width')?.val).toBe('16 px');
    expect(field(m, 'Mipmap count')?.val).toBe('5');
    expect(m.fields.filter((f) => f.name.startsWith('Mip ')).map((f) => f.n)).toEqual([128, 32, 8, 8, 8]);
    expect(field(m, 'Mip 4')?.val).toBe('1×1, 8 byte');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Pixel format', 'Capabilities', 'Surface data']);
  });

  test('DX10 BC7 cube map: six faces of two mips each', () => {
    const b = dx10(8, 8, 98, 2, 4, 1, 6 * (4 * 16 + 16));
    const m = run(dds, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'DXGI format')?.val).toBe('98 (BC7_UNORM)');
    expect(field(m, 'Misc flags')?.val).toBe('0x4: cube map');
    expect(m.fields.filter((f) => f.name.startsWith('Mip '))).toHaveLength(12);
    expect(field(m, 'Mip 1 (face -Z)')?.n).toBe(16);
  });

  test('uncompressed RGBA, unknown formats and trailing bytes', () => {
    const a = dx10(3, 2, 28, 1, 0, 1, 3 * 2 * 4 + 5);
    const m = run(dds, a);
    expectCoverage(m, a.length);
    expect(field(m, 'Mip 0')?.n).toBe(24);
    expect(field(m, 'Trailing data')?.n).toBe(5);
    const u = dx10(4, 4, 999, 1, 0, 1, 10);
    expectCoverage(run(dds, u), u.length);
    expect(field(run(dds, u), 'Surface data')?.n).toBe(10);
  });

  test('a huge array is capped', () => {
    const b = dx10(4, 4, 71, 1, 0, 5000, 5000 * 8);
    const m = run(dds, b);
    expectCoverage(m, b.length);
    expect(field(m, 'More surfaces')?.n).toBe(3000 * 8);
  });

  test('matcher accepts only DDS', async () => {
    expect(ddsMatch(new TextEncoder().encode('DDS hello'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'dds') expect(ddsMatch(await load(f.sample))).toBe(false);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('dds/sample.dds');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(dds, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(dds, c), c.length);
  });
});
