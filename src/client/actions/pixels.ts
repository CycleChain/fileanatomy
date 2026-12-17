// The Pixels tab: the image drawn from the file's bytes, each pixel linked to the bytes that hold it, both ways.

import type { Context } from 'cyclewire';
import { hx } from '../../core/bytes';
import { translator } from '../../core/i18n';
import { colourAt, DRAW_MAX, maskAt, pixelAt, pixelBytes, rgbaOf } from '../../core/raster';
import type { State } from './viewer';

let S: State | null = null;
/** The keyboard cursor, in image pixels. */
let cur = { x: 0, y: 0 };

const box = () => document.getElementById('pxb');
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en');

/** Paints the image of state `s` into its canvas. */
export function drawPixels(s: State) {
  S = s;
  cur = { x: 0, y: 0 };
  const r = s.m.raster;
  const c = box()?.querySelector('canvas');
  if (!r || !c) return;
  // shortcut: a very large image is described but not drawn; draw a scaled copy if such files show up
  if (r.w * r.h > DRAW_MAX) return;
  c.getContext('2d')!.putImageData(new ImageData(rgbaOf(s.b, r), r.w, r.h), 0, 0);
}

/** Places marker `cls` (pxh: pointed at, pxs: selected) over `k` pixels from (x, y); null hides it. */
function place(cls: 'pxh' | 'pxs', at: { x: number; y: number; k: number } | null) {
  const r = S?.m.raster;
  const el = box()?.querySelector<HTMLElement>('.' + cls);
  if (!el || !r) return;
  el.hidden = !at;
  if (!at) return;
  Object.assign(el.style, { left: `${(at.x / r.w) * 100}%`, top: `${(at.y / r.h) * 100}%`, width: `${(at.k / r.w) * 100}%`, height: `${100 / r.h}%` });
}

/** Describes pixel (x, y): where its bytes are, what they hold and the colour they make. */
function say(x: number, y: number) {
  const s = S!;
  const r = s.m.raster!;
  const t = translator(lang());
  const { o, n } = pixelBytes(r, x, y);
  const raw = [...s.b.subarray(o, o + n)].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const c = colourAt(s.b, r, x, y);
  const col = c ? '#' + c.slice(0, 3).map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('') + (c[3] < 255 && !maskAt(s.b, r, x, y)?.clear ? t(` · alpha ${c[3]}`, ` · alfa ${c[3]}`) : '') : t('missing', 'eksik');
  const shared = r.bpp < 8 ? t(` (bit ${(x * r.bpp) % 8}, ${8 / r.bpp} pixels share this byte)`, ` (bit ${(x * r.bpp) % 8}, bu byte’ı ${8 / r.bpp} piksel paylaşır)`) : '';
  const via = r.enc === 'pal' ? t(' → palette entry → ', ' → palet girdisi → ') : ' → ';
  const mask = maskAt(s.b, r, x, y);
  const hid = mask?.clear ? t(` · the AND mask bit at ${hx(mask.o)} is 1: transparent`, ` · ${hx(mask.o)} konumundaki AND maskesi biti 1: saydam`) : '';
  $r().textContent = `x ${x}, y ${y} · ${hx(o)}: ${raw}${shared}${via}${col}${hid}`;
}

const $r = () => document.getElementById('pxr')!;

/** The pixel under the pointer. */
function under(el: HTMLElement, e: MouseEvent) {
  const r = S?.m.raster;
  if (!r) return null;
  const b = el.getBoundingClientRect();
  const x = Math.floor(((e.clientX - b.left) / b.width) * r.w);
  const y = Math.floor(((e.clientY - b.top) / b.height) * r.h);
  return x >= 0 && y >= 0 && x < r.w && y < r.h ? { x, y } : null;
}

/** Points at pixel (x, y): marks it, its bytes in the hex view, and says what they hold. */
async function point(x: number, y: number) {
  const r = S!.m.raster!;
  cur = { x, y };
  const { o, n } = pixelBytes(r, x, y);
  place('pxh', { x, y, k: 1 });
  say(x, y);
  (await import('./viewer')).hoverBytes(o, n);
}

async function choose(x: number, y: number) {
  const { o, n } = pixelBytes(S!.m.raster!, x, y);
  cur = { x, y };
  (await import('./viewer')).selectBytes(o, n);
  say(x, y);
}

export function hover({ event, element }: Context) {
  const p = S && under(element as HTMLElement, event as MouseEvent);
  if (p) point(p.x, p.y);
}

export async function out({ event, element }: Context) {
  const next = (event as PointerEvent).relatedTarget as Node | null;
  if ((next && element.contains(next)) || document.activeElement === element) return;
  place('pxh', null);
  (await import('./viewer')).hoverBytes(0, 0);
}

export function pick({ event, element }: Context) {
  const p = S && under(element as HTMLElement, event as MouseEvent);
  if (p) choose(p.x, p.y);
}

/** Arrow keys move the cursor (Shift: 10 pixels), Home and End go to the row's ends, Enter or Space selects. */
export function keys({ event }: Context) {
  const e = event as KeyboardEvent;
  const r = S?.m.raster;
  if (!r) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    return choose(cur.x, cur.y);
  }
  const d = e.shiftKey ? 10 : 1;
  const m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d], Home: [-r.w, 0], End: [r.w, 0] }[e.key];
  if (!m) return;
  e.preventDefault();
  point(Math.max(0, Math.min(r.w - 1, cur.x + m[0]!)), Math.max(0, Math.min(r.h - 1, cur.y + m[1]!)));
}

/** The hex view points at byte `i` (-1: at nothing): show the pixel it belongs to. */
export function pointAt(s: State | null, i: number) {
  if (!s?.m.raster || s !== S) return;
  const p = i < 0 ? null : pixelAt(s.m.raster, i);
  place('pxh', p);
  if (p) say(p.x, p.y);
}

/** A byte range starting at `lo` was selected: mark its first pixel, if it is one. */
export function selectedAt(s: State, lo: number) {
  if (!s.m.raster || s !== S) return;
  place('pxs', pixelAt(s.m.raster, lo));
}
