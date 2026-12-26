// Builds the static site into dist/: home, category and format pages in every language,
// the client bundle and the Rust/WASM core (run `bun run build:wasm` first).
import { INDEXNOW_KEY } from './indexnow';
import { cp, mkdir, rm } from 'node:fs/promises';
import { LANGS, translator } from '../src/core/i18n';
import { CATEGORIES, FORMATS } from '../src/formats';
import { formatLlms, searchIndex, sectionLlms, siteLlms } from '../src/site/llms';
import { dictionary, entryMarkdown, firstSentence, sectionName, SECTIONS } from '../src/site/dict';
import { parse } from '../src/formats';
import { ogImage } from '../src/site/og';
import { blogPage, blogPages, categoryPage, comparePage, dictEntryPage, dictIndexPage, entryH1, formatPage, homePage, ogPath, pathOf, postPage, setAssetVersion, SITE } from '../src/site/page';
import { loadPosts } from '../src/site/blog';

const OUT = 'dist';
const WASM = 'wasm/target/wasm32-unknown-unknown/release/fa_core.wasm';
const DISASM = 'wasm/target/wasm32-unknown-unknown/release/fa_disasm.wasm';

await rm(OUT, { recursive: true, force: true });
// Code splitting works by whole files, so a matcher imported from a format's file would bring its parser along.
// The matchers are therefore bundled alone first, where the unused parsers drop out, and that text stands in for kinds.ts below.
const kinds = await Bun.build({ entrypoints: ['src/formats/kinds.ts'], target: 'browser', minify: true });
const kindsJs = await kinds.outputs[0]!.text();
const result = await Bun.build({
  entrypoints: ['src/client/main.ts', 'src/client/parse-worker.ts', 'src/client/llm-worker.ts'],
  outdir: `${OUT}/assets`,
  target: 'browser',
  splitting: true,
  plugins: [{ name: 'kinds', setup: (b) => void b.onLoad({ filter: /\/src\/formats\/kinds\.ts$/ }, () => ({ contents: kindsJs, loader: 'js' })) }],
  minify: true,
  naming: { entry: '[name].[ext]', chunk: '[name]-[hash].[ext]' },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
if (!(await Bun.file(WASM).exists())) {
  console.error(`Missing ${WASM}: run \`bun run build:wasm\` (needs Rust and the wasm32-unknown-unknown target).`);
  process.exit(1);
}
await cp(WASM, `${OUT}/assets/fa_core.wasm`);
// the disassembler loads only when someone opens the Disassembly panel
if (!(await Bun.file(DISASM).exists())) {
  console.error(`Missing ${DISASM}: run \`bun run build:disasm\`.`);
  process.exit(1);
}
await cp(DISASM, `${OUT}/assets/fa_disasm.wasm`);
// Tom Select's structural CSS first, then ours on top (the model picker is themed in style.css)
await Bun.write(`${OUT}/assets/style.css`, (await Bun.file('node_modules/tom-select/dist/css/tom-select.min.css').text()) + '\n' + (await Bun.file('src/site/style.css').text()) + '\n' + (await Bun.file('src/site/disasm.css').text()));
await cp('samples', `${OUT}/samples`, { recursive: true });
{
  const v = new Bun.CryptoHasher('sha256');
  for (const f of ['style.css', 'main.js']) v.update(await Bun.file(`${OUT}/assets/${f}`).arrayBuffer());
  setAssetVersion(v.digest('hex').slice(0, 10));
}

const posts = await loadPosts();
const dict = await dictionary();
/** Dictionary pages: each section's index, and an entry page only where real sample bytes show the entry. */
const dictSlugs = SECTIONS.flatMap((s) => [s, ...dict[s].filter((e) => e.page).map((e) => `${s}/${e.slug}`)]);
const pages: [string, Promise<string>][] = [];
for (const lang of LANGS) {
  pages.push([pathOf(lang), homePage(lang)]);
  for (let n = 1; n <= blogPages(lang, posts); n++) pages.push([pathOf(lang, n === 1 ? 'blog' : `blog/page/${n}`), blogPage(lang, posts, n)]);
  pages.push([pathOf(lang, 'compare'), comparePage(lang)]);
  for (const p of posts.filter((x) => x.lang === lang)) pages.push([pathOf(lang, 'blog/' + p.slug), postPage(lang, p)]);
  for (const c of CATEGORIES) pages.push([pathOf(lang, c.key), categoryPage(lang, c)]);
  for (const s of SECTIONS) {
    pages.push([pathOf(lang, s), dictIndexPage(lang, s)]);
    for (const e of dict[s].filter((x) => x.page)) pages.push([pathOf(lang, `${s}/${e.slug}`), dictEntryPage(lang, e, posts)]);
  }
  for (const f of FORMATS) {
    const bytes = new Uint8Array(await Bun.file(`samples/${f.sample}`).arrayBuffer());
    pages.push([pathOf(lang, f.key), formatPage(lang, f, bytes, posts)]);
  }
}
for (const [path, html] of pages) {
  await mkdir(`${OUT}/${path}`, { recursive: true });
  await Bun.write(`${OUT}/${path}index.html`, await html);
}

// Open Graph cards, one per page
const ogs: [string, ReturnType<typeof ogImage>][] = [];
for (const lang of LANGS) {
  const t = translator(lang);
  ogs.push([ogPath(lang), ogImage({
    title: t('Every byte of a file format, explained', 'Dosya formatlarının her byte’ı, açıklamalı'),
    text: t(`${FORMATS.length} formats mapped field by field, in your browser.`, `${FORMATS.length} format alan alan haritalandı, tarayıcınızda.`),
    foot: FORMATS.slice(0, 9).map((f) => f.name).join(' · '),
  })]);
  for (const c of CATEGORIES) {
    const fs = FORMATS.filter((f) => f.category === c.key);
    ogs.push([ogPath(lang, c.key), ogImage({ title: c.name(t), text: c.summary(t), kicker: t('Category', 'Kategori'), foot: fs.map((f) => f.name).join(' · ') })]);
  }
  for (const f of FORMATS) {
    const bytes = new Uint8Array(await Bun.file(`samples/${f.sample}`).arrayBuffer());
    ogs.push([ogPath(lang, f.key), ogImage({
      title: f.name, text: f.summary(t), kicker: CATEGORIES.find((c) => c.key === f.category)!.name(t),
      foot: f.exts.map((e) => '.' + e).join(' ') + ' · ' + f.mime, model: parse(bytes, lang),
    })]);
  }
}
for (const lang of LANGS) {
  const t = translator(lang);
  ogs.push([ogPath(lang, 'compare'), ogImage({ title: t('Compare two files', 'İki dosyayı karşılaştır'), text: t('Changed fields, fields on one side only and every differing byte, in your browser.', 'Değişen alanlar, yalnızca bir tarafta olan alanlar ve farklı her byte, tarayıcınızda.'), kicker: 'File Anatomy', foot: FORMATS.slice(0, 9).map((f) => f.name).join(' · ') })]);
  ogs.push([ogPath(lang, 'blog'), ogImage({ title: 'Blog', text: t('Notes on file formats and the bytes inside them.', 'Dosya formatları ve içlerindeki byte’lar üzerine yazılar.'), kicker: 'File Anatomy', foot: posts.filter((p) => p.lang === lang).map((p) => p.title).slice(0, 3).join(' · ') })]);
  for (const p of posts.filter((x) => x.lang === lang))
    ogs.push([ogPath(lang, 'blog/' + p.slug), ogImage({ title: p.title, text: p.description, kicker: 'Blog · ' + p.date, foot: p.tags.join(' · ') })]);
}
for (const lang of LANGS) {
  const t = translator(lang);
  for (const s of SECTIONS) {
    const list = dict[s];
    ogs.push([ogPath(lang, s), ogImage({ title: sectionName(s, t), text: { magic: t(`${list.length} file signatures, each shown in a real file.`, `${list.length} dosya imzası, her biri gerçek bir dosyada.`), pattern: t(`${list.length} known byte patterns and a hex identify tool.`, `${list.length} bilinen byte deseni ve bir hex tanıma aracı.`), glossary: t(`${list.length} binary format terms with decoders and real fields.`, `${list.length} ikili format terimi; çözücüler ve gerçek alanlarla.`) }[s], kicker: 'File Anatomy', foot: list.slice(0, 6).map((e) => e.code || e.name(t)).join(' · ') })]);
    for (const e of list.filter((x) => x.page)) {
      const h = e.hits[0]!;
      ogs.push([ogPath(lang, `${s}/${e.slug}`), ogImage({ title: entryH1(e, t), text: firstSentence(e.lead(t)), kicker: sectionName(s, t), foot: e.code || e.keys.slice(0, 8).map((k) => FORMATS.find((f) => f.key === k)!.name).join(' · '), model: dict.model(h.s, lang) })]);
    }
  }
}
await mkdir(`${OUT}/og`, { recursive: true });
for (const [path, png] of ogs) await Bun.write(`${OUT}/${path}`, await png);

// llms.txt: the site, each category and each format in plain Markdown for language models
for (const lang of LANGS) {
  await Bun.write(`${OUT}/${pathOf(lang)}llms.txt`, siteLlms(lang, dict));
  // the dictionaries: an index per section and each entry page's Markdown next to it
  for (const s of SECTIONS) {
    await Bun.write(`${OUT}/${pathOf(lang, s)}llms.txt`, sectionLlms(lang, dict, s));
    for (const e of dict[s].filter((x) => x.page)) await Bun.write(`${OUT}/${pathOf(lang, `${s}/${e.slug}`)}llms.txt`, entryMarkdown(dict, e, lang, SITE));
  }
  {
    const t = translator(lang);
    await Bun.write(`${OUT}/${pathOf(lang, 'compare')}llms.txt`, `# ${t('Compare two files', 'İki dosyayı karşılaştır')}\n\n> ${t('Open two files in the browser to list the fields whose values changed, the fields only one file has and the byte ranges that differ, with a side-by-side hex view. Nothing is uploaded.', 'İki dosyayı tarayıcıda açın: değeri değişen alanlar, yalnızca bir dosyada olan alanlar ve farklı byte aralıkları, yan yana hex görünümüyle listelenir. Hiçbir şey yüklenmez.')}\n`);
  }
  await Bun.write(`${OUT}/${pathOf(lang)}llms-full.txt`, FORMATS.map((f) => formatLlms(lang, f)).join('\n---\n\n'));
  for (const c of CATEGORIES) {
    const t = translator(lang);
    await Bun.write(`${OUT}/${pathOf(lang, c.key)}llms.txt`, `# ${c.name(t)}\n\n> ${c.summary(t)}\n\n` + FORMATS.filter((f) => f.category === c.key)
      .map((f) => `- [${f.name}](${SITE}${pathOf(lang, f.key)}llms.txt): ${f.summary(t)}`).join('\n') + '\n');
  }
  for (const f of FORMATS) await Bun.write(`${OUT}/${pathOf(lang, f.key)}llms.txt`, formatLlms(lang, f));
  // the blog: a list for language models, and each post's Markdown next to its page
  const mine = posts.filter((p) => p.lang === lang);
  const t = translator(lang);
  await Bun.write(`${OUT}/${pathOf(lang, 'blog')}llms.txt`, `# ${t('File Anatomy blog', 'File Anatomy blogu')}\n\n` + mine.map((p) => `- [${p.title}](${SITE}${pathOf(lang, 'blog/' + p.slug)}index.md) (${p.date}): ${p.description}`).join('\n') + '\n');
  for (const p of mine) await Bun.write(`${OUT}/${pathOf(lang, 'blog/' + p.slug)}index.md`, `# ${p.title}\n\n> ${p.description}\n\n${p.date} · ${SITE}${pathOf(lang, 'blog/' + p.slug)}\n\n${p.md.trim()}\n`);
}

// sitemap.xml with hreflang alternates, and robots.txt
const slugs = ['', ...CATEGORIES.map((c) => c.key), ...FORMATS.map((f) => f.key), 'compare', 'blog', ...Array.from({ length: blogPages('en', posts) - 1 }, (_, i) => `blog/page/${i + 2}`), ...[...new Set(posts.map((p) => 'blog/' + p.slug))], ...dictSlugs];
const alt = (slug: string) =>
  LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${SITE}${pathOf(l, slug)}"/>`).join('') +
  `<xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${pathOf('en', slug)}"/>`;
// a page's lastmod is the last commit to its own text or sample: search engines ignore dates that change on every build
const changed = new Map<string, string>();
for (const c of Bun.spawnSync(['git', '-c', 'core.quotePath=false', 'log', '--format=%x00%cs', '--name-only']).stdout.toString().split('\0').slice(1)) {
  const [day, ...files] = c.split('\n').filter(Boolean);
  for (const f of files) if (!changed.has(f)) changed.set(f, day!);
}
const newest = (...prefixes: string[]) => [...changed].filter(([f]) => prefixes.some((p) => f.startsWith(p))).map(([, d]) => d).sort().at(-1);
const DICT_SOURCE = { magic: 'src/site/signatures.ts', pattern: 'src/site/patterns.ts', glossary: 'src/site/glossary.ts' };
const lastmodOf = (slug: string, lang: string) => {
  const mine = posts.filter((p) => p.lang === lang);
  const [top] = slug.split('/') as [string];
  if (top === 'blog') return (mine.find((p) => 'blog/' + p.slug === slug)?.updated) ?? mine.map((p) => p.updated).sort().at(-1);
  if (top in DICT_SOURCE) return newest(DICT_SOURCE[top as keyof typeof DICT_SOURCE]);
  if (top === 'compare') return newest('src/site/views/compare.edge');
  return FORMATS.some((f) => f.key === top) ? newest(`src/formats/${top}.ts`, `src/formats/faq/${top}.ts`, `samples/${top}/`) : newest('src/formats/index.ts');
};
await Bun.write(`${OUT}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
  slugs.flatMap((s) => LANGS.map((l) => {
    const day = lastmodOf(s, l);
    return `<url><loc>${SITE}${pathOf(l, s)}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}${alt(s)}</url>`;
  })).join('\n') + '\n</urlset>\n');
await Bun.write(`${OUT}/${INDEXNOW_KEY}.txt`, INDEXNOW_KEY);
await Bun.write(`${OUT}/robots.txt`, `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`);

// Search index for the header box, one per language
for (const lang of LANGS) await Bun.write(`${OUT}/assets/search-${lang}.json`, JSON.stringify(searchIndex(lang, dict)));

// PWA: manifest, icons and a service worker that precaches this exact build
await cp('src/site/icons', `${OUT}/assets/icons`, { recursive: true });
await Bun.write(
  `${OUT}/manifest.webmanifest`,
  JSON.stringify({
    id: './',
    name: 'File Anatomy',
    short_name: 'File Anatomy',
    description: 'Every byte of a file format, visualised and explained. Files never leave your device.',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#141517',
    theme_color: '#141517',
    icons: [
      { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }),
);
const files = (await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: OUT }))).sort();
const hash = new Bun.CryptoHasher('sha256');
for (const f of files) hash.update(f).update(await Bun.file(`${OUT}/${f}`).arrayBuffer());
// Every first visit and every deploy downloads this list, so it holds the two home pages and the viewer's code only,
// every format's parser included (1.9 MB before compression): without them no file opens offline.
// Other pages, samples, the disassembler and the ~6 MB WebLLM runtime are cached when they are opened.
const offline = files.filter((f) => /^(index\.html|tr\/index\.html|manifest\.webmanifest|assets\/.*)$/.test(f) && f !== 'assets/fa_disasm.wasm' && Bun.file(`${OUT}/${f}`).size < 4 << 20);
const precache = offline.map((f) => (f.endsWith('index.html') ? f.slice(0, -'index.html'.length) || './' : f));
const sw = await Bun.build({
  entrypoints: ['src/client/sw.ts'],
  outdir: OUT,
  target: 'browser',
  minify: true,
  naming: 'sw.js',
  define: { __VERSION__: JSON.stringify(hash.digest('hex').slice(0, 12)), __PRECACHE__: JSON.stringify(precache) },
});
if (!sw.success) {
  for (const log of sw.logs) console.error(log);
  process.exit(1);
}

for (const o of result.outputs) console.log(`${o.path.replace(process.cwd() + '/', '')}  ${(o.size / 1024).toFixed(1)} KB`);
console.log(`${OUT}/assets/fa_core.wasm  ${(Bun.file(WASM).size / 1024).toFixed(1)} KB`);
console.log(`${pages.length} pages written to ${OUT}/, ${precache.length} files precached by sw.js`);
