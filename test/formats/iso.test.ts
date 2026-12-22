import { describe, expect, test } from 'bun:test';
import { iso, isoEntries, isoMatch } from '../../src/formats/iso';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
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

  test('Rock Ridge continuation areas are followed: names, entries, and areas that point at each other', async () => {
    const s = await load('iso/sample.iso');
    const m0 = run(iso, s);
    const at = m0.fields.find((f) => f.name.startsWith('ER'))!;
    const b = new Uint8Array(s.length + 4096);
    b.set(s);
    const dv = new DataView(b.buffer);
    const ce = (o: number, off: number, len: number) => {
      b.set([0x43, 0x45, 28, 1], o);
      dv.setUint32(o + 4, s.length / 2048, true);
      dv.setUint32(o + 12, off, true);
      dv.setUint32(o + 20, len, true);
    };
    // the root's ER entry moves to the continuation area, which holds a CE back to itself
    const n = at.n;
    expect(n).toBeGreaterThanOrEqual(28);
    const area = s.length;
    b.set(s.subarray(at.o, at.o + n), area);
    ce(area + n, 0, n + 28);
    b.fill(0, at.o, at.o + n);
    ce(at.o, 0, n + 28);
    const m = run(iso, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toContain('Continuation area');
    expect(m.fields.find((f) => f.o === area)).toMatchObject({ n, val: at.val });
    expect(m.fields.find((f) => f.o === at.o)?.val).toBe(`sector ${s.length / 2048}, offset 0, ${n + 28} byte`);
    // the zeros after it lie past this volume's end; with the size raised to the file's end they belong to the volume
    expect(m.fields.at(-1)?.k).toBe('gap');
    dv.setUint32(16 * 2048 + 80, b.length / 2048, true);
    const whole = run(iso, b);
    expect(whole.fields.at(-1)).toMatchObject({ name: 'Volume padding', o: area + n + 28 });
    expect(diagnose(whole, b, translator('en'))).toMatchObject({ status: 'healthy', findings: [] });
    expect(parse(b).tour!.map((x) => x.say).join()).toContain('in the continuation area at ' + '0x' + area.toString(16).toUpperCase());
    // a length past the sector is clipped to it, so records cannot each walk the whole file
    dv.setUint32(at.o + 20, 0xffffffff, true);
    b.set([0x4e, 0x4d, 5, 1, 0], area + 2048);
    expect(run(iso, b).fields.some((f) => f.o === area + 2048 && f.name.startsWith('NM'))).toBe(false);
    // an area past the end of the file is left alone
    dv.setUint32(at.o + 4, 0xffffff, true);
    expectCoverage(run(iso, b), b.length);
  });
});
