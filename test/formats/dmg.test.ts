import { describe, expect, test } from 'bun:test';
import { dmg, dmgMatch } from '../../src/formats/dmg';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('dmg', () => {
  test('sample: zlib chunks per partition, property list, koly trailer', async () => {
    const b = await load('dmg/sample.dmg');
    expect(dmgMatch(b)).toBe(true);
    const m = run(dmg, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.fields.filter((f) => f.name === 'Chunk · zlib').map((f) => f.n)).toEqual([29, 759]);
    expect(m.groups.map((g) => g.name)).toEqual(['Partition Master Boot Record (MBR : 0)', 'Partition  (DOS_FAT_12 : 1)', 'Property list', 'koly trailer']);
    expect(field(m, 'XML property list')?.val).toBe('6 chunks in 2 partitions');
    expect(field(m, 'Master checksum type')?.val).toBe('2 · CRC-32, 32 bit');
    expect(field(m, 'Image variant')?.val).toBe('1 · device image');
  });

  test('a broken property list falls back to one data fork field', async () => {
    const b = (await load('dmg/sample.dmg')).slice();
    b.fill(0x20, 800, 4000);
    const m = run(dmg, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Data fork')?.n).toBe(788);
  });

  test('matcher: koly trailer only', async () => {
    for (const f of FORMATS) if (f.key !== 'dmg') expect(dmgMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('dmg/sample.dmg');
    for (let n = 0; n <= b.length; n += 7) expectCoverage(run(dmg, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(dmg, c), c.length);
  });
});
