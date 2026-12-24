import { describe, expect, test } from 'bun:test';
import { zipSync } from 'fflate';
import { archiveEntries } from '../../src/core/archive';
import { crc32js } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { gather } from '../../src/core/listing';
import { unpack } from '../../src/core/unpack';
import { listingOf } from '../../src/client/formats';
import { FORMATS, parse } from '../../src/formats';
import { zip } from '../../src/formats/zip';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const check = (b: Uint8Array) => diagnose(run(zip, b), b, translator('en'));

/** Little-endian bytes of n, `size` wide. */
const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => Number((BigInt(n) >> BigInt(8 * i)) & 255n));

const hex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)));
const put = (b: Uint8Array, o: number, bytes: number[]) => (b.set(bytes, o), b);
const FF4 = [255, 255, 255, 255];

// “hello hello hello hello” (23 bytes) as a.txt or stdin, written with ZIP64 local headers
/** Python 3.12 zipfile, open(…, force_zip64=True), stored, to a seekable file. */
const PY_SEEK = hex('504b03042d00000000000539a658e3513d8dffffffffffffffff05001400612e747874010010001700000000000000170000000000000068656c6c6f2068656c6c6f2068656c6c6f2068656c6c6f504b01022d032d00000000000539a658e3513d8d1700000017000000050000000000000000000000a40100000000612e747874504b05060000000001000100330000004e0000000000');
/** The same to an unseekable stream: bit 3, zero sizes in the ZIP64 record, an 8-byte-wide data descriptor. */
const PY_STREAM = hex('504b03042d00080000000539a65800000000ffffffffffffffff05001400612e747874010010000000000000000000000000000000000068656c6c6f2068656c6c6f2068656c6c6f2068656c6c6f504b0708e3513d8d17000000000000001700000000000000504b01022d032d00080000000539a658e3513d8d1700000017000000050000000000000000000000a40100000000612e747874504b0506000000000100010033000000660000000000');
/** Info-ZIP zip 3.0, `zip -q - - | cat`: stdin, deflate, to a pipe. */
const ZIP_PIPE = hex('504b03042d0008000800f67b935d00000000ffffffffffffffff010014002d0100100000000000000000000000000000000000cb48cdc9c957c8402701504b0708e3513d8d0a000000000000001700000000000000504b01021e032d0008000800f67b935de3513d8d0a00000017000000010000000000000001000000b011000000002d504b050600000000010001002f000000550000000000');

/** [name, size, value] of the fields of the groups whose name starts with `g`. */
const rows = (b: Uint8Array, g: string) => {
  const m = run(zip, b);
  return m.fields.filter((f) => m.groups[f.gi]!.name.startsWith(g)).map((f) => [f.name, f.n, f.val] as const);
};
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour!;

/** One stored entry whose central directory record has these 32-bit fields and this extra field. */
const entry = ({ us = 5, cs = 5, off = 0, dk = 0, xf = [] as number[] }) => {
  const data = new TextEncoder().encode('hello');
  const crc = le(crc32js(data, 0, 5), 4);
  const lfh = [0x50, 0x4b, 3, 4, 45, 0, ...le(0, 8), ...crc, ...le(5, 4), ...le(5, 4), 1, 0, 0, 0, 97, ...data];
  const cd = [0x50, 0x4b, 1, 2, 45, 3, 45, 0, ...le(0, 8), ...crc, ...le(cs, 4), ...le(us, 4), 1, 0, ...le(xf.length, 2), 0, 0, ...le(dk, 2), ...le(0, 6), ...le(off, 4), 97, ...xf];
  return new Uint8Array([...lfh, ...cd, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, ...le(cd.length, 4), ...le(lfh.length, 4), 0, 0]);
};

describe('zip', () => {
  test('a stored entry with a data descriptor is checked against the central directory CRC', () => {
    // as Python's zipfile writes to an unseekable stream: CRC and sizes are 0 in the local header
    const data = new TextEncoder().encode('x'.repeat(120));
    const crc = crc32js(data, 0, data.length);
    const name = [...new TextEncoder().encode('a.txt')];
    const head = [20, 0, 8, 0, 0, 0, 0, 0, 0, 0];
    const lfh = [0x50, 0x4b, 3, 4, ...head, ...le(0, 12), ...le(5, 2), 0, 0, ...name];
    const dd = [0x50, 0x4b, 7, 8, ...le(crc, 4), ...le(120, 4), ...le(120, 4)];
    const cd = [0x50, 0x4b, 1, 2, 20, 3, ...head, ...le(crc, 4), ...le(120, 4), ...le(120, 4), ...le(5, 2), ...le(0, 12), ...le(0, 4), ...name];
    const cdo = lfh.length + 120 + dd.length;
    const eocd = [0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, ...le(cd.length, 4), ...le(cdo, 4), 0, 0];
    const b = new Uint8Array([...lfh, ...data, ...dd, ...cd, ...eocd]);
    const m = run(zip, b);
    expectCoverage(m, b.length);
    expect(field(m, 'File data')?.val).toBe('120 byte · CRC valid');
    expect(check(b).status).toBe('healthy');
    b[lfh.length] ^= 1;
    expect(field(run(zip, b), 'File data')?.val).toBe('120 byte · CRC MISMATCH');
  });

  test('ZIP64 end records are mapped and their count and offset followed', () => {
    const z = zipSync({ 'a.txt': new TextEncoder().encode('hello') }, { level: 0 });
    const e = z.length - 22;
    const cs = z[e + 12]! | (z[e + 13]! << 8);
    const co = z[e + 16]! | (z[e + 17]! << 8);
    const rec = [0x50, 0x4b, 6, 6, ...le(44, 8), 45, 3, 45, 0, ...le(0, 8), ...le(1, 8), ...le(1, 8), ...le(cs, 8), ...le(co, 8)];
    const loc = [0x50, 0x4b, 6, 7, ...le(0, 4), ...le(e, 8), ...le(1, 4)];
    const eocd = [0x50, 0x4b, 5, 6, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, ...le(cs, 4), 0xff, 0xff, 0xff, 0xff, 0, 0];
    const b = new Uint8Array([...z.subarray(0, e), ...rec, ...loc, ...eocd]);
    const m = run(zip, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Local file · a.txt', 'Central directory · a.txt', 'ZIP64 end of central directory', 'ZIP64 end of central directory locator', 'End of central directory (EOCD)']);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(check(b).status).toBe('healthy');
    expect(run(zip, b, 'tr').groups.map((g) => g.name)).toContain('ZIP64 merkezi dizin sonu bulucusu');
  });

  test('tour: a streamed entry leaves its sizes to the central directory, an encrypted one cannot be checked', () => {
    const b = zipSync({ 'a.txt': new TextEncoder().encode('hello hello hello hello') });
    const cd = b.findIndex((_, i) => b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 1 && b[i + 3] === 2);
    const says = (lang: 'en' | 'tr' = 'en') => parse(b, lang).tour!.map((s) => s.say).join('\n');
    expect(says()).toContain('It repeats the name, method and sizes');
    b[6] = b[cd + 8] = 9;
    b.fill(0, 14, 26);
    expect(says()).toContain('flag bit 3 is set and its CRC-32 and sizes are not filled in');
    expect(says()).toContain('of data are encrypted (flag bit 0)');
    expect(says('tr')).toContain('veri şifreli');
  });

  test('ZIP64 local sizes from a seekable writer are read from the extra field', () => {
    const m = run(zip, PY_SEEK);
    expectCoverage(m, PY_SEEK.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    const f = rows(PY_SEEK, 'Local file');
    expect(f).toContainEqual(['Compressed size', 4, '0xFFFFFFFF · ZIP64: 23 byte']);
    expect(f.slice(f.findIndex((x) => x[0] === 'Extra field ID'))).toEqual([
      ['Extra field ID', 2, '0x0001 · ZIP64 extended information'],
      ['Extra field data size', 2, '16 byte'],
      ['ZIP64 uncompressed size', 8, '23 byte'],
      ['ZIP64 compressed size', 8, '23 byte'],
      ['File data', 23, '23 byte · CRC valid'],
    ]);
    expect(check(PY_SEEK).status).toBe('healthy');
    const at = (l: 'en' | 'tr') => tour(PY_SEEK, l).find((s) => s.o === 0)!;
    expect(at('en').say).toContain('in the ZIP64 record of the extra field at 0x23: uncompressed size 23 bytes, compressed size 23 bytes.');
    expect(at('tr').say).toContain('ek alanın 0x23 konumundaki ZIP64 kaydındadır: açık boyut 23 byte, sıkıştırılmış boyut 23 byte.');
    expect(tour(PY_SEEK).map((s) => [s.o, s.n])).toEqual(tour(PY_SEEK, 'tr').map((s) => [s.o, s.n]));
    // without the end records the local header alone is enough
    const cut = PY_SEEK.subarray(0, 0x4e);
    expectCoverage(run(zip, cut), cut.length);
    expect(field(run(zip, cut), 'File data')?.val).toBe('23 byte · CRC valid');
  });

  test('ZIP64 data descriptors are 8 bytes wide, with and without an end record', () => {
    for (const [b, n, val] of [[PY_STREAM, 23, '23 byte · CRC valid'], [ZIP_PIPE, 10, '10 byte']] as const) {
      const end = b.findIndex((_, i) => b[i] === 0x50 && b[i + 2] === 1 && b[i + 3] === 2);
      const twice = new Uint8Array([...b.subarray(0, end), ...b.subarray(0, end)]);
      for (const x of [b, b.subarray(0, end), twice]) {
        const m = run(zip, x);
        expectCoverage(m, x.length);
        expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
        expect(rows(x, 'Local file').find((f) => f[0] === 'File data')).toEqual(['File data', n, val]);
        const dd = [['Signature', 4, 'PK 07 08'], ['CRC-32', 4, '0x8D3D51E3'], ['Compressed size', 8, `${n} byte`], ['Uncompressed size', 8, '23 byte']];
        expect(rows(x, 'Data descriptor')).toEqual((x === twice ? [...dd, ...dd] : dd) as never);
      }
      expect(check(b).status).toBe('healthy');
    }
    const cut = PY_STREAM.subarray(0, 0x66);
    expect(tour(cut)[1]!.say).toContain('at 0x37, and ends at 0x4E, where a data descriptor (PK 07 08) gives 23 bytes as the compressed size.');
    expect(tour(cut, 'tr')[1]!.say).toContain('0x37 konumunda başlar ve 0x4E konumunda biter');
    // cut inside the data: nothing gives the length, and no descriptor is made up from the data
    const inside = run(zip, PY_STREAM.subarray(0, 0x4a));
    expect(inside.groups.map((g) => g.name)).toEqual(['Local file · a.txt', 'Unmapped region']);
    expect(inside.short).toBe(0x37);
  });

  test('the width of a data descriptor comes from its bytes, not from the ZIP64 record', () => {
    const dd = (at: number, bytes: number[]) => {
      // replaces the 24-byte descriptor and moves the directory offset in the EOCD
      const b = new Uint8Array([...PY_STREAM.subarray(0, 0x4e), ...bytes, ...PY_STREAM.subarray(0x66)]);
      put(b, b.length - 6, le(0x4e + bytes.length, 4));
      expectCoverage(run(zip, b), b.length);
      expect(run(zip, b).fields.some((f) => f.k === 'gap')).toBe(false);
      return rows(b, 'Data descriptor').map((f) => f[1]).slice(at);
    };
    const crc = [0xe3, 0x51, 0x3d, 0x8d];
    expect(dd(1, [0x50, 0x4b, 7, 8, ...crc, ...le(23, 4), ...le(23, 4)])).toEqual([4, 4, 4]);
    expect(dd(0, [...crc, ...le(23, 8), ...le(23, 8)])).toEqual([4, 8, 8]);
    expect(dd(0, [...crc, ...le(23, 4), ...le(23, 4)])).toEqual([4, 4, 4]);
    // sizes that fit neither width: the next PK signature decides
    expect(dd(1, [0x50, 0x4b, 7, 8, ...crc, ...le(99, 8), ...le(99, 8)])).toEqual([4, 8, 8]);
    expect(dd(1, [0x50, 0x4b, 7, 8, ...crc, ...le(99, 4), ...le(99, 4)])).toEqual([4, 4, 4]);
    // an empty file: zeros fit both widths
    const empty = PY_STREAM.slice(0, 0x37);
    for (const w of [4, 8]) {
      const b = new Uint8Array([...empty, 0x50, 0x4b, 7, 8, ...le(0, 4 + 2 * w), ...empty, 0x50, 0x4b, 7, 8, ...le(0, 4 + 2 * w)]);
      expectCoverage(run(zip, b), b.length);
      expect(rows(b, 'Data descriptor').map((f) => f[1])).toEqual([4, 4, w, w, 4, 4, w, w]);
    }
  });

  test('a central directory entry takes only its full fields from the ZIP64 record', () => {
    const only = entry({ off: 0xffffffff, xf: [1, 0, 8, 0, ...le(0, 8)] });
    const m = run(zip, only);
    expectCoverage(m, only.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(field(m, 'ZIP64 local header offset')).toMatchObject({ n: 8, val: '0x0' });
    expect(field(m, 'Local header offset')?.val).toBe('0xFFFFFFFF · ZIP64: 0x0');
    expect(field(m, 'File data')?.val).toBe('5 byte · CRC valid');
    expect(check(only).status).toBe('healthy');
    const say = (l: 'en' | 'tr') => tour(only, l)[2]!.say;
    expect(say('en')).toMatch(/Its local header is at 0x0\. .* at 0x53: local header offset 0x0\.$/);
    expect(say('tr')).toMatch(/Yerel başlığı 0x0 konumunda\. .* 0x53 konumundaki ZIP64 kaydındadır: yerel başlık ofseti 0x0\.$/);
    // every field, in the record's fixed order, after another record
    const all = entry({ us: 0xffffffff, cs: 0xffffffff, off: 0xffffffff, dk: 0xffff, xf: [0x55, 0x54, 5, 0, 3, 0, 0, 0, 0, 1, 0, 28, 0, ...le(5, 8), ...le(5, 8), ...le(0, 8), ...le(0, 4), 0, 0, 0] });
    expect(rows(all, 'Central').slice(-9)).toEqual([
      ['File name', 1, 'a'],
      ['Extra field record', 9, '0x5455 · extended timestamp · 5 byte'],
      ['Extra field ID', 2, '0x0001 · ZIP64 extended information'],
      ['Extra field data size', 2, '28 byte'],
      ['ZIP64 uncompressed size', 8, '5 byte'],
      ['ZIP64 compressed size', 8, '5 byte'],
      ['ZIP64 local header offset', 8, '0x0'],
      ['ZIP64 disk number start', 4, '0'],
      ['Rest of the extra field', 3, '3 byte'],
    ]);
    expect(field(run(zip, all), 'File data')?.val).toBe('5 byte · CRC valid');
  });

  test('lying ZIP64 records: too short, too long, too large, past the end', () => {
    const bad = (b: Uint8Array) => {
      const m = run(zip, b);
      expectCoverage(m, b.length);
      expectCoverage(run(zip, b, 'tr'), b.length);
      expect(() => [tour(b), tour(b, 'tr')]).not.toThrow();
      return m.fields.filter((f) => f.bad || f.cut).map((f) => [f.name, f.val, f.bad]);
    };
    // 4 bytes cannot hold the offset
    expect(bad(entry({ off: 0xffffffff, xf: [1, 0, 4, 0, 1, 2, 3, 4] }))).toEqual([['Extra field data size', '4 byte', 'value']]);
    // the record says it is longer than the extra field
    expect(bad(entry({ off: 0xffffffff, xf: [1, 0, 99, 0, ...le(0, 8)] }))).toEqual([['Extra field data size', '99 byte', 'value']]);
    expect(bad(entry({ xf: [0x55, 0x54, 0xff, 0xff] }))).toEqual([['Extra field record', '0x5455 · extended timestamp · 65535 byte', 'value']]);
    expect(bad(entry({ off: 0xffffffff, xf: [1, 0, 8, 0, ...FF4, ...FF4] }))).toEqual([['ZIP64 local header offset', '0xFFFFFFFFFFFFFFFF', 'eof']]);
    expect(tour(entry({ off: 0xffffffff, xf: [1, 0, 8, 0, ...FF4, ...FF4] })).at(-1)!.say).toContain('Its local header is at 0xFFFFFFFFFFFFFFFF.');
    // a compressed size past 2^53 runs to the end of the file
    const huge = entry({ cs: 0xffffffff, xf: [1, 0, 8, 0, ...FF4, ...FF4] });
    expect(bad(huge)).toEqual([['File data', '18446744073709551615 byte', undefined]]);
    const open = entry({ us: 0xffffffff, xf: [1, 0, 8, 0, ...FF4, ...FF4] });
    expect(bad(open)).toEqual([]);
    expect(rows(open, 'Central')).toContainEqual(['Uncompressed size', 4, '0xFFFFFFFF · ZIP64: 18446744073709551615 byte']);
    expect(tour(huge).map((s) => s.say).join()).toContain('18,446,744,073,709,551,615 bytes compressed');
    expect(tour(huge, 'tr').map((s) => s.say).join()).toContain('sıkıştırılmış 18.446.744.073.709.551.615 byte');
    // an extra field of nothing but tiny records is not listed without end
    const many = entry({ xf: Array.from({ length: 1000 }, () => [0x55, 0x54, 0, 0]).flat() });
    expect(bad(many)).toEqual([]);
    expect(rows(many, 'Central').filter((x) => x[0] === 'Extra field record').length).toBe(64);
  });

  test('a descriptor that ends the file gets its width from the end, with no ZIP64 record', () => {
    const data = [...new TextEncoder().encode('hello')];
    const crc = le(crc32js(new Uint8Array(data), 0, 5), 4);
    for (const w of [4, 8]) {
      const one = [0x50, 0x4b, 3, 4, 45, 0, 8, 0, 0, 0, ...le(0, 16), 1, 0, 0, 0, 97, ...data, 0x50, 0x4b, 7, 8, ...crc, ...le(5, w), ...le(5, w)];
      const b = new Uint8Array([...one, ...one]);
      const m = run(zip, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
      expect(rows(b, 'Data descriptor').slice(-2)).toEqual([['Compressed size', w, '5 byte'], ['Uncompressed size', w, '5 byte']]);
    }
  });

  test('entries that share one header or hide their end are read in time that follows the file size', () => {
    const soon = (b: Uint8Array) => {
      const t = performance.now();
      const m = run(zip, b);
      expect(performance.now() - t).toBeLessThan(2000);
      return m;
    };
    // 5,000 directory entries on one local header whose extra field is 65,534 zeros and a 1
    const lfh = new Uint8Array(31 + 65535);
    put(lfh, 0, [0x50, 0x4b, 3, 4]);
    put(lfh, 26, [1, 0, 0xff, 0xff, 97]);
    lfh[lfh.length - 1] = 1;
    const cd = [0x50, 0x4b, 1, 2, ...le(0, 24), 1, 0, ...le(0, 16), 97];
    const dir = new Uint8Array(cd.length * 5000);
    for (let i = 0; i < 5000; i++) dir.set(cd, i * cd.length);
    const shared = new Uint8Array([...lfh, ...dir, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le(5000, 2), ...le(5000, 2), ...le(dir.length, 4), ...le(lfh.length, 4), 0, 0]);
    expect(soon(shared).groups.filter((g) => g.name.startsWith('Local file')).length).toBe(1);
    // no end record: 5,000 streamed headers whose descriptor never comes
    const open = [0x50, 0x4b, 3, 4, 20, 0, 8, 0, 8, 0, ...le(0, 16), 1, 0, 0, 0, 97];
    const lost = new Uint8Array(open.length * 5000 + (1 << 20)).fill(0x50);
    for (let i = 0; i < 5000; i++) lost.set(open, i * open.length);
    soon(lost);
  });

  test('five thousand files with Unix times and owners stay under the field limit', () => {
    const xf = [0x55, 0x54, 5, 0, 3, 0, 0, 0, 0, 0x75, 0x78, 11, 0, 1, 4, 0, 0, 0, 0, 4, 0, 0, 0, 0];
    const lfh = [0x50, 0x4b, 3, 4, ...le(0, 22), 1, 0, xf.length, 0, 97, ...xf];
    const cd = (off: number) => [0x50, 0x4b, 1, 2, ...le(0, 24), 1, 0, xf.length, 0, ...le(0, 10), ...le(off, 4), 97, ...xf];
    const n = 5000;
    const all = Array.from({ length: n }, (_, i) => i);
    const dir = all.flatMap((i) => cd(i * lfh.length));
    const b = new Uint8Array([...all.flatMap(() => lfh), ...dir, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le(n, 2), ...le(n, 2), ...le(dir.length, 4), ...le(n * lfh.length, 4), 0, 0]);
    const m = parse(b);
    expect(m.full).toBeFalsy();
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('truncated and mutated ZIP64 archives are covered and never throw', () => {
    const all = entry({ us: 0xffffffff, cs: 0xffffffff, off: 0xffffffff, dk: 0xffff, xf: [1, 0, 28, 0, ...le(5, 8), ...le(5, 8), ...le(0, 8), ...le(0, 4)] });
    for (const b of [PY_SEEK, PY_STREAM, ZIP_PIPE, all]) {
      for (let n = 1; n < b.length; n++) {
        expectCoverage(run(zip, b.subarray(0, n)), n);
        if (n > 4) expect(parse(b.subarray(0, n), 'tr').err).toBe('');
      }
      for (const c of mutations(b, 2000)) expectCoverage(run(zip, c), c.length);
    }
  });

  /** A ZIP of `n` empty stored files named `name`, their directory first when `first`. */
  const many = (n: number, name = [97], { first = false, dirSize = 0, flags = 0 } = {}) => {
    const lfh = [0x50, 0x4b, 3, 4, 20, 0, ...le(flags, 2), ...le(0, 18), name.length, 0, 0, 0, ...name];
    const len = n * (46 + name.length);
    const lo = first ? 4 + len : 0;
    const cd = Array.from({ length: n }, (_, i) => [0x50, 0x4b, 1, 2, 20, 0, 20, 0, ...le(flags, 2), ...le(0, 18), name.length, 0, ...le(0, 12), ...le(lo + i * lfh.length, 4), ...name]).flat();
    const files = Array.from({ length: n }, () => lfh).flat();
    const body = first ? [0, 0, 0, 0, ...cd, ...files] : [...files, ...cd];
    return new Uint8Array([...body, 0x50, 0x4b, 5, 6, ...le(0, 4), ...le(n, 2), ...le(n, 2), ...le(len + dirSize, 4), ...le(first ? 4 : files.length, 4), 0, 0]);
  };

  test('past 5,000 entries the map is partial, not suspicious', () => {
    const b = many(5002);
    const m = parse(b);
    expectCoverage(m, b.length);
    const d = diagnose(m, b, translator('en'));
    expect([d.status, d.findings.map((f) => f.why)]).toEqual(['healthy', ['full']]);
    expect(m.err).toContain('5,000');
    expect(m.traits ?? []).toEqual([]);
    const rest = m.tour!.find((s) => s.say.startsWith('The other 4999 entries'))!;
    expect(rest.o + rest.n).toBe(b.length - 22);
    expect(diagnose(parse(many(5000)), many(5000), translator('en')).findings).toEqual([]);
    // without the end record the walk stops at the cap too, and the missing end stays an error
    const cut = b.subarray(0, 5002 * 31);
    expect(run(zip, cut)).toMatchObject({ full: true, short: cut.length });
  });

  test('a directory size that is not the length of its entries is reported', () => {
    const b = many(2, [97], { dirSize: -16 });
    const f = field(run(zip, b), 'Central directory size')!;
    expect(f).toMatchObject({ bad: 'value', val: '78 byte · the entries take 94 byte' });
    expect(check(b).status).toBe('suspicious');
    expect(tour(b).map((s) => s.say).join()).toContain('take 94 bytes, not the 78 bytes');
    expect(check(many(2)).findings).toEqual([]);
  });

  test('names that are not UTF-8 and lack its flag are CP437', () => {
    const b = many(1, [0x61, 0x91, 0x86]);
    expect(run(zip, b).fields.filter((f) => f.name === 'File name').map((f) => f.val)).toEqual(['aæå', 'aæå']);
    expect(archiveEntries('ZIP', b)![0]!.path).toBe('aæå');
    expect(tour(b).map((s) => s.say).join()).toContain('“aæå”');
    // valid UTF-8 without the flag stays UTF-8, and with the flag a bad name is not CP437
    expect(field(run(zip, many(1, [0xc3, 0xa9])), 'File name')?.val).toBe('é');
    expect(field(run(zip, many(1, [0x91], { flags: 0x800 })), 'File name')?.val).toBe('\ufffd');
  });

  test('a ZIP with its directory first (Mozilla) is recognised', () => {
    const b = many(1, [97], { first: true });
    const m = parse(b);
    expect(m.fmt).toBe('ZIP');
    expect(field(m, 'File name')?.o).toBe(4 + 46);
    expect(check(b).status).toBe('healthy');
  });

  // data in front of the archive: offsets that count from the start of the ZIP, and from the start of the file
  const LEAD = '#!/bin/sh\nexec java -jar "$0"\n';
  const cat = (...a: (Uint8Array | string)[]) => new Uint8Array(Buffer.concat(a.map((x) => Buffer.from(x as string))));
  const word = (b: Uint8Array, o: number, w: number) => Number(w === 8 ? new DataView(b.buffer, b.byteOffset).getBigUint64(o, true) : new DataView(b.buffer, b.byteOffset).getUint32(o, true));
  /** Adds `by` to every offset of the archive `z`, which has one central record after another at `dir`. */
  const moved = (z: Uint8Array, by: number) => {
    const b = z.slice();
    const e = b.length - 22;
    const wide = word(b, e - 20, 4) === 0x07064b50;
    const rec = wide ? word(b, e - 12, 8) : -1;
    const add = (o: number, w: number) => put(b, o, le(word(b, o, w) + by, w));
    let p = wide ? word(b, rec + 48, 8) : word(b, e + 16, 4);
    for (; word(b, p, 4) === 0x02014b50; p += 46 + b[p + 28]! + b[p + 30]! + b[p + 32]!) add(p + 42, 4);
    if (wide) add(rec + 48, 8), add(e - 12, 8);
    else add(e + 16, 4);
    return b;
  };
  /** Two files, one compressed; with ZIP64 end records when `wide`. */
  const two = (wide: boolean) => {
    const z = zipSync({ 'a.txt': [new TextEncoder().encode('hello'), { level: 0 }], 'b.txt': new TextEncoder().encode('b'.repeat(99)) });
    if (!wide) return z;
    const e = z.length - 22;
    const rec = [0x50, 0x4b, 6, 6, ...le(44, 8), 45, 3, 45, 0, ...le(0, 8), ...le(2, 8), ...le(2, 8), ...le(word(z, e + 12, 4), 8), ...le(word(z, e + 16, 4), 8)];
    return cat(z.subarray(0, e), new Uint8Array([...rec, 0x50, 0x4b, 6, 7, ...le(0, 4), ...le(e, 8), ...le(1, 4), 0x50, 0x4b, 5, 6, ...le(0, 4), ...FF4, ...FF4, ...FF4, 0, 0]));
  };

  for (const wide of [false, true]) for (const from of ['ZIP', 'file'])
    test(`a ${wide ? 'ZIP64' : 'ZIP'} behind a script, with offsets from the start of the ${from}`, () => {
      const z = two(wide);
      const b = cat(LEAD, from === 'ZIP' ? z : moved(z, LEAD.length));
      const m = parse(b);
      expect(m.fmt).toBe('ZIP');
      expectCoverage(m, b.length);
      expect(m.fields[0]).toMatchObject({ o: 0, n: LEAD.length, name: 'Data before the archive', val: `${LEAD.length} byte · a script: #!/bin/sh` });
      expect(m.fields.some((f) => f.bad || f.k === 'gap')).toBe(false);
      expect(diagnose(m, b, translator('en')).status).toBe('healthy');
      const want = archiveEntries('ZIP', z)!.map((e) => ({ ...e, o: e.o + LEAD.length, data: { ...e.data!, runs: e.data!.runs.map(([o, n]) => [o + LEAD.length, n]) } }));
      expect(want).toHaveLength(2);
      expect(archiveEntries('ZIP', b)).toEqual(want as never);
      const tr = parse(b, 'tr');
      expect([tr.fields.length, tr.tour!.map((s) => [s.o, s.n])]).toEqual([m.fields.length, m.tour!.map((s) => [s.o, s.n])]);
      const says = m.tour!.map((s) => s.say).join('\n');
      expect(says.includes(`off by ${LEAD.length} bytes`)).toBe(from === 'ZIP');
      expect(field(m, 'Local header offset')?.val).toBe(from === 'ZIP' ? '0x0 · 0x1E in this file' : '0x1E');
      expect(tr.fields[0]!.name).toBe('Arşivden önceki veri');
      // cut anywhere, the end record no longer ends the file; nothing throws
      for (let n = 0; n < b.length; n++) expect([n, parse(b.subarray(0, n)).fmt]).toEqual([n, 'Unknown']);
      for (const x of mutations(b, 300)) expectCoverage(run(zip, x), x.length), archiveEntries('ZIP', x);
    });

  test('what stands in front is named when it is plain', () => {
    const val = (lead: Uint8Array | string) => parse(cat(lead, two(false))).fields[0]!.val;
    expect(val(new Uint8Array(40))).toBe('40 byte · all zeros');
    expect(val('hello there\nmore')).toBe('16 byte · starts with the text: hello there');
    expect(val(new Uint8Array([1, 2, 200]))).toBe('3 byte');
    expect(val(many(1, [97]))).toEndWith(' · starts like another ZIP archive');
    // the files of the first archive are in no list, as in an archive cut right after a ZIP it holds
    expect(run(zip, cat(many(1, [97]), many(1, [98]))).fields[0]!.bad).toBe('warn');
  });

  test('false end records and directories do not make a file a ZIP', () => {
    const z = two(false);
    const e = z.length - 22;
    const no = (b: Uint8Array) => expect(parse(b).fmt).toBe('Unknown');
    no(cat(LEAD, z.subarray(e))); // no directory
    no(cat(LEAD, z, 'more')); // the record does not end the file
    no(cat(LEAD, z.subarray(0, 4).fill(0), z.subarray(4))); // no local header where the directory points
    no(cat('text PK\x05\x06', new Uint8Array(18)));
    // a comment that holds the signature: the record that leads to a directory wins
    const fake = [0x50, 0x4b, 5, 6, ...le(1, 4), ...le(1, 4), ...le(46, 4), ...le(0, 4), 0, 0];
    const b = cat(LEAD, two(false), new Uint8Array(fake));
    put(b, LEAD.length + e + 20, [22, 0]);
    expect(parse(b).fmt).toBe('ZIP');
    expect(archiveEntries('ZIP', b)!.map((x) => x.path)).toEqual(['a.txt', 'b.txt']);
  });

  test('a program that ends in a ZIP stays a program and lists the files of the ZIP', async () => {
    for (const file of ['pe/hello.exe', 'elf/exit42.elf', FORMATS.find((f) => f.key === 'macho')!.sample]) {
      const exe = await load(file);
      expect(archiveEntries(parse(exe).fmt, exe)).toBeNull();
      for (const z of [two(false), moved(two(false), exe.length)]) {
        const b = cat(exe, z);
        const m = parse(b);
        expect(m.fmt).toBe(parse(exe).fmt);
        expect(archiveEntries(m.fmt, b)!.map((x) => [x.path, x.size, x.o])).toEqual([['a.txt', 5, exe.length], ['b.txt', 99, exe.length + 40]]);
        expect(await listingOf(m.fmt, b)).toEqual(archiveEntries(m.fmt, b));
        expect(m.traits!.find((x) => x.kind === 'embedded')).toMatchObject({ name: 'ZIP', o: exe.length, n: z.length });
      }
    }
  });

  /** hello.exe with `z` behind it, `pad` zeros and a certificate table of 64 bytes that data directory 4 points to. */
  const signed = async (z: Uint8Array, { pad = -1, more = 0, comment = false } = {}) => {
    const exe = await load('pe/hello.exe');
    const o = exe.length + z.length + (pad < 0 ? (8 - ((exe.length + z.length) % 8)) % 8 : pad);
    const b = cat(exe, z, new Uint8Array(o - exe.length - z.length), new Uint8Array([...le(64, 4), 0, 2, 2, 0, ...Array(56).fill(0x55)]), new Uint8Array(more));
    const q = word(b, 60, 4);
    put(b, q + (b[q + 25] === 2 ? 136 : 120) + 32, [...le(o, 4), ...le(64, 4)]);
    if (comment) put(b, exe.length + z.length - 2, le(b.length - exe.length - z.length, 2));
    return { b, at: exe.length, cert: o };
  };

  test('a signed program: the ZIP ends at the certificate table, or holds it in its comment', async () => {
    for (const comment of [false, true]) for (const wide of [false, true]) {
      const { b, at, cert } = await signed(two(wide), { comment });
      const m = parse(b);
      expectCoverage(m, b.length);
      expect(m.fmt).toBe('PE / EXE');
      const list = archiveEntries(m.fmt, b)!;
      expect(list.map((x) => [x.path, x.size, x.o])).toEqual([['a.txt', 5, at], ['b.txt', 99, at + 40]]);
      expect(await listingOf(m.fmt, b)).toEqual(list);
      const r = await unpack(new Uint8Array(gather(b, list[1]!.data!)), list[1]!.data!, 'en');
      expect([new TextDecoder().decode(r.b), r.warn]).toEqual(['b'.repeat(99), '']);
      // the entries lie in the overlay, which ends where the certificate table starts
      const over = m.fields.find((f) => f.name === 'Overlay')!;
      expect([over.o <= at, over.o + over.n, over.tail]).toEqual([true, cert, true]);
      expect(field(m, 'dwLength')?.o).toBe(cert);
      expect(m.traits!.find((x) => x.kind === 'embedded')).toMatchObject({ name: 'ZIP', o: at });
      expect(m.traits!.find((x) => x.kind === 'installer')).toMatchObject({ name: 'Self-extracting archive', detail: 'ZIP', o: at });
    }
  });

  test('a signed program without a ZIP that ends at its certificate table lists nothing', async () => {
    const z = two(false);
    const none = async (x: Uint8Array, how?: Parameters<typeof signed>[1]) => expect(archiveEntries('PE / EXE', (await signed(x, how)).b)).toBeNull();
    await none(new Uint8Array(40));
    await none(z, { pad: 8 }); // more than aligns the table
    await none(cat(z, 'x')); // other bytes in between
    await none(z, { more: 8 }); // the table does not end the file
    await none(z.subarray(z.length - 22)); // an end record without its directory
    const { b, at } = await signed(z);
    for (const x of mutations(b.slice(at - 400), 200)) archiveEntries('PE / EXE', cat(b.subarray(0, at - 400), x));
    for (let n = 1; n < 400; n += 7) archiveEntries('PE / EXE', b.subarray(0, n));
  });

  test('a ZIP behind a cut Office file does not decide its kind', async () => {
    const docx = await load('docx/sample.docx');
    expect(parse(cat(docx.subarray(0, 200), docx)).fmt).toBe('ZIP');
  });
});
