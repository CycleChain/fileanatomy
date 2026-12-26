// What one format needs end to end: sample and specs, text in both languages, FAQ, tests, docs, a dictionary
// signature, a blog post, and the built page with its SEO (canonical, hreflang, description, JSON-LD, OG card),
// llms.txt, sitemap and search entries. `bun scripts/format-check.ts [key…]` lists what is missing; exits 1 if anything is.
// Built pages are checked only when dist/ exists: run `bun run build` first.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { LANGS, translator } from '../src/core/i18n';
import { FORMATS } from '../src/formats';
import type { Format } from '../src/formats';
import { faqFor } from '../src/formats/faq';
import { loadPosts } from '../src/site/blog';
import { dictionary, entriesFor } from '../src/site/dict';
import { pathOf, SITE } from '../src/site/paths';

/** No signature dictionary entry: SVG and OBJ are text, TGA has only a sanity-checked header; gr2 has 16-byte signatures the dictionary does not list yet; PCX starts with the single byte 0A, too weak for a signature, and is told by its header fields; DBF starts with only a version byte (03, 83, 8B, 30…) and is told by its header lengths and the 0D descriptor terminator. The Dune II PAK, Heroes AGG, Fallout 1 and FTL DAT archives start with a count or an offset that varies by file, Fallout 2 DAT keeps only its length in the last 4 bytes, and RenderWare streams start with a chunk type such as 10 00 00 00: all are told by their table arithmetic. NBT starts with the single byte 0A (TAG_Compound) and a name length that varies, too weak for a signature. A Minecraft region starts with its first chunk's sector offset and count, often zero. An .lzma file starts with its coder settings and the dictionary size: 5D 00 00 is common, but any of 75 settings is legal, and it is told by the numbers of its header. STL starts with 80 bytes of free text, or with the word solid in its ASCII form, which binary headers use too; it is told by its size. Safetensors starts with the length of its JSON header. */
const NO_MAGIC = ['svg', 'tga', 'obj', 'gr2', 'pcx', 'dbf', 'dune2pak', 'agg', 'fallout1dat', 'fallout2dat', 'ftldat', 'rws', 'nbt', 'mca', 'lzma', 'stl', 'safetensors'];
const FAQ_MIN = 4;
const DESC = [100, 160];

const read = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const texts = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? texts(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [read(`${dir}/${e.name}`)] : []));
const unescape = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export async function context() {
  return {
    dict: await dictionary(),
    posts: await loadPosts(),
    // the format tests: one file per format, or a shared one naming the key or loading the sample
    tests: [...texts('test/formats'), read('test/formats.test.ts')].join('\n'),
    readme: read('README.md'),
    spec: read('SPEC.md'),
    built: existsSync('dist/index.html'),
    sitemap: read('dist/sitemap.xml'),
    search: Object.fromEntries(LANGS.map((l) => [l, new Set((JSON.parse(read(`dist/assets/search-${l}.json`) || '[]') as { k: string }[]).map((x) => x.k))])),
  };
}
type Context = Awaited<ReturnType<typeof context>>;

/** Problems with one built page, empty when it has everything a format page needs. */
function page(f: Format, lang: (typeof LANGS)[number]): string[] {
  const path = pathOf(lang, f.key);
  const html = read(`dist/${path}index.html`);
  if (!html) return ['not built'];
  const out: string[] = [];
  if (!html.includes(`<link rel="canonical" href="${SITE}${path}">`)) out.push('canonical');
  for (const h of [...LANGS, 'x-default']) if (!html.includes(`hreflang="${h}"`)) out.push(`hreflang ${h}`);
  const desc = unescape(/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? '');
  if ([...desc].length < DESC[0]! || [...desc].length > DESC[1]!) out.push(`description ${[...desc].length} characters, want ${DESC.join('-')}`);
  const types = new Set<string>();
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)) {
    try {
      const walk = (n: unknown): void => {
        if (Array.isArray(n)) n.forEach(walk);
        else if (n && typeof n === 'object') for (const [k, v] of Object.entries(n)) k === '@type' && typeof v === 'string' ? types.add(v) : walk(v);
      };
      walk(JSON.parse(json!));
    } catch {
      out.push('JSON-LD does not parse');
    }
  }
  for (const t of ['TechArticle', 'FAQPage', 'BreadcrumbList']) if (!types.has(t)) out.push(`JSON-LD ${t}`);
  const og = /<meta property="og:image" content="([^"]*)"/.exec(html)?.[1] ?? '';
  if (!og.startsWith(SITE) || !existsSync('dist/' + og.slice(SITE.length))) out.push('OG card');
  return out;
}

/** Everything one format is missing, each as `<label>: <what>`; empty when it is complete. */
export function gaps(f: Format, ctx: Context): string[] {
  const out: string[] = [];
  const dir = `samples/${f.key}`;
  const file = f.sample.slice(f.key.length + 1);
  if (!f.sample.startsWith(f.key + '/') || !existsSync(`samples/${f.sample}`)) out.push(`sample: no sample at ${dir}/<file>`);
  if (!existsSync(`${dir}/presets.json`)) out.push(`presets: no ${dir}/presets.json`);
  if (!existsSync(`${dir}/${f.key}.ksy`)) out.push(`kaitai: no ${dir}/${f.key}.ksy`);
  if (!existsSync(`${dir}/${f.key}.hexpat`)) out.push(`imhex: no ${dir}/${f.key}.hexpat`);
  const [en, tr] = [translator('en'), translator('tr')];
  const bare = ([['summary', f.summary], ['sampleNote', f.sampleNote]] as const).filter(([, fn]) => !fn(en) || !fn(tr) || fn(en) === fn(tr));
  if (bare.length) out.push(`text: ${bare.map(([n]) => n).join(' and ')} need English and Turkish`);
  const [qe, qt] = [faqFor(f.key, en), faqFor(f.key, tr)];
  if (qe.length < FAQ_MIN || qe.some((q, i) => q.q === qt[i]?.q || q.a === qt[i]?.a)) out.push(`faq: needs ${FAQ_MIN}+ questions in src/formats/faq/${f.key}.ts, in English and Turkish`);
  if (!existsSync(`test/formats/${f.key}.test.ts`) && !(file && ctx.tests.includes(file)) && !ctx.tests.includes(`'${f.key}'`)) out.push(`test: no test/formats/${f.key}.test.ts and no test loads ${file || 'its sample'}`);
  if (!ctx.readme.includes(`[${f.name}](SPEC.md#`) || !ctx.spec.includes(`### ${f.name}`)) out.push(`docs: README format list and SPEC.md ### ${f.name}`);
  if (!NO_MAGIC.includes(f.key) && !entriesFor(ctx.dict, f).magic.length) out.push('magic: no signature in the dictionary (src/core/carve.ts MAGIC or src/site/signatures.ts EXTRA, with APART text)');
  if (!ctx.posts.some((p) => p.formats.includes(f.key))) out.push(`blog: no post lists ${f.key} in its formats front matter`);
  if (!ctx.built) return out;
  for (const lang of LANGS) {
    const p = page(f, lang);
    if (p.length) out.push(`page ${lang}: ${p.join(', ')}`);
  }
  if (LANGS.some((l) => !ctx.sitemap.includes(`<loc>${SITE}${pathOf(l, f.key)}</loc>`))) out.push('sitemap: page not listed');
  for (const lang of LANGS) if (!ctx.search[lang]!.has(f.key)) out.push(`search ${lang}: not in the search index`);
  for (const lang of LANGS) {
    const own = `${SITE}${pathOf(lang, f.key)}llms.txt`;
    if (!existsSync(`dist/${pathOf(lang, f.key)}llms.txt`) || !read(`dist/${pathOf(lang, f.category)}llms.txt`).includes(own)) out.push(`llms ${lang}: no llms.txt or the category list does not link it`);
  }
  return out;
}

if (import.meta.main) {
  const keys = process.argv.slice(2);
  const ctx = await context();
  if (!ctx.built) console.log('dist/ missing: built pages not checked, run bun run build');
  let missing = 0;
  for (const f of FORMATS.filter((x) => !keys.length || keys.includes(x.key))) {
    for (const g of gaps(f, ctx)) console.log(`${f.key} ${g}`), missing++;
  }
  for (const k of keys.filter((k) => !FORMATS.some((f) => f.key === k))) console.log(`${k}: not registered in src/formats/kinds.ts KINDS`), missing++;
  console.log(missing ? `${missing} missing` : 'complete');
  process.exit(missing ? 1 : 0);
}
