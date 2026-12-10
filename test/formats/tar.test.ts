import { describe, expect, test } from 'bun:test';
import { tar } from '../../src/formats/tar';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const enc = new TextEncoder();
/** Recomputes the checksum of the header at h. */
const fixSum = (b: Uint8Array, h: number) => {
  b.fill(0x20, h + 148, h + 156);
  let s = 0;
  for (let i = h; i < h + 512; i++) s += b[i]!;
  b.set(enc.encode(s.toString(8).padStart(6, '0') + '\0 '), h + 148);
};
/** Writes an octal size into a header and fixes its checksum. */
const setSize = (b: Uint8Array, h: number, size: number) => {
  b.set(enc.encode(size.toString(8).padStart(11, '0') + '\0'), h + 124);
  fixSum(b, h);
};

describe('tar', () => {
  test('sample: ustar entries, PAX header, end of archive', async () => {
    const b = await load('sample.tar');
    const m = run(tar, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Entry · docs/', 'Entry · ././@PaxHeader', 'Entry · docs/hello.txt', 'Entry · docs/link', 'End of archive']);
    const sums = m.fields.filter((f) => f.name === 'Header checksum');
    expect(sums).toHaveLength(4);
    for (const s of sums) expect(s.val).toEndWith('valid');
    expect(m.fields.filter((f) => f.name === 'Type flag').map((f) => f.val)).toEqual(['5 · directory', 'x · PAX extended header (next entry)', '0 · regular file', '2 · symbolic link']);
    expect(field(m, 'PAX record')?.val).toBe('comment=made for fileanatomy.com');
    expect(field(m, 'Mode')?.val).toBe('0755');
    expect(field(m, 'User name')?.val).toBe('anatomy');
    expect(field(m, 'Magic')?.val).toBe('ustar\\0');
    expect(field(m, 'File data')).toMatchObject({ o: 2048, n: 26 });
    expect(m.fields.filter((f) => f.name === 'Link name').map((f) => f.val)).toContain('hello.txt');
    expect(m.fields.filter((f) => f.name === 'End-of-archive block')).toHaveLength(2);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a changed header byte shows MISMATCH', async () => {
    const b = await load('sample.tar');
    b[300] ^= 1;
    expect(field(run(tar, b), 'Header checksum')?.val).toEndWith('MISMATCH');
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.tar');
    const en = run(tar, b);
    const tr = run(tar, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Kayıt · docs/');
    expect(tr.groups.at(-1)!.name).toBe('Arşiv sonu');
    expect(field(tr, 'Başlık sağlaması')?.val).toEndWith('doğru');
    expect(field(tr, 'Tür bayrağı')?.val).toBe('5 · dizin');
  });

  test('every truncation stays covered', async () => {
    const b = await load('sample.tar');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(tar, b.subarray(0, n)), n);
  });

  test('mutations do not throw', async () => {
    const b = await load('sample.tar');
    for (const c of mutations(b, 300)) expectCoverage(run(tar, c), c.length);
  });

  test('20 MB file entry parses quickly', async () => {
    const s = await load('sample.tar');
    const size = 20 << 20;
    const b = new Uint8Array(1536 + size + 1024);
    b.set(s.subarray(1536, 2048));
    setSize(b, 0, size);
    const t0 = performance.now();
    const m = run(tar, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
    expect(field(m, 'Header checksum')?.val).toEndWith('valid');
    expect(field(m, 'File data')?.n).toBe(size);
  });

  test('20 MB of headers and a huge declared size finish quickly', async () => {
    const s = await load('sample.tar');
    const b = new Uint8Array(20 << 20);
    for (let o = 0; o + 512 <= b.length; o += 512) b.set(s.subarray(0, 512), o);
    const t0 = performance.now();
    expectCoverage(run(tar, b), b.length);
    const h = s.slice(0, 2560);
    setSize(h, 1536, 8 ** 11 - 1);
    expectCoverage(run(tar, h), h.length);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  test('old GNU headers (ustar  \\0) keep user names and GNU fields', async () => {
    const s = await load('sample.tar');
    const b = s.slice(1536, 4096);
    b.set(enc.encode('ustar  \0'), 257);
    b.fill(0, 345, 512);
    fixSum(b, 0);
    const m = run(tar, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Magic')?.val).toBe('ustar ');
    expect(field(m, 'User name')?.val).toBe('anatomy');
    expect(field(m, 'GNU sparse fields')).toMatchObject({ o: 369, n: 143 });
    // the next entry is still POSIX, so only the first header must lack the POSIX-only fields
    expect(m.fields.filter((f) => f.o < 512 && (f.name === 'Prefix' || f.name.startsWith('Padding')))).toEqual([]);
    expect(field(m, 'Header checksum')?.val).toEndWith('valid');
  });

  test('a PAX size record overrides the octal size field', async () => {
    const b = await load('sample.tar');
    // replace the comment record with "size=26" and zero the size field of the next header
    b.fill(0, 1024, 1536);
    b.set(enc.encode('11 size=26\n'), 1024);
    setSize(b, 512, 11);
    setSize(b, 1536, 0);
    const m = run(tar, b);
    expectCoverage(m, b.length);
    expect(field(m, 'PAX record')?.val).toBe('size=26');
    expect(m.fields.filter((f) => f.name === 'Size')[2]?.val).toBe('0 byte · PAX size 26');
    expect(field(m, 'File data')).toMatchObject({ o: 2048, n: 26 });
    expect(m.groups.at(-1)!.name).toBe('End of archive');
  });

  test('a 20 MB GNU long name and 20 MB of tiny PAX records finish quickly', async () => {
    const s = await load('sample.tar');
    const size = 20 << 20;
    const long = new Uint8Array(512 + size);
    long.set(s.subarray(512, 1024));
    long[156] = 0x4c; // 'L'
    setSize(long, 0, size);
    long.fill(0x61, 512);
    const t0 = performance.now();
    const m = run(tar, long);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, long.length);
    expect(field(m, 'Long name')?.n).toBe(size);

    const pax = new Uint8Array(512 + size);
    pax.set(s.subarray(512, 1024));
    setSize(pax, 0, size);
    for (let o = 512; o + 2 <= pax.length; o += 2) (pax[o] = 0x32), (pax[o + 1] = 0x20);
    const t1 = performance.now();
    expectCoverage(run(tar, pax), pax.length);
    expect(performance.now() - t1).toBeLessThan(2000);
  });
});
