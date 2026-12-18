import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';

/** Every offset is a 2048-byte block address; the low 11 bits hold the padding after the block's data. */
const BLOCK = 0x800;
const LOW = BLOCK - 1;
const ENTRY = 32;
const MAX_ENTRIES = 20_000;
/** Directory entries the tour walks one by one before it summarises the rest. */
const TOUR_ENTRIES = 6;
const MAGIC = 'GTFS\0\0\0\0';

const aligned = (x: number) => x - (x & LOW);

/** "GTFS" + four zero bytes, a zero reserved word, at least two offsets, and a directory after the offset table. */
export function gtvolMatch(b: Uint8Array) {
  if (b.length < 24 || !at(b, 0, MAGIC)) return false;
  const r = reader(b, true);
  const nf = r.u16(8);
  return nf >= 2 && r.u16(10) > 0 && r.u32(12) === 0 && aligned(r.u32(20)) >= 16 + 4 * nf;
}

interface Region {
  o: number;
  end: number;
  draw: () => void;
}

export function gtvol(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  tour(b, B);

  B.group(t('Header', 'Başlık'));
  if (b.length) B.add(0, 8, 'sig', t('Signature', 'İmza'), 'GTFS', t('"GTFS" (Gran Turismo File System) followed by four zero bytes.', '"GTFS" (Gran Turismo File System) ve ardından dört sıfır byte.'));
  const h = seq(r, B, 8, [
    ['nf', 2, 'len', t('Offset count', 'Ofset sayısı'), undefined, t('Entries in the offset table: the header block, the directory, one per file and the end of the volume.', 'Ofset tablosundaki girdi sayısı: başlık bloğu, dizin, her dosya için bir tane ve birim sonu.')],
    ['ne', 2, 'len', t('Entry count', 'Girdi sayısı'), undefined, t('Directory entries of 32 bytes each.', 'Her biri 32 byte olan dizin girdilerinin sayısı.')],
    ['res', 4, 'hdr', t('Reserved', 'Ayrılmış'), (x) => hx(x), t('Always zero in the documented files.', 'Belgelenen dosyalarda her zaman sıfır.')],
  ]);
  if (h._end < 16) return B.short(b.length);
  const nf = Number(h.nf);
  const ne = Number(h.ne);

  B.group(t('Offset table', 'Ofset tablosu'));
  const n = Math.min(nf, Math.floor((b.length - 16) / 4));
  const offs: number[] = [];
  const role = (i: number) =>
    i === 0 ? t('header', 'başlık') : i === 1 ? t('directory', 'dizin') : i === nf - 1 ? t('end of volume', 'birim sonu') : t('file', 'dosya');
  for (let i = 0; i < n; i++) {
    const x = r.u32(16 + i * 4);
    offs.push(x);
    B.add(16 + i * 4, 4, 'len', t('Offset', 'Ofset'), `#${i} ${role(i)}: ${hx(aligned(x))} + ${hx(x & LOW)}`, t('Bits 11-31 give the block address; the low 11 bits are subtracted from the span to the next offset to give the size.', '11-31. bitler blok adresini verir; alt 11 bit bir sonraki ofsete kadar olan aralıktan çıkarılarak boyut bulunur.'));
    B.bits([
      { at: 0, w: 11, name: t('Size adjustment', 'Boyut düzeltmesi'), desc: t('Padding bytes after the data, up to the next 2048-byte block.', 'Verinin ardından bir sonraki 2048 byte’lık bloğa kadar olan dolgu byte’ları.') },
      { at: 11, w: 21, name: t('Block address', 'Blok adresi'), desc: t('Offset of the data in 2048-byte blocks.', 'Verinin 2048 byte’lık bloklar cinsinden konumu.') },
    ]);
  }
  if (n < nf) B.short(b.length);
  let p = 16 + n * 4;

  const regions: Region[] = [];
  if (n >= 2) {
    const d = aligned(offs[1]!);
    const count = Math.min(ne, MAX_ENTRIES);
    const entries: { q: number; ts: number; idx: number; fl: number; name: string }[] = [];
    for (let k = 0; k < count && d + k * ENTRY + ENTRY <= b.length; k++) {
      const q = d + k * ENTRY;
      entries.push({ q, ts: r.u32(q), idx: r.u16(q + 4), fl: b[q + 6]!, name: r.str(q + 7, 25).replace(/\0[\s\S]*$/, '') });
    }
    // the entry cap alone is not a short file; only a directory that runs past the end is
    if (d + ne * ENTRY > b.length) B.short(Math.min(b.length, d + count * ENTRY));
    regions.push({
      o: d,
      end: d + entries.length * ENTRY,
      draw: () => {
        B.group(t('Directory', 'Dizin'));
        for (const e of entries) {
          const iso = new Date(e.ts * 1000).toISOString().replace('T', ' ').slice(0, 19);
          B.add(e.q, 4, 'hdr', t('Timestamp', 'Zaman damgası'), t(`${e.ts} (${iso} UTC as Unix time)`, `${e.ts} (Unix zamanı olarak ${iso} UTC)`), t('Modification time in seconds since 1970-01-01 (Unix time), as the community GT2 volume tools read and write it.', 'Topluluğun GT2 birim araçlarının okuyup yazdığı gibi 1970-01-01’den bu yana saniye (Unix zamanı) olarak değişiklik zamanı.'));
          B.add(e.q + 4, 2, 'len', t('Offset index', 'Ofset dizini'), String(e.idx), t('For a file, the index into the offset table where its data starts; the next offset gives its end. For a directory, the index of the directory entry where its listing starts.', 'Dosyada verinin başladığı ofset tablosu dizini; bir sonraki ofset sonunu verir. Dizinde, listesinin başladığı dizin girdisinin sırası.'));
          B.add(e.q + 6, 1, 'hdr', t('Flags', 'Bayraklar'), `${hx(e.fl)}: ${e.fl & 1 ? t('directory', 'dizin') : t('file', 'dosya')}${e.fl & 0x80 ? t(', last entry', ', son girdi') : ''}`);
          B.bits([
            { at: 0, name: t('Directory', 'Dizin'), desc: t('The entry is a directory, not a file.', 'Girdi dosya değil, dizindir.') },
            { at: 1, w: 6, name: t('Unknown', 'Bilinmeyen'), desc: t('Not documented.', 'Belgelenmemiş.') },
            { at: 7, name: t('Last entry', 'Son girdi'), desc: t('Marks the last entry of a directory listing.', 'Bir dizin listesinin son girdisini işaretler.') },
          ]);
          B.add(e.q + 7, 25, 'str', t('Name', 'Ad'), e.name || t('(empty)', '(boş)'), t('ASCII name padded with zero bytes.', 'Sıfır byte’larla doldurulmuş ASCII ad.'));
        }
      },
    });
    for (const e of entries) {
      if (e.fl & 1 || e.idx + 1 >= n) continue;
      const s = aligned(offs[e.idx]!);
      const size = aligned(offs[e.idx + 1]!) - offs[e.idx]!;
      if (size <= 0 || s >= b.length) continue;
      regions.push({
        o: s,
        end: s + size,
        draw: () => {
          B.group(t(`File: ${e.name}`, `Dosya: ${e.name}`));
          B.add(s, size, 'dat', t('File data', 'Dosya verisi'), `${e.name} · ${by(size)}`, t('The stored file, uncompressed as far as the volume is concerned.', 'Saklanan dosya; birim açısından sıkıştırılmamış.'));
          if (s + size > b.length) B.short(b.length);
        },
      });
    }
  }

  // holes between the mapped parts: zero padding up to a block boundary, or bytes no offset explains
  const fill = (a: number, z: number) => {
    if (z <= a) return;
    let zero = true;
    for (let i = a; i < z && zero; i++) zero = b[i] === 0;
    B.add(a, z - a, 'dat', zero ? t('Padding', 'Dolgu') : t('Unknown data', 'Bilinmeyen veri'), by(z - a), zero ? t('Zero bytes up to the next 2048-byte block.', 'Bir sonraki 2048 byte’lık bloğa kadar sıfır byte’lar.') : t('Bytes no directory entry points to.', 'Hiçbir dizin girdisinin işaret etmediği byte’lar.'));
  };
  for (const g of regions.sort((x, y) => x.o - y.o)) {
    if (g.o < p) continue; // overlaps an earlier part
    if (g.o >= b.length) break;
    fill(p, g.o);
    g.draw();
    p = Math.min(b.length, g.end);
  }
  const end = n === nf && n >= 2 ? offs[n - 1]! : -1;
  if (end >= p) {
    if (end > b.length) B.short(b.length);
    fill(p, Math.min(end, b.length));
    if (end < b.length) {
      B.add(end, b.length - end, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - end), t('Bytes after the end-of-volume offset.', 'Birim sonu ofsetinden sonraki byte’lar.'));
      B.trailing();
    }
  } else fill(p, b.length);
}

/** The read order: header, offset table, directory offset, the directory entry by entry, the first file through its two offsets to its data, then the end-of-volume offset. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  if (!at(b, 0, MAGIC)) {
    return B.step(0, Math.min(8, len), len < 8
      ? t(`The file is only ${size(t, len)} long: a GT volume starts with 8 bytes, “GTFS” and four zero bytes, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}: GT birimi 8 byte ile, “GTFS” ve dört sıfır byte ile başlar, bu yüzden okunacak bir şey yok.`)
      : t('Check the first 8 bytes: they are not “GTFS” and four zero bytes, so this is not a GT volume.', 'İlk 8 byte’ı denetle: “GTFS” ve dört sıfır byte değil, yani bu bir GT birimi değil.'));
  }
  const cut = t(`The header needs 16 bytes, but the file ends at ${hx(len)}: the counts are cut, so no file can be found.`, `Başlık 16 byte ister, ama dosya ${hx(len)} konumunda bitiyor: sayılar kesik, bu yüzden hiçbir dosya bulunamaz.`);
  // a step at the end of the file is dropped, so a file of exactly 8 bytes says it on the magic
  B.step(0, 8, t('Check the first 8 bytes: “GTFS” and four zero bytes, the Gran Turismo file system volume.', 'İlk 8 byte’ı denetle: “GTFS” ve dört sıfır byte, Gran Turismo dosya sistemi birimi.') + (len === 8 ? ' ' + cut : ''));
  if (len < 16) return len > 8 ? B.step(8, len - 8, cut) : undefined;
  const nf = r.u16(8);
  const ne = r.u16(10);
  const res = r.u32(12);
  B.step(8, 2, t(`Read the offset count at 0x8: ${num(nf)}. The offset table holds ${num(nf)} × 4 = ${size(t, nf * 4)} from 0x10.`, `0x8 konumundaki ofset sayısını oku: ${num(nf)}. Ofset tablosu 0x10 konumundan başlayarak ${num(nf)} × 4 = ${size(t, nf * 4)} tutar.`) + (
    nf < 2 ? t(' Offset 1 points at the directory, so with fewer than 2 there is no directory and no file can be found.', ' 1. ofset dizini gösterir; 2’den az ofsetle dizin yok, bu yüzden hiçbir dosya bulunamaz.')
    : nf === 2 ? t(' Offset 0 is the header block and offset 1 the directory; there is no end-of-volume offset.', ' 0. ofset başlık bloğu, 1. ofset dizindir; birim sonu ofseti yok.')
    : nf === 3 ? t(' Offset 0 is the header block, offset 1 the directory, offset 2 the end of the volume; no offset is left for file data.', ' 0. ofset başlık bloğu, 1. ofset dizin, 2. ofset birim sonudur; dosya verisine ofset kalmıyor.')
    : t(` Offset 0 is the header block, offset 1 the directory, offset ${num(nf - 1)} the end of the volume; ${nf === 4 ? 'the 1 in between is' : `the ${num(nf - 3)} in between are`} for file data.`, ` 0. ofset başlık bloğu, 1. ofset dizin, ${num(nf - 1)}. ofset birim sonudur; aradaki ${num(nf - 3)} ofset dosya verisi içindir.`)));
  B.step(10, 2, t(`Read the entry count at 0xA: ${num(ne)}. The directory holds ${num(ne)} × 32 = ${size(t, ne * ENTRY)}.`, `0xA konumundaki girdi sayısını oku: ${num(ne)}. Dizin ${num(ne)} × 32 = ${size(t, ne * ENTRY)} tutar.`));
  B.step(12, 4, t(`Read the reserved word at 0xC: ${hx(res)}`, `0xC konumundaki ayrılmış sözcüğü oku: ${hx(res)}`) + (res ? t(', not zero, unlike the documented files.', '; belgelenen dosyaların aksine sıfır değil.') : t(', zero as in the documented files.', '; belgelenen dosyalardaki gibi sıfır.')) + (
    nf >= 2 && len === 16 ? t(' The file ends there, at 0x10: the offset table is missing, so no file can be found.', ' Dosya burada, 0x10 konumunda bitiyor: ofset tablosu yok, bu yüzden hiçbir dosya bulunamaz.') : ''));
  if (nf < 2 || len === 16) return;

  const n = Math.min(nf, Math.floor((len - 16) / 4));
  const tableEnd = 16 + nf * 4;
  B.step(16, nf * 4, t(`Read the offset table: ${num(nf)} offsets of 4 bytes from 0x10 to ${hx(tableEnd)}. Bits 11-31 of each are a 2048-byte block address; the low 11 bits are the padding after that block’s data.`, `Ofset tablosunu oku: 0x10 konumundan ${hx(tableEnd)} konumuna 4 byte’lık ${num(nf)} ofset. Her birinin 11-31. bitleri 2048 byte’lık bir blok adresi, alt 11 biti o bloğun verisinden sonraki dolgudur.`) + (
    n < nf ? t(` Only ${num(n)} fit before the end of the file at ${hx(len)}: the table is cut.`, ` Dosyanın ${hx(len)} konumundaki sonundan önce yalnızca ${num(n)} tanesi sığıyor: tablo kesik.`) : '') + (
    n < 2 ? t(' Offset 1, the directory, is not there, so no file can be found.', ' Dizini veren 1. ofset yok, bu yüzden hiçbir dosya bulunamaz.') : ''));
  if (n < 2) return;
  const off = (i: number) => r.u32(16 + i * 4);
  const o1 = off(1);
  const d = aligned(o1);
  B.step(20, 4, t(`Read offset 1, the directory: ${hx(o1)}. Clear the low 11 bits: ${hx(o1)} & ~0x7FF = ${hx(d)}.`, `Dizini veren 1. ofseti oku: ${hx(o1)}. Alt 11 biti temizle: ${hx(o1)} & ~0x7FF = ${hx(d)}.`) + (
    d >= len ? t(` That is at or past the end of the file at ${hx(len)}: there is no directory, so no file can be found.`, ` Bu, dosyanın ${hx(len)} konumundaki sonu ya da ötesi: dizin yok, bu yüzden hiçbir dosya bulunamaz.`)
    : !ne ? t(' The entry count is 0: the directory is empty, so there is no file to read.', ' Girdi sayısı 0: dizin boş, bu yüzden okunacak dosya yok.') : ''));
  if (d >= len || !ne) return;

  const fit = Math.min(ne, Math.floor((len - d) / ENTRY));
  B.step(d, fit < ne ? len - d : ne * ENTRY, t(`Jump to the directory at ${hx(d)}: ${num(ne)} ${ne === 1 ? 'entry' : 'entries'} of 32 bytes, up to ${hx(d + ne * ENTRY)}. Each gives a timestamp (4 bytes), an offset index (2), flags (1) and a 25-byte name.`, `${hx(d)} konumundaki dizine atla: ${hx(d + ne * ENTRY)} konumuna kadar 32 byte’lık ${num(ne)} girdi. Her girdi bir zaman damgası (4 byte), bir ofset dizini (2), bayraklar (1) ve 25 byte’lık bir ad verir.`) + (
    fit < ne ? t(` Only ${num(fit)} fit before the end of the file at ${hx(len)}: the directory is cut.`, ` Dosyanın ${hx(len)} konumundaki sonundan önce yalnızca ${num(fit)} tanesi sığıyor: dizin kesik.`) : ''));
  if (!fit) return;

  const ent = (i: number) => {
    const q = d + i * ENTRY;
    return { q, idx: r.u16(q + 4), fl: b[q + 6]!, name: r.str(q + 7, 25).replace(/\0[\s\S]*$/, '') };
  };
  const label = (s: string) => (s ? `“${s}”` : t('(no name)', '(adsız)'));
  const what = (e: ReturnType<typeof ent>) => t(`${label(e.name)}, flags ${hx(e.fl)}: `, `${label(e.name)}, bayraklar ${hx(e.fl)}: `) + (e.fl & 1
    ? t(`a directory whose listing starts at directory entry index ${e.idx}`, `listesi ${e.idx} numaralı dizin girdisinde başlayan bir dizin`)
    : t(`a file whose data starts at offset ${e.idx}`, `verisi ${e.idx}. ofsette başlayan bir dosya`)) + (e.fl & 0x80 ? t(', the last entry of its listing.', '; listesinin son girdisi.') : '.');
  const one = fit <= TOUR_ENTRIES + 2 ? fit : TOUR_ENTRIES;
  for (let i = 0; i < one; i++) {
    const e = ent(i);
    B.step(e.q, ENTRY, t(`Entry ${i + 1} at ${hx(e.q)}: `, `${hx(e.q)} konumundaki ${i + 1}. girdi: `) + what(e));
  }
  if (one < fit) {
    let dirs = 0;
    for (let i = one; i < fit - 1; i++) dirs += b[d + i * ENTRY + 6]! & 1;
    const k = fit - 1 - one;
    B.step(d + one * ENTRY, k * ENTRY, t(`Entries ${num(one + 1)} to ${num(fit - 1)} follow the same layout: ${num(dirs)} ${dirs === 1 ? 'directory' : 'directories'} and ${num(k - dirs)} ${k - dirs === 1 ? 'file' : 'files'}.`, `${num(one + 1)}–${num(fit - 1)}. girdiler aynı düzende: ${num(dirs)} dizin ve ${num(k - dirs)} dosya.`));
    const e = ent(fit - 1);
    B.step(e.q, ENTRY, t(`Entry ${num(fit)} at ${hx(e.q)}, the last: `, `${hx(e.q)} konumundaki ${num(fit)}. girdi, sonuncusu: `) + what(e));
  }

  // the first file entry, through its pair of offsets to its data
  let fi = 0;
  while (fi < fit && b[d + fi * ENTRY + 6]! & 1) fi++;
  if (fi < fit) {
    const e = ent(fi);
    const name = label(e.name);
    if (e.idx + 1 >= n) {
      B.step(e.q + 4, 2, t(`Follow ${name}: its data needs offsets ${e.idx} and ${e.idx + 1}, but `, `${name} girdisinin verisi ${e.idx}. ve ${e.idx + 1}. ofsetleri ister, ama `) + (e.idx + 1 >= nf
        ? t(`the table has only ${num(nf)}: its data cannot be found.`, `tabloda yalnızca ${num(nf)} ofset var: verisi bulunamaz.`)
        : t(`the file ends at ${hx(len)} before them: its data cannot be found.`, `dosya onlardan önce, ${hx(len)} konumunda bitiyor: verisi bulunamaz.`)));
    } else {
      const a = off(e.idx);
      const nb = off(e.idx + 1);
      const nx = aligned(nb);
      const s = aligned(a);
      const z = nx - a;
      B.step(16 + e.idx * 4, 8, t(`Follow ${name} to offset ${e.idx} at ${hx(16 + e.idx * 4)}: ${hx(a)}, and the next one: ${hx(nb)} & ~0x7FF = ${hx(nx)}. The data starts at ${hx(a)} & ~0x7FF = ${hx(s)}`, `${name} girdisinden ${hx(16 + e.idx * 4)} konumundaki ${e.idx}. ofsete git: ${hx(a)}; sonraki ofset: ${hx(nb)} & ~0x7FF = ${hx(nx)}. Veri ${hx(a)} & ~0x7FF = ${hx(s)} konumunda başlar`) + (z <= 0
        ? t(` and ${hx(nx)} − ${hx(a)} is not above zero: the file has no data.`, ` ve ${hx(nx)} − ${hx(a)} sıfırdan büyük değil: dosyanın verisi yok.`)
        : t(` and holds ${hx(nx)} − ${hx(a)} = ${size(t, z)}.`, ` ve ${hx(nx)} − ${hx(a)} = ${size(t, z)} tutar.`) + (s >= len ? t(` That starts past the end of the file at ${hx(len)}: none of its bytes are here.`, ` Bu, dosyanın ${hx(len)} konumundaki sonundan sonra başlıyor: byte’larının hiçbiri yok.`) : '')));
      if (z > 0 && s < len) B.step(s, z, t(`Read the data of ${name}: ${size(t, z)} from ${hx(s)} to ${hx(s + z)}, stored as it is; the low 11 bits of its offset, ${hx(a & LOW)}, count the ${size(t, a & LOW)} of padding after it up to the block at ${hx(nx)}.`, `${name} verisini oku: ${hx(s)} konumundan ${hx(s + z)} konumuna ${size(t, z)}, olduğu gibi saklanmış; ofsetinin alt 11 biti, ${hx(a & LOW)}, ardından ${hx(nx)} konumundaki bloğa kadar gelen ${size(t, a & LOW)} dolguyu sayar.`) + (
        s + z > len ? t(` The file ends at ${hx(len)}, so only ${size(t, len - s)} of it are here.`, ` Dosya ${hx(len)} konumunda bitiyor; verinin yalnızca ${size(t, len - s)} kadarı mevcut.`) : ''));
    }
  }

  // the last offset closes the volume
  if (nf < 3 || nf > n) return;
  let rest = 0;
  for (let i = fi + 1; i < fit; i++) rest += b[d + i * ENTRY + 6]! & 1 ? 0 : 1;
  const e = off(nf - 1);
  B.step(16 + (nf - 1) * 4, 4, (fi >= fit
    ? fit < ne ? t(fit === 1 ? 'The only entry before the cut is not a file, so there is no data to follow. ' : `None of the ${num(fit)} entries before the cut is a file, so there is no data to follow. `, fit === 1 ? 'Kesikten önceki tek girdi dosya değil, bu yüzden izlenecek veri yok. ' : `Kesikten önceki ${num(fit)} girdinin hiçbiri dosya değil, bu yüzden izlenecek veri yok. `)
    : t('No directory entry is a file, so there is no data to follow. ', 'Hiçbir dizin girdisi dosya değil, bu yüzden izlenecek veri yok. ')
    : rest ? t(rest === 1 ? 'The other file entry is read the same way, through its own pair of offsets. ' : `The other ${num(rest)} file entries are read the same way, each through its own pair of offsets. `, rest === 1 ? 'Diğer dosya girdisi de aynı yoldan, kendi ofset çiftiyle okunur. ' : `Diğer ${num(rest)} dosya girdisi de aynı yoldan, her biri kendi ofset çiftiyle okunur. `) : '') +
    t(`Read the last offset, ${num(nf - 1)}, the end of the volume: ${hx(e)}.`, `Son ofseti, birim sonunu veren ${num(nf - 1)}. ofseti oku: ${hx(e)}.`) + (
    e === len ? t(' The file is exactly that long.', ' Dosya tam bu uzunlukta.')
    : e > len ? t(` The file ends at ${hx(len)}, ${size(t, e - len)} short: the volume is cut.`, ` Dosya ${hx(len)} konumunda bitiyor, ${size(t, e - len)} eksik: birim kesik.`)
    : t(` The ${size(t, len - e)} from there on lie past the end of the volume.`, ` Oradan sonraki ${size(t, len - e)} birim sonunun ötesinde kalıyor.`)));
}
