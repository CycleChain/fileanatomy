import { describe, expect, test } from 'bun:test';
import { FORMATS } from '../../src/formats';
import { tsm, tsmMatch } from '../../src/formats/tsm';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const all = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

describe('tsm', () => {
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
