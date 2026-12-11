import { expect, test } from 'bun:test';
import { diff, diffBytes } from '../src/core/diff';
import { parse } from '../src/formats';
import { load } from './helpers';

const pairs = (r: Uint32Array) => Array.from({ length: r.length / 2 }, (_, i) => [r[2 * i], r[2 * i + 1]]);

test('identical files have no differences', async () => {
  const b = await load('sample.png');
  const d = diff(parse(b, 'en'), b, parse(b.slice(), 'en'), b.slice());
  expect(d.sameFormat).toBe(true);
  expect(d.fields).toEqual([]);
  expect(d.bytes).toBe(0);
  expect(d.ranges.length).toBe(0);
});

test('a changed IHDR width and an IDAT byte show as field changes and byte ranges', async () => {
  const a = await load('sample.png');
  const b = a.slice();
  b[19] ^= 0x01; // low byte of the big-endian width at 16..19
  const ma = parse(a, 'en');
  const idat = ma.fields.find((f) => ma.groups[f.gi]!.name === 'IDAT chunk' && f.k === 'dat')!;
  b[idat.o + 2] ^= 0xff;
  const d = diff(ma, a, parse(b, 'en'), b);
  expect(pairs(d.ranges)).toEqual([[19, 20], [idat.o + 2, idat.o + 3]]);
  expect(d.bytes).toBe(2);
  const width = d.fields.find((c) => c.group === 'IHDR chunk' && c.name === 'Width')!;
  expect(width.a!.val).not.toBe(width.b!.val);
  expect(d.fields.some((c) => c.group === 'IDAT chunk' && c.a && c.b && c.a.o === idat.o)).toBe(true);
  // the stored CRCs no longer match their chunks
  expect(d.fields.filter((c) => c.name === 'CRC-32').length).toBe(2);
});

test('different formats report fields on one side only', async () => {
  const a = await load('sample.png');
  const b = await load('sample.gif');
  const d = diff(parse(a, 'en'), a, parse(b, 'en'), b);
  expect(d.sameFormat).toBe(false);
  expect(d.fields.some((c) => c.a && !c.b)).toBe(true);
  expect(d.fields.some((c) => !c.a && c.b)).toBe(true);
  expect(d.bytes).toBeGreaterThan(0);
});

test('runs coalesce, the tail counts and the list is capped', () => {
  const a = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const b = new Uint8Array([1, 0, 0, 4, 5, 6, 7, 0, 9, 10, 11]);
  expect(pairs(diffBytes(a, b).ranges)).toEqual([[1, 3], [7, 8], [9, 11]]);
  expect(diffBytes(a, b).bytes).toBe(5);
  const c = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 0]);
  expect(pairs(diffBytes(c, a).ranges)).toEqual([[7, 9]]);
  const capped = diffBytes(a, b, 2);
  expect(capped.ranges.length).toBe(4);
  expect(capped.more).toBe(1);
  expect(capped.bytes).toBe(5);
});

test('scans 64 MB in one quick pass', () => {
  const a = new Uint8Array(64 * 1024 * 1024);
  const b = a.slice();
  for (let i = 0; i < 50_000; i++) b[i * 1297] = 1;
  const t0 = performance.now();
  const d = diffBytes(a, b);
  expect(d.bytes).toBe(50_000);
  expect(d.ranges.length).toBe(20_000);
  expect(d.more).toBe(40_000);
  expect(performance.now() - t0).toBeLessThan(1500);
});

test('the table and hex window point at the difference', async () => {
  const { rows, hexPair, summary } = await import('../src/view/compare');
  const a = await load('sample.png');
  const b = a.slice();
  b[19] ^= 0x01;
  const d = diff(parse(a, 'en'), a, parse(b, 'en'), b);
  expect(rows(d, 'en')).toContain('data-a=19 data-b=19 data-n=1');
  expect(summary(d, 'tr')).toContain('değişen byte');
  const hex = hexPair(a, b, 19, 19, 1, 'en');
  expect(hex.match(/class="cd cs"/g)!.length).toBe(2);
  expect(summary(diff(parse(a, 'en'), a, parse(a, 'en'), a), 'en')).toContain('identical');
});

test('the hex window lines the two sides up on the selected offsets', async () => {
  const { hexPair } = await import('../src/view/compare');
  const a = new Uint8Array(0x400);
  const b = new Uint8Array(0x400).fill(0xee);
  const field = [1, 2, 3, 4, 5, 6, 7, 8];
  a.set(field, 0x100);
  b.set(field, 0x205); // the same field, moved and no longer on a row boundary
  const hex = hexPair(a, b, 0x100, 0x205, 8, 'en');
  expect(hex.match(/class="cs"/g)!.length).toBe(16);
  expect(hex).not.toContain('cd cs');
  expect(hexPair(a, b, 0x13, 0x25, 1, 'tr')).toContain('class="cd cs"');
});
