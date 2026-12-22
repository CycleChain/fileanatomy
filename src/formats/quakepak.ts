import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size } from '../core/model';

const HDR = 12;
const ENTRY = 64;
const NAME = 56;
/** Archives with at most this many entries are walked entry by entry; longer ones by the first, a summary and the last. */
const TOUR_ENTRIES = 5;
/** Directory entries mapped one by one; the rest of a longer directory is one field. */
const MAX_ROWS = 20_000;

/** Largest directory offset (512 MB) and entry count believed when the directory lies past the end of the file; text after “PACK” reads as a larger offset. */
const FAR = 0x20000000;
const MANY = 65_536;

/** 'PACK', a directory length that is a whole number of 64-byte entries, and a directory after the header. One past the end of the file is a cut PAK, unless the bytes are a Git pack: big-endian version 2 or 3. */
export function quakepakMatch(b: Uint8Array) {
  if (b.length < HDR || !at(b, 0, 'PACK')) return false;
  const r = reader(b, true);
  const o = r.u32(4);
  const n = r.u32(8);
  if (n % ENTRY || o < HDR) return false;
  return o + n <= b.length || (n > 0 && n <= MANY * ENTRY && o < FAR && o !== 0x02000000 && o !== 0x03000000);
}

/** The text of a file when every byte is printable ASCII or whitespace, quoted, first 40 characters. */
const preview = (b: Uint8Array, o: number, n: number) => {
  const s = b.subarray(o, Math.min(o + n, o + 40, b.length));
  if (!s.length || s.some((c) => (c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c > 0x7e)) return '';
  return ` · ${JSON.stringify(String.fromCharCode(...s))}${n > 40 ? '…' : ''}`;
};

const hexes = (b: Uint8Array, o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');

/** From the directory to the first file's bytes, then every file against the archive. */
function tour(b: Uint8Array, B: Builder, files: { i: number; name: string; off: number; size: number }[], dir: number, dirLen: number) {
  const { t } = B;
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const label = (s: string) => (s ? `“${s}”` : t('(no name)', '(adsız)'));
  const n = Math.floor(dirLen / ENTRY);
  const fit = files.length;
  const dirEnd = dir + n * ENTRY;
  const live = files.filter((f) => f.size && f.off < len).map((f) => ({ f, o: f.off, z: Math.min(f.off + f.size, len) }));
  B.step(dir, fit < n ? len - dir : n * ENTRY, fit < n
    ? t(`Jump to ${hx(dir)} and read the directory: ${num(n)} ${n === 1 ? 'entry' : 'entries'} of 64 bytes. ${fit ? `Only ${num(fit)} ${fit === 1 ? 'fits' : 'fit'}` : 'None fits'} before the end of the file at ${hx(len)}, so the directory is cut.`, `${hx(dir)} konumuna atla ve dizini oku: 64 byte’lık ${num(n)} girdi. Dosyanın ${hx(len)} konumundaki sonundan önce ${fit ? `yalnızca ${num(fit)} tanesi sığıyor` : 'hiçbiri sığmıyor'}; dizin kesik.`)
    : t(`Jump to ${hx(dir)} and read the directory in one go: ${num(n)} × 64 = ${num(n * ENTRY)} bytes, up to ${hx(dirEnd)}. Each entry is a name of 56 bytes padded with NUL bytes, then the file’s position and length, 4 bytes each.`, `${hx(dir)} konumuna atla ve dizini tek seferde oku: ${num(n)} × 64 = ${num(n * ENTRY)} byte, ${hx(dirEnd)} konumuna kadar. Her girdi NUL byte’larıyla doldurulmuş 56 byte’lık bir ad, ardından dosyanın 4’er byte’lık konumu ve uzunluğudur.`)
      + (dir === HDR ? (live.length && live.every((x) => x.o >= dirEnd) ? t(' It starts right after the header, so here the directory comes before the files.', ' Dizin başlığın hemen ardından başlıyor; bu dosyada dosyalardan önce geliyor.') : t(' It starts right after the header.', ' Dizin başlığın hemen ardından başlıyor.'))
        : dir + dirLen === len ? t(` ${hx(dir)} + ${num(dirLen)} = ${hx(len)}, the end of the file`, ` ${hx(dir)} + ${num(dirLen)} = ${hx(len)}, yani dosyanın sonu`) + (live.length && live.every((x) => x.f.off + x.f.size <= dir) ? t(': the directory comes last, after the files.', ': dizin dosyalardan sonra, en sonda geliyor.') : '.')
        : ''));
  if (!fit) return;

  const entry = (i: number) => {
    const f = files[i]!;
    const p = dir + i * ENTRY;
    let say = t(`Entry ${num(i + 1)} at ${hx(p)}${i === fit - 1 && fit > TOUR_ENTRIES ? (fit < n ? ', the last that fits' : ', the last') : ''}: the name ${label(f.name)}, file position ${hx(f.off)}, length ${size(t, f.size)}.`, `${hx(p)} konumundaki ${num(i + 1)}. girdi${i === fit - 1 && fit > TOUR_ENTRIES ? (fit < n ? ', sığan sonuncusu' : ', sonuncusu') : ''}: ad ${label(f.name)}, dosya konumu ${hx(f.off)}, uzunluk ${size(t, f.size)}.`);
    if (b.subarray(p, p + NAME).indexOf(0) < 0) say += t(' The name fills all 56 bytes with no NUL after it.', ' Ad 56 byte’ın hepsini dolduruyor, ardında NUL yok.');
    if (!f.size) return B.step(p, ENTRY, say + t(' A length of 0 is an empty file: there are no bytes to follow.', ' 0 uzunluk boş bir dosya demek: izlenecek byte yok.'));
    if (f.off >= len) return B.step(p, ENTRY, say + t(` That position is past the end of the file at ${hx(len)}: none of its bytes exist.`, ` Bu konum dosyanın ${hx(len)} konumundaki sonundan sonra: byte’larının hiçbiri yok.`));
    if (f.off < HDR) return B.step(p, ENTRY, say + t(' That position points into the 12-byte header, where no file can be.', ' Bu konum 12 byte’lık başlığın içini gösteriyor; orada dosya olamaz.'));
    B.step(p, ENTRY, say);
    const end = f.off + f.size;
    const text = preview(b, f.off, f.size);
    B.step(f.off, f.size, t(`Follow entry ${num(i + 1)} to ${hx(f.off)}: ${size(t, f.size)} up to ${hx(end)}, stored as is, with no compression.`, `${num(i + 1)}. girdiyi ${hx(f.off)} konumuna izle: ${hx(end)} konumuna kadar ${size(t, f.size)}, sıkıştırılmadan olduğu gibi saklanmış.`)
      + (end > len ? t(` The file ends at ${hx(len)}, so only ${size(t, len - f.off)} of it are here.`, ` Dosya ${hx(len)} konumunda bitiyor; yalnızca ${size(t, len - f.off)} kadarı mevcut.`) : '')
      + (f.off < dir + fit * ENTRY && end > dir ? t(' It overlaps the directory.', ' Dizinle çakışıyor.') : '')
      + (text ? t(` It starts as text: ${text.slice(3)}`, ` Metin olarak başlıyor: ${text.slice(3)}`) + (text.endsWith('…') ? '' : '.') : ''));
  };
  if (fit <= TOUR_ENTRIES) for (let i = 0; i < fit; i++) entry(i);
  else {
    entry(0);
    const mid = files.slice(1, fit - 1);
    const k = mid.filter((f) => f.size).length;
    B.step(dir + ENTRY, (fit - 2) * ENTRY, t(`Entries 2 to ${num(fit - 1)} follow the same layout: ${num(k)} with a length above 0, ${num(mid.length - k)} with length 0.`, `2–${num(fit - 1)}. girdiler aynı düzende: ${num(k)} tanesinin uzunluğu 0’dan büyük, ${num(mid.length - k)} tanesininki 0.`));
    entry(fit - 1);
  }

  // every file against the archive: past the end, overlaps, and bytes nothing points to
  const past = files.filter((f) => f.size && f.off + f.size > len).length;
  const spans = [{ o: 0, z: HDR }, { o: dir, z: fit < n ? len : dirEnd }, ...live].sort((a, c) => a.o - c.o || a.z - c.z);
  let top = 0;
  let ov = 0;
  let gap = 0;
  for (const s of spans) {
    if (s.o < top) ov++;
    else gap += s.o - top;
    top = Math.max(top, s.z);
  }
  if (live.length) {
    const last = live.reduce((a, c) => (c.f.off + c.f.size > a.f.off + a.f.size ? c : a));
    const end = last.f.off + last.f.size;
    B.step(last.o, last.z - last.o, t(`Check every file against the archive: the one that ends last is ${label(last.f.name)}, at ${hx(end)}, in a file of ${size(t, len)}.`, `Her dosyayı arşivle karşılaştır: en son biten ${label(last.f.name)}, ${hx(end)} konumunda; dosya ${size(t, len)}.`)
      + (past ? t(` ${num(past)} ${past === 1 ? 'file runs' : 'files run'} past the end of the archive.`, ` ${num(past)} dosya arşivin sonunu aşıyor.`) : t(' No file runs past the end of the archive.', ' Hiçbir dosya arşivin sonunu aşmıyor.'))
      + (ov ? t(` Files, the header and the directory overlap in ${num(ov)} ${ov === 1 ? 'place' : 'places'}.`, ` Dosyalar, başlık ve dizin ${num(ov)} yerde çakışıyor.`) : t(' None overlaps the header, the directory or another file.', ' Hiçbiri başlıkla, dizinle ya da başka bir dosyayla çakışmıyor.'))
      + (gap ? t(` ${size(t, gap)} between them belong to nothing.`, ` Aralarındaki ${size(t, gap)} hiçbir şeye ait değil.`) : ''));
  }
  if (top < len) B.step(top, len - top, t(`The last ${size(t, len - top)}, from ${hx(top)}, belong to no file and no directory entry: no entry points to them.`, `${hx(top)} konumundan başlayan son ${size(t, len - top)} hiçbir dosyaya ya da dizin girdisine ait değil: hiçbir girdi onlara işaret etmiyor.`));
}

export function quakepak(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const pack = at(b, 0, 'PACK');
  B.group(t('Header', 'Başlık'));
  if (len) B.step(0, Math.min(4, len), len < 4
    ? t(`The file is only ${size(t, len)} long: a PAK starts with the 4 letters PACK, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}: PAK 4 harflik PACK ile başlar, bu yüzden okunacak bir şey yok.`)
    : pack
      ? t('Check the first 4 bytes: “PACK”, the mark of a Quake PAK archive.', 'İlk 4 byte’ı denetle: “PACK”, Quake PAK arşivinin işareti.')
      : t(`Check the first 4 bytes: ${hexes(b, 0, 4)}, not PACK, so this is not a PAK archive.`, `İlk 4 byte’ı denetle: ${hexes(b, 0, 4)}; PACK değil, yani bu bir PAK arşivi değil.`));
  if (pack && len >= 4 && len < HDR) B.step(4, len - 4, t(`The header needs 12 bytes, the directory offset at 0x4 and the directory length at 0x8, but the file ends at ${hx(len)}: no directory can be found.`, `Başlık 12 byte ister, 0x4 konumunda dizin ofseti ve 0x8 konumunda dizin uzunluğu; ama dosya ${hx(len)} konumunda bitiyor: dizin bulunamaz.`));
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
  const n = Math.floor(dirLen / ENTRY);
  if (pack) {
    B.step(4, 4, t(`Read the directory offset at 0x4: ${hx(dirOff)}, counted from the start of the file.`, `0x4 konumundaki dizin ofsetini oku: dosyanın başından sayılan ${hx(dirOff)}.`));
    B.step(8, 4, t(`Read the directory length at 0x8: ${size(t, dirLen)}. Each entry is 64 bytes, so ${num(dirLen)} / 64 = ${num(n)} ${n === 1 ? 'entry' : 'entries'}.`, `0x8 konumundaki dizin uzunluğunu oku: ${size(t, dirLen)}. Her girdi 64 byte, yani ${num(dirLen)} / 64 = ${num(n)} girdi.`)
      + (dirLen % ENTRY ? t(` ${size(t, dirLen % ENTRY)} are left over: the length is not a whole number of entries, and those bytes belong to no entry.`, ` ${size(t, dirLen % ENTRY)} artıyor: uzunluk girdi boyutunun tam katı değil ve bu byte’lar hiçbir girdiye ait değil.`) : '')
      + (!n ? t(' With 0 entries the archive holds no files: there is nothing more to read.', ' 0 girdiyle arşivde hiç dosya yok: okunacak başka bir şey yok.')
        : dirOff < HDR ? t(` The offset ${hx(dirOff)} points into the 12-byte header, where no directory can be: the file is damaged.`, ` ${hx(dirOff)} ofseti 12 byte’lık başlığın içini gösteriyor; orada dizin olamaz: dosya bozuk.`)
        : dirOff >= len ? t(` The offset ${hx(dirOff)} points to or past the end of the file at ${hx(len)}: there is no directory, so no file can be found.`, ` ${hx(dirOff)} ofseti dosyanın ${hx(len)} konumundaki sonunu ya da ötesini gösteriyor: dizin yok, bu yüzden hiçbir dosya bulunamaz.`)
        : ''));
  }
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

  if (pack && n && dirOff >= HDR && dirOff < len) tour(b, B, files, dirOff, dirLen);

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
  if (p < b.length && dirLen && dirOff >= b.length) B.add(p, b.length - p, 'dat', t('File data', 'Dosya verisi'), by(b.length - p), t('The files’ bytes. The directory that names them lies past the end of the file, so they cannot be told apart.', 'Dosyaların byte’ları. Onları adlandıran dizin dosyanın sonundan ötede; bu yüzden birbirinden ayrılamazlar.'));
  else if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last file and the directory; no entry points to them.', 'Son dosya ve dizinden sonraki byte’lar; hiçbir girdi onlara işaret etmez.'));
    B.trailing();
  }
}
