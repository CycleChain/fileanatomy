// The AI settings popover: the model list becomes a searchable Tom Select the first time it opens;
// every opening refreshes which model is loaded and which ones are already downloaded.
import type { Context } from 'cyclewire';
import TomSelect from 'tom-select';

/** Copied by Tom Select from the option's data-* attributes. */
interface ModelData {
  value: string;
  name: string;
  quant: string;
  gb: string;
  /** The "recommended" label, only on the default model. */
  rec?: string;
}

type Esc = (s: string) => string;
type Picker = HTMLSelectElement & { tomselect?: TomSelect };

const tr = (en: string, trk: string) => (document.documentElement.lang === 'tr' ? trk : en);
/** Model ids whose files WebLLM already holds in its Cache Storage. */
let downloaded = new Set<string>();

const line = (d: ModelData, esc: Esc) => {
  const loaded = document.documentElement.dataset.aimodel === d.value;
  return (
    `<span class="ck" aria-hidden="true">${loaded ? '✓' : ''}</span>` +
    `<span class="mn">${esc(d.name)}</span><span class="mq">${esc(d.quant)}</span>` +
    (loaded ? `<span class="ml">${tr('loaded', 'yüklü')}</span>` : downloaded.has(d.value) ? `<span class="md">${tr('downloaded', 'indirildi')}</span>` : '') +
    (d.rec ? `<span class="mr">${esc(d.rec)}</span>` : '') +
    `<span class="mg">${esc(d.gb)} GB</span>`
  );
};

/** Reads WebLLM's model cache (URLs like …/mlc-ai/<id>/resolve/main/…); empty when storage is blocked. */
async function scanDownloads() {
  const ids = new Set<string>();
  try {
    if (!(await caches.has('webllm/model'))) return ids;
    for (const r of await (await caches.open('webllm/model')).keys()) {
      const m = /\/([^/]+)\/resolve\//.exec(r.url);
      if (m) ids.add(decodeURIComponent(m[1]!));
    }
  } catch {
    // no Cache Storage (private mode, blocked): show no marks
  }
  return ids;
}

function picker(sel: Picker) {
  if (sel.tomselect) return sel.tomselect;
  return new TomSelect(sel, {
    plugins: ['dropdown_input'], // the search box sits at the top of the list, the chosen model stays readable
    maxOptions: null,
    searchField: ['name', 'quant', 'text'],
    sortField: [{ field: '$score' }, { field: '$order' }],
    render: {
      option: (d: ModelData, esc: Esc) => `<div class="mo">${line(d, esc)}</div>`,
      item: (d: ModelData, esc: Esc) => `<div class="mo">${line(d, esc)}</div>`,
      no_results: (d: { input: string }, esc: Esc) => `<div class="no-results">${tr('No model matches', 'Eşleşen model yok')}: “${esc(d.input)}”</div>`,
    },
  });
}

/** Shows the default button only when another model is chosen. */
function syncDefault(sel: HTMLSelectElement) {
  const btn = document.getElementById('adef');
  if (btn) btn.hidden = !!sel.selectedOptions[0]?.defaultSelected;
}

export async function open(_: Context) {
  const sel = document.getElementById('amodel') as Picker | null;
  if (!sel) return;
  const ts = picker(sel);
  syncDefault(sel);
  if (!sel.dataset.watch) {
    sel.dataset.watch = '1';
    sel.addEventListener('change', () => syncDefault(sel));
  }
  downloaded = await scanDownloads();
  ts.clearCache(); // option HTML is cached: redraw it with the loaded/downloaded marks
  ts.refreshItems();
  if (ts.isOpen) ts.refreshOptions(false);
}

/** "Use the default model": selects the recommended model through the normal change path. */
export function reset(_: Context) {
  const sel = document.getElementById('amodel') as Picker | null;
  const def = sel && [...sel.options].find((o) => o.defaultSelected);
  if (!sel || !def) return;
  if (sel.tomselect) sel.tomselect.setValue(def.value);
  else {
    sel.value = def.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
