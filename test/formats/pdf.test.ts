import { describe, expect, test } from 'bun:test';
import { pdf } from '../../src/formats/pdf';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const enc = (s: string) => new TextEncoder().encode(s);

describe('PDF', () => {
  test('header, objects, streams, xref and trailer', async () => {
    const b = await load('sample.pdf');
    const m = run(pdf, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Header',
      'Object 1 0 · Catalog',
      'Object 2 0 · Pages',
      'Object 3 0 · Page',
      'Object 4 0 · stream',
      'Object 5 0 · Font',
      'Object 6 0 · stream',
      'Object 7 0',
      'Cross-reference table (xref)',
      'Trailer',
      'startxref',
      'End of file',
    ]);
    expect(field(m, 'Version')?.val).toBe('1.7');
    const streams = m.fields.filter((f) => f.name === 'Stream data').map((f) => f.val);
    expect(streams).toEqual(['44 byte · unfiltered · /Length valid', '32 byte · FlateDecode · /Length valid']);
    expect(field(m, 'Subsection header')?.val).toBe('objects 0–7 · 8 entries');
    const entries = m.fields.filter((f) => f.name.startsWith('Entry '));
    expect(entries).toHaveLength(8);
    for (const e of entries.slice(1)) expect(e.val).toEndWith('in use · valid');
    expect(field(m, 'xref offset')?.val).toBe('587 · valid');
    expect(field(m, 'Trailer dictionary')?.val).toBe('<< /Size 8 /Root 1 0 R /Info 7 0 R >>');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('wrong /Length and offsets show MISMATCH', async () => {
    const s = new TextDecoder('latin1').decode(await load('sample.pdf'));
    const b = Uint8Array.from(s.replace('/Length 44', '/Length 40').replace('0000000064 00000 n', '0000000065 00000 n'), (c) => c.charCodeAt(0));
    const m = run(pdf, b);
    expectCoverage(m, b.length);
    expect(m.fields.find((f) => f.name === 'Stream data')?.val).toBe('44 byte · unfiltered · /Length MISMATCH');
    expect(field(m, 'Entry 2')?.val).toEndWith('MISMATCH');
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.pdf');
    const en = run(pdf, b, 'en');
    const tr = run(pdf, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[1]!.name).toBe('Nesne 1 0 · Catalog');
    expect(tr.groups[8]!.name).toBe('Çapraz başvuru tablosu (xref)');
    expect(field(tr, 'Sürüm')?.val).toBe('1.7');
  });

  test('every truncation stays covered and never throws', async () => {
    const b = await load('sample.pdf');
    for (let i = 0; i <= b.length; i++) expectCoverage(run(pdf, b.subarray(0, i)), i);
  });

  test('300 mutations never throw', async () => {
    const b = await load('sample.pdf');
    for (const c of mutations(b, 300)) expectCoverage(run(pdf, c), c.length);
  });

  test('xref entries pointing at a long whitespace run stay fast', () => {
    const head = '%PDF-1.4\n1';
    const xref = '\nxref\n0 5000\n' + '0000000009 00000 n \n'.repeat(5000) + 'startxref\n9\n'.repeat(5000);
    const b = new Uint8Array(head.length + (20 << 20) + xref.length).fill(32);
    b.set(enc(head));
    b.set(enc(xref), b.length - xref.length);
    const t0 = performance.now();
    const m = run(pdf, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
  });

  test('large inputs stay fast', () => {
    const stream = new Uint8Array(20 << 20).fill(0x41);
    stream.set(enc('%PDF-1.4\n1 0 obj\n<< /Length 9 0 R >>\nstream\n'));
    stream.set(enc('\nendstream\nendobj\n'), stream.length - 20);
    // unterminated objects and a huge declared xref count
    const junk = new Uint8Array(20 << 20);
    const obj = enc('1 0 obj << ');
    for (let o = 0; o + obj.length <= junk.length; o += obj.length) junk.set(obj, o);
    junk.set(enc('xref\n0 99999999\n'), 4 << 20);
    for (const b of [stream, junk, enc('%PDF-1.4\n' + '9 0 obj\n'.repeat(500_000))]) {
      const t0 = performance.now();
      const m = run(pdf, b);
      expect(performance.now() - t0).toBeLessThan(2000);
      expectCoverage(m, b.length);
    }
  });
});
