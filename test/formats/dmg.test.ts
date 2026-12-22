import { describe, expect, test } from 'bun:test';
import { dmg, dmgMatch } from '../../src/formats/dmg';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('dmg', () => {
  test('sample: zlib chunks per partition, property list, koly trailer', async () => {
    const b = await load('dmg/sample.dmg');
    expect(dmgMatch(b)).toBe(true);
    const m = run(dmg, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.fields.filter((f) => f.name === 'Chunk · zlib').map((f) => f.n)).toEqual([28, 303]);
    expect(m.groups.map((g) => g.name)).toEqual(['Partition Master Boot Record (MBR : 0)', 'Partition  (DOS_FAT_12 : 1)', 'Property list', 'koly trailer']);
    expect(field(m, 'XML property list')?.val).toBe('5 chunks in 2 partitions');
    expect(field(m, 'Master checksum type')?.val).toBe('2 · CRC-32, 32 bit');
    expect(field(m, 'Image variant')?.val).toBe('1 · device image');
  });

  test('a broken property list falls back to one data fork field', async () => {
    const b = (await load('dmg/sample.dmg')).slice();
    b.fill(0x20, 400, 3500);
    const m = run(dmg, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Data fork')?.n).toBe(331);
  });

  test('matcher: koly trailer only', async () => {
    for (const f of FORMATS) if (f.key !== 'dmg') expect(dmgMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('dmg/sample.dmg');
    for (let n = 0; n <= b.length; n += 7) expectCoverage(run(dmg, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(dmg, c), c.length);
  });

  test('a data or master checksum that fails reaches the verdict', async () => {
    const b = await load('dmg/sample.dmg');
    const check = (x: Uint8Array) => diagnose(parse(x), x, translator('en'));
    expect(check(b).status).toBe('healthy');
    expect(field(run(dmg, b), 'Data checksum')?.val).toEndWith(' · valid');
    expect(field(run(dmg, b), 'Master checksum')?.val).toEndWith(' · valid');
    for (const [o, name] of [[206, 'Data checksum'], [b.length - 512 + 360, 'Master checksum']] as const) {
      const c = b.slice();
      c[o] ^= 1;
      expect(field(run(dmg, c), name)).toMatchObject({ bad: 'value', val: expect.stringContaining('MISMATCH') });
      expect(check(c).status).toBe('broken');
    }
  });

  test('bytes of the data fork that no chunk uses are named, not left unmapped', async () => {
    const b = await load('dmg/sample.dmg');
    // 300 bytes between the last chunk and the property list, inside the declared fork
    const add = 300;
    const k = b.length - 512;
    const dv = new DataView(b.buffer, b.byteOffset);
    const xo = Number(dv.getBigUint64(k + 216));
    const c = new Uint8Array(b.length + add);
    c.set(b.subarray(0, xo));
    c.fill(0x78, xo, xo + add);
    c.set(b.subarray(xo), xo + add);
    const cv = new DataView(c.buffer);
    cv.setBigUint64(k + add + 32, BigInt(xo + add));
    cv.setBigUint64(k + add + 216, BigInt(xo + add));
    const m = run(dmg, c);
    expectCoverage(m, c.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Bytes no chunk uses')).toMatchObject({ o: xo, n: add });
    expect(m.fields.filter((f) => f.name === 'Chunk · zlib').map((f) => f.n)).toEqual([28, 303]);
    // past the end the trailer declares they are not the fork's
    cv.setBigUint64(k + add + 32, BigInt(xo + 100));
    expect(field(run(dmg, c), 'Bytes no chunk uses')).toMatchObject({ o: xo, n: 100 });
  });
});
