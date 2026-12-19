// The three dictionaries (signatures, byte patterns, glossary) built from the code: signatures from the
// carve table plus the matchers' fixed bytes, patterns and terms located in the real files under samples/.
// An entry gets its own page only when real sample bytes show it; otherwise it stays a row on the index.
import { MAGIC } from '../core/carve';
import { esc, H2 } from '../core/bytes';
import type { Lang, T } from '../core/i18n';
import { translator } from '../core/i18n';
import type { Model } from '../core/model';
import { FORMATS, parse } from '../formats';
import type { Format } from '../formats';
import type { Demo } from './glossary';
import { TERMS } from './glossary';
import { pathOf } from './paths';
import { PATTERNS } from './patterns';
import { loadPresets } from './presets';
import { APART, BYTES, EXTRA, LEAD, SHOWN, SIG_TERMS } from './signatures';

export type Section = 'magic' | 'pattern' | 'glossary';
export const SECTIONS: Section[] = ['magic', 'pattern', 'glossary'];

export interface Sample {
  /** Path under samples/. */
  path: string;
  key: string;
  /** Preset id when the file is a preset, not the format's own sample. */
  preset?: string;
  bytes: Uint8Array;
}

/** Bytes [o, o + n) of a sample that show an entry. */
export interface Hit {
  s: Sample;
  o: number;
  n: number;
}

export interface Usage {
  key: string;
  /** Field indexes in the format's sample model. */
  fields: number[];
}

export interface Entry {
  section: Section;
  slug: string;
  name: (t: T) => string;
  /** The bytes in hex, "89 50 4E 47 …"; '' for glossary terms. */
  code: string;
  /** Answer-first opening: what it is, with the bytes in hex. */
  lead: (t: T) => string;
  /** How to tell it from look-alikes (signatures), where it shows up (patterns) or how it works in practice (terms). */
  more?: (t: T) => string;
  keys: string[];
  terms: string[];
  hits: Hit[];
  /** Has its own page: real bytes from samples/ show it. */
  page: boolean;
  /** Signature only: where the magic sits; negative counts from the end. */
  off?: number;
  ascii?: string;
  /** Signature only: its bytes and the ones after them, [offset in the file, hex, meaning]; xx differs between files. */
  bytes?: [number, string, (t: T) => string][];
  /** Term only: replaces the generic page title. */
  title?: (t: T) => string;
  uses?: Usage[];
  demo?: Demo;
  also?: string[];
  see?: string[];
}

export interface Dict {
  magic: Entry[];
  pattern: Entry[];
  glossary: Entry[];
  get: (section: Section, slug: string) => Entry | undefined;
  /** The parsed sample in a language, cached. */
  model: (s: Sample, lang: Lang) => Model;
  /** The format's own sample. */
  sample: (key: string) => Sample;
}

const hexOf = (b: Uint8Array | string) => [...(typeof b === 'string' ? Buffer.from(b, 'latin1') : b)].map((v) => H2[v]).join(' ');
const asciiOf = (s: string) => [...s].map((c) => (c.charCodeAt(0) >= 32 && c.charCodeAt(0) < 127 ? c : '.')).join('');
/** The URL slug of a signature: its first four bytes (or fewer), lowercase hex, dash-joined. */
export const sigSlug = (magic: string) => hexOf(magic.slice(0, 4)).toLowerCase().replace(/ /g, '-');
const short = (code: string) => (code.length > 23 ? code.slice(0, 23) + ' …' : code);
const names = (keys: string[]) => keys.map((k) => FORMATS.find((f) => f.key === k)!.name).join(', ');
const where = (off: number, t: T) => (off < 0 ? t(`${-off} bytes before the end of the file`, `dosyanın sonundan ${-off} byte önce`) : off ? t(`at offset ${off} (0x${off.toString(16).toUpperCase()})`, `${off} (0x${off.toString(16).toUpperCase()}) ofsetinde`) : t('at offset 0', '0 ofsetinde'));

/** Signatures: the carve table grouped by magic, the matchers' extra byte checks after it. */
function signatures(): Omit<Entry, 'hits' | 'page'>[] {
  const grouped = new Map<string, { magic: string; off: number; keys: string[] }>();
  for (const [k, m0, o0] of MAGIC) {
    const [magic, off] = SHOWN[m0] ?? [m0, o0];
    const g = grouped.get(magic) ?? { magic, off, keys: [] };
    g.keys.push(k);
    grouped.set(magic, g);
  }
  for (const [keys, magic, off] of EXTRA) grouped.set(magic, { magic, off, keys });
  return [...grouped.values()].map(({ magic, off, keys }) => {
    const slug = sigSlug(magic);
    const code = hexOf(magic);
    const label = names(keys);
    const ascii = asciiOf(magic);
    return {
      section: 'magic' as const, slug, code, keys, off, ascii,
      name: () => label,
      lead: LEAD[slug] ?? ((t: T) => {
        const w = where(off, t);
        // an all-dots preview says nothing, so it is left out
        const q = /[^.]/.test(ascii) ? ` (“${ascii}”)` : '';
        const s = t(`${w[0]!.toUpperCase() + w.slice(1)}, the bytes ${code}${q} identify ${label} files`, `${w} ${code}${q} byte’ları ${label} dosyalarını tanımlar`);
        // a short sentence is a thin meta description; a long one would be cut at 160 characters
        const tail = t(': a reader checks these bytes before anything else in the file.', ': bir okuyucu dosyada her şeyden önce bu byte’lara bakar.');
        const short = t(', and a reader checks them first.', '; bir okuyucu önce bunlara bakar.');
        if (s.length >= 100) return s + '.';
        return s.length + tail.length <= 160 ? s + tail : s + short;
      }),
      more: APART[slug],
      bytes: BYTES[slug],
      terms: ['magic-number', ...(SIG_TERMS[slug] ?? [])],
    };
  });
}

const at = (b: Uint8Array, o: number, needle: Uint8Array) => {
  if (o < 0 || o + needle.length > b.length) return false;
  for (let i = 0; i < needle.length; i++) if (b[o + i] !== needle[i]) return false;
  return true;
};

let built: Promise<Dict> | null = null;

/** Built once per process: reads every sample and preset, parses the ones an entry shows. */
export const dictionary = () => (built ??= build());

async function build(): Promise<Dict> {
  const samples: Sample[] = [];
  for (const f of FORMATS) {
    samples.push({ path: f.sample, key: f.key, bytes: new Uint8Array(await Bun.file(`samples/${f.sample}`).arrayBuffer()) });
    for (const p of await loadPresets(f.key)) {
      const path = `${f.key}/${p.file}`;
      if (path !== f.sample) samples.push({ path, key: f.key, preset: p.id, bytes: new Uint8Array(await Bun.file(`samples/${path}`).arrayBuffer()) });
    }
  }
  const own = new Map(samples.filter((s) => !s.preset).map((s) => [s.key, s]));
  const models = new Map<string, Model>();
  const model = (s: Sample, lang: Lang) => {
    const id = s.path + '|' + lang;
    let m = models.get(id);
    if (!m) models.set(id, (m = parse(s.bytes, lang)));
    return m;
  };
  const fieldAt = (m: Model, o: number) => m.fields.find((f) => o >= f.o && o < f.o + f.n);

  // signatures: shown in the samples of the formats that share them, where the magic really is
  const magic = signatures().map((e) => {
    const needle = Buffer.from(e.code.replace(/ /g, ''), 'hex');
    const hits: Hit[] = [];
    for (const k of e.keys) {
      const s = own.get(k)!;
      const o = e.off! < 0 ? s.bytes.length + e.off! : e.off!;
      if (at(s.bytes, o, needle)) hits.push({ s, o, n: needle.length });
    }
    return { ...e, hits, page: hits.length > 0 };
  });

  // patterns: the first file (one per format) that holds the bytes, preferring an occurrence in a named field
  const pattern = PATTERNS.map((p) => {
    const hits: Hit[] = [];
    const seen = new Set<string>();
    for (const s of samples) {
      if (seen.has(s.key) || hits.length >= 3) continue;
      let first: Hit | null = null;
      let liked: Hit | null = null;
      const buf = Buffer.from(s.bytes.buffer, s.bytes.byteOffset, s.bytes.length);
      for (const h of p.hex) {
        const needle = Buffer.from(h, 'hex');
        // shortcut: the first 500 occurrences per file are looked at, plenty for padding runs in samples this small
        for (let o = buf.indexOf(needle), tries = 0; o >= 0 && tries < 500 && !liked; o = buf.indexOf(needle, o + 1), tries++) {
          const f = p.start || p.prefer ? fieldAt(model(s, 'en'), o) : undefined;
          // a byte order mark counts at the start of the file or of a text field, nowhere else
          if (p.start && !(o === 0 || (f && f.o === o && f.k === 'str'))) continue;
          first ??= { s, o, n: needle.length };
          if (!p.prefer || (f && p.prefer.test(f.name))) liked = { s, o, n: needle.length };
        }
      }
      const best = liked ?? first;
      if (best) {
        hits.push(best);
        seen.add(s.key);
      }
    }
    return {
      section: 'pattern' as const, slug: p.slug, name: p.name, code: hexOf(Buffer.from(p.hex[0]!, 'hex')), lead: p.what, more: p.where,
      keys: p.keys, terms: p.terms, hits, page: hits.length > 0,
    };
  });

  // terms: the fields of each format's sample whose names (in English) the term's uses match
  const glossary = TERMS.map((term) => {
    const uses: Usage[] = [];
    for (const f of FORMATS) {
      const rules = term.uses.filter((u) => !u.k || u.k === f.key);
      if (!rules.length) continue;
      const m = model(own.get(f.key)!, 'en');
      const fields: number[] = [];
      m.fields.forEach((x, i) => {
        const g = m.groups[x.gi]!.name;
        if (x.k !== 'gap' && rules.some((u) => (!u.f || u.f.test(x.name)) && (!u.g || u.g.test(g)) && (!u.kind || u.kind === x.k))) fields.push(i);
      });
      if (fields.length) uses.push({ key: f.key, fields });
    }
    const hits = uses.slice(0, 3).map((u) => {
      const s = own.get(u.key)!;
      const x = model(s, 'en').fields[u.fields[0]!]!;
      return { s, o: x.o, n: Math.min(x.n, 32) };
    });
    return {
      section: 'glossary' as const, slug: term.slug, name: term.name, code: '', title: term.title, lead: term.def, more: term.more,
      keys: uses.map((u) => u.key), terms: term.see ?? [], hits, page: hits.length > 0,
      uses, demo: term.demo, also: term.also, see: term.see,
    };
  });

  const all = { magic, pattern, glossary };
  return {
    ...all,
    get: (section, slug) => all[section].find((e) => e.slug === slug),
    model,
    sample: (key) => own.get(key)!,
  };
}

/** Section names, as in the navigation. */
export const sectionName = (s: Section, t: T) => ({ magic: t('Signatures', 'İmzalar'), pattern: t('Byte patterns', 'Byte desenleri'), glossary: t('Glossary', 'Sözlük') })[s];

/** An entry's page, or its row on the section index when it has no page. Relative to the site root. */
export const entryPath = (lang: Lang, e: Entry) => (e.page ? pathOf(lang, `${e.section}/${e.slug}`) : pathOf(lang, e.section) + '#' + e.slug);

/** Text for <title>; unique per entry. */
export function entryTitle(e: Entry, t: T) {
  const n = e.name(t);
  // bytes first: people search the hex they see ("50 4b 03 04"), and titles get cut at the end
  if (e.section === 'magic') return t(`${short(e.code)} file signature: ${n}`, `${short(e.code)} dosya imzası: ${n}`);
  if (e.section === 'pattern') return t(`${short(e.code)} byte pattern: ${n}`, `${short(e.code)} byte deseni: ${n}`);
  if (e.title) return e.title(t);
  return t(`What is ${n}? Binary format glossary`, `${n} nedir? İkili format sözlüğü`);
}

/** The first sentence of the lead, for meta descriptions: about 160 characters at most. */
export function firstSentence(s: string) {
  const one = /^.*?[.!?](?=\s|$)/.exec(s)?.[0] ?? s;
  return one.length <= 160 ? one : one.slice(0, 157).replace(/\s+\S*$/, '') + '…';
}

/** A meta description: search results show about 160 characters, so whole sentences when they fill 100 or more, else a cut at a word. */
export function clip(s: string) {
  if (s.length <= 160) return s;
  const whole = /^[^]{0,159}[.!?](?=\s)/.exec(s)?.[0];
  return whole && whole.length >= 100 ? whole : s.slice(0, 159).replace(/\s+\S*$/, '').replace(/[\s,;:·]+$/, '') + '…';
}

/** A few rows of a sample in hex, the entry's bytes highlighted, coloured by the kind of field they belong to. */
export function hexBlock(d: Dict, h: Hit, lang: Lang) {
  const m = d.model(h.s, lang);
  const b = h.s.bytes;
  const start = Math.floor(h.o / 16) * 16;
  const end = Math.min(b.length, Math.max(start + 32, Math.ceil((h.o + h.n) / 16) * 16 + 16), start + 64);
  let k = m.fields.findIndex((f) => start < f.o + f.n);
  let rows = '';
  for (let r = start; r < end; r += 16) {
    let a = '';
    let c = '';
    for (let i = r; i < r + 16; i++) {
      if (i >= end) {
        a += '<s></s>';
        c += '<s></s>';
        continue;
      }
      while (m.fields[k] && m.fields[k]!.o + m.fields[k]!.n <= i) k++;
      const cl = `k-${m.fields[k]?.k ?? 'gap'}${k & 1 ? ' alt' : ''}${i >= h.o && i < h.o + h.n ? ' sel' : ''}`;
      const v = b[i]!;
      a += `<i class="${cl}">${H2[v]}</i>`;
      c += `<b class="${cl}">${v > 32 && v < 127 ? esc(String.fromCharCode(v)) : v === 32 ? '&nbsp;' : '·'}</b>`;
    }
    rows += `<div class=r><span class=o>${r.toString(16).padStart(8, '0')}</span><span class=h>${a}</span><span class=a>${c}</span></div>`;
  }
  const fields = m.fields.filter((f) => f.o < end && f.o + f.n > start && f.k !== 'gap').slice(0, 8).map((f) => ({
    off: '0x' + f.o.toString(16).toUpperCase(), name: f.name, val: f.val.length > 70 ? f.val.slice(0, 69) + '…' : f.val, kind: f.k, on: f.o < h.o + h.n && f.o + f.n > h.o,
  }));
  return { rows, fields };
}

/** Where a hit's file opens in the viewer: the format page, with the preset selected. */
export const hitPath = (lang: Lang, h: Hit) => pathOf(lang, h.s.key) + (h.s.preset ? `?preset=${h.s.preset}` : '');

/** Entries a format page links to: its signatures, the patterns it holds and the terms its fields use. */
export function entriesFor(d: Dict, f: Format) {
  return {
    magic: d.magic.filter((e) => e.keys.includes(f.key)),
    pattern: d.pattern.filter((e) => e.hits.some((h) => h.s.key === f.key) || e.keys.includes(f.key)),
    glossary: d.glossary.filter((e) => e.keys.includes(f.key)),
  };
}

/** Dictionary entries a post links to in its Markdown, then the signatures of the formats it covers. */
export function entriesInPost(d: Dict, md: string, formats: string[]) {
  const out: Entry[] = [];
  for (const [, s, slug] of md.matchAll(/\b(magic|pattern|glossary)\/([a-z0-9-]+)\//g)) {
    const e = d.get(s as Section, slug!);
    if (e && !out.includes(e)) out.push(e);
  }
  for (const e of d.magic) if (e.keys.some((k) => formats.includes(k)) && !out.includes(e)) out.push(e);
  return out;
}

/** An entry as Markdown, for its llms.txt. */
/** Heading of an entry's `more` text, on its page and in its Markdown. */
export function moreTitle(e: Entry, t: T) {
  if (e.section === 'magic') return t('Telling look-alikes apart', 'Benzerlerini ayırt etmek');
  return e.section === 'glossary' ? t('In practice', 'Pratikte') : t('Where it shows up', 'Nerede görülür');
}

/** Text of an entry's byte table, on its page and in its Markdown. */
export const bytesText = (t: T) => ({
  title: t('Byte by byte', 'Byte byte'),
  note: t('Offsets count from the start of the file. xx is a byte that differs between files.', 'Ofsetler dosyanın başından sayılır. xx, dosyadan dosyaya değişen bir byte’tır.'),
  head: [t('Offset', 'Ofset'), t('Bytes (hex)', 'Byte’lar (hex)'), t('Meaning', 'Anlamı')],
});
export const bytesRows = (e: Entry, t: T) => (e.bytes ?? []).map(([o, hex, what]) => ({ off: '0x' + o.toString(16).toUpperCase(), hex, what: what(t) }));

export function entryMarkdown(d: Dict, e: Entry, lang: Lang, site: string) {
  const t = translator(lang);
  const fmt = (k: string) => FORMATS.find((f) => f.key === k)!;
  const lines = [`# ${entryTitle(e, t)}`, '', `> ${e.lead(t)}`, ''];
  if (e.code) lines.push(`- ${t('Bytes (hex)', 'Byte’lar (hex)')}: ${e.code}`);
  if (e.ascii) lines.push(`- ASCII: ${e.ascii}`);
  if (e.off !== undefined) lines.push(`- ${t('Where', 'Yeri')}: ${where(e.off, t)}`);
  if (e.also?.length) lines.push(`- ${t('Also called', 'Diğer adları')}: ${e.also.join(', ')}`);
  lines.push(`- ${t('Page', 'Sayfa')}: ${site}${entryPath(lang, e)}`);
  if (e.bytes) {
    const { title, note, head } = bytesText(t);
    lines.push('', `## ${title}`, '', note, '', `| ${head.join(' | ')} |`, '| --- | --- | --- |', ...bytesRows(e, t).map((r) => `| ${r.off} | ${r.hex} | ${r.what} |`));
  }
  if (e.more) lines.push('', `## ${moreTitle(e, t)}`, '', e.more(t));
  if (e.hits.length) {
    lines.push('', `## ${t('In real files', 'Gerçek dosyalarda')}`, '');
    for (const h of e.hits) lines.push(`- ${h.s.path} ${t('at offset', 'ofset')} 0x${h.o.toString(16).toUpperCase()}: ${hexOf(h.s.bytes.subarray(h.o, h.o + Math.min(h.n, 16)))}`);
  }
  if (e.uses?.length) {
    lines.push('', `## ${t('Formats and fields that use it', 'Kullanan formatlar ve alanlar')}`, '');
    for (const u of e.uses) lines.push(`- [${fmt(u.key).name}](${site}${pathOf(lang, u.key)}): ${usedNames(d, u, lang).join(', ')}`);
  } else if (e.keys.length) {
    lines.push('', `## ${t('Formats', 'Formatlar')}`, '', ...e.keys.map((k) => `- [${fmt(k).name}](${site}${pathOf(lang, k)})`));
  }
  return lines.join('\n') + '\n';
}

/** Distinct field names of a usage, in the page language, numbers folded: at most eight. */
export function usedNames(d: Dict, u: Usage, lang: Lang) {
  const m = d.model(d.sample(u.key), lang);
  const out = new Set<string>();
  for (const i of u.fields) {
    out.add(m.fields[i]!.name.replace(/\d+/g, 'N').replace(/N(\.N)+/g, 'N'));
    if (out.size >= 8) break;
  }
  return [...out];
}

/** What the identify tool on /pattern/ matches against, with links in the page language. */
export function identifyData(d: Dict, lang: Lang) {
  const t = translator(lang);
  return {
    sigs: d.magic.map((e) => ({ h: e.code.replace(/ /g, '').toLowerCase(), o: e.off!, n: e.name(t), p: entryPath(lang, e) })),
    pats: PATTERNS.map((p) => ({ h: p.hex, n: p.name(t), s: !!p.start, p: entryPath(lang, d.get('pattern', p.slug)!) })),
  };
}
