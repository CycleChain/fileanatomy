import { start } from 'cyclewire';

// Pages are complete static HTML; each action's code loads only when someone reaches for it.
start({
  events: ['pointerover', 'pointerout', 'dragover', 'dragleave', 'drop'],
  actions: {
    viewer: () => import('./actions/viewer'),
    theme: () => import('./actions/theme'),
  },
});
