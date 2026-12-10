import { expect, test } from 'bun:test';
import { mapSvg } from '../src/view/map';
import { load } from './helpers';
import { parse } from '../src/formats';

test('the map has one node per field, region and the file, with field indexes to select', async () => {
  const b = await load('png/sample.png');
  const m = parse(b);
  const svg = mapSvg(m, 'sample.png', b.length, 'en');
  expect(svg.match(/class="mn /g)!.length).toBe(m.fields.length + m.groups.length + 1);
  for (const i of [0, m.fields.length - 1]) expect(svg).toContain(`data-f="${i}"`);
  expect(svg).toContain('role="img"');
});

test('a huge model is capped and says how much is left out', () => {
  const fields = Array.from({ length: 5000 }, (_, i) => ({ o: i, n: 1, k: 'dat' as const, name: 'f' + i, val: '', desc: '', gi: Math.floor(i / 100) }));
  const groups = Array.from({ length: 50 }, (_, g) => ({ name: 'g' + g, o: g * 100, n: 100, fs: Array.from({ length: 100 }, (_, j) => g * 100 + j) }));
  const svg = mapSvg({ fmt: 'test', fields, groups } as never, 'x', 5000, 'en');
  expect(svg.match(/class="mn /g)!.length).toBeLessThan(2700);
  expect(svg).toContain('more fields');
});
