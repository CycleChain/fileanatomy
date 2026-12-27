// Page data and rendering. Templates live in src/site/views (Edge); the viewer panels come from
// src/view/render.ts because the browser renders the same markup after a file is opened.
import { Edge } from 'edge.js';
import { LANGS, locale, translator } from '../core/i18n';
import type { Lang, T } from '../core/i18n';
import { CATEGORIES, FORMATS, parse } from '../formats';
import type { Category, Format } from '../formats';
import { faqFor } from '../formats/faq';
import { specLinks, specOf, specText } from './spec';
import { ogPath, pathOf, SITE } from './paths';
import { definitions } from './defs';
import { DEFAULT_MODEL, MODELS } from './models';
import { archiveEntries } from '../core/archive';
import type { Preset } from '../core/presets';
import { loadPresets } from './presets';
import { postFaq } from './blog';
import type { Post } from './blog';
import { bytesRows, bytesText, clip, dictionary, entriesFor, entriesInPost, entryPath, entryTitle, firstSentence, hexBlock, hitPath, identifyData, moreTitle, sectionName, SECTIONS, usedNames } from './dict';
import type { Entry, Section } from './dict';
import { decode, DEMO_INPUT, parseHex } from './decode';
import { identify } from './identify';
import { mapSvg } from '../view/map';
import type { Model } from '../core/model';
import { archiveTree, details, diagnosis, fieldList, hexView, legend, readout, ribbon, ruler, tourPanel, pixelPanel, traitsPanel, zoomControls } from '../view/render';

export { ogPath, pathOf, SITE };

/** Relative link between two page paths, so the site works under any base path. */
const rel = (from: string, to: string) => ('../'.repeat(from.split('/').filter(Boolean).length) || './') + to;


const edge = Edge.create();
edge.mount(new URL('./views', import.meta.url));
edge.global('models', MODELS);
edge.global('defaultModel', DEFAULT_MODEL);
edge.global('assetv', '');

/** Content hash appended to the unhashed CSS and entry script, so a deploy never meets a cached copy. */
export const setAssetVersion = (v: string) => edge.global('assetv', v);

/** The developer, described once per page and referenced by @id everywhere else. */
// Icon-only links in the category bar; the name is the aria-label and the hover tooltip.
const NAV_ICON: Record<string, string> = {
  magic: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  pattern: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  glossary: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
};
export const CYCLECHAIN = 'https://cyclechain.io';
const ORG_ID = CYCLECHAIN + '/#organization';
const ORG = { '@id': ORG_ID };
const ORGANIZATION = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: 'CycleChain',
  url: CYCLECHAIN,
  logo: SITE + 'assets/icons/icon-512.png',
  sameAs: ['https://github.com/CycleChain'],
};
const REPO = 'https://github.com/CycleChain/fileanatomy';
/** Site-wide nodes every page carries, so the @id references on it resolve. */
const common = (lang: Lang, t: T) => [
  ORGANIZATION,
  {
    '@type': 'WebSite',
    '@id': SITE + '#website',
    name: 'File Anatomy',
    url: SITE,
    inLanguage: LANGS.map(locale),
    description: t('Every byte of a file format, visualised and explained.', 'Dosya formatlarının her byte’ı, görsel ve açıklamalı.'),
    publisher: ORG,
    creator: ORG,
  },
  {
    '@type': 'WebApplication',
    '@id': SITE + '#app',
    name: 'File Anatomy',
    url: SITE + pathOf(lang),
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Any (web browser)',
    browserRequirements: t('Requires JavaScript. The optional AI explanations need WebGPU.', 'JavaScript gerekir. İsteğe bağlı yapay zekâ açıklamaları WebGPU ister.'),
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    isAccessibleForFree: true,
    featureList: [
      t('Maps every byte of a file to a named field', 'Dosyanın her byte’ını adlandırılmış bir alana eşler'),
      t('Runs in the browser; files never leave the device', 'Tarayıcıda çalışır; dosyalar cihazdan çıkmaz'),
      t('Hex view with byte range selection', 'Byte aralığı seçilebilen hex görünümü'),
      t('Zoomable structure ribbon', 'Yakınlaştırılabilen yapı şeridi'),
      t('On-device AI explanations of fields', 'Alanların cihaz üzerinde yapay zekâyla açıklanması'),
      t('MCP server for AI assistants', 'Yapay zekâ asistanları için MCP sunucusu'),
    ],
    screenshot: SITE + ogPath(lang),
    creator: ORG,
    publisher: ORG,
    isPartOf: { '@id': SITE + '#website' },
  },
  {
    '@type': 'SoftwareSourceCode',
    '@id': REPO,
    name: 'File Anatomy',
    codeRepository: REPO,
    license: 'https://www.apache.org/licenses/LICENSE-2.0',
    programmingLanguage: ['TypeScript', 'Rust'],
    runtimePlatform: 'Bun',
    author: ORG,
    targetProduct: { '@id': SITE + '#app' },
  },
];
/** JSON for a <script> block: no "</script>" can close it early. */
const ld = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c');

const exts = (f: Format) => f.exts.map((e) => '.' + e).join(' ');
const card = (f: Format, lang: Lang, t: T) => ({ name: f.name, path: pathOf(lang, f.key), exts: exts(f), summary: f.summary(t) });

/** `md` is the page's Markdown for language models, when it is not the llms.txt next to it. */
function base(lang: Lang, slug: string, title: string, description: string, ogType: string, jsonld: object[], imageAlt: string, md = pathOf(lang, slug) + 'llms.txt') {
  // search results show about 60 characters of a title: drop the site suffix when it would pass that
  if (title.length > 60) title = title.replace(/ · File Anatomy$/, '');
  description = clip(description);
  const t = translator(lang);
  const here = pathOf(lang, slug);
  const other = LANGS.find((l) => l !== lang)!;
  return {
    lang,
    t,
    link: (to: string) => rel(here, to),
    home: pathOf(lang),
    other,
    otherPath: pathOf(other, slug),
    llms: md,
    nav: CATEGORIES.map((c) => ({ name: c.name(t), path: pathOf(lang, c.key), current: c.key === slug })),
    blog: { path: pathOf(lang, 'blog'), current: slug === 'blog' || slug.startsWith('blog/') },
    compare: { path: pathOf(lang, 'compare'), current: slug === 'compare' },
    dicts: SECTIONS.map((s) => ({ icon: NAV_ICON[s], name: sectionName(s, t), path: pathOf(lang, s), current: slug === s || slug.startsWith(s + '/') })),
    seo: {
      title,
      description,
      url: SITE + here,
      ogType,
      locale: locale(lang).replace('-', '_'),
      localeAlt: locale(other).replace('-', '_'),
      image: SITE + ogPath(lang, slug),
      imageAlt,
      alternates: [...LANGS.map((l) => ({ lang: l, url: SITE + pathOf(l, slug) })), { lang: 'x-default', url: SITE + pathOf('en', slug) }],
      jsonld: ld({ '@context': 'https://schema.org', '@graph': jsonld }),
    },
  };
}

/** FAQPage for a page's visible FAQ; nothing when it has none. */
const faqNode = (faq: { q: string; a: string }[], url: string, name: string, lang: Lang, about: string) =>
  faq.length
    ? [{
      '@type': 'FAQPage',
      '@id': url + '#faq',
      url,
      name,
      inLanguage: locale(lang),
      isPartOf: { '@id': SITE + '#website' },
      about: { '@id': about },
      mainEntity: faq.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a, author: ORG } })),
    }]
    : [];

const crumbs = (items: [string, string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
});

/** Panels for the viewer; empty on pages without a file. */
/** The Contents tab for archives; '' for other formats. */
const tree = (m: Model | null, b: Uint8Array | undefined, lang: Lang, name: string) => {
  const entries = m && b ? archiveEntries(m.fmt, b) : null;
  return entries ? archiveTree(entries, lang, name) : '';
};

function panels(lang: Lang, bytes?: Uint8Array, name = '', note = '') {
  const m = bytes ? parse(bytes, lang) : null;
  const sel = m ? Math.min(1, m.fields.length - 1) : -1;
  return {
    m,
    field: m ? m.fields[sel]!.name : '',
    panels: {
      ribbon: m ? ribbon(m, sel) : '',
      ruler: bytes ? ruler(bytes.length, lang) : '',
      legend: legend(lang),
      zoom: zoomControls(lang),
      readout: m && bytes ? readout(m, name, bytes.length, lang, note) : '',
      diag: m && bytes ? diagnosis(m, bytes, lang) : '',
      traits: m ? traitsPanel(m, lang) : '',
      tour: m ? tourPanel(m, lang) : '',
      pixels: m ? pixelPanel(m, lang) : '',
      hex: m && bytes ? hexView(m, bytes, 0, 16, lang, sel) : '',
      details: m && bytes ? details(m, bytes, sel, lang) : '',
      list: m ? fieldList(m, lang, sel) : '',
      tree: tree(m, bytes, lang, name),
      map: m && bytes ? mapSvg(m, name, bytes.length, lang) : '',
    },
  };
}

export function homePage(lang: Lang): Promise<string> {
  const t = translator(lang);
  const title = t('File Anatomy · hex viewer that explains every byte of a file', 'File Anatomy · dosyanın her byte’ını açıklayan hex görüntüleyici');
  const description = t(
    `See the binary structure of ${FORMATS.length} file formats byte by byte: offsets, sizes, decoded values and what each field means. Open your own file; it never leaves your browser.`,
    `${FORMATS.length} dosya formatının binary yapısını byte byte görün: ofsetler, boyutlar, çözülmüş değerler ve her alanın anlamı. Kendi dosyanızı açın; tarayıcınızdan çıkmaz.`,
  );
  const page = base(lang, '', title, description, 'website', [
    ...common(lang, t),
    {
      '@type': 'WebPage',
      '@id': SITE + pathOf(lang) + '#page',
      url: SITE + pathOf(lang),
      name: title,
      description,
      inLanguage: locale(lang),
      isPartOf: { '@id': SITE + '#website' },
      about: { '@id': SITE + '#app' },
      publisher: ORG,
    },
    {
      '@type': 'ItemList',
      name: t('Supported file formats', 'Desteklenen dosya formatları'),
      numberOfItems: FORMATS.length,
      itemListElement: FORMATS.map((f, i) => ({ '@type': 'ListItem', position: i + 1, name: f.name, url: SITE + pathOf(lang, f.key), description: f.summary(t) })),
    },
  ], t('File Anatomy: the byte structure of file formats', 'File Anatomy: dosya formatlarının byte yapısı'));
  const categories = CATEGORIES.map((c) => ({
    name: c.name(t),
    path: pathOf(lang, c.key),
    summary: c.summary(t),
    formats: FORMATS.filter((f) => f.category === c.key).map((f) => card(f, lang, t)),
  }));
  return edge.render('home', { page, ...page, categories, src: '', ...panels(lang) });
}

/** What people search for: "image file formats", not the short name in the navigation. */
const CATEGORY_TITLE: Record<Category['key'], (t: T) => string> = {
  images: (t) => t('Image file formats', 'Görsel dosya formatları'),
  audio: (t) => t('Audio file formats', 'Ses dosyası formatları'),
  video: (t) => t('Video file formats', 'Video dosyası formatları'),
  archives: (t) => t('Archive file formats', 'Arşiv dosyası formatları'),
  executables: (t) => t('Executable file formats', 'Çalıştırılabilir dosya formatları'),
  documents: (t) => t('Document file formats', 'Belge dosyası formatları'),
  databases: (t) => t('Database and data file formats', 'Veritabanı ve veri dosyası formatları'),
  security: (t) => t('Certificate and key file formats', 'Sertifika ve anahtar dosyası formatları'),
  models: (t) => t('3D model file formats', '3B model dosyası formatları'),
  games: (t) => t('Game file formats', 'Oyun dosyası formatları'),
};

export function categoryPage(lang: Lang, c: Category): Promise<string> {
  const t = translator(lang);
  const formats = FORMATS.filter((f) => f.category === c.key);
  const h1 = CATEGORY_TITLE[c.key](t);
  const title = `${h1}${t(', byte by byte', ', byte byte')} · File Anatomy`;
  const description = `${c.summary(t)} ${formats.map((f) => f.name).join(', ')}.`;
  const url = SITE + pathOf(lang, c.key);
  const page = base(lang, c.key, title, description, 'website', [
    ...common(lang, t),
    { '@type': 'CollectionPage', '@id': url + '#page', name: c.name(t), url, inLanguage: locale(lang), description, isPartOf: { '@id': SITE + '#website' }, publisher: ORG },
    { '@type': 'ItemList', numberOfItems: formats.length, itemListElement: formats.map((f, i) => ({ '@type': 'ListItem', position: i + 1, name: f.name, url: SITE + pathOf(lang, f.key), description: f.summary(t) })) },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [c.name(t), url]]),
  ], c.name(t));
  return edge.render('category', { page, ...page, category: { name: c.name(t), h1, summary: c.summary(t), formats: formats.map((f) => card(f, lang, t)) } });
}

/** Preset tabs, the page's own sample first (labelled by the manifest when it lists it); `src` is the path under the site root. */
function presetTabs(f: Format, t: T, list: Preset[]) {
  if (!list.length) return [];
  const own = list.find((p) => `${f.key}/${p.file}` === f.sample);
  const tab = (id: string, path: string, label: string, note: string) => ({ id, src: 'samples/' + path, name: path.split('/').pop(), label, note });
  return [
    tab(own?.id ?? 'sample', f.sample, own ? t(own.en, own.tr) : t('Default', 'Varsayılan'), f.sampleNote(t)),
    ...list.filter((p) => p !== own).map((p) => tab(p.id, `${f.key}/${p.file}`, t(p.en, p.tr), t(p.note_en ?? '', p.note_tr ?? ''))),
  ];
}

export async function formatPage(lang: Lang, f: Format, bytes: Uint8Array, posts: Post[] = []): Promise<string> {
  const t = translator(lang);
  const c = CATEGORIES.find((x) => x.key === f.category)!;
  const faq = faqFor(f.key, t);
  const title = t(`${f.name} file format: structure, byte by byte · File Anatomy`, `${f.name} dosya formatı: yapısı, byte byte · File Anatomy`);
  const description = `${f.summary(t)} ${t('Every field with its offset, size, value and meaning.', 'Her alan ofseti, boyutu, değeri ve anlamıyla.')}`;
  const url = SITE + pathOf(lang, f.key);
  const section = specOf(f.name);
  const graph: object[] = [
    ...common(lang, t),
    {
      '@type': 'TechArticle',
      '@id': url + '#article',
      headline: title,
      description,
      url,
      mainEntityOfPage: url,
      inLanguage: locale(lang),
      about: {
        '@type': 'Thing',
        name: f.name,
        alternateName: f.exts.map((e) => '.' + e),
        identifier: f.mime,
        description: f.summary(t),
      },
      articleSection: c.name(t),
      // what the parser maps and its limits, from SPEC.md (English)
      articleBody: specText(section),
      isBasedOn: specLinks(section).map((l) => ({ '@type': 'CreativeWork', name: l.name, url: l.url })),
      associatedMedia: {
        '@type': 'MediaObject',
        name: f.sample.split('/').pop(),
        contentUrl: SITE + 'samples/' + f.sample,
        encodingFormat: f.mime,
        contentSize: `${bytes.length} B`,
      },
      keywords: [f.name, ...f.exts.map((e) => '.' + e), f.mime, t('file format', 'dosya formatı'), t('hex viewer', 'hex görüntüleyici')].join(', '),
      image: SITE + ogPath(lang, f.key),
      author: ORG,
      publisher: ORG,
      isPartOf: { '@id': SITE + '#website' },
      isAccessibleForFree: true,
    },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [c.name(t), SITE + pathOf(lang, c.key)], [f.name, url]]),
  ];
  graph.push(...faqNode(faq, url, t(`${f.name}: frequently asked questions`, `${f.name}: sık sorulan sorular`), lang, url + '#article'));
  const page = base(lang, f.key, title, description, 'article', graph, t(`Byte structure of a ${f.name} file`, `${f.name} dosyasının byte yapısı`));
  const link = page.link;
  return edge.render('format', {
    page,
    ...page,
    category: { name: c.name(t), path: pathOf(lang, c.key) },
    siblings: { heading: CATEGORY_TITLE[c.key](t), items: FORMATS.filter((x) => x.category === c.key && x !== f).map((x) => ({ name: x.name, path: pathOf(lang, x.key) })) },
    format: { name: f.name, summary: f.summary(t), exts: exts(f), mime: f.mime },
    faq,
    defs: (await definitions(f)).map((d) => ({ ...d, href: link('samples/' + d.file), name: d.file.split('/')[1] })),
    src: link('samples/' + f.sample),
    presets: presetTabs(f, t, await loadPresets(f.key)),
    dl: { heading: t('In the dictionaries', 'Sözlüklerde'), groups: dictLinks(lang, t, entriesFor(await dictionary(), f)) },
    posts: posts.filter((p) => p.lang === lang && p.formats.includes(f.key)).map(postCard),
    ...panels(lang, bytes, f.sample.split('/').pop(), f.sampleNote(t)),
  });
}

export function comparePage(lang: Lang): Promise<string> {
  const t = translator(lang);
  const title = t('Compare two files byte by byte · File Anatomy', 'İki dosyayı byte byte karşılaştırın · File Anatomy');
  const description = t(
    'Open two files to see which fields changed, which exist in only one of them and every byte range that differs, side by side in hex. Files never leave your browser.',
    'İki dosya açın; hangi alanların değiştiğini, hangilerinin yalnızca birinde olduğunu ve farklı olan her byte aralığını yan yana hex olarak görün. Dosyalar tarayıcınızdan çıkmaz.',
  );
  const url = SITE + pathOf(lang, 'compare');
  const name = t('Compare two files', 'İki dosyayı karşılaştır');
  const page = base(lang, 'compare', title, description, 'website', [
    ...common(lang, t),
    { '@type': 'WebPage', '@id': url + '#page', url, name, description, inLanguage: locale(lang), isPartOf: { '@id': SITE + '#website' }, about: { '@id': SITE + '#app' }, publisher: ORG },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [name, url]]),
  ], name);
  // the layout's body takes dropped files; here they go to the two compare slots
  Object.assign(page, { drop: 'compare#drop' });
  return edge.render('compare', { page, ...page });
}

const BLOG_NAME = (t: T) => t('File Anatomy blog', 'File Anatomy blogu');
const dateText = (lang: Lang, d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString(locale(lang), { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const postCard = (p: Post) => ({ og: ogPath(p.lang, 'blog/' + p.slug), title: p.title, description: p.description, path: pathOf(p.lang, 'blog/' + p.slug), date: p.date, dateText: dateText(p.lang, p.date), minutes: Math.max(1, Math.round(p.words / 220)) });

/** Posts per blog index page; page 1 is /blog/, page n is /blog/page/n/. */
export const BLOG_PER_PAGE = 12;
export const blogPages = (lang: Lang, posts: Post[]) => Math.max(1, Math.ceil(posts.filter((p) => p.lang === lang).length / BLOG_PER_PAGE));
const blogSlug = (n: number) => (n === 1 ? 'blog' : `blog/page/${n}`);

export function blogPage(lang: Lang, posts: Post[], n = 1): Promise<string> {
  const t = translator(lang);
  const all = posts.filter((p) => p.lang === lang);
  const last = blogPages(lang, posts);
  const mine = all.slice((n - 1) * BLOG_PER_PAGE, n * BLOG_PER_PAGE);
  const of = n > 1 ? t(` · Page ${n}`, ` · Sayfa ${n}`) : '';
  // the two languages get their own titles: identical ones across hreflang pairs read as duplicates
  const title = `${t('File format blog', 'Dosya formatı blogu')}${of} · File Anatomy`;
  const description = t('Notes on file formats: how files identify themselves, how containers are laid out, and what the bytes of real files say.', 'Dosya formatları üzerine yazılar: dosyalar kendini nasıl tanıtır, kapsayıcılar nasıl dizilir, gerçek dosyaların byte’ları ne söyler.')
    + (n > 1 ? t(` Page ${n} of ${last}.`, ` Sayfa ${n}/${last}.`) : '');
  const slug = blogSlug(n);
  const url = SITE + pathOf(lang, slug);
  const blogUrl = SITE + pathOf(lang, 'blog');
  const page = base(lang, slug, title, description, 'website', [
    ...common(lang, t),
    {
      '@type': 'Blog', '@id': blogUrl + '#blog', name: BLOG_NAME(t), url: blogUrl, description, inLanguage: locale(lang), publisher: ORG, isPartOf: { '@id': SITE + '#website' },
      blogPost: mine.map((p) => ({ '@id': SITE + pathOf(lang, 'blog/' + p.slug) + '#post' })),
    },
    crumbs([['File Anatomy', SITE + pathOf(lang)], ['Blog', blogUrl], ...(n > 1 ? [[t(`Page ${n}`, `Sayfa ${n}`), url] as [string, string]] : [])]),
  ], BLOG_NAME(t), pathOf(lang, 'blog') + 'llms.txt');
  // later pages share the blog's OG card
  page.seo.image = SITE + ogPath(lang, 'blog');
  const at = (i: number) => (i < 1 || i > last ? undefined : pathOf(lang, blogSlug(i)));
  const seo = { ...page.seo, prev: at(n - 1) && SITE + at(n - 1), next: at(n + 1) && SITE + at(n + 1) };
  const pager = last > 1 ? { prev: at(n - 1), next: at(n + 1), pages: Array.from({ length: last }, (_, i) => ({ n: i + 1, path: at(i + 1)!, current: i + 1 === n })) } : undefined;
  return edge.render('blog', { page: { ...page, seo }, ...page, seo, posts: mine.map(postCard), pager, num: n });
}

export async function postPage(lang: Lang, p: Post): Promise<string> {
  const t = translator(lang);
  const slug = 'blog/' + p.slug;
  const url = SITE + pathOf(lang, slug);
  const formats = p.formats.map((k) => FORMATS.find((f) => f.key === k)).filter((f): f is Format => !!f);
  const d = await dictionary();
  const page = base(lang, slug, `${p.title} · File Anatomy`, p.description, 'article', [
    ...common(lang, t),
    {
      '@type': 'BlogPosting',
      '@id': url + '#post',
      headline: p.title,
      description: p.description,
      url,
      mainEntityOfPage: url,
      inLanguage: locale(lang),
      datePublished: p.date,
      dateModified: p.updated,
      wordCount: p.words,
      keywords: p.tags.join(', '),
      about: formats.map((f) => ({ '@type': 'Thing', name: f.name, url: SITE + pathOf(lang, f.key) })),
      image: SITE + ogPath(lang, slug),
      author: ORG,
      publisher: ORG,
      isPartOf: { '@id': SITE + pathOf(lang, 'blog') + '#blog' },
      isAccessibleForFree: true,
    },
    crumbs([['File Anatomy', SITE + pathOf(lang)], ['Blog', SITE + pathOf(lang, 'blog')], [p.title, url]]),
    ...faqNode(postFaq(p), url, t(`${p.title}: frequently asked questions`, `${p.title}: sık sorulan sorular`), lang, url + '#post'),
  ], p.title, pathOf(lang, slug) + 'index.md');
  return edge.render('post', {
    page, ...page,
    post: { ...postCard(p), html: p.html, toc: p.toc, updated: p.updated !== p.date ? dateText(lang, p.updated) : '', tags: p.tags, md: pathOf(lang, slug) + 'index.md' },
    formats: formats.map((f) => card(f, lang, t)),
    dl: { heading: t('Dictionary entries for this post', 'Bu yazıyla ilgili sözlük kayıtları'), groups: dictLinks(lang, t, Object.fromEntries(SECTIONS.map((sec) => [sec, entriesInPost(d, p.md, p.formats).filter((e) => e.section === sec)])) as Record<Section, Entry[]>) },
  });
}

// ---- Dictionaries: /magic/, /pattern/, /glossary/ ----

/** Links to dictionary entries grouped by section, for format pages and posts. */
function dictLinks(lang: Lang, t: T, groups: Record<Section, Entry[]>) {
  return SECTIONS.filter((s) => groups[s].length).map((s) => ({
    name: sectionName(s, t),
    items: groups[s].map((e) => ({ name: e.name(t), code: e.section === 'glossary' ? '' : e.code.length > 23 ? e.code.slice(0, 23) + ' …' : e.code, path: entryPath(lang, e) })),
  }));
}

const INDEX = {
  magic: {
    title: (t: T) => t('File signatures (magic numbers) by hex bytes · File Anatomy', 'Dosya imzaları (sihirli sayılar), hex byte’larıyla · File Anatomy'),
    h1: (t: T) => t('File signatures (magic numbers)', 'Dosya imzaları (sihirli sayılar)'),
    description: (t: T, n: number) => t(
      `${n} file signatures with their bytes in hex, where they sit in the file and the formats that share them, each checked against a real sample file.`,
      `${n} dosya imzası; hex byte’ları, dosyada nerede durdukları ve onları paylaşan formatlarla, her biri gerçek bir örnek dosyada doğrulanmış.`),
  },
  pattern: {
    title: (t: T) => t('Known byte patterns and a hex identifier · File Anatomy', 'Bilinen byte desenleri ve hex tanıma aracı · File Anatomy'),
    h1: (t: T) => t('Known byte patterns', 'Bilinen byte desenleri'),
    description: (t: T, n: number) => t(
      `${n} well-known byte values that are not file signatures, from CAFEBABE and DEADBEEF to heap fills and byte order marks, plus a hex identifier in your browser.`,
      `Dosya imzası olmayan ${n} bilinen byte değeri: CAFEBABE, DEADBEEF, heap dolguları ve byte sırası işaretleri; tarayıcınızda çalışan bir hex tanıma aracıyla.`),
  },
  glossary: {
    title: (t: T) => t('Binary file format glossary · File Anatomy', 'İkili dosya formatı sözlüğü · File Anatomy'),
    h1: (t: T) => t('Binary file format glossary', 'İkili dosya formatı sözlüğü'),
    description: (t: T, n: number) => t(
      `${n} terms of binary file formats, from endianness and LEB128 to central directory and Rich header, with small decoders and the formats whose fields use them.`,
      `Endianness ve LEB128’den merkezi dizine ve Rich başlığına, ikili dosya formatlarının ${n} terimi; küçük çözücüler ve onları kullanan format alanlarıyla.`),
  },
};

/** The heading of an entry page. */
export const entryH1 = (e: Entry, t: T) => (e.section === 'magic' ? t(`${e.name(t)} file signature`, `${e.name(t)} dosya imzası`) : e.name(t));

const termNode = (e: Entry, lang: Lang, t: T) => ({
  '@type': 'DefinedTerm',
  '@id': SITE + entryPath(lang, e).replace(/#.*/, '') + (e.page ? '#term' : '#' + e.slug),
  name: e.section === 'magic' ? entryH1(e, t) : e.name(t),
  ...(e.code ? { termCode: e.code } : {}),
  ...(e.also?.length ? { alternateName: e.also } : {}),
  description: e.lead(t),
  url: SITE + entryPath(lang, e),
  inDefinedTermSet: { '@id': SITE + pathOf(lang, e.section) + '#set' },
});

const whereText = (e: Entry, t: T) => (e.off === undefined ? '' : e.off < 0 ? t(`end − ${-e.off}`, `son − ${-e.off}`) : e.off ? `${e.off} (0x${e.off.toString(16).toUpperCase()})` : '0');

export async function dictIndexPage(lang: Lang, section: Section): Promise<string> {
  const d = await dictionary();
  const t = translator(lang);
  const entries = d[section];
  const info = INDEX[section];
  const name = sectionName(section, t);
  const url = SITE + pathOf(lang, section);
  const description = info.description(t, entries.length);
  const page = base(lang, section, info.title(t), description, 'website', [
    ...common(lang, t),
    { '@type': 'CollectionPage', '@id': url + '#page', name: info.h1(t), url, description, inLanguage: locale(lang), isPartOf: { '@id': SITE + '#website' }, mainEntity: { '@id': url + '#set' }, publisher: ORG },
    { '@type': 'DefinedTermSet', '@id': url + '#set', name: info.h1(t), description, url, inLanguage: locale(lang), publisher: ORG, hasDefinedTerm: entries.map((e) => termNode(e, lang, t)) },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [name, url]]),
  ], info.h1(t));
  const rows = entries.map((e) => ({
    id: e.slug,
    path: e.page ? entryPath(lang, e) : '',
    name: e.name(t),
    code: e.code,
    where: whereText(e, t),
    text: section === 'magic' ? firstSentence(e.more?.(t) ?? '') : firstSentence(e.lead(t)),
  }));
  let tool = null;
  if (section === 'pattern') {
    const data = identifyData(d, lang);
    const sample = '89 50 4E 47 0D 0A 1A 0A 00 00 00 0D 49 48 44 52';
    tool = { json: ld(data), value: sample, hits: identify(parseHex(sample), data, false) };
    // files dropped anywhere on this page go to the identify tool
    Object.assign(page, { drop: 'identify#drop' });
  }
  return edge.render('dict', { page, ...page, section, name, h1: info.h1(t), rows, tool, post: pathOf(lang, 'blog/memory-fill-patterns') });
}

export async function dictEntryPage(lang: Lang, e: Entry, posts: Post[]): Promise<string> {
  const d = await dictionary();
  const t = translator(lang);
  const slug = `${e.section}/${e.slug}`;
  const url = SITE + pathOf(lang, slug);
  const name = sectionName(e.section, t);
  const h1 = entryH1(e, t);
  const description = firstSentence(e.lead(t));
  const fmt = (k: string) => FORMATS.find((f) => f.key === k)!;
  const formats = e.keys.map(fmt);
  const mine = posts.filter((p) => p.lang === lang && (p.md.includes(`${slug}/`) || (e.section !== 'glossary' && p.formats.some((k) => e.keys.includes(k)))));
  const related = [
    ...e.terms.map((s) => d.get('glossary', s)).filter((x): x is Entry => !!x && x !== e),
    ...(e.section === 'glossary' ? [...d.magic, ...d.pattern].filter((x) => x.terms.includes(e.slug)) : []),
  ];
  const page = base(lang, slug, entryTitle(e, t) + ' · File Anatomy', description, 'article', [
    ...common(lang, t),
    termNode(e, lang, t),
    {
      '@type': 'WebPage', '@id': url + '#page', url, name: h1, description, inLanguage: locale(lang),
      isPartOf: { '@id': SITE + '#website' }, mainEntity: { '@id': url + '#term' }, publisher: ORG, image: SITE + ogPath(lang, slug),
      about: formats.slice(0, 12).map((f) => ({ '@type': 'Thing', name: f.name, url: SITE + pathOf(lang, f.key) })),
      ...(mine.length ? { significantLink: mine.map((p) => SITE + pathOf(lang, 'blog/' + p.slug)) } : {}),
    },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [name, SITE + pathOf(lang, e.section)], [h1, url]]),
  ], h1);
  const facts: [string, string][] = [];
  if (e.code) facts.push([t('Bytes (hex)', 'Byte’lar (hex)'), e.code]);
  if (e.ascii) facts.push(['ASCII', e.ascii]);
  if (e.off !== undefined) facts.push([t('Offset', 'Ofset'), e.off < 0 ? t(`${-e.off} bytes before the end`, `sondan ${-e.off} byte önce`) : whereText(e, t)]);
  if (e.section === 'magic') facts.push([t('Formats', 'Formatlar'), formats.map((f) => f.name).join(', ')]);
  if (e.also?.length) facts.push([t('Also called', 'Diğer adları'), e.also.join(', ')]);
  const hits = e.hits.map((h) => ({
    ...hexBlock(d, h, lang),
    file: h.s.path.split('/').pop(),
    format: fmt(h.s.key).name,
    path: hitPath(lang, h),
    off: '0x' + h.o.toString(16).toUpperCase(),
  }));
  const demo = e.demo ? { kind: e.demo, value: DEMO_INPUT[e.demo].value, hex: DEMO_INPUT[e.demo].hex, out: decode(e.demo, DEMO_INPUT[e.demo].value, lang === 'tr').join('\n') } : null;
  return edge.render('entry', {
    page, ...page,
    sec: { name, path: pathOf(lang, e.section) },
    entry: { h1, lead: e.lead(t), section: e.section, md: pathOf(lang, slug) + 'llms.txt' },
    facts,
    demo,
    bytes: e.bytes ? { ...bytesText(t), rows: bytesRows(e, t) } : null,
    hits,
    more: e.more ? { title: moreTitle(e, t), text: e.more(t) } : null,
    uses: (e.uses ?? []).map((u) => ({ name: fmt(u.key).name, path: pathOf(lang, u.key), fields: usedNames(d, u, lang).join(', '), count: u.fields.length })),
    formats: e.section === 'glossary' ? [] : formats.map((f) => card(f, lang, t)),
    dl: { heading: t('Related entries', 'İlgili kayıtlar'), groups: dictLinks(lang, t, Object.fromEntries(SECTIONS.map((s) => [s, related.filter((x) => x.section === s)])) as Record<Section, Entry[]>) },
    posts: mine.map(postCard),
  });
}

