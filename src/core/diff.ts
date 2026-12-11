// Compares two parsed files: fields matched by a stable key, and the byte ranges that differ.
import type { Field, Model } from './model';

/** One field that differs: changed (both sides), only in A (b null) or only in B (a null). */
export interface FieldChange {
  group: string;
  name: string;
  a: Field | null;
  b: Field | null;
}

export interface ByteDiff {
  /** Start/end pairs [s0, e0, s1, e1, …] of differing byte runs, end exclusive, in file order. */
  ranges: Uint32Array;
  /** Runs past the cap that were counted but not listed. */
  more: number;
  /** Bytes that differ, the tail of the longer file included. */
  bytes: number;
}

/** A top-level region (group) on one side; `i` is its index in Model.groups. */
export interface Block {
  i: number;
  o: number;
  n: number;
}

/** A region matched by name and occurrence: same bytes, changed bytes at the same size, resized, or on one side only. */
export interface BlockChange {
  name: string;
  kind: 'same' | 'changed' | 'resized' | 'added' | 'removed';
  a: Block | null;
  b: Block | null;
}

export interface Diff extends ByteDiff {
  sameFormat: boolean;
  sizeA: number;
  sizeB: number;
  fields: FieldChange[];
  blocks: BlockChange[];
}

export const RANGES_MAX = 10_000;

/** Fields keyed by group name, group occurrence, field name and occurrence within that group; gaps are left to the byte scan. */
function keyed(m: Model) {
  const out = new Map<string, Field>();
  const groupSeen = new Map<string, number>();
  for (const g of m.groups) {
    const gn = groupSeen.get(g.name) ?? 0;
    groupSeen.set(g.name, gn + 1);
    const seen = new Map<string, number>();
    for (const i of g.fs) {
      const f = m.fields[i]!;
      if (f.k === 'gap') continue;
      const n = seen.get(f.name) ?? 0;
      seen.set(f.name, n + 1);
      out.set(`${g.name}\0${gn}\0${f.name}\0${n}`, f);
    }
  }
  return out;
}

function sameBytes(x: Uint8Array, y: Uint8Array, fx: Field, fy: Field) {
  if (fx.n !== fy.n) return false;
  for (let i = 0; i < fx.n; i++) if (x[fx.o + i] !== y[fy.o + i]) return false;
  return true;
}

/** Fields whose value or bytes changed, then fields found on one side only, each in file order. */
export function diffFields(ma: Model, a: Uint8Array, mb: Model, b: Uint8Array): FieldChange[] {
  const ka = keyed(ma);
  const kb = keyed(mb);
  const out: FieldChange[] = [];
  const onlyB: FieldChange[] = [];
  for (const [key, fa] of ka) {
    const fb = kb.get(key);
    const group = ma.groups[fa.gi]!.name;
    if (!fb) out.push({ group, name: fa.name, a: fa, b: null });
    else if (fa.val !== fb.val || !sameBytes(a, b, fa, fb)) out.push({ group, name: fa.name, a: fa, b: fb });
  }
  for (const [key, fb] of kb) if (!ka.has(key)) onlyB.push({ group: mb.groups[fb.gi]!.name, name: fb.name, a: null, b: fb });
  return out.concat(onlyB);
}

/** One linear pass: equal stretches are skipped four bytes at a time, differing runs coalesce, the list stops at `cap`. */
export function diffBytes(a: Uint8Array, b: Uint8Array, cap = RANGES_MAX): ByteDiff {
  const n = Math.min(a.length, b.length);
  const ranges = new Uint32Array(cap * 2);
  let k = 0;
  let more = 0;
  let bytes = 0;
  const push = (s: number, e: number) => {
    bytes += e - s;
    if (k < cap) {
      ranges[2 * k] = s;
      ranges[2 * k + 1] = e;
      k++;
    } else more++;
  };
  // word views only when both start aligned (worker buffers do); otherwise byte by byte
  const words = a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0;
  const wa = words ? new Uint32Array(a.buffer, a.byteOffset, n >> 2) : null;
  const wb = words ? new Uint32Array(b.buffer, b.byteOffset, n >> 2) : null;
  let i = 0;
  while (i < n) {
    if (wa && wb && (i & 3) === 0) {
      let w = i >> 2;
      while (w < wa.length && wa[w] === wb[w]) w++;
      i = w << 2;
      if (i >= n) break;
    }
    if (a[i] === b[i]) {
      i++;
      continue;
    }
    const s = i;
    while (i < n && a[i] !== b[i]) i++;
    push(s, i);
  }
  if (a.length !== b.length) {
    // the extra tail joins a run that reaches the end of the shorter file
    if (k > 0 && more === 0 && ranges[2 * k - 1] === n) {
      bytes += Math.max(a.length, b.length) - n;
      ranges[2 * k - 1] = Math.max(a.length, b.length);
    } else push(n, Math.max(a.length, b.length));
  }
  return { ranges: ranges.slice(0, 2 * k), more, bytes };
}

/** Groups keyed by name and occurrence, as fields are. */
function groupKeys(m: Model) {
  const seen = new Map<string, number>();
  return m.groups.map((g) => {
    const n = seen.get(g.name) ?? 0;
    seen.set(g.name, n + 1);
    return `${g.name}\0${n}`;
  });
}

function equal(x: Uint8Array, y: Uint8Array) {
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Regions in B's order, each region only in A placed before the first match that follows it in A. */
export function diffBlocks(ma: Model, a: Uint8Array, mb: Model, b: Uint8Array): BlockChange[] {
  const ka = groupKeys(ma);
  const inA = new Map(ka.map((k, i) => [k, i]));
  const block = (m: Model, i: number): Block => ({ i, o: m.groups[i]!.o, n: m.groups[i]!.n });
  const out: BlockChange[] = [];
  const used = new Uint8Array(ka.length);
  let next = 0;
  const removedUpTo = (end: number) => {
    for (; next < end; next++) if (!used[next]) out.push({ name: ma.groups[next]!.name, kind: 'removed', a: block(ma, next), b: null });
  };
  groupKeys(mb).forEach((k, j) => {
    const i = inA.get(k);
    const gb = mb.groups[j]!;
    if (i === undefined) return out.push({ name: gb.name, kind: 'added', a: null, b: block(mb, j) });
    used[i] = 1;
    removedUpTo(i);
    const ga = ma.groups[i]!;
    const kind = ga.n !== gb.n ? 'resized' : equal(a.subarray(ga.o, ga.o + ga.n), b.subarray(gb.o, gb.o + gb.n)) ? 'same' : 'changed';
    out.push({ name: gb.name, kind, a: block(ma, i), b: block(mb, j) });
  });
  removedUpTo(ka.length);
  return out;
}

export function diff(ma: Model, a: Uint8Array, mb: Model, b: Uint8Array): Diff {
  return { sameFormat: ma.fmt === mb.fmt, sizeA: a.length, sizeB: b.length, fields: diffFields(ma, a, mb, b), blocks: diffBlocks(ma, a, mb, b), ...diffBytes(a, b) };
}
