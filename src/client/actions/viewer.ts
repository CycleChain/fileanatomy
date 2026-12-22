import { colsFor } from '../cols';
import type { Context } from 'cyclewire';
import { esc, H2, hx } from '../../core/bytes';
import type { Lang } from '../../core/i18n';
import { locale, translator } from '../../core/i18n';
import type { Model } from '../../core/model';
import { archiveTree, details, diagnosis, fieldAt, findFields, hashList, hexNav, hexRowCount, hexRows, listItems, listRows, rangeDetails, readout, ribbon, ribbonStep, ruler, scanProgress, pixelPanel, stringRows, tourPanel, traitsPanel, windowSize } from '../../view/render';
import type { Strings } from '../../core/strings';
import { virtual } from '../virtual';
import type { Virtual } from '../virtual';
import { swallowClick } from '../click';
import type { ArchiveEntry, EntryData } from '../../core/listing';
import { gather, unnamed } from '../../core/listing';
import type { ParseRequest, ParseResult, ScanProgress, ScanResult, StringsResult, Viz } from '../parse-worker';
import { reveal, sync as syncRibbon } from './ribbon';
import { mapSvg } from '../../view/map';
import { bitfield, flip, intHex } from '../../view/bits';
import { dirNow, reset as resetMap } from './map';
import { clear as clearViz, drawBlocks, drawEntropy, drawMap } from './viz';
import { drawPixels, pointAt, selectedAt } from './pixels';

export interface State {
  m: Model;
  b: Uint8Array;
  sel: number;
  base: number;
  cols: number;
  /** A byte range chosen in the hex view: the byte it started from and the byte it reaches. */
  range: { from: number; to: number } | null;
  viz: Viz;
  /** The files inside, when the file is an archive. */
  entries: ArchiveEntry[] | null;
}

const MAX_FILE = 512 * 1024 * 1024;

let S: State | null = null;
/** The file the person opened, while it is shown. */
let opened: File | null = null;
/** For a format request: the file the person opened, or the one shown from inside it; null for the site's own samples. */
export const openedFile = () => opened ?? (parents[0]?.file && S ? new File([S.b as Uint8Array<ArrayBuffer>], shown.name) : null);
/** The latest load; what an older one still brings is dropped. */
let seq = 0;
let loading: Promise<State | null> | null = null;
let job: { worker: Worker; reject: (e: Error) => void } | null = null;
/** The worker searching the whole file shown for embedded files, while it runs. */
let scanner: Worker | null = null;
let hexCells: HTMLCollectionOf<Element> | Element[] = [];
let asciiCells: HTMLCollectionOf<Element> | Element[] = [];
const marks: Record<'sel' | 'hov' | 'rng', Element[]> = { sel: [], hov: [], rng: [] };
/** The byte of the first drawn hex cell. */
let cellBase = 0;
let hovered = -1;
let hexV: Virtual | null = null;
let listV: Virtual | null = null;
/** Bytes of the selected flags field with bits flipped, shown instead of the file's; the file is never changed. */
let edit: Uint8Array | null = null;
/** The strings of the file shown; null when the worker could not collect them. */
let strs: Promise<Strings | null> = Promise.resolve(null);
/** The Strings tab's list, drawn for the file shown. */
let strV: Virtual | null = null;
/** Name and note of the file shown, and the files it was opened from (the last is its parent); `e` is the archive entry opened there. */
let shown = { name: '', note: '' };
let parents: { name: string; note: string; b: Uint8Array; e?: number; file: File | null }[] = [];
/** The readout and diagnosis of the file shown, while another one loads; put back when that one cannot be opened. */
let kept: [read: string, diag: string] | null = null;
/** For each field, its row in the field list (-1 past the list's cap). */
let rowOf = new Int32Array(0);
/** The field list's rows, from listItems. */
let listed: number[] = [];

const observed = new WeakSet<Element>();

const $ = (id: string) => document.getElementById(id)!;

const later = new Map<Element, () => void>();
let seen: IntersectionObserver | null = null;
/** Runs `fn` once `el` comes near the viewport or is unhidden; a later call for the same element replaces it. */
function lazy(el: Element, fn: () => void) {
  seen ??= new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        seen!.unobserve(e.target);
        const f = later.get(e.target);
        later.delete(e.target);
        f?.();
      }
    },
    { rootMargin: '300px' },
  );
  later.set(el, fn);
  seen.observe(el);
}

/** Scrolls the viewer to the selected field (or range) and shows it in the hex view. */
export async function showSelected() {
  const s = await state();
  if (!s || s.sel < 0) return;
  $('viewer-wrap').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (s.range) {
    const [, hi] = bounds(s.range);
    cellAt(hi)?.scrollIntoView({ block: 'nearest' });
  } else select(s.sel);
  $('hex').focus({ preventScroll: true });
}

/** Shows one of the side tabs (Fields, Read order, Contents or Strings). */
function showTab(id: 'lst' | 'tour' | 'px' | 'arc' | 'str') {
  for (const b of $('vtabs').querySelectorAll('[role=tab]')) {
    const on = b.getAttribute('aria-controls') === id;
    b.setAttribute('aria-selected', String(on));
    $(b.getAttribute('aria-controls')!).hidden = !on;
  }
}

/** Forgets the file shown, for a page swapped in without a reload. */
export function reset() {
  job?.worker.terminate();
  job = null;
  seq++;
  opened = null;
  stopScan();
  S = null;
  loading = null;
  hexCells = asciiCells = [];
  hexV = listV = strV = null;
  strs = Promise.resolve(null);
  parents = [];
  kept = null;
  later.clear();
  edit = null;
  marks.sel = [];
  marks.hov = [];
  marks.rng = [];
}
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
/** Bytes per row that fit the panel, a multiple of 4 (4–48); the CSS stretches cells over the rest. */
/** Parses in a worker; a newer file cancels the one still being parsed. */
function parseOff(src: Blob | ArrayBuffer, entry?: EntryData): Promise<{ m: Model; b: Uint8Array; entries: ArchiveEntry[] | null; viz: Viz; size: number; warn?: string; strs: Promise<Strings | null> }> {
  if (job) {
    job.worker.terminate();
    job.reject(new DOMException('Superseded', 'AbortError'));
  }
  const worker = new Worker(new URL('parse-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const mine = (job = { worker, reject });
    let gotStrs: (s: Strings | null) => void = () => {};
    const strs = new Promise<Strings | null>((r) => (gotStrs = r));
    const end = () => {
      worker.terminate();
      if (job === mine) job = null;
    };
    // first the parsed file, then its strings; the worker stays until both arrived
    worker.onmessage = ({ data }: MessageEvent<ParseResult | StringsResult | { error: string }>) => {
      if ('m' in data) {
        // it ends itself after the strings: a file opened next may fail, and this one stays then
        if (job === mine) job = null;
        return resolve({ m: data.m, b: new Uint8Array(data.buf), entries: data.entries, viz: data.viz, size: data.size, warn: data.warn, strs });
      }
      end();
      if ('strings' in data) gotStrs(data.strings);
      else {
        gotStrs(null);
        reject(new Error(data.error));
      }
    };
    worker.onerror = (e) => {
      end();
      gotStrs(null);
      reject(new Error(e.message || 'Worker failed'));
    };
    const req: ParseRequest = { src, lang: lang(), ...(entry ? { entry } : {}) };
    worker.postMessage(req, src instanceof ArrayBuffer ? [src] : []);
  });
}

function busy(text: string | null) {
  $('viewer').toggleAttribute('aria-busy', text !== null);
  if (text !== null) {
    keep();
    $('viewer-wrap').hidden = false;
    $('read').innerHTML = `<span class=note>${esc(text)}</span>`;
    $('diag').innerHTML = '';
  }
}

function keep() {
  if (kept || (!S && !$('viewer').dataset.src)) return;
  $('read').querySelector('[role=alert]')?.remove();
  kept = [$('read').innerHTML, $('diag').innerHTML];
}

/** Says why a file could not be opened, above the readout of the file still shown. */
function fail(text: string) {
  keep();
  $('viewer-wrap').hidden = false;
  [$('read').innerHTML, $('diag').innerHTML] = kept ?? ['', ''];
  kept = null;
  $('read').insertAdjacentHTML('afterbegin', `<span class=warn role=alert>${esc(text)}</span>`);
  $('read').scrollIntoView({ block: 'nearest' });
}

/** The model behind the page: on a format page, the sample it was rendered from; null before a file is opened on the home page. */
/** The open file (or the page's sample) and its selected field; the AI dock reads it. */
export function state(): Promise<State | null> {
  if (S) return Promise.resolve(S);
  const src = $('viewer').dataset.src;
  if (!src) return Promise.resolve(null);
  if (loading) return loading;
  const page = $('viewer');
  const at = seq;
  const mine = (loading = (async () => {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Sample failed to load (${res.status})`);
    const buf = await res.arrayBuffer();
    if (!page.isConnected) return null;
    if (at !== seq || job) return S; // the person opened a file meanwhile
    const { m, b, entries, viz, strs: st } = await parseOff(buf);
    strs = st;
    show(m, b, entries, null, viz);
    return S;
  })().finally(() => {
    if (loading === mine) loading = null;
  }));
  return mine;
}

/** Renders every panel for `b`; `name` null keeps the page's own readout. */
function show(m: Model, b: Uint8Array, entries: ArchiveEntry[] | null, name: string | null, viz: Viz, note?: string) {
  const l = lang();
  const hex = $('hex');
  $('viewer-wrap').hidden = false;
  edit = null;
  S = { m, b, sel: -1, base: 0, cols: colsFor(hex), range: null, viz, entries };
  hovered = -1;
  listV = null;
  rowOf = new Int32Array(0);
  if (name !== null) $('read').innerHTML = readout(m, name, b.length, l, note);
  else if (m.hashes) $('read').insertAdjacentHTML('beforeend', hashList(m.hashes, l));
  shown = { name: name ?? $('read').querySelector('b')?.textContent ?? '', note: $('read').querySelector('.note')?.textContent ?? '' };
  const parent = parents[parents.length - 1];
  if (parent) $('read').insertAdjacentHTML('afterbegin', `<button type=button class=pb cw-action="viewer#back">${esc(translator(l)(`← Back to ${parent.name}`, `← ${parent.name} dosyasına dön`))}</button>`);
  stopScan();
  // The page comes with these panels drawn from its sample. Redrawing them would detach the element whose click
  // started the load, and pick() could no longer tell what was clicked.
  if (name !== null) {
    $('diag').innerHTML = diagnosis(m, b, l);
    drawTraits(m);
    $('tour').innerHTML = tourPanel(m, l);
    $('tab-tour').hidden = !m.tour;
    if (!m.tour && !$('tour').hidden) showTab('lst');
    $('px').innerHTML = pixelPanel(m, l);
    $('tab-px').hidden = !m.raster;
    if (!m.raster && !$('px').hidden) showTab('lst');
    $('rib').innerHTML = ribbon(m);
    $('ruler').innerHTML = ruler(b.length, l);
  }
  syncRibbon();
  const lst = $('lst');
  if (lst.hidden) lazy(lst, () => drawList(m));
  else drawList(m);
  // the Contents tab and the map are drawn when first seen; a sample page already has its tree
  if (name !== null) $('arc').innerHTML = '';
  if (entries && name !== null) lazy($('arc'), () => ($('arc').innerHTML = archiveTree(entries, l, shown.name)));
  $('tab-arc').hidden = !entries;
  if (!entries && !$('arc').hidden) showTab('lst');
  strV = null;
  $('stb').innerHTML = '';
  if (!$('str').hidden) void drawStrings();
  const mapName = name ?? opened?.name ?? '';
  if (name !== null) $('map').innerHTML = '';
  lazy($('map'), () => {
    const box = $('map');
    box.innerHTML = mapSvg(m, mapName, b.length, l, dirNow());
    resetMap(box.querySelector('svg')!);
    if (S?.m === m && S.sel >= 0) box.querySelector(`.mn[data-f="${S.sel}"]:not([data-g])`)?.classList.add('on');
  });
  const s = S;
  clearViz();
  lazy($('ent'), () => drawEntropy(s));
  lazy($('bmap'), () => drawMap(s));
  lazy($('bsz'), () => drawBlocks(s));
  const pxb = document.getElementById('pxb');
  if (pxb) lazy(pxb, () => drawPixels(s));
  renderHex();
  select(Math.min(1, m.fields.length - 1));
  if (!observed.has(hex)) {
    observed.add(hex);
    new ResizeObserver(resize).observe(hex);
  }
}

/** The window start for `cols` columns that still holds byte `keep`, from the old start `base`. */
export function rebase(base: number, keep: number, cols: number) {
  base = Math.floor(base / cols) * cols;
  return keep < base + windowSize(cols) ? base : Math.max(0, Math.floor(keep / cols) * cols - cols * 8);
}

function resize() {
  if (!S) return;
  const hex = $('hex');
  const cols = colsFor(hex);
  if (cols === S.cols) return;
  // the redraw starts from the window's top, so bring back the byte that was at the top of the view
  const viewTop = hex.getBoundingClientRect().top;
  const row = [...hex.querySelectorAll<HTMLElement>('.r')].find((r) => r.getBoundingClientRect().bottom > viewTop);
  const keep = row ? parseInt(row.firstElementChild!.textContent!, 16) : S.base;
  S.cols = cols;
  S.base = rebase(S.base, keep, cols);
  renderHex();
  const cell = cellAt(keep);
  if (cell) {
    hex.scrollTop = cell.offsetTop;
    hexV!.update();
  }
}

/** The field list, drawn as virtual rows. Find-in-page cannot reach rows not drawn, so the list has its own search over every field. */
function drawList(m: Model) {
  const l = lang();
  const items = (listed = listItems(m));
  rowOf = new Int32Array(m.fields.length).fill(-1);
  items.forEach((f, r) => f >= 0 && (rowOf[f] = r));
  const lst = $('lst');
  lst.scrollTop = 0;
  lst.querySelector('table')!.setAttribute('aria-rowcount', String(items.length));
  searchBox(lst, l);
  listV = virtual({
    scroller: lst,
    box: $('tb'),
    n: items.length,
    block: 40,
    rows: (a, z) => listRows(m, items, a, z, l, S?.m === m ? S.sel : -1),
    spacer: (px) => `<tr class=vsp aria-hidden=true style="height:${px}px"></tr>`,
  });
  lst.onscroll = () => listV?.update();
  if (!observed.has(lst)) {
    observed.add(lst);
    new ResizeObserver(() => listV?.update()).observe(lst); // shown again after the Contents tab
  }
  if (S?.m === m && S.sel >= 0) showRow(S.sel, true);
}

/** The "Search fields" box above the list: typing jumps to the first match, Enter to the next, Shift + Enter back. */
function searchBox(lst: HTMLElement, l: Lang) {
  lst.querySelector('.fq')?.remove(); // a new file starts with an empty search
  const t = translator(l);
  lst.insertAdjacentHTML(
    'afterbegin',
    `<div class=fq><input type=search aria-label="${t('Search fields', 'Alanlarda ara')}" placeholder="${t('Search fields', 'Alanlarda ara')}"><output role=status></output></div>`,
  );
  const input = lst.querySelector<HTMLInputElement>('.fq input')!;
  const status = lst.querySelector<HTMLOutputElement>('.fq output')!;
  let found: number[] = [];
  let at = 0;
  const go = (i: number) => {
    if (!S || !found.length) {
      status.textContent = input.value.trim() ? t('No match', 'Eşleşme yok') : '';
      return;
    }
    at = (i + found.length) % found.length;
    select(found[at]!);
    status.textContent = `${at + 1} / ${found.length}`;
  };
  input.oninput = () => {
    found = S ? findFields(S.m, input.value) : [];
    go(0);
  };
  input.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    go(at + (e.shiftKey ? -1 : 1));
  };
}

/** Moves focus from list row `r` to the field row `d` rows on (±Infinity: either end), drawing it if needed. */
function stepRow(r: number, d: number) {
  const last = listed.length - 1;
  const from = Math.max(0, Math.min(last, r + d));
  const skip = (i: number, dir: number) => {
    while (i >= 0 && i <= last && listed[i]! < 0) i += dir;
    return i;
  };
  // past a region header in the direction moved, or back from it at either end
  let i = skip(from, Math.sign(d));
  if (i < 0 || i > last) i = skip(from, -Math.sign(d));
  if (i >= 0 && i <= last) listV?.reveal(i)?.focus();
}

/** Marks field `fi` in the field list, scrolling it into view if `scroll`. */
function showRow(fi: number, scroll: boolean) {
  const lst = $('lst');
  const was = lst.querySelector('tr.on');
  was?.classList.remove('on');
  was?.removeAttribute('aria-current');
  const row = listV && rowOf[fi]! >= 0 ? listV.reveal(rowOf[fi]!) : null;
  if (!row) return;
  row.classList.add('on');
  row.setAttribute('aria-current', 'true');
  if (scroll) {
    lst.scrollTop = row.offsetTop - lst.clientHeight / 3;
    listV!.update();
  }
}

/** Draws the hex window at S.base as virtual rows. */
function renderHex() {
  const s = S!;
  const hex = $('hex');
  const l = lang();
  const n = hexRowCount(s.b.length, s.base, s.cols);
  hexV = virtual({
    scroller: hex,
    box: hex,
    n,
    block: 16,
    rows: (a, z) => hexRows(s.m, s.b, s.base, s.cols, a, z),
    spacer: (px) => `<div class=vsp aria-hidden=true style="height:${px}px"></div>`,
    before: s.base > 0 ? hexNav(-1, l) : '',
    after: s.base + n * s.cols < s.b.length ? hexNav(1, l) : '',
    drawn: (first) => remark(s.base + first * s.cols),
  });
  hex.onscroll = () => hexV?.update();
}

/** Puts the marks back after the hex rows were redrawn from byte `from`. */
function remark(from: number) {
  const s = S!;
  const hex = $('hex');
  cellBase = from;
  hexCells = hex.getElementsByTagName('i');
  asciiCells = hex.getElementsByTagName('b');
  marks.sel = [];
  marks.hov = [];
  marks.rng = [];
  if (s.range) markRange();
  else if (s.sel >= 0) mark('sel', s.sel);
  if (hovered >= 0) mark('hov', hovered);
  if (edit) paintEdit();
}

/** Shows the edited bytes of the selected field in the hex view, or the file's own when there is no edit. */
function paintEdit() {
  const s = S!;
  const f = s.m.fields[s.sel];
  if (!f) return;
  for (let i = 0; i < f.n; i++) {
    const h = hexCells[f.o + i - cellBase];
    const c = asciiCells[f.o + i - cellBase];
    if (!h || !c) continue;
    const v = edit ? edit[i]! : s.b[f.o + i]!;
    h.textContent = H2[v]!;
    c.textContent = v > 32 && v < 127 ? String.fromCharCode(v) : v === 32 ? '\u00a0' : '·';
    h.classList.toggle('mod', v !== s.b[f.o + i]);
    c.classList.toggle('mod', v !== s.b[f.o + i]);
  }
}

/** Drops the bit preview, putting the file's bytes back in the hex view. */
function dropEdit() {
  if (!edit) return;
  edit = null;
  paintEdit();
}

/** Redraws the bit panel for `v` and keeps keyboard focus on bit `at`. */
function drawBits(v: Uint8Array, at: number | null) {
  const s = S!;
  const f = s.m.fields[s.sel]!;
  const orig = s.b.subarray(f.o, f.o + f.n);
  edit = v.some((x, i) => x !== orig[i]) ? v : null;
  paintEdit();
  // updated in place, not replaced: #det is a live region, and a new panel there would be read out whole
  const old = $('bits');
  const tpl = document.createElement('template');
  tpl.innerHTML = bitfield(f, v, orig, lang());
  const nu = tpl.content.firstElementChild!;
  const fresh = nu.querySelectorAll('.bfo, [data-at]');
  old.querySelectorAll<HTMLElement>('.bfo, [data-at]').forEach((e, i) => {
    const n = fresh[i]!;
    e.className = n.className;
    e.innerHTML = n.innerHTML;
    if (n.hasAttribute('aria-pressed')) e.setAttribute('aria-pressed', n.getAttribute('aria-pressed')!);
  });
  for (const sel of ['.bfh', '.bfl', '.note']) old.querySelector(sel)!.replaceWith(nu.querySelector(sel)!);
  const t = translator(lang());
  const hexv = '0x' + intHex(v, f.le ?? true);
  const box = at === null ? null : old.querySelector<HTMLElement>(`[data-at="${at}"]`);
  old.querySelector('[role=status]')!.textContent = box
    ? t(`Bit ${at} ${box.title} ${box.getAttribute('aria-pressed') === 'true' ? 'on' : 'off'}, value ${hexv}`, `Bit ${at} ${box.title} ${box.getAttribute('aria-pressed') === 'true' ? 'açık' : 'kapalı'}, değer ${hexv}`)
    : t(`Reset, value ${hexv}`, `Sıfırlandı, değer ${hexv}`);
  box?.focus();
}

/** A bit box flips its bit; Reset puts the file's value back. */
export async function bit({ target }: Context) {
  const s = await state();
  const f = s?.m.fields[s.sel];
  if (!s || !f) return;
  const orig = s.b.subarray(f.o, f.o + f.n);
  const t = target as Element;
  if (t.closest('[data-reset]')) return drawBits(orig, null);
  const box = t.closest<HTMLElement>('[data-at]');
  if (box) drawBits(flip(edit ?? orig, f.le ?? true, Number(box.dataset.at)), Number(box.dataset.at));
}

export async function bitKey({ event, target }: Context) {
  if ((event as KeyboardEvent).key !== 'Escape' || !edit) return;
  const s = await state();
  const f = s?.m.fields[s.sel];
  if (!s || !f) return;
  const at = (target as Element).closest<HTMLElement>('[data-at]')?.dataset.at;
  drawBits(s.b.subarray(f.o, f.o + f.n), at === undefined ? null : Number(at));
}

/** The hex cell of byte `i` in the current window, drawing its row if needed. */
function cellAt(i: number) {
  const s = S!;
  if (!hexV || i < s.base) return undefined;
  hexV.reveal(Math.floor((i - s.base) / s.cols));
  return hexCells[i - cellBase] as HTMLElement | undefined;
}

function mark(cls: 'sel' | 'hov', fi: number) {
  const f = S && fi >= 0 ? S.m.fields[fi]! : null;
  paint(cls, f ? f.o : 0, f ? f.o + f.n : 0);
}

/** Puts `cls` on the hex and ASCII cells of bytes [start, end) that are in the current window. */
function paint(cls: 'sel' | 'hov' | 'rng', start: number, end: number) {
  for (const e of marks[cls]) e.classList.remove(cls);
  marks[cls] = [];
  if (!S || end <= start) return;
  const a = Math.max(start, cellBase) - cellBase;
  const z = Math.min(end, cellBase + hexCells.length) - cellBase;
  for (let i = a; i < z; i++) {
    const h = hexCells[i]!;
    const c = asciiCells[i]!;
    h.classList.add(cls);
    c.classList.add(cls);
    marks[cls].push(h, c);
  }
}

const bounds = (r: { from: number; to: number }) => [Math.min(r.from, r.to), Math.max(r.from, r.to)] as const;

function markRange() {
  const r = S?.range;
  if (!r) return paint('rng', 0, 0);
  const [lo, hi] = bounds(r);
  paint('rng', lo, hi + 1);
}

/** Selects bytes from `from` to `to` (both included, any order) and shows them in the inspector. */
function selectRange(from: number, to: number, scroll = false) {
  const s = S!;
  dropEdit();
  const last = s.b.length - 1;
  s.range = { from: Math.max(0, Math.min(last, from)), to: Math.max(0, Math.min(last, to)) };
  const focus = s.range.to;
  // the field under the moving end is "selected", so arrows, Esc and the AI dock carry on from there
  s.sel = fieldAt(s.m, focus);
  const ctx = document.getElementById('ctx');
  if (ctx) ctx.textContent = s.m.fields[s.sel]!.name;
  if (focus < s.base || focus >= s.base + windowSize(s.cols)) {
    s.base = Math.max(0, Math.floor(focus / s.cols) * s.cols - s.cols * 8);
    renderHex();
  } else {
    mark('sel', -1);
    markRange();
  }
  if (scroll) cellAt(focus)?.scrollIntoView({ block: 'nearest' });
  const [lo, hi] = bounds(s.range);
  $('det').innerHTML = rangeDetails(s.m, s.b, lo, hi, lang());
  selectedAt(s, lo);
}

/** Selects field `fi` of the file shown (the pictures under the map pick fields this way). */
export const selectField = (fi: number) => S && select(fi);

function select(fi: number, from?: 'hex' | 'list') {
  const s = S!;
  const f = s.m.fields[fi];
  if (!f) return;
  dropEdit();
  s.sel = fi;
  if (s.range) {
    s.range = null;
    markRange();
  }
  selectedAt(s, -1);
  const ctx = document.getElementById('ctx'); // the AI dock names the field it will explain
  if (ctx) ctx.textContent = f.name;
  const hex = $('hex');
  if (f.o < s.base || f.o >= s.base + windowSize(s.cols)) {
    s.base = Math.max(0, Math.floor(f.o / s.cols) * s.cols - s.cols * 8);
    renderHex();
  } else mark('sel', fi);
  if (from !== 'hex') {
    const cell = cellAt(f.o);
    if (cell) {
      hex.scrollTop = cell.offsetTop - hex.clientHeight / 3;
      hexV!.update();
    }
  }
  $('det').innerHTML = details(s.m, s.b, fi, lang());
  showRow(fi, from !== 'list');
  const map = $('map');
  map.querySelector('.mn.on')?.classList.remove('on');
  map.querySelector(`.mn[data-f="${fi}"]:not([data-g])`)?.classList.add('on');
  markSegment(s, fi);
}

/** Marks the ribbon segment that holds field `fi`. */
function markSegment(s: State, fi: number) {
  const rib = $('rib');
  const old = rib.querySelector('.seg.on');
  old?.classList.remove('on');
  old?.removeAttribute('aria-current');
  const seg = rib.firstElementChild?.children[Math.floor(s.m.fields[fi]!.gi / ribbonStep(s.m))];
  seg?.classList.add('on');
  seg?.setAttribute('aria-current', 'true');
  reveal(seg);
}

/** A hex or ASCII cell: <i>/<b> inside .h/.a inside a row. */
function byteIndex(t: Element): number | null {
  if ((t.tagName !== 'I' && t.tagName !== 'B') || !t.parentElement?.parentElement?.classList.contains('r')) return null;
  const row = t.parentElement.parentElement;
  return parseInt(row.firstElementChild!.textContent!, 16) + Array.prototype.indexOf.call(t.parentElement.children, t);
}

/** Selects bytes [o, o + n) in the hex view and the field they start in on the map; `show` scrolls the viewer to them. */
function evidence(o: number, n: number, show = true) {
  const s = S!;
  selectRange(o + Math.max(1, n) - 1, o);
  const cell = cellAt(o);
  if (cell) {
    $('hex').scrollTop = cell.offsetTop - $('hex').clientHeight / 3;
    hexV!.update();
  }
  const map = $('map');
  map.querySelector('.mn.on')?.classList.remove('on');
  map.querySelector(`.mn[data-f="${s.sel}"]:not([data-g])`)?.classList.add('on');
  markSegment(s, s.sel);
  if (!show) return;
  $('viewer').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  $('hex').focus({ preventScroll: true });
}

/** Selects bytes [o, o + n) without scrolling the page (the Pixels tab selects a pixel's bytes this way). */
export const selectBytes = (o: number, n: number) => S && evidence(o, n, false);

/** Paints bytes [o, o + n) as hovered in the hex view, or clears that when n is 0. */
export function hoverBytes(o: number, n: number) {
  if (S) paint('hov', o, o + n);
}

/** Shows the bytes of a read-order step and marks it as the step being looked at. */
function tourGo(step: HTMLElement) {
  const o = Number(step.dataset.to);
  const n = Number(step.dataset.tn);
  evidence(o, n, false);
  $('tour').querySelector('[aria-current]')?.removeAttribute('aria-current');
  $('tour').querySelector('.tsx')?.remove();
  step.setAttribute('aria-current', 'step');
  // the step's own bytes, so they stay in sight where the hex view is off screen (narrow layouts)
  const shown = [...S!.b.subarray(o, o + Math.min(n, TOUR_BYTES))].map((v) => H2[v]).join(' ');
  step.querySelector('.tsb')!.insertAdjacentHTML('beforeend', `<span class=tsx>${shown}${n > TOUR_BYTES ? ' …' : ''}</span>`);
}

/** Bytes a selected read-order step shows under its text. */
const TOUR_BYTES = 24;

/** ↑ and ↓ (Home, End) move between the steps of the read-order tour and show each one's bytes. */
export async function tourKeys({ event, target }: Context) {
  const key = (event as KeyboardEvent).key;
  const at = (target as Element).closest<HTMLElement>('#tour [data-si]');
  if (!at) return;
  const all = [...$('tour').querySelectorAll<HTMLElement>('[data-si]')];
  const i = all.indexOf(at);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[key];
  if (to === undefined) return;
  event!.preventDefault();
  const next = all[Math.max(0, Math.min(all.length - 1, to))]!;
  next.focus();
  if (await state()) tourGo(next);
}

/** Draws the Findings panel; `run` is the progress of a full scan under way. */
function drawTraits(m: Model, run?: ScanProgress) {
  const el = $('traits');
  el.innerHTML = traitsPanel(m, lang(), run);
  el.hidden = !el.innerHTML;
}

/**
 * Says how a full scan ended through a status line of its own next to #traits: the panel is redrawn whole, and a
 * live region inserted with its text already in it is often not read out, so this one exists before it speaks.
 */
export function scanSay(end: 'start' | 'done' | 'cancel' | 'error', found = 0) {
  let p = document.getElementById('traits-say');
  if (!p) {
    p = document.createElement('p');
    p.id = 'traits-say';
    p.className = 'vh';
    p.setAttribute('role', 'status');
    $('traits').after(p);
  }
  const t = translator(lang());
  p.textContent =
    end === 'start'
      ? ''
      : end === 'done'
        ? t(`Full scan finished: every byte was searched. Findings: ${found}.`, `Tam tarama bitti: tüm byte’lar arandı. Bulgu: ${found}.`)
        : end === 'cancel'
          ? t('Full scan cancelled.', 'Tam tarama iptal edildi.')
          : t('Full scan failed.', 'Tam tarama başarısız oldu.');
}

function stopScan() {
  scanner?.terminate();
  scanner = null;
}

/** Searches every byte of the file shown for embedded files, without the time cap, in a worker of its own; Cancel ends it. */
function scanAll(s: State) {
  stopScan();
  const w = (scanner = new Worker(new URL('parse-worker.js', import.meta.url), { type: 'module' }));
  drawTraits(s.m, { done: 0, total: s.m.scan?.total ?? s.b.length });
  scanSay('start');
  $('traits').querySelector<HTMLElement>('[data-scan-stop]')?.focus();
  const finish = (run?: ScanProgress) => {
    stopScan();
    drawTraits(s.m, run);
    scanSay(run ? 'done' : 'error', s.m.traits?.length ?? 0);
    // keyboard focus was on the Cancel button, which is gone: move it to the panel
    const h = $('traits').querySelector<HTMLElement>('#traits-h');
    if (h) {
      h.tabIndex = -1;
      h.focus();
    }
  };
  w.onmessage = ({ data }: MessageEvent<ScanProgress | ScanResult | { error: string }>) => {
    if (scanner !== w || S !== s) return;
    if ('done' in data) {
      const el = $('traits');
      const bar = el.querySelector('progress');
      if (bar) {
        bar.max = data.total;
        bar.value = data.done;
      }
      const p = el.querySelector('.trp');
      if (p) p.textContent = scanProgress(data.done, data.total, lang());
      return;
    }
    if (!('traits' in data)) return finish();
    const total = s.m.scan?.total ?? s.b.length;
    if (data.traits.length) s.m.traits = data.traits;
    else delete s.m.traits;
    delete s.m.scan;
    finish({ done: total, total });
  };
  w.onerror = () => {
    if (scanner === w) finish();
  };
  const src = s.b.slice().buffer;
  const req: ParseRequest = { src, lang: lang(), scan: true };
  w.postMessage(req, [src]);
}

/** Opens the embedded file of finding `i` in place of the file shown; its back button returns here. */
async function openEmbedded(s: State, i: number) {
  const x = s.m.traits?.[i];
  if (!x) return;
  const t = translator(lang());
  const name = `${x.name} @ ${hx(x.o)}`;
  const note = t(
    `Embedded in ${shown.name} at ${hx(x.o)}, ${x.n.toLocaleString('en-US')} byte; offsets here count from the start of the embedded file.`,
    `${shown.name} içinde ${hx(x.o)} konumunda gömülü, ${x.n.toLocaleString('tr-TR')} byte; buradaki ofsetler gömülü dosyanın başından sayılır.`,
  );
  await goIn(s, name, async () => s.b.slice(x.o, x.o + x.n).buffer, note);
}

/** Opens a file that is inside the one shown, with a button that leads back. */
async function goIn(s: State, name: string, get: () => Promise<ArrayBuffer>, note: Note, e?: number) {
  if (!(await load(name, get, note, [...parents, { ...shown, b: s.b, e, file: opened }], e === undefined ? undefined : s.entries![e]!.data))) return;
  opened = null;
  $('viewer-wrap').scrollIntoView({ block: 'start' });
  // the button that was pressed is gone
  $('read').querySelector<HTMLElement>('.pb')?.focus({ preventScroll: true });
}

const CODEC = { stored: '', deflate: 'Deflate', zlib: 'zlib', gzip: 'gzip', zstd: 'Zstandard', lzma: 'LZMA', xz: 'XZ' };

/** An Open button of the Contents tab: opens that file of the archive in place of the archive. */
export async function enter({ element }: Context) {
  const s = await state();
  const i = Number((element as HTMLElement).dataset.e);
  const e = s?.entries?.[i];
  const x = e?.data;
  if (!s || !x) return;
  const l = lang();
  const t = translator(l);
  const path = e.path || unnamed(shown.name) || t('unpacked file', 'açılmış dosya');
  const from = shown.name;
  const num = (n: number) => n.toLocaleString(locale(l));
  const how = x.coders?.[0]?.[0] === '21' ? 'LZMA2' : CODEC[x.codec];
  const packed = num(x.runs.reduce((n, r) => n + r[1], 0));
  await goIn(s, path.split('/').filter(Boolean).pop() ?? path, async () => gather(s.b, x), (n) =>
    t(`${path} in ${from}: `, `${from} içindeki ${path}: `)
    + (!how ? t(`stored without compression, ${num(n)} byte`, `sıkıştırılmadan saklanmış, ${num(n)} byte`)
      : x.part ? t(`compressed with ${how} as part of a longer stream, ${num(n)} byte unpacked`, `daha uzun bir akışın içinde ${how} ile sıkıştırılmış, açılınca ${num(n)} byte`)
      : t(`compressed with ${how}, ${packed} byte packed and ${num(n)} byte unpacked`, `${how} ile sıkıştırılmış, paketli hâli ${packed} byte, açılınca ${num(n)} byte`))
    + t('. Offsets here count from the start of this file.', '. Buradaki ofsetler bu dosyanın başından sayılır.'), i);
}

/** Goes back to the file that the one shown was opened from; in an archive, to the Open button that was used. */
export async function back() {
  const p = parents[parents.length - 1];
  if (!p || !(await load(p.name, async () => p.b.slice().buffer, p.note, parents.slice(0, -1)))) return;
  opened = p.file;
  if (p.e === undefined) return;
  showTab('arc');
  const arc = $('arc');
  later.get(arc)?.(); // the tree is drawn when first seen, but the focus goes there now
  later.delete(arc);
  const btn = arc.querySelector<HTMLElement>(`[data-e="${p.e}"]`);
  for (let d; (d = btn?.closest('details:not([open])')); ) d.setAttribute('open', '');
  btn?.focus();
}

/** The Strings tab: shown at once, filled when the worker has collected the strings. */
export async function strTab({ element }: Context) {
  showTab((element as HTMLElement).getAttribute('aria-controls') as 'str');
  if (await state()) await drawStrings();
}

async function drawStrings() {
  const s = S;
  if (!s || strV) return;
  const l = lang();
  const t = translator(l);
  const box = $('str');
  const status = box.querySelector<HTMLOutputElement>('.fq output')!;
  const input = box.querySelector<HTMLInputElement>('.fq input')!;
  status.textContent = t('Collecting…', 'Toplanıyor…');
  const st = await strs;
  if (S !== s || strV) return; // another file, or drawn meanwhile
  const list = st ? st.text.split('\n') : [];
  const count = (n: number) => n.toLocaleString(l === 'tr' ? 'tr-TR' : 'en-US');
  const all = list.map((_, i) => i);
  const draw = (idx: number[]) => {
    box.scrollTop = 0;
    box.querySelector('table')!.setAttribute('aria-rowcount', String(idx.length));
    strV = virtual({
      scroller: box,
      box: $('stb'),
      n: idx.length,
      block: 40,
      rows: (a, z) => stringRows(st!, list, idx, a, z),
      spacer: (px) => `<tr class=vsp aria-hidden=true style="height:${px}px"></tr>`,
    });
    const more = st?.more ? t(` (first ${count(list.length)} collected)`, ` (ilk ${count(list.length)} toplandı)`) : '';
    status.textContent = !list.length ? t('No strings found', 'Metin bulunamadı') : idx.length === list.length ? count(list.length) + more : `${count(idx.length)} / ${count(list.length)}`;
  };
  input.value = '';
  input.oninput = () => {
    const q = input.value.trim().toLowerCase();
    draw(q ? all.filter((i) => list[i]!.toLowerCase().includes(q)) : all);
  };
  box.onscroll = () => strV?.update();
  if (!observed.has(box)) {
    observed.add(box);
    new ResizeObserver(() => strV?.update()).observe(box);
  }
  draw(all);
}

/** Keys on a string row: Enter or Space selects its bytes, arrows reach rows not drawn yet. */
export function strKeys({ event, target }: Context) {
  const key = (event as KeyboardEvent).key;
  const row = (target as Element).closest<HTMLElement>('#stb tr[data-so]');
  if (!row || !S) return;
  if (key === 'Enter' || key === ' ') {
    event!.preventDefault();
    return evidence(Number(row.dataset.so), Number(row.dataset.sn), false);
  }
  const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[key];
  if (!d) return;
  event!.preventDefault();
  const n = Number($('str').querySelector('table')!.getAttribute('aria-rowcount'));
  const r = Math.max(0, Math.min(n - 1, Number(row.getAttribute('aria-rowindex')) - 1 + d));
  strV?.reveal(r)?.focus();
}

export async function openFile(file: File | undefined) {
  if (!file) return;
  const t = translator(lang());
  if (file.size > MAX_FILE) {
    return fail(t('The file is larger than 512 MB and was not opened in the browser.', 'Dosya 512 MB’tan büyük; tarayıcıda açılmadı.'));
  }
  if (await load(file.name, async () => file)) {
    opened = file;
    $('viewer-wrap').scrollIntoView({ block: 'start' });
  }
}

/** Opens another sample of this site in place of the one shown (a preset tab), with its own note. */
export async function openUrl(url: string, name: string, note: string) {
  const page = $('viewer');
  await state().catch(() => null); // let the page's sample finish first: a parse started later cancels an earlier one
  if (!page.isConnected) return;
  const ok = await load(name, async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.arrayBuffer();
  }, note);
  if (ok) opened = null;
}

/** What a readout says about where the file came from; some of it is known only with the file's size. */
type Note = string | ((size: number) => string);

/** Parses what `get` returns and shows it; false when it failed or a newer file took over. `trail`: the
 * files an embedded file was opened from, kept for its back button (a file opened anew has none). `entry`: `get` gives
 * the packed bytes of this archive entry. */
async function load(name: string, get: () => Promise<Blob | ArrayBuffer>, note?: Note, trail: typeof parents = [], entry?: EntryData) {
  const t = translator(lang());
  const mine = ++seq;
  busy(t(`Reading ${name}…`, `${name} okunuyor…`));
  try {
    const src = await get();
    if (mine !== seq) return false;
    const { m, b, entries, viz, size, warn, strs: st } = await parseOff(src, entry);
    busy(null);
    kept = null;
    strs = st;
    parents = trail;
    if (typeof note === 'function') note = [note(size), warn, m.note].filter(Boolean).join(' ');
    show(m, b, entries, name, viz, note);
    return true;
  } catch (e) {
    if (mine !== seq || (e instanceof DOMException && e.name === 'AbortError')) return false;
    busy(null);
    fail(t(`Could not open ${name}: `, `${name} açılamadı: `) + (e instanceof Error ? e.message : String(e)));
    return false;
  }
}

export async function pick({ event, target }: Context) {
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
    hexV!.update();
    return;
  }
  const entry = t.closest<HTMLElement>('#arc [data-o]');
  if (entry) return select(fieldAt(s.m, Number(entry.dataset.o)));
  const seg = t.closest<HTMLElement>('.seg');
  if (seg) {
    const g = s.m.groups[Number(seg.dataset.g)]!;
    const bar = t.closest<HTMLElement>('.bar');
    const x = (event as MouseEvent | null)?.clientX;
    // on the bar: the field under the pointer (bytes are spread evenly across it); on the label, or with the keyboard: the whole region
    if (bar && x !== undefined) {
      const r = bar.getBoundingClientRect();
      const o = g.o + Math.min(g.n - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * g.n)));
      return select(fieldAt(s.m, o));
    }
    // past RIBBON_MAX regions a segment stands for several neighbours
    const end = s.m.groups[Math.min(s.m.groups.length, Number(seg.dataset.g) + ribbonStep(s.m)) - 1]!;
    evidence(g.o, end.o + end.n - g.o, false);
    return showRow(s.sel, true);
  }
  const row = t.closest<HTMLElement>('tr[data-f]');
  if (row) return select(Number(row.dataset.f), 'list');
  const dg = t.closest<HTMLElement>('#diag [data-f]');
  if (dg) return select(Number(dg.dataset.f));
  const step = t.closest<HTMLElement>('#tour [data-si]');
  if (step) {
    step.focus({ preventScroll: true }); // Safari leaves a clicked button unfocused, and the arrow keys start from it
    return tourGo(step);
  }
  const ev = t.closest<HTMLElement>('#traits [data-to]');
  if (ev) {
    $('traits').querySelector('[aria-current]')?.removeAttribute('aria-current');
    ev.setAttribute('aria-current', 'true');
    return evidence(Number(ev.dataset.to), Number(ev.dataset.tn));
  }
  const emb = t.closest<HTMLElement>('#traits [data-emb]');
  if (emb) return openEmbedded(s, Number(emb.dataset.emb));
  if (t.closest('#traits [data-scan]')) return scanAll(s);
  if (t.closest('#traits [data-scan-stop]')) {
    stopScan();
    drawTraits(s.m);
    scanSay('cancel');
    return $('traits').querySelector<HTMLElement>('[data-scan]')?.focus();
  }
  const str = t.closest<HTMLElement>('#str tr[data-so]');
  if (str) return evidence(Number(str.dataset.so), Number(str.dataset.sn), false);
  const mn = t.closest<SVGElement>('#map [data-f]');
  if (mn) return select(Number(mn.dataset.f));
  const i = byteIndex(t);
  if (i === null) return;
  if ((event as MouseEvent | null)?.shiftKey) {
    const from = s.range ? s.range.from : (s.m.fields[s.sel]?.o ?? i);
    return selectRange(from, i);
  }
  select(fieldAt(s.m, i), 'hex');
}

/** Pressing on a byte and dragging selects a range; a press without moving stays a click. On touch a
 * long press starts the selection, so a quick swipe still scrolls. */
export async function press({ event, target, element }: Context) {
  const e = event as PointerEvent;
  if (e.button !== 0 || byteIndex(target as Element) === null) return;
  const touch = e.pointerType === 'touch';
  if (!touch) e.preventDefault(); // no native text selection, nor its Shift + click extension
  if (e.shiftKey) return; // pick() extends the byte range on the click
  const hex = element as HTMLElement;
  if (!touch) hex.focus({ preventScroll: true });
  let x = e.clientX;
  let y = e.clientY;
  let moved = false;
  let dragging = false;
  let raf = 0;
  const at = () => {
    const r = hex.getBoundingClientRect();
    const el = document.elementFromPoint(Math.max(r.left + 1, Math.min(r.right - 1, x)), Math.max(r.top + 1, Math.min(r.bottom - 1, y)));
    return el ? byteIndex(el) : null;
  };
  // the first press may load and re-render the sample, and a touch must be held still first
  let released = false;
  const release = () => (released = true);
  const drift = (m: PointerEvent) => {
    if (m.pointerId === e.pointerId && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 8) released = true;
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  if (touch) addEventListener('pointermove', drift);
  const [s] = await Promise.all([state(), touch ? new Promise((r) => setTimeout(r, 350)) : null]);
  removeEventListener('pointerup', release);
  removeEventListener('pointercancel', release);
  removeEventListener('pointermove', drift);
  const start = s && !released ? at() : null;
  if (!s || start === null) return;
  const update = () => {
    const i = at();
    if (i !== null && (moved || i !== start)) {
      // capture only once it is a drag: a captured plain click would land on the panel, not the byte
      if (!moved) hex.setPointerCapture(e.pointerId);
      moved = true;
      if (!s.range || s.range.to !== i || s.range.from !== start) selectRange(start, i);
    }
  };
  // past the top or bottom edge the view keeps scrolling while the button is held
  const tick = () => {
    const r = hex.getBoundingClientRect();
    const d = y < r.top + 20 ? y - (r.top + 20) : y > r.bottom - 20 ? y - (r.bottom - 20) : 0;
    if (d) {
      hex.scrollTop += Math.max(-40, Math.min(40, d / 2));
      update();
    }
    raf = requestAnimationFrame(tick);
  };
  const onMove = (m: PointerEvent) => {
    x = m.clientX;
    y = m.clientY;
    update();
  };
  const hold = (t: Event) => dragging && t.preventDefault(); // the finger selects instead of scrolling
  const done = () => {
    dragging = false;
    cancelAnimationFrame(raf);
    hex.classList.remove('drag');
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', done);
    removeEventListener('pointercancel', done);
    hex.removeEventListener('touchmove', hold);
    hex.removeEventListener('contextmenu', hold);
    if (moved || touch) swallowClick();
  };
  dragging = true;
  hex.classList.add('drag');
  // on window: before the pointer is captured it may leave the panel and be released elsewhere
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', done);
  addEventListener('pointercancel', done);
  hex.addEventListener('touchmove', hold, { passive: false });
  hex.addEventListener('contextmenu', hold);
  if (touch) selectRange(start, start); // the long press itself selects the byte under the finger
  raf = requestAnimationFrame(tick);
}

export async function hover({ target }: Context) {
  const i = byteIndex(target as Element);
  if (i === null) return;
  const s = await state();
  if (!s) return;
  hovered = fieldAt(s.m, i);
  mark('hov', hovered);
  pointAt(s, i);
}

export function out({ event, element }: Context) {
  const next = (event as PointerEvent).relatedTarget as Node | null;
  if (next && element.contains(next)) return;
  hovered = -1;
  mark('hov', -1);
  pointAt(S, -1);
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export async function keys({ event, target, element }: Context) {
  const key = (event as KeyboardEvent).key;
  if (element.id === 'tb') {
    const row = (target as Element).closest<HTMLElement>('tr[data-f]');
    if (!row) return;
    if (key === 'Enter' || key === ' ') select(Number(row.dataset.f), 'list');
    // arrows reach rows not drawn yet, which Tab alone cannot
    const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -Infinity, End: Infinity }[key];
    if (!d) return;
    event!.preventDefault();
    stepRow(Number(row.getAttribute('aria-rowindex')) - 1, d);
    return;
  }
  const k = event as KeyboardEvent;
  const d = STEPS[key];
  if (key !== 'Escape' && !d) return;
  const s = await state();
  if (!s) return;
  if (key === 'Escape') {
    const f = s.m.fields[s.sel];
    if (!s.range && edit && f) return drawBits(s.b.subarray(f.o, f.o + f.n), null);
    if (!s.range) return;
    s.range = null; // clear in place: no paging or scrolling away from where the range was
    markRange();
    mark('sel', s.sel);
    $('det').innerHTML = details(s.m, s.b, s.sel, lang());
    return;
  }
  k.preventDefault();
  if (k.shiftKey) {
    const f = s.m.fields[s.sel];
    const r = s.range ?? { from: f?.o ?? 0, to: f ? f.o + f.n - 1 : 0 };
    return selectRange(r.from, r.to + d * (key === 'ArrowUp' || key === 'ArrowDown' ? s.cols : 1), true);
  }
  select(Math.max(0, Math.min(s.m.fields.length - 1, s.sel + d)));
}

export async function copy({ element }: Context) {
  const s = await state();
  if (!s) return;
  const t = translator(lang());
  const f = s.m.fields[s.sel]!;
  const [o, size] = s.range ? [Math.min(s.range.from, s.range.to), Math.abs(s.range.to - s.range.from) + 1] : [f.o, f.n];
  const n = Math.min(size, 65536);
  try {
    await navigator.clipboard.writeText([...s.b.subarray(o, o + n)].map((v) => H2[v]).join(' '));
    element.textContent = n < size ? t('First 64 KB copied', 'İlk 64 KB kopyalandı') : t('Copied', 'Kopyalandı');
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
