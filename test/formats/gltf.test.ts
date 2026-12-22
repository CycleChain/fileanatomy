import { describe, expect, test } from 'bun:test';
import { gltf, gltfMatch } from '../../src/formats/gltf';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('gltf', () => {
  test('sample GLB: header, JSON members, buffer views named by attribute', async () => {
    const b = await load('gltf/sample.glb');
    expect(gltfMatch(b)).toBe(true);
    const m = run(gltf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['GLB header', 'JSON chunk', 'BIN chunk']);
    expect(field(m, 'accessors')?.val).toBe('4 items');
    expect(field(m, 'Buffer view 0')?.val).toBe('Cube · POSITION (24 × VEC3 float)');
    expect(field(m, 'Buffer view 3')?.val).toBe('Cube · indices (36 × SCALAR ushort)');
  });

  test('a JSON .gltf maps its top-level members', () => {
    const j = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, scene: 0, nodes: [{}] }, null, 1));
    expect(gltfMatch(j)).toBe(true);
    const m = run(gltf, j);
    expectCoverage(m, j.length);
    expect(m.fields.map((f) => f.name)).toEqual(['Object start', 'asset', 'scene', 'nodes', 'Object end']);
  });

  test('a member named like an object’s own method has no description, and the model can be sent to the page', () => {
    const m = run(gltf, new TextEncoder().encode('{"asset":{"version":"2.0"},"constructor":[1]}'));
    expect(field(m, 'constructor')?.desc).toBe('');
    expect(() => structuredClone(m)).not.toThrow();
  });

  test('matcher: glTF only', async () => {
    for (const f of FORMATS) if (f.key !== 'gltf') expect(gltfMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('gltf/sample.glb');
    for (let n = 0; n <= b.length; n += 3) expectCoverage(run(gltf, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(gltf, c), c.length);
  });

  test('matcher: asset may hold objects before version and may come late, but must be at the top', () => {
    const is = (s: string) => gltfMatch(new TextEncoder().encode(s));
    expect(is('{"asset":{"extras":{"a":{"b":1}},"version":"2.0"},"nodes":[]}')).toBe(true);
    expect(is(JSON.stringify({ accessors: Array.from({ length: 4000 }, () => ({ componentType: 5126, count: 1 })), asset: { version: '2.0' } }))).toBe(true);
    expect(is('{"asset":{"extras":{"version":"2.0"}}}')).toBe(false);
    expect(is('{"a":{"asset":{"version":"2.0"}}}')).toBe(false);
    expect(is('{"asset":"x","version":"2.0"}')).toBe(false);
  });
});
