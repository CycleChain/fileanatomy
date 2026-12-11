import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { adler32 } from '../site/decode';

/** Tree entries mapped one by one; the rest of the tree is one field. */
const MAX_ENTRIES = 5_000;
/** Bytes of the fixed header plus the DATA marker that headerSize counts on top of the tree. */
const FIXED = 16;

/**
 * Heaps .pak (hxd.fmt.pak): "PAK", a version byte that is 0 in practice, then a root entry that is a
 * directory (flags bit 0) and uses no other flag bits. "PACK" (Quake PAK) fails the version check.
 */
export function heapspakMatch(b: Uint8Array) {
  if (b.length < 22 || !at(b, 0, 'PAK') || b[3]! > 15) return false;
  const hs = reader(b, true).u32(4);
  const flags = b[13 + b[12]!];
  if (hs < 22 || flags !== 1) return false;
  return hs > b.length || at(b, hs - 4, 'DATA');
}

interface Entry {
  path: string;
  pos: number;
  size: number;
  sum: number;
  chk: number;
}

export function heapspak(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);

  B.group(t('Header', 'Başlık'));
  if (b.length < 12) {
    B.add(0, b.length, 'hdr', t('Header', 'Başlık'), by(b.length));
    return B.short(b.length);
  }
  B.add(0, 3, 'sig', t('Magic', 'Sihirli sayı'), 'PAK', t('The three ASCII letters every Heaps .pak starts with.', 'Her Heaps .pak dosyasının başladığı üç ASCII harf.'));
  B.add(3, 1, 'hdr', t('Version', 'Sürüm'), String(b[3]), t('Pak format version; the Heaps builder writes 0.', 'Pak biçim sürümü; Heaps oluşturucusu 0 yazar.'));
  const hs = r.u32(4);
  const ds = r.u32(8);
  B.add(4, 4, 'len', t('Header size', 'Başlık boyutu'), by(hs), t('Bytes from the start of the file to the first data byte: 12 header bytes, the file tree, alignment padding and the 4-byte DATA marker. Data positions count from here.', 'Dosyanın başından ilk veri byte’ına kadar olan byte’lar: 12 başlık byte’ı, dosya ağacı, hizalama dolgusu ve 4 byte’lık DATA işaretçisi. Veri konumları buradan sayılır.'));
  if (hs < FIXED + 6) B.bad();
  B.add(8, 4, 'len', t('Data size', 'Veri boyutu'), by(ds), t('Bytes of file data after the DATA marker, including any alignment padding between files.', 'DATA işaretçisinden sonraki dosya verisi byte’ları; dosyalar arasındaki hizalama dolgusu dahil.'));

  // the Reader parses the tree out of the headerSize - 16 bytes that follow the fixed header
  const mark = hs >= FIXED + 6 ? hs - 4 : -1;
  const lim = mark >= 12 && mark < b.length ? mark : b.length;
  const files: Entry[] = [];
  const stack: { left: number; path: string }[] = [];
  let p = 12;
  let count = 0;
  let root = true;
  while (root || stack.length) {
    const top = stack[stack.length - 1];
    if (top && top.left === 0) {
      stack.pop();
      continue;
    }
    if (p >= lim) {
      if (lim === b.length) B.short(b.length);
      break;
    }
    if (count++ === MAX_ENTRIES) {
      B.group(t('More entries', 'Diğer girdiler'));
      B.add(p, lim - p, 'dat', t('More entries', 'Diğer girdiler'), by(lim - p), t(`Only the first ${MAX_ENTRIES} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ENTRIES} girdi tek tek gösterilir.`));
      p = lim;
      break;
    }
    if (top) top.left--;
    const n = b[p]!;
    const name = r.utf(p + 1, Math.min(n, lim - p - 1));
    const path = top ? (top.path ? top.path + '/' : '') + name : name;
    const fl = p + 1 + n < lim ? b[p + 1 + n]! : -1;
    const dir = fl >= 0 && (fl & 1) === 1;
    B.group(dir ? t(`Directory · ${path || '(root)'}`, `Dizin · ${path || '(kök)'}`) : t(`File · ${path}`, `Dosya · ${path}`));
    B.add(p, 1, 'len', t('Name length', 'Ad uzunluğu'), n ? by(n) : root ? t('0 byte (root, no name)', '0 byte (kök, adsız)') : by(0), t('One byte, so a name is at most 255 bytes of UTF-8.', 'Bir byte; bu yüzden bir ad en fazla 255 byte UTF-8 olabilir.'));
    root = false;
    if (n) B.add(p + 1, n, 'str', t('Name', 'Ad'), name, t('The entry name alone, without its directory; the path comes from the tree.', 'Yalnızca girdinin adı, dizini olmadan; yol ağaçtan gelir.'));
    p += 1 + n;
    if (fl < 0) {
      if (lim === b.length) B.short(b.length);
      else B.bad();
      p = Math.min(p, lim);
      break;
    }
    B.add(p, 1, 'hdr', t('Flags', 'Bayraklar'), `${hx(fl)} (${dir ? t('directory', 'dizin') : fl & 2 ? t('file, 64-bit position', 'dosya, 64 bit konum') : t('file, 32-bit position', 'dosya, 32 bit konum')})`, t('Bit 0: the entry is a directory. Bit 1: the data position is a 64-bit double instead of a 32-bit integer. Other bits are unused.', 'Bit 0: girdi bir dizindir. Bit 1: veri konumu 32 bit tamsayı yerine 64 bit double’dır. Diğer bitler kullanılmaz.'));
    B.bits([
      { at: 0, name: t('Directory', 'Dizin'), desc: t('Set: a child count and that many entries follow. Clear: a file with position, size and checksum.', 'Açık: bir alt girdi sayısı ve o kadar girdi gelir. Kapalı: konum, boyut ve sağlama toplamlı bir dosya.') },
      { at: 1, name: t('64-bit position', '64 bit konum'), desc: t('The writer sets it when the data position does not fit a 32-bit integer (paks over 2 GB).', 'Yazıcı, veri konumu 32 bit tamsayıya sığmadığında (2 GB’tan büyük pak’lar) bunu açar.') },
    ]);
    if (fl & ~3) B.bad();
    p++;
    const wide = !dir && (fl & 2) !== 0;
    const need = dir ? 4 : (wide ? 8 : 4) + 8;
    if (p + need > lim) {
      if (p < lim) B.add(p, lim - p, 'dat', t('Cut entry', 'Kesik girdi'), by(lim - p), t('The rest of this entry is missing.', 'Bu girdinin geri kalanı eksik.'));
      if (lim === b.length) B.short(b.length);
      else B.bad();
      p = lim;
      break;
    }
    if (dir) {
      const c = r.u32(p);
      B.add(p, 4, 'len', t('Entry count', 'Girdi sayısı'), String(c), t('Entries in this directory; they follow right after, each directory’s children before its next sibling.', 'Bu dizindeki girdiler; hemen ardından gelir, her dizinin alt girdileri sonraki kardeşinden önce.'));
      // every entry takes at least 6 bytes, so a larger count cannot fit in the tree
      const fit = Math.floor((lim - p - 4) / 6);
      if (c > fit) B.bad();
      stack.push({ left: Math.min(c, fit), path });
      p += 4;
      continue;
    }
    const pos = wide ? v.getFloat64(p, true) : r.u32(p);
    const okPos = Number.isInteger(pos) && pos >= 0;
    B.add(p, wide ? 8 : 4, 'hdr', t('Data position', 'Veri konumu'), okPos ? t(`${pos} (file offset ${hs + pos})`, `${pos} (dosya konumu ${hs + pos})`) : String(pos), t('Offset of the file’s bytes from the end of the header (header size), not from the start of the file.', 'Dosya byte’larının dosyanın başından değil, başlığın bitişinden (başlık boyutu) itibaren konumu.'));
    if (!okPos) B.bad();
    p += wide ? 8 : 4;
    const size = r.u32(p);
    B.add(p, 4, 'len', t('Data size', 'Veri boyutu'), by(size));
    if (okPos && pos + size > ds) B.bad();
    p += 4;
    const sum = r.u32(p);
    files.push({ path, pos: okPos ? pos : -1, size, sum, chk: p });
    const a = hs + pos;
    const ok = okPos && a + size <= b.length ? adler32(b.subarray(a, a + size)) === sum : undefined;
    B.add(p, 4, 'chk', t('Checksum', 'Sağlama toplamı'), hx(sum) + (ok === undefined ? '' : ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t('Adler-32 of the file’s bytes, computed by the Heaps pak builder.', 'Dosya byte’larının Adler-32 değeri; Heaps pak oluşturucusu hesaplar.'));
    if (ok === false) B.bad();
    p += 4;
  }

  B.group(t('Data', 'Veri'));
  const m = mark >= p ? mark : p;
  if (p < m && m <= b.length) B.add(p, m - p, 'dat', t('Alignment padding', 'Hizalama dolgusu'), by(m - p), t('Zero bytes that the writer adds when it aligns the data, so the header size is a multiple of the alignment.', 'Yazıcının veriyi hizalarken eklediği sıfır byte’lar; başlık boyutu hizalamanın katı olur.'));
  if (m >= b.length) return B.short(b.length);
  B.add(m, 4, 'sig', t('DATA marker', 'DATA işaretçisi'), 'DATA', t('Ends the header; file data starts right after it.', 'Başlığı bitirir; dosya verisi hemen ardından başlar.'));
  if (!at(b, m, 'DATA')) B.bad(m + 4 > b.length);
  const ds0 = m + 4;
  if (ds0 + ds > b.length) B.short(b.length);
  const de = Math.min(ds0 + ds, b.length);

  B.group(t('File data', 'Dosya verisi'));
  let q = ds0;
  const fill = (z: number) => {
    if (q >= z) return;
    const zero = b.subarray(q, z).every((x) => x === 0);
    B.add(q, z - q, 'dat', zero ? t('Data padding', 'Veri dolgusu') : t('Unreferenced data', 'Başvurulmayan veri'), by(z - q), zero ? t('Zero bytes that align the next file.', 'Sonraki dosyayı hizalayan sıfır byte’lar.') : t('Bytes in the data area that no tree entry points to.', 'Veri alanında hiçbir ağaç girdisinin göstermediği byte’lar.'));
    q = z;
  };
  for (const f of files.filter((x) => x.pos >= 0).sort((x, y) => x.pos - y.pos)) {
    const a = ds0 + f.pos;
    // a deduplicated file shares the bytes of an earlier one
    if (a < q || a >= de || !f.size) continue;
    fill(a);
    q = B.add(a, Math.min(f.size, de - a), 'dat', f.path, by(f.size), t(`Stored bytes of ${f.path}, uncompressed.`, `${f.path} dosyasının saklanan byte’ları, sıkıştırmasız.`));
  }
  fill(de);

  if (de < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(de, b.length - de, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - de), t('Bytes after the data size the header gives.', 'Başlığın verdiği veri boyutundan sonraki byte’lar.'));
    B.trailing();
  }
}
