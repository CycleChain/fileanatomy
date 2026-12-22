import { describe, expect, test } from 'bun:test';
import { md2, md2Match } from '../../src/formats/md2';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const vals = (m: ReturnType<typeof run>, re: RegExp) => m.fields.filter((f) => re.test(f.name)).map((f) => f.val);

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));

describe('md2', () => {
  test('sample: header, skin, texture coordinates, triangles, one frame and a strip', async () => {
    const b = await load('md2/sample.md2');
    expect(md2Match(b)).toBe(true);
    const m = run(md2, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Skins', 'Texture coordinates', 'Triangles', 'Frame 0 · tetra01', 'GL commands']);
    expect(field(m, 'Magic')?.val).toBe('IDP2');
    expect(field(m, 'Version')?.val).toBe('8');
    expect(field(m, 'Skin width')?.val).toBe('64 px');
    expect(field(m, 'Frame size')?.val).toBe('56 byte');
    expect(field(m, 'GL command count')?.val).toBe('20 · 80 byte');
    expect(field(m, 'Frames offset')?.val).toBe('0xC4');
    expect(field(m, 'End offset')?.val).toBe('0x14C');
    expect(field(m, 'Skin 0')?.val).toBe('models/tetra/skin.pcx');
    expect(field(m, 'Texture coordinate 1')?.val).toBe('s 63, t 0 · (0.984, 0)');
    expect(vals(m, /^Triangle \d+$/)[3]).toBe('vertices 1, 3, 2 · texture coordinates 1, 3, 2');
    expect(field(m, 'Scale')?.val).toBe('0.0078, 0.0078, 0.0078');
    expect(field(m, 'Translate')?.val).toBe('-1, -1, -1');
    expect(field(m, 'Frame name')?.val).toBe('tetra01');
    expect(vals(m, /^Vertex \d+$/)).toEqual(['255, 255, 255 · normal 3 · (1, 1, 1)', '255, 0, 0 · normal 15 · (1, -1, -1)', '0, 255, 0 · normal 47 · (-1, 1, -1)', '0, 0, 255 · normal 128 · (-1, -1, 1)']);
    expect(field(m, 'Command 0')?.val).toBe('triangle strip · 6 vertices');
    expect(vals(m, /^Command 0 vertex \d+$/)[1]).toBe('s 1, t 0 · vertex 1');
    expect(field(m, 'End of commands')?.val).toBe('0');
  });

  test('presets: two frames, and fans with no skin', async () => {
    const a = await load('md2/presets/two-frames.md2');
    const ma = run(md2, a);
    expectCoverage(ma, a.length);
    expect(ma.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(ma.groups.map((g) => g.name).slice(4)).toEqual(['Frame 0 · tetra01', 'Frame 1 · tetra02', 'GL commands']);
    expect(vals(ma, /^Translate$/)).toEqual(['-1, -1, -1', '-1, -1, -2']);
    expect(vals(ma, /^Vertex 3$/)[1]).toBe('0, 0, 255 · normal 128 · (-1, -1, 2)');
    const f = await load('md2/presets/fans-no-skin.md2');
    const mf = run(md2, f);
    expectCoverage(mf, f.length);
    expect(mf.fields.some((x) => x.k === 'gap')).toBe(false);
    expect(mf.groups.map((g) => g.name)).toEqual(['Header', 'Texture coordinates', 'Triangles', 'Frame 0 · tetra01', 'GL commands']);
    expect(vals(mf, /^Command \d+$/)).toEqual(['triangle fan · 5 vertices', 'triangle fan · 3 vertices']);
  });

  test('bad values, unreferenced bytes and trailing data', async () => {
    const b = (await load('md2/sample.md2')).slice();
    const d = new DataView(b.buffer);
    d.setInt32(4, 7, true);
    d.setInt32(0x38, 0xffff, true); // frames offset past the end
    const m = run(md2, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Version')?.bad).toBe('value');
    expect(field(m, 'Frames offset')?.bad).toBe('eof');
    expect(field(m, 'Unreferenced bytes')?.val).toBe('56 byte');
    const s = await load('md2/sample.md2');
    const t = new Uint8Array(s.length + 5);
    t.set(s);
    const mt = run(md2, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.name).toBe('Trailing data');
    expect(mt.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('md2/sample.md2');
    expect(md2Match(b.subarray(0, 7))).toBe(false);
    const v = b.slice();
    v[4] = 6;
    expect(md2Match(v)).toBe(false);
    // Quake MDL 'IDPO' and MD3 'IDP3' share the first three letters
    for (const magic of ['IDPO', 'IDP3']) expect(md2Match(Uint8Array.from([...magic].map((c) => c.charCodeAt(0)).concat([8, 0, 0, 0])))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'md2') expect(md2Match(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of ['md2/sample.md2', 'md2/presets/two-frames.md2', 'md2/presets/fans-no-skin.md2']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(md2, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(md2, c), c.length);
      const en = run(md2, b);
      const tr = run(md2, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.groups[0]?.name).toBe('Başlık');
    }
  });

  test('an index out of range breaks the model, but is not called a checksum', () => {
    const make = (tri: number, normal: number) => {
      const d = new DataView(new ArrayBuffer(128));
      [0x32504449, 8, 1, 1, 44, 0, 1, 1, 1, 0, 1, 68, 68, 72, 84, 128, 128].forEach((x, i) => d.setInt32(4 * i, x, true));
      d.setUint16(74, tri, true);
      d.setUint8(127, normal);
      return new Uint8Array(d.buffer);
    };
    expect(verdict(make(0, 0))).toMatchObject({ status: 'healthy', findings: [] });
    expect(verdict(make(1, 0))).toMatchObject({ status: 'broken', findings: [{ level: 'error', why: 'value', title: 'Unexpected value: Triangle 0 (Triangles)' }] });
    expect(verdict(make(0, 200))).toMatchObject({ status: 'broken', findings: [{ level: 'error', why: 'value' }] });
  });
});
