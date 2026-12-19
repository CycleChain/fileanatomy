// Service worker: precaches the home pages and the viewer's code, and keeps every page and sample once it is opened, so those work offline.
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

sw.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(__PRECACHE__.map((p) => new URL(p, sw.location.href).href)))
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
          void caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit || req.mode !== 'navigate') return hit ?? Response.error();
        // a page never opened before: go to the home page, at its own address because its links are relative
        const root = new URL('./', sw.location.href).href;
        const home = req.url.startsWith(root + 'tr/') ? root + 'tr/' : root;
        return (await caches.match(home)) ? Response.redirect(home) : Response.error();
      }),
  );
});
