import { describe, expect, test } from 'bun:test';
import { gzip } from '../../src/formats/gzip';
import { expectCoverage, expectGzipMembers, field, load, mutations, run } from '../helpers';

describe('gzip', () => {
  test('sample: header with all optional fields, stream and trailer', async () => {
    const b = await load('sample.txt.gz');
    const m = run(gzip, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Member header', 'Extra field (FEXTRA)', 'Member header', 'Compressed data', 'Member trailer']);
    expect(field(m, 'Compression method (CM)')?.val).toBe('8 · deflate');
    expect(field(m, 'Flags (FLG)')?.val).toBe('0x1E · FHCRC, FEXTRA, FNAME, FCOMMENT');
    expect(field(m, 'Modification time (MTIME)')?.val).toBe('2025-12-10 00:00:00 UTC');
    expect(field(m, 'Operating system (OS)')?.val).toBe('3 · Unix');
    expect(field(m, 'Subfield ID (SI1 SI2)')?.val).toBe('FA');
    expect(field(m, 'Original file name (FNAME)')?.val).toBe('anatomy.txt');
    expect(field(m, 'Comment (FCOMMENT)')?.val).toBe('made for fileanatomy.com');
    expect(field(m, 'Header CRC-16 (FHCRC)')?.val).toEndWith('valid');
    expect(field(m, 'DEFLATE stream')?.val).toBe('58 byte · first block: fixed Huffman, final');
    expect(field(m, 'CRC-32')?.val).toBe('0x2D37E57B · valid');
    expect(field(m, 'Uncompressed size (ISIZE)')?.val).toBe('228 byte · valid');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a broken header CRC shows MISMATCH', async () => {
    const b = await load('sample.txt.gz');
    b[25] ^= 1;
    expect(field(run(gzip, b), 'Header CRC-16 (FHCRC)')?.val).toEndWith('MISMATCH');
  });

  test('trailer CRC-32 and ISIZE are checked against the inflated data', async () => {
    const b = await load('sample.txt.gz');
    const crc = b.length - 8;
    const wrongCrc = b.slice();
    wrongCrc[crc] ^= 1;
    expect(field(run(gzip, wrongCrc), 'CRC-32')?.val).toBe('0x2D37E57A · MISMATCH');
    expect(field(run(gzip, wrongCrc), 'Uncompressed size (ISIZE)')?.val).toEndWith('valid');
    const wrongSize = b.slice();
    wrongSize[crc + 4] ^= 1;
    expect(field(run(gzip, wrongSize), 'Uncompressed size (ISIZE)')?.val).toBe('229 byte · MISMATCH');
    const damaged = b.slice();
    damaged[crc - 20] ^= 0xff;
    expect(field(run(gzip, damaged), 'CRC-32')?.val).toContain('MISMATCH');
    expect(field(run(gzip, damaged, 'tr'), 'CRC-32')?.val).toContain('UYUŞMUYOR');
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.txt.gz');
    const en = run(gzip, b);
    const tr = run(gzip, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Üye başlığı');
    expect(field(tr, 'Özgün dosya adı (FNAME)')?.val).toBe('anatomy.txt');
    expect(field(tr, 'Başlık CRC-16 (FHCRC)')?.val).toEndWith('doğru');
  });

  test('members, zero padding and damage are told apart with the fflate inflater', async () => {
    await expectGzipMembers(await load('sample.txt.gz'));
  });

  test('every truncation stays covered', async () => {
    const b = await load('sample.txt.gz');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(gzip, b.subarray(0, n)), n);
  });

  test('mutations do not throw', async () => {
    const b = await load('sample.txt.gz');
    for (const c of mutations(b, 300)) expectCoverage(run(gzip, c), c.length);
  });

  test('20 MB member parses quickly', async () => {
    const s = await load('sample.txt.gz');
    const b = new Uint8Array(20 << 20);
    b.set(s.subarray(0, 59));
    b.set(s.subarray(s.length - 8), b.length - 8);
    const t0 = performance.now();
    const m = run(gzip, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
    expect(field(m, 'DEFLATE stream')?.n).toBe(b.length - 67);
  });

  test('50 MB unterminated file name parses quickly', () => {
    const b = new Uint8Array(50 << 20).fill(0x41);
    b.set([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3]);
    const t0 = performance.now();
    const m = run(gzip, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
    expect(field(m, 'Original file name (FNAME)')?.n).toBe(b.length - 10);
  });
});
