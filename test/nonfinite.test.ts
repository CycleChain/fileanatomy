import { expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { diagnose } from '../src/core/diagnose';
import { translator } from '../src/core/i18n';
import { parse } from '../src/formats';
import { expectCoverage, load } from './helpers';

const NAN = [0, 0, 0xc0, 0x7f], INF = [0, 0, 0x80, 0x7f], NEG = [0, 0, 0x80, 0xff]; // IEEE 754 binary32, little-endian
const MAX = [0xff, 0xff, 0x7f, 0x7f]; // the largest finite float32

/** The verdict in both languages; the warnings must be the same ones. */
function check(b: Uint8Array) {
  const [en, tr] = (['en', 'tr'] as const).map((l) => {
    const m = parse(b, l);
    expectCoverage(m, b.length);
    return { m, d: diagnose(m, b, translator(l)) };
  });
  expect(tr!.m.fields.length).toBe(en!.m.fields.length);
  expect(tr!.d.findings.map((x) => [x.level, x.f])).toEqual(en!.d.findings.map((x) => [x.level, x.f]));
  return { status: en!.d.status, warn: en!.d.findings.filter((x) => x.level === 'warn'), fields: en!.m.fields };
}

const DAMAGE: [string, string, number][] = [
  ['md2/sample.md2', 'Scale', 4], ['md2/sample.md2', 'Translate', 8], ['md2/sample.md2', 'Command 0 vertex 0', 4],
  ['mdl/sample.mdl', 'Scale', 0], ['mdl/sample.mdl', 'Origin', 8], ['mdl/sample.mdl', 'Bounding radius', 0], ['mdl/sample.mdl', 'Eye position', 4],
  ['mdl/sample.mdl', 'Size', 0], ['mdl/presets/skin-group.mdl', 'Interval 1', 0],
  ['max3ds/sample.3ds', 'Vertex 0', 8], ['max3ds/sample.3ds', 'UV 1', 4], ['max3ds/sample.3ds', 'Axis X', 0], ['max3ds/sample.3ds', 'Origin', 8], ['max3ds/sample.3ds', 'Value', 0],
  ['rws/presets/rw31.dff', 'Lighting', 4], ['rws/presets/rw31.dff', 'Frame 0 rotation', 16], ['rws/presets/rw31.dff', 'Frame 0 position', 0],
  ['rws/presets/rw31.dff', 'Morph target 0 bounding sphere', 12], ['rws/presets/rw31.dff', 'Morph target 0 positions', 8],
  ['rws/sample.dff', 'Texture coordinates 0', 4],
  ['gltf/sample.glb', 'Buffer view 0', 12],
];

test('a NaN or infinity in the geometry makes a model suspicious, at the field that holds it', async () => {
  for (const [file, name, at] of DAMAGE) {
    const b = (await load(file)).slice();
    const i = parse(b, 'en').fields.findIndex((x) => x.name === name);
    if (i < 0) throw new Error(`${file} has no ${name}`);
    const o = parse(b, 'en').fields[i]!.o + at;
    for (const v of [NAN, INF, NEG]) {
      b.set(v, o);
      const { status, warn } = check(b);
      expect([file, name, status, warn.map((x) => [x.f, x.why])]).toEqual([file, name, 'suspicious', [[i, 'value']]]);
    }
    b.set(MAX, o);
    expect([file, name, check(b).status]).toEqual([file, name, 'healthy']);
  }
});

test('a model full of NaN lists five findings and counts the rest', async () => {
  const b = (await load('max3ds/sample.3ds')).slice();
  const verts = parse(b, 'en').fields.filter((x) => /^(Vertex|UV) \d/.test(x.name));
  for (const f of verts) b.set(NAN, f.o);
  const { warn } = check(b);
  expect(verts.length).toBeGreaterThan(5);
  expect(warn.map((x) => x.why)).toEqual([...Array(5).fill('value'), 'more']);
});

const u32 = (...x: number[]) => x.flatMap((n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
const text = (s: string) => [...new TextEncoder().encode(s)];

test('3DS: a camera shown as plain data, and vertices past the ones mapped one by one', () => {
  const chunk = (id: number, x: number[]): number[] => [id & 255, id >> 8, ...u32(x.length + 6), ...x];
  const model = (obj: number[]) => new Uint8Array(chunk(0x4d4d, [...chunk(2, u32(3)), ...chunk(0x3d3d, chunk(0x4000, [65, 0, ...obj]))]));
  const cam = (roll: number[]) => model(chunk(0x4700, [...u32(0, 0, 0, 0, 0, 0), ...roll, ...u32(0)]));
  expect(check(cam(u32(0))).status).toBe('healthy');
  expect(check(cam(NAN)).warn.map((x) => x.detail)).toEqual([expect.stringMatching(/^32 byte · the value at 0x\w+ is not a usable number/)]);
  const n = 10_002;
  const xs = Array(n * 12).fill(0) as number[];
  xs.splice(xs.length - 4, 4, ...INF);
  const m = check(model(chunk(0x4100, chunk(0x4110, [n & 255, n >> 8, ...xs]))));
  expect(m.warn.map((x) => m.fields[x.f]!.name)).toEqual(['More data']);
});

/** FBX 7400 with one node of the given name and property bytes. */
function fbx(name: string, count: number, props: number[]) {
  const end = 27 + 13 + name.length + props.length;
  return new Uint8Array([...text('Kaydara FBX Binary  '), 0, 0x1a, 0, ...u32(7400, end, count, props.length), name.length, ...text(name), ...props, ...Array(13).fill(0),
    0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b]);
}

test('binary FBX: geometry arrays, stored and zlib, and the placement of a model; other floats may be any value', () => {
  const NAN64 = [0, 0, 0, 0, 0, 0, 0xf8, 0x7f], ONE64 = [0, 0, 0, 0, 0, 0, 0xf0, 0x3f];
  const array = (data: number[], z: boolean) => {
    const x = z ? [...zlibSync(new Uint8Array(data))] : data;
    return [...text('d'), ...u32(data.length / 8, z ? 1 : 0, x.length), ...x];
  };
  for (const z of [false, true]) {
    expect(check(fbx('Vertices', 1, array([...ONE64, ...ONE64, ...ONE64], z))).status).toBe('healthy');
    const m = check(fbx('Vertices', 1, array([...ONE64, ...ONE64, ...NAN64], z)));
    expect(m.warn.map((x) => x.detail)).toEqual([expect.stringContaining(' · value 2 is not a usable number')]);
    expect(check(fbx('KeyValueDouble', 1, array(NAN64, z))).status).toBe('healthy');
  }
  const p = (name: string) => fbx('P', 2, [...text('S'), ...u32(name.length), ...text(name), ...text('D'), ...NAN64]);
  expect(check(p('Lcl Translation')).status).toBe('suspicious');
  expect(check(p('MyProperty')).status).toBe('healthy');
  // before version 7000: a D property for each value, and Property records in place of P
  const d = (x: number[]) => [...text('D'), ...x];
  expect(check(fbx('Vertices', 3, [...d(ONE64), ...d(NAN64), ...d(ONE64)])).status).toBe('suspicious');
  const old = (name: string) => fbx('Property', 2, [...text('S'), ...u32(name.length), ...text(name), ...d(NAN64)]);
  expect([check(old('Lcl Translation')).status, check(old('MyProperty')).status]).toEqual(['suspicious', 'healthy']);
});

/** A GLB whose BIN chunk holds `bin`. */
function glb(doc: object, bin: number[], version = '2.0') {
  let j = JSON.stringify({ asset: { version }, buffers: [{ byteLength: bin.length }], ...doc });
  j = j.padEnd(Math.ceil(j.length / 4) * 4);
  return new Uint8Array([...text('glTF'), ...u32(2, 28 + j.length + bin.length, j.length, 0x4e4f534a), ...text(j), ...u32(bin.length, 0x004e4942), ...bin]);
}

test('GLB: each float accessor is named once, by its stride; integers, spare matrices and data past the count are not floats to check', () => {
  const one = u32(0x3f800000);
  const view = (byteOffset: number, byteLength: number, byteStride?: number) => ({ buffer: 0, byteOffset, byteLength, byteStride });
  const acc = (bufferView: number, count: number, type: string, byteOffset = 0, componentType = 5126) => ({ bufferView, count, type, byteOffset, componentType });
  // two interleaved SCALAR accessors; both of the first one's values are bad, the second is fine
  const both = { bufferViews: [view(0, 16, 8)], accessors: [acc(0, 2, 'SCALAR'), acc(0, 2, 'SCALAR', 4)] };
  const a = glb(both, [...NAN, ...one, ...INF, ...one]);
  const { warn } = check(a);
  expect(warn.map((x) => x.detail)).toEqual([`accessor 0: the value at 0x${(a.length - 16).toString(16).toUpperCase()} is not a usable number, 16 byte at ${a.length - 16}`]);
  expect(check(glb(both, [...NAN, ...INF, ...one, ...one])).warn[0]!.detail.match(/accessor \d/g)).toEqual(['accessor 0', 'accessor 1']);
  // 0x7FC00000 as an unsigned int, and a NaN after the last element
  expect(check(glb({ bufferViews: [view(0, 4)], accessors: [acc(0, 1, 'SCALAR', 0, 5125)] }, NAN)).status).toBe('healthy');
  expect(check(glb({ bufferViews: [view(0, 8)], accessors: [acc(0, 1, 'SCALAR')] }, [...one, ...NAN])).status).toBe('healthy');
  // “from zero to the number of joints (exclusive)”
  const mats = [...Array(16).fill(one).flat(), ...Array(16).fill(NAN).flat()];
  const skin = (...skins: number[][]) => glb({ bufferViews: [view(0, 128)], accessors: [acc(0, 2, 'MAT4')], skins: skins.map((joints) => ({ joints, inverseBindMatrices: 0 })) }, mats);
  expect([check(skin([0])).status, check(skin([0, 1])).status, check(skin([0, 1], [0])).status]).toEqual(['healthy', 'suspicious', 'suspicious']);
  // sparse values over an accessor with no view of its own
  const sparse = glb({ bufferViews: [view(0, 4), view(4, 4)], accessors: [{ count: 1, type: 'SCALAR', componentType: 5126, sparse: { count: 1, indices: { bufferView: 0, componentType: 5125 }, values: { bufferView: 1 } } }] }, [...u32(0), ...NAN]);
  const s = check(sparse);
  expect(s.warn.map((x) => s.fields[x.f]!.name)).toEqual(['Buffer view 1']);
});

test('GLB: many accessors over the same bytes stay linear', () => {
  const n = 20_000;
  const bin = Array(4 * n).fill(0) as number[];
  const b = glb({ bufferViews: [{ buffer: 0, byteLength: bin.length }], accessors: Array(n).fill({ bufferView: 0, componentType: 5126, count: n, type: 'SCALAR' }) }, bin);
  const t0 = performance.now();
  check(b);
  expect(performance.now() - t0).toBeLessThan(2000);
});

test('glTF 1.0 does not forbid such values, so the file stays healthy', async () => {
  const b = (await load('gltf/presets/binary-v1.glb')).slice();
  const f = parse(b, 'en').fields.find((x) => x.val.includes('POSITION'))!;
  b.set(NAN, f.o);
  expect(check(b).status).toBe('healthy');
});
