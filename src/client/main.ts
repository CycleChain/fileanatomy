import { start } from 'cyclewire';

// Pages are complete static HTML; each action's code loads only when someone reaches for it.
start({
  events: ['pointerover', 'pointerout', 'dragover', 'dragleave', 'drop'],
  actions: {
    viewer: () => import('./actions/viewer'),
    theme: () => import('./actions/theme'),
    ribbon: () => import('./actions/ribbon'),
    search: () => import('./actions/search'),
    ask: () => import('./actions/ask'),
  },
});

// Ctrl + wheel (and trackpad pinch) over the ribbon zooms it instead of the page. The listener
// must be non-passive to stop the browser zoom, so it lives here rather than in an action.
window.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey || !(e.target instanceof Element) || !e.target.closest('#rib')) return;
    e.preventDefault();
    void import('./actions/ribbon').then((r) => r.wheel(e));
  },
  { passive: false },
);

// Offline support; main.js lives in assets/, the worker at the site root so it controls every page.
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
