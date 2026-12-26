import { expect, test } from 'bun:test';
import { INDEXNOW_KEY, pagesOf } from '../scripts/indexnow';

test('only pages changed on the day are sent to IndexNow', () => {
  const map = '<url><loc>https://x/a/</loc><lastmod>2026-12-26</lastmod></url><url><loc>https://x/b/</loc><lastmod>2026-12-01</lastmod></url><url><loc>https://x/c/</loc></url>';
  expect(pagesOf(map, '2026-12-26')).toEqual(['https://x/a/']);
  expect(pagesOf(map)).toEqual(['https://x/a/', 'https://x/b/', 'https://x/c/']);
  expect(INDEXNOW_KEY).toMatch(/^[a-z0-9-]{8,128}$/);
});
