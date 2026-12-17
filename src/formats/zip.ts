import { by, crc32, hx, pad, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Bit, Builder, Spec } from '../core/model';

const methods = (t: T): Record<number, string> => ({ 0: t('stored (uncompressed)', 'stored (sıkıştırmasız)'), 8: 'deflate', 9: 'deflate64', 12: 'bzip2', 14: 'LZMA', 93: 'zstd', 95: 'xz', 99: t('AES encrypted', 'AES şifreli') });
const OS: Record<number, string> = { 0: 'MS-DOS', 3: 'Unix', 10: 'NTFS', 19: 'macOS' };

const ver = (x: Int) => ((Number(x) / 10) | 0) + '.' + (Number(x) % 10);
const dosTime = (x: Int) => {
  const v = Number(x);
  return `${pad(v >> 11)}:${pad((v >> 5) & 63)}:${pad((v & 31) * 2)}`;
};
const dosDate = (x: Int) => {
  const v = Number(x);
  return `${(v >> 9) + 1980}-${pad((v >> 5) & 15)}-${pad(v & 31)}`;
};

const MAX_ENTRIES = 5000;
/** Entries the read-order tour follows one by one; the rest are read the same way. */
const TOUR_FILES = 3;

export function zip(b: Uint8Array, B: Builder) {
  const { t } = B;
  const M = methods(t);
  const r = reader(b, true);
  const flags = (x: Int) => {
    const f = Number(x);
    const a: string[] = [];
    if (f & 1) a.push(t('encrypted', 'şifreli'));
    if (f & 8) a.push(t('data descriptor follows', 'veri tanımlayıcı var'));
    if (f & 0x800) a.push(t('UTF-8 name', 'UTF-8 ad'));
    return hx(f) + (a.length ? ' · ' + a.join(', ') : '');
  };
  const method = (x: Int) => x + ' · ' + (M[Number(x)] ?? t('unknown', 'bilinmiyor'));
  const methodName = (m: number) => M[m] ?? t(`method ${m}`, `${m} numaralı yöntem`);
  let toured = 0;
  const unixMode = (x: Int) => {
    const m = Number(x) >>> 16;
    return hx(x) + (m ? t(' · Unix mode ', ' · Unix izinleri ') + (m & 0o7777).toString(8) : '');
  };
  const FL = t('General purpose flags', 'Genel amaçlı bayraklar');
  const MB = t('Version made by', 'Oluşturan sürüm');
  const IA = t('Internal attributes', 'İç öznitelikler');
  const EA = t('External attributes', 'Dış öznitelikler');
  // APPNOTE.TXT 4.4.2, 4.4.4, 4.4.14 and 4.4.15; bits not listed are unused or reserved by PKWARE
  const BITS = new Map<string, Bit[]>([
    [FL, [
      { at: 0, name: t('Encrypted', 'Şifreli'), desc: t('The file data is encrypted (traditional PKWARE or AES).', 'Dosya verisi şifreli (geleneksel PKWARE ya da AES).') },
      { at: 1, w: 2, name: t('Compression option', 'Sıkıştırma seçeneği'), desc: t('For deflate: 0 normal, 1 maximum, 2 fast, 3 super fast. For LZMA bit 1 marks an end-of-stream marker.', 'Deflate için: 0 normal, 1 en yüksek, 2 hızlı, 3 çok hızlı. LZMA’da bit 1 akış sonu işaretini gösterir.'), vals: { 0: t('normal', 'normal'), 1: t('maximum', 'en yüksek'), 2: t('fast', 'hızlı'), 3: t('super fast', 'çok hızlı') } },
      { at: 3, name: t('Data descriptor', 'Veri tanımlayıcı'), desc: t('CRC and sizes are zero in the local header and follow the data in a data descriptor.', 'CRC ve boyutlar yerel başlıkta sıfırdır, veriden sonra bir veri tanımlayıcıda gelir.') },
      { at: 4, name: t('Enhanced deflating', 'Geliştirilmiş deflate'), desc: t('Reserved for method 8 enhanced deflating.', 'Yöntem 8 geliştirilmiş deflate için ayrılmış.') },
      { at: 5, name: t('Patched data', 'Yamalı veri'), desc: t('Compressed patched data (PKWARE only).', 'Sıkıştırılmış yama verisi (yalnızca PKWARE).') },
      { at: 6, name: t('Strong encryption', 'Güçlü şifreleme'), desc: t('PKWARE strong encryption; bit 0 is set too.', 'PKWARE güçlü şifrelemesi; bit 0 da açıktır.') },
      { at: 11, name: t('UTF-8 names', 'UTF-8 adlar'), desc: t('Language encoding flag (EFS): the name and comment are UTF-8.', 'Dil kodlama bayrağı (EFS): ad ve yorum UTF-8’dir.') },
      { at: 13, name: t('Masked local header', 'Maskelenmiş yerel başlık'), desc: t('The central directory is encrypted and local header values are masked.', 'Merkezi dizin şifreli ve yerel başlık değerleri maskelenmiş.') },
    ]],
    [MB, [
      { at: 0, w: 8, name: t('Specification version', 'Spesifikasyon sürümü'), desc: t('ZIP specification version × 10, e.g. 30 for 3.0.', 'ZIP spesifikasyon sürümü × 10, ör. 3.0 için 30.') },
      { at: 8, w: 8, name: t('Host system', 'Ana sistem'), desc: t('System whose file attributes the external attributes hold.', 'Dış özniteliklerin hangi sistemin dosya özniteliklerini taşıdığı.'), vals: OS },
    ]],
    [IA, [{ at: 0, name: t('Text file', 'Metin dosyası'), desc: t('The data is apparently ASCII or text.', 'Veri görünüşe göre ASCII ya da metin.') }]],
    [EA, [
      { at: 0, name: t('Read-only (DOS)', 'Salt okunur (DOS)'), desc: t('MS-DOS attribute byte, low 8 bits.', 'MS-DOS öznitelik byte’ı, alt 8 bit.') },
      { at: 1, name: t('Hidden (DOS)', 'Gizli (DOS)') },
      { at: 2, name: t('System (DOS)', 'Sistem (DOS)') },
      { at: 4, name: t('Directory (DOS)', 'Dizin (DOS)') },
      { at: 5, name: t('Archive (DOS)', 'Arşiv (DOS)') },
      { at: 16, w: 9, name: t('Unix permissions', 'Unix izinleri'), desc: t('rwx for owner, group and others, when the host is Unix.', 'Ana sistem Unix ise sahip, grup ve diğerleri için rwx.') },
      { at: 25, w: 3, name: 'setuid / setgid / sticky', desc: t('Unix special mode bits.', 'Unix özel kip bitleri.') },
      { at: 28, w: 4, name: t('Unix file type', 'Unix dosya türü'), desc: t('S_IFMT of st_mode.', 'st_mode’un S_IFMT kısmı.'), vals: { 4: t('directory', 'dizin'), 8: t('regular file', 'normal dosya'), 10: t('symbolic link', 'sembolik bağlantı') } },
    ]],
  ]);
  // seq adds these fields, so the named bits are attached as each one is added
  const S: Builder = { ...B, add: (o, n, k, name, val, desc) => {
    const e = B.add(o, n, k, name, val, desc);
    const x = BITS.get(name);
    if (x) B.bits(x);
    return e;
  } };
  const COMMON: Spec = [
    ['fl', 2, 'hdr', FL, flags, t('Bit 0 encryption, bit 3 sizes after the data, bit 11 UTF-8 file name.', 'Bit 0 şifreleme, bit 3 boyutların veriden sonra gelmesi, bit 11 UTF-8 dosya adı.')],
    ['m', 2, 'hdr', t('Compression method', 'Sıkıştırma yöntemi'), method],
    ['t', 2, 'hdr', t('Modification time (DOS)', 'Değişiklik saati (DOS)'), dosTime, t('DOS format: hour 5 bits, minute 6 bits, second/2 5 bits.', 'DOS biçimi: saat 5 bit, dakika 6 bit, saniye/2 5 bit.')],
    ['d', 2, 'hdr', t('Modification date (DOS)', 'Değişiklik tarihi (DOS)'), dosDate, t('DOS format: year since 1980 7 bits, month 4 bits, day 5 bits.', 'DOS biçimi: 1980’den itibaren yıl 7 bit, ay 4 bit, gün 5 bit.')],
    ['crc', 4, 'chk', 'CRC-32', hx, t('CRC-32 of the uncompressed data.', 'Sıkıştırılmamış verinin CRC-32’si.')],
    ['cs', 4, 'len', t('Compressed size', 'Sıkıştırılmış boyut'), by],
    ['us', 4, 'len', t('Uncompressed size', 'Açık boyut'), by],
    ['nl', 2, 'len', t('File name length', 'Ad uzunluğu'), by],
    ['xl', 2, 'len', t('Extra field length', 'Ek alan uzunluğu'), by],
  ];

  /** `cs` and `crc` come from the central directory: with a data descriptor (bit 3) the local header holds zeros. */
  const local = (p: number, cs: number, crc: number): number => {
    const nl = r.u16(p + 26);
    const xl = r.u16(p + 28);
    const name = r.utf(p + 30, nl);
    B.group(t('Local file · ', 'Yerel dosya · ') + name);
    const v = seq(r, S, p, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 03 04', t('Local file header (0x04034B50). “PK” are the initials of Phil Katz, who created the format.', 'Yerel dosya başlığı (0x04034B50). “PK”, formatın yaratıcısı Phil Katz’ın baş harfleri.')],
      ['ver', 2, 'hdr', t('Version needed', 'Gereken sürüm'), ver],
      ...COMMON,
    ]);
    let q = v._end;
    q = B.add(q, nl, 'str', t('File name', 'Dosya adı'), r.utf(q, nl));
    if (xl) q = B.add(q, xl, 'dat', t('Extra field', 'Ek alan'), by(xl), t('Tag-length records: ZIP64 sizes, Unix timestamps, NTFS times.', 'Etiket-uzunluk kayıtları: ZIP64 boyutları, Unix zaman damgaları, NTFS zamanları.'));
    const m = Number(v.m);
    if (toured < TOUR_FILES) {
      toured++;
      const sum = hx(Number(v.fl) & 8 ? crc : Number(v.crc));
      B.step(p, q - p, t(
        `Jump to the local header of “${name}” at ${hx(p)}. It repeats the name, method and sizes, and the file’s data starts right after it, at ${hx(q)}.`,
        `“${name}” dosyasının ${hx(p)} konumundaki yerel başlığına atla. Adı, yöntemi ve boyutları tekrarlar; dosyanın verisi hemen ardından, ${hx(q)} konumunda başlar.`,
      ));
      if (cs) B.step(q, cs, m === 0
        ? t(`Read the stored data (${size(t, cs)}) as it is and check it against the CRC-32 ${sum}.`, `Saklanan ${size(t, cs)} veriyi olduğu gibi oku ve CRC-32 ${sum} ile karşılaştır.`)
        : t(`Read the ${methodName(m)} data (${size(t, cs)}), decompress it and check the result against the CRC-32 ${sum}.`, `${size(t, cs)} ${methodName(m)} verisini oku, aç ve sonucu CRC-32 ${sum} ile karşılaştır.`));
    }
    let check = '';
    // encrypted data cannot be checked against the CRC of the plain data
    const good = m !== 0 || Number(v.fl) & 1 || q + cs > b.length || crc32(b, q, q + cs) === (Number(v.fl) & 8 ? crc : Number(v.crc));
    if (m === 0 && !(Number(v.fl) & 1) && q + cs <= b.length) check = good ? t(' · CRC valid', ' · CRC doğru') : t(' · CRC MISMATCH', ' · CRC UYUŞMUYOR');
    q = B.add(q, cs, 'dat', t('File data', 'Dosya verisi'), by(cs) + check, m === 0
      ? t('Uncompressed content; readable as is.', 'Sıkıştırılmamış içerik; olduğu gibi okunabilir.')
      : t('Compressed content (', 'Sıkıştırılmış içerik (') + (M[m] ?? t('unknown method', 'bilinmeyen yöntem')) + ').');
    if (!good) B.bad();
    if (Number(v.fl) & 8 && q + 12 <= b.length) {
      B.group(t('Data descriptor · ', 'Veri tanımlayıcı · ') + name);
      if (r.u32(q) === 0x08074b50) q = B.add(q, 4, 'sig', t('Signature', 'İmza'), 'PK 07 08', t('Optional data descriptor signature.', 'İsteğe bağlı veri tanımlayıcı imzası.'));
      q = seq(r, B, q, [['crc', 4, 'chk', 'CRC-32', hx], ['cs', 4, 'len', t('Compressed size', 'Sıkıştırılmış boyut'), by], ['us', 4, 'len', t('Uncompressed size', 'Açık boyut'), by]])._end;
    }
    return q;
  };

  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (r.u32(i) === 0x06054b50) {
      e = i;
      break;
    }
  }
  if (e < 0) {
    // shortcut: no EOCD means a truncated or streamed ZIP; walk local headers in order instead
    B.step(0, 4, t(
      'No end of central directory record in the last 64 KiB: the archive is cut short or was never finished. Walk the local headers from offset 0 instead, one after another.',
      'Son 64 KiB içinde merkezi dizin sonu kaydı yok: arşiv kesik ya da hiç tamamlanmamış. Bunun yerine yerel başlıkları 0. ofsetten başlayarak birbiri ardına oku.',
    ));
    let p = 0;
    for (let k = 0; k < MAX_ENTRIES && p + 30 <= b.length && r.u32(p) === 0x04034b50; k++) p = local(p, r.u32(p + 18), r.u32(p + 14));
    B.short(Math.min(p, b.length));
    return;
  }

  B.step(e, 22, t(
    `Start at the end: search backwards from the last byte for PK 05 06. The end of central directory record is at ${hx(e)}, ${size(t, b.length - e)} before the end of the file. A reader cannot start at offset 0, because the file list is at the end and a comment of up to 65,535 bytes may follow it.`,
    `Sondan başla: son byte’tan geriye doğru PK 05 06 ara. Merkezi dizin sonu kaydı ${hx(e)} konumunda, dosyanın sonundan ${size(t, b.length - e)} önce. Okuyucu 0. ofsetten başlayamaz, çünkü dosya listesi sondadır ve ardından 65.535 byte’a kadar bir yorum gelebilir.`,
  ));
  // ZIP64: a locator just before the EOCD points at a record with the 64-bit count and directory offset
  const l = e - 20;
  const z64 = l >= 0 && r.u32(l) === 0x07064b50 ? Number(r.big(l + 8)) : -1;
  const has64 = z64 >= 0 && z64 + 56 <= l && r.u32(z64) === 0x06064b50;
  const count = has64 && r.u16(e + 10) === 0xffff ? Number(r.big(z64 + 32)) : r.u16(e + 10);
  // shortcut: ZIP64 extra fields (0xFFFFFFFF sizes and offsets in an entry) are not followed yet
  const locals: [number, number, number][] = [];
  let p = has64 && r.u32(e + 16) === 0xffffffff ? Number(r.big(z64 + 48)) : r.u32(e + 16);
  if (has64) B.step(l, 20, t(
    `Just before it sits a ZIP64 locator (PK 06 07). Follow it to the ZIP64 record at ${hx(z64)}, which holds the 64-bit entry count and directory offset.`,
    `Hemen önünde bir ZIP64 bulucusu (PK 06 07) durur. Onu izleyerek ${hx(z64)} konumundaki ZIP64 kaydına git; 64 bitlik kayıt sayısı ve dizin ofseti oradadır.`,
  ));
  const cdSize = has64 && r.u32(e + 12) === 0xffffffff ? Number(r.big(z64 + 40)) : r.u32(e + 12);
  B.step(has64 ? z64 + 32 : e + 10, has64 ? 24 : 10, t(
    `It counts ${count} entries and says the central directory is ${size(t, cdSize)} long, at ${hx(p)}. Jump there: the file list comes from the central directory, not from the local headers.`,
    `${count} kayıt sayar ve merkezi dizinin ${hx(p)} konumunda, ${size(t, cdSize)} uzunluğunda olduğunu söyler. Oraya atla: dosya listesi yerel başlıklardan değil, merkezi dizinden gelir.`,
  ));
  let rest = -1;
  for (let k = 0; k < count && k < MAX_ENTRIES && p + 46 <= b.length && r.u32(p) === 0x02014b50; k++) {
    const nl = r.u16(p + 28);
    const xl = r.u16(p + 30);
    const cl = r.u16(p + 32);
    B.group(t('Central directory · ', 'Merkezi dizin · ') + r.utf(p + 46, nl));
    const v = seq(r, S, p, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 01 02', t('Central directory entry (0x02014B50). Archivers read the file list from here.', 'Merkezi dizin kaydı (0x02014B50). Arşivleyiciler dosya listesini buradan okur.')],
      ['mb', 2, 'hdr', MB, (x) => (OS[Number(x) >> 8] ?? t('system ', 'sistem ') + (Number(x) >> 8)) + ' · ' + ver(Number(x) & 255), t('High byte is the operating system, low byte the ZIP specification version.', 'Üst byte işletim sistemi, alt byte ZIP spesifikasyon sürümü.')],
      ['ver', 2, 'hdr', t('Version needed', 'Gereken sürüm'), ver],
      ...COMMON,
      ['cl', 2, 'len', t('Comment length', 'Yorum uzunluğu'), by],
      ['dk', 2, 'hdr', t('Disk number start', 'Başlangıç diski')],
      ['ia', 2, 'hdr', IA, hx, t('Bit 0: may be a text file.', 'Bit 0: metin dosyası olabilir.')],
      ['ea', 4, 'hdr', EA, unixMode, t('On Unix the high 16 bits hold the file mode (permissions).', 'Unix’te üst 16 bit dosya kipi (izinler) olur.')],
      ['off', 4, 'len', t('Local header offset', 'Yerel başlık ofseti'), hx, t('Distance of this file’s local header from the start of the archive.', 'Bu dosyanın yerel başlığının dosya başından uzaklığı.')],
    ]);
    let q = B.add(v._end, nl, 'str', t('File name', 'Dosya adı'), r.utf(v._end, nl));
    if (xl) q = B.add(q, xl, 'dat', t('Extra field', 'Ek alan'), by(xl));
    if (cl) q = B.add(q, cl, 'str', t('File comment', 'Dosya yorumu'), r.utf(q, cl));
    locals.push([Number(v.off), Number(v.cs), Number(v.crc)]);
    if (k < TOUR_FILES) B.step(p, q - p, t(
      `Central directory entry ${k + 1} of ${count}: “${r.utf(p + 46, nl)}”, ${methodName(Number(v.m))}, ${size(t, Number(v.cs))} compressed and ${size(t, Number(v.us))} uncompressed. Its local header is at ${hx(Number(v.off))}.`,
      `Merkezi dizin kaydı ${k + 1}/${count}: “${r.utf(p + 46, nl)}”, ${methodName(Number(v.m))}, sıkıştırılmış ${size(t, Number(v.cs))}, açık ${size(t, Number(v.us))}. Yerel başlığı ${hx(Number(v.off))} konumunda.`,
    ));
    else if (k === TOUR_FILES) rest = p;
    p = q;
  }
  if (rest >= 0) B.step(rest, p - rest, t(
    `The other ${count - TOUR_FILES} entries are read the same way. That is the whole file list, read without touching any file data.`,
    `Kalan ${count - TOUR_FILES} kayıt aynı biçimde okunur. Bu, hiçbir dosya verisine dokunmadan okunan dosya listesinin tamamıdır.`,
  ));

  if (has64) {
    B.group(t('ZIP64 end of central directory', 'ZIP64 merkezi dizin sonu'));
    const w = seq(r, B, z64, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 06 06', t('ZIP64 end of central directory record (0x06064B50), for archives past the 16-bit and 32-bit limits or written to a stream.', 'ZIP64 merkezi dizin sonu kaydı (0x06064B50); 16 ve 32 bit sınırlarını aşan ya da bir akışa yazılan arşivler için.')],
      ['sz', 8, 'len', t('Record size', 'Kayıt boyutu'), by, t('Size of the rest of this record, without the first 12 bytes.', 'Bu kaydın ilk 12 byte dışındaki boyutu.')],
      ['mb', 2, 'hdr', t('Version made by', 'Oluşturan sürüm'), (x) => ver(Number(x) & 255)],
      ['ver', 2, 'hdr', t('Version needed', 'Gereken sürüm'), ver],
      ['dn', 4, 'hdr', t('Disk number', 'Disk numarası')],
      ['cd', 4, 'hdr', t('Disk where the directory starts', 'Dizinin başladığı disk')],
      ['n1', 8, 'hdr', t('Entries on this disk', 'Bu diskteki kayıt sayısı')],
      ['n', 8, 'hdr', t('Total entries', 'Toplam kayıt sayısı')],
      ['cs', 8, 'len', t('Central directory size', 'Merkezi dizin boyutu'), by],
      ['co', 8, 'len', t('Central directory offset', 'Merkezi dizin ofseti'), hx],
    ]);
    const ext = Math.min(Number(w.sz) + 12, l - z64) - 56;
    if (ext > 0) B.add(w._end, ext, 'dat', t('Extensible data', 'Genişletilebilir veri'), by(ext));
    B.group(t('ZIP64 end of central directory locator', 'ZIP64 merkezi dizin sonu bulucusu'));
    seq(r, B, l, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 06 07', t('ZIP64 locator (0x07064B50): where the ZIP64 record is.', 'ZIP64 bulucusu (0x07064B50): ZIP64 kaydının yeri.')],
      ['dk', 4, 'hdr', t('Disk with the ZIP64 record', 'ZIP64 kaydının diski')],
      ['o', 8, 'len', t('ZIP64 record offset', 'ZIP64 kaydı ofseti'), hx],
      ['nd', 4, 'hdr', t('Total disks', 'Toplam disk sayısı')],
    ]);
  }

  B.group(t('End of central directory (EOCD)', 'Merkezi dizin sonu (EOCD)'));
  const v = seq(r, B, e, [
    ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 05 06', t('End of central directory record (0x06054B50). Readers search backwards from the end for it.', 'Merkezi dizin sonu kaydı (0x06054B50). Okuyucular dosyanın sonundan geriye bu imzayı arar.')],
    ['dn', 2, 'hdr', t('Disk number', 'Disk numarası')],
    ['cd', 2, 'hdr', t('Disk where the directory starts', 'Dizinin başladığı disk')],
    ['n1', 2, 'hdr', t('Entries on this disk', 'Bu diskteki kayıt sayısı')],
    ['n', 2, 'hdr', t('Total entries', 'Toplam kayıt sayısı')],
    ['cs', 4, 'len', t('Central directory size', 'Merkezi dizin boyutu'), by],
    ['co', 4, 'len', t('Central directory offset', 'Merkezi dizin ofseti'), hx, t('0xFFFFFFFF means the real value is in the ZIP64 record.', '0xFFFFFFFF ise gerçek değer ZIP64 kaydındadır.')],
    ['cl', 2, 'len', t('Comment length', 'Yorum uzunluğu'), by],
  ]);
  const cl = Number(v.cl);
  if (cl) B.add(v._end, cl, 'str', t('Archive comment', 'Arşiv yorumu'), r.utf(v._end, cl));

  for (const [o, cs, crc] of locals) if (o + 30 <= b.length && r.u32(o) === 0x04034b50) local(o, cs, crc);
}
