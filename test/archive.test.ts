import { expect, test } from 'bun:test';
import { archiveEntries } from '../src/core/archive';
import { archiveTree } from '../src/view/render';
import { load } from './helpers';

test('ZIP entries come from the central directory', async () => {
  const e = archiveEntries('ZIP', await load('sample.zip'))!;
  expect(e.map((x) => x.path)).toEqual(['hello.txt', 'notes/readme.md']);
  expect(e[0]!.o).toBe(0);
  const html = archiveTree(e, 'en');
  expect(html).toContain('notes/</span>');
  expect(html).toContain('data-o=0');
});

test('tar entries walk the headers', async () => {
  const e = archiveEntries('tar', await load('sample.tar'))!;
  expect(e.length).toBeGreaterThan(0);
  expect(e.every((x) => x.o % 512 === 0)).toBe(true);
  expect(archiveEntries('PNG', new Uint8Array(8))).toBeNull();
});

test('a GNU long name and a pax path name the next tar entry', () => {
  const block = (name: string, type: string, body = '') => {
    const h = new Uint8Array(512);
    h.set(new TextEncoder().encode(name), 0);
    h.set(new TextEncoder().encode(body.length.toString(8).padStart(11, '0')), 124);
    h[156] = type.charCodeAt(0);
    h.set(new TextEncoder().encode('ustar\x0000'), 257);
    const data = new Uint8Array(Math.ceil(body.length / 512) * 512);
    data.set(new TextEncoder().encode(body));
    return [h, data];
  };
  const long = 'a/'.repeat(80) + 'file.txt';
  const pax = `${(' path=p/x.bin\n'.length + 2)} path=p/x.bin\n`;
  const parts = [...block('././@LongLink', 'L', long), ...block('short', '0', 'hi'), ...block('PaxHeaders/x', 'x', pax), ...block('x', '0', ''), new Uint8Array(1024)];
  const b = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) (b.set(p, o), (o += p.length));
  expect(archiveEntries('tar', b)!.map((x) => x.path)).toEqual([long, 'p/x.bin']);
});

test('a negative tar size cannot loop forever', () => {
  const h = new Uint8Array(1024);
  h.set(new TextEncoder().encode('x'), 0);
  h.set(new TextEncoder().encode('-1000000000'), 124);
  h[156] = 'L'.charCodeAt(0);
  expect(Array.isArray(archiveEntries('tar', h))).toBe(true);
});

test('a gzip-compressed tar lists its files; plain gzip lists the file it holds', async () => {
  const { gzipSync } = await import('fflate');
  const tar = new Uint8Array(2048);
  const head = (o: number, name: string, size: number, type: string) => {
    tar.set(new TextEncoder().encode(name), o);
    tar.set(new TextEncoder().encode(size.toString(8).padStart(11, '0')), o + 124);
    tar[o + 156] = type.charCodeAt(0);
    tar.set(new TextEncoder().encode('ustar'), o + 257);
  };
  head(0, 'docs/', 0, '5');
  head(512, 'docs/a.txt', 3, '0');
  const e = archiveEntries('gzip', gzipSync(tar))!;
  expect(e.map((x) => [x.path, x.dir])).toEqual([['docs/', true], ['docs/a.txt', false]]);
  expect(archiveEntries('gzip', await load('gzip/sample.txt.gz'))!.map((x) => [x.path, x.size])).toEqual([['anatomy.txt', 228]]);
  expect(archiveEntries('gzip', gzipSync(tar).subarray(0, 8))).toBeNull();
});

test('ZIP64 entries list with the size and offset of their extra field', () => {
  const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * i)) % 256);
  const F4 = 0xffffffff;
  // one central entry; an unrelated record comes before the ZIP64 one, which holds only the fields that are full
  const entry = (us: number, cs: number, off: number, z: number[]) => {
    const x = [...le(0x7075, 2), ...le(1, 2), 0, ...le(1, 2), ...le(z.length * 8, 2), ...z.flatMap((v) => le(v, 8))];
    return [...le(0x02014b50, 4), ...le(0, 16), ...le(cs, 4), ...le(us, 4), ...le(1, 2), ...le(x.length, 2), ...le(0, 10), ...le(off, 4), 0x61, ...x];
  };
  const list = (e: number[]) => {
    const end64 = [...le(0x06064b50, 4), ...le(44, 8), ...le(0, 12), ...le(1, 8), ...le(1, 8), ...le(e.length, 8), ...le(0, 8)];
    const loc = [...le(0x07064b50, 4), ...le(0, 4), ...le(e.length, 8), ...le(1, 4)];
    return archiveEntries('ZIP', new Uint8Array([...e, ...end64, ...loc, ...le(0x06054b50, 4), ...le(0, 4), ...le(0xffff, 2), ...le(0xffff, 2), ...le(F4, 4), ...le(F4, 4), 0, 0]))!;
  };
  expect(list(entry(F4, F4, F4, [5 * 2 ** 30, 7, 6 * 2 ** 30]))).toEqual([{ path: 'a', size: 5 * 2 ** 30, o: 6 * 2 ** 30, dir: false, no: 'cut' }]);
  expect(list(entry(9, 9, F4, [12]))).toEqual([{ path: 'a', size: 9, o: 12, dir: false, no: 'cut' }]);
  expect(list(entry(F4, 9, F4, []))).toEqual([{ path: 'a', size: F4, o: F4, dir: false, no: 'cut' }]); // the record is too short
});
