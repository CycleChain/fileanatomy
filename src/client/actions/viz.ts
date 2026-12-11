// Entropy graph, Hilbert byte map and block sizes under the structure map. The numbers come from the parse
// worker (client/parse-worker.ts); here they are drawn and answer the pointer and the keys.
import type { Context } from 'cyclewire';
import { hx } from '../../core/bytes';
import type { Lang } from '../../core/i18n';
import { locale, translator } from '../../core/i18n';
import { d2xy, xy2d } from '../../core/viz';
import { fieldAt } from '../../view/render';
import { blocksHtml, byteMapLegend, CLASS_RGB, ENT, entropySvg, pct, rampRgb } from '../../view/viz';
import type { State } from './viewer';

const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
const $ = (id: string) => document.getElementById(id);

let S: State | null = null;
/** Cursor of each picture: a point of the entropy graph, a cell of the byte map (curve order). */
const cur = { ent: 0, map: 0 };
let mode: 'cls' | 'ent' = 'cls';
let view: 'bars' | 'tree' = 'bars';

/** Empties the pictures of the file shown before; each is drawn again when it is next seen. */
export function clear() {
  S = null;
  for (const id of ['ent', 'bsz', 'ent-r', 'bmap-r']) $(id)?.replaceChildren();
  const cv = $('bmap')?.querySelector('canvas');
  if (cv) cv.width = cv.height = 0;
}

export function drawEntropy(s: State) {
  const box = $('ent');
  if (!box) return;
  S = s;
  box.innerHTML = entropySvg(s.m, s.viz.ent, s.viz.win, s.b.length, Math.max(320, Math.round(box.clientWidth)), lang());
  cur.ent = 0;
}

export function drawMap(s: State) {
  const box = $('bmap');
  const cv = box?.querySelector('canvas');
  if (!box || !cv) return;
  S = s;
  const { side, cls, ent, ewin, block } = s.viz.map;
  cv.width = cv.height = side;
  const img = new ImageData(side, side);
  const px = img.data;
  const top = Math.log2(Math.min(256, ewin));
  const len = s.b.length;
  for (let d = 0; d < side * side; d++) {
    const c = cls[d]!;
    if (c > 4) continue; // past the end of the file: transparent
    const [x, y] = d2xy(side, d);
    const rgb = mode === 'cls' ? CLASS_RGB[c]! : rampRgb(ent[Math.floor((d * block) / ewin)]! / top);
    const p = (y * side + x) * 4;
    px[p] = rgb[0];
    px[p + 1] = rgb[1];
    px[p + 2] = rgb[2];
    px[p + 3] = 255;
  }
  cv.getContext('2d')!.putImageData(img, 0, 0);
  const t = translator(lang());
  const counts = [0, 0, 0, 0, 0];
  for (let d = 0; d * block < len; d++) counts[cls[d]!]!++;
  const n = Math.max(1, Math.ceil(len / block));
  const share = (i: number) => pct(counts[i]!, n, lang());
  cv.setAttribute(
    'aria-label',
    t(
      `Byte map along a Hilbert curve, ${side} × ${side} cells of ${block} byte${block > 1 ? 's' : ''}: ${share(0)} zero, ${share(1)} 0xFF, ${share(2)} printable ASCII, ${share(3)} control, ${share(4)} high bytes. Arrow keys move, Enter selects.`,
      `Hilbert eğrisi boyunca byte haritası, ${side} × ${side} hücre, hücre başına ${block} byte: ${share(0)} sıfır, ${share(1)} 0xFF, ${share(2)} yazdırılabilir ASCII, ${share(3)} kontrol, ${share(4)} yüksek byte. Ok tuşları gezer, Enter seçer.`,
    ),
  );
  const leg = $('bmap-leg');
  if (leg) leg.innerHTML = byteMapLegend(mode, lang());
  box.querySelector<HTMLElement>('.bcur')!.hidden = true;
}

export function drawBlocks(s: State) {
  const box = $('bsz');
  if (!box) return;
  S = s;
  box.innerHTML = blocksHtml(s.m, view, lang());
}

/** Offset, entropy and field at byte `o`, under the picture. */
function tell(id: string, o: number, h: number) {
  const s = S!;
  const t = translator(lang());
  const f = s.m.fields[fieldAt(s.m, o)];
  const g = f && s.m.groups[f.gi];
  const name = f ? ` · ${f.name}${g?.name && g.name !== f.name ? ' (' + g.name + ')' : ''}` : '';
  $(id + '-r')!.textContent = `${hx(o)} · ${h.toLocaleString(locale(lang()), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('bits per byte', 'bit/byte')}${name}`;
}

function showEnt(i: number) {
  const s = S!;
  const { ent, win } = s.viz;
  // an empty file has no point to show
  if (!s.b.length || !ent.length) return;
  cur.ent = Math.max(0, Math.min(ent.length - 1, i));
  const svg = $('ent')!.querySelector('svg')!;
  const w = Number(svg.dataset.w);
  const o = Math.min(s.b.length - 1, cur.ent * win);
  const x = ENT.left + ((o + Math.min(win, s.b.length - o) / 2) / s.b.length) * (w - ENT.left - ENT.right);
  const line = svg.querySelector('.ecur')!;
  line.setAttribute('x1', x.toFixed(1));
  line.setAttribute('x2', x.toFixed(1));
  line.setAttribute('visibility', 'visible');
  tell('ent', o, ent[cur.ent]!);
}

function showCell(d: number) {
  const s = S!;
  const { side, block, ent, ewin } = s.viz.map;
  if (!s.b.length) return;
  const last = Math.max(0, Math.ceil(s.b.length / block) - 1);
  cur.map = Math.max(0, Math.min(last, d));
  const [x, y] = d2xy(side, cur.map);
  const c = $('bmap')!.querySelector<HTMLElement>('.bcur')!;
  c.style.left = ((x + 0.5) / side) * 100 + '%';
  c.style.top = ((y + 0.5) / side) * 100 + '%';
  c.hidden = false;
  const o = cur.map * block;
  tell('bmap', o, ent[Math.floor(o / ewin)]!);
}

/** The point or cell under the pointer. */
function under(el: HTMLElement, e: MouseEvent): number | null {
  const s = S;
  if (!s) return null;
  if (el.id === 'ent') {
    const svg = el.querySelector('svg');
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const w = Number(svg.dataset.w);
    const x = ((e.clientX - r.left) / r.width) * w;
    const f = (x - ENT.left) / (w - ENT.left - ENT.right);
    if (f < 0 || f > 1) return null;
    return Math.floor((f * s.b.length) / s.viz.win);
  }
  const cv = el.querySelector('canvas');
  if (!cv?.width) return null;
  const r = cv.getBoundingClientRect();
  const { side, block } = s.viz.map;
  const x = Math.floor(((e.clientX - r.left) / r.width) * side);
  const y = Math.floor(((e.clientY - r.top) / r.height) * side);
  if (x < 0 || y < 0 || x >= side || y >= side) return null;
  const d = xy2d(side, x, y);
  return d * block < s.b.length ? d : null;
}

export function hover({ event, element }: Context) {
  const i = under(element as HTMLElement, event as MouseEvent);
  if (i === null) return;
  if (element.id === 'ent') showEnt(i);
  else showCell(i);
}

export function out({ event, element }: Context) {
  const next = (event as PointerEvent).relatedTarget as Node | null;
  if ((next && element.contains(next)) || document.activeElement === element) return;
  element.querySelector('.ecur')?.setAttribute('visibility', 'hidden');
  const c = element.querySelector<HTMLElement>('.bcur');
  if (c) c.hidden = true;
}

async function choose(o: number | null, fi?: number) {
  const v = await import('./viewer');
  const s = await v.state();
  if (!s?.m.fields.length) return;
  v.selectField(fi ?? fieldAt(s.m, o!));
  v.showSelected();
}

export async function pick({ event, element, target }: Context) {
  const b = (target as Element).closest<HTMLElement>('[data-f]');
  if (b) return choose(null, Number(b.dataset.f));
  if (!S) return;
  const i = under(element as HTMLElement, event as MouseEvent);
  if (i === null) return;
  if (element.id === 'ent') choose(i * S.viz.win);
  else choose(i * S.viz.map.block);
}

export function keys({ event, element }: Context) {
  const e = event as KeyboardEvent;
  const s = S;
  if (!s) return;
  const isEnt = element.id === 'ent';
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    return choose(isEnt ? cur.ent * s.viz.win : cur.map * s.viz.map.block);
  }
  const step = e.shiftKey ? 10 : 1;
  if (isEnt) {
    const d = { ArrowLeft: -step, ArrowRight: step, Home: -Infinity, End: Infinity }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    showEnt(d === -Infinity ? 0 : d === Infinity ? s.viz.ent.length - 1 : cur.ent + d);
    return;
  }
  const m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (!m) return;
  e.preventDefault();
  const { side } = s.viz.map;
  const [x, y] = d2xy(side, cur.map);
  showCell(xy2d(side, Math.max(0, Math.min(side - 1, x + m[0]!)), Math.max(0, Math.min(side - 1, y + m[1]!))));
}

/** Toggles of the byte map (byte class / entropy) and the block sizes (bars / treemap). */
export async function toggle({ element }: Context) {
  const el = element as HTMLElement;
  for (const b of el.parentElement!.querySelectorAll('[aria-pressed]')) b.setAttribute('aria-pressed', String(b === el));
  const v = await import('./viewer');
  const s = await v.state();
  if (!s) return;
  if (el.dataset.m) {
    mode = el.dataset.m === 'ent' ? 'ent' : 'cls';
    drawMap(s);
  } else {
    view = el.dataset.v === 'tree' ? 'tree' : 'bars';
    drawBlocks(s);
  }
}

