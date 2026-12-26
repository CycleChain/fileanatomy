// Tells Bing, Yandex, Naver and the other IndexNow engines (not Google) which pages changed today, after a deploy.
// `bun scripts/indexnow.ts --all` sends every page: only after a redesign, the protocol asks for changed pages.
import { SITE } from '../src/site/paths';

/** Public by design: the engines read it back from `<key>.txt` on the site to check who is asking. */
export const INDEXNOW_KEY = 'd9e9e38d81bf47ca851a145f6c0434b7';

/** Page addresses in a sitemap; with `day`, only those last changed on it. */
export const pagesOf = (sitemap: string, day?: string) =>
  [...sitemap.matchAll(/<loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)].filter((m) => !day || m[2] === day).map((m) => m[1]!);

if (import.meta.main) {
  // git's %cs is the local day, so this is too
  const urlList = pagesOf(await Bun.file('dist/sitemap.xml').text(), process.argv.includes('--all') ? undefined : new Date().toLocaleDateString('sv'));
  if (!urlList.length) console.log('IndexNow: no page changed today');
  else {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, urlList }),
    });
    console.log(`IndexNow: ${urlList.length} pages, HTTP ${res.status}${res.ok ? '' : ' ' + (await res.text()).slice(0, 200)}`);
  }
}
