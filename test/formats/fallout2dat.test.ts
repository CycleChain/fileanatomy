import { describe, expect, test } from 'bun:test';
import { fallout2dat, fallout2datMatch } from '../../src/formats/fallout2dat';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const vals = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

describe('fallout2dat', () => {
  test('sample: stored and zlib files, directory tree, footer', async () => {
    const b = await load('fallout2dat/sample.dat');
    expect(fallout2datMatch(b)).toBe(true);
    const m = run(fallout2dat, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['File data', 'Directory tree', 'Footer']);
    expect(field(m, 'File count')?.val).toBe('3 files');
    expect(vals(m, 'File name')).toEqual(['TEXT\\README.TXT', 'DATA\\NOTES.TXT', 'ART\\TINY.BIN']);
    expect(vals(m, 'Compressed')).toEqual(['0 (stored)', '1 (zlib)', '0 (stored)']);
    expect(vals(m, 'Unpacked size')).toEqual(['79 byte', '270 byte', '16 byte']);
    expect(vals(m, 'Packed size')).toEqual(['79 byte', '55 byte', '16 byte']);
    expect(vals(m, 'Data offset')).toEqual(['0x0', '0x4F', '0x86']);
    expect(field(m, 'Stored file')?.val).toBe('TEXT\\README.TXT · 79 byte');
    expect(field(m, 'zlib CMF')?.val).toBe('0x78: deflate, 32 KiB window');
    expect(field(m, 'zlib FLG')?.val).toBe('0xDA: level 3 (best), no dictionary');
    expect(field(m, 'Deflate data')?.n).toBe(49);
    expect(field(m, 'Adler-32')?.k).toBe('chk');
    expect(field(m, 'Tree size')?.val).toBe('96 byte');
    expect(field(m, 'Archive size')?.val).toBe('254 byte · matches the file');
  });

  test('presets: stored only, all compressed, empty archive', async () => {
    for (const [f, n] of [['stored', 2], ['all-compressed', 3], ['empty', 0]] as const) {
      const b = await load(`fallout2dat/presets/${f}.dat`);
      expect(fallout2datMatch(b)).toBe(true);
      const m = run(fallout2dat, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((x) => x.k === 'gap')).toBe(false);
      expect(field(m, 'File count')?.val).toBe(`${n} files`);
    }
    const c = run(fallout2dat, await load('fallout2dat/presets/all-compressed.dat'));
    expect(vals(c, 'zlib CMF')).toHaveLength(3);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = (await load('fallout2dat/sample.dat')).slice();
    expect(fallout2datMatch(b.subarray(0, 11))).toBe(false);
    const v = new DataView(b.buffer);
    v.setUint32(b.length - 4, b.length + 1, true); // archive size not the file length
    expect(fallout2datMatch(b)).toBe(false);
    for (const f of FORMATS.filter((f) => f.key !== 'fallout2dat')) expect(fallout2datMatch(await load(f.sample))).toBe(false);
  });

  test('an offset past the data region is flagged as past the end', async () => {
    const b = (await load('fallout2dat/sample.dat')).slice();
    new DataView(b.buffer).setUint32(0xf2, 0x1000, true); // ART\TINY.BIN offset
    const m = run(fallout2dat, b);
    expectCoverage(m, b.length);
    expect(m.fields.find((f) => f.name === 'Data offset' && f.val === '0x1000')?.bad).toBe('eof');
  });

  test('Turkish names keep the same offsets', async () => {
    const b = await load('fallout2dat/sample.dat');
    const en = run(fallout2dat, b);
    const tr = run(fallout2dat, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups.map((g) => g.name)).toEqual(['Dosya verisi', 'Dizin ağacı', 'Alt bilgi']);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('fallout2dat/sample.dat');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(fallout2dat, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(fallout2dat, c), c.length);
  });
});
