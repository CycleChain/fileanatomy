import { describe, expect, test } from 'bun:test';
import { pif, pifMatch } from '../../src/formats/pif';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const P = 'pif/presets/';

describe('pif', () => {
  test('sample: file header, information header, colour table, RLE packets', async () => {
    const b = await load('pif/sample.pif');
    expect(pifMatch(b)).toBe(true);
    const m = run(pif, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(m.groups.map((g) => g.name)).toEqual(['File header', 'Information header', 'Colour table', 'Pixel data']);
    expect(field(m, 'Signature')?.val).toBe('PIF\\0');
    expect(field(m, 'File size')?.val).toBe('57 byte');
    expect(field(m, 'Pixel data offset')?.val).toBe('0x28');
    expect(field(m, 'Image type')?.val).toBe('0x4952 (indexed, RGB888 colour table)');
    expect(field(m, 'Bits per pixel')?.val).toBe('8 bit');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Height')?.val).toBe('4 px');
    expect(field(m, 'Image size')?.val).toBe('17 byte');
    expect(field(m, 'Colour table size')?.val).toBe('12 byte (4 colours)');
    expect(field(m, 'Compression')?.val).toBe('0x7DDE (RLE)');
    expect(field(m, 'Colour table')?.n).toBe(12);
    const packets = m.fields.filter((f) => f.name === 'RLE packet');
    expect(packets.map((f) => f.n)).toEqual([2, 9, 2, 2, 2]);
    expect(packets[0]?.val).toBe('run: 1 pixel × 8');
    expect(packets[1]?.val).toBe('8 raw pixels');
  });

  test('presets: raw RGB888, RLE RGB565, black and white, 16 colours', async () => {
    const raw = await load(P + 'rgb888.pif');
    const m = run(pif, raw);
    expectCoverage(m, raw.length);
    expect(field(m, 'Image type')?.val).toBe('0x433C (RGB888)');
    expect(field(m, 'Compression')?.val).toBe('0 (none)');
    expect(field(m, 'Pixels')?.n).toBe(24);
    expect(m.groups.map((g) => g.name)).toEqual(['File header', 'Information header', 'Pixel data']);
    const c = await load(P + 'rgb565-rle.pif');
    const mc = run(pif, c);
    expectCoverage(mc, c.length);
    expect(mc.fields.filter((f) => f.name === 'RLE packet').map((f) => f.n)).toEqual([3, 5, 3]);
    for (const [f, type, n] of [['bw.pif', '0x7DAA (black and white)', 8], ['rgb16c.pif', '0xB895 (16 fixed colours)', 8]] as const) {
      const x = await load(P + f);
      expect(pifMatch(x)).toBe(true);
      const mx = run(pif, x);
      expectCoverage(mx, x.length);
      expect(field(mx, 'Image type')?.val).toBe(type);
      expect(field(mx, 'Pixels')?.n).toBe(n);
      expect(mx.fields.some((g) => g.k === 'gap')).toBe(false);
    }
  });

  test('matcher rejects look-alikes', async () => {
    const b = await load('pif/sample.pif');
    const bad = (i: number, v: number) => {
      const c = b.slice();
      c[i] = v;
      return c;
    };
    expect(pifMatch(bad(3, 0x20))).toBe(false); // "PIF " is not the signature
    expect(pifMatch(bad(12, 0x00))).toBe(false); // unknown image type
    expect(pifMatch(bad(26, 0x01))).toBe(false); // unknown compression
    expect(pifMatch(b.subarray(0, 20))).toBe(false);
    expect(pifMatch(new TextEncoder().encode('PIF\0 is also how a text file could begin..'))).toBe(false);
    for (const name of ['tga/sample.tga', 'bmp/sample.bmp', 'png/sample.png']) expect(pifMatch(await load(name))).toBe(false);
  });

  test('appended bytes are trailing data; a cut file is short', async () => {
    const b = await load('pif/sample.pif');
    const extra = new Uint8Array(b.length + 5);
    extra.set(b);
    const m = run(pif, extra);
    expectCoverage(m, extra.length);
    const last = m.fields[m.fields.length - 1]!;
    expect([last.name, last.tail]).toEqual(['Trailing data', true]);
    expect(run(pif, b.subarray(0, 50)).short).toBe(50);
  });

  test('an RLE packet that runs past width × height is marked', async () => {
    const b = (await load('pif/sample.pif')).slice();
    b[0x28] = 0x7f; // first run: 127 pixels in an 8 × 4 image
    const m = run(pif, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'RLE packet')[0]?.bad).toBe('value');
    expect(run(pif, await load('pif/sample.pif')).fields.some((f) => f.bad)).toBe(false);
  });

  test('a long RLE stream is capped and still covered', () => {
    const n = 5000;
    const b = new Uint8Array(28 + n * 2);
    const v = new DataView(b.buffer);
    b.set([0x50, 0x49, 0x46, 0]);
    v.setUint32(4, b.length, true);
    v.setUint32(8, 28, true);
    v.setUint16(12, 0x1e53, true);
    v.setUint16(14, 8, true);
    v.setUint16(16, n, true);
    v.setUint16(18, 1, true);
    v.setUint32(20, n * 2, true);
    v.setUint16(26, 0x7dde, true);
    for (let i = 0; i < n; i++) b[28 + i * 2] = 1;
    const m = run(pif, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'RLE packet')).toHaveLength(2000);
    expect(field(m, 'More RLE packets')?.n).toBe(3000 * 2);
  });

  test('truncation at every length and mutations keep coverage; Turkish keeps offsets', async () => {
    const b = await load('pif/sample.pif');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(pif, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(pif, c), c.length);
    const en = run(pif, b);
    const tr = run(pif, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Dosya başlığı', 'Bilgi başlığı', 'Renk tablosu', 'Piksel verisi']);
  });
});
