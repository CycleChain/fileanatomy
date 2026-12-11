import { by, reader } from '../core/bytes';
import type { T } from '../core/i18n';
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
  let paxSize = -1;
  let zeros = 0;
  let trailing = false;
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
    zeros = 0;

    const tf = String.fromCharCode(b[p + 156]!);
    const prefix = posix ? cstr(p + 345, 155) : '';
    const shortName = (prefix ? prefix + '/' : '') + cstr(p, 100);
    const name = longName || paxPath || shortName;
    longName = paxPath = '';
    B.group(t('Entry · ', 'Kayıt · ') + name);
    const hsize = num(p + 124, 12);
    const size = paxSize >= 0 ? paxSize : hsize;
    paxSize = -1;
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
        paxPath = o.path;
        if (tf === 'x') paxSize = o.size;
      } else if (tf === 'L' || tf === 'K') {
        const s = cstr(d, Math.min(n, MAX_TEXT));
        if (tf === 'L') longName = s;
        B.add(d, n, 'str', tf === 'L' ? t('Long name', 'Uzun ad') : t('Long link name', 'Uzun bağlantı adı'), s);
      } else B.add(d, n, 'dat', t('File data', 'Dosya verisi'), by(n), t('Contents of the file, stored as is.', 'Dosyanın içeriği, olduğu gibi saklanır.'));
      const z = Math.min(d + Math.ceil(n / 512) * 512, b.length);
      if (z > d + n) B.add(d + n, z - d - n, 'dat', t('Block padding', 'Blok dolgusu'), by(z - d - n), t('Zeros up to the next 512-byte boundary.', 'Bir sonraki 512 byte sınırına kadar sıfırlar.'));
    }
    p = d + (n > 0 ? Math.ceil(size / 512) * 512 : 0);
    if (tf === 'g') paxPath = '';
  }
  // POSIX ends an archive with two zero blocks; without them the last entry or the end was cut off
  if (zeros < 2 && !trailing && p + 512 > b.length) B.short(Math.min(p, b.length));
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

  /** Maps "LEN key=value\n" records; returns the path and size overrides (-1: none). */
  function pax(d: number, n: number) {
    let q = d;
    let path = '';
    let size = -1;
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
      // size overrides the octal field for files of 8 GiB and more
      if (key === 'size' && /^\d+$/.test(rec.slice(eq + 1))) size = Number(rec.slice(eq + 1));
      B.add(q, len, 'str', t('PAX record', 'PAX kaydı'), rec, t('“length key=value\\n”; overrides the matching header field of the next entry (or all entries for a global header).', '“uzunluk anahtar=değer\\n”; sonraki kaydın (genel başlıkta tüm kayıtların) ilgili başlık alanını geçersiz kılar.'));
      q += len;
    }
    if (q < z) B.add(q, z - q, 'dat', t('PAX data', 'PAX verisi'), by(z - q), t('Bytes that do not form a valid PAX record.', 'Geçerli bir PAX kaydı oluşturmayan byte’lar.'));
    return { path, size };
  }
}
