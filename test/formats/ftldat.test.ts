import { describe, expect, test } from 'bun:test';
import { ftldat, ftldatMatch } from '../../src/formats/ftldat';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const vals = (m: ReturnType<typeof run>, re: RegExp) => m.fields.filter((f) => re.test(f.name)).map((f) => f.val);

describe('ftldat', () => {
  test('sample: index with an empty slot and three files', async () => {
    const b = await load('ftldat/sample.dat');
    expect(ftldatMatch(b)).toBe(true);
    const m = run(ftldat, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Index size')?.val).toBe('4 slots');
    expect(vals(m, /^Slot \d+ offset$/)).toEqual(['0x14 · data/sample.xml', '0xAF · data/notes.txt', 'empty', '0xF7 · data/config.xml']);
    expect(vals(m, /^Path$/)).toEqual(['data/sample.xml', 'data/notes.txt', 'data/config.xml']);
    expect(vals(m, /^Data size$/)).toEqual(['132 byte', '50 byte', '62 byte']);
    expect(vals(m, /^Path length$/)).toEqual(['15 byte', '14 byte', '15 byte']);
    expect(field(m, 'File data')?.val).toStartWith('132 byte · "<?xml');
    expect(m.groups.map((g) => g.name)).toEqual(['Index', 'File 0: data/sample.xml', 'File 1: data/notes.txt', 'File 3: data/config.xml']);
  });

  test('full and sparse indexes', async () => {
    const f = await load('ftldat/presets/full.dat');
    const mf = run(ftldat, f);
    expectCoverage(mf, f.length);
    expect(mf.fields.some((x) => x.k === 'gap')).toBe(false);
    expect(vals(mf, /^Slot \d+ offset$/)).not.toContain('empty');
    const s = await load('ftldat/presets/sparse.dat');
    expect(ftldatMatch(s)).toBe(true);
    const ms = run(ftldat, s);
    expectCoverage(ms, s.length);
    expect(ms.fields.some((x) => x.k === 'gap')).toBe(false);
    expect(field(ms, 'Index size')?.val).toBe('8 slots');
    expect(vals(ms, /^Slot \d+ offset$/).filter((v) => v === 'empty')).toHaveLength(6);
    expect(vals(ms, /^Path$/)).toEqual(['data/notes.txt', 'img/readme.txt']);
  });

  test('offsets and sizes past the end are marked', async () => {
    const b = (await load('ftldat/sample.dat')).slice();
    const v = new DataView(b.buffer);
    v.setUint32(4 + 4, 0xffff, true); // slot 1 points past the end
    v.setUint32(0xf7, 0xffff, true); // file 3 data size past the end
    const m = run(ftldat, b);
    expectCoverage(m, b.length);
    expect(m.fields.find((f) => f.name === 'Slot 1 offset')?.bad).toBe('eof');
    expect(m.fields.filter((f) => f.name === 'Data size').at(-1)?.bad).toBe('eof');
    expect(m.short).toBeDefined();
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('ftldat/sample.dat');
    expect(ftldatMatch(b.subarray(0, 12))).toBe(false);
    const zero = b.slice();
    zero.fill(0, 4, 20); // every slot empty
    expect(ftldatMatch(zero)).toBe(false);
    const path = b.slice();
    path[0x1c] = 0x01; // control byte in the first path
    expect(ftldatMatch(path)).toBe(false);
    const inside = b.slice();
    inside[4] = 8; // offset inside the index
    expect(ftldatMatch(inside)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'ftldat') expect(ftldatMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of ['ftldat/sample.dat', 'ftldat/presets/full.dat', 'ftldat/presets/sparse.dat']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(ftldat, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(ftldat, c), c.length);
      const en = run(ftldat, b);
      const tr = run(ftldat, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.groups[0]?.name).toBe('Dizin');
    }
  });
});
