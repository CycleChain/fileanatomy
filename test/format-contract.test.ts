import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { FORMATS } from '../src/formats';
import type { Format } from '../src/formats';
import { clip } from '../src/site/dict';
import { context, gaps } from '../scripts/format-check';

// Formats no post covers yet. The list only shrinks: a new format ships with its own post.
const NO_POST = ['xlsx', 'pptx', 'apk', 'aac', 'x509', 'dmg', 'msi', 'fbx', 'max3ds', 'gr2'];

const built = existsSync('dist/index.html');

test('a format with nothing behind it misses every piece, source and built', async () => {
  const ctx = await context();
  const none: Format = {
    key: 'zzz', name: 'ZZZ', category: 'images', match: () => false, parser: () => {}, sample: 'zzz/sample.zzz', exts: ['zzz'], mime: 'application/x-zzz',
    summary: () => '', sampleNote: () => '',
  };
  const labels = gaps(none, ctx).map((g) => g.slice(0, g.indexOf(':')));
  const want = ['sample', 'presets', 'kaitai', 'imhex', 'text', 'faq', 'test', 'docs', 'magic', 'blog'];
  if (built) want.push('page en', 'page tr', 'sitemap', 'search en', 'search tr', 'llms en', 'llms tr');
  expect(labels).toEqual(want);
});

test('every format has every piece from parser to page, dictionary and blog', async () => {
  const ctx = await context();
  const missing = FORMATS.flatMap((f) => gaps(f, ctx).filter((g) => !(g.startsWith('blog:') && NO_POST.includes(f.key))).map((g) => `${f.key} ${g}`));
  expect(missing).toEqual([]);
  if (!built) console.warn('dist/ missing: built pages were not checked, run bun run build');
});

test('the posts backlog only shrinks', async () => {
  const ctx = await context();
  for (const k of NO_POST) {
    const f = FORMATS.find((x) => x.key === k);
    expect(f, k).toBeDefined();
    expect(gaps(f!, ctx).some((g) => g.startsWith('blog:')), `${k} has a post now: take it off NO_POST`).toBe(true);
  }
});

test('meta descriptions fit a search result: whole sentences when they fit, else cut at a word', () => {
  const short = 'A short description.';
  expect(clip(short)).toBe(short);
  const two = 'A'.repeat(100) + ' ends here. ' + 'B'.repeat(80) + '.';
  expect(clip(two)).toBe('A'.repeat(100) + ' ends here.');
  const one = ('word '.repeat(50)).trim() + '.';
  const c = clip(one);
  expect([...c].length).toBeLessThanOrEqual(160);
  expect(c).toEndWith('word…');
  expect(clip('ğ'.repeat(170)).length).toBeLessThanOrEqual(160);
});
