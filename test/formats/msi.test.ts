import { describe, expect, test } from 'bun:test';
import { msi, msiEntries, msiMatch, msiName, stringRefs } from '../../src/formats/msi';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** Packs a table name as MSI does; '!' is the table mark. */
const packed = (s: string) => [...s].map((c) => (c === '!' ? 0x4840 : 0x4800 + '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._'.indexOf(c)));
/** A made-up compound file with 512-byte sectors: FAT, directory, then every stream in sectors of its own, zero-padded to 4,096 bytes. */
function cfb(streams: [string | number[], Uint8Array][], rootTime = 0n) {
  const dirs = Math.ceil((streams.length + 1) / 4);
  const datas = streams.map(([, d]) => (d.length >= 4096 ? d : Uint8Array.from({ ...d, length: 4096 }, (x) => x ?? 0)));
  const rest = dirs + datas.reduce((n, d) => n + Math.ceil(d.length / 512), 0);
  const fats = Math.max(2, Math.ceil(rest / 127));
  const total = fats + rest;
  const b = new Uint8Array(512 * (1 + total));
  const v = new DataView(b.buffer);
  b.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  for (const [o, x] of [[24, 0x3e], [26, 3], [28, 0xfffe], [30, 9], [32, 6]] as const) v.setUint16(o, x, true);
  for (const [o, x] of [[44, fats], [48, fats], [56, 4096], [60, 0xfffffffe], [68, 0xfffffffe]] as const) v.setUint32(o, x, true);
  b.fill(0xff, 76, 512);
  for (let i = 0; i < fats; i++) v.setUint32(76 + 4 * i, i, true);
  b.fill(0xff, 512, 512 * (1 + fats));
  const link = (s: number, next: number) => v.setUint32(512 + 4 * s, next, true);
  const run = (s: number, n: number) => {
    for (let i = 0; i < n; i++) link(s + i, i + 1 < n ? s + i + 1 : 0xfffffffe);
    return s + n;
  };
  for (let i = 0; i < fats; i++) link(i, 0xfffffffd);
  let s = run(fats, dirs);
  const entry = (i: number, name: number[], type: number, right: number, child: number, start: number, size: number) => {
    const o = 512 * (1 + fats) + 128 * i;
    name.forEach((c, k) => v.setUint16(o + 2 * k, c, true));
    v.setUint16(o + 64, 2 * name.length + 2, true);
    b[o + 66] = type;
    [0xffffffff, right, child].forEach((x, k) => v.setUint32(o + 68 + 4 * k, x, true));
    v.setUint32(o + 116, start, true);
    v.setUint32(o + 120, size, true);
    return o;
  };
  const root = entry(0, [...'Root Entry'].map((c) => c.charCodeAt(0)), 5, 0xffffffff, 1, 0xfffffffe, 0);
  b.set([0x84, 0x10, 0x0c, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46], root + 80);
  v.setBigUint64(root + 108, rootTime, true);
  streams.forEach(([name], i) => {
    entry(i + 1, typeof name === 'string' ? packed(name) : name, 2, i + 1 < streams.length ? i + 2 : 0xffffffff, 0xffffffff, s, datas[i]!.length);
    b.set(datas[i]!, 512 * (s + 1));
    s = run(s, Math.ceil(datas[i]!.length / 512));
  });
  return b;
}
/** A string pool of code page `cp` with one entry per length. */
const pool = (cp: number, lens: number[]) => new Uint8Array(new Uint32Array([cp, ...lens.map((n) => (1 << 16) | n)]).buffer);
/** SummaryInformation with [id, type, value bytes] properties. */
function sumInfo(props: [number, number, number[]][]) {
  const b = new Uint8Array(56 + props.length * 32);
  const v = new DataView(b.buffer);
  v.setUint16(0, 0xfffe, true);
  v.setUint32(44, 48, true);
  v.setUint32(52, props.length, true);
  props.forEach(([id, type, val], i) => {
    const p = 8 + 8 * props.length + 24 * i;
    v.setUint32(56 + 8 * i, id, true);
    v.setUint32(60 + 8 * i, p, true);
    v.setUint32(48 + p, type, true);
    b.set(val, 52 + p);
  });
  return b;
}
const SUMMARY = [5, ...'SummaryInformation'].map((c) => (typeof c === 'number' ? c : c.charCodeAt(0)));
const ticks = (iso: string) => BigInt(Date.parse(iso) + 11_644_473_600_000) * 10_000n;
const check = (b: Uint8Array) => {
  const m = run(msi, b);
  return diagnose(m, b, translator('en')).status;
};

describe('msi', () => {
  test('a last sector without its padding loses nothing; a missing stream byte is still a cut', () => {
    const data = new Uint8Array(4200).fill(65);
    const full = cfb([['!_StringPool', pool(1252, [4199, 1])], ['!_StringData', data]]);
    expect(msiMatch(full)).toBe(true);
    expect(check(full)).toBe('healthy');
    const end = full.length - 512 + (4200 % 512);
    const b = full.subarray(0, end);
    const m = run(msi, b);
    expectCoverage(m, b.length);
    const f = field(m, '!_StringData')!;
    expect([f.n, f.o + f.n]).toEqual([4200, end]);
    expect(f.desc).toContain('only the padding is missing');
    expect(field(run(msi, b, 'tr'), '!_StringData')?.desc).toContain('yalnızca dolgu eksik');
    expect(m.soft).toBe(true);
    expect(check(b)).toBe('suspicious');
    const c = full.subarray(0, end - 1);
    const mc = run(msi, c);
    expectCoverage(mc, c.length);
    expect(field(mc, '!_StringData')?.n).toBe(4199);
    expect(mc.soft).toBeUndefined();
    expect(check(c)).toBe('broken');
    expect(check(full.subarray(0, 512 * 3 + 200))).toBe('broken'); // inside the directory
  });

  test('many streams on one sector chain are damage, and are read fast', () => {
    const n = 1600;
    const b = cfb(Array.from({ length: n }, (_, i) => [[...`S${i}`].map((c) => c.charCodeAt(0)), new Uint8Array(1)]));
    expect(check(b)).toBe('healthy');
    const v = new DataView(b.buffer);
    const dir = 512 * (1 + v.getUint32(48, true));
    const first = v.getUint32(dir + 128 + 116, true);
    for (let i = 0; i < n; i++) {
      if (i) v.setUint32(512 + 4 * (first + 8 * i - 1), first + 8 * i, true); // the chain of stream i - 1 runs on into stream i
      v.setUint32(dir + 128 * (i + 1) + 116, first, true);
      v.setUint32(dir + 128 * (i + 1) + 120, n * 4096, true);
    }
    const t0 = performance.now();
    expect(check(b)).toBe('broken');
    expect(performance.now() - t0).toBeLessThan(700);
  });
  test('strings are decoded in the code page the pool names', () => {
    const first = (cp: number, bytes: number[]) => {
      const m = run(msi, cfb([['!_StringPool', pool(cp, [bytes.length])], ['!_StringData', new Uint8Array(bytes)]]));
      return [field(m, '!_StringData')!.val.split(', ')[0], field(m, '!_StringPool')!.val.split(' · ')[1]];
    };
    const mu = [0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72];
    expect(first(1252, mu)).toEqual(['"Müller"', 'code page 1252']);
    expect(first(0x80000000 + 1252, mu)).toEqual(['"Müller"', 'code page 1252']); // the top bit is the reference width
    expect(first(1251, [0xcd, 0xc8, 0xc8])).toEqual(['"НИИ"', 'code page 1251']);
    expect(first(932, [0x82, 0xa0])).toEqual(['"あ"', 'code page 932']);
    expect(first(65001, [0xc3, 0xbc])).toEqual(['"ü"', 'code page 65001']);
    const say = '; text outside ASCII is shown as UTF-8 when it is valid UTF-8, else as Windows-1252';
    expect(first(0, [0xc3, 0xbc])).toEqual(['"ü"', 'code page 0 (none named)' + say]);
    expect(first(0, [0xfc])).toEqual(['"ü"', 'code page 0 (none named)' + say]);
    expect(first(0, [0x61])).toEqual(['"a"', 'code page 0 (none named)']);
    expect(first(12345, [0xfc])).toEqual(['"ü"', 'code page 12345, which this site cannot decode' + say]);
  });

  test('every string of the pool is counted and can be referred to', () => {
    const refs = new Uint8Array(new Uint16Array([12_000, 1, 12_001]).buffer);
    const m = run(msi, cfb([['!_StringPool', pool(1252, Array(12_000).fill(1))], ['!_StringData', Uint8Array.from({ length: 12_000 }, (_, i) => (i === 11_999 ? 90 : 65))], ['!_Tables', refs]]));
    expect(field(m, '!_StringPool')?.val).toStartWith('12000 strings');
    expect(field(m, '!_Tables')?.val).toStartWith('Z, A, ?');
  });

  test('summary information: its own code page and real dates', () => {
    const date = [...new Uint8Array(new BigUint64Array([ticks('2019-11-08T03:21:50Z')]).buffer)];
    const str = (...x: number[]) => [x.length + 1, 0, 0, 0, ...x, 0];
    const val = (cp: number[]) => field(run(msi, cfb([[SUMMARY, sumInfo([[4, 30, str(0xcd, 0xc8)], [1, 2, cp], [12, 64, date]])]])), '[5]SummaryInformation')?.val;
    expect(val([0xe3, 4])).toBe('Author: НИ · Created: 2019-11-08T03:21:50Z');
    expect(val([0, 0])).toStartWith('Author: ÍÈ · Created: 2019-11-08T03:21:50Z · code page 0 (none named); ');
  });

  test('directory entries show their times', () => {
    const m = run(msi, cfb([['!A', new Uint8Array(4096)]], ticks('2021-03-19T18:05:37Z')));
    expect(field(m, 'Created and modified')?.val).toBe('not set, 2021-03-19T18:05:37Z');
  });

  test('sample: header, FAT, directory, streams decoded, mini stream', async () => {
    const b = await load('msi/sample.msi');
    expect(msiMatch(b)).toBe(true);
    const m = run(msi, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Sector shift')?.val).toBe('9 · 512-byte sectors');
    expect(field(m, '[5]SummaryInformation')?.val).toMatch(/^Title: Installation Database · Subject: File Anatomy sample · Author: File Anatomy · Template: x64;1033/);
    expect(field(m, '!_StringData')?.val).toMatch(/^"Property", "Value", "ProductName"/);
    expect(field(m, '!_Tables')?.val).toBe('Property');
    expect(field(m, '!Property')?.val).toBe('ProductName = File Anatomy, ProductVersion = 1.0.0');
    expect(m.fields.find((f) => f.name === 'CLSID' && f.val.includes('Windows Installer'))).toBeDefined();
  });

  test('stream names and contents', async () => {
    expect(msiName(String.fromCharCode(0x4840, 0x3800 + 63 + (10 << 6)))).toBe('!_A');
    const b = await load('msi/sample.msi');
    expect(archiveEntries('MSI', b)).toEqual(msiEntries(b));
    expect(msiEntries(b).map((e) => e.path).sort()).toEqual(['!Property', '!_StringData', '!_StringPool', '!_Tables', '[5]SummaryInformation']);
  });

  test('string references are 3 bytes wide when the pool says so', () => {
    const x = new Uint8Array([1, 0, 1, 2, 0, 0]);
    expect(stringRefs(new Uint8Array([0xe4, 4, 0, 0]), x)).toEqual([1, 0x201, 0]);
    expect(stringRefs(new Uint8Array([0xe4, 4, 0, 0x80]), x)).toEqual([0x10001, 2]);
  });

  test('matcher: MSI only', async () => {
    for (const f of FORMATS) if (f.key !== 'msi') expect(msiMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('msi/sample.msi');
    for (let n = 0; n <= b.length; n += 13) expectCoverage(run(msi, b.subarray(0, n)), n);
    for (const c of mutations(b, 400)) {
      expectCoverage(run(msi, c), c.length);
      msiEntries(c);
    }
  });
});
