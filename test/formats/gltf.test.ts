import { describe, expect, test } from 'bun:test';
import { gltf, gltfMatch } from '../../src/formats/gltf';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { load as compile, parseWith } from '../../scripts/check-ksy';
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

describe('glTF 1.0', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  /** A version 1 container; `cl` and `fmt` replace the content length and format. */
  const v1 = (json: string, body = '', { cl = json.length, fmt = 0, len = 20 + json.length + body.length } = {}) => Uint8Array.from([0x67, 0x6c, 0x54, 0x46, ...le(1, len, cl, fmt), ...enc(json + body)]);
  const V1 = '{"asset":{"version":"1.0"}} ';

  test('container version 1: 20-byte header, JSON content, body views named by what reads them', async () => {
    const b = await load('gltf/presets/binary-v1.glb');
    const m = parse(b);
    expect(m.fmt).toBe('glTF');
    expectCoverage(m, b.length);
    expect(verdict(b)).toMatchObject({ status: 'healthy', findings: [] });
    expect(m.groups.map((g) => g.name)).toEqual(['GLB header', 'JSON content', 'Binary body']);
    const cl = new DataView(b.buffer).getUint32(12, true);
    expect(m.fields.slice(0, 5).map((f) => [f.o, f.n, f.name, f.val])).toEqual([[0, 4, 'Magic', 'glTF'], [4, 4, 'Version', '1'], [8, 4, 'Length', `${b.length} byte`], [12, 4, 'Content length', `${cl} byte`], [16, 4, 'Content format', '0 · JSON']]);
    // each view is where the JSON says, counted from the start of the body
    const doc = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + cl)));
    for (const [id, v] of Object.entries<{ byteOffset: number; byteLength: number }>(doc.bufferViews)) expect([id, field(m, `Buffer view ${id}`)?.o, field(m, `Buffer view ${id}`)?.n]).toEqual([id, 20 + cl + v.byteOffset, v.byteLength]);
    expect(field(m, 'Buffer view view_vertices')?.val).toBe('Triangle · POSITION (3 × VEC3 float), Triangle · NORMAL (3 × VEC3 float)');
    expect(field(m, 'Buffer view view_vertex_shader')?.val).toBe('shader_vertex · vertex shader');
    expect(field(m, 'Buffer view view_fragment_shader')?.val).toBe('shader_fragment · fragment shader');
    const s = field(m, 'Buffer view view_vertex_shader')!;
    expect(new TextDecoder().decode(b.subarray(s.o, s.o + s.n))).toContain('gl_Position');
    const root = parseWith(await compile(await Bun.file('samples/gltf/gltf.ksy').text()), b) as { v1: { contentLength: number; body: Uint8Array }; chunks?: unknown };
    expect([root.v1.contentLength, root.v1.body.length, root.chunks]).toEqual([cl, b.length - 20 - cl, undefined]);
  });

  test('a buffer view with an offset or length that is no whole number from 0 up is not mapped', () => {
    for (const [o, n] of [[1.5, 3.2], [-4, 8], ['"4"', '"8"'], [0, -8], ['null', 1e300]]) {
      const b = v1(`{"asset":{"version":"1.0"},"bufferViews":{"v":{"buffer":"binary_glTF","byteOffset":${o},"byteLength":${n}}}}`, 'x'.repeat(32));
      const m = parse(b);
      expectCoverage(m, b.length);
      expect(m.fields.at(-1)).toMatchObject({ o: b.length - 32, n: 32, name: 'Buffer data' });
    }
  });

  test('dictionaries show their count and IDs, in a JSON .gltf too; 2.0 arrays are unchanged', async () => {
    const m = parse(await load('gltf/presets/json-v1.gltf'));
    expect(field(m, 'accessors')?.val).toBe('3 items: accessor_indices, accessor_position, accessor_normal');
    expect(field(m, 'shaders')?.val).toBe('2 items: shader_vertex, shader_fragment');
    expect(field(m, 'programs')?.desc).toContain('fragment shader');
    expect(field(m, 'scene')?.desc).toBe('ID of the scene to show by default.');
    expect(field(parse(await load('gltf/sample.glb')), 'scene')?.desc).toBe('Index of the scene to show by default.');
  });

  test('the tour follows IDs from the scene to the first vertex and the shaders', async () => {
    const b = await load('gltf/presets/binary-v1.glb');
    const [en, tr] = [parse(b, 'en').tour!, parse(b, 'tr').tour!];
    expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
    const body = 20 + new DataView(b.buffer).getUint32(12, true);
    expect(en.at(-1)).toMatchObject({ o: body + 8, n: 12 });
    expect(en.at(-1)!.say).toContain('x 0, y 0, z 0.');
    expect(en.map((s) => s.say).join(' ')).toContain('Program “program_diffuse” joins vertex shader “shader_vertex” and fragment shader “shader_fragment”.');
    expect(parse(await load('gltf/presets/json-v1.gltf')).tour!.at(-1)!.say).toContain('is a data: URI');
  });

  test('header faults: length, content length and content format; asset may be left out', () => {
    expect(verdict(v1(V1))).toMatchObject({ status: 'healthy', findings: [] });
    expect(verdict(v1('{} ', ' '))).toMatchObject({ status: 'suspicious', findings: [{ title: 'Unexpected value: Content length (GLB header)' }] });
    expect(verdict(v1('{}  ', 'abcd')).status).toBe('healthy');
    expect(parse(Uint8Array.from([...v1(V1), 1, 2, 3])).fields.at(-1)).toMatchObject({ name: 'Trailing data', n: 3, tail: true });
    const broken: Record<string, Uint8Array> = {
      'cut header': v1(V1).subarray(0, 18),
      cut: v1(V1).subarray(0, 40),
      'length 0': v1(V1, '', { len: 0 }),
      'content 0': v1(V1, '', { cl: 0 }),
      'content past the end': v1(V1, '', { cl: 400 }),
      'content past the length': v1(V1, 'abcd', { len: 30 }),
      format: v1(V1, '', { fmt: 1 }),
      json: v1('{]  '),
      'asset without version': v1('{"asset":{}}'),
    };
    for (const [k, b] of Object.entries(broken)) {
      expect([k, parse(b).fmt, verdict(b).status]).toEqual([k, 'glTF', 'broken']);
      expectCoverage(run(gltf, b), b.length);
      expect(run(gltf, b, 'tr').fields.length).toBe(run(gltf, b).fields.length);
    }
  });

  test('truncation, mutations and odd JSON types keep coverage', async () => {
    const b = await load('gltf/presets/binary-v1.glb');
    for (let n = 0; n <= b.length; n += 23) expectCoverage(run(gltf, b.subarray(0, n)), n);
    for (const c of mutations(b, 200)) expectCoverage(run(gltf, c), c.length);
    for (const s of ['{"meshes":[null],"nodes":{"a":null},"scene":3,"scenes":null}', '{"scene":"__proto__","scenes":{"constructor":1}}', '{"scene":"s","scenes":{"s":{"nodes":["a"]}},"nodes":{"a":{"children":["a","b"]},"b":{"children":["a"]}}}', '{"bufferViews":{"a":null,"b":{"buffer":"binary_glTF","byteOffset":-9,"byteLength":4}}}'])
      expectCoverage(run(gltf, v1(s, 'abcdefgh')), 28 + s.length);
  });
});
