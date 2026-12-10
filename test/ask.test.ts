import { expect, test } from 'bun:test';
import { progressOf } from '../src/client/actions/ask';

test('model download progress shows the percentage and the GB fetched, total and left', () => {
  const p = { progress: 0.25, text: 'Fetching param cache[3/27]: 256MB fetched. 25% completed, 5 secs elapsed.' };
  expect(progressOf(p, 'en')).toEqual({ pct: 25, line: '0.25 of 1.00 GB · 0.75 GB left' });
  expect(progressOf(p, 'tr').line).toBe('0,25 / 1,00 GB · 0,75 GB kaldı');
  expect(progressOf({ progress: 0.9, text: 'Loading model from cache[20/27]' }, 'en')).toEqual({ pct: 90, line: '' });
  expect(progressOf({ progress: 0, text: 'Fetching param cache[0/27]: 0MB fetched.' }, 'en').line).toBe('');
});
