import { expect, test } from 'bun:test';
import { blockRange } from '../src/client/virtual';
import { rebase } from '../src/client/actions/viewer';
import { fieldList, findFields, hexRowCount, hexRows, hexView, listItems, listRows, LIST_MAX, windowSize } from '../src/view/render';
import type { Model } from '../src/core/model';

test('blockRange finds the blocks overlapping a span', () => {
  const h = [100, 100, 50, 200, 100];
  expect(blockRange(h, 0, 10)).toEqual([0, 0]);
  expect(blockRange(h, 99, 101)).toEqual([0, 1]);
  expect(blockRange(h, 100, 200)).toEqual([1, 1]);
  expect(blockRange(h, 240, 260)).toEqual([2, 3]);
  expect(blockRange(h, -500, 10_000)).toEqual([0, 4]);
  expect(blockRange(h, 10_000, 20_000)).toEqual([4, 4]);
  expect(blockRange([0], 0, 100)).toEqual([0, 0]);
});

const model = (groups: number, per: number) => {
  const fields: Model['fields'] = [];
  const gs: Model['groups'] = [];
  for (let g = 0; g < groups; g++) {
    const fs: number[] = [];
    for (let i = 0; i < per; i++) {
      fs.push(fields.length);
      fields.push({ o: fields.length, n: 1, k: 'dat', name: `f${fields.length}`, val: '', gi: g } as Model['fields'][number]);
    }
    gs.push({ name: `g${g}`, o: fs[0]!, n: per, fs } as Model['groups'][number]);
  }
  return { fmt: 'test', fields, groups: gs } as unknown as Model;
};

test('list rows drawn in slices join to the whole list', () => {
  const m = model(400, 10);
  const items = listItems(m);
  expect(items.filter((i) => i >= 0).length).toBe(LIST_MAX);
  expect(items.at(-1)).toBe(~m.groups.length);
  const cuts = [0, 37, 1000, items.length];
  const parts = cuts.slice(1).map((z, i) => listRows(m, items, cuts[i]!, z, 'en', 5));
  expect(parts.join('')).toBe(fieldList(m, 'en', 5));
});

test('hex rows drawn in slices join to the whole window', () => {
  const m = model(1, 3000);
  const b = new Uint8Array(3000).map((_, i) => i);
  const n = hexRowCount(b.length, 16, 16);
  expect(n).toBe(Math.ceil((3000 - 16) / 16));
  expect(hexRowCount(1 << 20, 0, 16)).toBe(windowSize(16) / 16);
  expect(hexView(m, b, 16, 16, 'en')).toContain(hexRows(m, b, 16, 16, 0, 10) + hexRows(m, b, 16, 16, 10, n));
});

test('list rows carry their place in the whole list, and search reaches fields past the list', () => {
  const m = model(400, 10);
  const items = listItems(m);
  const tail = listRows(m, items, 2000, 2002, 'en');
  expect(tail).toContain('aria-rowindex=2001');
  expect(tail).toContain('aria-rowindex=2002');
  expect(findFields(m, 'F3999')).toEqual([3999]);
  expect(items.includes(3999)).toBe(false);
  expect(findFields(m, '  ')).toEqual([]);
});

test('a column change keeps the byte at the top of the view in the hex window', () => {
  expect(rebase(0, 100, 12)).toBe(0);
  const keep = 15_000; // inside the 16-column window from 0, past the 12-column one
  const base = rebase(0, keep, 12);
  expect(keep).toBeGreaterThanOrEqual(base);
  expect(keep).toBeLessThan(base + windowSize(12));
  expect(rebase(16 * 37, 16 * 40, 12) % 12).toBe(0);
});
