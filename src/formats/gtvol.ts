import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

/** Every offset is a 2048-byte block address; the low 11 bits hold the padding after the block's data. */
const BLOCK = 0x800;
const LOW = BLOCK - 1;
const ENTRY = 32;
const MAX_ENTRIES = 20_000;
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
