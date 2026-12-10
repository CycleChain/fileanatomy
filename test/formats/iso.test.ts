import { describe, expect, test } from 'bun:test';
import { iso, isoEntries, isoMatch } from '../../src/formats/iso';
import { archiveEntries } from '../../src/core/archive';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('iso', () => {
  test('sample: system area, descriptors, path tables, both directory trees, files', async () => {
    const b = await load('iso/sample.iso');
    expect(isoMatch(b)).toBe(true);
    const m = run(iso, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'System area')?.val).toBe('zeros');
    expect(field(m, 'Volume identifier')?.val).toBe('FILEANATOMY');
    expect(field(m, 'Volume space size')?.val).toBe('29 sectors (59392 byte)');
    expect(m.fields.find((f) => f.name === 'Escape sequences' && f.val.includes('Joliet'))).toBeDefined();
    expect(m.groups.map((g) => g.name)).toContain('Directory /DOCS (Joliet)');
    expect(m.fields.filter((f) => f.name === 'File data').map((f) => f.n)).toEqual([25, 23]);
  });

  test('contents: Joliet names and sizes', async () => {
    const b = await load('iso/sample.iso');
    expect(archiveEntries('ISO 9660', b)).toEqual(isoEntries(b));
    expect(isoEntries(b).map((e) => [e.path, e.size, e.dir])).toEqual([
      ['DOCS', -1, true],
      ['HELLO.TXT', 25, false],
      ['DOCS/NOTES.MD', 23, false],
    ]);
  });

  test('matcher: ISO 9660 only', async () => {
    for (const f of FORMATS) if (f.key !== 'iso') expect(isoMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('iso/sample.iso');
    for (let n = 32768; n <= b.length; n += 97) expectCoverage(run(iso, b.subarray(0, n)), n);
    for (const c of mutations(b.subarray(32768), 400)) {
      const x = new Uint8Array(b.length);
      x.set(b.subarray(0, 32768));
      x.set(c.subarray(0, b.length - 32768), 32768);
      expectCoverage(run(iso, x), x.length);
      isoEntries(x);
    }
  });
});
