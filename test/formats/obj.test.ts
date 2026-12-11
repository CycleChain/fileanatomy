import { describe, expect, test } from 'bun:test';
import { obj, objMatch } from '../../src/formats/obj';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('obj', () => {
  test('sample: comments, object, vertices, normals, UVs, faces', async () => {
    const b = await load('obj/sample.obj');
    expect(objMatch(b)).toBe(true);
    const m = run(obj, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Object name · FileAnatomy']);
    expect(field(m, 'Vertex 8')?.val).toBe('1.000000 1.000000 -1.000000');
    expect(field(m, 'Face 1')?.val).toBe('1/1/1 2/2/1 4/3/1 3/4/1');
    expect(m.fields.filter((f) => f.name.startsWith('Face')).length).toBe(6);
  });

  test('matcher: OBJ text only', async () => {
    const e = new TextEncoder();
    expect(objMatch(e.encode('# x\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'))).toBe(true);
    expect(objMatch(e.encode('hello\nv 0 0 0\n'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'obj') expect(objMatch(await load(f.sample))).toBe(false);
  });

  test('the line cap, truncation and mutations keep coverage', async () => {
    const big = new TextEncoder().encode('v 0 0 0\n'.repeat(21000));
    const m = run(obj, big);
    expectCoverage(m, big.length);
    expect(field(m, 'More lines')).toBeDefined();
    const b = await load('obj/sample.obj');
    for (let n = 0; n <= b.length; n += 5) expectCoverage(run(obj, b.subarray(0, n)), n);
    for (const c of mutations(b, 200)) expectCoverage(run(obj, c), c.length);
  });
});
