import { describe, expect, test } from 'bun:test';
import { msi, msiEntries, msiMatch, msiName, stringRefs } from '../../src/formats/msi';
import { archiveEntries } from '../../src/core/archive';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('msi', () => {
  test('sample: header, FAT, directory, streams decoded, mini stream', async () => {
    const b = await load('msi/sample.msi');
    expect(msiMatch(b)).toBe(true);
    const m = run(msi, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Sector shift')?.val).toBe('9 · 512-byte sectors');
    expect(field(m, '[5]SummaryInformation')?.val).toMatch(/^Title: Installation Database · Subject: File Anatomy sample · Author: File Anatomy · Template: x64;1033/);
    expect(field(m, '!_StringData')?.val).toMatch(/^"Property", "Value", "ProductName"/);
    expect(field(m, '!_Tables')?.val).toBe('Property');
    expect(field(m, '!Property')?.val).toBe('ProductName = File Anatomy, ProductVersion = 1.0.0');
    expect(m.fields.find((f) => f.name === 'CLSID' && f.val.includes('Windows Installer'))).toBeDefined();
  });

  test('stream names and contents', async () => {
    expect(msiName(String.fromCharCode(0x4840, 0x3800 + 63 + (10 << 6)))).toBe('!_A');
    const b = await load('msi/sample.msi');
    expect(archiveEntries('MSI', b)).toEqual(msiEntries(b));
    expect(msiEntries(b).map((e) => e.path).sort()).toEqual(['!Property', '!_StringData', '!_StringPool', '!_Tables', '[5]SummaryInformation']);
  });

  test('string references are 3 bytes wide when the pool says so', () => {
    const x = new Uint8Array([1, 0, 1, 2, 0, 0]);
    expect(stringRefs(new Uint8Array([0xe4, 4, 0, 0]), x)).toEqual([1, 0x201, 0]);
    expect(stringRefs(new Uint8Array([0xe4, 4, 0, 0x80]), x)).toEqual([0x10001, 2]);
  });

  test('matcher: MSI only', async () => {
    for (const f of FORMATS) if (f.key !== 'msi') expect(msiMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('msi/sample.msi');
    for (let n = 0; n <= b.length; n += 13) expectCoverage(run(msi, b.subarray(0, n)), n);
    for (const c of mutations(b, 400)) {
      expectCoverage(run(msi, c), c.length);
      msiEntries(c);
    }
  });
});
