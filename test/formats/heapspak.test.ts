import { describe, expect, test } from 'bun:test';
import { heapspak, heapspakMatch } from '../../src/formats/heapspak';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);
const all = (m: ReturnType<typeof run>, n: string) => m.fields.filter((f) => f.name === n).map((f) => f.val);

describe('heapspak', () => {
  test('sample: header, file tree with a directory and two files, DATA marker, file data', async () => {
    const b = await load('heapspak/sample.pak');
    expect(heapspakMatch(b)).toBe(true);
    const m = run(heapspak, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(field(m, 'Magic')?.val).toBe('PAK');
    expect(field(m, 'Version')?.val).toBe('0');
    expect(field(m, 'Header size')?.val).toBe('78 byte');
    expect(field(m, 'Data size')?.val).toBe('41 byte');
    expect(names(m)).toEqual(['Header', 'Directory · (root)', 'Directory · text', 'File · text/hello.txt', 'File · tiles.bin', 'Data', 'File data']);
    expect(all(m, 'Name')).toEqual(['text', 'hello.txt', 'tiles.bin']);
    expect(field(m, 'Name length')?.val).toBe('0 byte (root, no name)');
    expect(all(m, 'Entry count')).toEqual(['2', '1']);
    expect(field(m, 'Flags')?.bits).toBeDefined();
    expect(all(m, 'Flags')).toEqual(['0x1 (directory)', '0x1 (directory)', '0x0 (file, 32-bit position)', '0x0 (file, 32-bit position)']);
    expect(all(m, 'Data position')).toEqual(['0 (file offset 78)', '25 (file offset 103)']);
    expect(all(m, 'Checksum').every((v) => v.endsWith('valid'))).toBe(true);
    expect(field(m, 'DATA marker')?.o).toBe(74);
    expect(m.fields.filter((f) => f.k === 'dat').map((f) => [f.name, f.o, f.n])).toEqual([
      ['text/hello.txt', 78, 25],
      ['tiles.bin', 103, 16],
    ]);
  });

  test('presets: alignment padding, a 64-bit position, nested and empty directories', async () => {
    const a = await load('heapspak/presets/aligned.pak');
    const ma = run(heapspak, a);
    expectCoverage(ma, a.length);
    expect(ma.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(ma, 'Header size')?.val).toBe('80 byte');
    expect(field(ma, 'Alignment padding')?.n).toBe(2);
    expect(all(ma, 'Data padding')).toEqual(['7 byte', '16 byte']);

    const w = await load('heapspak/presets/wide.pak');
    const mw = run(heapspak, w);
    expectCoverage(mw, w.length);
    expect(all(mw, 'Flags')).toEqual(['0x1 (directory)', '0x0 (file, 32-bit position)', '0x2 (file, 64-bit position)']);
    expect(mw.fields.filter((f) => f.name === 'Data position').map((f) => f.n)).toEqual([4, 8]);
    expect(all(mw, 'Checksum').every((v) => v.endsWith('valid'))).toBe(true);

    const n = await load('heapspak/presets/nested.pak');
    const mn = run(heapspak, n);
    expectCoverage(mn, n.length);
    expect(names(mn)).toContain('File · res/ui/config.json');
    expect(names(mn)).toContain('Directory · empty');
    for (const x of [a, w, n]) expect(heapspakMatch(x)).toBe(true);
  });

  test('a bad checksum and a cut file are flagged', async () => {
    const b = (await load('heapspak/sample.pak')).slice();
    b[80] ^= 0xff;
    const m = run(heapspak, b);
    expect(m.fields.find((f) => f.name === 'Checksum')?.bad).toBe('value');
    expect(run(heapspak, b.subarray(0, 100)).short).toBe(100);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('heapspak/sample.pak');
    const q = b.slice();
    q[3] = 0x43; // "PACK", a Quake PAK
    expect(heapspakMatch(q)).toBe(false);
    const f = b.slice();
    f[13] = 0; // root entry is a file
    expect(heapspakMatch(f)).toBe(false);
    expect(heapspakMatch(b.subarray(0, 8))).toBe(false);
    for (const x of FORMATS) {
      if (x.key === 'heapspak') continue;
      expect(heapspakMatch(await load(x.sample))).toBe(false);
    }
  });

  test('a huge entry count is clamped and covered', () => {
    const b = new Uint8Array(12 + 6 + 4);
    b.set([0x50, 0x41, 0x4b, 0], 0);
    new DataView(b.buffer).setUint32(4, 22, true);
    b.set([0, 1, 0xff, 0xff, 0xff, 0x7f], 12);
    b.set([0x44, 0x41, 0x54, 0x41], 18);
    const m = run(heapspak, b);
    expectCoverage(m, b.length);
  });

  test('truncation at every length and mutations keep coverage; Turkish keeps offsets', async () => {
    const b = await load('heapspak/sample.pak');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(heapspak, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(heapspak, c), c.length);
    const en = run(heapspak, b);
    const tr = run(heapspak, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Başlık');
  });
});
