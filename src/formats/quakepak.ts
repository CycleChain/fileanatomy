import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

const HDR = 12;
const ENTRY = 64;
const NAME = 56;
/** Directory entries mapped one by one; the rest of a longer directory is one field. */
const MAX_ROWS = 20_000;

/** 'PACK', a directory length that is a whole number of 64-byte entries, and a directory after the header that ends inside the file. */
export function quakepakMatch(b: Uint8Array) {
  if (b.length < HDR || !at(b, 0, 'PACK')) return false;
  const r = reader(b, true);
  const o = r.u32(4);
  const n = r.u32(8);
  return n % ENTRY === 0 && o >= HDR && o + n <= b.length;
}

/** The text of a file when every byte is printable ASCII or whitespace, quoted, first 40 characters. */
const preview = (b: Uint8Array, o: number, n: number) => {
  const s = b.subarray(o, Math.min(o + n, o + 40, b.length));
  if (!s.length || s.some((c) => (c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c > 0x7e)) return '';
  return ` · ${JSON.stringify(String.fromCharCode(...s))}${n > 40 ? '…' : ''}`;
};

export function quakepak(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  B.group(t('Header', 'Başlık'));
  if (b.length < 4) {
    if (b.length) B.add(0, b.length, 'sig', t('Magic', 'Sihirli sayı'), t('cut', 'kesik'));
    return B.short(b.length);
  }
  B.add(0, 4, 'sig', t('Magic', 'Sihirli sayı'), String.fromCharCode(...b.subarray(0, 4)), t('The ASCII letters PACK; Quake and Quake II write the same header.', 'ASCII PACK harfleri; Quake ve Quake II aynı başlığı yazar.'));
  if (b.length < HDR) {
    B.add(4, b.length - 4, 'len', t('Directory offset', 'Dizin ofseti'), t('cut', 'kesik'));
    return B.short(b.length);
  }
  const dirOff = r.u32(4);
  const dirLen = r.u32(8);
  B.add(4, 4, 'len', t('Directory offset', 'Dizin ofseti'), hx(dirOff), t('Where the directory starts, from the start of the file (little-endian). The id tools write it after the files; any place after the 12-byte header works.', 'Dizinin dosya başından itibaren başladığı yer (little-endian). id araçları onu dosyalardan sonra yazar; 12 byte’lık başlıktan sonraki her yer olur.'));
  if (dirLen && dirOff >= b.length) B.bad(true);
  else if (dirLen && dirOff < HDR) B.bad();
  B.add(8, 4, 'len', t('Directory length', 'Dizin uzunluğu'), `${by(dirLen)} · ${t(`${Math.floor(dirLen / ENTRY)} entries`, `${Math.floor(dirLen / ENTRY)} girdi`)}`, t('Size of the directory in bytes; each entry is 64 bytes, so the file count is this divided by 64.', 'Dizinin byte cinsinden boyutu; her girdi 64 byte olduğundan dosya sayısı bunun 64’e bölümüdür.'));
  if (dirLen % ENTRY) B.bad();
  else if (dirOff + dirLen > b.length && dirOff < b.length) B.bad(true);

  const spans: [number, number][] = [[0, HDR]];
  const files: { i: number; name: string; off: number; size: number }[] = [];
  if (dirLen && dirOff >= HDR && dirOff < b.length) {
    B.group(t('Directory', 'Dizin'));
    const n = Math.floor(dirLen / ENTRY);
    const fit = Math.min(n, Math.floor((b.length - dirOff) / ENTRY));
    for (let i = 0; i < fit; i++) {
      const p = dirOff + i * ENTRY;
      const raw = b.subarray(p, p + NAME);
      const z = raw.indexOf(0);
      const name = String.fromCharCode(...raw.subarray(0, z < 0 ? NAME : z));
      const off = r.u32(p + NAME);
      const size = r.u32(p + NAME + 4);
      files.push({ i, name, off, size });
      if (i >= MAX_ROWS) continue;
      B.add(p, NAME, 'str', `${t('Entry', 'Girdi')} ${i} ${t('name', 'adı')}`, name, t('Path inside the archive with forward slashes, padded with NUL bytes to 56; the game looks files up by this path.', 'Arşiv içindeki yol, eğik çizgilerle, 56 byte’a NUL byte’larıyla doldurulmuş; oyun dosyaları bu yolla arar.'));
      if (z < 0) B.bad();
      B.add(p + NAME, 4, 'len', `${t('Entry', 'Girdi')} ${i} ${t('offset', 'ofseti')}`, hx(off), t('Where the file’s bytes start, from the start of the archive.', 'Dosyanın byte’larının arşiv başından itibaren başladığı yer.'));
      if (off >= b.length && size) B.bad(true);
      else if (off < HDR && size) B.bad();
      B.add(p + NAME + 4, 4, 'len', `${t('Entry', 'Girdi')} ${i} ${t('size', 'boyutu')}`, by(size), t('Length of the file in bytes; files are stored uncompressed.', 'Dosyanın byte cinsinden uzunluğu; dosyalar sıkıştırılmadan saklanır.'));
      if (off < b.length && off + size > b.length) B.bad(true);
    }
    if (fit > MAX_ROWS) B.add(dirOff + MAX_ROWS * ENTRY, (fit - MAX_ROWS) * ENTRY, 'len', t('More entries', 'Diğer girdiler'), t(`${fit - MAX_ROWS} entries`, `${fit - MAX_ROWS} girdi`), t(`Only the first ${MAX_ROWS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} girdi tek tek gösterilir.`));
    spans.push([dirOff, dirOff + fit * ENTRY]);
    if (fit < n) {
      if (dirOff + fit * ENTRY < b.length) B.add(dirOff + fit * ENTRY, b.length - dirOff - fit * ENTRY, 'len', t('Directory entry', 'Dizin girdisi'), t('cut', 'kesik'));
      spans.push([dirOff + fit * ENTRY, b.length]);
      B.short(b.length);
    }
  }

  // each file as its own group, named by its path; overlapping files keep the first mapping
  for (const f of files) {
    if (f.i >= MAX_ROWS || !f.size || f.off < HDR || f.off >= b.length) continue;
    B.group(f.name || `${t('Entry', 'Girdi')} ${f.i}`);
    B.add(f.off, f.size, 'dat', t('File data', 'Dosya verisi'), by(f.size) + preview(b, f.off, f.size), t('The file’s bytes, stored as they are on disk with no compression or checksum.', 'Dosyanın byte’ları; sıkıştırma ya da sağlama olmadan diskteki hâliyle saklanır.'));
    spans.push([f.off, Math.min(f.off + f.size, b.length)]);
    if (f.off + f.size > b.length) B.short(b.length);
  }

  // bytes neither the header, the directory nor a file covers
  spans.sort((a, c) => a[0] - c[0]);
  let p = 0;
  B.group(t('Unreferenced bytes', 'Başvurulmayan byte’lar'));
  for (const [o, z] of spans) {
    if (o > p) B.add(p, o - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(o - p), t('Bytes between the mapped parts that no directory entry points to: deleted or replaced files, or padding.', 'Gösterilen kısımlar arasında hiçbir dizin girdisinin işaret etmediği byte’lar: silinmiş ya da değiştirilmiş dosyalar veya dolgu.'));
    p = Math.max(p, z);
  }
  if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last file and the directory; no entry points to them.', 'Son dosya ve dizinden sonraki byte’lar; hiçbir girdi onlara işaret etmez.'));
    B.trailing();
  }
}
