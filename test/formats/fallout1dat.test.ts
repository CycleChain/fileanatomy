import { describe, expect, test } from 'bun:test';
import { fallout1dat, fallout1datMatch } from '../../src/formats/fallout1dat';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** Fallout 1 LZSS blocks: a big-endian word, bit 15 set for raw bytes, else an LZSS stream (4096-byte ring of spaces, start 0xFEE). */
function unlzss(b: Uint8Array, size: number) {
  const ring = new Uint8Array(4096).fill(0x20);
  const out: number[] = [];
  let p = 0;
  let w = 0xfee;
  while (out.length < size && p + 2 <= b.length) {
    const word = (b[p]! << 8) | b[p + 1]!;
    const n = word & 0x7fff;
    const end = (p += 2) + n;
    if (!n) break;
    if (word & 0x8000) for (; p < end; p++) out.push(b[p]!);
    else
      for (let flags = 0, k = 8; p < end; k++) {
        if (k === 8) [flags, k] = [b[p++]!, 0];
        if (p >= end) break;
        if (flags & (1 << k)) out.push((ring[w++ & 4095] = b[p++]!));
        else {
          const [lo, hi] = [b[p++]!, b[p++]!];
          const o = lo | ((hi & 0xf0) << 4);
          for (let i = 0; i < (hi & 15) + 3; i++) out.push((ring[w++ & 4095] = ring[(o + i) & 4095]!));
        }
      }
  }
  return String.fromCharCode(...out);
}

describe('fallout1dat', () => {
  test('sample: header, directory names, two directory blocks, three plain files', async () => {
    const b = await load('fallout1dat/sample.dat');
    expect(b.length).toBe(194);
    expect(fallout1datMatch(b)).toBe(true);
    const m = run(fallout1dat, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Directory names', 'Directory .', 'Directory TEXT', 'File data']);
    expect(field(m, 'Directory count')?.val).toBe('2 directories');
    expect(field(m, 'Timestamp')?.val).toBe('2026-01-01 00:00:00 UTC');
    expect(m.fields.filter((f) => f.name === 'Directory name').map((f) => f.val)).toEqual(['.', 'TEXT']);
    expect(m.fields.filter((f) => f.name === 'File name').map((f) => f.val)).toEqual(['README.TXT', 'HELLO.TXT', 'NOTES.TXT']);
    expect(field(m, 'Attributes')?.val).toBe('0x20 (plain)');
    expect(field(m, 'Attributes')?.bits?.length).toBe(3);
    expect(field(m, 'Offset')?.val).toBe('0x86');
    expect(field(m, 'Original size')?.val).toBe('29 byte');
    const data = m.fields.filter((f) => m.groups[f.gi]!.name === 'File data');
    expect(data.map((f) => [f.name, f.o, f.n, f.val])).toEqual([
      ['README.TXT', 0x86, 29, 'File Anatomy sample archive.'],
      ['TEXT\\HELLO.TXT', 0xa3, 12, 'Hello, DAT!'],
      ['TEXT\\NOTES.TXT', 0xaf, 19, 'Three plain files.'],
    ]);
    const tr = run(fallout1dat, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(m.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[0]!.name).toBe('Başlık');
  });

  test('presets: an LZSS entry and an empty archive', async () => {
    const lz = await load('fallout1dat/presets/lzss.dat');
    expect(fallout1datMatch(lz)).toBe(true);
    const m = run(fallout1dat, lz);
    expectCoverage(m, lz.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Attributes')?.val).toBe('0x40 (LZSS compressed)');
    expect(field(m, 'Packed size')?.val).toBe('12 byte');
    const d = field(m, 'AB.TXT')!;
    expect([d.o, d.n, d.val]).toEqual([0x39, 12, 'LZSS, 12 → 11 byte']);
    expect(unlzss(lz.subarray(d.o, d.o + d.n), 11)).toBe('ABABABABxyz');
    const e = await load('fallout1dat/presets/empty.dat');
    expect(fallout1datMatch(e)).toBe(true);
    const me = run(fallout1dat, e);
    expectCoverage(me, e.length);
    expect(field(me, 'File count')?.val).toBe('0 files');
  });

  test('bytes no entry points to are mapped; a bad offset is flagged', async () => {
    const b = await load('fallout1dat/sample.dat');
    const extra = new Uint8Array(b.length + 5);
    extra.set(b);
    const m = run(fallout1dat, extra);
    expectCoverage(m, extra.length);
    expect(m.fields.at(-1)?.tail).toBe(true);
    const bad = b.slice();
    bad[0x38] = 0xff; // README.TXT offset 0xFF86: past the end
    const mb = run(fallout1dat, bad);
    expectCoverage(mb, bad.length);
    expect(field(mb, 'Offset')?.bad).toBe('eof');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('fallout1dat/sample.dat');
    const no = (i: number, v: number) => {
      const c = b.slice();
      c[i] = v;
      return fallout1datMatch(c);
    };
    expect(no(3, 0)).toBe(false); // zero directories
    expect(no(0x11, 0)).toBe(false); // control byte in a directory name
    expect(no(0x22, 0x11)).toBe(false); // directory entry size is not 16
    expect(no(0x35, 0x80)).toBe(false); // unknown attributes
    expect(fallout1datMatch(b.subarray(0, 12))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'fallout1dat') expect(fallout1datMatch(await load(f.sample))).toBe(false);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['sample.dat', 'presets/lzss.dat']) {
      const b = await load('fallout1dat/' + name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(fallout1dat, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(fallout1dat, c), c.length);
    }
  });
});
