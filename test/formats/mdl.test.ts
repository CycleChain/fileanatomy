import { describe, expect, test } from 'bun:test';
import { mdl, mdlMatch } from '../../src/formats/mdl';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const vals = (m: ReturnType<typeof run>, re: RegExp) => m.fields.filter((f) => re.test(f.name)).map((f) => f.val);
const FILES = ['mdl/sample.mdl', 'mdl/presets/frame-group.mdl', 'mdl/presets/skin-group.mdl'];

describe('mdl', () => {
  test('sample: header, one 8×8 skin, tetrahedron and one frame', async () => {
    const b = await load('mdl/sample.mdl');
    expect(mdlMatch(b)).toBe(true);
    const m = run(mdl, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Skin 0', 'Texture coordinates', 'Triangles', 'Frame 0']);
    expect(field(m, 'Magic')?.val).toBe('IDPO');
    expect(field(m, 'Version')?.val).toBe('6');
    expect(field(m, 'Scale')?.val).toBe('(0.125, 0.125, 0.125)');
    expect(field(m, 'Eye position')?.val).toBe('(0, 0, 24) units');
    expect(field(m, 'Skin width')?.val).toBe('8 px');
    expect(field(m, 'Vertex count')?.val).toBe('4');
    expect(field(m, 'Triangle count')?.val).toBe('4');
    expect(field(m, 'Sync type')?.val).toBe('0 · synchronized');
    expect(field(m, 'Flags')?.bits?.length).toBe(8);
    expect(field(m, 'Skin type')?.val).toBe('0 · single');
    expect(field(m, 'Pixels')?.val).toBe('8 × 8 · 64 byte');
    expect(vals(m, /^Triangle \d+ vertices$/)).toEqual(['0, 2, 1', '0, 1, 3', '0, 3, 2', '1, 2, 3']);
    expect(field(m, 'Vertex 1 s')?.val).toBe('7 px');
    expect(field(m, 'Frame name')?.val).toBe('tetra1');
    expect(field(m, 'Frame vertex 1')?.val).toBe('(255, 0, 0) → (31.875, 0, 0) · normal 1');
  });

  test('frame group and skin group presets', async () => {
    const g = await load('mdl/presets/frame-group.mdl');
    expect(mdlMatch(g)).toBe(true);
    const m = run(mdl, g);
    expectCoverage(m, g.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((x) => x.name)).toEqual(['Header', 'Skin 0', 'Texture coordinates', 'Triangles', 'Frame group 0', 'Frame 0.0', 'Frame 0.1']);
    expect(field(m, 'Sync type')?.val).toBe('1 · random');
    expect(field(m, 'Flags')?.val).toBe('0x8 · rotate');
    expect(field(m, 'Frame type')?.val).toBe('1 · group');
    expect(field(m, 'Frames in group')?.val).toBe('2');
    expect(vals(m, /^Interval \d+$/)).toEqual(['0.1 s', '0.2 s']);
    expect(vals(m, /^Frame name$/)).toEqual(['grow1', 'grow2']);
    const s = await load('mdl/presets/skin-group.mdl');
    expect(mdlMatch(s)).toBe(true);
    const ms = run(mdl, s);
    expectCoverage(ms, s.length);
    expect(ms.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(ms, 'Skin type')?.val).toBe('1 · group');
    expect(field(ms, 'Skins in group')?.val).toBe('2');
    expect(vals(ms, /^Pixels \d+$/)).toEqual(['8 × 8 · 64 byte', '8 × 8 · 64 byte']);
  });

  test('bad indices, wrong version and trailing data', async () => {
    const b = (await load('mdl/sample.mdl')).slice();
    new DataView(b.buffer).setInt32(84 + 68 + 48 + 4, 9, true); // triangle 0, first index past the vertex count
    const m = run(mdl, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Triangle 0 vertices')?.bad).toBe('value');
    const v = (await load('mdl/sample.mdl')).slice();
    v[4] = 3;
    expect(mdlMatch(v)).toBe(false);
    expect(field(run(mdl, v), 'Version')?.bad).toBe('value');
    const s = await load('mdl/sample.mdl');
    const t = new Uint8Array(s.length + 5);
    t.set(s);
    const mt = run(mdl, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.name).toBe('Trailing data');
    expect(mt.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('mdl/sample.mdl');
    expect(mdlMatch(b.subarray(0, 83))).toBe(false);
    const q2 = b.slice();
    q2.set([0x49, 0x44, 0x50, 0x32], 0); // IDP2, the Quake II model
    expect(mdlMatch(q2)).toBe(false);
    const hl = b.slice();
    hl.set([0x49, 0x44, 0x53, 0x54], 0); // IDST, the Half-Life model
    expect(mdlMatch(hl)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'mdl') expect(mdlMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of FILES) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(mdl, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(mdl, c), c.length);
      const en = run(mdl, b);
      const tr = run(mdl, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.groups[0]?.name).toBe('Başlık');
    }
  });
});
