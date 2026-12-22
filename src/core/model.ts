import type { Int, Reader } from './bytes';
import type { T } from './i18n';
import type { Raster } from './raster';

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

/** One named part of a flags field: bit `at` (0 = least significant bit of the field's integer) and `w` bits up. */
export interface Bit {
  at: number;
  /** Width in bits; 1 when absent. */
  w?: number;
  name: string;
  desc?: string;
  /** Names of the part's values, for multi-bit parts. */
  vals?: Record<number, string>;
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
  /** The size the parser declared, when the file ends inside the field and it was clipped to n. */
  cut?: number;
  /** The parser found this value wrong: a checksum that does not match, a size or offset out of bounds; 'eof' when it points past the end of the file, 'warn' when readers accept the file all the same, 'error' when they refuse it whatever the field's kind. */
  bad?: 'eof' | 'value' | 'warn' | 'error';
  /** The field is a flags integer; these name its bits. */
  bits?: Bit[];
  /** Byte order of a multi-byte flags integer: true for little-endian. */
  le?: boolean;
  /** Bytes past the end of the format (appended data): mapped so they show, but no part of the format points to them. */
  tail?: true;
}

export interface Hashes {
  sha256: string;
  sha1: string;
  md5: string;
  crc32: string;
}

/** Every byte of the file belongs to exactly one field; fields are sorted and contiguous. */
/** What the bytes reveal about how the file was made, with the bytes that prove it. */
export interface Trait {
  kind: 'compiler' | 'linker' | 'language' | 'packer' | 'installer' | 'signature' | 'embedded' | 'overlay' | 'debug';
  name: string;
  /** Version or other specifics, shown after the name. */
  detail?: string;
  /** Why this is concluded, in the reader's language. */
  why: string;
  /** Caveats several findings share; the panel says each once, in one note under the list. */
  notes?: string[];
  /** Evidence: the byte range that proves it. */
  o: number;
  n: number;
}

/** One move of a reader through the file, in the order the parser makes it: the bytes it looks at and what it does with them. */
export interface Step {
  o: number;
  n: number;
  say: string;
}

export interface Model {
  fmt: string;
  err: string;
  /** No parser knows this format: the bytes are shown unmapped. */
  raw?: true;
  /** Lowercase hex digests of the whole file as opened; only where the WASM core ran. */
  hashes?: Hashes;
  /** What the shown bytes are when they are not the file as opened (a decompressed payload). */
  note?: string;
  /** Offset where the file ends although the format needs more (e.g. a missing end record). */
  short?: number;
  /** The end at `short` only may be a cut: common writers leave the end record out and readers accept that. */
  soft?: true;
  /** The field cap or a parser's own cap was reached; the rest of the file is unmapped on purpose, and `err` says so. */
  full?: boolean;
  /** Toolchain, packer, signature and embedded-file findings, each pointing at its evidence. */
  traits?: Trait[];
  /** The search for embedded files stopped at its work cap: `done` of the `total` bytes it would search were searched. */
  scan?: { done: number; total: number };
  /** The read-order tour: how a reader walks this file, step by step; only formats that record it. */
  tour?: Step[];
  /** Layout of an uncompressed image, so the viewer can draw it and link each pixel to its bytes. */
  raster?: Raster;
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
  cut?: number;
  bad?: Field['bad'];
  bits?: Bit[];
  le?: boolean;
  tail?: true;
}

/** Fields kept per file. Past this, the rest of the file shows as unmapped, so huge files stay responsive. */
export const MAX_FIELDS = 200_000;

export interface Builder {
  /** Translator for names, values and descriptions. */
  t: T;
  group(name: string): void;
  add(o: number, n: number, k: Kind, name: string, val?: unknown, desc?: string): number;
  /** Marks the field added last as wrong (failed checksum, size or offset out of bounds); `eof` when it reaches past the file end, `warn` when readers accept the file all the same, `error` when they refuse it. */
  bad(how?: boolean | 'warn' | 'error'): void;
  /** Names the bits of the field added last, a flags integer stored little-endian (`le`) or big-endian. */
  bits(spec: Bit[], le?: boolean): void;
  /** Marks the field added last as bytes past the end of the format (appended data); findings read it as the overlay. */
  trailing(): void;
  /** The file ends at `o` but the format needs more there, e.g. its end record is missing; `soft` when readers accept the file without it. */
  short(o: number, soft?: boolean): void;
  /** The parser stopped at its own cap on purpose; `say` tells what is shown. What it leaves unmapped is then not reported as a fault. */
  partial(say: string): void;
  /** Records a finding about how the file was made; the evidence range must hold the proof. */
  trait(t: Trait): void;
  /** Records the reader's next move for the read-order tour: it looks at bytes [o, o + n) and does what `say` tells. */
  step(o: number, n: number, say: string): void;
  /** Only where the file ends is asked for, by the search for embedded files: a check that has to unpack much data is left out. */
  quick?: boolean;
  /** Describes the image's uncompressed pixels; builders that shift offsets (an embedded image) leave it out. */
  raster?(r: Raster): void;
}

/** A byte count for tour sentences: “1 byte”, “1,234 bytes”; Turkish keeps the singular. */
export const size = (t: T, n: number) => t(n === 1 ? '1 byte' : `${n.toLocaleString('en')} bytes`, `${n.toLocaleString('tr')} byte`);

/** Steps kept per file: the tour shows how a format is read, not every record of a long file. */
export const MAX_STEPS = 40;

export function builder(t: T) {
  const drafts: Draft[] = [];
  let cur = { name: '' };
  let full = false;
  let short: number | undefined;
  let soft = false;
  let partial = '';
  const traits: Trait[] = [];
  const tour: Step[] = [];
  let raster: Raster | undefined;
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
    bad(how = false) {
      const d = drafts[drafts.length - 1];
      if (d && !full) d.bad = typeof how === 'string' ? how : how ? 'eof' : 'value';
    },
    bits(spec, le = true) {
      const d = drafts[drafts.length - 1];
      if (!d || full) return;
      d.bits = spec;
      if (d.n > 1) d.le = le;
    },
    trailing() {
      const d = drafts[drafts.length - 1];
      if (d && !full) d.tail = true;
    },
    short(o, maybe = false) {
      // a certain cut found after a possible one replaces it
      if (short !== undefined && (maybe || !soft)) return;
      short = o;
      soft = maybe;
    },
    partial(say) {
      partial ||= say;
    },
    trait(x) {
      if (traits.length < 64 && !traits.some((y) => y.kind === x.kind && y.name === x.name && y.o === x.o)) traits.push(x);
    },
    step(o, n, say) {
      if (tour.length < MAX_STEPS) tour.push({ o, n, say });
    },
    raster(x) {
      raster = x;
    },
  };
  /** Sorts fields, drops overlaps (earliest offset wins) and fills holes with gap fields. */
  function done(b: Uint8Array): Pick<Model, 'fields' | 'groups' | 'short' | 'soft' | 'traits' | 'tour' | 'raster'> & { full: boolean; partial: string } {
    const sorted = drafts
      .filter((x) => x.n > 0 && x.o >= 0 && x.o < b.length)
      .map((x) => (x.o + x.n > b.length ? { ...x, n: b.length - x.o, cut: x.n } : x))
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
      const f: Field = { o: x.o, n: x.n, k: x.k, name: x.name, val: x.val, desc: x.desc, gi };
      if (x.cut) f.cut = x.cut;
      if (x.bad) f.bad = x.bad;
      if (x.bits) f.bits = x.bits;
      if (x.le !== undefined) f.le = x.le;
      if (x.tail) f.tail = true;
      return f;
    });
    // a step past the end (a pointer into nothing) is kept, clipped to the file, only when it still names bytes
    const steps = tour.filter((x) => x.o >= 0 && x.o < b.length).map((x) => ({ ...x, n: Math.max(1, Math.min(x.n, b.length - x.o)) }));
    return { fields, groups, full: full || !!partial, partial, short, ...(soft ? { soft: true as const } : {}), ...(traits.length ? { traits: traits.filter((x) => x.o >= 0 && x.o < b.length) } : {}), ...(steps.length ? { tour: steps } : {}), ...(raster && raster.w > 0 && raster.h > 0 && raster.o < b.length ? { raster } : {}) };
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
