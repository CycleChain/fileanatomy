import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size } from '../core/model';
import { adler32 } from '../site/decode';

/** Tree entries mapped one by one; the rest of the tree is one field. */
const MAX_ENTRIES = 5_000;
/** Bytes of the fixed header plus the DATA marker that headerSize counts on top of the tree. */
const FIXED = 16;
/** Tree entries the tour reads one by one before it summarises the rest. */
const TOUR_ENTRIES = 12;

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
  /** Offset and raw value of the data position field. */
  at: number;
  raw: number;
  wide: boolean;
  /** Adler-32 of the stored bytes, when they are all in the file. */
  got?: number;
}

/** One tree entry as the tour reads it: flags -1 when the tree ends before them, count -1 for a file. */
interface Ent {
  p: number;
  name: string;
  path: string;
  n: number;
  fl: number;
  c: number;
  fit: number;
  cut: boolean;
  f?: Entry;
}

export function heapspak(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);

  B.group(t('Header', 'Başlık'));
  if (b.length < 12) {
    B.add(0, b.length, 'hdr', t('Header', 'Başlık'), by(b.length));
    if (b.length) B.step(0, b.length, t(`The file is only ${size(t, b.length)} long: the fixed header alone needs 12 bytes, so there is no tree to read.`, `Dosya yalnızca ${size(t, b.length)}: sabit başlık tek başına 12 byte ister, bu yüzden okunacak ağaç yok.`));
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
  const ents: Ent[] = [];
  let more = -1;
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
      more = p;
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
    const ent: Ent = { p, name, path, n, fl, c: -1, fit: 0, cut: fl < 0 };
    ents.push(ent);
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
      ent.cut = true;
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
      ent.c = c;
      ent.fit = fit;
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
    const a = hs + pos;
    const got = okPos && a + size <= b.length ? adler32(b.subarray(a, a + size)) : undefined;
    const ok = got === undefined ? undefined : got === sum;
    ent.f = { path, pos: okPos ? pos : -1, size, sum, chk: p, at: p - 4 - (wide ? 8 : 4), raw: pos, wide, got };
    files.push(ent.f);
    B.add(p, 4, 'chk', t('Checksum', 'Sağlama toplamı'), hx(sum) + (ok === undefined ? '' : ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t('Adler-32 of the file’s bytes, computed by the Heaps pak builder.', 'Dosya byte’larının Adler-32 değeri; Heaps pak oluşturucusu hesaplar.'));
    if (ok === false) B.bad();
    p += 4;
  }

  B.group(t('Data', 'Veri'));
  const m = mark >= p ? mark : p;
  if (p < m && m <= b.length) B.add(p, m - p, 'dat', t('Alignment padding', 'Hizalama dolgusu'), by(m - p), t('Zero bytes that the writer adds when it aligns the data, so the header size is a multiple of the alignment.', 'Yazıcının veriyi hizalarken eklediği sıfır byte’lar; başlık boyutu hizalamanın katı olur.'));
  tour(b, B, hs, ds, mark, ents, files, more >= 0 ? more : p, lim, more >= 0);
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

/**
 * The read-order tour, as hxd.fmt.pak.Reader reads: the fixed header, the tree out of the header block, the DATA marker,
 * then a file's bytes at header size + data position.
 */
function tour(b: Uint8Array, B: Builder, hs: number, ds: number, mark: number, ents: Ent[], files: Entry[], end: number, lim: number, more: boolean) {
  const { t } = B;
  const len = b.length;
  B.step(0, 3, at(b, 0, 'PAK')
    ? t('Check the first 3 bytes: “PAK”, a Heaps resource pak.', 'İlk 3 byte’ı denetle: “PAK”, bir Heaps kaynak pak’ı.')
    : t('Check the first 3 bytes: they should read “PAK”, but they do not.', 'İlk 3 byte’ı denetle: “PAK” olmaları gerekir, ama değiller.'));
  B.step(3, 1, t(`Read the version byte at 0x3: ${b[3]}.`, `0x3 konumundaki sürüm byte’ını oku: ${b[3]}.`));
  const okHs = mark >= 0;
  B.step(4, 4, okHs
    ? t(`Read the header size at 0x4: ${hs}. The tree is the next ${hs} − 16 = ${size(t, hs - 16)}, between the 12-byte header and the 4-byte DATA marker at ${hs} − 4 = ${hx(mark)}; file data starts at ${hx(hs)}.`,
      `0x4 konumundaki başlık boyutunu oku: ${hs}. Ağaç, ardından gelen ${hs} − 16 = ${size(t, hs - 16)}’ı kaplar; 12 byte’lık başlık ile ${hs} − 4 = ${hx(mark)} konumundaki 4 byte’lık DATA işaretçisi arasında durur. Dosya verisi ${hx(hs)} konumunda başlar.`)
    : t(`Read the header size at 0x4: ${hs}. That is less than 22, too small for the 12 header bytes, the smallest root entry and the DATA marker, so it cannot say where the data starts.`,
      `0x4 konumundaki başlık boyutunu oku: ${hs}. Bu 22’den küçük; 12 başlık byte’ına, en küçük kök girdiye ve DATA işaretçisine yetmez, bu yüzden verinin nerede başladığını söyleyemez.`));
  const de = hs + ds;
  B.step(8, 4, t(`Read the data size at 0x8: ${size(t, ds)}.`, `0x8 konumundaki veri boyutunu oku: ${size(t, ds)}.`) + (!okHs ? '' : de === len
    ? t(` The data area runs from ${hx(hs)} to ${hs} + ${ds} = ${hx(de)}, the end of the file.`, ` Veri alanı ${hx(hs)} konumundan ${hs} + ${ds} = ${hx(de)} konumuna, dosyanın sonuna kadar uzanır.`)
    : de < len
      ? t(` The data area runs from ${hx(hs)} to ${hs} + ${ds} = ${hx(de)}; the file goes on to ${hx(len)}.`, ` Veri alanı ${hx(hs)} konumundan ${hs} + ${ds} = ${hx(de)} konumuna uzanır; dosya ${hx(len)} konumuna kadar sürer.`)
      : t(` The data area should run from ${hx(hs)} to ${hs} + ${ds} = ${hx(de)}, but the file ends at ${hx(len)}: ${size(t, de - len)} are missing.`, ` Veri alanı ${hx(hs)} konumundan ${hs} + ${ds} = ${hx(de)} konumuna uzanmalı, ama dosya ${hx(len)} konumunda bitiyor: ${size(t, de - len)} eksik.`)));

  // past 2^53 a double no longer prints as its exact integer
  const num = (x: number) => Number.isSafeInteger(x) ? String(x) : t(`about ${x.toExponential(3)}`, `yaklaşık ${x.toExponential(3)}`);
  const raw = (f: Entry) => Number.isFinite(f.raw) ? num(f.raw) : f.raw ? t(`${f.raw < 0 ? '-' : ''}infinity`, `${f.raw < 0 ? '-' : ''}sonsuz`) : t('not a number', 'sayı değil');
  const stop = lim === len ? t('the file ends', 'dosya bitiyor') : t('the tree ends', 'ağaç bitiyor');
  const entry = (e: Ent) => {
    const name = e.n ? `“${e.name}”` : e === ents[0] ? t('no name (the root)', 'ad yok (kök)') : t('an empty name', 'boş ad');
    const path = e.path !== e.name ? t(` (path ${e.path})`, ` (yol ${e.path})`) : '';
    const head = t(`Read the entry at ${hx(e.p)}: name length ${e.n}, ${name}${path}`, `${hx(e.p)} konumundaki girdiyi oku: ad uzunluğu ${e.n}, ${name}${path}`);
    if (e.fl < 0) return head + t(`; then ${stop} at ${hx(lim)}, before its flags byte.`, `; ardından ${hx(lim)} konumunda, bayrak byte’ından önce ${stop}.`);
    const dir = (e.fl & 1) === 1;
    let s = head + t(`, flags ${hx(e.fl)}`, `, bayraklar ${hx(e.fl)}`);
    if (e.cut) s += dir
      ? t(`: a directory, but ${stop} at ${hx(lim)} before its entry count.`, `: bir dizin, ama girdi sayısından önce ${hx(lim)} konumunda ${stop}.`)
      : t(`: a file, but ${stop} at ${hx(lim)} before its position, size and checksum are complete.`, `: bir dosya, ama konumu, boyutu ve sağlama toplamı tamamlanmadan ${hx(lim)} konumunda ${stop}.`);
    else if (dir) s += !e.c
      ? t(': an empty directory, 0 entries.', ': boş bir dizin, 0 girdi.')
      : e.c > e.fit
        ? t(`: a directory that claims ${e.c} entries, but at 6 bytes or more each only ${e.fit} fit in the tree.`, `: ${e.c} girdi bildiren bir dizin, ama her biri en az 6 byte olduğundan ağaca yalnızca ${e.fit} tanesi sığar.`)
        : t(e.c === 1 ? ': a directory with 1 entry, which follows right after it.' : `: a directory with ${e.c} entries, which follow right after it.`, `: ${e.c} girdili bir dizin; ${e.c === 1 ? 'girdisi' : 'girdileri'} hemen ardından gelir.`);
    else {
      const f = e.f!;
      s += f.wide
        ? t(`: a file whose data position is an 8-byte double (bit 1): ${raw(f)}`, `: veri konumu 8 byte’lık bir double olan bir dosya (bit 1): ${raw(f)}`)
        : t(`: a file with a 32-bit data position: ${raw(f)}`, `: 32 bit veri konumlu bir dosya: ${raw(f)}`);
      s += t(`, size ${size(t, f.size)}, Adler-32 checksum ${hx(f.sum)}.`, `, boyut ${size(t, f.size)}, Adler-32 sağlama toplamı ${hx(f.sum)}.`);
      if (f.pos < 0) s += t(' That position is not a whole, non-negative number of bytes.', ' Bu konum sıfır ya da pozitif bir tam byte sayısı değil.');
    }
    if (e.fl & ~3) s += t(` Bits other than 0 and 1 are set; the format leaves them unused.`, ` 0 ve 1 dışındaki bitler açık; biçim onları kullanmaz.`);
    return s;
  };
  const z = (i: number) => ents[i + 1]?.p ?? end;
  const N = ents.length;
  const one = Math.min(N, TOUR_ENTRIES);
  for (let i = 0; i < one; i++) B.step(ents[i]!.p, z(i) - ents[i]!.p, entry(ents[i]!));
  if (N > one) {
    if (N - 1 > one) {
      const mid = ents.slice(one, N - 1);
      const d = mid.filter((e) => e.c >= 0).length;
      B.step(mid[0]!.p, ents[N - 1]!.p - mid[0]!.p, t(`Entries ${one + 1} to ${N - 1} follow the same layout: ${d} ${d === 1 ? 'directory' : 'directories'} and ${mid.length - d} ${mid.length - d === 1 ? 'file' : 'files'}.`, `${one + 1}–${N - 1}. girdiler aynı düzende: ${d} dizin ve ${mid.length - d} dosya.`));
    }
    B.step(ents[N - 1]!.p, z(N - 1) - ents[N - 1]!.p, (more ? t(`Entry number ${N}. `, `${N}. girdi. `) : t(`The last entry, number ${N}. `, `Son girdi, ${N}. girdi. `)) + entry(ents[N - 1]!));
  }
  if (more && end < lim) B.step(end, lim - end, t(`Only the first ${MAX_ENTRIES.toLocaleString('en')} entries are read one by one here; the tree goes on to ${hx(lim)}.`, `Burada yalnızca ilk ${MAX_ENTRIES.toLocaleString('tr')} girdi tek tek okunur; ağaç ${hx(lim)} konumuna kadar sürer.`));
  if (more) end = lim;
  if (!okHs) return;
  if (end < mark && mark <= len) {
    const zero = b.subarray(end, mark).every((x) => x === 0);
    B.step(end, mark - end, zero
      ? t(`Skip the ${size(t, mark - end)} from ${hx(end)} to the DATA marker: zero bytes that align the data.`, `${hx(end)} konumundan DATA işaretçisine kadar olan ${size(t, mark - end)}’ı atla: veriyi hizalayan sıfır byte’lar.`)
      : t(`The ${size(t, mark - end)} from ${hx(end)} to the DATA marker are not zero, and no entry describes them.`, `${hx(end)} konumundan DATA işaretçisine kadar olan ${size(t, mark - end)} sıfır değil ve hiçbir girdi onları tanımlamıyor.`));
  }
  if (mark >= len) {
    B.step(4, 4, t(`The DATA marker should be at ${hs} − 4 = ${hx(mark)}, but the file ends at ${hx(len)}: none of the data is here.`, `DATA işaretçisi ${hs} − 4 = ${hx(mark)} konumunda olmalı, ama dosya ${hx(len)} konumunda bitiyor: verinin hiçbiri burada değil.`));
    return;
  }
  const none = files.length ? '' : t(' The tree names no file, so there is nothing more to read.', ' Ağaç hiçbir dosya adı vermiyor, bu yüzden okunacak başka bir şey yok.');
  B.step(mark, 4, (mark + 4 > len
    ? t(`Check the bytes at ${hs} − 4 = ${hx(mark)}: the file ends before the 4-byte DATA marker is complete.`, `${hs} − 4 = ${hx(mark)} konumundaki byte’ları denetle: dosya 4 byte’lık DATA işaretçisi tamamlanmadan bitiyor.`)
    : at(b, mark, 'DATA')
      ? t(`Check the 4 bytes at ${hs} − 4 = ${hx(mark)}: “DATA” closes the header.`, `${hs} − 4 = ${hx(mark)} konumundaki 4 byte’ı denetle: “DATA” başlığı kapatır.`)
      : t(`Check the 4 bytes at ${hs} − 4 = ${hx(mark)}: they should read “DATA”, but they do not, so the header size or the tree is wrong.`, `${hs} − 4 = ${hx(mark)} konumundaki 4 byte’ı denetle: “DATA” olmaları gerekir, ama değiller; başlık boyutu ya da ağaç hatalı.`)) + none);
  if (!files.length) return;

  const sum = (f: Entry) => f.got === undefined
    ? t(` The file holds only ${size(t, len - hs - f.pos)} of them, so the checksum cannot be checked.`, ` Dosya bunların yalnızca ${size(t, len - hs - f.pos)} kadarını içeriyor; sağlama toplamı denetlenemez.`)
    : f.got === f.sum
      ? t(` Their Adler-32 is ${hx(f.got)}, the stored checksum.`, ` Adler-32 değerleri ${hx(f.got)}, saklanan sağlama toplamıyla aynı.`)
      : t(` Their Adler-32 is ${hx(f.got)}, not the stored ${hx(f.sum)}.`, ` Adler-32 değerleri ${hx(f.got)}; saklanan ${hx(f.sum)} değil.`);
  const past = (f: Entry) => f.pos + f.size > ds ? t(` They run past the data size of ${ds}.`, ` ${ds} byte’lık veri boyutunun ötesine taşarlar.`) : '';
  const plus = (p: number) => `${hs} + ${num(p)}` + (Number.isSafeInteger(hs + p) ? ` = ${hx(hs + p)}` : '');
  const f = files[0]!;
  const a = hs + f.pos;
  const w = f.wide ? 8 : 4;
  if (f.pos < 0) B.step(f.at, w, t(`Open the first file, “${f.path}”: its data position ${raw(f)} is no byte offset, so there is nothing to read.`, `İlk dosyayı aç, “${f.path}”: veri konumu ${raw(f)} bir byte ofseti değil, bu yüzden okunacak bir şey yok.`));
  else if (!f.size) B.step(f.at, w, t(`Open the first file, “${f.path}”: its size is 0, so there are no bytes to read at ${plus(f.pos)}.`, `İlk dosyayı aç, “${f.path}”: boyutu 0, bu yüzden ${plus(f.pos)} konumunda okunacak byte yok.`));
  else if (a >= len) B.step(f.at, w, t(`Open the first file, “${f.path}”: data positions count from the end of the header, so it lies at ${plus(f.pos)}, past the end of the file at ${hx(len)}.`, `İlk dosyayı aç, “${f.path}”: veri konumları başlığın bitişinden sayılır, bu yüzden ${plus(f.pos)} konumunda, ${hx(len)} konumundaki dosya sonunun ötesinde durur.`));
  else B.step(a, f.size, t(`Open the first file, “${f.path}”: data positions count from the end of the header, so it lies at ${plus(f.pos)}. Read its ${size(t, f.size)}.`, `İlk dosyayı aç, “${f.path}”: veri konumları başlığın bitişinden sayılır, bu yüzden ${plus(f.pos)} konumunda durur. ${size(t, f.size)} veriyi oku.`) + (f.size ? sum(f) + past(f) : ''));

  // the other files are read the same way; the tour follows the one whose bytes end last
  let l: Entry | undefined;
  for (const x of files) if (x !== f && x.pos >= 0 && x.size && (!l || x.pos + x.size > l.pos + l.size)) l = x;
  if (l && hs + l.pos >= len) B.step(l.at, l.wide ? 8 : 4, t(`Read the other files the same way. Of them, the one whose bytes end last is “${l.path}”: it lies at ${plus(l.pos)}, past the end of the file at ${hx(len)}.`, `Diğer dosyaları da aynı şekilde oku. Bunlardan byte’ları en son biten “${l.path}”: ${plus(l.pos)} konumunda, ${hx(len)} konumundaki dosya sonunun ötesinde durur.`));
  else if (l) {
    const la = hs + l.pos;
    B.step(la, l.size, t(`Read the other files the same way. Of them, the one whose bytes end last is “${l.path}”: ${plus(l.pos)}, ${size(t, l.size)} up to ${hx(la + l.size)}.`, `Diğer dosyaları da aynı şekilde oku. Bunlardan byte’ları en son biten “${l.path}”: ${plus(l.pos)}, ${hx(la + l.size)} konumuna kadar ${size(t, l.size)}.`) + sum(l) + past(l));
  }
  if (de < len) B.step(de, len - de, t(`The data area ends at ${hs} + ${ds} = ${hx(de)}; the last ${size(t, len - de)} lie outside the data size the header gives.`, `Veri alanı ${hs} + ${ds} = ${hx(de)} konumunda biter; son ${size(t, len - de)} başlığın verdiği veri boyutunun dışında kalır.`));
}
