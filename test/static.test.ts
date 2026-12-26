import { expect, test } from 'bun:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cacheFor, loadSite, serve } from '../src/server/static';

test('cache headers: hashed assets for a year, the worker fresh, pages revalidated', () => {
  expect(cacheFor('assets/main-04d0kme2.js', 600)).toContain('immutable');
  expect(cacheFor('assets/main.js', 600)).toBe('public, max-age=0, must-revalidate, s-maxage=600');
  expect(cacheFor('sw.js', 600)).toBe('no-cache');
  expect(cacheFor('png/index.html', 60)).toContain('s-maxage=60');
});

test('files are served from memory with ETag, 304 and gzip', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fa-'));
  await mkdir(join(root, 'png'));
  const html = '<!doctype html>' + 'x'.repeat(5000);
  await writeFile(join(root, 'png', 'index.html'), html);
  const site = await loadSite(root, 600);
  const e = site.get('png/index.html')!;
  expect(e.type).toStartWith('text/html');
  const plain = serve(e, new Request('http://x/png/'));
  expect(await plain.text()).toBe(html);
  const gz = serve(e, new Request('http://x/png/', { headers: { 'accept-encoding': 'gzip, br' } }));
  expect(gz.headers.get('content-encoding')).toBe('gzip');
  expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await gz.arrayBuffer())))).toBe(html);
  expect(serve(e, new Request('http://x/png/', { headers: { 'if-none-match': e.etag } })).status).toBe(304);
  expect(serve(e, new Request('http://x/png/', { headers: { 'if-none-match': `"x", W/${e.etag}` } })).status).toBe(304);
  expect(serve(e, new Request('http://x/png/', { headers: { 'if-none-match': '"other"' } })).status).toBe(200);
});

test('Markdown for agents and sample files stay out of search results; pages do not', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fa-'));
  await mkdir(join(root, 'avif'));
  await mkdir(join(root, 'samples/avif'), { recursive: true });
  for (const f of ['llms.txt', 'llms-full.txt', 'avif/llms.txt', 'avif/index.md', 'samples/avif/avif.ksy', 'avif/index.html', 'notes.txt']) await writeFile(join(root, f), 'x');
  const site = await loadSite(root, 600);
  const robots = (path: string) => serve(site.get(path)!, new Request('http://x/' + path)).headers.get('x-robots-tag');
  for (const f of ['llms.txt', 'llms-full.txt', 'avif/llms.txt', 'avif/index.md', 'samples/avif/avif.ksy']) expect(robots(f)).toBe('noindex');
  for (const f of ['avif/index.html', 'notes.txt']) expect(robots(f)).toBeNull();
});
