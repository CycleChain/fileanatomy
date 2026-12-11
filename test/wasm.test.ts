import { afterAll, expect, test } from 'bun:test';
import { deflateSync, gzipSync, zlibSync } from 'fflate';
import { archiveEntries } from '../src/core/archive';
import { crc32js, inflateJs, useInflate } from '../src/core/bytes';
import { coreFrom } from '../src/client/wasm';
import { parseFile } from '../src/formats';
import { gzip } from '../src/formats/gzip';
import { readout } from '../src/view/render';
import { field, load, run } from './helpers';

const WASM = 'wasm/target/wasm32-unknown-unknown/release/fa_core.wasm';
const core = coreFrom((await WebAssembly.instantiate(await Bun.file(WASM).arrayBuffer())).instance);

afterAll(() => useInflate(inflateJs));

/** 3 MB + 5 bytes: three full 1 MB chunks and a remainder. */
const big = () => {
  const data = new Uint8Array(3 * 1024 * 1024 + 5);
  for (let i = 0; i < data.length; i++) data[i] = (i * 2654435761) >>> 24;
  return data;
};

test('Rust/WASM CRC-32 matches the JS reference, across chunk boundaries', () => {
  const crc = core.crc32;
  expect(crc(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xcbf43926);
  const data = big();
  for (const [a, z] of [[0, data.length], [7, data.length - 3], [1024 * 1024 - 1, 1024 * 1024 + 1], [5, 5]] as const) {
    expect(crc(data, a, z)).toBe(crc32js(data, a, z));
  }
});

test('whole-file hashes match Bun’s own, across chunk boundaries', () => {
  for (const data of [new Uint8Array(0), new TextEncoder().encode('abc'), big()]) {
    const h = core.hashes(data);
    expect(h.sha256).toBe(new Bun.CryptoHasher('sha256').update(data).digest('hex'));
    expect(h.sha1).toBe(new Bun.CryptoHasher('sha1').update(data).digest('hex'));
    expect(h.md5).toBe(new Bun.CryptoHasher('md5').update(data).digest('hex'));
    expect(h.crc32).toBe(crc32js(data, 0, data.length).toString(16).padStart(8, '0'));
  }
});

test('WASM inflate agrees with fflate on DEFLATE and zlib, with the cap and on damage', () => {
  const data = big().map((x, i) => (i % 3 ? x : 0));
  for (const [codec, c] of [['deflate', deflateSync(data)], ['zlib', zlibSync(data)]] as const) {
    const w = core.inflate(c, 0, c.length, codec)!;
    expect(w.end).toBe(true);
    expect(w.out).toEqual(data);
    expect(w.out).toEqual(inflateJs(c, 0, c.length, codec)!.out);
    const capped = core.inflate(c, 0, c.length, codec, 1000)!;
    expect([capped.out.length, capped.end]).toEqual([1000, false]);
    expect(core.inflate(c, 0, c.length >> 1, codec)!.end).toBe(false);
  }
  expect(core.inflate(new Uint8Array([0xff, 0xff, 0xff]), 0, 3, 'deflate')!.end).toBe(false);
  expect(inflateJs(new Uint8Array(4), 0, 4, 'zstd')).toBeNull();
});

test('with the WASM inflater, gzip trailers are checked and a .tar.gz is listed', async () => {
  useInflate(core.inflate);
  const b = await load('sample.txt.gz');
  expect(field(run(gzip, b), 'CRC-32')?.val).toBe('0x2D37E57B · valid');
  b[b.length - 8] ^= 1;
  expect(field(run(gzip, b), 'CRC-32')?.val).toBe('0x2D37E57A · MISMATCH');
  const tar = new Uint8Array(1024);
  tar.set(new TextEncoder().encode('a.txt'));
  tar.set(new TextEncoder().encode('00000000000'), 124);
  tar[156] = '0'.charCodeAt(0);
  tar.set(new TextEncoder().encode('ustar'), 257);
  expect(archiveEntries('gzip', gzipSync(tar))!.map((e) => e.path)).toEqual(['a.txt']);
});

test('a zstd-compressed .blend is decompressed and its inner file parsed', async () => {
  useInflate(core.inflate);
  const z = new Uint8Array(await Bun.file('test/fixtures/sample.blend.zst').arrayBuffer());
  const inner = await load('blend/sample.blend');
  const { m, b } = parseFile(z);
  expect(b).toEqual(inner);
  expect(m.fmt).toBe('Blender');
  expect(m.fields.at(-1)!.o + m.fields.at(-1)!.n).toBe(inner.length);
  expect(m.note).toContain('decompressed bytes are shown');
  expect(m.err).toBe('');
  // a whole first frame and a cut second one: what decompressed is shown, with a warning
  const cut = parseFile(new Uint8Array([...z, ...z.subarray(0, 100)]), 'tr');
  expect(cut.b).toEqual(inner);
  expect(cut.m.err).toContain('zstd akışı bozuk');
  expect(parseFile(z.subarray(0, z.length - 100)).m.note).toContain('damaged or cut short');
  // without the WASM core, zstd cannot be opened and the file is said to need it
  useInflate(inflateJs);
  expect(parseFile(z).m.note).toContain('WebAssembly');
  expect(parseFile(z).b).toBe(z);
});

test('the readout lists the hashes in both languages', async () => {
  const b = await load('sample.txt.gz');
  const { m } = parseFile(b);
  m.hashes = core.hashes(b);
  const en = readout(m, 'a.gz', b.length, 'en');
  expect(en).toContain(`<dt>SHA-256</dt><dd>${m.hashes.sha256}</dd>`);
  expect(en).toContain('aria-label="Hashes of the whole file"');
  expect(readout(m, 'a.gz', b.length, 'tr')).toContain('aria-label="Dosyanın tamamının özetleri"');
});
