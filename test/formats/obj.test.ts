import { describe, expect, test } from 'bun:test';
import { obj, objMatch } from '../../src/formats/obj';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
const text = (s: string) => new TextEncoder().encode(s);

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

  test('matcher: long comment header, every statement of the format, line continuation', () => {
    const is = (s: string) => objMatch(new TextEncoder().encode(s));
    const v = 'v 0 0 0\nv 1 0 0\nv 0 1 0\n';
    expect(is('# made by hand\n'.repeat(400) + v + 'f 1 2 3\n')).toBe(true);
    expect(is('# made by hand\n'.repeat(400))).toBe(false);
    expect(is('# made by hand\n'.repeat(400) + 'hello\n' + v)).toBe(false);
    expect(is(`${v}cstype bspline\ndeg 3\ncurv 0 1 1 2 3\nparm u 0 1\nend\n`)).toBe(true);
    expect(is(`mg 0\nlod 1\n${v}`)).toBe(true);
    expect(is(`${v}f 1 2 \\\n3\n`)).toBe(true);
    expect(is(`# C:\\models\\\n${v}`)).toBe(true);
    expect(is('call x\nend\n')).toBe(false);
  });

  test('a statement continued with a backslash is one field', () => {
    const b = new TextEncoder().encode('# a\\\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 \\\r\n2 \\\n3\n');
    const m = run(obj, b);
    expectCoverage(m, b.length);
    expect(m.fields.map((f) => f.name)).toEqual(['Comment', 'Vertex 1', 'Vertex 2', 'Vertex 3', 'Face 1']);
    expect(field(m, 'Face 1')?.val.split(/\s+/)).toEqual(['1', '2', '3']);
  });

  test('a line that starts with “constructor” is a plain statement', () => {
    const m = run(obj, new TextEncoder().encode('v 0 0 0\nv 1 0 0\nconstructor 1\nconstructor 2\n'));
    expect(m.fields.map((f) => f.name)).toEqual(['Vertex 1', 'Vertex 2', 'Statement', 'Statement']);
  });

  test('a long first line with many continuations stays fast', () => {
    const b = new TextEncoder().encode('v 0 0 0\n' + ' '.repeat(200_000) + '\\\n' + '\\\n'.repeat(200_000));
    const t0 = performance.now();
    expectCoverage(run(obj, b), b.length);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  test('a comment at the end of a statement is not part of it', () => {
    const b = text('v 0 0 0 # a b\nv 1 0 0\nv 0 1 0\nv 1.#IND 0 0\nusemtl red\nf 1 2 3 # tri\nf 1 2 3\n');
    const m = parse(b);
    expectCoverage(m, b.length);
    expect(field(m, 'Vertex 1')).toMatchObject({ val: '0 0 0', desc: 'Geometric vertex: x y z and an optional w (default 1). Comment on the line: a b' });
    expect(field(m, 'Vertex 4')?.val).toBe('1.#IND 0 0');
    expect(field(m, 'Use material')?.val).toBe('red');
    expect(field(m, 'Face 1')?.val).toBe('1 2 3');
    const say = m.tour!.map((s) => s.say).join('\n');
    expect(say).toContain('3 corners, a triangle.');
    expect(say).toContain('“red”');
    expect(say).toContain('2 triangles)');
    expect(say).not.toContain('more number');
    expect(say).not.toContain('# a b');
  });

  test('a name keeps its #, a list of numbers does not', () => {
    const m = parse(text('mtllib set #1.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\no Cube #2\ng wheel # left\nusemtl red # x\nusemap wood #3\ns 1 # smooth\nf 1 2 3 # tri\n'));
    for (const [name, val] of [['Material library', 'set #1.mtl'], ['Object name', 'Cube #2'], ['Group name', 'wheel # left'], ['Use material', 'red # x'], ['Statement', 'wood #3'], ['Smoothing group', '1'], ['Face 1', '1 2 3']] as const) expect([name, field(m, name)?.val]).toEqual([name, val]);
    expect(m.groups.map((g) => g.name)).toContain('Object name · Cube #2');
    const say = m.tour!.map((s) => s.say).join('\n');
    for (const x of ['“set #1.mtl”', '“Cube #2”', '“red # x”']) expect(say).toContain(x);
  });

  test('matcher: skin weights (vw) and OpenSubdiv tags (t) are allowed, other words are not', () => {
    const v = 'v 0 0 0\nv 1 0 0\nv 0 1 0\n';
    for (const x of ['vw 0 0 1', 't crease 2/1/0 0 1 2.0']) expect(parse(text(`${v}${x}\nf 1 2 3\n`)).fmt).toBe('OBJ');
    expect(objMatch(text(`${v}hello 1\nf 1 2 3\n`))).toBe(false);
    expect(objMatch(text('t 1\nvw 0 0 1\n'))).toBe(false);
  });
});
