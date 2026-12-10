import { describe, expect, test } from 'bun:test';
import type { Model } from '../src/core/model';
import { parse } from '../src/formats';
import { hexView } from '../src/view/render';

const load = async (name: string) => new Uint8Array(await Bun.file(`samples/${name}`).arrayBuffer());
const field = (m: Model, name: string) => m.fields.find((f) => f.name === name);

/** The invariant the viewer relies on: sorted, contiguous, non-empty fields covering every byte. */
export function expectCoverage(m: Model, size: number) {
  let end = 0;
  for (const f of m.fields) {
    expect(f.o).toBe(end);
    expect(f.n).toBeGreaterThan(0);
    expect(m.groups[f.gi]).toBeDefined();
    end = f.o + f.n;
  }
  expect(end).toBe(size);
}

describe('samples', () => {
  test('PNG: chunks, IHDR and CRCs', async () => {
    const b = await load('sample.png');
    const m = parse(b);
    expect(m.fmt).toBe('PNG');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['PNG signature', 'IHDR chunk', 'tEXt chunk', 'IDAT chunk', 'IEND chunk']);
    expect(field(m, 'Width')?.val).toBe('4 px');
    const crcs = m.fields.filter((f) => f.name === 'CRC-32');
    expect(crcs).toHaveLength(4);
    for (const c of crcs) expect(c.val).toEndWith('valid');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('ZIP: local headers, central directory, EOCD', async () => {
    const b = await load('sample.zip');
    const m = parse(b);
    expect(m.fmt).toBe('ZIP');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Local file · hello.txt',
      'Local file · notes/readme.md',
      'Central directory · hello.txt',
      'Central directory · notes/readme.md',
      'End of central directory (EOCD)',
    ]);
    expect(field(m, 'File data')?.val).toBe('17 byte · CRC valid');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('ELF: header, program header, sections', async () => {
    const b = await load('exit42.elf');
    const m = parse(b);
    expect(m.fmt).toBe('ELF');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(field(m, 'e_machine')?.val).toBe('62 · x86-64');
    expect(field(m, 'e_entry')?.val).toBe('0x400078');
    expect(field(m, '.text')?.n).toBe(12);
    expect(field(m, '.shstrtab')?.val).toBe('.text · .shstrtab');
    // only the alignment padding before the section header table is unexplained
    expect(m.fields.filter((f) => f.k === 'gap').map((f) => f.n)).toEqual([3]);
  });

  test('Turkish gives the same structure with Turkish text', async () => {
    for (const name of ['sample.png', 'sample.zip', 'exit42.elf']) {
      const b = await load(name);
      const en = parse(b, 'en');
      const tr = parse(b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    }
    const m = parse(await load('sample.png'), 'tr');
    expect(m.groups[1]!.name).toBe('IHDR bloğu');
    expect(field(m, 'Genişlik')?.val).toBe('4 px');
  });
});

describe('hostile input', () => {
  test('every truncation of every sample parses without throwing and stays covered', async () => {
    for (const name of ['sample.png', 'sample.zip', 'exit42.elf']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(parse(b.subarray(0, n)), n);
    }
  });

  test('unknown formats become one raw region', () => {
    const b = new TextEncoder().encode('%PDF-1.7 hello');
    const m = parse(b);
    expect(m.fmt).toBe('PDF');
    expect(m.err).not.toBe('');
    expectCoverage(m, b.length);
  });

  test('a PNG chunk length past the end of the file is clamped', () => {
    const b = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xff, 0xff, 0xff, 0x49, 0x44, 0x41, 0x54, 1, 2, 3]);
    expectCoverage(parse(b), b.length);
  });

  test('file bytes are escaped in the ASCII column', () => {
    const b = new TextEncoder().encode('<img src=x onerror=alert(1)>');
    const html = hexView(parse(b), b, 0, 16, 'en');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;');
  });
});
