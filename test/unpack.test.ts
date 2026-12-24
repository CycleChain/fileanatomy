// Files inside archives: the bytes that open against what other tools take out, and entries that lie.
import { expect, test } from 'bun:test';
import { gzipSync, unzipSync, zipSync, zlibSync } from 'fflate';
import { archiveEntries } from '../src/core/archive';
import { crc32 } from '../src/core/bytes';
import { gather, held } from '../src/core/listing';
import type { ArchiveEntry, EntryData } from '../src/core/listing';
import { PPMD_MEM_MAX } from '../src/core/ppmd';
import { unpack } from '../src/core/unpack';
import { archiveTree } from '../src/view/render';
import { parse } from '../src/formats';

const load = async (p: string) => new Uint8Array(await Bun.file('samples/' + p).arrayBuffer());
const text = (s: string) => new TextEncoder().encode(s);
const open = (b: Uint8Array, e: ArchiveEntry) => unpack(new Uint8Array(gather(b, e.data!)), e.data!, 'en');
const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * i)) % 256);

/** Size and CRC-32 of each file as Python (tarfile, gzip, zlib), 7-Zip (deb, ISO, MSI, RAR, 7z), llvm-ar and the macOS UDF driver take it out. */
const REF: Record<string, Record<string, [size: number, crc: string]>> = {
  'tar/sample.tar': { 'docs/hello.txt': [26, '54cbec00'] },
  'tar/presets/gnu.tar': { 'docs/a-file-name-longer-than-the-one-hundred-bytes-that-the-ustar-name-field-can-hold-on-its-own-so-it-needs-an-extension.txt': [11, 'd170206b'] },
  'tar/presets/pax.tar': { 'docs/a-file-name-longer-than-the-one-hundred-bytes-that-the-ustar-name-field-can-hold-on-its-own-so-it-needs-an-extension.txt': [11, 'd170206b'] },
  'gzip/sample.txt.gz': { 'anatomy.txt': [228, '2d37e57b'] },
  'gzip/presets/multimember.gz': { 'a.txt': [27, 'e57d56bd'] },
  'gzip/presets/noname.gz': { '': [324, '0a47e189'] },
  'xz/sample.txt.xz': { '': [148, '6526bf4f'] },
  'xz/presets/blocks.xz': { '': [224, 'ca3d4380'] },
  'xz/presets/archive.tar.xz': { 'notes/hello.txt': [36, 'baa4561a'], 'notes/list.csv': [35, '69b417d1'] },
  'deb/presets/xz.deb': { 'control.tar.xz': [256, '6d69e039'], 'data.tar.xz': [208, '32ee5b43'] },
  'deb/sample.deb': { 'control.tar.gz': [310, '03579fd0'], 'data.tar.gz': [264, '78fc9c89'] },
  'ar/sample.a': { 'greet.o': [936, '506bafe6'], 'add.o': [520, 'e1dd9b9e'], 'a_member_with_a_long_name.o': [544, 'ffe0dd79'] },
  'ar/presets/macos.a': { 'greet.o': [904, '1b63e23f'], 'add.o': [512, 'e1375448'], 'a_member_with_a_long_name.o': [512, 'c9747e55'] },
  'ar/presets/windows.lib': { 'greet.obj': [579, 'fae82b9b'], 'add.obj': [328, '326ec77d'], 'a_member_with_a_long_name.obj': [348, '7f583751'] },
  'iso/presets/eltorito.iso': { 'BOOT.IMG': [2048, 'f1e8ba9e'], 'HELLO.TXT': [25, '4c01e32a'], 'DOCS/NOTES.MD': [23, 'b6f91316'] },
  'msi/presets/big-stream.msi': { '!_StringData': [62, '521ad59a'], '!_StringPool': [32, '05345f04'], Readme: [4352, '9650bdeb'], '[5]SummaryInformation': [296, '7a759241'] },
  'rar/sample.rar': { 'hello.txt': [25, '4c01e32a'], 'docs/notes.md': [22, '5ff9c93a'] },
  'rar/presets/rar4.rar': { 'hello.txt': [25, '4c01e32a'], 'docs/notes.md': [33, 'e732e987'] },
  'sevenzip/sample.7z': { 'docs/notes.md': [21, '6224a1ce'], 'hello.txt': [25, '4c01e32a'] },
  'sevenzip/presets/encoded.7z': { 'alpha.txt': [68, '95af1e9b'], 'echo.txt': [67, '97875723'], 'hotel.txt': [68, 'ccd207d0'] },
  'sevenzip/presets/empty.7z': { 'docs/notes.md': [7, 'cd351bd0'] },
  'sevenzip/presets/copy.7z': { 'hello.txt': [132, '61e34da5'] },
  'sevenzip/presets/bcj2.7z': { 'code.bin': [1481, 'a95c24b1'] },
  'udf/sample.udf': { 'hello.txt': [25, 'a84b1321'], 'docs/notes.md': [994, '28f64ce8'], 'docs/güneş.txt': [49, 'a15d7051'] },
  'udf/presets/metadata.udf': { 'hello.txt': [25, 'a84b1321'], 'docs/notes.md': [994, '28f64ce8'] },
  'udf/presets/v102.iso': { 'report.txt': [994, '28f64ce8'], 'holes.bin': [1636, 'b8e749e8'] },
  'mca/presets/compression.mca': { 'chunk 0, 0.nbt': [221, 'e7e69642'], 'chunk 1, 0.nbt': [221, '379f29ee'], 'chunk 2, 0.nbt': [221, '9c64ef5b'] },
};
for (const [file, want] of Object.entries(REF))
  test(`${file}: the files open as other tools unpack them`, async () => {
    const b = await load(file);
    const es = archiveEntries(parse(b).fmt, b)!;
    for (const [path, [size, crc]] of Object.entries(want)) {
      const r = await open(b, es.find((e) => e.path === path)!);
      expect([path, r.b.length, crc32(r.b, 0, r.b.length).toString(16).padStart(8, '0'), r.warn]).toEqual([path, size, crc, '']);
    }
  });

for (const file of ['zip/sample.zip', 'zip/presets/zip64.zip', 'zip/presets/streamed.zip', 'zip/presets/utf8.zip', 'docx/sample.docx', 'apk/sample.apk'])
  test(`${file}: the files open as fflate unpacks them`, async () => {
    const b = await load(file);
    const files = archiveEntries(parse(b).fmt, b)!.filter((e) => !e.dir);
    const got = await Promise.all(files.map(async (e) => [e.path, await open(b, e)] as const));
    expect(got.every(([, r]) => r.warn === '')).toBe(true);
    expect(Object.fromEntries(got.map(([p, r]) => [p, Buffer.from(r.b).toString('hex')]))).toEqual(Object.fromEntries(Object.entries(unzipSync(b)).filter(([p]) => !p.endsWith('/')).map(([p, d]) => [p, Buffer.from(d).toString('hex')])));
  });

test('a file of a gzip-compressed tar is cut out of the inflated tar', async () => {
  const tar = await load('tar/sample.tar');
  const z = gzipSync(tar);
  const e = archiveEntries('gzip', z)!.find((x) => x.path === 'docs/hello.txt')!;
  expect(crc32((await open(z, e)).b, 0, 26).toString(16)).toBe('54cbec00');
});

test('the first files of a .tar.gz over 64 MB open, with a note that the CRC-32 at its end was not compared', async () => {
  const tar = await load('tar/sample.tar');
  const z = gzipSync(Buffer.concat([tar, Buffer.alloc(64 * 1024 * 1024)]));
  const e = archiveEntries('gzip', z)!.find((x) => x.path === 'docs/hello.txt')!;
  const r = await open(z, e);
  expect([crc32(r.b, 0, 26).toString(16), r.warn]).toEqual(['54cbec00', 'The archive has a CRC-32 checksum for this data, which this page did not check.']);
  // a member that ended before the limit was compared
  const two = Buffer.concat([gzipSync(tar.subarray(0, 4096)), z]);
  expect((await open(two, archiveEntries('gzip', two)!.find((x) => x.path === 'docs/hello.txt')!)).warn).toBe('');
});

test('a file of an .xz over 64 MB says that the check of its block was not compared', async () => {
  // the stream and block header of the sample, then stored LZMA2 chunks of 64 KB: a tar, and zeros past the limit
  const head = (await load('xz/sample.txt.xz')).subarray(0, 32);
  const data = new Uint8Array(1030 * 65536);
  data.set(await load('tar/sample.tar'));
  const b = new Uint8Array(32 + 1030 * 65539);
  b.set(head);
  for (let i = 0; i < 1030; i++) {
    b.set([i ? 2 : 1, 0xff, 0xff], 32 + i * 65539);
    b.set(data.subarray(i * 65536, (i + 1) * 65536), 35 + i * 65539);
  }
  const e = archiveEntries('XZ', b)!.find((x) => x.path === 'docs/hello.txt')!;
  const r = await open(b, e);
  expect([crc32(r.b, 0, 26).toString(16), r.warn]).toEqual(['54cbec00', 'The archive has a CRC-64 checksum for this data, which this page did not check.']);
});

test('an .xz whose second stream lost its signature does not open as if it were whole', async () => {
  const b = await load('xz/presets/blocks.xz');
  const second = Buffer.from(b).lastIndexOf(Buffer.from('fd377a585a00', 'hex'));
  expect(second).toBeGreaterThan(0);
  b[second]! ^= 1;
  const r = await open(b, archiveEntries('XZ', b)![0]!);
  expect(r.b.length).toBeLessThan(224);
  expect(r.warn).toStartWith('The compressed data is damaged or cut short');
});

test('what cannot be opened says why', async () => {
  const no = async (file: string) => {
    const b = await load(file);
    return Object.fromEntries(archiveEntries(parse(b).fmt, b)!.filter((e) => !e.dir && !e.data).map((e) => [e.path, e.no]));
  };
  expect(await no('zip/presets/encrypted.zip')).toEqual({ 'hello.txt': 'encrypted' });
  expect(await no('sevenzip/presets/empty.7z')).toEqual({ 'docs/empty.txt': 'empty' });
  expect(await no('mca/presets/compression.mca')).toEqual({ 'chunk 3, 0.nbt': 'LZ4', 'chunk 4, 0.nbt': 'custom', 'chunk 5, 0.nbt': 'external' });
  expect(await no('tar/sample.tar')).toEqual({ 'docs/link': 'empty' });
});

/** A ZIP of one file, with `edit` applied to its central record. */
function zip(data: Uint8Array, edit: (set: (o: number, v: number, n: number) => void) => void) {
  const b = zipSync({ a: data });
  const c = b.findIndex((_, i) => b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 1 && b[i + 3] === 2);
  edit((o, v, n) => b.set(le(v, n), c + o));
  return { b, e: archiveEntries('ZIP', b)![0]! };
}

test('an entry whose data runs past the end of the file is not opened', () => {
  expect(zip(text('hello'), (set) => set(20, 5000, 4)).e.no).toBe('cut');
  expect(zip(text('hello'), (set) => set(42, 0x7fffffff, 4)).e.no).toBe('cut');
  expect(zip(text('hello'), (set) => set(10, 97, 2)).e.no).toBe('WavPack');
  expect(zip(text('hello'), (set) => set(10, 1234, 2)).e.no).toBe('#1234');
});

test('a wrong size or CRC-32 still opens, with a note', async () => {
  const size = zip(text('hello'), (set) => set(24, 6, 4));
  expect(await open(size.b, size.e)).toEqual({ b: text('hello'), warn: 'The archive says 6 byte, but 5 byte came out.' });
  const crc = zip(text('hello'), (set) => set(16, 1, 4));
  expect(await open(crc.b, crc.e)).toEqual({ b: text('hello'), warn: 'Its CRC-32 does not match the one the archive has, so the data is damaged.' });
});

test('damaged compressed data opens as far as it goes, or not at all', async () => {
  let v = 1;
  const d = new Uint8Array(200_000).map(() => (v = (v * 48271) % 0x7fffffff) >> 27);
  const { b, e } = zip(d, () => {});
  const [o, n] = e.data!.runs[0]!;
  b.fill(0xff, o + (n >> 1), o + n);
  const r = await open(b, e);
  expect(r.warn).toStartWith('The compressed data is damaged');
  expect(r.b.length).toBeGreaterThan(20_000);
  // what comes out before the damage is right
  expect(r.b.subarray(0, 20_000)).toEqual(d.subarray(0, 20_000));
  b.fill(0xff, o, o + n);
  await expect(open(b, e)).rejects.toThrow('nothing could be unpacked');
  const z = zlibSync(d);
  z[z.length - 1]! ^= 1;
  expect((await unpack(z, { codec: 'zlib', runs: [[0, z.length]], size: -1 }, 'en')).warn).toStartWith('Its Adler-32');
});

test('a file that unpacks to more than 64 MB is refused, whatever size it claims', async () => {
  const bomb = new Uint8Array(65 << 20);
  expect(zip(bomb, () => {}).e.no).toBe('big');
  const lie = zip(bomb, (set) => set(24, 10, 4));
  await expect(open(lie.b, lie.e)).rejects.toThrow('more than 64 MB');
  const z = gzipSync(bomb);
  expect(archiveEntries('gzip', z)!.map((e) => e.no)).toEqual(['big']);
  await expect(unpack(z, { codec: 'gzip', runs: [[0, z.length]], size: -1 }, 'en')).rejects.toThrow('more than 64 MB');
});

test('ranges that overlap cannot ask for more memory than the archive could hold', () => {
  const b = new Uint8Array(1 << 20);
  expect(held(b, 'stored', Array.from({ length: 65 }, () => [0, 1 << 20]), 65 << 20).no).toBe('big');
  expect(held(b, 'stored', [[-1, 2 ** 40]], 2 ** 40).no).toBe('big');
  expect(held(b, 'stored', [[1 << 19, (1 << 19) + 1]], 1).no).toBe('cut');
});

test('holes read as zeros and are not sent', async () => {
  const x: EntryData = { codec: 'stored', runs: [[1, 2], [-1, 3], [0, 1]], size: 6 };
  const sent = new Uint8Array(gather(new Uint8Array([7, 8, 9]), x));
  expect([...sent]).toEqual([8, 9, 7]);
  expect([...(await unpack(sent, x, 'en')).b]).toEqual([8, 9, 0, 0, 0, 7]);
});

test('each of 5,000 rows opens its own file', async () => {
  const b = zipSync(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`d${i % 7}/f${i}`, text(`file ${i}`)])), { level: 0 });
  const es = archiveEntries('ZIP', b)!;
  const rows = [...archiveTree(es, 'en').matchAll(/data-e=(\d+) cw-action="viewer#enter" aria-label="Open ([^"]+)"/g)];
  expect(rows.length).toBe(5000);
  for (const [, i, path] of rows) expect(new TextDecoder().decode((await open(b, es[+i!]!)).b)).toBe('file ' + path!.split('/f')[1]);
});

test('a row has an Open button or the reason; a file without a name takes the archive\'s', () => {
  const e = (path: string, x: object): ArchiveEntry => ({ path, size: 1, o: 0, dir: false, ...x });
  const data = { runs: [[0, 1]], codec: 'stored', size: 1 };
  const en = archiveTree([e('', { data }), e('x"<b', { data }), e('c', { no: 'LZMA2' }), e('d', { no: '#7' }), e('e', { no: 'encrypted' })], 'en', 'level.dat.gz');
  expect(en).toContain('aria-label="Open level.dat"');
  expect(en).toContain('aria-label="Open x&quot;&lt;b"');
  expect(en).toContain('compressed with LZMA2');
  expect(en).toContain('compression method 7');
  expect(en).toContain('>encrypted<');
  // a small file far into a solid archive has the same reason as a large one
  expect(archiveTree([e('f', { no: 'big' })], 'en')).toContain('needs more than 64 MB unpacked');
  expect(archiveTree([e('add.obj', { data })], 'en', 'x.lib')).toContain('1 executable<');
  expect(archiveTree([e('cube.obj', { data })], 'en', 'x.zip')).toContain('1 3D model<');
  const trk = archiveTree([e('a', { data }), e('c', { no: 'LZMA2' })], 'tr');
  expect(trk).toContain('>Aç</button>');
  expect(trk).toContain('LZMA2 sıkıştırması');
});

/** One 512-byte tar header with its checksum, then the data in whole blocks. */
function member(name: string, data: Uint8Array | string, type = '0', edit: (h: Uint8Array) => void = () => {}, size?: number) {
  const d = typeof data === 'string' ? text(data) : data;
  const h = new Uint8Array(512 + Math.ceil(d.length / 512) * 512);
  const put = (o: number, s: string) => h.set(text(s), o);
  put(0, name);
  put(124, (size ?? d.length).toString(8).padStart(11, '0'));
  put(156, type);
  put(257, 'ustar\x0000');
  edit(h);
  put(148, ' '.repeat(8));
  put(148, h.subarray(0, 512).reduce((a, c) => a + c, 0).toString(8).padStart(6, '0') + '\0');
  h.set(d, 512);
  return h;
}
const join = (...p: Uint8Array[]) => new Uint8Array(Buffer.concat(p));
const files = async (fmt: string, b: Uint8Array) => {
  const out: [string, string | undefined][] = [];
  for (const e of archiveEntries(fmt, b)!) out.push([e.path, e.data ? new TextDecoder().decode((await open(b, e)).b) : e.no]);
  return out;
};
const END = new Uint8Array(1024);

test('a pax value may hold zero bytes and line feeds, and the last record of a key counts', async () => {
  // POSIX pax: "%d %s=%s\n", the number counts the whole record
  const xattr = '40 SCHILY.xattr.security.capability=\x01\0\n\n';
  const pax = xattr + '26 comment=x\n9 path=evil\n\n' + '10 path=a\n' + '14 path=b.txt\n' + '10 size=5\n';
  const b = join(member('p', pax, 'x'), member('short', 'hello', '0', () => {}, 0), member('after', 'next'), END);
  expect(await files('tar', b)).toEqual([['b.txt', 'hello'], ['after', 'next']]);
});

test('an old GNU header has times where ustar has the prefix', async () => {
  const b = join(member('a.txt', 'hello', '0', (h) => h.set(text('ustar  \x00'), 257) ?? h.set(text('14700000000'), 345)), END);
  expect(await files('tar', b)).toEqual([['a.txt', 'hello']]);
});

test('data after the last tar entry is not listed as files', async () => {
  expect(await files('tar', join(member('a.txt', 'hello'), new Uint8Array(2048).fill(0x41)))).toEqual([['a.txt', 'hello']]);
});

test('a file in a cut tar.gz that came out whole is not called partial', async () => {
  let v = 1;
  const z = gzipSync(join(member('a.txt', 'hello'), member('b', new Uint8Array(50_000).map(() => (v = (v * 48271) % 0x7fffffff) >> 16)), END));
  const b = z.slice(0, z.length >> 1);
  const r = await open(b, archiveEntries('gzip', b)![0]!);
  expect(r).toEqual({ b: text('hello'), warn: 'The gzip stream it is in is damaged or cut short after it, so its CRC-32 could not be checked.' });
});

test('the name in a gzip header is ISO 8859-1', async () => {
  // RFC 1952 2.3.1: FNAME is flag bit 3, right after the 10 fixed bytes
  const z = gzipSync(text('x'), { mtime: 0 });
  const b = join(z.subarray(0, 3), new Uint8Array([8]), z.subarray(4, 10), new Uint8Array([0x6e, 0x61, 0xef, 0x76, 0x65, 0]), z.subarray(10));
  expect(await files('gzip', b)).toEqual([['naïve', 'x']]);
});

test('an end record inside the comment of a ZIP is not taken for the real one', async () => {
  const z = zipSync({ a: text('hello') });
  const fake = [0x50, 0x4b, 5, 6, ...new Array(18).fill(0)];
  for (const tail of [[], [0x20, 0x20]]) {
    const b = join(z, new Uint8Array([...fake, ...tail]));
    b.set(le(22 + tail.length, 2), z.length - 2);
    expect(await files('ZIP', b)).toEqual([['a', 'hello']]);
    expect(parse(b).fields.some((f) => f.o === z.length - 22 && f.n === 4)).toBe(true);
  }
});

test('an entry said to be empty that has data opens, with a note', async () => {
  const { b, e } = zip(text('hello'), (set) => set(24, 0, 4));
  expect(await open(b, e)).toEqual({ b: text('hello'), warn: 'The archive says 0 byte, but 5 byte came out.' });
});

test('7z: a chain of coders is undone in the order of its bind pairs, and one this page cannot undo is named', async () => {
  const sz = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
  // made with 7z -mhc=off from two texts: Delta, BCJ and LZMA
  const chain = sz('N3q8ryccAASnsdzZFwAAAAAAAAB2AAAAAAAAAB4M+7MAN5ua1MdRMYwNsSJxCMn8kMpGDq0AAAEEBgABCRcABwsBAAMjAwEBBV0AEAAABAMDAQMhAwEBAQACAQwgICAACA0CCRAKAd4W7zDeBSvPAAAFAhkPAAAAAAAAAAAAAAAAAAAAERkAYQAuAHQAeAB0AAAAYgAuAHQAeAB0AAAAFQoBACCApIEggKSBAAA=');
  expect(await files('7-Zip', chain)).toEqual([['a.txt', 'one one one one\n'], ['b.txt', 'two two two two\n']]);
  expect(archiveEntries('7-Zip', chain)![1]!.data).toMatchObject({ codec: 'lzma', part: [16, 16], full: 32, coders: [['030101', [0x5d, 0, 16, 0, 0]], ['03030103', []], ['03', [1]]] });
  // each made with 7z from the same texts
  const made = {
    bzip2: 'N3q8ryccAARhRrpkNgAAAAAAAABWAAAAAAAAAHOBp3JCWmg5MUFZJlNZ2FyJHAAAC9GAABBAAAIBhIAgADEMAFU1GF/JVkNMrJU04XckU4UJDYXIkcABBAYAAQk2AAcLAQABAwQCAgwgAAgNAgkQCgHeFu8w3gUrzwAABQIZBAAAAAARGQBhAC4AdAB4AHQAAABiAC4AdAB4AHQAAAAVCgEAIICkgSCApIEAAA==',
    bcj2: 'N3q8ryccAAQfbjFTIQAAAAAAAACGAAAAAAAAABqSUOEAN5uIzn4OMryEDmxyI4wCgMAAAAAAAAAAAAAAAAAAAAABBAYABAkSBQUFAAcLAQAEIwMBAQVdABAAACMDAQEFXQAQAAAjAwEBBV0AEAAAFAMDARsEAQUABAEDAgIGAQAMAAAgIAAIDQIJEAoB3hbvMN4FK88AAAUCGQMAAAARGQBhAC4AdAB4AHQAAABiAC4AdAB4AHQAAAAVCgEAIICkgSCApIEAAA==',
    ppmd: 'N3q8ryccAARUcJPiEQAAAAAAAABuAAAAAAAAAJVy7UYAbwIpqf3BmilgE9GQy9nMAAEEBgABCREABwsBAAEjAwQBBQQAAAEADCAACA0CCRAKAd4W7zDeBSvPAAAFAhEZAGEALgB0AHgAdAAAAGIALgB0AHgAdAAAABkCAAAUEgEAAACBkrF63AEAAIGSsXrcARUKAQAggKSBIICkgQAA',
    deflate64: 'N3q8ryccAARsbwv+GgAAAAAAAABuAAAAAAAAAOU6wYVNw6ENAAAMAjDPFTw3OwwJ72NpUv1xwhEnCgEEBgABCRoABwsBAAEDBAEJDCAACA0CCRAKAd4W7zDeBSvPAAAFAhkEAAAAABEZAGEALgB0AHgAdAAAAGIALgB0AHgAdAAAABkCAAAUEgEAAACBkrF63AEAAIGSsXrcARUKAQAggKSBIICkgQAA',
    deltaBzip2: 'N3q8ryccAASAFgycOAAAAAAAAAB+AAAAAAAAAKDv6sZCWmg5MUFZJlNZhKTZ0QAACPEBQrABAEAAAgGAECAAMQAMDQGhoTAZOKObyxDxdyRThQkISk2dEAEEBgABCTgABwsBAAIDBAICIQMBAwEADCAgAAgNAgkQCgHeFu8w3gUrzwAABQIZDQAAAAAAAAAAAAAAAAARGQBhAC4AdAB4AHQAAABiAC4AdAB4AHQAAAAZAgAAFBIBAAAAgZKxetwBAACBkrF63AEVCgEAIICkgSCApIEAAA==',
    bcjPpmd: 'N3q8ryccAAQwxHbtEQAAAAAAAAB+AAAAAAAAAJrQw10AbwIpqf3BmilgE9GQy9nMAAEEBgABCREABwsBAAIjAwQBBQQAAAEABAMDAQMBAAwgIAAIDQIJEAoB3hbvMN4FK88AAAUCGQYAAAAAAAARGQBhAC4AdAB4AHQAAABiAC4AdAB4AHQAAAAZAgAAFBIBAAAAgZKxetwBAACBkrF63AEVCgEAIICkgSCApIEAAA==',
    copyBcj: 'N3q8ryccAAQPZdfPIAAAAAAAAABuAAAAAAAAADn4UAtvbmUgb25lIG9uZSBvbmUKdHdvIHR3byB0d28gdHdvCgEEBgABCSAABwsBAAIEAwMBAwEAAQAMICAACA0CCRAKAd4W7zDeBSvPAAAFAhEZAGEALgB0AHgAdAAAAGIALgB0AHgAdAAAABkCAAAUEgEAAACBkrF63AEAAIGSsXrcARUKAQAggKSBIICkgQAA',
  };
  for (const [name, s] of Object.entries(made)) {
    const b = sz(s);
    for (const [i, e] of archiveEntries('7-Zip', b)!.entries()) expect([name, new TextDecoder().decode((await open(b, e)).b), (await open(b, e)).warn]).toEqual([name, ['one one one one\n', 'two two two two\n'][i]!, '']);
  }
  expect(archiveEntries('7-Zip', sz(made.bcj2))![0]!.data).toMatchObject({ how: 'LZMA + BCJ2', runs: { length: 4 } });
  // BZip2 with one bit of its ID changed
  const b = sz(made.bzip2);
  b[Buffer.from(b).lastIndexOf(Buffer.from('040202', 'hex')) + 2]! ^= 1;
  expect(archiveEntries('7-Zip', b)!.map((e) => [e.size, e.no, e.data])).toEqual([[16, '#040203', undefined], [16, '#040203', undefined]]);
  // a PPMd model of 512 MB
  const big = sz(made.ppmd);
  const props = Buffer.from(big).lastIndexOf(Buffer.from('030401', 'hex')) + 4;
  big.set(le(PPMD_MEM_MAX * 2, 4), props + 1);
  expect(archiveEntries('7-Zip', big)!.map((e) => e.no)).toEqual(['memory', 'memory']);
  big.set(le(PPMD_MEM_MAX, 4), props + 1);
  expect(archiveEntries('7-Zip', big)!.map((e) => e.no)).toEqual([undefined, undefined]);
});

test('7z: damage in any of the four streams of BCJ2 is noticed', async () => {
  const b = await load('sevenzip/presets/bcj2.7z');
  const { runs } = archiveEntries('7-Zip', b)![0]!.data!;
  expect(runs).toEqual([[32, 230], [262, 10], [272, 70], [342, 8]]);
  for (let i = 32; i < 350; i++) {
    const c = b.slice();
    c[i]! ^= 0x10;
    // without the CRC-32 the streams have to tell; a changed literal cannot be seen then
    const e = archiveEntries('7-Zip', c)![0]!;
    const r = await open(c, e).catch((x) => ({ b: null, warn: String(x) }));
    expect([i, r.warn]).not.toEqual([i, '']);
    if (i >= 342) expect((await open(c, { ...e, data: { ...e.data!, crc: undefined } })).warn, String(i)).not.toBe('');
  }
});

test('ZIP: BZip2 and Deflate64 entries open, PPMd is another variant and does not', async () => {
  // t.txt, 640 byte, by 7z -tzip
  const zips = { bz: 'UEsDBC4DAAAMABCkmF1kTYQmMwAAAIACAAAFAAAAdC50eHRCWmg5MUFZJlNZWAryNQABLFEAABBAAAIBoAAwwMFKh6nQTwJgTCrCfF3JFOFCQWAryNRQSwECPwMuAwAADAAQpJhdZE2EJjMAAACAAgAABQAkAAAAAAAAACCApIEAAAAAdC50eHQKACAAAAAAAAEAGACAoefAzJPdAYCh58DMk90BgKHnwMyT3QFQSwUGAAAAAAEAAQBXAAAAVgAAAAAA', d64: 'UEsDBBUDAAAJABCkmF1kTYQmHQAAAIACAAAFAAAAdC50eHTlxyEBAAAMAjD/FC+Hhf4OSwIMYmIiPtz859+9AVBLAQI/AxUDAAAJABCkmF1kTYQmHQAAAIACAAAFACQAAAAAAAAAIICkgQAAAAB0LnR4dAoAIAAAAAAAAQAYAICh58DMk90BgKHnwMyT3QGAoefAzJPdAVBLBQYAAAAAAQABAFcAAABAAAAAAAA=' };
  for (const [k, s] of Object.entries(zips)) {
    const b = new Uint8Array(Buffer.from(s, 'base64'));
    const [e] = archiveEntries('ZIP', b)!;
    expect(e!.data!.how).toBe(k === 'bz' ? 'BZip2' : 'Deflate64');
    expect(await open(b, e!)).toEqual({ b: text('one one one one\n'.repeat(40)), warn: '' });
    b[e!.data!.runs[0]![0] + 20]! ^= 4;
    expect((await open(b, e!).catch((x) => ({ warn: String(x) }))).warn).not.toBe('');
  }
  expect(archiveEntries('ZIP', new Uint8Array(Buffer.from('UEsDBD8DAABiABCkmF1kTYQmHAAAAIACAAAFAAAAdC50eHQHAG8CKXvc3gVtRyPEYkNnpzxRjjehZaIwg9kAUEsBAj8DPwMAAGIAEKSYXWRNhCYcAAAAgAIAAAUAJAAAAAAAAAAggKSBAAAAAHQudHh0CgAgAAAAAAABABgAgKHnwMyT3QGAoefAzJPdAYCh58DMk90BUEsFBgAAAAABAAEAVwAAAD8AAAAAAA==', 'base64')))![0]!.no).toBe('PPMd');
});

test('BZip2: a wrong checksum of its own is told when the archive has none', async () => {
  const z = new Uint8Array(Buffer.from('QlpoOTFBWSZTWVgK8jUAASxRAAAQQAACAaAAMMDBSoep0E8CYEwqwnxdyRThQkFgK8jU', 'base64'));
  const e: EntryData = { codec: 'lzma', runs: [[0, z.length]], size: -1, coders: [['040202', []]], full: -1 };
  expect(await unpack(z.slice(), e, 'en')).toEqual({ b: text('one one one one\n'.repeat(40)), warn: '' });
  z[z.length - 2]! ^= 4; // in the checksum of the stream; all the data still comes out
  const r = await unpack(z, e, 'en');
  expect([r.b.length, r.warn]).toEqual([640, 'A checksum inside its compressed data does not match, so the data is damaged.']);
});

test('7z: damage next to a file whose CRC-32 matches does not make that file damaged', async () => {
  // the same BZip2 stream twice, as two files of a solid folder; the checksum of the first is wrong
  const z = Buffer.from('QlpoOTFBWSZTWVgK8jUAASxRAAAQQAACAaAAMMDBSoep0E8CYEwqwnxdyRThQkFgK8jU', 'base64');
  const b = new Uint8Array(Buffer.concat([z, z]));
  b[z.length - 2]! ^= 4;
  const want = text('one one one one\n'.repeat(40));
  const e: EntryData = { codec: 'lzma', runs: [[0, b.length]], size: 640, coders: [['040202', []]], full: 1280, part: [640, 640], crc: crc32(want, 0, 640) };
  expect(await unpack(b.slice(), e, 'en')).toEqual({ b: want, warn: 'The compressed data is damaged, but this file came out whole: its CRC-32 matches.' });
  expect((await unpack(b, { ...e, crc: 1 }, 'en')).warn).toStartWith('Its CRC-32 does not match');
});

test('7z: a CRC-32 may stand with the folder, and stored data ends with its packed stream', async () => {
  // both made with a script; 7-Zip tests the first as sound and reports a data error for a in the second
  const own = new Uint8Array(Buffer.from('N3q8ryccAARIQ/w+FgAAAAAAAABRAAAAAAAAAOcX6TxmaXJzdHNlY29uZHRoaXJkZm91cnRoAQQGAAMJBQsGAAcLAwABAQABAQABAQAMBQsGCgCgV+5xknAUo3cACA0BAgEJBgoBaREftmQgMiQAAAUEEREAYQAAAGIAAABjAAAAZAAAAAAA', 'base64'));
  expect(await files('7-Zip', own)).toEqual([['a', 'first'], ['b', 'second'], ['c', 'third'], ['d', 'fourth']]);
  const es = archiveEntries('7-Zip', own)!;
  expect(es.map((e) => e.data!.crc)).toEqual(['first', 'second', 'third', 'fourth'].map((s) => crc32(text(s), 0, s.length)));
  const long = new Uint8Array(Buffer.from('N3q8ryccAASZXE1zCwAAAAAAAAApAAAAAAAAALTJsPdmaXJzdHNlY29uZAEEBgACCQUGAAcLAgABAQABAQAMCQYACAAABQIRCQBhAAAAYgAAAAAA', 'base64'));
  expect(await files('7-Zip', long)).toEqual([['a', 'cut'], ['b', 'second']]);
});

test('a region chunk whose length is too large does not run into the next chunk', async () => {
  const b = new Uint8Array(4 * 4096);
  b.set([0, 0, 2, 1, 0, 0, 3, 1]);
  for (const s of [2, 3]) b.set([0, 0, 0x13, 0x88, 3, 10], s * 4096); // 5,000 byte in a sector of 4,096
  const r = await open(b, archiveEntries('Minecraft region', b)![0]!);
  expect([r.b.length, r.warn]).toEqual([4091, 'The archive says 4,999 byte, but 4,091 byte came out.']);
});
