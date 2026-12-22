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
    // search results show about 160 characters
    expect([...p.description].length, `${p.slug}/${p.lang}`).toBeLessThanOrEqual(160);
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

// The pillar posts and the original-data post: both languages, a real length, and an FAQ at the end.
const PILLARS = ['file-signatures-guide', 'pe-elf-macho-compared', 'container-formats-chunks-boxes-atoms', 'compression-inside-files', 'file-metadata-and-privacy', 'file-forensics-overlays-polyglots-carving'];
const FAQ_HEADING = { en: 'Frequently asked questions', tr: 'Sık sorulan sorular' } as const;

test('pillar posts are 1800-3000 words in every language and end with a 3-5 question FAQ', async () => {
  const posts = await loadPosts();
  for (const slug of [...PILLARS, 'smallest-valid-files']) {
    for (const lang of LANGS) {
      const p = posts.find((x) => x.slug === slug && x.lang === lang);
      expect(p, `${slug}/${lang}`).toBeDefined();
      if (PILLARS.includes(slug)) {
        expect(p!.words, `${slug}/${lang} words`).toBeGreaterThanOrEqual(1800);
        expect(p!.words, `${slug}/${lang} words`).toBeLessThanOrEqual(3000);
      }
      expect(p!.toc.at(-1)?.text, `${slug}/${lang} last section`).toBe(FAQ_HEADING[lang]);
      const faq = p!.md.slice(p!.md.lastIndexOf(`## ${FAQ_HEADING[lang]}`));
      const qs = faq.match(/^### .+\?$/gm) ?? [];
      expect(qs.length, `${slug}/${lang} FAQ questions`).toBeGreaterThanOrEqual(3);
      expect(qs.length, `${slug}/${lang} FAQ questions`).toBeLessThanOrEqual(5);
    }
  }
});

test('internal links in posts stay in the post language and point at pages that exist', async () => {
  const { CATEGORIES } = await import('../src/formats');
  const posts = await loadPosts();
  const pages = new Set(['', 'compare', 'blog', ...FORMATS.map((f) => f.key), ...CATEGORIES.map((c) => c.key), ...posts.map((p) => 'blog/' + p.slug)]);
  for (const p of posts) {
    for (const [, href] of p.md.matchAll(/\]\((\/[^)\s#]*)/g)) {
      const prefix = p.lang === 'en' ? '/' : `/${p.lang}/`;
      expect(href!.startsWith(prefix), `${p.slug}/${p.lang}: ${href}`).toBe(true);
      if (p.lang === 'en') expect(LANGS.some((l) => l !== 'en' && href!.startsWith(`/${l}/`)), `${p.slug}/en: ${href}`).toBe(false);
      const path = href!.slice(prefix.length).replace(/\/$/, '');
      // the dictionaries (/magic/, /pattern/, /glossary/) are their own pages; check the URL scheme they use
      if (/^(magic|pattern|glossary)(\/|$)/.test(path)) {
        expect(path, `${p.slug}/${p.lang}: ${href}`).toMatch(/^(magic(\/[0-9a-f]{2}(-[0-9a-f]{2})*)?|pattern(\/[a-z0-9-]+)?|glossary(\/[a-z0-9-]+)?)$/);
        continue;
      }
      expect(pages.has(path), `${p.slug}/${p.lang}: ${href}`).toBe(true);
    }
  }
});

test('every hex dump line quoted in a post matches the bytes of a sample file at that offset', async () => {
  const samples: Uint8Array[] = [];
  for await (const f of new Bun.Glob('**/*').scan({ cwd: 'samples' })) {
    if (/\.(ksy|hexpat|json)$/.test(f)) continue;
    samples.push(new Uint8Array(await Bun.file(`samples/${f}`).arrayBuffer()));
  }
  // the forensics post builds a PNG+ZIP polyglot from two samples
  const png = new Uint8Array(await Bun.file('samples/png/sample.png').arrayBuffer());
  const zip = new Uint8Array(await Bun.file('samples/zip/sample.zip').arrayBuffer());
  const poly = new Uint8Array(png.length + zip.length);
  poly.set(png);
  poly.set(zip, png.length);
  samples.push(poly);
  const posts = await loadPosts();
  let lines = 0;
  for (const p of posts) {
    for (const [, block] of p.md.matchAll(/```[a-z]*\n([\s\S]*?)```/g)) {
      for (const line of block!.split('\n')) {
        const m = /^(?:[A-Za-z-]+\s+)?([0-9a-f]{8}): (.{39})/.exec(line);
        if (!m) continue;
        const o = parseInt(m[1]!, 16);
        const hex = m[2]!.replace(/\s+/g, '');
        const want = Uint8Array.from(hex.match(/../g)!.map((x) => parseInt(x, 16)));
        const hit = samples.some((s) => s.length >= o + want.length && want.every((v, i) => s[o + i] === v));
        expect(hit, `${p.slug}/${p.lang}: ${line}`).toBe(true);
        lines++;
      }
    }
  }
  expect(lines).toBeGreaterThan(50);
});

test('the smallest files from the original-data post parse cleanly', async () => {
  const { parse } = await import('../src/formats');
  const files: [string, number[]][] = [
    ['wasm', [0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]],
    ['zip', [0x50, 0x4b, 5, 6, ...Array(18).fill(0)]],
    ['gzip', [0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ['gif', [...'GIF89a'].map((c) => c.charCodeAt(0)).concat([1, 0, 1, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b])],
    ['tga', [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 24, 0, 0, 0, 0]],
  ];
  const sizes: Record<string, number> = { wasm: 8, zip: 22, gzip: 20, gif: 29, tga: 21 };
  for (const [key, bytes] of files) {
    const b = Uint8Array.from(bytes);
    expect(b.length, key).toBe(sizes[key]!);
    const m = parse(b, 'en');
    expect(FORMATS.find((f) => f.match(b))?.key, key).toBe(key);
    expect(m.err, key).toBe('');
    expect(m.short, key).toBeUndefined();
    expect(m.fields.some((f) => f.bad || f.cut !== undefined), key).toBe(false);
  }
});

test('posts with a visible FAQ carry FAQPage JSON-LD with the same questions and answers', async () => {
  const { postFaq } = await import('../src/site/blog');
  const { postPage } = await import('../src/site/page');
  const posts = await loadPosts();
  for (const lang of LANGS) {
    const p = posts.find((x) => x.slug === 'file-signatures-guide' && x.lang === lang)!;
    const faq = postFaq(p);
    expect(faq.map((x) => x.q)).toEqual((p.md.slice(p.md.lastIndexOf(`## ${FAQ_HEADING[lang]}`)).match(/^### .+\?$/gm) ?? []).map((q) => q.slice(4)));
    for (const x of faq) expect(x.a.length, x.q).toBeGreaterThan(20);
    const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(await postPage(lang, p))![1]!)['@graph'] as Record<string, unknown>[];
    const node = graph.find((x) => x['@type'] === 'FAQPage') as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(node.mainEntity.map((x) => [x.name, x.acceptedAnswer.text])).toEqual(faq.map((x) => [x.q, x.a]));
  }
  // a post without an FAQ gets none
  const plain = posts.find((x) => x.slug === 'magic-numbers' && x.lang === 'en')!;
  expect(postFaq(plain)).toEqual([]);
  expect(await postPage('en', plain)).not.toContain('FAQPage');
});

test('inline code in posts wraps on narrow screens, and the identify result keeps no template whitespace', async () => {
  const css = await Bun.file(new URL('../src/site/style.css', import.meta.url)).text();
  expect(css).toMatch(/\.prose :not\(pre\)>code\{[^}]*overflow-wrap:anywhere/);
  expect(css).toMatch(/#idt-out\{white-space:normal\}/);
});

test('Blog sits in the header; the dictionary and compare links are named icons with a tooltip', async () => {
  for (const f of ['dist/index.html', 'dist/tr/index.html']) {
    const file = Bun.file(new URL(`../${f}`, import.meta.url));
    if (!(await file.exists())) continue;
    const html = await file.text();
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
    expect(header).toContain('class="lang hblog"');
    const nav = html.slice(html.indexOf('class="band cnav"'), html.indexOf('</nav>'));
    expect(nav).not.toContain('>Blog<');
    const icons = [...nav.matchAll(/<a class="ni"[^>]*aria-label="([^"]+)" data-tip="([^"]+)"[^>]*><svg[^>]*>(.*?)<\/svg><\/a>/g)];
    expect(icons.length).toBe(4);
    for (const [, label, tip, svg] of icons) { expect(tip).toBe(label); expect(svg).toMatch(/^<(path|rect)/); }
  }
});
