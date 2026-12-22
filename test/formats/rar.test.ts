import { describe, expect, test } from 'bun:test';
import { rar, rarEntries, rarMatch } from '../../src/formats/rar';
import { archiveEntries } from '../../src/core/archive';
import { crc32js } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { gather } from '../../src/core/listing';
import { unpack } from '../../src/core/unpack';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('rar', () => {
  test('sample: RAR 5 signature, main header, file headers with data, end block', async () => {
    const b = await load('rar/sample.rar');
    expect(rarMatch(b)).toBe(true);
    const m = run(rar, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Signature', 'Main archive header', 'File header', 'File header', 'File header', 'End of archive']);
    expect(m.fields.filter((f) => f.name === 'Header CRC').every((f) => String(f.val).endsWith('valid'))).toBe(true);
    expect(field(m, 'Compression')?.val).toBe('v0, store, dict 128 KB');
    expect(field(m, 'Attributes')?.val).toBe('0x41ED · 040755');
    expect(m.fields.filter((f) => f.name === 'File data').map((f) => f.n)).toEqual([22, 25]);
  });

  test('contents: folders, names and sizes', async () => {
    const b = await load('rar/sample.rar');
    expect(archiveEntries('RAR', b)).toEqual(rarEntries(b));
    expect(rarEntries(b).map((e) => [e.path, e.size, e.dir])).toEqual([
      ['docs', 0, true],
      ['docs/notes.md', 22, false],
      ['hello.txt', 25, false],
    ]);
  });

  test('a bad header CRC and a RAR 4 archive', async () => {
    const b = (await load('rar/sample.rar')).slice();
    b[35] ^= 1;
    expect(run(rar, b).fields.filter((f) => f.name === 'Header CRC')[1]?.val).toMatch(/mismatch$/);
    // RAR 4: marker, main header (0x73), one stored file header (0x74), end (0x7b)
    const name = new TextEncoder().encode('a.txt');
    const fh = new Uint8Array(32 + name.length);
    const dv = new DataView(fh.buffer);
    fh[2] = 0x74;
    dv.setUint16(3, 0x8000, true);
    dv.setUint16(5, fh.length, true);
    dv.setUint32(7, 2, true);
    dv.setUint32(11, 2, true);
    fh[25] = 0x30;
    dv.setUint16(26, name.length, true);
    fh.set(name, 32);
    const r4 = new Uint8Array([...new TextEncoder().encode('Rar!'), 0x1a, 0x07, 0x00, 0, 0, 0x73, 0, 0, 13, 0, 0, 0, 0, 0, 0, 0, ...fh, 0x68, 0x69, 0, 0, 0x7b, 0, 0x40, 7, 0]);
    expect(rarMatch(r4)).toBe(true);
    const m = run(rar, r4);
    expectCoverage(m, r4.length);
    expect(field(m, 'Name')?.val).toBe('a.txt');
    expect(rarEntries(r4).map((e) => [e.path, e.size])).toEqual([['a.txt', 2]]);
  });

  test('matcher: RAR only', async () => {
    for (const f of FORMATS) if (f.key !== 'rar') expect(rarMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('rar/sample.rar');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(rar, b.subarray(0, n)), n);
    for (const c of mutations(b, 500)) {
      expectCoverage(run(rar, c), c.length);
      rarEntries(c);
    }
  });

  test('RAR 4: a header CRC that fails is damage; after encrypted headers nothing is read', async () => {
    const b = await load('rar/presets/rar4.rar');
    const check = (x: Uint8Array) => diagnose(parse(x), x, translator('en'));
    expect(check(b).status).toBe('healthy');
    const c = b.slice();
    c[96] ^= 1;
    expect(check(c)).toMatchObject({ status: 'broken', findings: [{ why: 'chk' }] });
    const main = [0, 0, 0x73, 0x80, 0, 13, 0, 0, 0, 0, 0, 0, 0];
    const sum = crc32js(new Uint8Array(main), 2, 13);
    main[0] = sum & 255;
    main[1] = (sum >> 8) & 255;
    const enc = new Uint8Array([...new TextEncoder().encode('Rar!'), 0x1a, 0x07, 0x00, ...main, ...Array.from({ length: 90 }, (_, i) => (i * 73 + 41) & 255)]);
    const m = run(rar, enc);
    expectCoverage(m, enc.length);
    expect(check(enc).status).toBe('healthy');
    expect(field(m, 'Unread data')).toMatchObject({ o: 20, n: 90 });
    expect(rarEntries(enc)).toEqual([]);
  });

  /** A RAR 4 block: header fields after the 7 common bytes, then data; the CRC is right. */
  const block4 = (type: number, flags: number, rest: number[], data: number[] = []) => {
    const h = [0, 0, type, flags & 255, flags >> 8, 7 + rest.length, 0, ...rest];
    const c = crc32js(new Uint8Array(h), 2, h.length);
    return [c & 255, (c >> 8) & 255, ...h.slice(2), ...data];
  };
  const le = (x: number) => [x & 255, (x >> 8) & 255, (x >> 16) & 255, (x >>> 24) & 255];
  const file4 = (name: number[], ver: number, flags = 0, high: number[] = []) => block4(0x74, 0x8000 | flags, [...le(5), ...le(5), 3, ...le(0), ...le(0), ver, 0x30, name.length, 0, ...le(0), ...high, ...name], [1, 2, 3, 4, 5]);
  const rar4 = (...blocks: number[][]) => new Uint8Array([...new TextEncoder().encode('Rar!'), 0x1a, 0x07, 0, ...block4(0x73, 0, [0, 0, 0, 0, 0, 0]), ...blocks.flat()]);
  const ascii = (s: string) => [...new TextEncoder().encode(s)];
  const status = (x: Uint8Array) => diagnose(parse(x), x, translator('en'));

  test('RAR 4 without an end block: a warning when every file needs a version before 2.9, else an error', () => {
    const old = rar4(file4(ascii('a.txt'), 20), file4(ascii('b.txt'), 15));
    expect(status(old)).toMatchObject({ status: 'suspicious', findings: [{ level: 'warn', why: 'cut' }] });
    expect(parse(old).tour!.at(-1)!.say).toContain('before RAR 3.0');
    expect(status(rar4(file4(ascii('a.txt'), 29))).status).toBe('broken');
    expect(status(rar4(file4(ascii('a.txt'), 20), file4(ascii('b.txt'), 29))).status).toBe('broken');
    expect(status(rar4()).status).toBe('broken');
    for (const n of [1, 3, 20, 43]) expect([n, status(old.subarray(0, old.length - n)).status]).toEqual([n, 'broken']);
    expect(status(rar4(file4(ascii('a.txt'), 29), block4(0x7b, 0x4000, []))).status).toBe('healthy');
  });

  test('RAR 4 Unicode names are decoded from the part after the zero byte', () => {
    const uni = [0x95, 0x5c, 0x2e, 0x74, 0x78, 0x74, 0, 0x68, 0xaa, 0x68, 0x88, 0x2e, 0, 0x74, 0, 0x78, 0, 0x80, 0x74, 0];
    const b = rar4(file4(uni, 29, 0x200), block4(0x7b, 0x4000, []));
    expect(rarEntries(b)[0]!.path).toBe('\u8868.txt');
    expect(field(run(rar, b), 'Name')?.val).toBe('\u8868.txt');
    // the other codes: a plain byte, a byte with the high byte, a copied run, a run with a correction
    const all = [...ascii('dir\\abcdef'), 0, 0x04, 0b11_00_01_11, 2, 0x78, 0x31, 0x81, 1];
    expect(rarEntries(rar4(file4(all, 29, 0x200)))[0]!.path).toBe('dir/x\u0431\u0464\u0465\u0466');
    // no zero byte: the name is UTF-8; a cut encoding keeps what was read and does not throw
    expect(rarEntries(rar4(file4([...new TextEncoder().encode('ç.txt')], 29, 0x200)))[0]!.path).toBe('ç.txt');
    expect(rarEntries(rar4(file4(uni.slice(0, 11), 29, 0x200)))[0]!.path).toBe('\u8868');
    expect(rarEntries(rar4(file4(uni.slice(0, 7), 29, 0x200)))).toHaveLength(1);
  });

  test('RAR 4 large files: the high 32 bits count in both sizes', () => {
    const b = rar4(file4(ascii('A.TXT'), 29, 0x100, [...le(0), ...le(1)]), block4(0x7b, 0x4000, []));
    expect(rarEntries(b).map((e) => [e.path, e.size])).toEqual([['A.TXT', 4294967301]]);
    const m = run(rar, b);
    expect(field(m, 'Unpacked size')?.val).toBe('4294967301 byte');
    expect(field(m, 'Packed size')?.val).toBe('5 byte');
    expect(status(b).status).toBe('healthy');
  });

  test('RAR 5 algorithm version 1: five bits of dictionary size and a fraction', () => {
    const h = [...[2, 0], 0, 0, 0, 0x81, 0x83, 0x07, 1, 1, 0x61];
    const body = [h.length, ...h];
    const c = crc32js(new Uint8Array(body), 0, body.length);
    const b = new Uint8Array([...ascii('Rar!'), 0x1a, 0x07, 1, 0, ...le(c), ...body]);
    const m = parse(b);
    expect(field(m, 'Compression')?.val).toBe('v1, normal, dict 9175040 KB');
    expect(m.tour!.map((x) => x.say).join()).toContain('dictionary 9,175,040 KB');
  });

  test('RAR 5 data whose only checksum is BLAKE2sp opens with a note that it was not checked', async () => {
    /** A stored file "a" of 5 bytes with this extra area; `crc` adds the CRC-32 of the data. */
    const file5 = (extra: number[], crc = false) => {
      const h = [2, 3, extra.length, 5, crc ? 4 : 0, 5, 0, ...(crc ? le(crc32js(new Uint8Array(ascii('hello')), 0, 5)) : []), 0, 1, 1, 0x61, ...extra];
      const body = [h.length, ...h];
      return new Uint8Array([...ascii('Rar!'), 0x1a, 0x07, 1, 0, ...le(crc32js(new Uint8Array(body), 0, body.length)), ...body, ...ascii('hello')]);
    };
    const warn = async (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
      const d = rarEntries(b)[0]!.data!;
      const r = await unpack(new Uint8Array(gather(b, d)), d, lang);
      expect(new TextDecoder().decode(r.b)).toBe('hello');
      return r.warn;
    };
    const hash = [34, 2, 0, ...Array(32).fill(7)];
    expect(await warn(file5(hash))).toBe('The archive has a BLAKE2sp checksum for this data, which this page did not check.');
    expect(await warn(file5(hash), 'tr')).toContain('BLAKE2sp sağlaması var');
    expect(await warn(file5([3, 3, 0, 0, ...hash]))).toContain('BLAKE2sp'); // after a time record
    expect(await warn(file5([3, 3, 0, 0]))).toBe('');
    expect(await warn(file5(hash, true))).toBe('');
  });
});
