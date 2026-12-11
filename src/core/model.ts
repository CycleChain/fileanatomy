import type { Int, Reader } from './bytes';
import type { T } from './i18n';

/** Colour class of a field; the viewer gives each kind its own hue. */
export type Kind = 'sig' | 'hdr' | 'len' | 'dat' | 'chk' | 'str' | 'gap';

export const KIND_ORDER: Kind[] = ['sig', 'hdr', 'len', 'dat', 'chk', 'str'];

export const kindLabel = (k: Kind, t: T) =>
  ({
    sig: t('Signature (magic)', 'İmza (magic)'),
    hdr: t('Header field', 'Başlık alanı'),
    len: t('Size / offset', 'Boyut / ofset'),
    dat: t('Data', 'Veri'),
    chk: t('Checksum', 'Sağlama'),
    str: t('Text', 'Metin'),
    gap: t('Unmapped', 'Tanımsız'),
  })[k];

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

export interface Hashes {
  sha256: string;
  sha1: string;
  md5: string;
  crc32: string;
}

/** Every byte of the file belongs to exactly one field; fields are sorted and contiguous. */
export interface Model {
  fmt: string;
  err: string;
  /** No parser knows this format: the bytes are shown unmapped. */
  raw?: true;
  /** Lowercase hex digests of the whole file as opened; only where the WASM core ran. */
  hashes?: Hashes;
  /** What the shown bytes are when they are not the file as opened (a decompressed payload). */
  note?: string;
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

/** Fields kept per file. Past this, the rest of the file shows as unmapped, so huge files stay responsive. */
export const MAX_FIELDS = 200_000;

export interface Builder {
  /** Translator for names, values and descriptions. */
  t: T;
  group(name: string): void;
  add(o: number, n: number, k: Kind, name: string, val?: unknown, desc?: string): number;
}

export function builder(t: T) {
  const drafts: Draft[] = [];
  let cur = { name: '' };
  let full = false;
  const api: Builder = {
    t,
    group(name) {
      cur = { name };
    },
    add(o, n, k, name, val = '', desc = '') {
      if (drafts.length >= MAX_FIELDS) {
        full = true;
        return o + n;
      }
      let v = String(val);
      if (v.length > 160) v = v.slice(0, 160) + '…';
      drafts.push({ o, n, k, name, val: v, desc, g: cur });
      return o + n;
    },
  };
  /** Sorts fields, drops overlaps (earliest offset wins) and fills holes with gap fields. */
  function done(b: Uint8Array): Pick<Model, 'fields' | 'groups'> & { full: boolean } {
    const sorted = drafts
      .filter((x) => x.n > 0 && x.o >= 0 && x.o < b.length)
      .map((x) => ({ ...x, n: Math.min(x.n, b.length - x.o) }))
      .sort((a, c) => a.o - c.o);
    const gapName = t('Unmapped region', 'Tanımsız bölge');
    const gapDesc = t(
      'Bytes the parser did not assign to any field: alignment padding, unknown structure or an unsupported part.',
      'Ayrıştırıcının hiçbir alana bağlamadığı byte’lar: hizalama dolgusu, bilinmeyen yapı ya da desteklenmeyen kısım.',
    );
    const gap = (o: number, z: number): Draft => ({ o, n: z - o, k: 'gap', name: gapName, val: z - o + ' byte', desc: gapDesc, g: { name: gapName } });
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
    return { fields, groups, full };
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
