import { describe, expect, test } from 'bun:test';
import { rws, rwsMatch } from '../../src/formats/rws';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const vals = (m: ReturnType<typeof run>, re: RegExp) => m.fields.filter((f) => re.test(f.name)).map((f) => f.val);
const SAMPLES = ['rws/sample.dff', 'rws/presets/empty.txd', 'rws/presets/rw31.dff'];

describe('rws', () => {
  test('sample: a clump with a frame, a one-triangle geometry and an atomic', async () => {
    const b = await load('rws/sample.dff');
    expect(rwsMatch(b)).toBe(true);
    const m = run(rws, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Clump', 'Clump struct', 'Frame List', 'Frame List struct', 'Extension', 'Geometry List', 'Geometry List struct',
      'Geometry', 'Geometry struct', 'Material List', 'Material List struct', 'Material', 'Material struct', 'Extension', 'Extension',
      'Atomic', 'Atomic struct', 'Extension', 'Extension',
    ]);
    expect(vals(m, /^Chunk type$/)[0]).toBe('0x10 · Clump');
    expect(vals(m, /^Chunk size$/)[0]).toBe('452 byte');
    expect(vals(m, /^Library ID$/)[0]).toBe('0x1803FFFF · RenderWare 3.6.0.3 · build 0xFFFF');
    expect(m.fields.find((f) => f.name === 'Library ID')?.bits?.length).toBe(5);
    expect(field(m, 'Atomic count')?.val).toBe('1');
    expect(field(m, 'Camera count')?.val).toBe('0');
    expect(field(m, 'Frame count')?.val).toBe('1');
    expect(field(m, 'Frame 0 rotation')?.val).toBe('[1, 0, 0] [0, 1, 0] [0, 0, 1]');
    expect(field(m, 'Frame 0 parent')?.val).toBe('-1 · root');
    expect(field(m, 'Geometry format')?.val).toBe('0x10006');
    expect(field(m, 'Triangle count')?.val).toBe('1');
    expect(field(m, 'Vertex count')?.val).toBe('3');
    expect(field(m, 'Triangle 0')?.val).toBe('vertices 0, 1, 2 · material 0');
    expect(field(m, 'Morph target 0 positions')?.val).toBe('36 byte');
    expect(field(m, 'Colour')?.val).toBe('RGBA 192, 128, 64, 255');
    expect(field(m, 'Atomic flags')?.val).toBe('0x5');
  });

  test('presets: an empty texture dictionary and a RenderWare 3.1 clump', async () => {
    const e = await load('rws/presets/empty.txd');
    expect(rwsMatch(e)).toBe(true);
    const me = run(rws, e);
    expectCoverage(me, e.length);
    expect(me.groups.map((g) => g.name)).toEqual(['Texture Dictionary', 'Texture Dictionary struct', 'Extension']);
    expect(field(me, 'Texture count')?.val).toBe('0');
    const o = await load('rws/presets/rw31.dff');
    expect(rwsMatch(o)).toBe(true);
    const mo = run(rws, o);
    expectCoverage(mo, o.length);
    expect(mo.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(vals(mo, /^Library ID$/)[0]).toBe('0x310 · RenderWare 3.1.0.0');
    expect(field(mo, 'Camera count')).toBeUndefined();
    expect(vals(mo, /^Lighting$/).length).toBe(2);
  });

  test('chains, trailing data and bad sizes', async () => {
    const s = await load('rws/sample.dff');
    const e = await load('rws/presets/empty.txd');
    const two = new Uint8Array(s.length + e.length);
    two.set(s);
    two.set(e, s.length);
    expect(rwsMatch(two)).toBe(true);
    expect(run(rws, two).groups.map((g) => g.name)).toContain('Texture Dictionary');
    const tail = new Uint8Array(s.length + 5);
    tail.set(s);
    expect(rwsMatch(tail)).toBe(false);
    const mt = run(rws, tail);
    expectCoverage(mt, tail.length);
    expect(mt.fields.at(-1)?.name).toBe('Trailing data');
    expect(mt.fields.at(-1)?.tail).toBe(true);
    const big = s.slice();
    new DataView(big.buffer).setUint32(0x34, 0x100, true); // frame list struct size past the frame list
    const mb = run(rws, big);
    expectCoverage(mb, big.length);
    expect(mb.fields.filter((f) => f.name === 'Chunk size')[3]?.bad).toBe('value');
    expect(mb.fields.filter((f) => f.name === 'Chunk size')[2]?.bad).toBeUndefined();
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('rws/sample.dff');
    expect(rwsMatch(b.subarray(0, 11))).toBe(false);
    expect(rwsMatch(b.subarray(0, b.length - 4))).toBe(false);
    const stamp = b.slice();
    stamp[11] = 0x58; // version 4.x
    expect(rwsMatch(stamp)).toBe(false);
    const type = b.slice();
    type[0] = 0x0f; // Geometry is not a top-level chunk
    expect(rwsMatch(type)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'rws') expect(rwsMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of SAMPLES) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(rws, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(rws, c), c.length);
      const en = run(rws, b);
      const tr = run(rws, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    }
    expect(run(rws, await load('rws/sample.dff'), 'tr').groups[1]?.name).toBe('Clump yapısı');
  });
});
