import { describe, expect, test } from 'bun:test';
import { gzipSync } from 'fflate';
import { nbt, nbtMatch } from '../../src/formats/nbt';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const SAMPLES = ['nbt/sample.nbt', 'nbt/presets/nested.nbt', 'nbt/presets/empty.nbt'];
const BEDROCK = ['nbt/presets/bedrock.mcstructure', 'nbt/presets/bedrock-level.dat'];
const val = (m: ReturnType<typeof run>, group: string, name: string) => m.fields.find((f) => m.groups[f.gi]?.name === group && f.name === name)?.val;

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
/** One named tag; `le` writes the name length the Bedrock way. */
const tag = (type: number, name: string, payload: number[], le = false) => {
  const n = new TextEncoder().encode(name);
  return [type, ...(le ? [n.length & 255, n.length >> 8] : [n.length >> 8, n.length & 255]), ...n, ...payload];
};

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
    // a Bedrock level.dat header with an empty tree names nothing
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

  test('little-endian (Bedrock) trees are read in their own order; Java files stay, cut ones too', () => {
    const is = (b: number[]) => nbtMatch(Uint8Array.from(b));
    const version = (b: number[], at = 'format_version') => val(run(nbt, Uint8Array.from(b)), at, 'Value');
    const body = [...tag(3, 'format_version', [1, 0, 0, 0], true), ...tag(8, 'n', [2, 0, 0x68, 0x69], true), 0];
    for (const b of [
      tag(10, '', body, true),
      // big enough for the byte-swapped name length to fit
      tag(10, '', [...body, ...new Array(5000).fill(0)], true),
      // cut after its first tag
      tag(10, '', body, true).slice(0, 26),
    ]) expect([is(b), version(b)]).toEqual([true, '1']);
    // the first child is itself an unnamed compound
    const inner = tag(10, '', [...tag(10, '', body, true), 0], true);
    expect([is(inner), version(inner)]).toEqual([true, '1']);
    const demo = tag(10, 'demo', body, true);
    expect([is(demo), version(demo, 'demo.format_version')]).toEqual([true, '1']);
    // not told: cut inside the first name, a wrong type after the first tag, a control character in a name
    expect(is(tag(10, '', body, true).slice(0, 12))).toBe(false);
    expect(is(tag(10, '', [...tag(3, 'ab', [1, 0, 0, 0], true), 0x41, 1, 0, 0x61], true))).toBe(false);
    expect(is(tag(10, '', [...tag(3, 'a\n', [1, 0, 0, 0], true), 0], true))).toBe(false);
    const java = tag(10, '', [...tag(3, 'format_version', [0, 0, 0, 1]), ...tag(8, 'n', [0, 2, 0x68, 0x69]), 0]);
    for (let n = 5; n <= java.length; n++) expect([n, is(java.slice(0, n))]).toEqual([n, true]);
    for (let n = 5; n < java.length; n++) expect(verdict(Uint8Array.from(java.slice(0, n))).status).toBe('broken');
    expect(verdict(Uint8Array.from(java)).status).toBe('healthy');
  });

  test('an unnamed root is not taken for a PCX header, which starts 0A 00 00 too', () => {
    for (const le of [true, false]) {
      const n = (x: number) => (le ? [x, 0] : [0, x]);
      const tag = (type: number, name: string, ...v: number[]) => [type, ...n(name.length), ...new TextEncoder().encode(name), ...v];
      // a TAG_Byte as the first tag is 1 bit per pixel, and the type byte at 65 is 1 plane
      const b = Uint8Array.from([10, 0, 0, ...tag(1, 'IsBaby', 0), ...tag(8, 'Text', ...n(43), ...new Array(43).fill(97)), ...tag(1, 'aaaaaa', 1), 0]);
      expect([b[65], parse(b).fmt]).toEqual([1, 'Minecraft NBT']);
    }
  });

  test('Bedrock presets: values, the level.dat header, coverage in both languages', async () => {
    const [st, lv] = [await load(BEDROCK[0]!), await load(BEDROCK[1]!)];
    const m = parse(st);
    expect(m.fmt).toBe('Minecraft NBT');
    expect([val(m, 'format_version', 'Value'), val(m, 'size', '[1]'), val(m, 'structure_world_origin', '[2]')]).toEqual(['1', '1', '-7']);
    expect(val(m, 'structure.block_indices[1]', '[0]')).toBe('-1');
    expect(val(m, 'structure.palette.default.block_palette[1].name', 'Value')).toBe('"example:blue_tile"');
    const l = parse(lv);
    expect(l.fields.slice(0, 3).map((f) => [f.o, f.n, f.name, f.val])).toEqual([[0, 4, 'Version', '10'], [4, 4, 'Length', '177 byte'], [8, 1, 'Tag type', '10 · TAG_Compound']]);
    expect([val(l, 'LevelName', 'Value'), val(l, 'Time', 'Value'), val(l, 'SpawnZ', 'Value'), val(l, 'rainLevel', 'Value')]).toEqual(['"hello bedrock"', '24000', '-32', '0.25']);
    for (const b of [st, lv]) {
      expect(verdict(b).status).toBe('healthy');
      expect(parse(b).fields.map((f) => f.desc).join()).not.toContain('big-endian');
      // a file cut anywhere after its first tag is still NBT, and broken
      for (let n = 100; n < b.length; n++) expect([n, parse(b.subarray(0, n)).fmt, verdict(b.subarray(0, n)).status]).toEqual([n, 'Minecraft NBT', 'broken']);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(nbt, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(nbt, c), c.length);
      expect(run(nbt, b, 'tr').fields.map((f) => [f.o, f.n])).toEqual(run(nbt, b).fields.map((f) => [f.o, f.n]));
    }
    const off = lv.slice();
    off[4]! -= 1;
    expect(verdict(off).findings.map((f) => [f.level, f.title])).toEqual([['warn', 'Unexpected value: Length (level.dat header)']]);
  });

  test('strings and names are modified UTF-8: surrogate pairs, the two-byte NUL, a lone surrogate', () => {
    const read = (s: number[]) => JSON.parse(val(run(nbt, Uint8Array.from(tag(10, '', [...tag(8, 'a', [0, s.length, ...s]), 0]))), 'a', 'Value')!);
    expect(read([0xed, 0xa0, 0xbd, 0xed, 0xb8, 0x80])).toBe('\u{1F600}');
    expect(read([0x78, 0xc0, 0x80])).toBe('x\0');
    expect(read([0x61, 0xed, 0xa0, 0xbd, 0x62])).toBe('a\ufffdb');
    expect(read([0xef, 0xbb, 0xbf, 0x61])).toBe('\ufeffa');
    expect(read([0xc3, 0xbc, 0xed, 0x9f, 0xbf])).toBe('ü\ud7ff');
  });
});
