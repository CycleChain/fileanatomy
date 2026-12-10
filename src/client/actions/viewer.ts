import type { Context } from 'cyclewire';
import { esc, H2 } from '../../core/bytes';
import type { Lang } from '../../core/i18n';
import { translator } from '../../core/i18n';
import type { Model } from '../../core/model';
import { details, fieldAt, fieldList, hexView, readout, ribbon, ribbonStep, ruler, windowSize } from '../../view/render';
import type { ParseRequest } from '../parse-worker';
import { reveal, sync as syncRibbon } from './ribbon';

export interface State {
  m: Model;
  b: Uint8Array;
  sel: number;
  base: number;
  cols: number;
}

const MAX_FILE = 512 * 1024 * 1024;

let S: State | null = null;
let loading: Promise<State | null> | null = null;
let job: { worker: Worker; reject: (e: Error) => void } | null = null;
let hexCells: HTMLCollectionOf<Element> | Element[] = [];
let asciiCells: HTMLCollectionOf<Element> | Element[] = [];
const marks: Record<'sel' | 'hov', Element[]> = { sel: [], hov: [] };

const $ = (id: string) => document.getElementById(id)!;
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
const colsFor = (el: HTMLElement) => (el.clientWidth >= 600 ? 16 : 8);

/** Parses in a worker; a newer file cancels the one still being parsed. */
function parseOff(src: Blob | ArrayBuffer): Promise<{ m: Model; b: Uint8Array }> {
  if (job) {
    job.worker.terminate();
    job.reject(new DOMException('Superseded', 'AbortError'));
  }
  const worker = new Worker(new URL('parse-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const mine = (job = { worker, reject });
    const end = () => {
      worker.terminate();
      if (job === mine) job = null;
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
    const req: ParseRequest = { src, lang: lang() };
    worker.postMessage(req, src instanceof ArrayBuffer ? [src] : []);
  });
}

function busy(text: string | null) {
  $('viewer').toggleAttribute('aria-busy', text !== null);
  if (text !== null) {
    $('viewer-wrap').hidden = false;
    $('read').innerHTML = `<span class=note>${esc(text)}</span>`;
  }
}

/** The model behind the page: on a format page, the sample it was rendered from; null before a file is opened on the home page. */
/** The open file (or the page's sample) and its selected field; the AI dock reads it. */
export function state(): Promise<State | null> {
  if (S) return Promise.resolve(S);
  const src = $('viewer').dataset.src;
  if (!src) return Promise.resolve(null);
  loading ??= (async () => {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Sample failed to load (${res.status})`);
    const { m, b } = await parseOff(await res.arrayBuffer());
    show(m, b, null);
    return S;
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Renders every panel for `b`; `name` null keeps the page's own readout. */
function show(m: Model, b: Uint8Array, name: string | null) {
  const l = lang();
  const hex = $('hex');
  const first = !S;
  $('viewer-wrap').hidden = false;
  S = { m, b, sel: -1, base: 0, cols: colsFor(hex) };
  if (name !== null) $('read').innerHTML = readout(m, name, b.length, l);
  $('rib').innerHTML = ribbon(m);
  $('ruler').innerHTML = ruler(b.length, l);
  syncRibbon();
  $('tb').innerHTML = fieldList(m, l);
  renderHex();
  select(Math.min(1, m.fields.length - 1));
  if (first) new ResizeObserver(resize).observe(hex);
}

function resize() {
  if (!S) return;
  const cols = colsFor($('hex'));
  if (cols === S.cols) return;
  S.cols = cols;
  S.base = Math.floor(S.base / cols) * cols;
  renderHex();
}

function renderHex() {
  const s = S!;
  const hex = $('hex');
  hex.innerHTML = hexView(s.m, s.b, s.base, s.cols, lang());
  hexCells = hex.getElementsByTagName('i');
  asciiCells = hex.getElementsByTagName('b');
  marks.sel = [];
  marks.hov = [];
  if (s.sel >= 0) mark('sel', s.sel);
}

function mark(cls: 'sel' | 'hov', fi: number) {
  for (const e of marks[cls]) e.classList.remove(cls);
  marks[cls] = [];
  if (!S || fi < 0) return;
  const f = S.m.fields[fi]!;
  const a = Math.max(f.o, S.base) - S.base;
  const z = Math.min(f.o + f.n, S.base + hexCells.length) - S.base;
  for (let i = a; i < z; i++) {
    const h = hexCells[i]!;
    const c = asciiCells[i]!;
    h.classList.add(cls);
    c.classList.add(cls);
    marks[cls].push(h, c);
  }
}

function select(fi: number, from?: 'hex' | 'list') {
  const s = S!;
  const f = s.m.fields[fi];
  if (!f) return;
  s.sel = fi;
  const ctx = document.getElementById('ctx'); // the AI dock names the field it will explain
  if (ctx) ctx.textContent = f.name;
  const hex = $('hex');
  if (f.o < s.base || f.o >= s.base + windowSize(s.cols)) {
    s.base = Math.max(0, Math.floor(f.o / s.cols) * s.cols - s.cols * 8);
    renderHex();
  } else mark('sel', fi);
  if (from !== 'hex') {
    const cell = hexCells[f.o - s.base] as HTMLElement | undefined;
    if (cell) hex.scrollTop = cell.offsetTop - hex.clientHeight / 3;
  }
  $('det').innerHTML = details(s.m, s.b, fi, lang());
  const lst = $('lst');
  lst.querySelector('tr.on')?.classList.remove('on');
  const row = lst.querySelector<HTMLElement>(`tr[data-f="${fi}"]`);
  if (row) {
    row.classList.add('on');
    if (from !== 'list') lst.scrollTop = row.offsetTop - lst.clientHeight / 3;
  }
  const rib = $('rib');
  rib.querySelector('.seg.on')?.classList.remove('on');
  const seg = rib.firstElementChild?.children[Math.floor(f.gi / ribbonStep(s.m))];
  seg?.classList.add('on');
  reveal(seg);
}

/** A hex or ASCII cell: <i>/<b> inside .h/.a inside a row. */
function byteIndex(t: Element): number | null {
  if ((t.tagName !== 'I' && t.tagName !== 'B') || !t.parentElement?.parentElement?.classList.contains('r')) return null;
  const row = t.parentElement.parentElement;
  return parseInt(row.firstElementChild!.textContent!, 16) + Array.prototype.indexOf.call(t.parentElement.children, t);
}

async function openFile(file: File | undefined) {
  if (!file) return;
  const t = translator(lang());
  if (file.size > MAX_FILE) {
    $('viewer-wrap').hidden = false;
    $('read').innerHTML = `<span class=warn>${t('The file is larger than 512 MB and was not opened in the browser.', 'Dosya 512 MB’tan büyük; tarayıcıda açılmadı.')}</span>`;
    return;
  }
  busy(t(`Reading ${file.name}…`, `${file.name} okunuyor…`));
  try {
    const { m, b } = await parseOff(file);
    busy(null);
    show(m, b, file.name);
    $('viewer-wrap').scrollIntoView({ block: 'start' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    busy(null);
    $('read').innerHTML = `<span class=warn>${esc(t('Could not read the file: ', 'Dosya okunamadı: ') + (e instanceof Error ? e.message : String(e)))}</span>`;
  }
}

export async function pick({ target }: Context) {
  const t = target as Element;
  const s = await state();
  if (!s) return;
  const nav = t.closest<HTMLElement>('[data-nav]');
  if (nav) {
    const step = Number(nav.dataset.nav);
    s.base = Math.max(0, s.base + step * (windowSize(s.cols) - s.cols * 16));
    renderHex();
    const hex = $('hex');
    hex.scrollTop = step > 0 ? 0 : hex.scrollHeight;
    return;
  }
  const seg = t.closest<HTMLElement>('.seg');
  if (seg) return select(s.m.groups[Number(seg.dataset.g)]!.fs[0]!);
  const row = t.closest<HTMLElement>('tr[data-f]');
  if (row) return select(Number(row.dataset.f), 'list');
  const i = byteIndex(t);
  if (i !== null) select(fieldAt(s.m, i), 'hex');
}

export async function hover({ target }: Context) {
  const i = byteIndex(target as Element);
  if (i === null) return;
  const s = await state();
  if (s) mark('hov', fieldAt(s.m, i));
}

export function out({ event, element }: Context) {
  const next = (event as PointerEvent).relatedTarget as Node | null;
  if (!next || !element.contains(next)) mark('hov', -1);
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export async function keys({ event, target, element }: Context) {
  const key = (event as KeyboardEvent).key;
  if (element.id === 'tb') {
    const row = (target as Element).closest<HTMLElement>('tr[data-f]');
    if (row && (key === 'Enter' || key === ' ')) select(Number(row.dataset.f), 'list');
    return;
  }
  const d = STEPS[key];
  if (!d) return;
  const s = await state();
  if (s) select(Math.max(0, Math.min(s.m.fields.length - 1, s.sel + d)));
}

export async function copy({ element }: Context) {
  const s = await state();
  if (!s) return;
  const t = translator(lang());
  const f = s.m.fields[s.sel]!;
  const n = Math.min(f.n, 65536);
  try {
    await navigator.clipboard.writeText([...s.b.subarray(f.o, f.o + n)].map((v) => H2[v]).join(' '));
    element.textContent = n < f.n ? t('First 64 KB copied', 'İlk 64 KB kopyalandı') : t('Copied', 'Kopyalandı');
  } catch {
    element.textContent = t('Could not copy', 'Kopyalanamadı');
  }
}

export async function open({ element }: Context) {
  await openFile((element as HTMLInputElement).files?.[0]);
}

export function drag() {
  document.body.classList.add('drag');
}

export function dragEnd({ event }: Context) {
  if (!(event as DragEvent).relatedTarget) document.body.classList.remove('drag');
}

export async function drop({ event }: Context) {
  document.body.classList.remove('drag');
  await openFile((event as DragEvent).dataTransfer?.files[0]);
}
