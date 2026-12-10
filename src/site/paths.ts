// Site address and page paths; kept apart from page.ts so the server does not bundle the page renderer.
import type { Lang } from '../core/i18n';

export const SITE = 'https://fileanatomy.com/';

/** Output path of a page, relative to dist/: '' is the English home, 'tr/png/' the Turkish PNG page. */
export const pathOf = (lang: Lang, slug = '') => (lang === 'en' ? '' : lang + '/') + (slug ? slug + '/' : '');

/** Where a page's OG image is written, relative to dist/. */
export const ogPath = (lang: Lang, slug = '') => `og/${lang}${slug ? '-' + slug.replace(/\//g, '-') : ''}.png`;
