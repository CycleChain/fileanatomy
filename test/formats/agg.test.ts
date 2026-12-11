import { describe, expect, test } from 'bun:test';
import { agg, aggHash, aggMatch } from '../../src/formats/agg';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

describe('agg', () => {
  test('name hash follows the documented HoMM2 function', () => {
    expect(aggHash(new TextEncoder().encode('README.TXT'), 0, 10)).toBe(0x9266b958);
    expect(aggHash(new TextEncoder().encode('readme.txt'), 0, 10)).toBe(0x9266b958);
  });

  test('sample: count, file table, three files, name table', async () => {
    const b = await load('agg/sample.agg');
    expect(aggMatch(b)).toBe(true);
    const m = run(agg, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(field(m, 'File count')?.val).toBe('3 files');
    expect(names(m, 'Name hash')).toEqual(['0x9266B958 · matches README.TXT', '0x4A1F563D · matches GRID.BIN', '0x4A2BA412 · matches RAMP.BIN']);
    expect(names(m, 'Offset')).toEqual(['0x26', '0x3F', '0x4F']);
    expect(names(m, 'Size')).toEqual(['25 byte', '16 byte', '12 byte']);
    expect(names(m, 'File name')).toEqual(['README.TXT', 'GRID.BIN', 'RAMP.BIN']);
    expect(field(m, 'README.TXT')?.o).toBe(0x26);
    expect(field(m, 'README.TXT')?.n).toBe(25);
    expect(m.fields.filter((f) => f.name === 'Unknown')).toHaveLength(3);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'File table', 'File data', 'Name table']);
  });

  test('presets: one file, an empty file and unused bytes, a wrong hash', async () => {
    const s = await load('agg/presets/single.agg');
    expect(aggMatch(s)).toBe(true);
    expect(field(run(agg, s), 'HELLO.TXT')?.n).toBe(12);
    const g = await load('agg/presets/gap.agg');
    expect(aggMatch(g)).toBe(true);
    const mg = run(agg, g);
    expectCoverage(mg, g.length);
    expect(field(mg, 'Unused bytes')?.val).toBe('6 byte');
    expect(names(mg, 'Size')[0]).toBe('0 byte');
    const h = await load('agg/presets/badhash.agg');
    expect(aggMatch(h)).toBe(true);
    const mh = run(agg, h);
    const bad = mh.fields.filter((f) => f.name === 'Name hash');
    expect(bad[0]!.bad).toBeUndefined();
    expect(bad[1]!.bad).toBe('value');
    expect(bad[1]!.val).toContain('expected');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('agg/sample.agg');
    const c = b.slice();
    c[0] = 4; // count no longer fits the name table
    expect(aggMatch(c)).toBe(false);
    const d = b.slice();
    d[6] = 0x60; // first offset past the data
    expect(aggMatch(d)).toBe(false);
    const e = b.slice();
    e[b.length - 45] = 0x01; // non-printable name
    expect(aggMatch(e)).toBe(false);
    expect(aggMatch(new Uint8Array([0, 0, 1, 2]))).toBe(false);
    for (const f of FORMATS.filter((f) => f.key !== 'agg')) expect(aggMatch(await load(f.sample))).toBe(false);
  });

  test('a cut file is short and still covered', async () => {
    const b = await load('agg/sample.agg');
    const m = run(agg, b.subarray(0, 60));
    expect(m.short).toBe(60);
    expectCoverage(m, 60);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('agg/sample.agg');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(agg, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(agg, c), c.length);
  });

  test('Turkish names, same offsets', async () => {
    const b = await load('agg/sample.agg');
    const en = run(agg, b);
    const tr = run(agg, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Başlık', 'Dosya tablosu', 'Dosya verisi', 'Ad tablosu']);
  });
});
