import { describe, expect, test } from 'bun:test';
import { gzipSync } from 'fflate';
import { nbt, nbtMatch } from '../../src/formats/nbt';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const SAMPLES = ['nbt/sample.nbt', 'nbt/presets/nested.nbt', 'nbt/presets/empty.nbt'];
const val = (m: ReturnType<typeof run>, group: string, name: string) => m.fields.find((f) => m.groups[f.gi]?.name === group && f.name === name)?.val;

describe('nbt', () => {
  test('sample: every tag type, one group per tag named by its path', async () => {
    const b = await load('nbt/sample.nbt');
    expect(nbtMatch(b)).toBe(true);
    const m = run(nbt, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(field(m, 'Tag type')?.val).toBe('10 · TAG_Compound');
    const names = m.groups.map((g) => g.name);
    for (const p of ['Root', 'Data', 'Data.LevelName', 'Data.version', 'Data.hardcore', 'Data.Difficulty', 'Data.Time', 'Data.SpawnAngle', 'Data.BorderSize', 'Data.Flags', 'Data.UUID', 'Data.Seeds', 'Data.Pos', 'Data.Tags', 'Data.Inventory', 'Data.Inventory[0]', 'Data.Inventory[0].Slot', 'Data.Inventory[0].id'])
      expect(names).toContain(p);
    expect(val(m, 'Data.LevelName', 'Value')).toBe('"hello world"');
    expect(val(m, 'Data.version', 'Value')).toBe('19133');
    expect(val(m, 'Data.Difficulty', 'Value')).toBe('2');
    expect(val(m, 'Data.Time', 'Value')).toBe('24000');
    expect(val(m, 'Data.SpawnAngle', 'Value')).toBe('90.5');
    expect(val(m, 'Data.BorderSize', 'Value')).toBe('60000000');
    expect(val(m, 'Data.Flags', 'Values')).toBe('1, 0, 1, 1');
    expect(val(m, 'Data.UUID', 'Values')).toBe('305419896, -1, 42, 7');
    expect(val(m, 'Data.Seeds', 'Values')).toBe('1234567890123, -5');
    expect(val(m, 'Data.Pos', 'Element type')).toBe('6 · TAG_Double');
    expect(val(m, 'Data.Pos', '[2]')).toBe('-12.25');
    expect(val(m, 'Data.Tags', '[0]')).toBe('"anatomy"');
    expect(val(m, 'Data.Inventory[0].id', 'Value')).toBe('"example:stone"');
    expect(m.fields.at(-1)?.name).toBe('End tag');
  });

  test('nested lists, the empty list and the empty root', async () => {
    const n = await load('nbt/presets/nested.nbt');
    expect(nbtMatch(n)).toBe(true);
    const m = run(nbt, n);
    expectCoverage(m, n.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toContain('nest.deep[0][0][1]');
    expect(val(m, 'nest.deep[0][0][1]', '[0]')).toBe('3');
    expect(val(m, 'nest.none', 'Count')).toBe('0');
    const e = await load('nbt/presets/empty.nbt');
    expect(nbtMatch(e)).toBe(true);
    const me = run(nbt, e);
    expectCoverage(me, e.length);
    expect(me.fields.map((f) => f.name)).toEqual(['Tag type', 'Name length', 'End tag']);
  });

  test('gzip, bad tag type, depth and trailing data', async () => {
    const s = await load('nbt/sample.nbt');
    const z = gzipSync(s);
    expect(nbtMatch(z)).toBe(false);
    const mz = run(nbt, z);
    expectCoverage(mz, z.length);
    expect(mz.fields[0]?.name).toBe('gzip-compressed NBT');
    const bad = s.slice();
    bad[0x23] = 0x20; // Data.version's tag type
    const mb = run(nbt, bad);
    expectCoverage(mb, bad.length);
    expect(mb.fields.find((f) => f.bad)?.name).toBe('Tag type');
    const t = new Uint8Array(s.length + 3);
    t.set(s);
    const mt = run(nbt, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.name).toBe('Trailing data');
    expect(mt.fields.at(-1)?.tail).toBe(true);
    // 600 nested lists exceed the 512-level depth limit
    const deep = [10, 0, 0, 9, 0, 1, 0x61];
    for (let i = 0; i < 600; i++) deep.push(9, 0, 0, 0, 1);
    const d = Uint8Array.from(deep);
    const md = run(nbt, d);
    expectCoverage(md, d.length);
    expect(md.fields.some((f) => f.bad)).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('nbt/sample.nbt');
    expect(nbtMatch(b.subarray(0, 3))).toBe(false);
    expect(nbtMatch(new TextEncoder().encode('\n\nhello\n'))).toBe(false);
    // a Bedrock level.dat: version 10 little-endian, then a length and little-endian NBT
    expect(nbtMatch(Uint8Array.from([10, 0, 0, 0, 8, 0, 0, 0, 10, 0, 0, 0]))).toBe(false);
    const odd = b.slice();
    odd[3] = 0x0e; // first child type out of range
    expect(nbtMatch(odd)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'nbt') expect(nbtMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of SAMPLES) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(nbt, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(nbt, c), c.length);
      const en = run(nbt, b);
      const tr = run(nbt, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.fields[0]?.name).toBe('Etiket türü');
    }
  });
});
