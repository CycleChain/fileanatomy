import { describe, expect, test } from 'bun:test';
import { vpp, vppMatch } from '../../src/formats/vpp';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const SAMPLES = ['vpp/sample.vpp_pc', 'vpp/presets/compressed.vpp_pc', 'vpp/presets/three-files.vpp_pc'];

describe('vpp', () => {
  test('sample: header, directory, name and extension pools, two stored files', async () => {
    const b = await load('vpp/sample.vpp_pc');
    expect(vppMatch(b)).toBe(true);
    const m = run(vpp, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Magic')?.val).toBe('0x51890ACE');
    expect(field(m, 'Version')?.val).toBe('4');
    expect(field(m, 'Short name')?.val).toBe('sample.vpp_pc');
    expect(field(m, 'File count')?.val).toBe('2 files');
    expect(field(m, 'Package size')?.val).toBe('10240 byte');
    expect(field(m, 'Directory size')?.val).toBe('56 byte');
    expect(field(m, 'Uncompressed data size')?.val).toBe('77 byte');
    expect(field(m, 'Compressed data size')?.val).toBe('0xFFFFFFFF (not compressed)');
    expect(field(m, 'File 1 name offset')?.val).toBe('0x7 · settings');
    expect(field(m, 'File 1 extension offset')?.val).toBe('0x4 · xtbl');
    expect(field(m, 'File 1 data offset')?.val).toBe('0x20');
    expect(field(m, 'File 1 size')?.val).toBe('45 byte');
    expect(field(m, 'readme.txt')?.o).toBe(0x2000);
    expect(field(m, 'readme.txt')?.n).toBe(29);
    expect(field(m, 'settings.xtbl')?.o).toBe(0x2020);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Directory', 'File names', 'Extensions', 'Data']);
  });

  test('compressed package maps its data as one zlib stream', async () => {
    const b = await load('vpp/presets/compressed.vpp_pc');
    const m = run(vpp, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Flags')?.val).toBe('0x3 (compressed, condensed)');
    expect(field(m, 'Compressed data')?.o).toBe(0x2000);
    expect(field(m, 'readme.txt')).toBeUndefined();
  });

  test('three files share an extension and a path name is set', async () => {
    const b = await load('vpp/presets/three-files.vpp_pc');
    const m = run(vpp, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Path name')?.val).toBe('packfiles\\pc\\');
    expect(field(m, 'File 2 extension offset')?.val).toBe('0x0 · txt');
    expect(field(m, 'notes.txt')?.n).toBe(44);
  });

  test('a package cut short or with data appended', async () => {
    const b = await load('vpp/sample.vpp_pc');
    expect(run(vpp, b.subarray(0, 0x2010)).short).toBe(0x2010);
    const more = new Uint8Array(b.length + 5);
    more.set(b);
    const m = run(vpp, more);
    expectCoverage(m, more.length);
    expect(m.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = (await load('vpp/sample.vpp_pc')).slice();
    expect(vppMatch(b.subarray(0, 7))).toBe(false);
    b[4] = 6; // later Volition packfile version with another header
    expect(vppMatch(b)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'vpp') expect(vppMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of SAMPLES) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(vpp, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(vpp, c), c.length);
      const en = run(vpp, b);
      const tr = run(vpp, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.groups[0]?.name).toBe('Başlık');
    }
  }, 30_000); // every truncation of every sample: about 7 s
});
