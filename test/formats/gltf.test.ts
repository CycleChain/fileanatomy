import { describe, expect, test } from 'bun:test';
import { gltf, gltfMatch } from '../../src/formats/gltf';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
const le = (...x: number[]) => x.flatMap((n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const JSON_ID = 0x4e4f534a;
const BIN_ID = 0x004e4942;
/** A GLB of the given chunks (type, data and, when wrong on purpose, length); `len` replaces the total length. */
const glb = (chunks: [number, string, number?][], len?: number) => {
  const body = chunks.flatMap(([ty, s, n]) => [...le(n ?? s.length, ty), ...new TextEncoder().encode(s)]);
  return Uint8Array.from([0x67, 0x6c, 0x54, 0x46, ...le(2, len ?? 12 + body.length), ...body]);
};
const OK = '{"asset":{"version":"2.0"}} ';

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

  test('container errors break the verdict: no JSON chunk, invalid JSON, no version, a chunk past the GLB', () => {
    expect(verdict(glb([[JSON_ID, OK]]))).toMatchObject({ status: 'healthy', findings: [] });
    const broken: Record<string, Uint8Array> = {
      header: glb([]),
      'cut chunk header': glb([[JSON_ID, OK]]).subarray(0, 17),
      'length 0': glb([[JSON_ID, OK]], 0),
      'length 13': glb([[JSON_ID, OK]], 13),
      'BIN only': glb([[BIN_ID, 'abcd']]),
      'unknown first': glb([[0x12345678, 'abcd'], [JSON_ID, OK]]),
      'empty JSON': glb([[JSON_ID, '']]),
      'invalid JSON': glb([[JSON_ID, '{]  ']]),
      'unclosed JSON': glb([[JSON_ID, '{"a":1  ']]),
      'JSON array': glb([[JSON_ID, '[1]  ']]),
      'no version': glb([[JSON_ID, '{}  ']]),
      'chunk past the end': glb([[JSON_ID, OK, 400]]),
      'chunk past the GLB': glb([[JSON_ID, OK], [BIN_ID, 'abcd']], 12 + 8 + OK.length + 8 + 2),
      'text': new TextEncoder().encode('{"asset":{"version":"2.0"},"nodes":[1,,2]}'),
    };
    for (const [k, b] of Object.entries(broken)) {
      expect([k, parse(b).fmt, verdict(b).status]).toEqual([k, 'glTF', 'broken']);
      expectCoverage(run(gltf, b), b.length);
      expect(run(gltf, b, 'tr').fields.length).toBe(run(gltf, b).fields.length);
    }
    expect(verdict(broken['invalid JSON']!).findings[0]).toMatchObject({ level: 'error', why: 'value', detail: '{ · not a valid JSON object at 20' });
  });

  test('an unaligned chunk length is a warning, since the JSON still reads', () => {
    expect(verdict(glb([[JSON_ID, OK.trim()]]))).toMatchObject({ status: 'suspicious', findings: [{ level: 'warn', title: 'Unexpected value: Chunk length (JSON chunk)' }] });
  });

  test('the tour says “1 byte is”', () => {
    const say = (b: Uint8Array) => parse(b).tour!.map((s) => s.say).join(' ');
    const n = glb([[JSON_ID, OK]]).length;
    expect(say(glb([[JSON_ID, OK]], n + 1))).toContain('it was cut, and 1 byte is missing.');
    expect(say(glb([[JSON_ID, OK]], n + 2))).toContain('2 bytes are missing.');
    expect(say(Uint8Array.from([...glb([[JSON_ID, OK]]), 0]))).toContain('the 1 byte after it is not part of it.');
  });

  test('long runs of spaces in the JSON stay fast', () => {
    const t0 = performance.now();
    parse(glb([[JSON_ID, `{"asset":{"version":"2.0"},"a":"${' '.repeat(400_000)}"}`]]));
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
