import { expect, test } from 'bun:test';
import { blockSizes, byteClass, byteMap, Cls, d2xy, entropySeries, graphWindow, mapLayout, squarify, xy2d } from '../src/core/viz';
import { parse } from '../src/formats';
import { pct } from '../src/view/viz';
import { load } from './helpers';

test('entropy: one repeated value is 0 bits, all 256 values equally often is 8', () => {
  expect([...entropySeries(new Uint8Array(1024), 256)]).toEqual([0, 0, 0, 0]);
  const uniform = Uint8Array.from({ length: 512 }, (_, i) => i & 255);
  const e = entropySeries(uniform, 256);
  expect(e.length).toBe(2);
  for (const h of e) expect(h).toBeCloseTo(8, 5);
  // two values half and half: 1 bit; the short last window counts only its own bytes
  expect(entropySeries(Uint8Array.from([0, 1, 0, 1, 7]), 4)[0]).toBeCloseTo(1, 5);
  expect(entropySeries(Uint8Array.from([0, 1, 0, 1, 7]), 4)[1]).toBe(0);
});

test('the graph window keeps about 1024 points and at least 256 bytes', () => {
  expect(graphWindow(100)).toBe(256);
  expect(graphWindow(50_000_000)).toBe(48829);
  expect(Math.ceil(50_000_000 / graphWindow(50_000_000))).toBeLessThanOrEqual(1024);
});

test('Hilbert d2xy and xy2d are inverse, neighbours along the curve touch, and every cell is visited once', () => {
  for (const side of [2, 4, 16, 64]) {
    const seen = new Set<number>();
    let prev: [number, number] | null = null;
    for (let d = 0; d < side * side; d++) {
      const [x, y] = d2xy(side, d);
      expect(xy2d(side, x, y)).toBe(d);
      seen.add(y * side + x);
      if (prev) expect(Math.abs(prev[0] - x) + Math.abs(prev[1] - y)).toBe(1);
      prev = [x, y];
    }
    expect(seen.size).toBe(side * side);
  }
  expect(d2xy(4, 0)).toEqual([0, 0]);
  expect(d2xy(4, 15)).toEqual([3, 0]);
});

test('byte classes and the byte map layout', () => {
  expect([0, 255, 65, 10, 0x7f, 0x80].map(byteClass)).toEqual([Cls.Zero, Cls.Ff, Cls.Ascii, Cls.Low, Cls.Low, Cls.High]);
  expect(mapLayout(10)).toEqual({ side: 8, block: 1 });
  expect(mapLayout(1000)).toEqual({ side: 32, block: 1 });
  expect(mapLayout(512 * 512 + 1)).toEqual({ side: 512, block: 2 });
  const b = new Uint8Array(100).fill(65);
  b.fill(0, 0, 10);
  const map = byteMap(b);
  expect(map.side).toBe(16);
  expect(map.cls[0]).toBe(Cls.Zero);
  expect(map.cls[50]).toBe(Cls.Ascii);
  expect(map.cls[200]).toBe(Cls.None);
  // a block takes its most common class
  const big = byteMap(new Uint8Array(512 * 512 * 3).fill(0x41).fill(0xff, 0, 2));
  expect(big.block).toBe(3);
  expect(big.cls[0]).toBe(Cls.Ff);
  expect(big.cls[1]).toBe(Cls.Ascii);
});

test('the treemap fills its rectangle, every area proportional to its value', () => {
  const vals = [60, 25, 8, 4, 2, 1];
  const r = { x: 0, y: 0, w: 300, h: 200 };
  const rs = squarify(vals, r);
  expect(rs.length).toBe(vals.length);
  const total = vals.reduce((a, v) => a + v, 0);
  let sum = 0;
  for (const [i, q] of rs.entries()) {
    sum += q.w * q.h;
    expect(q.w * q.h).toBeCloseTo((vals[i]! / total) * 60000, 6);
    expect(q.x).toBeGreaterThanOrEqual(-1e-9);
    expect(q.y).toBeGreaterThanOrEqual(-1e-9);
    expect(q.x + q.w).toBeLessThanOrEqual(300 + 1e-9);
    expect(q.y + q.h).toBeLessThanOrEqual(200 + 1e-9);
  }
  expect(sum).toBeCloseTo(60000, 6);
});

test('block sizes: largest first, the rest in one bucket, data bytes counted', async () => {
  const b = await load('png/sample.png');
  const m = parse(b);
  const all = blockSizes(m);
  expect(all.total).toBe(b.length);
  expect(all.other).toBeNull();
  for (let i = 1; i < all.top.length; i++) expect(all.top[i - 1]!.n).toBeGreaterThanOrEqual(all.top[i]!.n);
  expect(all.dat).toBe(m.fields.filter((f) => f.k === 'dat').reduce((a, f) => a + f.n, 0));
  const capped = blockSizes(m, 2);
  expect(capped.top.length).toBe(2);
  expect(capped.other!.count).toBe(m.groups.length - 2);
  expect(capped.top[0]!.n + capped.top[1]!.n + capped.other!.n).toBe(b.length);
  expect(m.groups[capped.top[0]!.gi]!.fs[0]).toBe(capped.top[0]!.f);
});

test('percents follow the locale: 29.9% in English, %29,9 in Turkish', () => {
  expect(pct(299, 1000, 'en')).toBe('29.9%');
  expect(pct(299, 1000, 'tr')).toBe('%29,9');
  expect(pct(18, 100, 'tr')).toBe('%18');
  expect(pct(1, 1000, 'en')).toBe('0.1%');
  expect(pct(0, 0, 'en')).toBe('0%');
});
