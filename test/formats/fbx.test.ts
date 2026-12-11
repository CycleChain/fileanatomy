import { describe, expect, test } from 'bun:test';
import { fbx, fbxMatch } from '../../src/formats/fbx';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('fbx', () => {
  test('sample: header, node tree, typed properties, footer', async () => {
    const b = await load('fbx/sample.fbx');
    expect(fbxMatch(b)).toBe(true);
    const m = run(fbx, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Version')?.val).toBe('7400 · FBX 7.4');
    const groups = m.groups.map((g) => g.name);
    for (const g of ['FBXHeaderExtension', 'GlobalSettings', 'Objects', 'Objects › Geometry', 'Connections', 'Footer']) expect(groups).toContain(g);
    expect(m.fields.some((f) => f.val === 'S · "Cube::Geometry"')).toBe(true);
    expect(m.fields.some((f) => /^d · float64\[\d+\]/.test(f.val))).toBe(true);
  });

  test('matcher: FBX only', async () => {
    for (const f of FORMATS) if (f.key !== 'fbx') expect(fbxMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('fbx/sample.fbx');
    for (let n = 0; n <= b.length; n += 97) expectCoverage(run(fbx, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(fbx, c), c.length);
  });
});
