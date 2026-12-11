import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

/** Entries mapped one by one in each part; the rest of a part is one field. */
const MAX = 2_000;
const ENTRY = 12;
const NAME = 15;
const NAME_TEXT = 13;

/** HoMM2 file name hash: name read backwards, upper-cased, mixed into a rotating 32-bit sum. */
export function aggHash(b: Uint8Array, o: number, n: number) {
  let h = 0;
  let s = 0;
  for (let i = o + n - 1; i >= o; i--) {
    const x = b[i]!;
    const c = x >= 0x61 && x <= 0x7a ? x - 32 : x;
    h = ((h << 5) + (h >>> 25)) >>> 0;
    s = (s + c) >>> 0;
    h = (h + s + c) >>> 0;
  }
  return h;
}

/** Length of the NUL-ended name at `o`, or -1 when it is empty, not printable ASCII or not ended within 13 bytes. */
function nameLen(b: Uint8Array, o: number) {
  for (let i = 0; i < NAME_TEXT; i++) {
    const c = b[o + i]!;
    if (c === 0) return i || -1;
    if (c < 0x21 || c > 0x7e) return -1;
  }
  return -1;
}

const layout = (b: Uint8Array) => {
  const n = b.length >= 2 ? b[0]! | (b[1]! << 8) : 0;
  return { n, tEnd: 2 + ENTRY * n, nStart: b.length - NAME * n };
};

/**
 * AGG has no magic, so the whole layout must agree: a non-zero count whose 12-byte table and 15-byte
 * name block fit, files in ascending order inside the data area, printable 8.3 names, and the first
 * entry's hash equal to the hash of the first name.
 */
export function aggMatch(b: Uint8Array) {
  const { n, tEnd, nStart } = layout(b);
  if (!n || tEnd > nStart) return false;
  const r = reader(b, true);
  let prev = tEnd;
  for (let i = 0; i < n; i++) {
    const [off, size] = [r.u32(6 + i * ENTRY), r.u32(10 + i * ENTRY)];
    if (off < prev || off + size > nStart || nameLen(b, nStart + i * NAME) < 0) return false;
    prev = off + size;
  }
  return r.u32(2) === aggHash(b, nStart, nameLen(b, nStart));
}

export function agg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const { n, tEnd, nStart } = layout(b);

  B.group(t('Header', 'Başlık'));
  if (b.length < 2) return B.short(b.length);
  B.add(0, 2, 'len', t('File count', 'Dosya sayısı'), t(`${n} files`, `${n} dosya`), t('Number of files in the archive: the table, the data and the name block each hold this many entries.', 'Arşivdeki dosya sayısı: tablo, veri ve ad bloğu bu kadar girdi taşır.'));

  const seen = Math.min(n, Math.floor((b.length - 2) / ENTRY));
  const files = Array.from({ length: seen }, (_, i) => ({ i, hash: r.u32(2 + i * ENTRY), off: r.u32(6 + i * ENTRY), size: r.u32(10 + i * ENTRY) }));
  // the name block is at the end only when the file is whole: trust it when the files fit before it or every name reads
  const named =
    seen === n && tEnd <= nStart && (files.every((f) => f.off >= tEnd && f.off + f.size <= nStart) || files.every((f) => nameLen(b, nStart + f.i * NAME) > 0));
  const end = named ? nStart : b.length;
  const nameOf = (i: number) => (named ? r.str(nStart + i * NAME, Math.max(0, nameLen(b, nStart + i * NAME))) : '');
  if (!named) B.short(b.length);

  if (n) {
    B.group(t('File table', 'Dosya tablosu'));
    for (const f of files.slice(0, MAX)) {
      const o = 2 + f.i * ENTRY;
      const name = nameOf(f.i);
      const want = name ? aggHash(b, nStart + f.i * NAME, name.length) : f.hash;
      B.add(o, 4, 'chk', t('Name hash', 'Ad özeti'), !name ? hx(f.hash) : want === f.hash ? t(`${hx(f.hash)} · matches ${name}`, `${hx(f.hash)} · ${name} ile eşleşiyor`) : t(`${hx(f.hash)} · expected ${hx(want)} for ${name}`, `${hx(f.hash)} · ${name} için beklenen ${hx(want)}`), t('32-bit hash of the file name: read from the last character to the first, upper-cased, each step rotates the hash left by 5 and adds a running character sum plus the character. Readers such as fheroes2 recompute it from the name and reject the archive when it does not match.', 'Dosya adının 32 bitlik özeti: son karakterden ilkine okunur, büyük harfe çevrilir; her adımda özet 5 bit sola döndürülür ve karakterlerin birikimli toplamı ile karakterin kendisi eklenir. fheroes2 gibi okuyucular onu addan yeniden hesaplar ve tutmazsa arşivi reddeder.'));
      if (want !== f.hash) B.bad();
      B.add(o + 4, 4, 'len', t('Offset', 'Ofset'), hx(f.off), t('Where the file’s bytes start, from the start of the archive.', 'Dosyanın byte’larının arşivin başından itibaren başladığı yer.'));
      if (f.off < tEnd || f.off > end) B.bad(f.off > b.length);
      B.add(o + 8, 4, 'len', t('Size', 'Boyut'), by(f.size), t('Length of the file; files are stored uncompressed.', 'Dosyanın uzunluğu; dosyalar sıkıştırmasız saklanır.'));
      if (f.off + f.size > end) B.bad(f.off + f.size > b.length);
    }
    const tableCut = Math.min(tEnd, b.length);
    const rest = 2 + Math.min(seen, MAX) * ENTRY;
    if (rest < tableCut) B.add(rest, tableCut - rest, 'len', t('More table entries', 'Diğer tablo girdileri'), by(tableCut - rest), t(`Only the first ${MAX} entries are mapped one by one.`, `Yalnızca ilk ${MAX} girdi tek tek gösterilir.`));
  }

  if (tEnd < end) {
    B.group(t('File data', 'Dosya verisi'));
    const inside = files.filter((f) => f.size && f.off >= tEnd && f.off < end).sort((a, c) => a.off - c.off);
    let p = tEnd;
    const unused = (z: number) => z > p && B.add(p, z - p, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(z - p), t('Bytes between files that no table entry points to.', 'Hiçbir tablo girdisinin göstermediği, dosyalar arasındaki byte’lar.'));
    for (const f of inside.slice(0, MAX)) {
      if (f.off < p) continue;
      unused(f.off);
      p = B.add(f.off, Math.min(f.size, end - f.off), 'dat', nameOf(f.i) || t(`File ${f.i + 1}`, `Dosya ${f.i + 1}`), by(f.size), t('The file’s bytes, stored as they are, with no compression or header.', 'Dosyanın byte’ları; sıkıştırma ya da başlık olmadan olduğu gibi saklanır.'));
    }
    if (inside.length > MAX && p < end) B.add(p, end - p, 'dat', t('More file data', 'Diğer dosya verisi'), by(end - p), t(`Only the first ${MAX} files are mapped one by one.`, `Yalnızca ilk ${MAX} dosya tek tek gösterilir.`));
    else unused(end);
  }

  if (named) {
    B.group(t('Name table', 'Ad tablosu'));
    for (let i = 0; i < Math.min(n, MAX); i++) {
      const o = nStart + i * NAME;
      B.add(o, NAME_TEXT, 'str', t('File name', 'Dosya adı'), nameOf(i), t('DOS 8.3 name ended by a zero byte, in the same order as the file table.', 'Sıfır byte ile biten DOS 8.3 adı; dosya tablosuyla aynı sırada.'));
      B.add(o + NAME_TEXT, 2, 'hdr', t('Unknown', 'Bilinmiyor'), hx(r.u16(o + NAME_TEXT)), t('Two bytes after each name; their meaning is not documented and readers skip them as padding.', 'Her addan sonraki iki byte; anlamı belgelenmemiştir ve okuyucular bunları dolgu sayıp atlar.'));
    }
    const rest = nStart + Math.min(n, MAX) * NAME;
    if (rest < b.length) B.add(rest, b.length - rest, 'str', t('More names', 'Diğer adlar'), by(b.length - rest), t(`Only the first ${MAX} names are mapped one by one.`, `Yalnızca ilk ${MAX} ad tek tek gösterilir.`));
  }
}
