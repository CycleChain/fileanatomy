import { describe, expect, test } from 'bun:test';
import { gtvol, gtvolMatch } from '../../src/formats/gtvol';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('gtvol', () => {
  test('sample: header, offset table, directory, file bodies', async () => {
    const b = await load('gtvol/sample.vol');
    expect(gtvolMatch(b)).toBe(true);
    const m = run(gtvol, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(field(m, 'Signature')?.val).toBe('GTFS');
    expect(field(m, 'Offset count')?.val).toBe('5');
    expect(field(m, 'Entry count')?.val).toBe('3');
    expect(m.fields.filter((f) => f.name === 'Offset')).toHaveLength(5);
    expect(field(m, 'Offset')?.bits).toHaveLength(2);
    expect(m.fields.filter((f) => f.name === 'Name').map((f) => f.val)).toEqual(['.', 'readme.txt', 'data.bin']);
    expect(field(m, 'Timestamp')?.val).toBe('1000000000 (2001-09-09 01:46:40 UTC as Unix time)');
    expect(m.fields.filter((f) => f.name === 'Flags').map((f) => f.val)).toEqual(['0x1: directory', '0x0: file', '0x80: file, last entry']);
    expect(m.fields.filter((f) => f.name === 'File data').map((f) => f.val)).toEqual(['readme.txt · 67 byte', 'data.bin · 64 byte']);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Offset table', 'Directory', 'File: readme.txt', 'File: data.bin']);
  });

  test('presets parse cleanly', async () => {
    for (const p of ['one', 'full']) {
      const b = await load(`gtvol/presets/${p}.vol`);
      expect(gtvolMatch(b)).toBe(true);
      const m = run(gtvol, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    }
    const m = run(gtvol, await load('gtvol/presets/full.vol'));
    expect(field(m, 'File data')?.n).toBe(2048);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('gtvol/sample.vol');
    const c = b.slice(0, 64);
    c[4] = 1; // not zero after GTFS
    expect(gtvolMatch(c)).toBe(false);
    const d = b.slice(0, 64);
    d[8] = 1; // one offset: no directory
    d[9] = 0;
    expect(gtvolMatch(d)).toBe(false);
    expect(gtvolMatch(b.subarray(0, 8))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'gtvol') continue;
      expect(gtvolMatch(await load(f.sample))).toBe(false);
    }
  });

  test('trailing bytes after the volume are marked', async () => {
    const b = await load('gtvol/sample.vol');
    const x = new Uint8Array(b.length + 10);
    x.set(b);
    const m = run(gtvol, x);
    expectCoverage(m, x.length);
    expect(m.fields.at(-1)?.tail).toBe(true);
  });

  test('a cut volume is reported short', async () => {
    const b = await load('gtvol/sample.vol');
    expect(run(gtvol, b.subarray(0, 0x1010)).short).toBeDefined();
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('gtvol/sample.vol');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(gtvol, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(gtvol, c), c.length);
  });

  test('Turkish names keep the same offsets', async () => {
    const b = await load('gtvol/sample.vol');
    const en = run(gtvol, b);
    const tr = run(gtvol, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[0]?.name).toBe('Başlık');
  });
});
