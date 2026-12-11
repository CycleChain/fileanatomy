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
import type { Post } from './blog';
import { mapSvg } from '../view/map';
import type { Model } from '../core/model';
import { archiveTree, details, diagnosis, fieldList, hexView, legend, readout, ribbon, ruler, traitsPanel, zoomControls } from '../view/render';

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

function base(lang: Lang, slug: string, title: string, description: string, ogType: string, jsonld: object[], imageAlt: string) {
  // search results show about 60 characters of a title: drop the site suffix when it would pass that
  if (title.length > 60) title = title.replace(/ · File Anatomy$/, '');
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
    llms: here + 'llms.txt',
    nav: CATEGORIES.map((c) => ({ name: c.name(t), path: pathOf(lang, c.key), current: c.key === slug })),
    blog: { path: pathOf(lang, 'blog'), current: slug === 'blog' || slug.startsWith('blog/') },
    compare: { path: pathOf(lang, 'compare'), current: slug === 'compare' },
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

const crumbs = (items: [string, string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
});

/** Panels for the viewer; empty on pages without a file. */
/** The Contents tab for archives; '' for other formats. */
const tree = (m: Model | null, b: Uint8Array | undefined, lang: Lang) => {
  const entries = m && b ? archiveEntries(m.fmt, b) : null;
  return entries ? archiveTree(entries, lang) : '';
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
      hex: m && bytes ? hexView(m, bytes, 0, 16, lang, sel) : '',
      details: m && bytes ? details(m, bytes, sel, lang) : '',
      list: m ? fieldList(m, lang, sel) : '',
      tree: tree(m, bytes, lang),
      map: m && bytes ? mapSvg(m, name, bytes.length, lang) : '',
    },
  };
}

export function homePage(lang: Lang): Promise<string> {
  const t = translator(lang);
  const title = t('File Anatomy · every byte of a file format, explained', 'File Anatomy · dosya formatlarının her byte’ı, açıklamalı');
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

export function categoryPage(lang: Lang, c: Category): Promise<string> {
  const t = translator(lang);
  const formats = FORMATS.filter((f) => f.category === c.key);
  const title = t(`${c.name(t)} file formats, byte by byte · File Anatomy`, `${c.name(t)}: dosya formatları byte byte · File Anatomy`);
  const description = `${c.summary(t)} ${formats.map((f) => f.name).join(', ')}.`;
  const url = SITE + pathOf(lang, c.key);
  const page = base(lang, c.key, title, description, 'website', [
    ...common(lang, t),
    { '@type': 'CollectionPage', '@id': url + '#page', name: c.name(t), url, inLanguage: locale(lang), description, isPartOf: { '@id': SITE + '#website' }, publisher: ORG },
    { '@type': 'ItemList', numberOfItems: formats.length, itemListElement: formats.map((f, i) => ({ '@type': 'ListItem', position: i + 1, name: f.name, url: SITE + pathOf(lang, f.key), description: f.summary(t) })) },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [c.name(t), url]]),
  ], c.name(t));
  return edge.render('category', { page, ...page, category: { name: c.name(t), summary: c.summary(t), formats: formats.map((f) => card(f, lang, t)) } });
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

export async function formatPage(lang: Lang, f: Format, bytes: Uint8Array): Promise<string> {
  const t = translator(lang);
  const c = CATEGORIES.find((x) => x.key === f.category)!;
  const faq = faqFor(f.key, t);
  const title = t(`${f.name} file format, byte by byte · File Anatomy`, `${f.name} dosya formatı, byte byte · File Anatomy`);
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
  if (faq.length)
    graph.push({
      '@type': 'FAQPage',
      '@id': url + '#faq',
      url,
      name: t(`${f.name}: frequently asked questions`, `${f.name}: sık sorulan sorular`),
      inLanguage: locale(lang),
      isPartOf: { '@id': SITE + '#website' },
      about: { '@id': url + '#article' },
      mainEntity: faq.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a, author: ORG } })),
    });
  const page = base(lang, f.key, title, description, 'article', graph, t(`Byte structure of a ${f.name} file`, `${f.name} dosyasının byte yapısı`));
  const link = page.link;
  return edge.render('format', {
    page,
    ...page,
    category: { name: c.name(t), path: pathOf(lang, c.key) },
    format: { name: f.name, summary: f.summary(t), exts: exts(f), mime: f.mime },
    faq,
    defs: (await definitions(f)).map((d) => ({ ...d, href: link('samples/' + d.file), name: d.file.split('/')[1] })),
    src: link('samples/' + f.sample),
    presets: presetTabs(f, t, await loadPresets(f.key)),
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

export function blogPage(lang: Lang, posts: Post[]): Promise<string> {
  const t = translator(lang);
  const mine = posts.filter((p) => p.lang === lang);
  const title = t('Blog · File Anatomy', 'Blog · File Anatomy');
  const description = t('Notes on file formats: how files identify themselves, how containers are laid out, and what the bytes of real files say.', 'Dosya formatları üzerine yazılar: dosyalar kendini nasıl tanıtır, kapsayıcılar nasıl dizilir, gerçek dosyaların byte’ları ne söyler.');
  const url = SITE + pathOf(lang, 'blog');
  const page = base(lang, 'blog', title, description, 'website', [
    ...common(lang, t),
    {
      '@type': 'Blog', '@id': url + '#blog', name: BLOG_NAME(t), url, description, inLanguage: locale(lang), publisher: ORG, isPartOf: { '@id': SITE + '#website' },
      blogPost: mine.map((p) => ({ '@id': SITE + pathOf(lang, 'blog/' + p.slug) + '#post' })),
    },
    crumbs([['File Anatomy', SITE + pathOf(lang)], ['Blog', url]]),
  ], BLOG_NAME(t));
  return edge.render('blog', { page, ...page, posts: mine.map(postCard) });
}

export function postPage(lang: Lang, p: Post): Promise<string> {
  const t = translator(lang);
  const slug = 'blog/' + p.slug;
  const url = SITE + pathOf(lang, slug);
  const formats = p.formats.map((k) => FORMATS.find((f) => f.key === k)).filter((f): f is Format => !!f);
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
  ], p.title);
  return edge.render('post', {
    page, ...page,
    post: { ...postCard(p), html: p.html, toc: p.toc, updated: p.updated !== p.date ? dateText(lang, p.updated) : '', tags: p.tags, md: pathOf(lang, slug) + 'index.md' },
    formats: formats.map((f) => card(f, lang, t)),
  });
}
