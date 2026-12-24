import { describe, expect, test } from 'bun:test';
import { sevenZip, sevenZipEntries, sevenZipMatch } from '../../src/formats/sevenzip';
import { archiveEntries } from '../../src/core/archive';
import { FORMATS } from '../../src/formats';
import { crc32 } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * i)) % 256);
/** A 7z NUMBER, written in 9 bytes. */
const N = (v: number) => [0xff, ...le(v, 8)];
/** A 7z of these packed bytes and this header, with both CRCs right. */
function seven(packed: number[], header: number[]) {
  const start = [...le(packed.length, 8), ...le(header.length, 8), ...le(crc32(Uint8Array.from(header), 0, header.length), 4)];
  return Uint8Array.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4, ...le(crc32(Uint8Array.from(start), 0, 20), 4), ...start, ...packed, ...header]);
}
/** The same archive with its header stored as a packed stream, `depth` times over. */
function encode(packed: number[], header: number[], depth: number) {
  for (; depth; depth--) {
    const sum = le(crc32(Uint8Array.from(header), 0, header.length), 4);
    const next = [0x17, 6, ...N(packed.length), 1, 9, ...N(header.length), 0, 7, 11, 1, 0, 1, 1, 0, 12, ...N(header.length), 10, 1, ...sum, 0, 0];
    packed = [...packed, ...header];
    header = next;
  }
  return seven(packed, header);
}
const name = (s: string) => [...s].flatMap((c) => [c.charCodeAt(0), 0]).concat(0, 0);
const status = (b: Uint8Array) => diagnose(parse(b), b, translator('en')).status;
const last = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour!.at(-1)!.say;

describe('7z', () => {
  test('sample: signature header, packed stream, plain header', async () => {
    const b = await load('sevenzip/sample.7z');
    expect(sevenZipMatch(b)).toBe(true);
    const m = run(sevenZip, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Format version')?.val).toBe('0.4');
    expect(field(m, 'Start header CRC')?.val).toMatch(/valid$/);
    expect(field(m, 'Next header CRC')?.val).toMatch(/valid$/);
    expect(field(m, 'Folder 0')?.val).toBe('LZMA2 (dict 4 KB)');
    expect(field(m, 'File sizes')?.val).toBe('21, 25');
    expect(field(m, 'Names')?.val).toBe('docs, docs/notes.md, hello.txt');
  });

  test('contents: folders, names and sizes', async () => {
    const b = await load('sevenzip/sample.7z');
    expect(archiveEntries('7-Zip', b)).toEqual(sevenZipEntries(b));
    expect(sevenZipEntries(b).map((e) => [e.path, e.size, e.dir])).toEqual([
      ['docs', 0, true],
      ['docs/notes.md', 21, false],
      ['hello.txt', 25, false],
    ]);
  });

  test('a corrupt header CRC and an encoded header', async () => {
    const b = (await load('sevenzip/sample.7z')).slice();
    b[100] ^= 1;
    expect(field(run(sevenZip, b), 'Next header CRC')?.val).toMatch(/mismatch$/);
    b[82] = 0x17;
    expect(sevenZipEntries(b)).toEqual([]);
    expectCoverage(run(sevenZip, b), b.length);
  });

  test('an encoded header is unpacked and its files listed, while the fields stay those of the file', async () => {
    const b = await load('sevenzip/presets/encoded.7z');
    // names and sizes as 7z l -slt gives them
    expect(sevenZipEntries(b).map((e) => [e.path, e.size, e.o, e.dir])).toEqual([['alpha.txt', 68], ['bravo.txt', 68], ['charlie.txt', 70], ['delta.txt', 68], ['echo.txt', 67], ['foxtrot.txt', 70], ['golf.txt', 67], ['hotel.txt', 68]].map((x) => [...x, 0x9a, false]));
    const m = parse(b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.k === 'dat').map((f) => [f.o, f.n, f.name, f.val])).toEqual([[0x20, 122, 'Packed data', '122 byte'], [0x9a, 180, 'Packed header', '180 byte → 350 byte · CRC-32 valid']]);
    expect(field(m, 'Packed header')!.desc).toContain('it lists 8 entries: alpha.txt, bravo.txt');
    expect(status(b)).toBe('healthy');
  });

  test('damage to a packed header, a wrong CRC-32 of it and a stream outside the file mark the archive broken', async () => {
    const b = await load('sevenzip/presets/encoded.7z');
    const hit = b.slice();
    hit[0x9a + 90]! ^= 0x10;
    expect(sevenZipEntries(hit)).toEqual([]);
    expect(status(hit)).toBe('broken');
    expect(last(hit)).toMatch(/the stream is damaged/);
    const head = [1, 5, 1, 0x11, 5, 0, ...name('a'), 0, 0];
    const bad = encode([], head, 1);
    bad[34]! ^= 1; // the file count is not what the CRC-32 covers
    expect(sevenZipEntries(bad)).toEqual([]);
    expect(field(parse(bad), 'Packed header')!.val).toBe('12 byte → 12 byte · CRC-32 MISMATCH');
    expect(status(bad)).toBe('broken');
    expect(last(bad, 'tr')).toContain('akış bozuk');
    const out = seven([], [0x17, 6, ...N(500), 1, 9, 9, 0, 7, 11, 1, 0, 1, 1, 0, 12, 9, 0, 0]);
    expect(sevenZipEntries(out)).toEqual([]);
    expect(status(out)).toBe('broken');
  });

  test('an encrypted header is said as such, and is not damage', async () => {
    const b = await load('sevenzip/presets/encrypted.7z');
    expect(sevenZipEntries(b)).toEqual([]);
    expect(field(parse(b), 'Packed header')!.val).toBe('112 byte → 106 byte · encrypted with AES-256');
    expect(field(parse(b, 'tr'), 'Paketli başlık')!.val).toBe('112 byte → 106 byte · AES-256 ile şifreli');
    expect(status(b)).toBe('healthy');
  });

  test('an encoded header in an encoded header is followed a few times', () => {
    const head = [1, 5, 1, 0x0e, 1, 0x80, 0x0f, 1, 0x80, 0x11, 5, 0, ...name('a'), 0, 0];
    for (const [depth, n] of [[1, 1], [2, 1], [4, 1], [5, 0]] as const) {
      const b = encode([], head, depth);
      expect(sevenZipEntries(b).map((e) => [e.path, e.dir, e.no])).toEqual(n ? [['a', false, 'empty']] : []);
      expect(parse(b, 'tr').tour!.length).toBe(parse(b).tour!.length);
    }
    expect(last(encode([], head, 5))).toContain('this page stops here');
    expect(last(encode([], [9, 9, 9], 1))).toContain('still not a header this page can follow');
  });

  test('a header behind BCJ2 is unpacked too; one packed with a method that loads later is named', () => {
    const head = [1, 5, 1, 0x0e, 1, 0x80, 0x0f, 1, 0x80, 0x11, 5, 0, ...name('a'), 0, 0];
    // four stored streams: the header, no calls, no jumps, and a range coder that never decides anything
    const folder = [1, 0x14, 3, 3, 1, 0x1b, 4, 1, 0, 1, 2, 3];
    const b = seven([...head, 0, 0, 0, 0, 0], [0x17, 6, 0, 4, 9, head.length, 0, 0, 5, 0, 7, 11, 1, 0, ...folder, 12, head.length, 10, 1, ...le(crc32(Uint8Array.from(head), 0, head.length), 4), 0, 0]);
    expect(sevenZipEntries(b).map((e) => e.path)).toEqual(['a']);
    expect(field(parse(b), 'Packed header')).toMatchObject({ o: 32, n: head.length + 5, val: `${head.length + 5} byte → ${head.length} byte · CRC-32 valid` });
    expect(status(b)).toBe('healthy');
    const bz = seven([1, 2, 3], [0x17, 6, 0, 1, 9, 3, 0, 7, 11, 1, 0, 1, 3, 4, 2, 2, 12, 9, 0, 0]);
    expect(last(bz)).toContain('does not unpack a header packed with BZip2');
    expect(field(parse(bz), 'Packed header')!.val).toContain('not unpacked');
  });

  test('folders whose bind pairs lead nowhere, in a circle or twice to one coder are not opened', () => {
    const file = [0, 5, 1, 0x11, 5, 0, ...name('a'), 0, 0];
    const two = (...pairs: number[]) => seven([1, 2, 3], [1, 4, 6, 0, 1, 9, 3, 0, 7, 11, 1, 0, 2, 1, 4, 1, 3, ...pairs, 12, 3, 3, 0, ...file]);
    expect(sevenZipEntries(two(0, 1))[0]).toMatchObject({ data: { coders: [['03', []], ['04', []]] } });
    for (const pair of [[0, 0], [1, 1], [9, 1], [0, 9]]) expect(sevenZipEntries(two(...pair))[0]).toMatchObject({ no: 'x86 BCJ + Delta' });
  });

  test('a property that comes twice ends the header, as a tiny archive could repeat it a million times', () => {
    // 20,000 folders with a CRC-32 each, then a CRC property that needs no bytes, over and over
    const n = 20_000;
    const some = Array<number>(n).fill(1);
    const b = encode([], [1, 4, 6, 0, 0, 0, 7, 11, ...N(n), 0, ...some.flatMap(() => [1, 1, 0]), 12, ...some, 10, 1, ...some.flatMap(() => [1, 1, 1, 1]), 0, 8, ...Array.from({ length: 100_000 }, () => [10, 1]).flat(), 0, 0, 0], 1);
    const t = performance.now();
    expect(sevenZipEntries(b)).toEqual([]);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(last(b)).toContain('still not a header this page can follow');
  });

  test('BCJ2 is explained once, without a search through all the folders before', () => {
    const n = 100_000;
    const b = seven([], [1, 4, 7, 11, ...N(n), 0, ...Array(n).fill([1, 0x14, 3, 3, 1, 0x1b, 4, 1, 0, 1, 2, 3]).flat(), 12, ...Array(n).fill(1), 0, 0, 0]);
    const t = performance.now();
    const m = parse(b);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(m.fields.filter((f) => f.desc?.includes('BCJ2 unpacks from four streams')).map((f) => f.name)).toEqual(['Folder 0']);
  });

  test('one folder per file: thousands of folders are all read', () => {
    const n = 3000;
    const some = Array<number>(n).fill(1);
    const names = Array.from({ length: n }, (_, i) => name('f' + i)).flat();
    const b = encode(Array(n).fill(0x61), [1, 4, 6, 0, ...N(n), 9, ...some, 0, 7, 11, ...N(n), 0, ...some.flatMap(() => [1, 1, 0]), 12, ...some, 0, 0, 5, ...N(n), 0x11, ...N(names.length + 1), 0, ...names, 0, 0], 1);
    const es = sevenZipEntries(b);
    expect(es.length).toBe(n);
    expect([es.at(-1)!.path, es.at(-1)!.size, es.at(-1)!.data!.runs]).toEqual(['f2999', 1, [[32 + 2999, 1]]]);
  });

  test('a folder with no file does not shift the sizes of the others', () => {
    // folder sizes 3 and 2; SubStreamsInfo gives the first no file and leaves the sizes out
    const b = seven([...'xyzhi'].map((c) => c.charCodeAt(0)), [1, 4, 6, 0, 2, 9, 3, 2, 0, 7, 11, 2, 0, 1, 1, 0, 1, 1, 0, 12, 3, 2, 0, 8, 13, 0, 1, 0, 0, 5, 1, 0x11, 5, 0, ...name('a'), 0, 0]);
    expect(sevenZipEntries(b).map((e) => [e.path, e.size, e.data!.runs])).toEqual([['a', 2, [[35, 2]]]]);
  });

  test('a small file that says it holds a huge or endless header is refused without the memory for it', () => {
    const t0 = performance.now();
    const many = [1, 5, ...N(400_000), ...Array(20_000).fill([0x14, 2, 1, 0]).flat(), 0, 0]; // times for all files, over and over
    const folders = [1, 4, 7, 11, ...N(1000), 0, ...Array(1000).fill([1, 1, 0]).flat(), 12, ...Array(1000).fill(1), 0, ...Array(20_000).fill([8, 0]).flat(), 0, 0];
    for (const h of [many, folders, [1, 5, ...N(2 ** 50), 0, 0], [1, 4, 7, 11, ...N(2 ** 50), 0, 0, 0, 0]]) for (const b of [seven([], h), encode([], h, 1)]) {
      expect(sevenZipEntries(b)).toEqual([]);
      expectCoverage(parse(b), b.length);
    }
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  test('matcher: 7z only', async () => {
    for (const f of FORMATS) if (f.key !== 'sevenzip') expect(sevenZipMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('sevenzip/sample.7z');
    for (const x of [b, await load('sevenzip/presets/encoded.7z'), await load('sevenzip/presets/bcj2.7z')]) {
      for (let n = 0; n <= x.length; n++) expectCoverage(run(sevenZip, x.subarray(0, n)), n);
      for (const c of mutations(x, 500)) {
        expectCoverage(run(sevenZip, c), c.length);
        sevenZipEntries(c);
      }
    }
  });
});
