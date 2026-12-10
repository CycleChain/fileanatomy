import type { Context } from 'cyclewire';
import { H2, useCrc32 } from '../../core/bytes';
import type { Lang } from '../../core/i18n';
import { translator } from '../../core/i18n';
import type { Model } from '../../core/model';
import { parse } from '../../formats';
import { details, fieldAt, fieldList, hexView, readout, ribbon, ruler, windowSize } from '../../view/render';
import { loadCrc32 } from '../wasm';

interface State {
  m: Model;
  b: Uint8Array;
  sel: number;
  base: number;
  cols: number;
}

const MAX_FILE = 512 * 1024 * 1024;

let S: State | null = null;
let loading: Promise<State | null> | null = null;
let wasm: Promise<void> | null = null;
let hexCells: HTMLCollectionOf<Element> | Element[] = [];
let asciiCells: HTMLCollectionOf<Element> | Element[] = [];
const marks: Record<'sel' | 'hov', Element[]> = { sel: [], hov: [] };

const $ = (id: string) => document.getElementById(id)!;
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
const colsFor = (el: HTMLElement) => (el.clientWidth >= 600 ? 16 : 8);

/** Switches CRC-32 to the Rust/WASM core once; keeps the JS version if it cannot load. */
function core(): Promise<void> {
  wasm ??= loadCrc32(new URL('fa_core.wasm', import.meta.url)).then((fn) => {
    if (fn) useCrc32(fn);
  });
  return wasm;
}

/** The model behind the page: on a format page, the sample it was rendered from; null before a file is opened on the home page. */
function state(): Promise<State | null> {
  if (S) return Promise.resolve(S);
  const src = $('viewer').dataset.src;
  if (!src) return Promise.resolve(null);
  loading ??= (async () => {
    const [res] = await Promise.all([fetch(src), core()]);
    if (!res.ok) throw new Error(`Sample failed to load (${res.status})`);
    show(new Uint8Array(await res.arrayBuffer()), null);
    return S;
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Renders every panel for `b`; `name` null keeps the page's own readout. */
function show(b: Uint8Array, name: string | null) {
  const l = lang();
  const m = parse(b, l);
  const hex = $('hex');
  const first = !S;
  $('viewer-wrap').hidden = false;
  S = { m, b, sel: -1, base: 0, cols: colsFor(hex) };
  if (name !== null) $('read').innerHTML = readout(m, name, b.length, l);
  $('rib').innerHTML = ribbon(m);
  $('ruler').innerHTML = ruler(b.length, l);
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
  rib.children[f.gi]?.classList.add('on');
}

/** A hex or ASCII cell: <i>/<b> inside .h/.a inside a row. */
function byteIndex(t: Element): number | null {
  if ((t.tagName !== 'I' && t.tagName !== 'B') || !t.parentElement?.parentElement?.classList.contains('r')) return null;
  const row = t.parentElement.parentElement;
  return parseInt(row.firstElementChild!.textContent!, 16) + Array.prototype.indexOf.call(t.parentElement.children, t);
}

async function openFile(file: File | undefined) {
  if (!file) return;
  if (file.size > MAX_FILE) {
    const t = translator(lang());
    $('viewer-wrap').hidden = false;
    $('read').innerHTML = `<span class=warn>${t('The file is larger than 512 MB and was not opened in the browser.', 'Dosya 512 MB’tan büyük; tarayıcıda açılmadı.')}</span>`;
    return;
  }
  const [buf] = await Promise.all([file.arrayBuffer(), core()]);
  show(new Uint8Array(buf), file.name);
  $('viewer-wrap').scrollIntoView({ block: 'start' });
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
