import { describe, expect, test } from 'bun:test';
import { gr2, gr2Match } from '../../src/formats/gr2';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('gr2', () => {
  test('sample: magic, header with checked CRC, sections, relocation', async () => {
    const b = await load('gr2/sample.gr2');
    expect(gr2Match(b)).toBe(true);
    const m = run(gr2, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Signature')?.val).toBe('little-endian, 32-bit');
    expect(field(m, 'CRC-32')?.val).toMatch(/matches$/);
    expect(field(m, 'Section count')?.val).toBe('3');
    expect(field(m, 'Relocation 0')?.val).toBe('at 0x0 → section 0 + 0x8');
  });

  test('a changed byte breaks the CRC', async () => {
    const b = (await load('gr2/sample.gr2')).slice();
    b[b.length - 20]! ^= 1;
    expect(field(run(gr2, b), 'CRC-32')?.val).toMatch(/does not match$/);
  });

  test('matcher: GR2 only', async () => {
    for (const f of FORMATS) if (f.key !== 'gr2') expect(gr2Match(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('gr2/sample.gr2');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(gr2, b.subarray(0, n)), n);
    for (const c of mutations(b, 400)) expectCoverage(run(gr2, c), c.length);
  });
});
