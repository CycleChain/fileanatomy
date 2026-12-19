import { start } from 'cyclewire';
import { fitHex, startNav } from './nav';
import { applyPrefs } from './prefs';

// Pages are complete static HTML; each action's code loads only when someone reaches for it.
start({
  events: ['pointerover', 'pointerout', 'pointermove', 'dragover', 'dragleave', 'drop'],
  actions: {
    viewer: () => import('./actions/viewer'),
    theme: () => import('./actions/theme'),
    ribbon: () => import('./actions/ribbon'),
    search: () => import('./actions/search'),
    ask: () => import('./actions/ask'),
    report: () => import('./actions/report'),
    code: () => import('./actions/code'),
    aiset: () => import('./actions/aiset'),
    magic: () => import('./actions/magic'),
    map: () => import('./actions/map'),
    blog: () => import('./actions/blog'),
    compare: () => import('./actions/compare'),
    viz: () => import('./actions/viz'),
    pixels: () => import('./actions/pixels'),
    preset: () => import('./actions/preset'),
    disasm: () => import('./actions/disasm'),
    identify: () => import('./actions/identify'),
    decode: () => import('./actions/decode'),
  },
});

startNav();
fitHex();

// the home hero's tesseract loads once the page is idle, so it never delays the content
const tess = document.querySelector<HTMLCanvasElement>('canvas.tess');
if (tess) (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200)))(() => void import('./hero/tesseract').then((h) => h.start(tess)));

// a file picked in a blog demo opens here in place of the sample (see actions/magic.ts)
if (location.hash === '#open' && document.getElementById('viewer') && 'caches' in window) {
  history.replaceState(null, '', location.pathname + location.search);
  void caches.open('handoff').then(async (c) => {
    const r = await c.match('/handoff');
    await c.delete('/handoff');
    if (!r) return;
    const file = new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') ?? 'file'));
    const viewer = await import('./actions/viewer');
    await viewer.state().catch(() => null); // let the sample finish first: a parse started later cancels an earlier one
    await viewer.openFile(file);
  });
}

// a format page's pictures (under the map, and in the Pixels tab) need its sample parsed: start that when they come near
const vizb = document.querySelector('.vizb');
if (vizb && document.querySelector('#viewer[data-src]')) {
  const io = new IntersectionObserver(
    (es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void import('./actions/viewer').then((v) => v.state());
    },
    { rootMargin: '300px' },
  );
  io.observe(vizb);
  const pxb = document.getElementById('pxb');
  if (pxb) io.observe(pxb);
}
// links that name a preset or the two samples to compare
if (document.getElementById('presets') && new URLSearchParams(location.search).has('preset')) void import('./actions/preset').then((p) => p.fromUrl());
if (document.getElementById('compare') && location.search) void import('./actions/compare').then((c) => c.fromQuery());

// a post summarises itself for someone who turned the on-device AI on before (the model comes from cache)
try {
  if (document.querySelector('.post .prose') && localStorage.getItem('ai') === 'on') void import('./actions/ask').then((a) => a.warm());
} catch {
  // storage blocked
}

// Apple keyboards zoom with Cmd; the hint and the wheel handler follow the platform.
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
if (MAC) document.documentElement.classList.add('mac');
applyPrefs();

// Ctrl (Cmd on a Mac) + wheel (and trackpad pinch) over the ribbon zooms it instead of the page. The listener
// must be non-passive to stop the browser zoom, so it lives here rather than in an action.
window.addEventListener(
  'wheel',
  (e) => {
    if (!(e.target instanceof Element)) return;
    const zoom = e.ctrlKey || (MAC && e.metaKey);
    if (zoom && e.target.closest('#rib')) {
      e.preventDefault();
      void import('./actions/ribbon').then((r) => r.wheel(e));
    } else if (e.target.closest('#map') && (zoom || document.fullscreenElement || document.querySelector('.mapw.fs'))) {
      // in full screen there is no page to scroll, so the plain wheel zooms too
      e.preventDefault();
      void import('./actions/map').then((r) => r.wheel(e));
    }
  },
  { passive: false },
);

// Offline support; main.js lives in assets/, the worker at the site root so it controls every page.
if ('serviceWorker' in navigator) {
  // this page and its sample loaded before the new worker took over: ask for them again, so it keeps them too
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const sample = document.querySelector<HTMLElement>('[data-src]')?.dataset.src;
    for (const url of [location.href, sample]) if (url) void fetch(url).catch(() => {});
  });
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
}
