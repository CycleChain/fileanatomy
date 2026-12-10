// Page data and rendering. Templates live in src/site/views (Edge); the viewer panels come from
// src/view/render.ts because the browser renders the same markup after a file is opened.
import { Edge } from 'edge.js';
import { LANGS, locale, translator } from '../core/i18n';
import type { Lang, T } from '../core/i18n';
import { CATEGORIES, FORMATS, parse } from '../formats';
import type { Category, Format } from '../formats';
import { faqFor } from '../formats/faq';
import { details, fieldList, hexView, legend, readout, ribbon, ruler, zoomControls } from '../view/render';

export const SITE = 'https://fileanatomy.com/';

/** Output path of a page, relative to dist/: '' is the English home, 'tr/png/' the Turkish PNG page. */
export const pathOf = (lang: Lang, slug = '') => (lang === 'en' ? '' : lang + '/') + (slug ? slug + '/' : '');

/** Relative link between two page paths, so the site works under any base path. */
const rel = (from: string, to: string) => ('../'.repeat(from.split('/').filter(Boolean).length) || './') + to;

/** Where a page's OG image is written, relative to dist/. */
export const ogPath = (lang: Lang, slug = '') => `og/${lang}${slug ? '-' + slug : ''}.png`;

const edge = Edge.create();
edge.mount(new URL('./views', import.meta.url));

const ORG = { '@type': 'Organization', name: 'CycleChain', url: 'https://github.com/CycleChain' };
/** JSON for a <script> block: no "</script>" can close it early. */
const ld = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c');

const exts = (f: Format) => f.exts.map((e) => '.' + e).join(' ');
const card = (f: Format, lang: Lang, t: T) => ({ name: f.name, path: pathOf(lang, f.key), exts: exts(f), summary: f.summary(t) });

function base(lang: Lang, slug: string, title: string, description: string, ogType: string, jsonld: object[], imageAlt: string) {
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
      hex: m && bytes ? hexView(m, bytes, 0, 16, lang, sel) : '',
      details: m && bytes ? details(m, bytes, sel, lang) : '',
      list: m ? fieldList(m, lang, sel) : '',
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
    { '@type': 'WebSite', '@id': SITE + '#website', name: 'File Anatomy', url: SITE + pathOf(lang), inLanguage: locale(lang), description, publisher: ORG },
    { '@type': 'WebApplication', name: 'File Anatomy', url: SITE + pathOf(lang), applicationCategory: 'DeveloperApplication', operatingSystem: 'Any (web browser)', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, isAccessibleForFree: true, publisher: ORG },
    ORG,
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
    { '@type': 'CollectionPage', name: c.name(t), url, inLanguage: locale(lang), description, isPartOf: { '@id': SITE + '#website' } },
    { '@type': 'ItemList', itemListElement: formats.map((f, i) => ({ '@type': 'ListItem', position: i + 1, name: f.name, url: SITE + pathOf(lang, f.key) })) },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [c.name(t), url]]),
  ], c.name(t));
  return edge.render('category', { page, ...page, category: { name: c.name(t), summary: c.summary(t), formats: formats.map((f) => card(f, lang, t)) } });
}

export function formatPage(lang: Lang, f: Format, bytes: Uint8Array): Promise<string> {
  const t = translator(lang);
  const c = CATEGORIES.find((x) => x.key === f.category)!;
  const faq = faqFor(f.key, t);
  const title = t(`${f.name} file format, byte by byte · File Anatomy`, `${f.name} dosya formatı, byte byte · File Anatomy`);
  const description = `${f.summary(t)} ${t('Every field with its offset, size, value and meaning.', 'Her alan ofseti, boyutu, değeri ve anlamıyla.')}`;
  const url = SITE + pathOf(lang, f.key);
  const graph: object[] = [
    {
      '@type': 'TechArticle',
      headline: title,
      description,
      url,
      inLanguage: locale(lang),
      about: { '@type': 'Thing', name: `${f.name} (${f.mime})` },
      keywords: [f.name, ...f.exts.map((e) => '.' + e), f.mime].join(', '),
      image: SITE + ogPath(lang, f.key),
      author: ORG,
      publisher: ORG,
      isAccessibleForFree: true,
    },
    crumbs([['File Anatomy', SITE + pathOf(lang)], [c.name(t), SITE + pathOf(lang, c.key)], [f.name, url]]),
  ];
  if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) });
  const page = base(lang, f.key, title, description, 'article', graph, t(`Byte structure of a ${f.name} file`, `${f.name} dosyasının byte yapısı`));
  const link = page.link;
  return edge.render('format', {
    page,
    ...page,
    category: { name: c.name(t), path: pathOf(lang, c.key) },
    format: { name: f.name, summary: f.summary(t), exts: exts(f), mime: f.mime },
    faq,
    src: link('samples/' + f.sample),
    ...panels(lang, bytes, f.sample, f.sampleNote(t)),
  });
}
