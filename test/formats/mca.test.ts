import { describe, expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { load as ksy, parseWith } from '../../scripts/check-ksy';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { mca, mcaMatch } from '../../src/formats/mca';
import { expectCoverage, load, mutations, run } from '../helpers';

const FILES = ['mca/sample.mca', 'mca/presets/compression.mca', 'mca/presets/mcregion.mcr', 'mca/presets/damaged.mca'];
const verdict = (b: Uint8Array) => {
  const d = diagnose(parse(b), b, translator('en'));
  return [d.status, ...d.findings.map((f) => f.why)];
};
const val = (m: ReturnType<typeof run>, group: string, name: string) => m.fields.find((f) => m.groups[f.gi]?.name === group && f.name === name)?.val;
const NBT = Uint8Array.from([10, 0, 0, 0]);
/** A region with one entry per chunk: [slot, sector, sector count, bytes at the sector]. */
const region = (sectors: number, ...chunks: [number, number, number, ArrayLike<number>][]) => {
  const b = new Uint8Array(sectors * 4096);
  for (const [i, s, c, data] of chunks) {
    b.set([s >> 16, (s >> 8) & 255, s & 255, c], i * 4);
    if (s < sectors) b.set(data, s * 4096);
  }
  return b;
};
const chunk = (kind: number, data: ArrayLike<number>, n = data.length + 1) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, kind, ...Array.from(data)];
const Z = chunk(2, zlibSync(NBT));

describe('Minecraft region', () => {
  test('sample: locations, timestamps, chunk fields and the free sector', async () => {
    const b = await load('mca/sample.mca');
    const m = parse(b);
    expect(m.fmt).toBe('Minecraft region');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(verdict(b)).toEqual(['healthy']);
    expect(m.groups.map((g) => g.name)).toEqual(['Chunk locations', 'Timestamps', 'Chunk 1, 0', 'Unused sectors', 'Chunk 3, 2']);
    // runs of empty entries are one field, not one per entry
    expect(m.fields.length).toBe(25);
    expect(m.fields[0]).toMatchObject({ o: 0, n: 4, name: 'Empty entry', val: 'Chunk 0, 0 · 1' });
    expect(val(m, 'Chunk locations', 'Chunk 1, 0 · sector offset')).toBe('2 · 0x2000');
    expect(val(m, 'Chunk locations', 'Chunk 3, 2 · sector count')).toBe('1 · 4096 byte');
    expect(val(m, 'Timestamps', 'Chunk 3, 2')).toBe('2026-01-01 01:00:00 UTC');
    // lengths, positions and checksums as the script that made the file (Python zlib) knows them
    expect(val(m, 'Chunk 1, 0', 'Chunk length')).toBe('179 byte');
    expect(val(m, 'Chunk 1, 0', 'Compression')).toBe('2 · zlib');
    expect(val(m, 'Chunk 1, 0', 'Compressed NBT')).toBe('172 byte · 221 byte inflated · xPos 33, zPos -32');
    expect(val(m, 'Chunk 1, 0', 'Adler-32')).toBe('0x3D194295 · valid');
    expect(m.fields.find((f) => f.name === 'Unused sector')).toMatchObject({ o: 0x3000, n: 4096 });
  });

  test('the Kaitai definition reads the same chunks', async () => {
    const root = parseWith(await ksy(await Bun.file('samples/mca/mca.ksy').text()), await load('mca/presets/compression.mca')) as any;
    expect(root.locations.filter((l: any) => l.chunk).map((l: any) => [l.x, l.z, l.chunk.lenChunk, l.chunk.compression, l.chunk.isExternal])).toEqual([[0, 0, 186, 1, false], [1, 0, 174, 2, false], [2, 0, 222, 3, false], [3, 0, 244, 4, false], [4, 0, 236, 127, false], [5, 0, 1, 2, true]]);
  });

  test('every compression type, McRegion and the damaged file', async () => {
    const c = parse(await load('mca/presets/compression.mca'));
    expect(verdict(await load('mca/presets/compression.mca'))).toEqual(['healthy']);
    expect(c.fields.filter((f) => f.name === 'Compression').map((f) => f.val)).toEqual(['1 · gzip', '2 · zlib', '3 · uncompressed', '4 · LZ4', '127 · custom', '130 · zlib, in a .mcc file']);
    expect(val(c, 'Chunk 4, 0', 'Algorithm name')).toBe('example:none');
    const r = await load('mca/presets/mcregion.mcr');
    expect(verdict(r)).toEqual(['healthy']);
    expect(val(parse(r), 'Chunk 31, 31', 'Compressed NBT')).toContain('xPos -1, zPos -1');
    const d = await load('mca/presets/damaged.mca');
    expect(verdict(d)).toEqual(['broken', 'cut']);
    expect(val(parse(d), 'Unused sectors', 'Unused sectors')).toBe('2 × 4096 byte');
    expect(val(parse(d), 'Timestamps', 'Chunk 9, 9')).toBe('2025-12-31 00:00:00 UTC');
  });

  test('the chunks are listed; the size only where it is stored', async () => {
    expect(archiveEntries('Minecraft region', await load('mca/sample.mca'))).toMatchObject([{ path: 'chunk 1, 0.nbt', size: -1, o: 0x2000, dir: false }, { path: 'chunk 3, 2.nbt', size: -1, o: 0x4000, dir: false }]);
    expect(archiveEntries('Minecraft region', await load('mca/presets/compression.mca'))![2]).toMatchObject({ path: 'chunk 2, 0.nbt', size: 221, o: 0x4000, dir: false });
  });

  test('wrong entries and chunks are flagged', () => {
    const bad = (b: Uint8Array) => {
      expect(mcaMatch(b)).toBe(true);
      const m = run(mca, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
      return m.fields.filter((f) => f.bad).map((f) => `${f.name} ${f.val}`);
    };
    const with2 = (i: number, s: number, c: number, data: ArrayLike<number> = [], n = 4) => bad(region(n, [0, 2, 1, Z], [i, s, c, data]));
    expect(with2(5, 1, 1)).toEqual(['Chunk 5, 0 · sector offset 1 · 0x1000']);
    expect(with2(5, 3, 0)).toEqual(['Chunk 5, 0 · sector count 0 · 0 byte']);
    expect(bad(region(4, [5, 2, 1, []], [0, 2, 1, Z]))).toEqual(['Chunk 5, 0 · sector offset 2 · 0x2000']);
    expect(with2(5, 9, 1, [])).toEqual(['Chunk 5, 0 · sector offset 9 · 0x9000']);
    expect(with2(5, 3, 1, chunk(2, [], 5000))).toEqual(['Chunk length 5000 byte']);
    expect(with2(5, 3, 1, chunk(2, []))).toEqual(['Chunk length 1 byte']);
    expect(with2(5, 3, 1, chunk(9, [1, 2, 3]))).toEqual(['Compression 9 · ?']);
    expect(with2(5, 3, 1, chunk(1, [1, 2, 3]))).toEqual(['Compressed NBT 3 byte · does not start as gzip']);
    expect(with2(5, 3, 1, chunk(2, zlibSync(Uint8Array.from([1, 2, 3])))).join()).toContain('3 byte inflated · not NBT');
    const sum = zlibSync(NBT);
    sum[sum.length - 1]! ^= 1;
    expect(with2(5, 3, 1, chunk(2, sum)).join()).toMatch(/^Adler-32 .* MISMATCH$/);
    expect(verdict(region(4, [0, 2, 1, Z], [5, 3, 1, chunk(2, sum)]))).toEqual(['broken', 'chk']);
  });

  test('a length that is too large: the checksum is read right after the zlib stream', () => {
    const data = [...zlibSync(NBT), 1, 2, 3];
    const m = run(mca, region(3, [0, 2, 1, chunk(2, data)]));
    expect(m.fields.filter((f) => f.bad).map((f) => [f.o, f.n, f.name, f.bad])).toEqual([[2 * 4096 + 5 + data.length - 3, 3, 'Extra data', 'warn']]);
    expect(val(m, 'Chunk 0, 0', 'Adler-32')).toContain('valid');
    // two header bytes, a deflate block and a checksum need more than 6 bytes
    expect(verdict(region(4, [0, 2, 1, Z], [5, 3, 1, chunk(2, [0x78, 0x9c, 0, 0])]))[0]).toBe('broken');
  });

  test('an entry that points at the tables does not hide the chunks', () => {
    const b = region(4, [0, 2, 1, Z], [1, 3, 1, Z], [9, 0, 255, []]);
    expect(parse(b).fmt).toBe('Minecraft region');
    expect(verdict(b)).toEqual(['broken', 'value']);
  });

  test('a cut chunk is broken, missing padding is only suspicious, extra bytes are named', async () => {
    const b = await load('mca/sample.mca');
    expect(verdict(b.subarray(0, 0x40b3))).toEqual(['suspicious', 'cut']);
    expect(verdict(b.subarray(0, 0x40b2))[0]).toBe('broken');
    const more = new Uint8Array(b.length + 100).fill(7);
    more.set(b);
    expect(parse(more).fields.at(-1)).toMatchObject({ o: b.length, n: 100, tail: true });
  });

  test('matcher: no other sample, no empty tables, no chance zeros', async () => {
    for (const f of FILES) expect(mcaMatch(await load(f))).toBe(true);
    for (const f of FORMATS) if (f.key !== 'mca') expect([f.key, mcaMatch(await load(f.sample))]).toEqual([f.key, false]);
    // two empty tables are 8 KiB of zeros, which name nothing
    expect(mcaMatch(new Uint8Array(8192))).toBe(false);
    expect(mcaMatch(new Uint8Array(40960))).toBe(false);
    // a location without a readable chunk, and one good chunk among wrong entries
    expect(mcaMatch(region(4, [0, 2, 1, []]))).toBe(false);
    expect(mcaMatch(region(6, [0, 2, 1, Z], [1, 3, 1, []], [2, 4, 1, []]))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const f of FILES) {
      const b = await load(f);
      for (let n = 0; n <= b.length; n += n > 4 && n < 0x2000 ? 97 : n % 4096 < 260 ? 7 : 211) expectCoverage(run(mca, b.subarray(0, n)), n);
      for (const c of mutations(b, 60)) expectCoverage(run(mca, c), c.length);
      const [en, tr] = [run(mca, b), run(mca, b, 'tr')];
      expect(tr.fields.map((x) => [x.o, x.n])).toEqual(en.fields.map((x) => [x.o, x.n]));
      expect(tr.fields.at(-1)!.desc).not.toBe(en.fields.at(-1)!.desc);
    }
  });

  test('hostile files: bombs, a full table and random tables stay fast', () => {
    const bomb = chunk(2, zlibSync(new Uint8Array(3 << 20).fill(0x50)));
    const full = region(250, ...Array.from({ length: 248 }, (_, i): [number, number, number, number[]] => [i, i + 2, 1, bomb]));
    let s = 1;
    const noise = Uint8Array.from({ length: 1 << 20 }, () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) >> 16) & 255);
    for (const b of [full, noise]) {
      const start = performance.now();
      const m = run(mca, b);
      mcaMatch(b);
      expect(performance.now() - start).toBeLessThan(1000);
      expectCoverage(m, b.length);
    }
  });
});
