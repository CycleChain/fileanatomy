import { describe, expect, test } from 'bun:test';
import { blend, blendMatch } from '../../src/formats/blend';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('blend', () => {
  test('sample: header, blocks named by SDNA and ID name, DNA1, ENDB', async () => {
    const b = await load('blend/sample.blend');
    expect(blendMatch(b)).toBe(true);
    const m = run(blend, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Blender version')?.val).toBe('0502 · 5.2');
    expect(field(m, 'Header size')?.desc).toContain('Blender 5.0 and later');
    expect(field(run(blend, b, 'tr'), 'Başlık boyutu')?.desc).toContain('Blender 5.0 ve sonrası');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'GLOB', 'OB · FileAnatomy', 'ME · Cube', 'MA · Orange', 'DNA1', 'ENDB']);
    expect(m.fields.some((f) => f.val === 'Mesh · MECube')).toBe(true);
    expect(m.fields.some((f) => /^\d+ structs$/.test(f.val))).toBe(true);
  });

  test('matcher: old 12-byte header too, nothing else', async () => {
    expect(blendMatch(new TextEncoder().encode('BLENDER-v300REND'))).toBe(true);
    expect(blendMatch(new TextEncoder().encode('BLENDER is a word'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'blend') expect(blendMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('blend/sample.blend');
    for (let n = 0; n <= b.length; n += 997) expectCoverage(run(blend, b.subarray(0, n)), n);
    for (const c of mutations(b, 200)) expectCoverage(run(blend, c), c.length);
  });
});
