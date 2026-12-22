import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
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

  test('a subsection that counts too many entries does not read the trailer as one', () => {
    const b = enc('%PDF-1.4\nxref\n1 2\n0000000000 65535 f \ntrailer\n<< /Size 2 >>\nstartxref\n9\n%%EOF\n');
    const m = run(pdf, b);
    expectCoverage(m, b.length);
    expect(JSON.stringify(m.fields)).not.toContain('NaN');
    expect(m.fields.filter((f) => /^Entry /.test(f.name)).length).toBe(1);
    expect(field(m, 'Trailer dictionary')?.val).toContain('/Size 2');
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

  /** Three objects, a table whose entries end in `eol`, a trailer; `move` shifts the offset of object 2. */
  const make = (eol = ' \n', move = 0, start?: number) => {
    let s = '%PDF-1.4\n';
    let table = `xref\n0 4\n0000000000 65535 f${eol}`;
    for (const [i, o] of ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R >>'].entries()) {
      table += `${String(s.length + (i === 1 ? move : 0)).padStart(10, '0')} 00000 n${eol}`;
      s += `${i + 1} 0 obj\n${o}\nendobj\n`;
    }
    return enc(`${s}${table}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${start ?? s.length}\n%%EOF\n`);
  };
  const status = (b: Uint8Array) => diagnose(run(pdf, b), b, translator('en')).status;

  test('entries of 19 bytes, with a one-byte line end, are read in step', () => {
    for (const eol of ['\n', '\r']) {
      const m = run(pdf, make(eol));
      const entries = m.fields.filter((f) => f.name.startsWith('Entry '));
      expect(entries.map((f) => f.n)).toEqual([19, 19, 19, 19]);
      for (const e of entries.slice(1)) expect(e.val).toEndWith('in use · valid');
      expect(field(m, 'Trailer dictionary')).toBeDefined();
      expect(m.fields.some((f) => f.k === 'gap' || f.val.includes('NaN'))).toBe(false);
      expect(status(make(eol))).toBe('healthy');
    }
    expect(run(pdf, make()).fields.filter((f) => f.name.startsWith('Entry ')).map((f) => f.n)).toEqual([20, 20, 20, 20]);
  });

  test('a startxref or an entry that leads nowhere is suspicious; offset 0 and white space before the object are not', () => {
    expect(status(make())).toBe('healthy');
    expect(status(make(' \n', 0, 5))).toBe('suspicious');
    expect(status(make(' \n', 1))).toBe('suspicious');
    expect(status(make(' \n', -1))).toBe('healthy');
    const zero = enc(new TextDecoder().decode(make()).replace(/\d{10} 00000 n/, '0000000000 00000 n'));
    expect(field(run(pdf, zero), 'Entry 1')?.val).toContain('offset 0');
    expect(status(zero)).toBe('healthy');
    const junk = enc(new TextDecoder().decode(make()).replace(/\d{10} 00000 n/, '00x0000009 00000 n'));
    expect(status(junk)).toBe('suspicious');
  });

  test('the startxref 0 of a linearized first section is not a mismatch', () => {
    const s = new TextDecoder().decode(make());
    const b = enc(s.replace('%PDF-1.4\n', '%PDF-1.4\n9 0 obj\n<< /Linearized 1 >>\nendobj\nstartxref\n0\n%%EOF\n'));
    const m = run(pdf, b);
    expect(m.fields.filter((f) => f.name === 'xref offset')[0]?.val).toBe('0 · placeholder, the last startxref counts');
    expect(status(make(' \n', 0, 0))).toBe('suspicious');
  });
});
