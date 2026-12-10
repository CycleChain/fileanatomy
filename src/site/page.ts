import { esc } from '../core/bytes';
import { LANGS, translator } from '../core/i18n';
import type { Lang, T } from '../core/i18n';
import { CATEGORIES, FORMATS, parse } from '../formats';
import type { Category, Format } from '../formats';
import { details, fieldList, hexView, legend, readout, ribbon, ruler, zoomControls } from '../view/render';

export const SITE = 'https://fileanatomy.com/';

/** Output path of a page, relative to dist/: '' is the English home, 'tr/png/' the Turkish PNG page. */
export const pathOf = (lang: Lang, slug = '') => (lang === 'en' ? '' : lang + '/') + (slug ? slug + '/' : '');

/** Relative link between two page paths, so the site works under any base path. */
const rel = (from: string, to: string) => ('../'.repeat(from.split('/').filter(Boolean).length) || './') + to;

interface Layout {
  lang: Lang;
  slug: string;
  title: string;
  description: string;
  body: string;
}

function layout({ lang, slug, title, description, body }: Layout): string {
  const t = translator(lang);
  const here = pathOf(lang, slug);
  const link = (to: string) => rel(here, to);
  const other = LANGS.find((l) => l !== lang)!;
  const alternates = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}${pathOf(l, slug)}">`).join('\n');
  const nav = CATEGORIES.map((c) => `<a href="${link(pathOf(lang, c.key))}"${slug === c.key ? ' aria-current=page' : ''}>${c.name(t)}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${here}">
${alternates}
<link rel="alternate" hreflang="x-default" href="${SITE}${pathOf('en', slug)}">
<script>try{var m=localStorage.getItem('theme');if(m==='light'||m==='dark')document.documentElement.dataset.theme=m}catch(e){}</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="manifest" href="${link('manifest.webmanifest')}">
<link rel="icon" type="image/png" sizes="32x32" href="${link('assets/icons/icon-32.png')}">
<link rel="apple-touch-icon" href="${link('assets/icons/icon-180.png')}">
<meta name="theme-color" content="#e9eaec" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141517" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="${link('assets/style.css')}">
<script type="module" src="${link('assets/main.js')}"></script>
</head>
<body cw-on-dragover="viewer#drag" cw-on-dragleave="viewer#dragEnd" cw-on-drop="viewer#drop" cw-prevent="dragover drop">
<header class="band topbar">
  <a class="brand" href="${link(pathOf(lang))}">File Anatomy</a>
  <nav class="sw" aria-label="${t('Categories', 'Kategoriler')}">
    ${nav}
    <a href="${link(pathOf(other, slug))}" hreflang="${other}" lang="${other}">${other === 'tr' ? 'Türkçe' : 'English'}</a>
    <button type="button" class="theme" cw-action="theme#cycle" aria-label="${t('Colour theme', 'Renk teması')}"><span class=ts>${t('Theme: system', 'Tema: sistem')}</span><span class=tl>${t('Theme: light', 'Tema: açık')}</span><span class=td>${t('Theme: dark', 'Tema: koyu')}</span></button>
  </nav>
</header>
${body}
<footer class="band foot"><p>${t('Built by', 'Geliştiren:')} <a href="https://github.com/CycleChain">CycleChain</a> · <a href="https://github.com/CycleChain/fileanatomy">${t('Source on GitHub', 'Kaynak kodu GitHub’da')}</a> · Apache-2.0. ${t('Files you open never leave your browser.', 'Açtığınız dosyalar tarayıcınızdan çıkmaz.')}</p></footer>
</body>
</html>
`;
}

const openControl = (t: T) => `<label class="open">${t('Open a file', 'Dosya aç')}<input type="file" id="fi" cw-action="viewer#open"></label>`;

/** The viewer: ribbon, readout, hex grid, details and field list. Empty and hidden on the home page. */
function viewer(lang: Lang, opts: { src?: string; name?: string; bytes?: Uint8Array; note?: string }) {
  const t = translator(lang);
  const { bytes } = opts;
  const m = bytes ? parse(bytes, lang) : null;
  const sel = m ? Math.min(1, m.fields.length - 1) : -1;
  return `<div id="viewer-wrap"${m ? '' : ' hidden'}>
<section class="band" style="padding-top:4px">
  <div class="rib" id="rib" aria-label="${t('File structure', 'Dosya yapısı')}" cw-action="viewer#pick">${m ? ribbon(m, sel) : ''}</div>
  <div class="ruler" id="ruler">${bytes ? ruler(bytes.length, lang) : ''}</div>
  <div class="legrow"><div class="leg">${legend(lang)}</div>${zoomControls(lang)}</div>
  <p class="read" id="read">${m && bytes ? readout(m, opts.name!, bytes.length, lang, opts.note) : ''}</p>
</section>
<main class="band" style="padding-top:0" id="viewer"${opts.src ? ` data-src="${opts.src}"` : ''}>
  <div class="pn hex" id="hex" tabindex="0" aria-label="${t('Hex view; arrow keys move between fields', 'Hex görünümü; ok tuşları alanlar arasında gezer')}"
    cw-action="viewer#pick" cw-on-pointerover="viewer#hover" cw-on-pointerout="viewer#out" cw-on-keydown="viewer#keys">${m && bytes ? hexView(m, bytes, 0, 16, lang, sel) : ''}</div>
  <div class="side">
    <div class="pn det" id="det" aria-live="polite">${m && bytes ? details(m, bytes, sel, lang) : ''}</div>
    <div class="pn lst" id="lst"><table><tbody id="tb" cw-action="viewer#pick" cw-on-keydown="viewer#keys">${m ? fieldList(m, lang, sel) : ''}</tbody></table></div>
  </div>
</main>
</div>`;
}

const formatCard = (f: Format, t: T, link: (to: string) => string, lang: Lang) =>
  `<a class="card" href="${link(pathOf(lang, f.key))}"><b>${f.name}</b><span>${f.summary(t)}</span></a>`;

export function homePage(lang: Lang): string {
  const t = translator(lang);
  const link = (to: string) => rel(pathOf(lang), to);
  const sections = CATEGORIES.map(
    (c) => `<section class="cat"><h2><a href="${link(pathOf(lang, c.key))}">${c.name(t)}</a></h2><p>${c.summary(t)}</p><div class="cards">${FORMATS.filter((f) => f.category === c.key)
      .map((f) => formatCard(f, t, link, lang))
      .join('')}</div></section>`,
  ).join('');
  return layout({
    lang,
    slug: '',
    title: t('File Anatomy · every byte of a file format, explained', 'File Anatomy · dosya formatlarının her byte’ı, açıklamalı'),
    description: t(
      'See the binary structure of file formats byte by byte: offsets, sizes, decoded values and what each field means. Open your own file; it never leaves your browser.',
      'Dosya formatlarının binary yapısını byte byte görün: ofsetler, boyutlar, çözülmüş değerler ve her alanın anlamı. Kendi dosyanızı açın; tarayıcınızdan çıkmaz.',
    ),
    body: `<section class="band intro">
  <div>
    <h1>${t('Every byte of a file format, visualised and explained', 'Dosya formatlarının her byte’ı, görsel ve açıklamalı')}</h1>
    <p class="lede">${t('Open any file to see which field each byte belongs to, or browse the formats below.', 'Her byte’ın hangi alana ait olduğunu görmek için bir dosya açın ya da aşağıdaki formatlara göz atın.')}</p>
  </div>
  ${openControl(t)}
</section>
${viewer(lang, {})}
<div class="band cats">${sections}</div>`,
  });
}

export function categoryPage(lang: Lang, c: Category): string {
  const t = translator(lang);
  const link = (to: string) => rel(pathOf(lang, c.key), to);
  return layout({
    lang,
    slug: c.key,
    title: `${c.name(t)} · File Anatomy`,
    description: c.summary(t),
    body: `<section class="band intro">
  <div>
    <p class="crumbs"><a href="${link(pathOf(lang))}">File Anatomy</a> / ${c.name(t)}</p>
    <h1>${c.name(t)}</h1>
    <p class="lede">${c.summary(t)}</p>
  </div>
</section>
<div class="band cats"><div class="cards">${FORMATS.filter((f) => f.category === c.key)
      .map((f) => formatCard(f, t, link, lang))
      .join('')}</div></div>`,
  });
}

export function formatPage(lang: Lang, f: Format, bytes: Uint8Array): string {
  const t = translator(lang);
  const c = CATEGORIES.find((x) => x.key === f.category)!;
  const link = (to: string) => rel(pathOf(lang, f.key), to);
  return layout({
    lang,
    slug: f.key,
    title: t(`${f.name} file format, byte by byte · File Anatomy`, `${f.name} dosya formatı, byte byte · File Anatomy`),
    description: `${f.summary(t)} ${t('Every field with its offset, size, value and meaning.', 'Her alan ofseti, boyutu, değeri ve anlamıyla.')}`,
    body: `<section class="band intro">
  <div>
    <p class="crumbs"><a href="${link(pathOf(lang))}">File Anatomy</a> / <a href="${link(pathOf(lang, c.key))}">${c.name(t)}</a> / ${f.name}</p>
    <h1>${f.name}</h1>
    <p class="lede">${f.summary(t)}</p>
  </div>
  ${openControl(t)}
</section>
${viewer(lang, { src: link('samples/' + f.sample), name: f.sample, bytes, note: f.sampleNote(t) })}`,
  });
}
