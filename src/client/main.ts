import { start } from 'cyclewire';

// The page is complete static HTML; the viewer code loads only when someone reaches for it.
start({
  events: ['pointerover', 'pointerout', 'dragover', 'dragleave', 'drop'],
  actions: {
    viewer: () => import('./actions/viewer'),
  },
});
