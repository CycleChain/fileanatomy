import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

/** Directory entries mapped one by one; the rest of a longer tree is one field. */
const MAX_ENTRIES = 5_000;
/** Smallest entry: name length, a 1-byte name, flag and three 32-bit values. */
const MIN_ENTRY = 18;

/** Start of the directory tree, from the footer: the tree size counts the file count field too. */
const treeAt = (b: Uint8Array) => {
  if (b.length < 12) return -1;
  const r = reader(b, true);
  const size = r.u32(b.length - 8);
  return r.u32(b.length - 4) === b.length && size >= 4 && size <= b.length - 8 ? b.length - 8 - size : -1;
};

/**
 * No magic: the file data starts at byte 0. The footer must give the file length and a tree size that fits,
 * the file count must fit the tree, and the first entry must hold a printable name, a 0/1 flag and data inside the data region.
 */
export function fallout2datMatch(b: Uint8Array) {
  const s = treeAt(b);
  if (s < 0) return false;
  const r = reader(b, true);
  const end = b.length - 8;
  const n = r.u32(s);
  if (!n) return end - s === 4;
  if (n > (end - s - 4) / MIN_ENTRY) return false;
  const len = r.u32(s + 4);
  const q = s + 8 + len;
  if (!len || len > 255 || q + 13 > end) return false;
  for (let i = s + 8; i < q; i++) if (b[i]! < 0x20 || b[i]! > 0x7e) return false;
  const [flag, packed, off] = [b[q]!, r.u32(q + 5), r.u32(q + 9)];
  return flag <= 1 && off + packed <= s;
}

export function fallout2dat(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const s = treeAt(b);
  if (s < 0) {
    // no usable footer: a cut archive or not a DAT2 file
    B.group(t('File data', 'Dosya verisi'));
    if (b.length) B.add(0, b.length, 'dat', t('Data', 'Veri'), by(b.length), t('The footer that locates the directory tree is missing or does not give the file length.', 'Dizin ağacını bulduran alt bilgi eksik ya da dosya uzunluğunu vermiyor.'));
    B.short(b.length);
    return;
  }
  const end = b.length - 8;
  const files: { name: string; z: boolean; o: number; n: number; u: number }[] = [];

  B.group(t('Directory tree', 'Dizin ağacı'));
  const count = r.u32(s);
  let p = B.add(s, 4, 'len', t('File count', 'Dosya sayısı'), t(`${count} files`, `${count} dosya`), t('Number of entries in the directory tree.', 'Dizin ağacındaki girdi sayısı.'));
  let k = 0;
  for (; k < count && k < MAX_ENTRIES && p + 4 <= end; k++) {
    const len = r.u32(p);
    p = B.add(p, 4, 'len', t('Name length', 'Ad uzunluğu'), by(len));
    if (p + len > end) B.bad(true);
    const nl = Math.min(len, end - p);
    const name = r.str(p, Math.min(nl, 256));
    if (nl) p = B.add(p, nl, 'str', t('File name', 'Dosya adı'), name, t('Path inside the archive, with backslashes between folders and no leading slash.', 'Arşiv içindeki yol; klasörler arasında ters eğik çizgi, başta eğik çizgi yok.'));
    if (p + 13 > end) break;
    const [flag, unp, packed, off] = [b[p]!, r.u32(p + 1), r.u32(p + 5), r.u32(p + 9)];
    p = B.add(p, 1, 'hdr', t('Compressed', 'Sıkıştırılmış'), flag === 1 ? t('1 (zlib)', '1 (zlib)') : flag === 0 ? t('0 (stored)', '0 (saklanmış)') : String(flag), t('1 when the file is a zlib stream, 0 when it is stored as is.', 'Dosya zlib akışıysa 1, olduğu gibi saklanmışsa 0.'));
    if (flag > 1) B.bad();
    p = B.add(p, 4, 'len', t('Unpacked size', 'Açılmış boyut'), by(unp), t('Size of the file once decompressed.', 'Dosyanın açıldıktan sonraki boyutu.'));
    p = B.add(p, 4, 'len', t('Packed size', 'Paketli boyut'), by(packed), t('Bytes the file takes in the data region; equals the unpacked size for stored files.', 'Dosyanın veri bölgesinde kapladığı byte; saklanmış dosyalarda açılmış boyuta eşittir.'));
    p = B.add(p, 4, 'len', t('Data offset', 'Veri ofseti'), hx(off), t('Where the file starts, from the start of the archive.', 'Dosyanın arşivin başından itibaren başladığı yer.'));
    if (off + packed > s) B.bad(off >= b.length);
    else files.push({ name, z: flag === 1, o: off, n: packed, u: unp });
  }
  if (p < end) B.add(p, end - p, 'dat', k < count ? t('More entries', 'Diğer girdiler') : t('Unknown', 'Bilinmeyen'), by(end - p), k < count ? t(`Only the first ${MAX_ENTRIES} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ENTRIES} girdi tek tek gösterilir.`) : t('Bytes inside the tree size that no entry uses.', 'Ağaç boyutunun içinde olup hiçbir girdinin kullanmadığı byte’lar.'));
  if (k < count && p + 4 > end) B.short(end);

  B.group(t('File data', 'Dosya verisi'));
  for (const f of files) {
    const label = `${f.name} · ${by(f.n)}`;
    if (!f.z || f.n < 6) {
      B.add(f.o, f.n, 'dat', f.z ? t('Compressed file', 'Sıkıştırılmış dosya') : t('Stored file', 'Saklanmış dosya'), label, t('File bytes exactly as extracted.', 'Dosyanın çıkarıldığı hâliyle byte’ları.'));
      continue;
    }
    const [cmf, flg] = [b[f.o]!, b[f.o + 1]!];
    B.add(f.o, 1, 'hdr', t('zlib CMF', 'zlib CMF'), `${hx(cmf)}: ${(cmf & 15) === 8 ? 'deflate' : t(`method ${cmf & 15}`, `yöntem ${cmf & 15}`)}, ${1 << ((cmf >> 4) + 8 - 10)} KiB ${t('window', 'pencere')}`, t(`Start of the zlib stream of ${f.name}: compression method and window size.`, `${f.name} zlib akışının başı: sıkıştırma yöntemi ve pencere boyutu.`));
    B.bits([
      { at: 0, w: 4, name: t('Method', 'Yöntem'), desc: t('8 is deflate.', '8 deflate’tir.') },
      { at: 4, w: 4, name: t('Window', 'Pencere'), desc: t('Base-2 logarithm of the window size minus 8.', 'Pencere boyutunun 2 tabanlı logaritmasının 8 eksiği.') },
    ]);
    const level = [t('fastest', 'en hızlı'), t('fast', 'hızlı'), t('default', 'varsayılan'), t('best', 'en iyi')][flg >> 6];
    B.add(f.o + 1, 1, 'hdr', t('zlib FLG', 'zlib FLG'), `${hx(flg)}: ${t(`level ${flg >> 6} (${level})`, `seviye ${flg >> 6} (${level})`)}, ${flg & 0x20 ? t('preset dictionary', 'hazır sözlük') : t('no dictionary', 'sözlük yok')}`, t('Check bits make CMF·256 + FLG a multiple of 31.', 'Denetim bitleri CMF·256 + FLG değerini 31’in katı yapar.'));
    B.bits([
      { at: 0, w: 5, name: t('Check bits', 'Denetim bitleri') },
      { at: 5, name: t('Preset dictionary', 'Hazır sözlük') },
      { at: 6, w: 2, name: t('Level', 'Seviye') },
    ]);
    if (((cmf << 8) | flg) % 31) B.bad();
    B.add(f.o + 2, f.n - 6, 'dat', t('Deflate data', 'Deflate verisi'), t(`${by(f.n - 6)}, unpacks to ${by(f.u)}`, `${by(f.n - 6)}; ${by(f.u)} olarak açılır`), t('The compressed file body.', 'Sıkıştırılmış dosya gövdesi.'));
    B.add(f.o + f.n - 4, 4, 'chk', t('Adler-32', 'Adler-32'), hx(reader(b, false).u32(f.o + f.n - 4)), t('Big-endian checksum of the unpacked bytes that ends every zlib stream.', 'Her zlib akışını bitiren, açılmış byte’ların big-endian sağlama değeri.'));
  }
  // bytes no entry points to; the earliest-offset field wins where entries overlap
  const used = files.map((f) => [f.o, f.o + f.n]).sort((a, c) => a[0]! - c[0]!);
  let q = 0;
  for (const [a, z] of [...used, [s, s]]) {
    if (a! > q) B.add(q, a! - q, 'dat', t('Unreferenced data', 'Başvurulmamış veri'), by(a! - q), t('Bytes in the data region that no directory entry points to.', 'Veri bölgesinde hiçbir dizin girdisinin işaret etmediği byte’lar.'));
    q = Math.max(q, z!);
  }

  B.group(t('Footer', 'Alt bilgi'));
  B.add(end, 4, 'len', t('Tree size', 'Ağaç boyutu'), by(end - s), t('Size of the directory tree including the file count; the tree starts this many bytes before the footer.', 'Dosya sayısı dahil dizin ağacının boyutu; ağaç alt bilgiden bu kadar byte önce başlar.'));
  B.add(end + 4, 4, 'len', t('Archive size', 'Arşiv boyutu'), `${by(b.length)} · ${t('matches the file', 'dosyayla eşleşiyor')}`, t('Total size of the .dat file; readers find the tree from it.', '.dat dosyasının toplam boyutu; okuyucular ağacı buradan bulur.'));
}
