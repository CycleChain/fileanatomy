import { describe, expect, test } from 'bun:test';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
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

/** A header with a valid checksum; `magic` is POSIX, old GNU or V7 (none), `set` changes bytes before the sum. */
const head = (name: string, size = 0, tf = '0', magic: 'posix' | 'gnu' | 'v7' = 'posix', set?: (h: Uint8Array) => void) => {
  const h = new Uint8Array(512);
  h.set(enc.encode(name));
  h[156] = tf.charCodeAt(0);
  if (magic !== 'v7') h.set(enc.encode(magic === 'gnu' ? 'ustar  \0' : 'ustar\x0000'), 257);
  h.set(enc.encode(size.toString(8).padStart(11, '0') + '\0'), 124);
  set?.(h);
  fixSum(h, 0);
  return h;
};
const Z = new Uint8Array(512);
const block = (s: string) => {
  const b = new Uint8Array(Math.ceil(s.length / 512) * 512);
  b.set(enc.encode(s));
  return b;
};
const cat = (...a: Uint8Array[]) => new Uint8Array(Buffer.concat(a));
const entries = (b: Uint8Array) => {
  const m = parse(b);
  expectCoverage(m, b.length);
  return m.groups.map((g) => g.name).filter((n) => n.startsWith('Entry · ')).map((n) => n.slice(8));
};
const listed = (b: Uint8Array) => archiveEntries('tar', b)!.map((e) => [e.path, e.size]);
const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));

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

  test('old GNU sparse files: the map blocks after the header are skipped before the data', () => {
    const real = (h: Uint8Array) => {
      h[482] = 1;
      h.set(enc.encode('00000010000\0'), 483);
    };
    const more = new Uint8Array(512);
    more[504] = 1;
    const b = cat(head('s', 512, 'S', 'gnu', real), more, Z, new Uint8Array(512).fill(7), head('b'), Z, Z);
    const m = parse(b);
    expect(entries(b)).toEqual(['s', 'b']);
    expect(m.fields.filter((f) => f.name === 'GNU sparse map extension').map((f) => f.o)).toEqual([512, 1024]);
    expect(field(m, 'File data')).toMatchObject({ o: 1536, n: 512 });
    expect(verdict(b).status).toBe('healthy');
    expect(listed(b)).toEqual([['s', 4096], ['b', 0]]);
    const s = m.tour!.map((x) => x.say).join('\n');
    expect(s).toContain('0x0 + 512 + 2 × 512 + 1 × 512 = 0x800');
    expect(s).toContain('2 blocks');
    // the chain never leaves the file
    more.fill(1);
    expectCoverage(run(tar, cat(head('s', 512, 'S', 'gnu', real), more)), 1024);
  });

  test('header-only types carry no data whatever their size field says', () => {
    const b = cat(head('a', 5, '1'), head('d', 5, '5'), head('b'), Z, Z);
    expect(entries(b)).toEqual(['a', 'd', 'b']);
    expect(listed(b)).toEqual([['a', 0], ['d', -1], ['b', 0]]);
  });

  test('a long name survives the metadata entries between it and its file; the last one wins', () => {
    const L = (s: string, tf: string) => [head('././@LongLink', s.length, tf, 'gnu'), block(s)];
    const x = (rec: string) => [head('pax', rec.length, 'x'), block(rec)];
    const a = cat(...L('one', 'L'), ...L('two', 'L'), ...L('to', 'K'), ...x('13 mtime=123\n'), head('bar', 0, '2'), head('next'), Z, Z);
    expect(entries(a).slice(-2)).toEqual(['two', 'next']);
    expect(listed(a).map((e) => e[0])).toEqual(['two', 'next']);
    const p = cat(...x('10 path=a\n'), ...x('10 path=b\n'), ...L('to', 'K'), head('bar', 0, '2'), head('next'), Z, Z);
    expect(entries(p).slice(-2)).toEqual(['b', 'next']);
    expect(listed(p).map((e) => e[0])).toEqual(['b', 'next']);
  });

  test('a pax size record moves the next header in the Contents tree too', () => {
    const b = cat(head('pax', 12, 'x'), block('12 size=600\n'), head('a'), new Uint8Array(1024).fill(65), head('b', 3), block('abc'), Z, Z);
    expect(listed(b)).toEqual([['a', 600], ['b', 3]]);
  });

  test('a walk that stops at a damaged header before the end blocks is not healthy', () => {
    const bad = head('b');
    bad[0] = 1;
    bad[258] = 1;
    expect(verdict(cat(head('a'), bad, head('c'), Z, Z)).status).toBe('broken');
    // after one zero block GNU tar stops, so what follows is only extra data
    expect(verdict(cat(head('a'), Z, new Uint8Array(512).fill(7))).status).toBe('healthy');
  });

  test('missing end blocks are a warning when every entry is whole, an error when one is not', () => {
    const file = cat(head('a', 5), block('hello'));
    for (const b of [file, cat(file, Z), head('a')]) expect(verdict(b)).toMatchObject({ status: 'suspicious', findings: [{ why: 'cut', level: 'warn' }] });
    for (const b of [file.subarray(0, 600), cat(file, Z).subarray(0, 1100), cat(file, head('pax', 0, 'x')), file.subarray(0, 512)]) expect(verdict(b).status).toBe('broken');
  });

  test('a V7 header is told by its checksum, also inside gzip', async () => {
    const h = head('small.txt', 5, '\0', 'v7');
    const sum = [...h.subarray(148, 154)].map((c) => String.fromCharCode(c)).join('').replace(/^0+/, '');
    h.set(enc.encode(sum.padStart(6) + '\0 '), 148);
    const b = cat(h, block('hello'), Z, Z);
    expect(parse(b).fmt).toBe('tar');
    expect(verdict(b).status).toBe('healthy');
    const { gzipSync } = await import('fflate');
    expect(archiveEntries('gzip', gzipSync(b))!.map((e) => e.path)).toEqual(['small.txt']);
    b[0] ^= 1;
    expect(parse(b).fmt).not.toBe('tar');
    expect(parse(new Uint8Array(1024)).fmt).not.toBe('tar');
    // bytes whose signed sum is 0 beside a checksum field without a number: 8 spaces are 256, so two 0x80 cancel them
    const chance = new Uint8Array(1024);
    chance[300] = chance[301] = 0x80;
    expect(parse(chance).fmt).not.toBe('tar');
    expect(entries(cat(head('a'), Z, chance.subarray(0, 512)))).toEqual(['a']);
  });

  test('the old sum of signed bytes is valid', () => {
    const h = head('a');
    h[1] = 0xe4;
    h.fill(0x20, 148, 156);
    h.set(enc.encode((h.reduce((s, x) => s + (x > 127 ? x - 256 : x), 0)).toString(8).padStart(6, '0') + '\0 '), 148);
    const b = cat(h, Z, Z);
    expect(field(run(tar, b), 'Header checksum')?.val).toEndWith('valid (signed sum)');
    expect(verdict(b).status).toBe('healthy');
  });

  test('base-256 numbers are two’s complement', () => {
    const b = cat(head('a', 0, '0', 'gnu', (h) => h.set([...new Array(9).fill(255), 0xfe, 0xae, 0x80], 136)), head('b', 0, '0', 'gnu', (h) => h.fill(255, 124, 136)), head('c'), Z, Z);
    expect(field(run(tar, b), 'Modification time')?.val).toBe('1969-12-31 00:00:00 UTC');
    expect(entries(b)).toEqual(['a', 'b', 'c']);
    // far outside what a date can hold
    expectCoverage(run(tar, head('a', 0, '0', 'gnu', (h) => h.set([0xc0], 136))), 512);
  });
});
