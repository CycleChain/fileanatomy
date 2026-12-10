import { showModel } from './modelinfo';

// Choices kept in localStorage that the static HTML cannot know: applied on load and after a page swap.
export function applyPrefs() {
  try {
    document.documentElement.toggleAttribute('data-fold', !!localStorage.getItem('fold'));
    // the pages ship a horizontal map; redraw it for someone who picked vertical
    if (localStorage.getItem('mapdir') === 'v' && document.getElementById('map')?.firstElementChild) void import('./actions/map').then((m) => m.draw('v'));
    const bview = localStorage.getItem('bview');
    if (bview) void import('./actions/blog').then((b) => b.apply(bview));
    document.getElementById('amd')?.setAttribute('aria-pressed', String(localStorage.getItem('amd') !== 'off'));
    const len = localStorage.getItem('alen');
    const radio = len && document.querySelector<HTMLInputElement>(`#aiset input[value="${CSS.escape(len)}"]`);
    if (radio) radio.checked = true;
    const model = localStorage.getItem('model');
    const select = document.getElementById('amodel') as HTMLSelectElement | null;
    if (model && select && [...select.options].some((o) => o.value === model)) {
      select.value = model;
      showModel(select); // no change event: that would drop a model that is loading
    }
  } catch {
    // storage blocked: defaults stay
  }
}
