import { colsFor } from './cols';
// While the on-device model is loaded (or loading), links within the site swap the page in place
// instead of reloading it: a reload would drop the model from GPU memory and start it again.
import { applyPrefs } from './prefs';
const PAGE = /\/$|\.html$/;
/** The path whose page is on screen; hash-only history steps keep it. */
let shown = location.pathname;
/** The latest page change; an older one that finishes later is dropped. */
let seq = 0;

/** The model lives as long as this document, so only then is a page change worth intercepting. */
const modelUp = () => document.documentElement.dataset.ai !== undefined;

async function go(url: URL, push: boolean) {
  const mine = ++seq;
  let html: string;
  try {
    const res = await fetch(url);
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) throw new Error(String(res.status));
    html = await res.text();
  } catch {
    location.href = url.href; // offline or failed: let the browser show whatever it can
    return;
  }
  if (mine !== seq) return;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.documentElement.lang !== document.documentElement.lang) {
    location.href = url.href; // the other language has its own dock text; reload
    return;
  }
  const viewer = await import('./actions/viewer');
  if (mine !== seq) return;
  viewer.reset();
  document.title = doc.title;
  for (const sel of ['link[rel=canonical]', 'meta[name=description]']) document.querySelector(sel)?.replaceWith(doc.querySelector(sel)!.cloneNode());
  // every body attribute follows the page: data-root is relative to it, so a stale one breaks links
  for (const a of [...document.body.attributes]) if (!doc.body.hasAttribute(a.name)) document.body.removeAttribute(a.name);
  for (const a of [...doc.body.attributes]) document.body.setAttribute(a.name, a.value);
  document.body.replaceChildren(...doc.body.childNodes);
  if (push) history.pushState(null, '', url);
  shown = url.pathname;
  if (url.hash) document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
  else scrollTo(0, 0);
  fitHex();
  applyPrefs();
  (await import('./actions/ask')).swapped();
}

/**
 * The static hex has 16 columns. A narrower panel gets its rows re-chunked at once, so the first
 * paint fits, and then loads the viewer, which re-renders the same window from the parsed model.
 */
export function fitHex() {
  const hex = document.getElementById('hex');
  if (!hex || hex.scrollWidth <= hex.clientWidth + 1) return;
  const rows = [...hex.querySelectorAll<HTMLElement>(':scope > .r')];
  const cols = colsFor(hex);
  if (rows.length && cols < rows[0]!.querySelector('.h')!.children.length) {
    const base = parseInt(rows[0]!.querySelector('.o')!.textContent!, 16) || 0;
    const cells = (sel: string) => rows.flatMap((r) => [...r.querySelector(sel)!.children].filter((c) => c.tagName !== 'S'));
    const [hs, as] = [cells('.h'), cells('.a')];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < hs.length; i += cols) {
      const r = document.createElement('div');
      r.className = 'r';
      r.innerHTML = `<span class=o>${(base + i).toString(16).padStart(8, '0')}</span><span class=h></span><span class=a></span>`;
      const pad = Array.from({ length: Math.max(0, i + cols - hs.length) }, () => document.createElement('s'));
      r.children[1]!.append(...hs.slice(i, i + cols), ...pad);
      r.children[2]!.append(...as.slice(i, i + cols), ...pad.map(() => document.createElement('s')));
      frag.append(r);
    }
    rows[0]!.before(frag);
    for (const r of rows) r.remove();
  }
  void import('./actions/viewer').then((v) => v.state()).catch(() => {});
}

export function startNav() {
  document.addEventListener('click', (e) => {
    if (!modelUp() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!(a instanceof HTMLAnchorElement) || a.target || a.hasAttribute('download')) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || !PAGE.test(url.pathname)) return;
    if (url.pathname === location.pathname && url.hash) return; // in-page anchor
    e.preventDefault();
    void go(url, true);
  });
  addEventListener('popstate', () => {
    if (location.pathname === shown) return;
    if (modelUp()) void go(new URL(location.href), false);
    else location.reload();
  });
}
