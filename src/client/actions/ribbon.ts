// Zoom and pan for the structure ribbon. At 1× the whole file fits the width; zooming widens
// the track inside #rib (a scroll box with its scrollbar hidden), and the overview lens in the
// ruler row takes the scrollbar's place.
import type { Context } from 'cyclewire';
import { swallowClick } from '../click';

/** Smallest region, in pixels, the deepest zoom aims for. */
const TARGET_PX = 160;
const MAX_ZOOM = 1000;

const $ = (id: string) => document.getElementById(id);
const parts = () => {
  const rib = $('rib');
  const rt = rib?.firstElementChild as HTMLElement | null | undefined;
  return rib && rt ? { rib, rt, ruler: $('ruler')! } : null;
};
const zoomOf = (rt: HTMLElement) => Number(rt.dataset.z || 1);
const maxZoom = (rib: HTMLElement, rt: HTMLElement) =>
  Math.min(MAX_ZOOM, Math.max(1, (TARGET_PX * Number(rt.dataset.size || 1)) / (Number(rt.dataset.min || 1) * Math.max(1, rib.clientWidth))));
const hex = (x: number) => '0x' + Math.round(x).toString(16).toUpperCase();
const label = (z: number) => (z < 10 ? String(Math.round(z * 10) / 10) : String(Math.round(z))) + '×';

const bound = new WeakSet<Element>();
let glide = 0;
/** Any other way of moving the ribbon ends a flick's glide. */
const stopGlide = () => cancelAnimationFrame(glide);

/** Brings the lens, the visible offsets and the buttons in line with the current zoom and scroll. */
export function sync() {
  const p = parts();
  if (!p) return;
  const { rib, rt, ruler } = p;
  if (!bound.has(rib)) {
    bound.add(rib);
    rib.addEventListener('scroll', sync, { passive: true });
    rib.addEventListener('wheel', stopGlide, { passive: true });
    new ResizeObserver(() => setZoom(zoomOf(parts()?.rt ?? rt))).observe(rib);
  }
  const z = zoomOf(rt);
  const zoomed = z > 1;
  const w = rt.offsetWidth || 1;
  const size = Number(rt.dataset.size || 0);
  ruler.classList.toggle('zoomed', zoomed);
  rib.classList.toggle('zoomed', zoomed);
  const lens = ruler.querySelector<HTMLElement>('.ov i');
  if (lens) {
    lens.style.left = (rib.scrollLeft / w) * 100 + '%';
    lens.style.width = (rib.clientWidth / w) * 100 + '%';
  }
  const r0 = ruler.querySelector('.r0');
  const r1 = ruler.querySelector<HTMLElement>('.r1');
  if (r0 && r1) {
    r0.textContent = zoomed ? hex((rib.scrollLeft / w) * size) : '0x0';
    r1.textContent = zoomed ? hex(Math.min(size, ((rib.scrollLeft + rib.clientWidth) / w) * size)) : r1.dataset.full!;
  }
  const zl = $('zl');
  if (zl) zl.textContent = label(z);
  const [out, fit, inn] = document.querySelectorAll<HTMLButtonElement>('.zoom .zb');
  if (out && fit && inn) {
    out.disabled = fit.disabled = !zoomed;
    inn.disabled = z >= maxZoom(rib, rt) - 1e-6;
  }
}

/** Sets the zoom, keeping the byte under `anchor` (px from the ribbon's left edge) in place. */
export function setZoom(z: number, anchor?: number) {
  const p = parts();
  if (!p) return;
  const { rib, rt } = p;
  stopGlide();
  const z0 = zoomOf(rt);
  const z1 = Math.min(maxZoom(rib, rt), Math.max(1, z));
  const a = anchor ?? rib.clientWidth / 2;
  const x = (rib.scrollLeft + a) / z0;
  rt.style.width = z1 * 100 + '%';
  rt.dataset.z = String(z1);
  rib.scrollLeft = x * z1 - a;
  sync();
}

/** Ctrl (Cmd on a Mac) + wheel; a trackpad pinch sends Ctrl + wheel. */
export function wheel(e: WheelEvent) {
  const p = parts();
  if (!p) return;
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  setZoom(zoomOf(p.rt) * Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.01), e.clientX - p.rib.getBoundingClientRect().left);
}

/** Keeps a selected segment in view when zoomed in. */
export function reveal(seg: Element | undefined) {
  const p = parts();
  if (!p || !(seg instanceof HTMLElement) || zoomOf(p.rt) === 1) return;
  const { rib } = p;
  stopGlide();
  const l = seg.offsetLeft;
  const r = l + Math.max(seg.offsetWidth, 3);
  if (l < rib.scrollLeft + 16 || r > rib.scrollLeft + rib.clientWidth - 16) rib.scrollLeft = (l + r) / 2 - rib.clientWidth / 2;
  sync();
}

export const zoomIn = () => setZoom(zoomOf(parts()?.rt ?? document.body) * 2);
export const zoomOut = () => setZoom(zoomOf(parts()?.rt ?? document.body) / 2);
export const fit = () => setZoom(1);

/** Drag on the overview: the lens follows the pointer, like a scrollbar thumb. */
export function scrub({ event, element: el }: Context) {
  const element = el as HTMLElement;
  const p = parts();
  const e = event as PointerEvent;
  if (!p || zoomOf(p.rt) === 1 || e.button !== 0) return;
  const { rib, rt } = p;
  stopGlide();
  const track = element.getBoundingClientRect();
  const lens = element.querySelector<HTMLElement>('i')!.getBoundingClientRect();
  // grab the lens where it was pressed; pressing the track centres the lens there
  const grab = e.clientX >= lens.left && e.clientX <= lens.right ? e.clientX - lens.left : lens.width / 2;
  const move = (x: number) => {
    rib.scrollLeft = ((x - grab - track.left) / track.width) * rt.offsetWidth;
  };
  move(e.clientX);
  element.setPointerCapture(e.pointerId);
  element.classList.add('drag');
  const onMove = (m: PointerEvent) => move(m.clientX);
  const done = () => {
    element.classList.remove('drag');
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', done);
    element.removeEventListener('pointercancel', done);
  };
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', done);
  element.addEventListener('pointercancel', done);
}

/** Drag the zoomed ribbon with the mouse to pan it; a flick keeps it gliding. Touch already pans natively. */
export function pan({ event }: Context) {
  const p = parts();
  const e = event as PointerEvent;
  if (!p || zoomOf(p.rt) === 1 || e.button !== 0 || e.pointerType === 'touch') return;
  const { rib } = p;
  e.preventDefault(); // keeps the drag from selecting page text; the click on a segment still fires
  stopGlide();
  const x0 = e.clientX;
  const left0 = rib.scrollLeft;
  let dragging = false;
  let lastX = x0;
  let lastT = e.timeStamp;
  let v = 0; // px per ms, smoothed
  const onMove = (m: PointerEvent) => {
    if (!dragging) {
      if (Math.abs(m.clientX - x0) < 4) return; // a press without moving stays a click
      dragging = true;
      rib.setPointerCapture(m.pointerId);
      rib.classList.add('panning');
    }
    const dt = Math.max(1, m.timeStamp - lastT);
    v = 0.8 * ((lastX - m.clientX) / dt) + 0.2 * v;
    lastX = m.clientX;
    lastT = m.timeStamp;
    rib.scrollLeft = left0 - (m.clientX - x0);
  };
  const done = (u: PointerEvent) => {
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', done);
    removeEventListener('pointercancel', done);
    if (!dragging) return;
    rib.classList.remove('panning');
    swallowClick();
    if (u.type === 'pointercancel' || u.timeStamp - lastT > 80 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let t = performance.now();
    const step = (now: number) => {
      const dt = now - t;
      t = now;
      v *= Math.pow(0.95, dt / 16);
      if (Math.abs(v) < 0.02) return;
      const before = rib.scrollLeft;
      rib.scrollLeft += v * dt;
      if (rib.scrollLeft !== before) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  };
  // on window: a release outside the ribbon before the drag began must still end it
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', done);
  addEventListener('pointercancel', done);
}
