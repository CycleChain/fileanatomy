// Structure map: zoom (buttons, Ctrl/Cmd + wheel, trackpad pinch, two-finger pinch), drag to pan, fit and
// full screen. The view is one transform on the inner <g>, so pointer maths stays in screen pixels.
import type { Context } from 'cyclewire';
import { swallowClick } from '../click';
import { mapSvg } from '../../view/map';
import type { MapDir } from '../../view/map';
import type { Lang } from '../../core/i18n';

interface View {
  x: number;
  y: number;
  k: number;
}
const MIN = 0.05;
const MAX = 3;
const PAD = 16;
const views = new WeakMap<SVGSVGElement, View>();
/** A drag or pinch in progress; a second finger joins it instead of starting another. */
let active = false;

const svgOf = (el: Element | null) => (el?.closest('.mapw')?.querySelector<SVGSVGElement>('svg.msvg') ?? document.querySelector<SVGSVGElement>('#map svg.msvg'))!;
const viewOf = (svg: SVGSVGElement) => {
  let v = views.get(svg);
  if (!v) views.set(svg, (v = { x: PAD, y: PAD, k: 1 }));
  return v;
};
function apply(svg: SVGSVGElement, v: View) {
  v.k = Math.min(MAX, Math.max(MIN, v.k));
  svg.querySelector('.mz')!.setAttribute('transform', `translate(${v.x.toFixed(1)} ${v.y.toFixed(1)}) scale(${v.k.toFixed(4)})`);
  const pct = svg.closest('.mapw')?.querySelector('.mzp');
  if (pct) pct.textContent = Math.round(v.k * 100) + '%';
}
/** Zooms by `f` around the point (px, py) in the map's own pixels. */
function zoomAt(svg: SVGSVGElement, f: number, px: number, py: number) {
  const v = viewOf(svg);
  const k = Math.min(MAX, Math.max(MIN, v.k * f));
  v.x = px - ((px - v.x) * k) / v.k;
  v.y = py - ((py - v.y) * k) / v.k;
  v.k = k;
  apply(svg, v);
}
const centre = (svg: SVGSVGElement): [number, number] => [svg.clientWidth / 2, svg.clientHeight / 2];

export const zoomIn = ({ element }: Context) => zoomAt(svgOf(element), 1.25, ...centre(svgOf(element)));
export const zoomOut = ({ element }: Context) => zoomAt(svgOf(element), 0.8, ...centre(svgOf(element)));

/** Shows the whole tree. */
export function fit({ element }: Context) {
  const svg = svgOf(element);
  const w = Number(svg.dataset.w);
  const h = Number(svg.dataset.h);
  const k = Math.min(svg.clientWidth / w, svg.clientHeight / h, 1);
  const v = viewOf(svg);
  Object.assign(v, { k, x: (svg.clientWidth - w * k) / 2 + PAD * k, y: PAD * k });
  apply(svg, v);
}

/** Back to 100 %, top left: called when a new file replaces the map. */
export function reset(svg: SVGSVGElement) {
  views.delete(svg);
  apply(svg, viewOf(svg));
}

/** Ctrl/Cmd + wheel and trackpad pinch (which browsers report as Ctrl + wheel); plain wheel in full screen. */
export function wheel(e: WheelEvent) {
  const svg = svgOf(e.target as Element);
  const r = svg.getBoundingClientRect();
  zoomAt(svg, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002)), e.clientX - r.left, e.clientY - r.top);
}

export async function full({ element }: Context) {
  const w = element.closest<HTMLElement>('.mapw')!;
  if (document.fullscreenElement) await document.exitFullscreen();
  else if (w.requestFullscreen) await w.requestFullscreen().catch(() => w.classList.toggle('fs'));
  else w.classList.toggle('fs'); // iPhone Safari has no element full screen: fill the window instead
  const on = !!document.fullscreenElement || w.classList.contains('fs');
  element.setAttribute('aria-pressed', String(on));
}

/** Drag pans; two pointers pinch. A press that does not move stays a click (viewer#pick selects the node). */
export function pan({ event, element }: Context) {
  const e = event as PointerEvent;
  if (e.button !== 0 || active) return;
  const svg = element.querySelector<SVGSVGElement>('svg.msvg');
  if (!svg) return;
  const v = viewOf(svg);
  const pts = new Map<number, { x: number; y: number }>([[e.pointerId, { x: e.clientX, y: e.clientY }]]);
  let moved = false;
  let pinch = 0;
  const move = (m: PointerEvent) => {
    const p = pts.get(m.pointerId);
    if (!p) {
      if (m.pointerType === 'touch' && pts.size === 1) pts.set(m.pointerId, { x: m.clientX, y: m.clientY });
      return;
    }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const before = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      p.x = m.clientX;
      p.y = m.clientY;
      const [c, d] = [...pts.values()];
      const after = Math.hypot(c!.x - d!.x, c!.y - d!.y);
      const r = svg.getBoundingClientRect();
      if (before > 0) zoomAt(svg, after / before, (c!.x + d!.x) / 2 - r.left, (c!.y + d!.y) / 2 - r.top);
      pinch++;
      moved = true;
      return;
    }
    const dx = m.clientX - p.x;
    const dy = m.clientY - p.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    p.x = m.clientX;
    p.y = m.clientY;
    v.x += dx;
    v.y += dy;
    apply(svg, v);
  };
  const down = (d: PointerEvent) => {
    if (d.pointerType === 'touch') pts.set(d.pointerId, { x: d.clientX, y: d.clientY });
  };
  const up = (u: PointerEvent) => {
    pts.delete(u.pointerId);
    if (pts.size) return;
    element.classList.remove('grab');
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    (element as HTMLElement).removeEventListener('pointerdown', down);
    // a drag must not also select the node it ended on
    active = false;
    if (moved || pinch) swallowClick();
  };
  active = true;
  element.classList.add('grab');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  (element as HTMLElement).addEventListener('pointerdown', down);
}

/** The direction the person chose last; horizontal by default. */
export function dirNow(): MapDir {
  try {
    return localStorage.getItem('mapdir') === 'v' ? 'v' : 'h';
  } catch {
    return 'h';
  }
}

/** Redraws the map of the file in the viewer in direction `d` and marks the matching button. */
export async function draw(d: MapDir) {
  const box = document.getElementById('map');
  if (!box) return;
  for (const b of document.querySelectorAll<HTMLElement>('.mdir [data-d]')) b.setAttribute('aria-pressed', String(b.dataset.d === d));
  const old = box.querySelector<SVGSVGElement>('svg.msvg');
  if (old?.dataset.dir === d) return;
  const { state } = await import('./viewer');
  const s = await state();
  if (!s) return;
  const lang = (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
  box.innerHTML = mapSvg(s.m, old?.dataset.name ?? '', s.b.length, lang, d);
  const svg = box.querySelector<SVGSVGElement>('svg.msvg')!;
  reset(svg);
  if (s.sel >= 0) box.querySelector(`.mn[data-f="${s.sel}"]:not([data-g])`)?.classList.add('on');
}

/** The horizontal / vertical buttons. */
export async function dir({ element }: Context) {
  const d: MapDir = (element as HTMLElement).dataset.d === 'v' ? 'v' : 'h';
  try {
    localStorage.setItem('mapdir', d);
  } catch {
    // storage blocked: this page only
  }
  await draw(d);
}
