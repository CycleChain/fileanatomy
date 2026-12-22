import { describe, expect, test } from 'bun:test';
import { fbx, fbxMatch } from '../../src/formats/fbx';
import { FORMATS } from '../../src/formats';
import { load as compile, parseWith } from '../../scripts/check-ksy';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** FBX 7400 with one node “A” that holds `props`, in either byte order. */
function made(le: boolean, count: number, props: number[]) {
  const b = new Uint8Array(27 + 14 + props.length + 13 + 16);
  const v = new DataView(b.buffer);
  b.set(new TextEncoder().encode('Kaydara FBX Binary  '));
  b.set([0x1a, le ? 0 : 1], 21);
  v.setUint32(23, 7400, le);
  v.setUint32(27, 41 + props.length, le);
  v.setUint32(31, count, le);
  v.setUint32(35, props.length, le);
  b.set([1, 0x41, ...props], 39);
  b.set([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b], b.length - 16);
  return b;
}
const vals = (b: Uint8Array) => run(fbx, b).fields.filter((f) => f.name.startsWith('Propert') && !/count|length/.test(f.name)).map((f) => f.val);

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

  test('byte 22 is the byte order: a big-endian file reads like its little-endian twin', async () => {
    const F = [0x46, 0x3f, 0x80, 0, 0]; // 1.0
    const D = [0x44, 0x3f, 0xf0, 0, 0, 0, 0, 0, 0]; // 1.0
    const props = [0x49, 0, 0, 0, 5, 0x59, 0xff, 0xfe, ...F, ...D, 0x53, 0, 0, 0, 1, 0x78];
    const big = made(false, 5, props);
    const m = parse(big, 'en');
    expectCoverage(m, big.length);
    expect(diagnose(m, big, translator('en')).status).toBe('healthy');
    expect(field(m, 'Version')?.val).toBe('7400 · FBX 7.4');
    expect(field(m, 'Byte order')?.val).toBe('1 · big-endian');
    expect(vals(big)).toEqual(['I · 5', 'Y · -2', 'F · 1', 'D · 1', 'S · "x"']);
    expect(m.tour!.map((s) => s.say).join()).toContain('then 00 1A 01. They mark a binary FBX file. The last byte is the byte order: 1, big-endian.');
    expect(m.tour![1]!.say).toContain('a big-endian uint32: 7400');
    const small = made(true, 1, [0x49, 5, 0, 0, 0]);
    expect(diagnose(parse(small, 'en'), small, translator('en')).status).toBe('healthy');
    expect(field(run(fbx, small), 'Byte order')?.val).toBe('0 · little-endian');
    expect(vals(small)).toEqual(['I · 5']);
    // the downloadable definition follows the flag too
    const Root = await compile(await Bun.file('samples/fbx/fbx.ksy').text());
    for (const b of [big, small]) expect((parseWith(Root, b) as { body: { version: number } }).body.version).toBe(7400);
  });

  test('a C byte keeps its letter; only 0 and 1 are a bool', () => {
    expect(vals(made(true, 5, [0x43, 0x57, 0x43, 0x54, 0x43, 0, 0x43, 1, 0x43, 200]))).toEqual(["C · 'W'", "C · 'T'", 'C · false', 'C · true', 'C · 200']);
  });

  test('type Z is an int8 and the properties after it are read', () => {
    const b = made(true, 3, [0x5a, 7, 0x5a, 0xff, 0x49, 5, 0, 0, 0]);
    expect(vals(b)).toEqual(['Z · 7', 'Z · -1', 'I · 5']);
    expect(parse(b, 'en').tour!.some((s) => s.say.includes('Z · 7, Z · -1, I · 5'))).toBe(true);
  });
});
