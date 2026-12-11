import { describe, expect, test } from 'bun:test';
import { tim, timMatch } from '../../src/formats/tim';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);

describe('tim', () => {
  test('sample: 4-bit image with a 16-colour CLUT', async () => {
    const b = await load('tim/sample.tim');
    expect(b.length).toBe(128);
    expect(timMatch(b)).toBe(true);
    const m = run(tim, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(names(m)).toEqual(['Header', 'CLUT', 'Image']);
    expect(field(m, 'ID')?.val).toBe('0x10');
    expect(field(m, 'Flags')?.val).toBe('0x8: 4-bit indexed, CLUT present');
    expect(field(m, 'Flags')?.bits?.length).toBe(2);
    expect(field(m, 'CLUT block length')?.val).toBe('44 byte');
    expect(field(m, 'CLUT VRAM X')?.val).toBe('0');
    expect(field(m, 'CLUT VRAM Y')?.val).toBe('480');
    expect(field(m, 'Colours per CLUT')?.val).toBe('16');
    expect(field(m, 'CLUT count')?.val).toBe('1');
    expect(field(m, 'CLUT entries')?.n).toBe(32);
    expect(field(m, 'Image block length')?.val).toBe('76 byte');
    expect(field(m, 'Image VRAM X')?.val).toBe('640');
    expect(field(m, 'Image width')?.val).toBe('4 × 16 bit (16 px)');
    expect(field(m, 'Image height')?.val).toBe('8 px');
    expect(field(m, 'Pixels')?.n).toBe(64);
  });

  test('presets: 8-bit, 16-bit and 24-bit', async () => {
    const e8 = await load('tim/presets/8bit.tim');
    const m8 = run(tim, e8);
    expectCoverage(m8, e8.length);
    expect(timMatch(e8)).toBe(true);
    expect(field(m8, 'Flags')?.val).toBe('0x9: 8-bit indexed, CLUT present');
    expect(field(m8, 'Colours per CLUT')?.val).toBe('256');
    expect(field(m8, 'Image width')?.val).toBe('4 × 16 bit (8 px)');
    for (const [f, flags, width] of [
      ['16bit', '0x2: 16-bit direct', '4 × 16 bit (4 px)'],
      ['24bit', '0x3: 24-bit direct', '6 × 16 bit (4 px)'],
    ]) {
      const b = await load(`tim/presets/${f}.tim`);
      expect(timMatch(b)).toBe(true);
      const m = run(tim, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((x) => x.k === 'gap')).toBe(false);
      expect(names(m)).toEqual(['Header', 'Image']);
      expect(field(m, 'Flags')?.val).toBe(flags!);
      expect(field(m, 'Image width')?.val).toBe(width!);
    }
  });

  test('bytes after the image block are trailing data', async () => {
    const s = await load('tim/sample.tim');
    const b = new Uint8Array(s.length + 5);
    b.set(s);
    const m = run(tim, b);
    expectCoverage(m, b.length);
    expect(m.fields.at(-1)?.tail).toBe(true);
    expect(m.short).toBeUndefined();
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const s = await load('tim/sample.tim');
    const bad = (i: number, v: number) => {
      const c = s.slice();
      c[i] = v;
      return timMatch(c);
    };
    expect(bad(1, 1)).toBe(false); // version
    expect(bad(4, 5)).toBe(false); // pixel mode 5
    expect(bad(5, 1)).toBe(false); // reserved flag bits
    expect(bad(8, 4)).toBe(false); // first block shorter than its header
    expect(timMatch(s.subarray(0, 7))).toBe(false);
    // the ID alone, or a block of zero size, is not enough
    expect(timMatch(s.subarray(0, 19))).toBe(false);
    expect(timMatch(new Uint8Array([0x10, 0, 0, 0, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'tim') continue;
      expect(timMatch(await load(f.sample))).toBe(false);
    }
  });

  test('Turkish run gives the same offsets', async () => {
    const b = await load('tim/sample.tim');
    const en = run(tim, b);
    const tr = run(tim, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Başlık', 'CLUT', 'Görüntü']);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['tim/sample.tim', 'tim/presets/8bit.tim', 'tim/presets/24bit.tim']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) {
        const m = run(tim, b.subarray(0, n));
        expectCoverage(m, n);
        if (n < b.length) expect(m.short).toBeDefined();
      }
      for (const c of mutations(b, 300)) expectCoverage(run(tim, c), c.length);
    }
  });
});
