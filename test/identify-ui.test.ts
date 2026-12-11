import { afterAll, expect, test } from 'bun:test';
import { ID_COUNT, ID_MAX } from '../src/site/identify';

// show() writes into #idt-out; a minimal document stands in for the page
const out = { innerHTML: '' };
(globalThis as Record<string, unknown>).document = { documentElement: { lang: 'en' }, body: { dataset: {} }, getElementById: () => out };
const { show } = await import('../src/client/actions/identify');
afterAll(() => delete (globalThis as Record<string, unknown>).document);

test('an empty file says so instead of asking for hex', () => {
  show([], 0, null);
  expect(out.innerHTML).toContain('This file is empty.');
  show([], 0);
  expect(out.innerHTML).toContain('Type some bytes in hex.');
});

test('a capped count reads "10,000+" and a file past ID_MAX says only the first part was searched', () => {
  show([{ kind: 'pat', name: '00 zero padding', at: 4, count: ID_COUNT, home: true, p: 'pattern/#zero-padding' }], ID_MAX + 1, null);
  expect(out.innerHTML).toContain('10,000+ times');
  expect(out.innerHTML).toContain('Only the first 16 MB was searched.');
  show([{ kind: 'pat', name: 'DEADBEEF', at: 0, count: 2, home: true, p: 'pattern/deadbeef/' }], 8);
  expect(out.innerHTML).toContain('2 times');
  expect(out.innerHTML).not.toContain('searched');
});

test('typed hex with an odd number of digits says the last half byte was ignored', () => {
  show([], 1, undefined, true);
  expect(out.innerHTML).toContain('The last half byte (one hex digit) was ignored.');
  show([], 1);
  expect(out.innerHTML).not.toContain('half byte');
});
