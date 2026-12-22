import { describe, expect, test } from 'bun:test';
import { crc32 } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS } from '../../src/formats';
import { tsm, tsmMatch } from '../../src/formats/tsm';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const all = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

/** A file of made-up blocks, 12 bytes each, with one index entry per block; every key holds `per` entries. */
function many(blocks: number, per: number, time = 0n) {
  const keys = Math.ceil(blocks / per);
  const idx = 5 + 12 * blocks;
  const b = new Uint8Array(idx + 6 * keys + 28 * blocks + 8);
  const v = new DataView(b.buffer);
  b.set([0x16, 0xd1, 0x16, 0xd1, 1]);
  let p = idx;
  for (let i = 0; i < blocks; i++) {
    const o = 5 + 12 * i;
    b.set([0, 2, 0x10, i & 255, 0x10, i >> 8, 7, 7], o + 4); // float, two timestamp bytes, five value bytes
    v.setUint32(o, crc32(b, o + 4, o + 12));
    if (i % per === 0) {
      b.set([0, 1, 65 + ((i / per) % 26), 0], p);
      v.setUint16(p + 4, Math.min(per, blocks - i));
      p += 6;
    }
    v.setBigInt64(p, time);
    v.setBigInt64(p + 8, time);
    v.setBigUint64(p + 16, BigInt(o));
    v.setUint32(p + 24, 12);
    p += 28;
  }
  v.setBigUint64(b.length - 8, BigInt(idx));
  return b;
}
const verdict = (b: Uint8Array) => {
  const m = run(tsm, b);
  return diagnose(m, b, translator('en')).status;
};

describe('tsm', () => {
  test('blocks past the first 2,000 are named as blocks and their CRCs are checked', () => {
    for (const per of [1, 2500]) {
      const b = many(2003, per);
      const m = run(tsm, b);
      expectCoverage(m, b.length);
      expect(field(m, 'Unreferenced block data')).toBeUndefined();
      expect(field(m, 'More blocks')?.val).toBe('36 byte · 3 blocks, CRC-32 valid');
      expect(field(m, per === 1 ? 'More index' : 'More index entries')?.val).toBe(per === 1 ? '102 byte · 3 keys, 3 entries' : '84 byte · 3 entries');
      expect(verdict(b)).toBe('healthy');
      expect(run(tsm, b, 'tr').fields.length).toBe(m.fields.length);
      const c = b.slice();
      c[5 + 12 * 2001 + 8]! ^= 1;
      expect(field(run(tsm, c), 'More blocks')?.val).toBe(`36 byte · 3 blocks, CRC-32 MISMATCH in 1, the first at 0x${(5 + 12 * 2001).toString(16).toUpperCase()}`);
      expect(verdict(c)).toBe('broken');
      // the last entry points past the index: its block belongs to no entry, and the entry is wrong
      const d = b.slice();
      new DataView(d.buffer).setUint32(d.length - 12, 1 << 30);
      const md = run(tsm, d);
      expectCoverage(md, d.length);
      expect(field(md, 'More blocks')?.val).toBe('24 byte · 2 blocks, CRC-32 valid');
      expect(field(md, 'Unreferenced block data')?.n).toBe(12);
      expect(verdict(d)).toBe('suspicious');
    }
  });

  test('times keep their nanoseconds, before 1970 too', () => {
    const min = (ns: bigint) => field(run(tsm, many(1, 1, ns)), 'Min time')?.val;
    expect(min(1596026785252324308n)).toBe('2020-07-29T12:46:25.252324308Z');
    expect(min(1589833980573832000n)).toBe('2020-05-18T20:33:00.573832Z');
    expect(min(1589833980573000000n)).toBe('2020-05-18T20:33:00.573Z');
    expect(min(1589833980000000000n)).toBe('2020-05-18T20:33:00Z');
    expect(min(-1n)).toBe('1969-12-31T23:59:59.999999999Z');
    expect(min(-(1n << 63n))).toBe('1677-09-21T00:12:43.145224192Z');
  });

  test('sample: header, a float and an integer block, index and footer', async () => {
    const b = await load('tsm/sample.tsm');
    expect(tsmMatch(b)).toBe(true);
    const m = run(tsm, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Block 1 (float)', 'Block 2 (integer)', 'Index: cpu,host=a#!~#usage', 'Index: mem,host=a#!~#used', 'Footer']);
    expect(field(m, 'Version')?.val).toBe('1');
    expect(all(m, 'CRC-32').every((v) => v.endsWith('· valid'))).toBe(true);
    expect(all(m, 'Timestamp encoding')).toEqual(['0x2A: RLE', '0x2A: RLE']);
    expect(all(m, 'Value encoding')).toEqual(['0x10: Gorilla XOR', '0x20: RLE']);
    expect(all(m, 'Interval')).toEqual(['10 s', '60 s']);
    expect(all(m, 'Timestamp count')).toEqual(['4', '5']);
    expect(field(m, 'First timestamp')?.val).toBe('2026-01-01T00:00:00Z');
    expect(all(m, 'Key')).toEqual(['cpu,host=a#!~#usage', 'mem,host=a#!~#used']);
    expect(all(m, 'Max time')).toEqual(['2026-01-01T00:00:30Z', '2026-01-01T00:04:00Z']);
    expect(all(m, 'Block offset')).toEqual(['0x5', '0x2E']);
    expect(field(m, 'Index offset')?.val).toBe('0x4A');
  });

  test('presets: boolean and string blocks, two raw unsigned blocks under one key', async () => {
    const a = await load('tsm/presets/boolstr.tsm');
    const ma = run(tsm, a);
    expectCoverage(ma, a.length);
    expect(all(ma, 'Value encoding')).toEqual(['0x10: bit-packed', '0x10: Snappy']);
    const c = await load('tsm/presets/raw.tsm');
    const mc = run(tsm, c);
    expectCoverage(mc, c.length);
    expect(mc.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(field(mc, 'Entry count')?.val).toBe('2');
    expect(all(mc, 'Timestamp encoding')).toEqual(['0x0: uncompressed', '0x0: uncompressed']);
    expect(mc.groups.map((g) => g.name)).toEqual(['Header', 'Block 1 (unsigned)', 'Block 2 (unsigned)', 'Index: net,if=eth0#!~#bytes', 'Footer']);
  });

  test('a broken CRC and a bad index offset are flagged', async () => {
    const b = (await load('tsm/sample.tsm')).slice();
    b[20] ^= 1;
    expect(run(tsm, b).fields.find((f) => f.name === 'CRC-32')?.bad).toBe('value');
    const c = (await load('tsm/sample.tsm')).slice();
    c[c.length - 1] = 0xff;
    const m = run(tsm, c);
    expectCoverage(m, c.length);
    expect(field(m, 'Index offset')?.bad).toBe('eof');
    const z = (await load('tsm/sample.tsm')).slice();
    new DataView(z.buffer).setUint32(0x4a + 24 + 24, 0); // first entry's block size
    const mz = run(tsm, z);
    expectCoverage(mz, z.length);
    expect(field(mz, 'Block offset')?.bad).toBe('value');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('tsm/sample.tsm');
    expect(tsmMatch(b.subarray(0, 4))).toBe(false);
    const v2 = b.slice();
    v2[4] = 2;
    expect(tsmMatch(v2)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'tsm') expect(tsmMatch(await load(f.sample))).toBe(false);
  });

  test('truncation at every length and mutations keep coverage; Turkish gives the same offsets', async () => {
    const b = await load('tsm/sample.tsm');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(tsm, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(tsm, c), c.length);
    const en = run(tsm, b);
    const tr = run(tsm, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[0]?.name).toBe('Başlık');
  });
});
