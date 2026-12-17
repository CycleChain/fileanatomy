import { expect, test } from 'bun:test';
import { FORMATS } from '../src/formats';
import { loadPosts } from '../src/site/blog';
import { blogPage, BLOG_PER_PAGE, blogPages, formatPage, pathOf, SITE } from '../src/site/page';

const posts = await loadPosts();
const head = (html: string, re: RegExp) => re.exec(html)?.[1];

test('the blog index is split into pages of BLOG_PER_PAGE posts, page 1 at /blog/', async () => {
  for (const lang of ['en', 'tr'] as const) {
    const mine = posts.filter((p) => p.lang === lang);
    const n = blogPages(lang, posts);
    expect(n).toBe(Math.max(1, Math.ceil(mine.length / BLOG_PER_PAGE)));
    const seen: string[] = [];
    for (let i = 1; i <= n; i++) {
      const html = await blogPage(lang, posts, i);
      const slug = i === 1 ? 'blog' : `blog/page/${i}`;
      const url = SITE + pathOf(lang, slug);
      // self-canonical: every page is indexable on its own
      expect(head(html, /<link rel="canonical" href="([^"]+)"/)).toBe(url);
      expect(html).toContain(`hreflang="${lang === 'en' ? 'tr' : 'en'}" href="${SITE + pathOf(lang === 'en' ? 'tr' : 'en', slug)}"`);
      // titles and descriptions differ per page
      const title = head(html, /<title>([^<]+)<\/title>/)!;
      expect(title).toMatch(i === 1 ? (lang === 'en' ? /^File format blog ·/ : /^Dosya formatı blogu ·/) : new RegExp(`${i}`));
      expect(title.length).toBeLessThanOrEqual(60);
      const desc = head(html, /<meta name="description" content="([^"]+)"/)!;
      expect(desc.length).toBeGreaterThanOrEqual(100);
      expect(desc.length).toBeLessThanOrEqual(160);
      // crawlable prev/next links, in the head and in the page
      if (i > 1) expect(html).toContain(`<link rel="prev" href="${SITE + pathOf(lang, i === 2 ? 'blog' : `blog/page/${i - 1}`)}">`);
      else expect(html).not.toContain('rel="prev"');
      if (i < n) expect(html).toContain(`<link rel="next" href="${SITE + pathOf(lang, `blog/page/${i + 1}`)}">`);
      else expect(html).not.toContain('rel="next"');
      if (n > 1) expect(html).toContain('<nav class="pager"');
      const cards = [...html.matchAll(/<article class="pcard">[^]*?<h2><a href="[^"]*">([^<]+)<\/a>/g)].map((m) => m[1]!);
      expect(cards.length).toBe(Math.min(BLOG_PER_PAGE, mine.length - (i - 1) * BLOG_PER_PAGE));
      seen.push(...cards);
      // the page's Blog node lists only its own posts
      const graph = JSON.parse(head(html, /<script type="application\/ld\+json">(.*?)<\/script>/s)!)['@graph'] as { '@type': string; blogPost?: unknown[] }[];
      expect(graph.find((x) => x['@type'] === 'Blog')!.blogPost!.length).toBe(cards.length);
    }
    expect(seen.length).toBe(mine.length);
    expect(new Set(seen).size).toBe(mine.length);
  }
});

test('a format page links the posts that name it, in its own language', async () => {
  const bmp = FORMATS.find((f) => f.key === 'bmp')!;
  const bytes = new Uint8Array(await Bun.file(`samples/${bmp.sample}`).arrayBuffer());
  const tr = await formatPage('tr', bmp, bytes, posts);
  expect(tr).toContain('<h2 id="posts-h">Blogda</h2>');
  expect(tr).toContain('/tr/blog/why-bmp-images-are-stored-upside-down/');
  expect(tr).not.toContain('"/blog/why-bmp');
  expect(await formatPage('en', bmp, bytes)).not.toContain('id="posts-h"');
});
