import { describe, expect, test } from 'bun:test';
import { avifMatch, movMatch, mp4 } from '../../src/formats/mp4';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('mov', () => {
  test('sample: ftyp qt, wide, mdat, moov', async () => {
    const b = await load('mov/sample.mov');
    expect(movMatch(b)).toBe(true);
    expect(avifMatch(b)).toBe(false);
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Major brand')?.val).toBe('qt  ');
    expect(m.fields.filter((f) => f.name === 'Box type').slice(0, 4).map((f) => f.val)).toEqual(['ftyp', 'wide', 'mdat', 'moov']);
  });

  test('matcher: old files without ftyp, never MP4', async () => {
    const old = new Uint8Array([0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x76]);
    expect(movMatch(old)).toBe(true);
    for (const f of FORMATS) if (f.key !== 'mov') expect(movMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('mov/sample.mov');
    for (let n = 0; n <= b.length; n += 3) expectCoverage(run(mp4, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(mp4, c), c.length);
  });
});
