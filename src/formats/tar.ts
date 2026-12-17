import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size as bytes } from '../core/model';
import type { Builder, Kind } from '../core/model';

const types = (t: T): Record<string, string> => ({
  '0': t('regular file', 'normal dosya'),
  '\0': t('regular file (old)', 'normal dosya (eski)'),
  '1': t('hard link', 'sabit bağlantı'),
  '2': t('symbolic link', 'sembolik bağlantı'),
  '3': t('character device', 'karakter aygıtı'),
  '4': t('block device', 'blok aygıtı'),
  '5': t('directory', 'dizin'),
  '6': 'FIFO',
  '7': t('contiguous file', 'bitişik dosya'),
  x: t('PAX extended header (next entry)', 'PAX genişletilmiş başlık (sonraki kayıt)'),
  g: t('PAX global header', 'PAX genel başlık'),
  L: t('GNU long name (next entry)', 'GNU uzun ad (sonraki kayıt)'),
  K: t('GNU long link name (next entry)', 'GNU uzun bağlantı adı (sonraki kayıt)'),
  D: t('GNU directory dump', 'GNU dizin dökümü'),
  M: t('GNU multi-volume continuation', 'GNU çok ciltli devam'),
  S: t('GNU sparse file', 'GNU seyrek dosya'),
  V: t('GNU volume label', 'GNU cilt etiketi'),
});
// these types carry no data blocks whatever the size field says (POSIX ustar)
const NO_DATA = '23456';

// shortcut: entries past MAX_ENTRIES show as trailing data, raise it if real archives hit the cap
const MAX_ENTRIES = 20000;
const MAX_PAX_RECORDS = 1000;
// longer names and PAX values are cut; PATH_MAX on Linux is 4096
const MAX_TEXT = 4096;
const UTF8 = new TextDecoder();
/** Entries the read-order tour walks one by one before it sums up the rest; the last one is walked too. */
const TOUR_ENTRIES = 3;

/** What the parser learned about one header, for the read-order tour. */
interface Entry { p: number; tf: string; name: string; prefix: string; kind: string; via: string; link: string; lvia: string; hsize: number; size: number; stored: number; actual: number; lone: number; text?: string; recs?: string[]; nrec?: number }

export function tar(b: Uint8Array, B: Builder) {
  const { t } = B;
  const TY = types(t);
  const r = reader(b, false);
  const cstr = (o: number, n: number) => {
    let z = o;
    while (z < o + n && b[z]) z++;
    return UTF8.decode(b.subarray(o, z));
  };
  // octal ASCII, or GNU base-256 when the high bit of the first byte is set
  const num = (o: number, n: number) => {
    if (b[o]! & 0x80) {
      let x = b[o]! & 0x3f;
      for (let i = o + 1; i < o + n; i++) x = x * 256 + b[i]!;
      return x;
    }
    let x = 0;
    let i = o;
    while (i < o + n && b[i] === 0x20) i++;
    for (; i < o + n && b[i]! >= 0x30 && b[i]! <= 0x37; i++) x = x * 8 + b[i]! - 0x30;
    return x;
  };
  const zero = (o: number) => {
    for (let i = o; i < o + 512; i++) if (b[i]) return false;
    return true;
  };
  const sum = (o: number) => {
    let s = 0;
    for (let i = o; i < o + 512; i++) s += i >= o + 148 && i < o + 156 ? 0x20 : b[i]!;
    return s;
  };
  const date = (x: number) => (x < 8.64e12 ? new Date(x * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : String(x));

  let p = 0;
  let longName = '';
  let paxPath = '';
  // link targets from a K entry or a pax linkpath record, kept for the tour only
  let longLink = '';
  let paxLink = '';
  let paxSize = -1;
  let zeros = 0;
  let trailing = false;
  const E: Entry[] = [];
  for (let k = 0; k < MAX_ENTRIES && p + 512 <= b.length; k++) {
    if (zero(p)) {
      if (zeros === 0) B.group(t('End of archive', 'Arşiv sonu'));
      B.add(p, 512, 'sig', t('End-of-archive block', 'Arşiv sonu bloğu'), t('512 zero bytes', '512 sıfır byte'), t('Two blocks of zeros mark the end of the archive.', 'Arka arkaya iki sıfır blok arşivin bittiğini gösterir.'));
      p += 512;
      if (++zeros === 2) break;
      continue;
    }
    const stored = num(p + 148, 8);
    const actual = sum(p);
    const magic = r.str(p + 257, 8);
    const posix = magic.startsWith('ustar\0');
    // old GNU format (GNU tar's default): 'ustar  \0' with no prefix field
    const gnu = magic === 'ustar  \0';
    const ustar = posix || gnu;
    // past the first header, a block that is neither ustar nor checksums correctly is trailing data, not an entry
    if (k > 0 && !ustar && stored !== actual) {
      trailing = true;
      break;
    }
    const lone = zeros ? p - 512 : -1;
    zeros = 0;

    const tf = String.fromCharCode(b[p + 156]!);
    const prefix = posix ? cstr(p + 345, 155) : '';
    const shortName = (prefix ? prefix + '/' : '') + cstr(p, 100);
    const name = longName || paxPath || shortName;
    const via = longName ? 'L' : paxPath ? 'x' : '';
    // a K entry may come before the L entry of the same file, so only a real entry takes the link target
    const meta = 'xgLK'.includes(tf);
    const link = meta ? '' : longLink || paxLink;
    const lvia = meta ? '' : longLink ? 'K' : paxLink ? 'x' : '';
    longName = paxPath = '';
    if (!meta) longLink = paxLink = '';
    B.group(t('Entry · ', 'Kayıt · ') + name);
    const hsize = num(p + 124, 12);
    const size = paxSize >= 0 ? paxSize : hsize;
    paxSize = -1;
    const e: Entry = { p, tf, name, prefix, kind: posix ? 'posix' : gnu ? 'gnu' : 'v7', via, link, lvia, hsize, size, stored, actual, lone };
    E.push(e);
    const f = (o: number, n: number, k: Kind, nm: string, val: unknown, desc = '') => B.add(p + o, n, k, nm, val, desc);
    const oct = t('Octal ASCII number, NUL or space terminated.', 'Sekizlik ASCII sayı, NUL ya da boşlukla biter.');
    f(0, 100, 'str', t('Name', 'Ad'), cstr(p, 100), t('Path of the entry; with ustar the prefix field holds the leading directories.', 'Kaydın yolu; ustar’da baştaki dizinler prefix alanında durur.'));
    f(100, 8, 'hdr', t('Mode', 'Kip'), num(p + 100, 8).toString(8).padStart(4, '0'), t('Permission bits in octal (e.g. 0644).', 'Sekizlik izin bitleri (ör. 0644).'));
    f(108, 8, 'hdr', 'UID', num(p + 108, 8), oct);
    f(116, 8, 'hdr', 'GID', num(p + 116, 8), oct);
    f(124, 12, 'len', t('Size', 'Boyut'), by(hsize) + (size !== hsize ? t(' · PAX size ', ' · PAX boyutu ') + size : ''), t('Length of the data that follows, in octal; base-256 if the high bit is set (GNU).', 'Ardından gelen verinin sekizlik uzunluğu; üst bit doluysa base-256 (GNU).'));
    f(136, 12, 'hdr', t('Modification time', 'Değişiklik zamanı'), date(num(p + 136, 12)), t('Unix time in octal.', 'Sekizlik Unix zamanı.'));
    f(148, 8, 'chk', t('Header checksum', 'Başlık sağlaması'), stored + (stored === actual ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t(
      'Sum of all 512 header bytes, counting this field as spaces. This site recomputes and compares it.',
      '512 başlık byte’ının toplamı; bu alan boşluk sayılır. Bu site yeniden hesaplayıp karşılaştırır.',
    ));
    if (stored !== actual) B.bad();
    f(156, 1, 'hdr', t('Type flag', 'Tür bayrağı'), JSON.stringify(tf).slice(1, -1) + ' · ' + (TY[tf] ?? t('unknown', 'bilinmiyor')));
    f(157, 100, 'str', t('Link name', 'Bağlantı adı'), cstr(p + 157, 100), t('Target of a hard or symbolic link.', 'Sabit ya da sembolik bağlantının hedefi.'));
    if (ustar) {
      f(257, 6, 'sig', t('Magic', 'İmza (magic)'), r.str(p + 257, 6).replace(/\0/g, '\\0'), t('“ustar\\0” for POSIX ustar/pax, “ustar ” for old GNU tar.', 'POSIX ustar/pax için “ustar\\0”, eski GNU tar için “ustar ”.'));
      f(263, 2, 'hdr', t('Version', 'Sürüm'), r.str(p + 263, 2).replace(/\0/g, '\\0'), t('“00” in POSIX archives, “ \\0” in old GNU ones.', 'POSIX arşivlerinde “00”, eski GNU arşivlerinde “ \\0”.'));
      f(265, 32, 'str', t('User name', 'Kullanıcı adı'), cstr(p + 265, 32));
      f(297, 32, 'str', t('Group name', 'Grup adı'), cstr(p + 297, 32));
      f(329, 8, 'hdr', t('Device major', 'Ana aygıt numarası'), num(p + 329, 8), t('For character and block devices.', 'Karakter ve blok aygıtları için.'));
      f(337, 8, 'hdr', t('Device minor', 'Alt aygıt numarası'), num(p + 337, 8));
    }
    if (gnu) {
      f(345, 12, 'hdr', t('Access time', 'Erişim zamanı'), date(num(p + 345, 12)), t('GNU: Unix time in octal, usually zero.', 'GNU: sekizlik Unix zamanı, çoğunlukla sıfır.'));
      f(357, 12, 'hdr', t('Change time', 'Durum değişikliği zamanı'), date(num(p + 357, 12)), t('GNU: Unix time in octal, usually zero.', 'GNU: sekizlik Unix zamanı, çoğunlukla sıfır.'));
      f(369, 143, 'dat', t('GNU sparse fields', 'GNU seyrek dosya alanları'), by(143), t('Multi-volume offset, four sparse map entries, the extension flag, the real size and padding; zero for ordinary files.', 'Çok ciltli ofset, dört seyrek harita girdisi, uzantı bayrağı, gerçek boyut ve dolgu; sıradan dosyalarda sıfırdır.'));
    }
    if (posix) {
      f(345, 155, 'str', t('Prefix', 'Önek'), prefix, t('Leading directories of a long path; joined to the name with “/”.', 'Uzun bir yolun baştaki dizinleri; ada “/” ile eklenir.'));
      f(500, 12, 'dat', t('Padding', 'Dolgu'), by(12), t('Fills the header to 512 bytes.', 'Başlığı 512 byte’a tamamlar.'));
    }
    if (!ustar) f(257, 255, 'dat', t('Padding (pre-POSIX header)', 'Dolgu (POSIX öncesi başlık)'), by(255), t('Old V7 headers end at byte 257; the rest is zero.', 'Eski V7 başlıkları 257. byte’ta biter; gerisi sıfırdır.'));

    const d = p + 512;
    const n = NO_DATA.includes(tf) ? 0 : Math.min(size, b.length - d);
    if (n > 0) {
      if (tf === 'x' || tf === 'g') {
        const o = pax(d, n);
        e.recs = o.recs;
        e.nrec = o.nrec;
        paxPath = o.path;
        paxLink = o.link;
        if (tf === 'x') paxSize = o.size;
      } else if (tf === 'L' || tf === 'K') {
        const s = cstr(d, Math.min(n, MAX_TEXT));
        if (tf === 'L') longName = s;
        else longLink = s;
        e.text = s;
        B.add(d, n, 'str', tf === 'L' ? t('Long name', 'Uzun ad') : t('Long link name', 'Uzun bağlantı adı'), s);
      } else B.add(d, n, 'dat', t('File data', 'Dosya verisi'), by(n), t('Contents of the file, stored as is.', 'Dosyanın içeriği, olduğu gibi saklanır.'));
      const z = Math.min(d + Math.ceil(n / 512) * 512, b.length);
      if (z > d + n) B.add(d + n, z - d - n, 'dat', t('Block padding', 'Blok dolgusu'), by(z - d - n), t('Zeros up to the next 512-byte boundary.', 'Bir sonraki 512 byte sınırına kadar sıfırlar.'));
    }
    p = d + (n > 0 ? Math.ceil(size / 512) * 512 : 0);
    if (tf === 'g') paxPath = paxLink = '';
  }
  // POSIX ends an archive with two zero blocks; without them the last entry or the end was cut off
  if (zeros < 2 && !trailing && p + 512 > b.length) B.short(Math.min(p, b.length));
  const end = p;
  const capped = !trailing && zeros < 2 && p + 512 <= b.length;
  if (zeros === 2) {
    let z = p;
    while (z + 512 <= b.length && zero(z)) z += 512;
    if (z > p) B.add(p, z - p, 'dat', t('Record padding', 'Kayıt dolgusu'), by(z - p), t('Zero blocks that fill the last record; tar writes in records of 20 blocks (10240 bytes) by default.', 'Son kaydı dolduran sıfır bloklar; tar varsayılan olarak 20 bloklu (10240 byte) kayıtlar halinde yazar.'));
    p = z;
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Artık veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Artık veri'), by(b.length - p), t('Bytes after the last entry that are not tar blocks.', 'Son kayıttan sonra gelen, tar bloğu olmayan byte’lar.'));
    B.trailing?.();
  }
  tour(end, p, capped);

  /** Maps "LEN key=value\n" records; returns the path and size overrides (-1: none). */
  function pax(d: number, n: number) {
    let q = d;
    let path = '';
    let link = '';
    let size = -1;
    const recs: string[] = [];
    let nrec = 0;
    const z = d + n;
    for (let k = 0; k < MAX_PAX_RECORDS && q < z; k++) {
      let len = 0;
      let i = q;
      while (i < z && i - q < 20 && b[i]! >= 0x30 && b[i]! <= 0x39) len = len * 10 + b[i++]! - 0x30;
      if (b[i] !== 0x20 || len <= i - q || q + len > z) break;
      const rec = UTF8.decode(b.subarray(i + 1, Math.min(q + len - 1, i + 1 + MAX_TEXT)));
      const eq = rec.indexOf('=');
      const key = rec.slice(0, eq);
      if (key === 'path') path = rec.slice(eq + 1);
      if (key === 'linkpath') link = rec.slice(eq + 1);
      // size overrides the octal field for files of 8 GiB and more
      if (key === 'size' && /^\d+$/.test(rec.slice(eq + 1))) size = Number(rec.slice(eq + 1));
      if (nrec++ < 2) recs.push(rec);
      B.add(q, len, 'str', t('PAX record', 'PAX kaydı'), rec, t('“length key=value\\n”; overrides the matching header field of the next entry (or all entries for a global header).', '“uzunluk anahtar=değer\\n”; sonraki kaydın (genel başlıkta tüm kayıtların) ilgili başlık alanını geçersiz kılar.'));
      q += len;
    }
    if (q < z) B.add(q, z - q, 'dat', t('PAX data', 'PAX verisi'), by(z - q), t('Bytes that do not form a valid PAX record.', 'Geçerli bir PAX kaydı oluşturmayan byte’lar.'));
    return { path, link, size, recs, nrec };
  }

  /** Records how tar walks the archive: each header's checksum, type, name and size, the next header that size points to, and the end. */
  function tour(end: number, rest: number, capped: boolean) {
    const len = b.length;
    const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
    const cut = (s: string) => (s.length > 80 ? s.slice(0, 40) + '…' + s.slice(-30) : s);
    const digits = (o: number, n: number) => cstr(o, n).replace(/[^ -~]/g, '·').trim();
    // a base-256 field or a pax record can hold more than a double counts exactly
    const big = (x: number) => (x > Number.MAX_SAFE_INTEGER ? t('over 2^53 bytes', '2^53 byte’tan fazla') : bytes(t, x));
    const blocks = (x: number) => t(`${num(x)} block${x === 1 ? '' : 's'}`, `${num(x)} blok`);
    let kind = '';
    let lastCut = false;

    const walk = (e: Entry, i: number) => {
      const { p, tf } = e;
      const d = p + 512;
      const ok = e.stored === e.actual;
      // GNU tar also accepts the sum of signed bytes (old Sun tar)
      const signed = !ok && e.stored === e.actual - 256 * b.subarray(p, p + 512).filter((x, j) => x > 127 && (j < 148 || j >= 156)).length;
      B.step(p, 512, (e.lone >= 0
        ? t(`After the single zero block at ${hx(e.lone)}, where GNU tar stops unless run with -i, read the header at ${hx(p)}`, `${hx(e.lone)} konumundaki tek sıfır bloktan sonra (GNU tar -i verilmedikçe orada durur) ${hx(p)} konumundaki başlığı oku`)
        : i === 0 ? t(`Read the first 512-byte header at ${hx(p)}`, `${hx(p)} konumundaki ilk 512 byte’lık başlığı oku`) : t(`Read the next header at ${hx(p)}`, `${hx(p)} konumundaki sonraki başlığı oku`)) + t(
        ` and check its checksum first: the field at ${hx(p + 148)} holds octal ${digits(p + 148, 8)} = ${num(e.stored)}, and the sum of all 512 bytes, with that field counted as 8 spaces, is ${num(e.actual)}: ${ok ? 'they match.' : signed ? 'they differ, but the field equals the sum with bytes read as signed, which some old tars wrote and GNU tar also accepts.' : 'they differ, so the header is damaged: GNU tar skips it (“Skipping to next header”) and tries each following block as a header.'}`,
        ` ve önce sağlamasını denetle: ${hx(p + 148)} konumundaki alan sekizlik ${digits(p + 148, 8)} = ${num(e.stored)} tutuyor; o alan 8 boşluk sayılınca 512 byte’ın toplamı ${num(e.actual)}: ${ok ? 'eşleşiyorlar.' : signed ? 'eşleşmiyorlar, ama alan, byte’lar işaretli okununca çıkan toplama eşit; bazı eski tar’lar böyle yazar, GNU tar da bunu kabul eder.' : 'eşleşmiyorlar, başlık bozuk: GNU tar onu atlar (“Skipping to next header”) ve ardından gelen her bloğu başlık olarak dener.'}`,
      ));

      if (e.kind !== kind) {
        kind = e.kind;
        const m = p + 257;
        B.step(m, 8, kind === 'posix'
          ? t(`The magic at ${hx(m)} is “ustar\\0” with version “${r.str(m + 6, 2).replace(/\0/g, '\\0')}”: POSIX ustar, so the 155-byte prefix at ${hx(p + 345)} is part of the path.`, `${hx(m)} konumundaki imza “ustar\\0”, sürüm “${r.str(m + 6, 2).replace(/\0/g, '\\0')}”: POSIX ustar; ${hx(p + 345)} konumundaki 155 byte’lık önek de yola dahildir.`)
          : kind === 'gnu'
            ? t(`The magic at ${hx(m)} is “ustar  \\0”: the old GNU format, which has no prefix field; GNU tar puts a longer name in an L entry instead.`, `${hx(m)} konumundaki imza “ustar  \\0”: eski GNU biçimi; önek alanı yoktur, GNU tar daha uzun bir adı onun yerine bir L kaydına koyar.`)
            : t(`There is no ustar magic at ${hx(m)}: a pre-POSIX (V7) header, so only the fields before it count.`, `${hx(m)} konumunda ustar imzası yok: POSIX öncesi (V7) bir başlık; yalnızca ondan önceki alanlar geçerlidir.`));
      }

      const field = cut(cstr(p, 100));
      const none = NO_DATA.includes(tf);
      B.step(p + 156, 1, t(`The typeflag at ${hx(p + 156)} is “${JSON.stringify(tf).slice(1, -1)}”: ${TY[tf] ?? 'unknown'}.`, `${hx(p + 156)} konumundaki tür bayrağı “${JSON.stringify(tf).slice(1, -1)}”: ${TY[tf] ?? 'bilinmiyor'}.`) + (
        tf === 'x' ? t(` Its records override fields of the next entry; the name field “${field}” is only a placeholder.`, ` Kayıtları sonraki kaydın alanlarını geçersiz kılar; ad alanındaki “${field}” yalnızca yer tutucu.`)
        : tf === 'g' ? t(' Its data holds pax records for every entry after it.', ' Verisi sonraki tüm kayıtlar için PAX kayıtları taşır.')
        : tf === 'L' ? t(` Its data is the full name of the next entry; the name field “${field}” is only a placeholder.`, ` Verisi sonraki kaydın tam adıdır; ad alanındaki “${field}” yalnızca yer tutucu.`)
        : tf === 'K' ? t(` Its data is the full link target of the next entry; the name field “${field}” is only a placeholder.`, ` Verisi sonraki kaydın tam bağlantı hedefidir; ad alanındaki “${field}” yalnızca yer tutucu.`)
        : none && e.hsize ? t(` Such an entry has no data blocks, so its size field (${num(e.hsize)}) is ignored.`, ` Böyle bir kaydın veri bloğu yoktur; boyut alanındaki ${num(e.hsize)} yok sayılır.`) : ''));

      if (!'xgLK'.includes(tf)) {
        const name = cut(e.name);
        if (e.via === 'L') B.step(p, 100, t(`The name field holds “${field}”, but the L entry before it gave the full name, and that wins: “${name}”.`, `Ad alanında “${field}” yazıyor; ama önceki L kaydı tam adı verdi ve geçerli olan o: “${name}”.`));
        else if (e.via) B.step(p, 100, t(`The name field holds “${field}”, but the path record of the pax header before it overrides it: “${name}”.`, `Ad alanında “${field}” yazıyor; ama önceki PAX başlığının path kaydı onu geçersiz kılar: “${name}”.`));
        else if (e.prefix) B.step(p + 345, 155, t(`Join the prefix at ${hx(p + 345)}, “${cut(e.prefix)}”, and the name, “${field}”, with “/”: “${name}”.`, `${hx(p + 345)} konumundaki öneki (“${cut(e.prefix)}”) ve adı (“${field}”) “/” ile birleştir: “${name}”.`));
        else B.step(p, 100, t(`Read the name: “${name}”.`, `Adı oku: “${name}”.`) + (e.kind === 'posix' ? t(' The prefix field is empty, so this is the whole path.', ' Önek alanı boş; yolun tamamı bu.') : ''));
        const lf = cut(cstr(p + 157, 100));
        if (tf === '1' || tf === '2') B.step(p + 157, 100, e.lvia
          ? t(`The link name field at ${hx(p + 157)} holds “${lf}”, but the ${e.lvia === 'K' ? 'K entry' : 'linkpath record of the pax header'} before it gave the target, and that wins: “${cut(e.link)}”.`, `${hx(p + 157)} konumundaki bağlantı adı alanında “${lf}” yazıyor; ama hedefi önceki ${e.lvia === 'K' ? 'K kaydı' : 'PAX başlığının linkpath kaydı'} verdi ve geçerli olan o: “${cut(e.link)}”.`)
          : t(`Read the link name at ${hx(p + 157)}: the entry points to “${lf}”.`, `${hx(p + 157)} konumundaki bağlantı adını oku: kayıt “${lf}” hedefini gösterir.`));
      }

      const lead = b[p + 124]! & 0x80
        ? t(`The size field at ${hx(p + 124)} starts with ${hx(b[p + 124]!)}, high bit set: GNU base-256, not octal, so the size is ${big(e.hsize)}.`, `${hx(p + 124)} konumundaki boyut alanı ${hx(b[p + 124]!)} ile başlıyor, üst bit dolu: sekizlik değil, GNU base-256; boyut ${big(e.hsize)}.`)
        : t(`The size field at ${hx(p + 124)} is octal ${digits(p + 124, 12)} = ${big(e.hsize)}.`, `${hx(p + 124)} konumundaki boyut alanı sekizlik ${digits(p + 124, 12)} = ${big(e.hsize)}.`);
      const over = e.size !== e.hsize ? t(` The pax size record before it overrides that: ${big(e.size)}.`, ` Önceki PAX başlığının size kaydı bunu geçersiz kılar: ${big(e.size)}.`) : '';
      const nb = none ? 0 : Math.ceil(e.size / 512);
      const next = d + nb * 512;
      lastCut = nb > 0 && d + e.size > len;
      B.step(p + 124, 12, lead + over + (!nb
        ? t(` No data blocks, so the next header is at ${hx(p)} + 512 = ${hx(d)}.`, ` Veri bloğu yok; sonraki başlık ${hx(p)} + 512 = ${hx(d)} konumunda.`)
        : lastCut
          ? t(` The data needs ${big(e.size)} from ${hx(d)}, but the file ends at ${hx(len)}: the entry is cut.`, ` Veri ${hx(d)} konumundan itibaren ${big(e.size)} ister, ama dosya ${hx(len)} konumunda bitiyor: kayıt yarıda kesilmiş.`)
          : t(` The data takes ${num(e.size)} / 512, rounded up, = ${blocks(nb)}, so the next header is at ${hx(p)} + 512 + ${num(nb)} × 512 = ${hx(next)}.`, ` Veri ${num(e.size)} / 512, yukarı yuvarlanınca ${blocks(nb)} tutar; sonraki başlık ${hx(p)} + 512 + ${num(nb)} × 512 = ${hx(next)} konumunda.`)));
      if (!nb || lastCut) return;

      const pad = e.size % 512;
      if (tf === 'x' || tf === 'g') {
        const recs = e.recs ?? [];
        const more = (e.nrec ?? 0) - recs.length;
        const list = recs.map((x) => `“${cut(x)}”`).join(', ');
        B.step(d, e.size, !recs.length
          ? t(`The ${bytes(t, e.size)} at ${hx(d)} should hold pax records, each “length key=value\\n”, but none is valid.`, `${hx(d)} konumundaki ${bytes(t, e.size)} PAX kayıtları taşımalı (her biri “uzunluk anahtar=değer\\n”), ama hiçbiri geçerli değil.`)
          : t(`Read the pax records at ${hx(d)}, each “length key=value\\n”: ${list}${more > 0 ? `, and ${num(more)} more` : ''}.`, `${hx(d)} konumundaki PAX kayıtlarını oku; her biri “uzunluk anahtar=değer\\n”: ${list}${more > 0 ? ` ve ${num(more)} kayıt daha` : ''}.`));
      } else if (tf === 'L' || tf === 'K') {
        const s = `“${cut(e.text ?? '')}”`;
        B.step(d, e.size, tf === 'L'
          ? t(`Read the long name at ${hx(d)}, ${bytes(t, e.size)}: ${s}. It replaces the name of the next entry.`, `${hx(d)} konumundaki uzun adı oku (${bytes(t, e.size)}): ${s}. Sonraki kaydın adının yerine geçer.`)
          : t(`Read the long link name at ${hx(d)}, ${bytes(t, e.size)}: ${s}. It replaces the link name of the next entry.`, `${hx(d)} konumundaki uzun bağlantı adını oku (${bytes(t, e.size)}): ${s}. Sonraki kaydın bağlantı adının yerine geçer.`));
      } else B.step(d, e.size, t(
        `The file’s ${bytes(t, e.size)} of data start at ${hx(d)}${pad && next <= len ? `; ${bytes(t, 512 - pad)} of padding fill the last block` : ''}.`,
        `Dosyanın ${bytes(t, e.size)}’lık verisi ${hx(d)} konumunda başlar${pad && next <= len ? `; son bloğu ${bytes(t, 512 - pad)} dolgu tamamlar` : ''}.`,
      ));
    };

    const last = E.length - 1;
    for (let i = 0; i <= last; i++) {
      if (i === TOUR_ENTRIES && last > TOUR_ENTRIES) {
        // the entries between are read the same way; only the last one is spelled out again
        const bad = E.slice(i, last).filter((e) => e.stored !== e.actual).length;
        const lone = E.slice(i, last).find((e) => e.lone >= 0)?.lone ?? -1;
        B.step(E[i]!.p, E[last]!.p - E[i]!.p, (last - i === 1
          ? t(`Entry ${i + 1}, “${cut(E[i]!.name)}”, is read the same way: checksum, type, name, size, then on to the next header.`, `${i + 1}. kayıt (“${cut(E[i]!.name)}”) da aynı biçimde okunur: sağlama, tür, ad, boyut, ardından sonraki başlık.`)
          : t(`Entries ${i + 1} to ${last} are read the same way: checksum, type, name, size, then on to the next header. The last entry starts at ${hx(E[last]!.p)}.`, `${i + 1}. ile ${last}. arasındaki kayıtlar aynı biçimde okunur: sağlama, tür, ad, boyut, ardından sonraki başlık. Son kayıt ${hx(E[last]!.p)} konumunda başlar.`))
          + (bad ? t(` In ${num(bad)} of them the checksum does not match.`, ` Bunların ${num(bad)} tanesinde sağlama eşleşmiyor.`) : '')
          + (lone >= 0 ? t(` Among them is a single zero block at ${hx(lone)}, where GNU tar stops unless run with -i.`, ` Aralarında ${hx(lone)} konumunda tek bir sıfır blok var; GNU tar -i verilmedikçe orada durur.`) : ''));
        i = last;
      }
      walk(E[i]!, i);
    }

    if (zeros === 2) {
      B.step(end - 1024, 1024, t(`Two blocks of zeros at ${hx(end - 1024)} and ${hx(end - 512)} mark the end of the archive: tar stops reading here.`, `${hx(end - 1024)} ve ${hx(end - 512)} konumlarındaki iki sıfır blok arşivin sonunu gösterir: tar okumayı burada bırakır.`));
      if (rest > end) B.step(end, rest - end, t(`The ${blocks((rest - end) / 512)} of zeros after them only pad the file to ${hx(rest)}; tar ignores them.`, `Ardından gelen ${blocks((rest - end) / 512)} sıfır, dosyayı yalnızca ${hx(rest)} konumuna dek doldurur; tar bunları yok sayar.`));
    } else if (zeros === 1) B.step(end - 512, 512, t(
      `A single block of zeros at ${hx(end - 512)}, where POSIX asks for two: GNU tar stops here with a warning about a lone zero block.${end >= len ? ' The file ends right after it, so the archive was probably cut.' : ''}`,
      `${hx(end - 512)} konumunda tek bir sıfır blok var, POSIX ise iki ister: GNU tar burada tek sıfır blok uyarısıyla durur.${end >= len ? ' Dosya hemen ardından bitiyor; arşiv büyük olasılıkla yarıda kesilmiş.' : ''}`,
    ));
    else if (capped) B.step(end, 512, t(`This site reads at most ${num(MAX_ENTRIES)} headers and stops at ${hx(end)}.`, `Bu site en çok ${num(MAX_ENTRIES)} başlık okur ve ${hx(end)} konumunda durur.`));
    else if (trailing) B.step(end, len - end, t(
      `The block at ${hx(end)} has no ustar magic and its checksum does not match, so it is no tar header, and the two zero blocks that end an archive never came. The ${bytes(t, len - end)} from here are not tar data.`,
      `${hx(end)} konumundaki blokta ustar imzası yok, sağlaması da tutmuyor; yani bir tar başlığı değil ve arşivi bitiren iki sıfır blok hiç gelmedi. Buradan sonraki ${bytes(t, len - end)} tar verisi değil.`,
    ));
    else if (end < len) B.step(end, len - end, t(
      `Only ${bytes(t, len - end)} are left at ${hx(end)}, fewer than a 512-byte header, and no zero blocks closed the archive: it was cut.`,
      `${hx(end)} konumunda yalnızca ${bytes(t, len - end)} kaldı; 512 byte’lık bir başlıktan az, arşivi kapatan sıfır bloklar da yok: arşiv yarıda kesilmiş.`,
    ));
    else if (E.length && !lastCut) B.step(E[last]!.p, len - E[last]!.p, t(
      `The file ends at ${hx(len)} without the two zero blocks that close an archive${end > len ? ', before the last data block is filled to 512 bytes' : ''}: it was probably cut.`,
      `Dosya, arşivi kapatan iki sıfır blok olmadan ${hx(len)} konumunda bitiyor${end > len ? '; son veri bloğu 512 byte’a tamamlanmadan' : ''}: büyük olasılıkla yarıda kesilmiş.`,
    ));
    if (zeros && rest < len) B.step(rest, len - rest, t(`The ${bytes(t, len - rest)} after the end of the archive are not tar blocks; tar does not read them.`, `Arşiv sonundan sonraki ${bytes(t, len - rest)} tar bloğu değil; tar bunları okumaz.`));
  }
}
