import { expect, test } from 'bun:test';
import { LANGS } from '../src/core/i18n';
import { loadPosts } from '../src/site/blog';
import { FORMATS } from '../src/formats';

test('every post exists in every language, with valid front matter and known formats', async () => {
  const posts = await loadPosts();
  expect(posts.length).toBeGreaterThan(0);
  const slugs = new Set(posts.map((p) => p.slug));
  for (const s of slugs) expect(posts.filter((p) => p.slug === s).map((p) => p.lang).sort()).toEqual([...LANGS].sort());
  for (const p of posts) {
    expect(p.date).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(p.description.length).toBeLessThan(220);
    for (const k of p.formats) expect(FORMATS.some((f) => f.key === k)).toBe(true);
    for (const h of p.toc) expect(p.html).toContain(`id="${h.id}"`);
  }
});

test('code blocks are highlighted and raw HTML (CycleWire markup) passes through', async () => {
  const posts = await loadPosts();
  expect(posts.some((p) => p.html.includes('class="shiki'))).toBe(true);
  expect(posts.some((p) => p.html.includes('cw-on-input="magic#typed"'))).toBe(true);
  for (const p of posts) expect(p.html).not.toContain('<pre><code');
});

test('preset picker rules never reach the blog post list (both use .plist)', async () => {
  const css = await Bun.file(new URL('../src/site/style.css', import.meta.url)).text();
  const rules = css.match(/[^{}]*\.plist[^{]*\{[^}]*position:absolute[^}]*\}/g) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  for (const r of rules) for (const sel of r.slice(0, r.indexOf('{')).split(',')) expect(sel.trim()).toMatch(/^\.psel /);
});
