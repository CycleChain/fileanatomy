// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
// The home hero's tesseract: WebGPU when the browser has it, WebGL2 otherwise, nothing when neither.
import { instances } from './geometry';
import { webgl } from './gl';
import { webgpu } from './gpu';

/** Draws one frame from the uniforms [time, aspect, glyph size, 0, angles×4, ink rgba, accent rgba]; false once the context is lost. */
export type Draw = (u: Float32Array) => boolean;

const GLYPH = 0.065; // digit height at the centre, in clip units: scales with the canvas

/** 16 digits 0-F side by side, white on transparent: the shaders tint them. */
function atlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 16 * 48;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 52px ${"'Geist Mono', ui-monospace, Menlo, Consolas, monospace"}`;
  for (let i = 0; i < 16; i++) g.fillText(i.toString(16).toUpperCase(), i * 48 + 24, 34);
  return c;
}

const rgba = (css: string, out: Float32Array, at: number, alpha: number) => {
  const m = css.match(/[\d.]+/g)?.map(Number) ?? [128, 128, 128];
  // premultiplied, as the blend expects
  out.set([(m[0]! / 255) * alpha, (m[1]! / 255) * alpha, (m[2]! / 255) * alpha, alpha], at);
};

export async function start(canvas: HTMLCanvasElement) {
  if (canvas.dataset.api !== undefined) return; // started already
  canvas.dataset.api = '';
  const data = instances();
  const glyphs = atlas();
  let draw: Draw | null = await webgpu(canvas, glyphs, data).catch(() => null);
  if (!draw) {
    // a canvas keeps the first context type asked of it: fall back on a fresh one
    const fresh = canvas.cloneNode() as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    canvas = fresh;
    draw = webgl(canvas, glyphs, data);
  }
  if (!draw) return canvas.remove();
  canvas.dataset.api = draw.name;
  const render = draw;

  const u = new Float32Array(16);
  // ink and accent come from the page's own colours, so the theme switch recolours the digits
  const colours = () => {
    const s = getComputedStyle(canvas);
    rgba(s.color, u, 8, 0.85);
    rgba(s.borderTopColor, u, 12, 1);
  };
  colours();
  new MutationObserver(colours).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', colours);

  const size = () => {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, r.width < 700 ? 1.5 : 2);
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    u[1] = r.width / Math.max(1, r.height);
    u[2] = GLYPH;
  };
  size();
  new ResizeObserver(size).observe(canvas);

  // the pointer tilts the shape a little; the slow turn goes on underneath
  let tx = 0, ty = 0, mx = 0, my = 0;
  addEventListener('pointermove', (e: PointerEvent) => {
    tx = (e.clientX / innerWidth) * 2 - 1;
    ty = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true, raf = 0, last = performance.now(), t = 7;
  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!still.matches) t += dt;
    mx += (tx - mx) * Math.min(1, dt * 3);
    my += (ty - my) * Math.min(1, dt * 3);
    u[0] = t;
    u.set([t * 0.11 + mx * 0.5, t * 0.07 + my * 0.5, t * 0.05, t * 0.03], 4);
    if (!render(u)) return;
    if (visible && !document.hidden && !still.matches) raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };
  new IntersectionObserver((es) => {
    visible = es.some((e) => e.isIntersecting);
    if (visible) wake();
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => !document.hidden && wake());
  still.addEventListener('change', wake);
  wake();
}
