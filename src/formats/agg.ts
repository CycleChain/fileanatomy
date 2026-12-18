import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size } from '../core/model';
import { nums } from './bmp';

/** Entries mapped one by one in each part; the rest of a part is one field. */
const MAX = 2_000;
const ENTRY = 12;
const NAME = 15;
const NAME_TEXT = 13;
/** Entries the read-order tour checks one by one; the rest are checked the same way in one step. */
const TOUR = 4;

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
  walk(b, B);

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

/** The read-order tour: fheroes2's AGGFile::open (count, table, name block, hash per entry), then a lookup of the first file. */
function walk(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const num = nums(t);
  const len = b.length;
  if (len < 2) return B.step(0, len, t(`The file is only ${size(t, len)} long: the 16-bit file count does not fit.`, `Dosya yalnızca ${size(t, len)}: 16 bitlik dosya sayısı sığmıyor.`));
  const { n, tEnd, nStart } = layout(b);
  const read = t(`Read the 16-bit file count at the start: ${num(n)}.`, `Baştaki 16 bitlik dosya sayısını oku: ${num(n)}.`);
  if (!n) return B.step(0, 2, read + t(' There is no table and no name: the archive holds no file.', ' Tablo da ad da yok: arşivde dosya bulunmaz.'));
  const need = n * (ENTRY + NAME);
  const sum = `${num(n)} × 12 = ${num(ENTRY * n)}`;
  const names = `${num(n)} × 15 = ${num(NAME * n)}`;
  if (need >= len) return B.step(0, 2, read + t(` The table needs ${sum} bytes and the names ${names}; together ${num(need)}, not less than the file’s ${size(t, len)}, so fheroes2 rejects the archive.`, ` Tablo ${sum} byte, adlar ${names} byte ister; toplam ${num(need)}, dosyanın ${size(t, len)} boyutundan az değil, bu yüzden fheroes2 arşivi reddeder.`));
  B.step(0, 2, read + t(` The table takes ${sum} bytes and the names ${names}; together ${num(need)}, less than the file’s ${size(t, len)}, so the size check passes.`, ` Tablo ${sum} byte, adlar ${names} byte tutar; toplam ${num(need)}, dosyanın ${size(t, len)} boyutundan az, yani boyut denetiminden geçer.`));
  B.step(2, ENTRY * n, t(`Read the file table of ${size(t, ENTRY * n)} from 0x2 to ${hx(tEnd)}: one 12-byte entry per file, each a name hash, an offset and a size.`, `0x2 ile ${hx(tEnd)} arasındaki ${num(ENTRY * n)} byte’lık dosya tablosunu oku: her dosya için 12 byte’lık bir girdi; her girdide ad özeti, ofset ve boyut var.`));
  B.step(nStart, NAME * n, t(`Seek to ${num(len)} − ${num(NAME * n)} = ${hx(nStart)}, the last ${size(t, NAME * n)} of the file, and read the name block: one 15-byte slot per file, in table order.`, `Dosyanın son ${num(NAME * n)} byte’ına, ${num(len)} − ${num(NAME * n)} = ${hx(nStart)} konumuna git ve ad bloğunu oku: tablo sırasıyla her dosya için 15 byte’lık bir yer.`) + (tEnd > nStart ? t(` The size check leaves out the 2 count bytes, so the names share the table’s last ${size(t, tEnd - nStart)}.`, ` Boyut denetimi 2 byte’lık sayıyı hesaba katmaz; bu yüzden adlar tablonun son ${num(tEnd - nStart)} byte’ıyla çakışır.`) : ''));

  const seen = new Map<string, number>();
  const nameOf: string[] = [];
  // entries past TOUR are summed up in one step before the tour stops at one of them
  const upTo = (i: number) => i > TOUR && B.step(TOUR * ENTRY + 2, (i - TOUR) * ENTRY, i === TOUR + 1 ? t(`Check entry ${num(i)} the same way: its hash matches its name.`, `${num(i)}. girdiyi aynı şekilde denetle: özeti adıyla eşleşiyor.`) : t(`Check entries ${num(TOUR + 1)} to ${num(i)} the same way: their hashes match their names.`, `${num(TOUR + 1)}. ile ${num(i)}. girdileri aynı şekilde denetle: özetleri adlarıyla eşleşiyor.`));
  for (let i = 0; i < n; i++) {
    const no = nStart + i * NAME;
    const e = 2 + i * ENTRY;
    const k = nameLen(b, no);
    if (k < 0) {
      upTo(i);
      return B.step(no, NAME_TEXT, t(`The 13 bytes of name ${num(i + 1)} at ${hx(no)} hold no printable, zero-ended 8.3 name, so entry ${num(i + 1)} has no usable name: the archive is damaged.`, `${hx(no)} konumundaki ${num(i + 1)}. adın 13 byte’ı yazdırılabilir, sıfırla biten bir 8.3 adı taşımıyor; ${num(i + 1)}. girdinin kullanılabilir adı yok: arşiv bozuk.`));
    }
    const name = r.str(no, k);
    nameOf.push(name);
    const want = aggHash(b, no, k);
    const got = r.u32(e);
    const ok = want === got;
    const verdict = ok ? t('they match.', 'eşleşiyorlar.') : t('they differ, so fheroes2 rejects the whole archive as corrupted.', 'farklılar, bu yüzden fheroes2 arşivin tamamını bozuk sayıp reddeder.');
    const twin = seen.get(name);
    const repeat = () => B.step(no, NAME_TEXT, t(`Name ${num(i + 1)} at ${hx(no)}, ${name}, repeats name ${num(twin! + 1)}: fheroes2 stores one file per name, so it can never reach the count and rejects the archive.`, `${hx(no)} konumundaki ${num(i + 1)}. ad (${name}) ${num(twin! + 1)}. adı tekrarlıyor: fheroes2 her ad için tek dosya saklar, dosya sayısına hiç ulaşamaz ve arşivi reddeder.`));
    seen.set(name, twin ?? i);
    if (i >= TOUR) {
      if (ok && twin === undefined) continue;
      upTo(i);
      if (!ok) return B.step(e, 4, t(`Entry ${num(i + 1)} at ${hx(e)} stores ${hx(got)}, but ${name} hashes to ${hx(want)}: `, `${hx(e)} konumundaki ${num(i + 1)}. girdi ${hx(got)} saklıyor, ama ${name} için özet ${hx(want)}: `) + verdict);
      return repeat();
    }
    B.step(no, NAME_TEXT, t(`Name ${num(i + 1)} at ${hx(no)} pairs with entry ${num(i + 1)}: ${name}.`, `${hx(no)} konumundaki ${num(i + 1)}. ad, ${num(i + 1)}. girdiyle eşleşir: ${name}.`));
    const how = i
      ? t(`Hash ${name} the same way: ${hx(want)}`, `${name} için özeti aynı şekilde hesapla: ${hx(want)}`)
      : t(`Hash the name as the format requires: from the last character to the first, upper-cased, shift the hash left by 5 bits and add the hash shifted right by 25, then add the running character sum and the character. ${name} gives ${hx(want)}`, `Adın özetini biçimin istediği gibi hesapla: son karakterden ilkine, büyük harfe çevirerek; her adımda özeti 5 bit sola kaydırıp 25 bit sağa kaydırılmış hâlini ekle, sonra karakterlerin birikimli toplamını ve karakterin kendisini ekle. ${name} için sonuç ${hx(want)}`);
    B.step(e, 4, how + t(`; entry ${num(i + 1)} at ${hx(e)} stores ${hx(got)}: `, `; ${hx(e)} konumundaki ${num(i + 1)}. girdi ${hx(got)} saklıyor: `) + verdict);
    if (!ok) return;
    if (twin !== undefined) return repeat();
    const [off, sz] = [r.u32(e + 4), r.u32(e + 8)];
    const out = off < tEnd || off + sz > nStart;
    B.step(e + 4, 8, t(`Entry ${num(i + 1)} gives offset ${hx(off)} and size ${size(t, sz)}: ${name} ends at ${hx(off)} + ${num(sz)} = ${hx(off + sz)}.`, `${num(i + 1)}. girdi ofset ${hx(off)} ve boyut ${size(t, sz)} verir: ${name} ${hx(off)} + ${num(sz)} = ${hx(off + sz)} konumunda biter.`) + (out ? t(` That is outside the data area, ${hx(tEnd)} to ${hx(nStart)}: this entry is damaged.`, ` Bu, ${hx(tEnd)} ile ${hx(nStart)} arasındaki veri alanının dışında: girdi bozuk.`) : ''));
  }
  if (n === TOUR + 1) upTo(n);
  else if (n > TOUR) B.step(TOUR * ENTRY + 2, (n - TOUR) * ENTRY, t(`Check entries ${num(TOUR + 1)} to ${num(n)} the same way against names ${num(TOUR + 1)} to ${num(n)}: all their hashes match.`, `${num(TOUR + 1)}. ile ${num(n)}. girdileri ${num(TOUR + 1)}. ile ${num(n)}. adlarla aynı şekilde denetle: tüm özetler eşleşiyor.`));

  const files = Array.from({ length: n }, (_, i) => ({ i, off: r.u32(6 + i * ENTRY), size: r.u32(10 + i * ENTRY) }));
  const first = files[0]!;
  const name0 = nameOf[0]!;
  if (!first.size || first.off >= len) B.step(6, 8, first.size ? t(`Look up ${name0} by name: its offset ${hx(first.off)} lies past the end of the file at ${hx(len)}, so there is nothing to read.`, `${name0} adıyla ara: ofseti ${hx(first.off)}, ${hx(len)} konumundaki dosya sonunun ötesinde; okunacak bir şey yok.`) : t(`Look up ${name0} by name: its size is 0, so the lookup returns no bytes.`, `${name0} adıyla ara: boyutu 0, yani arama hiç byte döndürmez.`));
  else B.step(first.off, first.size, t(`Look up ${name0} by name: entry 1 sends the reader to ${hx(first.off)} for ${size(t, first.size)}, stored as they are, with no header or compression.`, `${name0} adıyla ara: 1. girdi okuyucuyu ${size(t, first.size)} için ${hx(first.off)} konumuna gönderir; byte’lar başlıksız ve sıkıştırmasız, olduğu gibi saklanır.`) + (first.off + first.size > len ? t(` Only ${size(t, len - first.off)} of them are in the file: the entry or the file is damaged.`, ` Bunların yalnızca ${size(t, len - first.off)} kadarı dosyada: girdi ya da dosya bozuk.`) : ''));

  // unused bytes: the data area minus every file, walked in offset order
  const inside = files.filter((f) => f.size && f.off < nStart && f.off + f.size > tEnd).sort((a, c) => a.off - c.off);
  let p = tEnd;
  let gaps = 0;
  let unused = 0;
  let gap = [0, 0];
  const hole = (z: number) => {
    if (z <= p) return;
    if (!gaps++) gap = [p, z - p];
    unused += z - p;
  };
  for (const f of inside) {
    hole(f.off);
    p = Math.max(p, f.off + f.size);
  }
  hole(nStart);
  if (gaps) B.step(gap[0]!, gap[1]!, t(`No entry points to the ${size(t, gap[1]!)} at ${hx(gap[0]!)}: a reader never reads them.`, `Hiçbir girdi ${hx(gap[0]!)} konumundaki ${num(gap[1]!)} byte’lık alanı göstermez: okuyucu onları hiç okumaz.`) + (gaps > 1 ? t(` There are ${num(gaps)} such gaps, ${size(t, unused)} in all.`, ` Bu tür ${num(gaps)} boşluk var, toplam ${size(t, unused)}.`) : ''));
  const last = inside.reduce<(typeof inside)[number] | undefined>((m, f) => (!m || f.off + f.size >= m.off + m.size ? f : m), undefined);
  if (!last) return;
  const end = last.off + last.size;
  const ln = nameOf[last.i]!;
  B.step(last.off, last.size, t(`The data ends with ${ln} at ${hx(last.off)} + ${num(last.size)} = ${hx(end)}`, `Veri, ${hx(last.off)} + ${num(last.size)} = ${hx(end)} konumunda biten ${ln} ile sona erer`) + (end === nStart ? t(', exactly where the name block starts', '; ad bloğu tam orada başlar') : end < nStart ? t(`, ${size(t, nStart - end)} before the name block at ${hx(nStart)}`, `; ${hx(nStart)} konumundaki ad bloğundan ${size(t, nStart - end)} önce`) : end > len ? t(`, past the end of the file at ${hx(len)}`, `; ${hx(len)} konumundaki dosya sonunu aşar`) : t(`, past the name block at ${hx(nStart)}: it overlaps the names`, `; ${hx(nStart)} konumundaki ad bloğunu aşar: adlarla çakışır`)) + (unused ? '.' : t('. No byte between the table and the names is left unused.', '. Tablo ile adlar arasında kullanılmayan byte yok.')));
}
