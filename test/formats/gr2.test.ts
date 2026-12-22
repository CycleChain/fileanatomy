import { describe, expect, test } from 'bun:test';
import { gr2, gr2Match } from '../../src/formats/gr2';
import { FORMATS } from '../../src/formats';
import { load as compile, parseWith } from '../../scripts/check-ksy';
import { crc32 } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** GR2 version 7 with one section of 4 data bytes, then its relocation table and its marshalling table. */
function made(comp: number, relocs: number, table: Uint8Array, marshals = 0, second = new Uint8Array(0)) {
  const at = 0x68 + 44 + 4;
  const b = new Uint8Array(at + table.length + second.length);
  const v = new DataView(b.buffer);
  b.set(Uint8Array.fromHex('29de6cc0baa4532b25f5b7a5f666e2ee'));
  const put = (o: number, ...xs: number[]) => xs.forEach((x, i) => v.setUint32(o + 4 * i, x, true));
  put(16, at - 4);
  put(0x20, 7, b.length, 0, 0x48, 1);
  put(0x68, comp, at - 4, 4, 4, 4, 0, 0, at, relocs, at + table.length, marshals);
  b.set([1, 2, 3, 4], at - 4);
  b.set(table, at);
  b.set(second, at + table.length);
  put(0x28, crc32(b, 0x68, b.length));
  return b;
}
const check = (b: Uint8Array) => {
  const m = parse(b, 'en');
  expectCoverage(m, b.length);
  expect(parse(b, 'tr').fields.length).toBe(m.fields.length);
  return { m, d: diagnose(m, b, translator('en')) };
};
const ones = (n: number) => new Uint8Array(n).fill(1);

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

  test('entries past the first 10 000 of a table are one field, not appended data', () => {
    for (const b of [made(0, 10_003, ones(10_003 * 12)), made(0, 0, ones(0), 10_002, ones(10_002 * 16))]) {
      const { m, d } = check(b);
      expect([d.status, d.findings]).toEqual(['healthy', []]);
      expect(m.fields.at(-1)).toMatchObject({ name: 'More entries' });
      expect(m.fields.at(-1)!.n).toBeLessThan(40);
    }
  });

  test('tables of a BitKnit2 section: a size and the compressed table', async () => {
    const packed = ones(24);
    packed.set([20, 0, 0, 0]);
    const b = made(4, 30, packed, 9, packed);
    const { m, d } = check(b);
    expect([d.status, d.findings]).toEqual(['healthy', []]);
    expect(m.fields.filter((f) => f.name.startsWith('Compressed table')).map((f) => f.n)).toEqual([4, 20, 4, 20]);
    const root = parseWith(await compile(await Bun.file('samples/gr2/gr2.ksy').text()), b) as { sections: { packedRelocations: { lenData: number }; packedMarshalling: { lenData: number } }[] };
    expect([root.sections[0]!.packedRelocations.lenData, root.sections[0]!.packedMarshalling.lenData]).toEqual([20, 20]);
  });

  test('tables of other compressed sections are one block that stops at the next known part', () => {
    const { m, d } = check(made(2, 30, ones(360), 2, ones(32)));
    expect([d.status, d.findings]).toEqual(['healthy', []]);
    const blocks = (x: typeof m) => x.fields.filter((f) => f.name === 'Table of a compressed section').map((f) => f.n);
    expect(blocks(m)).toEqual([360, 32]);
    // shorter than its entries: it does not run over the table after it
    expect(blocks(check(made(1, 30, ones(100), 2, ones(32))).m)).toEqual([100, 32]);
  });

  test('many sections that share one table offset stay fast', () => {
    const n = 10_000;
    const b = new Uint8Array(0x68 + 44 * n + 100);
    b.set(made(2, 30, ones(0)).subarray(0, 0x68));
    const v = new DataView(b.buffer);
    v.setUint32(0x30, n, true);
    for (let i = 0; i < n; i++) [2, 0, 0, 0, 0, 0, 0, b.length - 90, 5, b.length - 80, 5].forEach((x, k) => v.setUint32(0x68 + 44 * i + 4 * k, x, true));
    const t0 = performance.now();
    check(b);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
