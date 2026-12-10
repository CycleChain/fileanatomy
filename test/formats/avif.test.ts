import { describe, expect, test } from 'bun:test';
import { avifMatch, movMatch, mp4 } from '../../src/formats/mp4';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('avif', () => {
  test('sample: ftyp, meta with hdlr, pitm, iloc, iinf, iprp, then mdat', async () => {
    const b = await load('avif/sample.avif');
    expect(avifMatch(b)).toBe(true);
    expect(movMatch(b)).toBe(false);
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Major brand')?.val).toBe('avif');
    expect(field(m, 'Handler type')?.val).toBe('pict');
    expect(field(m, 'Item ID')?.val).toBe('1');
    expect(field(m, 'Item location')?.val).toMatch(/^item 1: 1 extent 0x113\+\d+$/);
    expect(field(m, 'Item type')?.val).toBe('av01');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Bits per channel')?.val).toBe('8, 8, 8');
    expect(field(m, 'Tier, depth, chroma')?.val).toBe('tier 0, 8 bit, subsampling 11');
    expect(field(m, 'Colour type')?.val).toBe('nclx');
    expect(field(m, 'Association')?.val).toMatch(/^item 1 → 1, 2, 3!, 4/);
  });

  test('matcher: avif or avis brand, nothing else', async () => {
    for (const f of FORMATS) if (f.key !== 'avif') expect(avifMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('avif/sample.avif');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(mp4, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(mp4, c), c.length);
  });
});
