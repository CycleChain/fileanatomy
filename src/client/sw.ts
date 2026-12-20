// Service worker: precaches the home pages and the viewer's code, and keeps every page and sample once it is opened, also across deploys, so those work offline.
// Built by scripts/build.ts, which defines the two constants below.
declare const __VERSION__: string;
declare const __PRECACHE__: string[];

interface SwScope {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', fn: (e: { waitUntil(p: Promise<unknown>): void }) => void): void;
  addEventListener(type: 'fetch', fn: (e: { request: Request; respondWith(r: Promise<Response>): void }) => void): void;
}
const sw = self as unknown as SwScope;
const CACHE = 'fa-' + __VERSION__;

/** Opened pages and samples carried over to a new version, the latest ones; more would make every deploy a long download. */
const KEEP = 100;

/** Asks again for what the reader opened under the previous version, so it stays available offline after a deploy. */
async function carryOver(next: Cache) {
  const old = new Map<string, Response>();
  for (const name of await caches.keys()) {
    if (!name.startsWith('fa-') || name === CACHE) continue;
    const cache = await caches.open(name);
    for (const req of await cache.keys()) {
      const url = req.url.split(/[?#]/)[0]!;
      const res = await cache.match(req);
      old.delete(url); // opened again later: it counts as recent
      if (res && !(await next.match(url))) old.set(url, res);
    }
  }
  for (const [url, kept] of [...old].slice(-KEEP)) {
    const res = await fetch(url).catch(() => null);
    // gone from the site, or moved (a browser refuses a redirected copy for a page): drop it
    if (res && (res.redirected || res.status === 404 || res.status === 410)) continue;
    // a lost connection or a server error: the old copy is better than none
    await next.put(url, res?.ok ? res : kept);
  }
}

/** Stores an answer in this version's cache, and in the next one's while that version waits to take over. */
async function keep(req: Request, res: Response) {
  const names = new Set([CACHE, ...(await caches.keys()).filter((k) => k.startsWith('fa-'))]);
  for (const name of names) await (await caches.open(name)).put(req, res.clone());
}

sw.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(async (c) => {
        await c.addAll(__PRECACHE__.map((p) => new URL(p, sw.location.href).href));
        await carryOver(c);
      })
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fa-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== sw.location.origin) return;
  // network first so a new deploy never mixes fresh pages with stale CSS or scripts; the cache is the offline copy
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          void keep(req, copy);
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(req, { ignoreSearch: true });
        if (hit || req.mode !== 'navigate') return hit ?? Response.error();
        // a page never opened before: go to the home page, at its own address because its links are relative
        const root = new URL('./', sw.location.href).href;
        const home = req.url.startsWith(root + 'tr/') ? root + 'tr/' : root;
        return (await cache.match(home)) ? Response.redirect(home) : Response.error();
      }),
  );
});
