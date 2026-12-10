// The AI settings popover: the model list becomes a searchable Tom Select the first time it opens.
import type { Context } from 'cyclewire';
import TomSelect from 'tom-select';

/** Copied by Tom Select from the option's data-* attributes. */
interface ModelData {
  name: string;
  quant: string;
  gb: string;
  /** The "recommended" label, only on the default model. */
  rec?: string;
}

export function open(_: Context) {
  const sel = document.getElementById('amodel') as (HTMLSelectElement & { tomselect?: TomSelect }) | null;
  if (!sel || sel.tomselect) return;
  const line = (d: ModelData, esc: (s: string) => string) =>
    `<span class="mn">${esc(d.name)}</span><span class="mq">${esc(d.quant)}</span><span class="mg">${esc(d.gb)} GB</span>` +
    (d.rec ? `<span class="mr">${esc(d.rec)}</span>` : '');
  new TomSelect(sel, {
    plugins: ['dropdown_input'], // the search box sits at the top of the list, the chosen model stays readable
    maxOptions: null,
    searchField: ['name', 'quant', 'text'],
    sortField: [{ field: '$score' }, { field: '$order' }],
    render: {
      option: (d: ModelData, esc: (s: string) => string) => `<div class="mo">${line(d, esc)}</div>`,
      item: (d: ModelData, esc: (s: string) => string) => `<div class="mo">${line(d, esc)}</div>`,
      no_results: (d: { input: string }, esc: (s: string) => string) =>
        `<div class="no-results">${document.documentElement.lang === 'tr' ? 'Eşleşen model yok' : 'No model matches'}: “${esc(d.input)}”</div>`,
    },
  });
}
