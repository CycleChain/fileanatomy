// The compare page: two files parsed off the main thread by the viewer's parse worker, then diffed here.
import type { Context } from 'cyclewire';
import { esc } from '../../core/bytes';
import { diff } from '../../core/diff';
import { translator } from '../../core/i18n';
import type { Lang } from '../../core/i18n';
import type { Model } from '../../core/model';
import { sampleUrl } from '../../core/presets';
import { blockRows, blockStrips, fileLine, hexPair, rows, summary } from '../../view/compare';
import type { ParseRequest } from '../parse-worker';

type Slot = 'a' | 'b';
interface Parsed {
  m: Model;
  b: Uint8Array;
}

const MAX_FILE = 512 * 1024 * 1024;
const files: Record<Slot, Parsed | null> = { a: null, b: null };
const workers: Record<Slot, Worker | null> = { a: null, b: null };
/** Bumped by every load of a side, so a result that comes back after a newer pick is dropped. */
const gen: Record<Slot, number> = { a: 0, b: 0 };
let cur = -1;
let keyed = false;

const $ = (id: string) => document.getElementById(id)!;
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;

/** One worker per side, so both files parse at once; a newer file for a side cancels the older one. */
function parseOff(slot: Slot, file: File): Promise<Parsed> {
  workers[slot]?.terminate();
  const worker = (workers[slot] = new Worker(new URL('parse-worker.js', import.meta.url), { type: 'module' }));
  return new Promise((resolve, reject) => {
    const end = () => {
      worker.terminate();
      if (workers[slot] === worker) workers[slot] = null;
    };
    worker.onmessage = ({ data }) => {
      end();
      if (data.error) reject(new Error(data.error));
      else resolve({ m: data.m, b: new Uint8Array(data.buf) });
    };
    worker.onerror = (e) => {
      end();
      reject(new Error(e.message || 'Worker failed'));
    };
    const req: ParseRequest = { src: file, lang: lang() };
    worker.postMessage(req);
  });
}

async function load(slot: Slot, file: File | undefined) {
  if (!file) return;
  const t = translator(lang());
  const out = $('cr-' + slot);
  const mine = ++gen[slot];
  workers[slot]?.terminate();
  workers[slot] = null;
  files[slot] = null;
  $('cres').hidden = true;
  if (file.size > MAX_FILE) {
    out.innerHTML = `<span class=warn>${t('The file is larger than 512 MB and was not opened in the browser.', 'Dosya 512 MB’tan büyük; tarayıcıda açılmadı.')}</span>`;
    return;
  }
  out.innerHTML = `<span class=note>${esc(t(`Reading ${file.name}…`, `${file.name} okunuyor…`))}</span>`;
  try {
    const p = await parseOff(slot, file);
    if (mine !== gen[slot]) return;
    files[slot] = p;
    out.innerHTML = fileLine(p.m, file.name, p.b.length, lang());
    render();
  } catch (e) {
    if (mine === gen[slot]) out.innerHTML = `<span class=warn>${esc(t('Could not read the file: ', 'Dosya okunamadı: ') + (e instanceof Error ? e.message : String(e)))}</span>`;
  }
}

function render() {
  const { a, b } = files;
  if (!a || !b) return;
  const l = lang();
  const d = diff(a.m, a.b, b.m, b.b);
  $('csum').innerHTML = summary(d, l);
  $('cstr').innerHTML = blockStrips(d.blocks, d.sizeA, d.sizeB, l);
  $('cbl').innerHTML = blockRows(d.blocks, l);
  $('ctb').innerHTML = rows(d, l);
  $('cres').hidden = false;
  cur = -1;
  $('chex').innerHTML = '';
  $('cpos').textContent = '';
  go(0, false);
  if (!keyed) {
    keyed = true;
    document.addEventListener('keydown', keys);
  }
}

const items = () => [...$('ctb').querySelectorAll<HTMLElement>('tr[data-a]')];

/** Selects difference `i`: marks its row and shows both files around it. */
function go(i: number, focus = true) {
  const list = items();
  if (!list.length || !files.a || !files.b) return;
  i = Math.max(0, Math.min(list.length - 1, i));
  list[cur]?.classList.remove('on');
  list[cur]?.removeAttribute('aria-current');
  cur = i;
  const row = list[i]!;
  row.classList.add('on');
  row.setAttribute('aria-current', 'true');
  const n = (k: string) => Number(row.dataset[k]);
  $('chex').innerHTML = hexPair(files.a.b, files.b.b, n('a'), n('b'), n('n'), lang());
  $('cpos').textContent = `${i + 1} / ${list.length}`;
  row.scrollIntoView({ block: 'nearest' });
  if (focus) row.focus({ preventScroll: true });
}

function keys(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || $('cres').hidden) return;
  if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'n' || e.key === 'j') go(cur + 1);
  else if (e.key === 'p' || e.key === 'k') go(cur - 1);
  else return;
  e.preventDefault();
}

export const next = () => go(cur + 1);
export const prev = () => go(cur - 1);

export function pick({ target }: Context) {
  const row = (target as Element).closest<HTMLElement>('tr[data-a]');
  if (row) go(items().indexOf(row));
}

/** A block's button: both files at that block in the hex window. */
export function block({ target }: Context) {
  const btn = (target as Element).closest<HTMLElement>('button[data-a]');
  if (!btn || !files.a || !files.b) return;
  const n = (k: string) => Number(btn.dataset[k]);
  $('chex').innerHTML = hexPair(files.a.b, files.b.b, n('a'), n('b'), n('n'), lang());
  $('chex').scrollIntoView({ block: 'nearest' });
}

/** Preloads ?a= and ?b=: only sample paths of this site (a format page's presets link here), never other URLs. */
export async function fromQuery() {
  const q = new URLSearchParams(location.search);
  const root = new URL(document.body.dataset.root ?? '/', location.href);
  const t = translator(lang());
  await Promise.all(
    (['a', 'b'] as const).map(async (slot) => {
      if (!q.has(slot)) return;
      const url = sampleUrl(q.get(slot), root);
      const out = $('cr-' + slot);
      // a file picked for this side while the sample downloads wins over the sample
      const before = gen[slot];
      if (!url) return void (out.innerHTML = `<span class=warn>${t('Only samples from this site can be opened from a link.', 'Bağlantıdan yalnızca bu sitenin örnekleri açılabilir.')}</span>`);
      const res = await fetch(url).catch(() => null);
      if (before !== gen[slot]) return;
      if (!res?.ok) return void (out.innerHTML = `<span class=warn>${esc(t('Could not load ', 'Yüklenemedi: ') + url.pathname)}</span>`);
      const blob = await res.blob();
      if (before === gen[slot]) await load(slot, new File([blob], url.pathname.split('/').pop()!));
    }),
  );
}

export async function open({ element }: Context) {
  const input = element as HTMLInputElement;
  await load(input.dataset.slot as Slot, input.files?.[0]);
}

/** A drop on a side loads that side; elsewhere it fills the empty side, and two files fill both. */
export async function drop({ event }: Context) {
  document.body.classList.remove('drag');
  const e = event as DragEvent;
  const list = [...(e.dataTransfer?.files ?? [])];
  const on = (e.target as Element | null)?.closest<HTMLElement>('[data-slot]')?.dataset.slot as Slot | undefined;
  if (list.length > 1 && !on) await Promise.all([load('a', list[0]), load('b', list[1])]);
  else await load(on ?? (files.a || workers.a ? 'b' : 'a'), list[0]);
}
