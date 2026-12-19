import { describe, expect, test } from 'bun:test';
import { max3ds, max3dsMatch } from '../../src/formats/max3ds';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('3ds', () => {
  test('sample: chunk tree, material, object, vertices, faces', async () => {
    const b = await load('max3ds/sample.3ds');
    expect(max3dsMatch(b)).toBe(true);
    const m = run(max3ds, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Main', '3D editor', 'Material', 'Object · FileAnatomy']);
    expect(field(m, 'RGB')?.val).toBe('255, 79, 0 · #ff4f00');
    expect(field(m, 'Vertex 7')?.val).toBe('1, 1, 1');
    expect(field(m, 'Face 0')?.val).toBe('0, 1, 3');
    expect(field(m, 'Face 0')?.n).toBe(6);
    expect(field(m, 'Face flags')?.val).toBe('0x7');
    expect(field(m, 'Material name')?.val).toBe('Orange');
  });

  test('matcher: 3DS only', async () => {
    for (const f of FORMATS) if (f.key !== 'max3ds') expect(max3dsMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('max3ds/sample.3ds');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(max3ds, b.subarray(0, n)), n);
    for (const c of mutations(b, 400)) expectCoverage(run(max3ds, c), c.length);
  });

  test('smoothing groups: one mask per face from the first byte, with no count', () => {
    const b = new Uint8Array([0x4d, 0x4d, 20, 0, 0, 0, 0x50, 0x41, 14, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]);
    const m = run(max3ds, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Count')).toBeUndefined();
    expect([field(m, 'Face 0')?.val, field(m, 'Face 1')?.val]).toEqual(['0x1', '0x2']);
  });
});
