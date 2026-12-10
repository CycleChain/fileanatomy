import { start } from 'cyclewire';
import { fitHex, startNav } from './nav';
import { applyPrefs } from './prefs';

// Pages are complete static HTML; each action's code loads only when someone reaches for it.
start({
  events: ['pointerover', 'pointerout', 'dragover', 'dragleave', 'drop'],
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
  },
});

startNav();
fitHex();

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
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
