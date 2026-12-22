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

describe('fbx as text', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const verdict = (b: Uint8Array) => diagnose(parse(b, 'en'), b, translator('en'));
  const val = (s: string, name: string) => field(parse(enc(s), 'en'), name)?.val;
  const HEAD = '; FBX 7.4.0 project file\nFBXHeaderExtension:  {\n\tFBXVersion: 7400\n}\n';

  test('version 7: statements, blocks, arrays with a count, connections by ID', async () => {
    const b = await load('fbx/presets/ascii-v7400.fbx');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    expect(verdict(b)).toMatchObject({ status: 'healthy', findings: [] });
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'FBXHeaderExtension', 'GlobalSettings', 'Definitions', 'Objects', 'Objects › Geometry', 'Objects › Model', 'Objects › Material', 'Objects', 'Connections', 'Takes']);
    // the script that wrote the file made a cube: 8 corners, 6 quads, 3 objects, 3 links
    expect(field(m, 'FBXVersion')?.val).toBe('7400 · FBX 7.4');
    expect(field(m, 'Objects')?.val).toBe('3 objects');
    expect(field(m, 'Connections')?.val).toBe('3 connections');
    expect(field(m, 'Vertices')?.val).toBe('24 values · 8 vertices');
    expect(field(m, 'PolygonVertexIndex')?.val).toBe('24 values · 6 polygons');
    expect(m.fields.filter((f) => f.name === 'C').map((f) => f.val)).toEqual(['"OO",1002,0 · Model::Cube → scene root', '"OO",1001,1002 · Geometry::Cube → Model::Cube', '"OO",1003,1002 · Material::Red → Model::Cube']);
    const text = new TextDecoder().decode(b);
    const v = field(m, 'Vertices')!;
    expect([v.o, v.o + v.n]).toEqual([text.indexOf('\t\tVertices:'), text.indexOf('\t\tPolygonVertexIndex:')]);
    expect(parse(b, 'tr').groups.map((g) => g.name)[0]).toBe('Başlık');
  });

  test('version 6: Properties60, values over several lines, Connect by name, keys in Takes', async () => {
    const b = await load('fbx/presets/ascii-v6100.fbx');
    const m = parse(b, 'en');
    expect(verdict(b)).toMatchObject({ status: 'healthy', findings: [] });
    expect(field(m, 'FBXVersion')?.val).toBe('6100 · FBX 6.1');
    expect(field(m, 'Vertices')?.val).toBe('24 values · 8 vertices');
    expect(field(m, 'Connect')?.val).toBe('"OO", "Model::Cube", "Model::Scene"');
    expect(field(m, 'Key')?.val).toBe('0,0,L, 46186158000,2,L');
    expect(field(m, 'Properties60')?.val).toBe('3 statements');
  });

  test('matcher: the usual comment or FBXHeaderExtension after comments and blank lines, no other text', () => {
    const is = (s: string) => fbxMatch(enc(s));
    expect(is('; FBX 6.1.0 project file\r\n')).toBe(true);
    expect(is('\n; made by hand\n\nFBXHeaderExtension:  {\n')).toBe(true);
    expect(is('FBXHeaderExtension: {')).toBe(true);
    for (const s of ['; FBX settings\n[a]\nb=1\n', '; notes\nObjects: {\n}\n', 'a: FBXHeaderExtension: {', '; a comment about FBXHeaderExtension: {\n[x]\n', 'FBXHeaderExtension', ''])
      expect([s, is(s)]).toEqual([s, false]);
  });

  test('syntax a reader accepts is healthy: CR LF, a comment after a value, quoted names, a leading comma, blocks on one line', () => {
    for (const s of [
      HEAD.replaceAll('\n', '\r\n'),
      HEAD + 'Creator: "a" ; who\n',
      HEAD + '"Take 001": {\n}\n',
      HEAD + 'Video: {\n\tContent: ,\n\t"QUJD"\n}\n',
      HEAD + 'Media: { Video: { } Count: 1 }',
      HEAD + 'Name: "with ; { and } inside"\n',
      HEAD + 'E: *0 {\n\ta: \n}\n',
    ]) {
      expect([s, verdict(enc(s)).status]).toEqual([s, 'healthy']);
      expectCoverage(parse(enc(s), 'en'), enc(s).length);
    }
    expect(val(HEAD + 'Name: "with ; { and } inside"\n', 'Name')).toBe('"with ; { and } inside"');
    expect(val(HEAD + 'E: *0 {\n\ta: \n}\n', 'E')).toBe('0 values');
  });

  test('a brace, a quote or a comment inside an array, and a comment before the opening brace', () => {
    const s = HEAD + 'A: *4 { ; four } "\n\ta: "}", 2, ; two }\n3 ; three\n,"; {"\n}\nB: 1 ; one\n{\n\tC: "a}\nb: {"\n}\n';
    expect(verdict(enc(s))).toMatchObject({ status: 'healthy', findings: [] });
    expect([val(s, 'A'), val(s, 'B'), val(s, 'C')]).toEqual(['4 values', '1 · 1 statement', '"a} b: {"']);
  });

  test('a file past the line cap says that the rest was not read', () => {
    const m = parse(enc(HEAD + 'A: 1\n'.repeat(50_001)), 'en');
    expect(m.err).toContain('50,000 lines');
    expect(m.fields.at(-1)!.name).toBe('More nodes');
    expect(parse(enc(HEAD + 'A: 1\n'.repeat(49_000)), 'en').err).toBe('');
  });

  test('faults: a cut file, a wrong array count, a stray brace, text that is no statement', () => {
    for (const s of ['Objects: {\n', 'Name: "abc', 'V: 1,2,', 'V: *3 {\n\ta: 1,2', 'Connec']) expect([s, verdict(enc(HEAD + s)).findings[0]?.why]).toEqual([s, 'cut']);
    expect(verdict(enc(HEAD + 'V: *3 {\n\ta: 1,2\n}\n'))).toMatchObject({ status: 'suspicious', findings: [{ level: 'warn', title: 'Unexpected value: V', detail: expect.stringContaining('2 values, 3 declared') }] });
    for (const s of ['}\n', '1,2,3\nA: 1\n']) expect([s, verdict(enc(HEAD + s)).findings[0]?.title]).toEqual([s, 'Unexpected value: Unexpected text' + (s[0] === '}' ? ' (FBXHeaderExtension)' : ' (A)')]);
    // between two top-level blocks nothing in the text shows a cut
    expect(verdict(enc(HEAD)).status).toBe('healthy');
    expect(parse(enc(HEAD + '\0\0\0'), 'en').fields.at(-1)).toMatchObject({ name: 'Trailing data', n: 3, tail: true });
  });

  test('hostile text stays fast and covered', () => {
    const n = 900_000;
    for (const unit of ['a:{', '}', 'a:*1 {', '"', 'a:,;\n', '\n', ' ', 'a:1 ', 'Objects:{G:1,"a::b"{Vertices:1,2,3}}']) {
      const b = enc(HEAD + unit.repeat(Math.floor(n / unit.length)));
      const t0 = performance.now();
      const m = parse(b, 'en');
      expect([unit, performance.now() - t0 < 1000]).toEqual([unit, true]);
      expect(m.fields.at(-1)!.o + m.fields.at(-1)!.n).toBe(b.length);
    }
  });

  test('truncation and mutations keep coverage, the same fields and tour in both languages', async () => {
    for (const f of ['ascii-v7400', 'ascii-v6100']) {
      const b = await load(`fbx/presets/${f}.fbx`);
      const all = [...mutations(b, 200)];
      for (let n = 0; n <= b.length; n += 41) all.push(b.subarray(0, n));
      for (const c of all) {
        const [en, tr] = [parse(c, 'en'), parse(c, 'tr')];
        expectCoverage(run(fbx, c), c.length);
        expect(tr.fields.length).toBe(en.fields.length);
        expect(tr.tour?.map((s) => [s.o, s.n])).toEqual(en.tour?.map((s) => [s.o, s.n]));
      }
    }
  });
});
