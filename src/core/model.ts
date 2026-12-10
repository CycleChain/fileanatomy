import type { Int, Reader } from './bytes';
import { by } from './bytes';

/** Colour class of a field; the viewer gives each kind its own hue. */
export type Kind = 'sig' | 'hdr' | 'len' | 'dat' | 'chk' | 'str' | 'gap';

export const KINDS: Record<Kind, string> = {
  sig: 'İmza (magic)',
  hdr: 'Başlık alanı',
  len: 'Boyut / ofset',
  dat: 'Veri',
  chk: 'Sağlama',
  str: 'Metin',
  gap: 'Tanımsız',
};

export interface Group {
  name: string;
  o: number;
  n: number;
  /** Indexes into Model.fields, in file order. */
  fs: number[];
}

export interface Field {
  o: number;
  n: number;
  k: Kind;
  name: string;
  val: string;
  desc: string;
  /** Index into Model.groups. */
  gi: number;
}

/** Every byte of the file belongs to exactly one field; fields are sorted and contiguous. */
export interface Model {
  fmt: string;
  err: string;
  fields: Field[];
  groups: Group[];
}

interface Draft {
  o: number;
  n: number;
  k: Kind;
  name: string;
  val: string;
  desc: string;
  g: { name: string };
}

export interface Builder {
  group(name: string): void;
  add(o: number, n: number, k: Kind, name: string, val?: unknown, desc?: string): number;
}

const GAP_DESC = 'Ayrıştırıcının hiçbir alana bağlamadığı byte’lar: hizalama dolgusu, bilinmeyen yapı ya da desteklenmeyen kısım.';

export function builder() {
  const drafts: Draft[] = [];
  let cur = { name: '' };
  const api: Builder = {
    group(name) {
      cur = { name };
    },
    add(o, n, k, name, val = '', desc = '') {
      let v = String(val);
      if (v.length > 160) v = v.slice(0, 160) + '…';
      drafts.push({ o, n, k, name, val: v, desc, g: cur });
      return o + n;
    },
  };
  /** Sorts fields, drops overlaps (earliest offset wins) and fills holes with gap fields. */
  function done(b: Uint8Array): Pick<Model, 'fields' | 'groups'> {
    const sorted = drafts
      .filter((x) => x.n > 0 && x.o >= 0 && x.o < b.length)
      .map((x) => ({ ...x, n: Math.min(x.n, b.length - x.o) }))
      .sort((a, c) => a.o - c.o);
    const gap = (o: number, z: number): Draft => ({ o, n: z - o, k: 'gap', name: 'Tanımsız bölge', val: by(z - o), desc: GAP_DESC, g: { name: 'Tanımsız bölge' } });
    const out: Draft[] = [];
    let end = 0;
    for (const x of sorted) {
      if (x.o < end) continue;
      if (x.o > end) out.push(gap(end, x.o));
      out.push(x);
      end = x.o + x.n;
    }
    if (end < b.length) out.push(gap(end, b.length));
    const groups: Group[] = [];
    const index = new Map<object, number>();
    const fields = out.map((x, i): Field => {
      let gi = index.get(x.g);
      if (gi === undefined) {
        gi = groups.push({ name: x.g.name, o: x.o, n: 0, fs: [] }) - 1;
        index.set(x.g, gi);
      }
      const g = groups[gi]!;
      g.fs.push(i);
      g.n = x.o + x.n - g.o;
      return { o: x.o, n: x.n, k: x.k, name: x.name, val: x.val, desc: x.desc, gi };
    });
    return { fields, groups };
  }
  return { ...api, done };
}

/** [key, size in bytes, kind, name, formatter?, description?] */
export type Spec = [string, number, Kind, string, ((x: Int) => string)?, string?][];

/** Reads consecutive fields; stops quietly at the end of the file. */
export function seq(r: Reader, B: Builder, p: number, spec: Spec): Record<string, Int> & { _end: number } {
  const v: Record<string, Int> = {};
  for (const [key, sz, k, name, fmt, desc] of spec) {
    if (p + sz > r.len) break;
    const x = sz === 1 ? r.u8(p) : sz === 2 ? r.u16(p) : sz === 4 ? r.u32(p) : r.big(p);
    v[key] = x;
    B.add(p, sz, k, name, fmt ? fmt(x) : String(x), desc ?? '');
    p += sz;
  }
  return Object.assign(v, { _end: p });
}
