// Whole-file pictures: Shannon entropy over windows, a Hilbert-curve byte map, and the regions' sizes.
// The byte passes run in the parse worker; the layout maths is shared with the page.
import type { Kind, Model } from './model';

/** Entropy in bits per byte (0–8) of each `win`-byte window of `b`; the last window may be shorter. */
export function entropySeries(b: Uint8Array, win: number): Float32Array {
  const out = new Float32Array(Math.ceil(b.length / win));
  const count = new Uint32Array(256);
  // H = log2(n) − Σ c·log2(c) / n, with c·log2(c) looked up: log2 per value per window dominated the time
  const clog = Float64Array.from({ length: Math.min(win, b.length) + 1 }, (_, c) => (c ? c * Math.log2(c) : 0));
  for (let w = 0; w < out.length; w++) {
    const a = w * win;
    const z = Math.min(b.length, a + win);
    for (let i = a; i < z; i++) count[b[i]!]++;
    // walking the window again visits only the values present and clears them for the next window
    let s = 0;
    for (let i = a; i < z; i++) {
      const v = b[i]!;
      s += clog[count[v]!]!;
      count[v] = 0;
    }
    out[w] = Math.max(0, Math.log2(z - a) - s / (z - a));
  }
  return out;
}

/** Window of the entropy graph: about 1024 points, never under 256 bytes. */
export const graphWindow = (len: number) => Math.max(256, Math.ceil(len / 1024));

/** Byte classes, binvis style. 5 marks a cell past the end of the file. */
export const Cls = { Zero: 0, Ff: 1, Ascii: 2, Low: 3, High: 4, None: 5 } as const;
export const byteClass = (v: number) => (v === 0 ? Cls.Zero : v === 255 ? Cls.Ff : v >= 0x20 && v < 0x7f ? Cls.Ascii : v < 0x20 || v === 0x7f ? Cls.Low : Cls.High);
const CLASS = Uint8Array.from({ length: 256 }, (_, v) => byteClass(v));

/** Largest map side: 512 × 512 cells, each one byte or one block of bytes. */
export const MAP_SIDE = 512;

export interface ByteMap {
  /** Cells per side, a power of two. */
  side: number;
  /** Bytes per cell. */
  block: number;
  /** Dominant class of each cell, in curve order. */
  cls: Uint8Array;
  /** Entropy of the `ewin`-byte window each cell starts in. */
  ent: Float32Array;
  ewin: number;
}

/** Layout of the byte map of a file of `len` bytes. */
export function mapLayout(len: number) {
  let side = 8;
  while (side < MAP_SIDE && side * side < len) side *= 2;
  return { side, block: Math.max(1, Math.ceil(len / (side * side))) };
}

export function byteMap(b: Uint8Array): ByteMap {
  const { side, block } = mapLayout(b.length);
  const cls = new Uint8Array(side * side).fill(Cls.None);
  const n = new Uint32Array(5);
  for (let d = 0, a = 0; a < b.length; d++, a += block) {
    const z = Math.min(b.length, a + block);
    if (block === 1) {
      cls[d] = CLASS[b[a]!]!;
      continue;
    }
    n.fill(0);
    for (let i = a; i < z; i++) n[CLASS[b[i]!]!]++;
    let best = 0;
    for (let c = 1; c < 5; c++) if (n[c]! > n[best]!) best = c;
    cls[d] = best;
  }
  // one byte has no entropy of its own: small blocks borrow a 64-byte window
  const ewin = Math.max(block, 64);
  return { side, block, cls, ent: entropySeries(b, ewin), ewin };
}

/** Hilbert curve: the cell (x, y) at distance d along the curve over a side × side grid (side a power of two). */
export function d2xy(side: number, d: number): [number, number] {
  let x = 0;
  let y = 0;
  for (let s = 1; s < side; s *= 2) {
    const rx = 1 & (d >> 1);
    const ry = 1 & (d ^ rx);
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x;
        y = s - 1 - y;
      }
      [x, y] = [y, x];
    }
    x += s * rx;
    y += s * ry;
    d >>= 2;
  }
  return [x, y];
}

/** The inverse of d2xy. */
export function xy2d(side: number, x: number, y: number): number {
  let d = 0;
  for (let s = side >> 1; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = side - 1 - x;
        y = side - 1 - y;
      }
      [x, y] = [y, x];
    }
  }
  return d;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Squarified treemap (Bruls et al.) of positive `vals`, sorted largest first, in the rectangle r. */
export function squarify(vals: number[], r: Rect): Rect[] {
  const out: Rect[] = [];
  const sum = vals.reduce((a, v) => a + v, 0);
  if (!sum) return vals.map(() => ({ ...r, w: 0, h: 0 }));
  const scale = (r.w * r.h) / sum;
  const area = vals.map((v) => v * scale);
  let { x, y, w, h } = r;
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, v) => a + v, 0);
    return Math.max(...row.map((v) => Math.max((side * side * v) / (s * s), (s * s) / (side * side * v))));
  };
  let i = 0;
  while (i < area.length) {
    const side = Math.min(w, h);
    const row = [area[i]!];
    while (i + row.length < area.length && worst([...row, area[i + row.length]!], side) <= worst(row, side)) row.push(area[i + row.length]!);
    const s = row.reduce((a, v) => a + v, 0);
    if (w >= h) {
      // a column on the left
      const cw = h ? s / h : 0;
      let cy = y;
      for (const v of row) out.push({ x, y: cy, w: cw, h: cw ? v / cw : 0 }), (cy += cw ? v / cw : 0);
      x += cw;
      w -= cw;
    } else {
      const rh = w ? s / w : 0;
      let cx = x;
      for (const v of row) out.push({ x: cx, y, w: rh ? v / rh : 0, h: rh }), (cx += rh ? v / rh : 0);
      y += rh;
      h -= rh;
    }
    i += row.length;
  }
  return out;
}

export interface Block {
  name: string;
  /** Index into Model.groups; -1 for the bucket of the rest. */
  gi: number;
  o: number;
  n: number;
  /** The kind holding most of the region's bytes. */
  k: Kind;
  /** First field, to select. */
  f: number;
}

/** The regions largest first, capped to `cap` plus one bucket for the rest, and the bytes in data fields. */
export function blockSizes(m: Model, cap = 200) {
  const byKind = m.groups.map(() => new Map<Kind, number>());
  let dat = 0;
  for (const f of m.fields) {
    const k = byKind[f.gi]!;
    k.set(f.k, (k.get(f.k) ?? 0) + f.n);
    if (f.k === 'dat') dat += f.n;
  }
  const all: Block[] = m.groups.map((g, gi) => {
    let k: Kind = 'gap';
    let most = -1;
    for (const [kk, n] of byKind[gi]!) if (n > most) [k, most] = [kk, n];
    return { name: g.name, gi, o: g.o, n: g.n, k, f: g.fs[0]! };
  });
  all.sort((a, c) => c.n - a.n || a.o - c.o);
  const top = all.slice(0, cap);
  const rest = all.slice(cap);
  const total = all.reduce((a, g) => a + g.n, 0);
  const other = rest.length ? { count: rest.length, n: rest.reduce((a, g) => a + g.n, 0), f: rest.reduce((a, g) => (g.o < a.o ? g : a)).f } : null;
  return { top, other, dat, total };
}
