import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { dmg } from '../src/formats/dmg';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';

const load = (path: string) => new Uint8Array(readFileSync('samples/dmg/' + path));
/** Runs the DMG parser directly: a cut image no longer matches DMG, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  dmg(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0);
const put64 = (b: Uint8Array, o: number, v: bigint) => new DataView(b.buffer, b.byteOffset).setBigUint64(o, v);
const PRESETS = ['sample.dmg', 'presets/udbz.dmg', 'presets/ulfo.dmg', 'presets/ulmo.dmg'];

/** The steps every preset shares: trailer fields from k, the property list at xo, its two blkx entries, two chunks, two checksums. */
const walk = (k: number, xo: number, c0: number[], c1: number[]) => [
  [k, 4], [k + 4, 8], [k + 12, 4], [k + 24, 16], [k + 40, 16], [k + 56, 24], [k + 488, 12], [k + 216, 16],
  [xo, 3534], [xo + 0xcf, 15], [xo + 0x18f, 430], [xo + 0x45b, 487], c0, c1, [k + 80, 136], [k + 352, 136],
];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

/** Re-encodes the base64 Data that starts at `o` and spans `n` characters after `edit` changes its mish table; padding keeps every offset. */
function remish(b: Uint8Array, o: number, n: number, edit: (m: Uint8Array) => void) {
  const m = Uint8Array.from(atob(new TextDecoder().decode(b.subarray(o, o + n)).replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  edit(m);
  const s = btoa(String.fromCharCode(...m));
  b.set(new TextEncoder().encode(s.padEnd(n, '\n')), o);
}

/** A built UDIF image: the data fork, a property list with one blkx entry per table, and a koly trailer. */
function image(data: Uint8Array, tables: [number, number, number, number, number][][], secs = 8) {
  const dicts = tables.map((cs, i) => {
    const m = new Uint8Array(204 + 40 * cs.length);
    m.set([0x6d, 0x69, 0x73, 0x68]);
    put64(m, 16, BigInt(secs));
    put32(m, 200, cs.length);
    cs.forEach(([type, sec, n, off, len], j) => {
      const o = 204 + 40 * j;
      put32(m, o, type);
      put64(m, o + 8, BigInt(sec));
      put64(m, o + 16, BigInt(n));
      put64(m, o + 24, BigInt(off));
      put64(m, o + 32, BigInt(len));
    });
    return `<dict><key>Name</key><string>p${i}</string><key>Data</key><data>${Buffer.from(m).toString('base64')}</data></dict>`;
  });
  const xml = new TextEncoder().encode(`<plist><dict><key>resource-fork</key><dict><key>blkx</key><array>${dicts.join('')}</array></dict></dict></plist>`);
  const b = new Uint8Array(data.length + xml.length + 512);
  b.set(data);
  b.set(xml, data.length);
  const k = data.length + xml.length;
  b.set([0x6b, 0x6f, 0x6c, 0x79], k);
  put32(b, k + 4, 4);
  put32(b, k + 8, 512);
  put32(b, k + 12, 1);
  put64(b, k + 32, BigInt(data.length));
  put64(b, k + 216, BigInt(data.length));
  put64(b, k + 224, BigInt(xml.length));
  put32(b, k + 488, 1);
  put64(b, k + 492, BigInt(secs));
  return b;
}

describe('DMG read-order tour', () => {
  test('sample: the koly trailer from the end, the property list, each blkx table, the chunks, the checksums', () => {
    const b = load('sample.dmg');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual(walk(0xf19, 0x14b, [0, 28], [0x1c, 303]));
    const s = say(b);
    expect(s[0]).toBe('Start at the end: the trailer is the last 512 bytes, at 4,377 − 512 = 0xF19. It starts with “koly”, the UDIF signature.');
    expect(s[1]).toContain('Version 4, header size 512 bytes: the values UDIF uses');
    expect(s[2]).toContain('Flags 0x1: bit 0, flattened, is set');
    expect(s[3]).toContain('0x0 and 331 bytes: the chunks lie between 0x0 and 0x14B');
    expect(s[4]).toContain('there is no resource fork');
    expect(s[5]).toContain('Segment 1 of 1');
    expect(s[6]).toContain('Image variant 1 (device image). Sector count 20,569: the expanded disk is 20,569 × 512 = 10,531,328 bytes');
    expect(s[7]).toContain('0x14B + 3,534 = 0xF19, where the trailer starts');
    expect(s[9]).toContain('blkx at 0x21A: its array lists 2 entries');
    expect(s[10]).toBe('Entry 0, “Master Boot Record (MBR : 0)”: decode the base64 Data into a mish table of 284 bytes. It covers sector 0 and lists 2 chunks: 1 zlib, 1 end.');
    expect(s[11]).toContain('It covers sectors 1–20,568 and lists 3 chunks: 1 zlib, 1 ignored (free space), 1 end');
    expect(s[12]).toContain('data fork 0x0 + table base 0x0 + chunk offset 0x0 = 0x0. Its 28 bytes of zlib expand to sector 0, 512 bytes. They start 78 DA 63 60, a zlib header');
    expect(s[13]).toContain('331 bytes in all. The last is at 0x1C, 303 bytes of zlib for sectors 1–57, and ends at 0x14B, the end of the data fork. 1 zero-fill or ignored chunk has');
    expect(s[14]).toContain('0x0 to 0x14B, is 0x713E5893, and the trailer holds 0x713E5893: they match');
    expect(s[15]).toContain('the CRC-32 of the 2 partition checksums from the mish tables, end to end, is 0x8B4D18D5, and the trailer holds 0x8B4D18D5: they match');
    const tr = tour(b, 'tr').map((s) => s.say);
    expect(tr[2]).toContain('0. bit (düzleştirilmiş) açık');
    expect(tr[12]).toContain('0. kayıtta verisi olan ilk parçaya atla');
    expect(tr[12]).toContain('28 byte’lık zlib verisi açılınca 0. sektörü, 512 byte’ı doldurur');
    same(b);
  });

  test('presets: bzip2, LZFSE and LZMA chunks, each with its stream signature', () => {
    const z = load('presets/udbz.dmg');
    expect(at(z)).toEqual(walk(0xf46, 0x178, [0, 64], [0x40, 312]));
    expect(say(z)[12]).toContain('64 bytes of bzip2 expand to sector 0, 512 bytes. They start 42 5A 68 31, “BZh”, the bzip2 signature');
    const f = load('presets/ulfo.dmg');
    expect(at(f)).toEqual(walk(0xf8c, 0x1be, [0, 52], [0x34, 394]));
    expect(say(f)[12]).toContain('They start 62 76 78 6E, “bvxn”, an LZFSE block magic');
    const m = load('presets/ulmo.dmg');
    expect(at(m)).toEqual(walk(0xf72, 0x1a4, [0, 84], [0x54, 336]));
    expect(say(m)[12]).toContain('They start FD 37 7A 58, the xz stream signature');
    expect(say(m)[13]).toContain('336 bytes of LZMA for sectors 1–115, and ends at 0x1A4, the end of the data fork');
    for (const b of [z, f, m]) same(b);
  });

  test('a cut file loses its trailer, and the tour says so', () => {
    const b = load('sample.dmg');
    expect(at(b.slice(0, 300))).toEqual([[0, 300]]);
    expect(last(b.slice(0, 300))).toContain('The file is only 300 bytes long');
    for (const n of [512, 0x14b + 512, b.length - 1]) {
      expect(at(b.slice(0, n))).toEqual([[n - 512, 4]]);
      expect(last(b.slice(0, n))).toContain(`at ${n.toLocaleString('en')} − 512 = 0x${(n - 512).toString(16).toUpperCase()}. They do not start with “koly”`);
    }
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += 7) same(whole.slice(0, n));
    }
  });

  test('a property list past the trailer, or none, stops the walk there', () => {
    const b = load('sample.dmg');
    put64(b, 0xf19 + 224, 5000n);
    expect(at(b).at(-1)).toEqual([0xf19 + 216, 16]);
    expect(last(b)).toContain('0x14B + 5,000 = 0x14D3. That runs past the trailer at 0xF19: the property list is cut');
    put64(b, 0xf19 + 224, 0n);
    expect(last(b)).toContain('there is no property list');
    const c = load('sample.dmg');
    c.set([0x59], 0x21a + 9);
    expect(at(c).at(-1)).toEqual([0x14b, 3534]);
    expect(last(c)).toContain('It has no blkx array');
    for (const x of [b, c]) same(x);
  });

  test('a damaged table or data fork is told, and the checksums say what they can', () => {
    const b = load('sample.dmg');
    b.fill(0x21, 0x5a6, 0x5a6 + 40);
    expect(say(b)[11]).toContain('Entry 1, “(DOS_FAT_12 : 1)”: its Data does not decode to a mish table, so it is skipped');
    expect(at(b).slice(12)).toEqual([[0, 28], [0xf19 + 80, 136], [0xf19 + 352, 136]]);
    expect(last(b)).toContain('not every entry has a mish table with a CRC-32: it cannot be recomputed');
    const n = load('sample.dmg');
    remish(n, 0x5a6, 487, (m) => put32(m, 200, 0xffffffff));
    expect(say(n)[11]).toContain('lists 4,294,967,295 chunks: 1 zlib, 1 ignored (free space), 1 end. Only 3 of them fit in the table');
    const d = load('sample.dmg');
    d[0] = 0;
    expect(say(d)[12]).toContain('They start 00 DA 63 60, which is not a zlib header');
    expect(say(d)[14]).toContain('they differ, so the data fork is damaged');
    put32(d, 0xf19 + 80, 0);
    expect(say(d)[14]).toBe('No data checksum is set (type 0).');
    for (const x of [b, n, d]) same(x);
  });

  test('a data fork past the trailer: the chunks are missing and the checksum cannot be checked', () => {
    const b = load('sample.dmg');
    put64(b, 0xf19 + 24, 0xffffffffffffffffn);
    put32(b, 0xf19 + 12, 5);
    put32(b, 0xf19 + 60, 3);
    const s = say(b);
    expect(s[2]).toContain('Bit 2, internet-enabled, is set too');
    expect(s[3]).toContain('That runs past the trailer at 0xF19: the data fork is cut');
    expect(s[5]).toContain('Segment 1 of 3: the image is split across 3 files');
    expect(at(b).slice(12, 14)).toEqual([[0xf19 + 24, 16], [0xf19 + 24, 16]]);
    expect(s[12]).toContain('That is not before the trailer at 0xF19: the chunk is missing');
    expect(s[14]).toContain('covers the data fork, which is cut here: it cannot be checked');
    same(b);
  });

  test('built images: many partitions are summarised, raw chunks, no data at all', () => {
    const data = new Uint8Array(80).fill(7);
    const tables = Array.from({ length: 9 }, (_, i): [number, number, number, number, number][] => [[1, 0, 1, i * 8, 8], [2, 1, 7, 0, 0], [0xffffffff, 8, 0, 0, 0]]);
    const b = image(data, tables);
    const s = say(b);
    expect(s.filter((x) => x.startsWith('Entry '))).toHaveLength(6);
    expect(s[16]).toBe('Read the other 3 entries the same way.');
    expect(s[17]).toContain('8 bytes of raw data fill sector 0, 512 bytes. Raw: they are copied to the disk as they are');
    expect(at(b)[18]).toEqual([64, 8]);
    expect(s[18]).toContain('Read the other 8 chunks with data the same way, in table order: 72 bytes in all. The last is at 0x40');
    expect(s[18]).toContain('9 zero-fill or ignored chunks have no bytes');
    expect(s[5]).toBe('Segment number and count are 0: the image is not segmented, so it is all in this one file.');
    expect(tour(b, 'tr')[17]!.say).toContain('8 byte’lık ham veri 0. sektörü');
    expect(last(b)).toContain('No master checksum is set (type 0)');
    const empty = image(new Uint8Array(0), [[[2, 0, 8, 0, 0], [0xffffffff, 8, 0, 0, 0]]]);
    expect(say(empty)).toContain('No chunk holds bytes in the data fork: every sector is zero fill or free space.');
    for (const x of [b, empty]) same(x);
  });

  test('hostile sizes do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      const k = b.length - 512;
      for (const o of [24, 32, 40, 48, 492]) put64(b, k + o, 0xffffffffffffffffn);
      put32(b, k + 60, 0xffffffff);
      const start = performance.now();
      same(b);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });

  test('a data fork over 16 MiB is checked like any other, and the field agrees with the step', () => {
    const n = 17 << 20;
    const big = image(new Uint8Array(n).fill(0xa5), [[[0x80000005, 0, 1, 0, n]]]);
    const k = big.length - 512;
    put32(big, k + 80, 2);
    put32(big, k + 84, 32);
    put32(big, k + 88, crc32(big.subarray(0, n)));
    const val = () => parse(big, 'en').fields.find((f) => f.name === 'Data checksum');
    expect(say(big).at(-2)).toContain('they match');
    expect(val()?.val).toEndWith(' · valid');
    same(big);
    big[n - 1]! ^= 1;
    expect(say(big).at(-2)).toContain('they differ, so the data fork is damaged');
    expect(val()).toMatchObject({ bad: 'value', val: expect.stringContaining('MISMATCH') });
    same(big);
  });

  test('every chunk counts, past any cap: the last chunk is the real last one', () => {
    const n = 20_005;
    const b = image(new Uint8Array(n), [Array.from({ length: n }, (_, i): [number, number, number, number, number] => [1, i, 1, i, 1])], n);
    const s = say(b);
    expect(s.find((x) => x.startsWith('Entry 0'))).toContain(`lists 20,005 chunks: 20,005 raw`);
    expect(at(b).at(-3)).toEqual([n - 1, 1]);
    expect(s.at(-3)).toContain('Read the other 20,004 chunks with data the same way, in table order: 20,005 bytes in all. The last is at 0x4E24');
    same(b);
  });

  test('a signature is read only from the chunk’s own bytes', () => {
    const data = new Uint8Array([0x78, 0xda, 0x63, 0x60]);
    const b = image(data, [[[0x80000005, 0, 1, 0, 1], [0x80000005, 1, 1, 1, 3]]]);
    expect(say(b)[11]).toContain('They start 78, which is not a zlib header');
    same(b);
  });
});
