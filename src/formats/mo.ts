import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq } from '../core/model';
import type { Spec } from '../core/model';

/** Table entries and hash slots mapped one by one; the rest of a longer table is one field. */
const MAX_ROWS = 20_000;
const HDR = 28;

/** Byte order from the magic: true for little-endian, undefined when it is not an MO file. */
const order = (b: Uint8Array) => (b.length < 4 ? undefined : b[0] === 0xde && b[1] === 0x12 && b[2] === 0x04 && b[3] === 0x95 ? true : b[0] === 0x95 && b[1] === 0x04 && b[2] === 0x12 && b[3] === 0xde ? false : undefined);

/** The magic in either byte order, major revision 0 or 1, and both tables after the 28-byte header. */
export function moMatch(b: Uint8Array) {
  const le = order(b);
  if (le === undefined || b.length < HDR) return false;
  const r = reader(b, le);
  return r.u32(4) >>> 16 <= 1 && r.u32(12) >= HDR && r.u32(16) >= HDR;
}

export function mo(b: Uint8Array, B: Builder) {
  const { t } = B;
  const le = order(b) ?? true;
  const r = reader(b, le);
  const spans: [number, number][] = [];
  const add = (...a: Parameters<Builder['add']>) => (spans.push([a[0], a[0] + a[1]]), B.add(...a));
  /** Decoder for the charset the PO header names (the translation of the empty msgid, which sorts first); UTF-8 when it is absent or unknown. */
  const td = (() => {
    try {
      if (!r.u32(8) || r.u32(r.u32(12))) return new TextDecoder();
      const tr = r.u32(16);
      return new TextDecoder(/charset=([\w.:-]+)/i.exec(r.str(r.u32(tr + 4), Math.min(r.u32(tr), 4096)))?.[1]);
    } catch {
      return new TextDecoder();
    }
  })();
  const dec = (o: number, n: number) => td.decode(b.subarray(o, Math.min(o + n, o + 256, b.length)));
  /** Text of a string (its first 256 bytes) as its NUL-separated parts (msgid and msgid_plural, or each plural translation). */
  const parts = (o: number, n: number) => dec(o, n).split('\0').map((s) => `"${s}"`);

  B.group(t('Header', 'Başlık'));
  const spec: Spec = [
    ['magic', 4, 'sig', t('Magic', 'Sihirli sayı'), (x) => `${hx(x)} (${le ? 'little-endian' : 'big-endian'})`, t('0x950412DE in the byte order of the machine that wrote the file: DE 12 04 95 is little-endian, 95 04 12 DE big-endian. Every number after it uses the same order.', 'Dosyayı yazan makinenin byte sırasıyla 0x950412DE: DE 12 04 95 little-endian, 95 04 12 DE big-endian’dır. Sonraki her sayı aynı sırayı kullanır.')],
    ['rev', 4, 'hdr', t('Revision', 'Revizyon'), (x) => `${Number(x) >>> 16}.${Number(x) & 0xffff}`, t('Major and minor revision. Major 0 or 1 is readable; minor 1 adds system-dependent strings after the 28-byte header.', 'Ana ve alt revizyon. Ana 0 ya da 1 okunabilir; alt 1, 28 byte’lık başlıktan sonra sisteme bağlı dizeler ekler.')],
    ['n', 4, 'len', t('String count', 'Dize sayısı'), (x) => t(`${x} strings`, `${x} dize`), t('Number of msgid and msgstr pairs, the PO header included.', 'PO başlığı dahil msgid ve msgstr çiftlerinin sayısı.')],
    ['orig', 4, 'len', t('Original table offset', 'Özgün tablo ofseti'), (x) => hx(x), t('Where the (length, offset) pairs of the original strings start; the table is sorted by msgid.', 'Özgün dizelerin (uzunluk, ofset) çiftlerinin başladığı yer; tablo msgid’ye göre sıralıdır.')],
    ['trans', 4, 'len', t('Translation table offset', 'Çeviri tablosu ofseti'), (x) => hx(x), t('Where the (length, offset) pairs of the translations start, in the same order as the originals.', 'Çevirilerin (uzunluk, ofset) çiftlerinin başladığı yer; özgün dizelerle aynı sırada.')],
    ['hsize', 4, 'len', t('Hash table size', 'Hash tablosu boyutu'), (x) => t(`${x} slots`, `${x} yuva`), t('Number of 32-bit slots; 0 means no hash table and readers search the sorted table.', '32 bitlik yuva sayısı; 0 hash tablosu olmadığı, okuyucuların sıralı tabloda arayacağı anlamına gelir.')],
    ['hoff', 4, 'len', t('Hash table offset', 'Hash tablosu ofseti'), (x) => hx(x)],
  ];
  // one field at a time, so an offset past the end of the file can be marked on its own field
  const h = { _end: 0 } as ReturnType<typeof seq>;
  for (const f of spec) {
    Object.assign(h, seq(r, B, h._end, [f]));
    const x = Number(h[f[0]] ?? 0);
    if (h[f[0]] !== undefined && (f[0] === 'orig' || f[0] === 'trans' || (f[0] === 'hoff' && Number(h.hsize))) && x >= b.length) B.bad(true);
  }
  spans.push([0, h._end]);
  if (h._end < HDR) return B.short(b.length);
  if (Number(h.rev) & 0xffff && b.length >= 48) {
    seq(r, B, HDR, [
      ['segs', 4, 'len', t('System-dependent segments', 'Sisteme bağlı segmentler'), (x) => String(x), t('Number of segments that system-dependent strings are built from, such as <PRIu64>.', '<PRIu64> gibi sisteme bağlı dizelerin kurulduğu segment sayısı.')],
      ['segoff', 4, 'len', t('Segments offset', 'Segment ofseti'), (x) => hx(x)],
      ['sdn', 4, 'len', t('System-dependent strings', 'Sisteme bağlı dizeler'), (x) => String(x)],
      ['sdorig', 4, 'len', t('System-dependent original table offset', 'Sisteme bağlı özgün tablo ofseti'), (x) => hx(x)],
      ['sdtrans', 4, 'len', t('System-dependent translation table offset', 'Sisteme bağlı çeviri tablosu ofseti'), (x) => hx(x)],
    ]);
    spans.push([HDR, 48]);
  }

  const n = Number(h.n);
  /** Reads one (length, offset) table, mapping each entry; returns the entries that fit in the file. */
  const table = (at: number, orig: boolean) => {
    const rows: { len: number; off: number }[] = [];
    if (at >= b.length) return rows;
    const fit = Math.min(n, Math.floor((b.length - at) / 8));
    if (fit < n) B.short(b.length);
    const label = orig ? t('Original', 'Özgün') : t('Translation', 'Çeviri');
    for (let i = 0; i < fit; i++) {
      const p = at + i * 8;
      const len = r.u32(p);
      const off = r.u32(p + 4);
      rows.push({ len, off });
      if (i >= MAX_ROWS) continue;
      add(p, 4, 'len', `${label} ${i} ${t('length', 'uzunluğu')}`, by(len), t('Length of the string without its closing NUL byte.', 'Sondaki NUL byte’ı olmadan dizenin uzunluğu.'));
      add(p + 4, 4, 'len', `${label} ${i} ${t('offset', 'ofseti')}`, off < b.length ? `${hx(off)} · ${parts(off, len).join(orig ? t(' | plural ', ' | çoğul ') : ' | ')}` : hx(off), t('Where the string starts, from the start of the file.', 'Dizenin dosya başından itibaren başladığı yer.'));
      if (off + len + 1 > b.length) B.bad(true);
    }
    if (fit > MAX_ROWS) add(at + MAX_ROWS * 8, (fit - MAX_ROWS) * 8, 'len', t('More entries', 'Diğer girdiler'), t(`${fit - MAX_ROWS} entries`, `${fit - MAX_ROWS} girdi`), t(`Only the first ${MAX_ROWS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} girdi tek tek gösterilir.`));
    return rows;
  };
  B.group(t('Original strings table', 'Özgün dizeler tablosu'));
  const origs = table(Number(h.orig), true);
  B.group(t('Translations table', 'Çeviriler tablosu'));
  const trans = table(Number(h.trans), false);

  const hsize = Number(h.hsize);
  const hoff = Number(h.hoff);
  if (hsize && hoff < b.length) {
    B.group(t('Hash table', 'Hash tablosu'));
    const fit = Math.min(hsize, Math.floor((b.length - hoff) / 4));
    if (fit < hsize) B.short(b.length);
    for (let i = 0; i < Math.min(fit, MAX_ROWS); i++) {
      const x = r.u32(hoff + i * 4);
      const o = origs[x - 1];
      add(hoff + i * 4, 4, 'dat', `${t('Hash slot', 'Hash yuvası')} ${i}`, x === 0 ? t('empty', 'boş') : o && o.off < b.length ? `${t('string', 'dize')} ${x - 1} · ${parts(o.off, o.len)[0]}` : `${t('string', 'dize')} ${x - 1}`, t('0 for an empty slot, else the index of the string plus 1. The slot comes from the hashpjw hash of the msgid; collisions step by 1 + hash % (size − 2).', 'Boş yuva için 0, değilse dizenin indeksi artı 1. Yuva msgid’nin hashpjw değerinden gelir; çakışmada 1 + hash % (boyut − 2) adım atılır.'));
      if (x > n) B.bad();
    }
    if (fit > MAX_ROWS) add(hoff + MAX_ROWS * 4, (fit - MAX_ROWS) * 4, 'dat', t('More hash slots', 'Diğer hash yuvaları'), t(`${fit - MAX_ROWS} slots`, `${fit - MAX_ROWS} yuva`));
  }

  /** Maps one string with its closing NUL; false when it starts past the end of the file. */
  const str = (s: { len: number; off: number }, name: string, val: string, desc: string) => {
    if (s.off >= b.length) return;
    add(s.off, s.len + 1, 'str', name, val, desc);
    if (s.off + s.len >= b.length) B.short(b.length);
    else if (b[s.off + s.len] !== 0) B.bad();
  };
  B.group(t('Original strings', 'Özgün dizeler'));
  origs.forEach((s, i) => i < MAX_ROWS && str(s, `${t('Original', 'Özgün')} ${i}`, parts(s.off, s.len).join(t(' | plural ', ' | çoğul ')), t('The msgid, the text in the source language. A plural entry holds the singular, a NUL byte and the plural (msgid_plural).', 'msgid, kaynak dildeki metin. Çoğul bir girdi tekili, bir NUL byte’ı ve çoğulu (msgid_plural) taşır.')));
  // the translation of the empty msgid is the PO header: one "Name: value" line per field
  const head = origs.findIndex((s) => s.len === 0);
  const hd = trans[head];
  if (hd && hd.off < b.length) {
    B.group(t('PO header', 'PO başlığı'));
    const end = Math.min(hd.off + hd.len, b.length);
    let p = hd.off;
    while (p < end) {
      let e = p;
      while (e < end && b[e] !== 0x0a) e++;
      const line = dec(p, e - p);
      const c = line.indexOf(':');
      add(p, e + 1 - p, 'str', c > 0 ? line.slice(0, c) : t('PO header line', 'PO başlık satırı'), c > 0 ? line.slice(c + 1).trim() : line, t('A line of the PO header, the translation of the empty msgid: catalog metadata such as the charset and the plural rule.', 'Boş msgid’nin çevirisi olan PO başlığının bir satırı: karakter kümesi ve çoğul kuralı gibi katalog meta verisi.'));
      p = e + 1;
    }
    if (p === end && p < b.length && b[p] === 0) add(p, 1, 'str', t('PO header end', 'PO başlığı sonu'), 'NUL');
  }
  B.group(t('Translations', 'Çeviriler'));
  trans.forEach((s, i) => i !== head && i < MAX_ROWS && str(s, `${t('Translation', 'Çeviri')} ${i}`, parts(s.off, s.len).join(' | '), t('The msgstr. With plural forms it holds each form, separated by NUL bytes, in the order the Plural-Forms rule numbers them.', 'msgstr. Çoğul biçimlerde her biçimi, Plural-Forms kuralının numaraladığı sırayla NUL byte’larıyla ayrılmış olarak taşır.')));

  // bytes no table points to: padding between strings, system-dependent data, or data after the catalog
  spans.sort((a, c) => a[0] - c[0]);
  let p = 0;
  B.group(t('Unreferenced bytes', 'Başvurulmayan byte’lar'));
  for (const [o, z] of spans) {
    if (o > p && o < b.length) B.add(p, o - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(o - p), t('Bytes between the mapped parts that no table points to: padding or system-dependent string data.', 'Gösterilen kısımlar arasında hiçbir tablonun işaret etmediği byte’lar: dolgu ya da sisteme bağlı dize verisi.'));
    p = Math.max(p, z);
  }
  if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last string; no part of the catalog points to them.', 'Son dizeden sonraki byte’lar; kataloğun hiçbir kısmı onlara işaret etmez.'));
    B.trailing();
  }
}
