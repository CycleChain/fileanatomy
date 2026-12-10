import { describe, expect, test } from 'bun:test';
import { sevenZip, sevenZipEntries, sevenZipMatch } from '../../src/formats/sevenzip';
import { archiveEntries } from '../../src/core/archive';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('7z', () => {
  test('sample: signature header, packed stream, plain header', async () => {
    const b = await load('sevenzip/sample.7z');
    expect(sevenZipMatch(b)).toBe(true);
    const m = run(sevenZip, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Format version')?.val).toBe('0.4');
    expect(field(m, 'Start header CRC')?.val).toMatch(/valid$/);
    expect(field(m, 'Next header CRC')?.val).toMatch(/valid$/);
    expect(field(m, 'Folder 0')?.val).toBe('LZMA2 (dict 4 KB)');
    expect(field(m, 'File sizes')?.val).toBe('21, 25');
    expect(field(m, 'Names')?.val).toBe('docs, docs/notes.md, hello.txt');
  });

  test('contents: folders, names and sizes', async () => {
    const b = await load('sevenzip/sample.7z');
    expect(archiveEntries('7-Zip', b)).toEqual(sevenZipEntries(b));
    expect(sevenZipEntries(b).map((e) => [e.path, e.size, e.dir])).toEqual([
      ['docs', 0, true],
      ['docs/notes.md', 21, false],
      ['hello.txt', 25, false],
    ]);
  });

  test('a corrupt header CRC and an encoded header', async () => {
    const b = (await load('sevenzip/sample.7z')).slice();
    b[100] ^= 1;
    expect(field(run(sevenZip, b), 'Next header CRC')?.val).toMatch(/mismatch$/);
    b[82] = 0x17;
    expect(sevenZipEntries(b)).toEqual([]);
    expectCoverage(run(sevenZip, b), b.length);
  });

  test('matcher: 7z only', async () => {
    for (const f of FORMATS) if (f.key !== 'sevenzip') expect(sevenZipMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('sevenzip/sample.7z');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(sevenZip, b.subarray(0, n)), n);
    for (const c of mutations(b, 500)) {
      expectCoverage(run(sevenZip, c), c.length);
      sevenZipEntries(c);
    }
  });
});
