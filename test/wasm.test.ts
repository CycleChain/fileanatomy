import { afterAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { deflateSync, gzipSync, zlibSync } from 'fflate';
import { archiveEntries } from '../src/core/archive';
import { crc32js, inflateJs, useInflate } from '../src/core/bytes';
import { coreFrom } from '../src/client/wasm';
import { parseFile } from '../src/formats';
import { gzip } from '../src/formats/gzip';
import { readout } from '../src/view/render';
import { expectGzipMembers, field, load, run } from './helpers';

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
    const h = core.hashes(data)!;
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

test('with the WASM inflater, gzip members, padding and damage are told apart', async () => {
  useInflate(core.inflate);
  await expectGzipMembers(await load('sample.txt.gz'));
  expect(core.inflate(new Uint8Array([0xff, 0xff, 0xff]), 0, 3, 'deflate')).toMatchObject({ end: false, err: true });
  const d = deflateSync(new Uint8Array(1000));
  expect(core.inflate(d, 0, d.length - 1, 'deflate')).toMatchObject({ end: false, err: false });
  const tail = new Uint8Array([...d, 1, 2, 3]);
  expect(core.inflate(tail, 0, tail.length, 'deflate')).toMatchObject({ end: true, used: d.length });
  expect(inflateJs(tail, 0, tail.length, 'deflate')).toMatchObject({ end: true, used: d.length });
});

test('the JS and WASM inflaters agree on every cut and every damaged byte', () => {
  const text = new TextEncoder().encode('anatomy of a file, '.repeat(40));
  const strip = (r: ReturnType<typeof inflateJs>) => r && { end: r.end, err: r.err, used: r.end ? r.used : -1, out: [...r.out] };
  for (const level of [0, 1, 9] as const) {
    const d = new Uint8Array([...deflateSync(text, { level }), 7, 7]);
    for (let n = 0; n <= d.length; n++) expect({ n, ...strip(inflateJs(d, 0, n, 'deflate')) }).toEqual({ n, ...strip(core.inflate(d, 0, n, 'deflate')) });
    for (let i = 0; i < d.length - 2; i++) {
      const bad = d.slice();
      bad[i] ^= 0x5a;
      const [j, w] = [inflateJs(bad, 0, bad.length, 'deflate')!, core.inflate(bad, 0, bad.length, 'deflate')!];
      // a damaged stream may still decode to something; then both must agree on it
      expect({ i, end: j.end, used: j.end && j.used }).toEqual({ i, end: w.end, used: w.end && w.used });
      if (j.end) expect(j.out).toEqual(w.out);
    }
  }
});

test('with the WASM inflater, a .tar.gz of several members lists every member', () => {
  useInflate(core.inflate);
  const entry = (name: string) => {
    const h = new Uint8Array(1024);
    h.set(new TextEncoder().encode(name));
    h.set(new TextEncoder().encode('00000000000'), 124);
    h[156] = 48;
    h.set(new TextEncoder().encode('ustar'), 257);
    return h;
  };
  const one = gzipSync(entry('a.txt'));
  expect(archiveEntries('gzip', new Uint8Array([...one, ...gzipSync(entry('b.txt'))]))!.map((e) => [e.path, e.o])).toEqual([['a.txt', 10], ['b.txt', one.length + 10]]);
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

test('a zstd stream cut inside its frame checksum returns instead of spinning', () => {
  // in a child process, so a hang fails the test on the timeout instead of freezing the runner
  const script = `
    import { coreFrom } from './src/client/wasm';
    const core = coreFrom((await WebAssembly.instantiate(await Bun.file('${WASM}').arrayBuffer())).instance);
    const z = new Uint8Array(await Bun.file('test/fixtures/sample.blend.zst').arrayBuffer());
    const r = [1, 2, 3, 4].map((k) => [core.inflate(z, 0, z.length - k, 'zstd', 16)!.end, core.inflate(z, 0, z.length - k, 'zstd')!.end]);
    console.log(JSON.stringify(r));`;
  const p = Bun.spawnSync({ cmd: [process.execPath, '-e', script], timeout: 20_000 });
  expect(p.exitCode).toBe(0);
  expect(JSON.parse(p.stdout.toString())).toEqual([[false, false], [false, false], [false, false], [false, false]]);
});

test('after a trap the core is dropped and the JS path takes over', () => {
  const real = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(WASM)));
  const ex = { ...(real.exports as Record<string, unknown>) };
  let calls = 0;
  ex.dec_output = () => {
    calls++;
    throw new WebAssembly.RuntimeError('unreachable');
  };
  const c = coreFrom({ exports: ex } as unknown as WebAssembly.Instance);
  const d = deflateSync(new TextEncoder().encode('hello hello hello'));
  for (let i = 0; i < 2; i++) expect(new TextDecoder().decode(c.inflate(d, 0, d.length, 'deflate')!.out)).toBe('hello hello hello');
  expect(calls).toBe(1);
  expect(c.inflate(d, 0, d.length, 'zstd')).toBeNull();
  expect(c.hashes(new Uint8Array(3))).toBeUndefined();
  expect(c.crc32(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xcbf43926);
});

test('the readout lists the hashes in both languages', async () => {
  const b = await load('sample.txt.gz');
  const { m } = parseFile(b);
  m.hashes = core.hashes(b)!;
  const en = readout(m, 'a.gz', b.length, 'en');
  expect(en).toContain(`<dt>SHA-256</dt><dd>${m.hashes.sha256}</dd>`);
  expect(en).toContain('aria-label="Hashes of the whole file"');
  expect(readout(m, 'a.gz', b.length, 'tr')).toContain('aria-label="Dosyanın tamamının özetleri"');
});
