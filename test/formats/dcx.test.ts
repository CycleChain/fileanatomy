import { describe, expect, test } from 'bun:test';
import { dcx, dcxMatch } from '../../src/formats/dcx';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A DCX with the given page offsets (in table order), the table ended by 0, then `body` bytes. */
function make(offs: number[], size: number) {
  const b = new Uint8Array(size);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x3ade68b1, true);
  offs.forEach((o, i) => v.setUint32(4 + i * 4, o, true));
  for (const o of offs) if (o < size) b[o] = 0x0a;
  return b;
}

describe('dcx', () => {
  test('sample: magic, full 1024-slot table, two PCX pages', async () => {
    const b = await load('dcx/sample.dcx');
    expect(dcxMatch(b)).toBe(true);
    const m = run(dcx, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Magic')?.val).toBe('0x3ADE68B1');
    expect(field(m, 'Page 1 offset')?.val).toBe('0x1004 · 4 × 2 px');
    expect(field(m, 'Page 2 offset')?.val).toBe('0x1090 · 3 × 3 px');
    expect(field(m, 'End of table')?.o).toBe(12);
    expect(field(m, 'Unused table slots')).toMatchObject({ o: 16, n: 4084, val: '1021 × 4 byte' });
    const names = m.groups.map((g) => g.name);
    expect(names.slice(0, 2)).toEqual(['Header', 'Page table']);
    // each page is mapped by the PCX parser under its own prefix
    expect(names).toContain('Page 1 · Header');
    expect(names).toContain('Page 2 · Header');
    expect(m.fields.filter((f) => f.name === 'Manufacturer').map((f) => f.o)).toEqual([0x1004, 0x1090]);
    const p1 = m.groups.filter((g) => g.name.startsWith('Page 1'));
    const p2 = m.groups.filter((g) => g.name.startsWith('Page 2'));
    expect(p1[0]!.o).toBe(0x1004);
    expect(p2[0]!.o).toBe(0x1090);
    expect(p2.at(-1)!.o + p2.at(-1)!.n).toBe(b.length);
    expect(m.short).toBeUndefined();
    // the PCX specification asks for an even bytes per line in every page
    expect(m.fields.filter((f) => f.name === 'Bytes per line').map((f) => f.val)).toEqual(['4 byte', '4 byte']);
  });

  test('presets: compact table, single page, pages stored out of table order', async () => {
    for (const [f, pages] of [['compact', 3], ['single', 1], ['reordered', 2]] as const) {
      const b = await load(`dcx/presets/${f}.dcx`);
      expect(dcxMatch(b)).toBe(true);
      const m = run(dcx, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
      expect(m.fields.filter((x) => /^Page \d+ offset$/.test(x.name))).toHaveLength(pages);
      for (const x of m.fields.filter((x) => x.name === 'Bytes per line')) expect(parseInt(String(x.val)) % 2).toBe(0);
    }
    const r = run(dcx, await load('dcx/presets/reordered.dcx'));
    expect(field(r, 'Page 1 offset')?.val).toBe('0x9C · 5 × 3 px');
    expect(field(r, 'Page 2 offset')?.val).toBe('0x10 · 2 × 2 px');
    // page 2 is stored first, so its group comes first in file order
    expect(r.groups.map((g) => g.name).find((n) => /^Page \d/.test(n))).toMatch(/^Page 2/);
  });

  test('bad offsets: past the end, inside the table', () => {
    const b = make([0x20, 0x4000, 8], 0x40);
    const m = run(dcx, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Page 2 offset')?.bad).toBe('eof');
    expect(field(m, 'Page 3 offset')?.bad).toBe('value');
    expect(m.short).toBe(b.length);
  });

  test('a table without its terminator is cut short', () => {
    const b = make([0x2000, 0x3000], 12);
    const m = run(dcx, b);
    expectCoverage(m, b.length);
    expect(m.short).toBe(12);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    expect(dcxMatch(make([0x10], 0x20))).toBe(true);
    expect(dcxMatch(make([0x10], 0x20).subarray(0, 7))).toBe(false);
    const be = make([0x10], 0x20);
    be.set([0x3a, 0xde, 0x68, 0xb1]);
    expect(dcxMatch(be)).toBe(false); // big-endian magic
    expect(dcxMatch(make([0], 0x20))).toBe(false); // no pages
    expect(dcxMatch(make([4], 0x20))).toBe(false); // page inside the table
    const notPcx = make([0x10], 0x20);
    notPcx[0x10] = 0x0b;
    expect(dcxMatch(notPcx)).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'dcx') continue;
      expect(dcxMatch(await load(f.sample))).toBe(false);
    }
  });

  test('Turkish run has the same offsets', async () => {
    const b = await load('dcx/sample.dcx');
    const en = run(dcx, b);
    const tr = run(dcx, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[1]!.name).toBe('Sayfa tablosu');
    expect(tr.groups[2]!.name).toBe('Sayfa 1 · Başlık');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const s of ['dcx/sample.dcx', 'dcx/presets/compact.dcx']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(dcx, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(dcx, c), c.length);
    }
  });

  test('scan lines missing from a page before the last one are reported', async () => {
    const b = (await load('dcx/sample.dcx')).slice();
    expect(run(dcx, b).short).toBeUndefined();
    b[0x1004 + 10]! += 5; // page 1 now asks for more rows than stand before page 2
    expect(run(dcx, b).short).toBe(0x1090);
  });
});
