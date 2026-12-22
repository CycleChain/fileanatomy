import { at, by, crc32, hx, pad, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import { zipDir, zipText } from '../core/listing';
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

/** Extra field header IDs, APPNOTE.TXT 4.5.2 and 4.6.1. */
const extraIds = (t: T): Record<number, string> => ({
  0x0001: t('ZIP64 extended information', 'ZIP64 genişletilmiş bilgi'),
  0x000a: t('NTFS times', 'NTFS zamanları'),
  0x5455: t('extended timestamp', 'genişletilmiş zaman damgası'),
  0x5855: t('Info-ZIP Unix (original)', 'Info-ZIP Unix (ilk)'),
  0x6375: t('Info-ZIP Unicode comment', 'Info-ZIP Unicode yorum'),
  0x7075: t('Info-ZIP Unicode path', 'Info-ZIP Unicode yol'),
  0x7855: t('Info-ZIP Unix (new)', 'Info-ZIP Unix (yeni)'),
  0x7875: t('Info-ZIP Unix (UID/GID)', 'Info-ZIP Unix (UID/GID)'),
  0x9901: t('AES encryption', 'AES şifreleme'),
  0xa11e: t('data stream alignment', 'veri akışı hizalaması'),
  0xa220: t('Open Packaging growth hint', 'Open Packaging büyüme payı'),
  0xcafe: t('Java JAR file', 'Java JAR dosyası'),
  0xd935: t('Android ZIP alignment', 'Android ZIP hizalaması'),
});

/** A 32-bit field with this value has its real 64-bit value in the ZIP64 extra field. */
const MAX32 = 0xffffffff;
const MAX_ENTRIES = 5000;
/** Records read from one extra field; 64 KiB could hold 16,383 empty ones. */
const MAX_EXTRA = 64;
/** Entries the read-order tour follows one by one; the rest are read the same way. */
const TOUR_FILES = 3;

export function zip(b: Uint8Array, B: Builder) {
  const { t } = B;
  const M = methods(t);
  const IDS = extraIds(t);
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
  const text = (o: number, n: number, flags: number) => zipText(b.subarray(o, o + n), flags);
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
  /** A w-byte integer; a bigint only when a number cannot hold it exactly. */
  const int = (o: number, w: number): Int => {
    if (w < 8) return w === 2 ? r.u16(o) : r.u32(o);
    const x = r.big(o);
    return x <= Number.MAX_SAFE_INTEGER ? Number(x) : x;
  };
  const end = zipDir(b);
  const shift = end?.shift ?? 0;
  /** An offset as the archive holds it, and where that is in this file when the two differ. */
  const place = (x: Int) => hx(x) + (shift && x !== MAX32 ? t(` · ${hx(Number(x) + shift)} in this file`, ` · bu dosyada ${hx(Number(x) + shift)}`) : '');
  const bytes = (x: Int) => size(t, x as number); // toLocaleString prints a bigint too
  /** The ZIP64 values of the header being read, by the key of the field they replace. */
  let real: Record<string, Int> = {};
  const or64 = (key: string, fmt: (x: Int) => string) => (x: Int) => (real[key] === undefined ? fmt(x) : `${hx(x)} · ZIP64: ${fmt(real[key])}`);
  const OFF = t('Local header offset', 'Yerel başlık ofseti');
  const Z64: Record<string, [string, number, (x: Int) => string]> = {
    us: [t('ZIP64 uncompressed size', 'ZIP64 açık boyut'), 8, by],
    cs: [t('ZIP64 compressed size', 'ZIP64 sıkıştırılmış boyut'), 8, by],
    off: [t('ZIP64 local header offset', 'ZIP64 yerel başlık ofseti'), 8, place],
    dk: [t('ZIP64 disk number start', 'ZIP64 başlangıç diski'), 4, String],
  };
  /**
   * Maps the extra field and returns the ZIP64 values that replace the header’s `full` fields (those filled with FF bytes),
   * with `at`, the offset of the ZIP64 record. `full` is in the record’s fixed order (APPNOTE.TXT 4.5.3).
   */
  const extra = (p: number, xl: number, full: string[], isLocal: boolean) => {
    const out: Record<string, Int> = {};
    const end = p + xl;
    const z = Math.min(end, b.length);
    let q = p;
    let used = z; // end of the last non-zero byte
    while (used > p && !b[used - 1]) used--;
    for (let k = 0; k < MAX_EXTRA && q + 4 <= z; k++) {
      const id = r.u16(q);
      const n = r.u16(q + 2);
      const code = '0x' + id.toString(16).toUpperCase().padStart(4, '0');
      if (q >= used) break;
      const zip64 = id === 1 && out.at === undefined;
      // a local header holds both sizes even when only one of its fields is full
      const keys = isLocal && n >= 16 ? ['us', 'cs'] : full;
      const kind = code + (IDS[id] ? ' · ' + IDS[id] : '');
      // only a ZIP64 record is split into fields: three fields for each of the others would pass MAX_FIELDS in an archive of a few thousand files
      if (!zip64) {
        const over = q + 4 + n > end;
        q = B.add(q, Math.min(4 + n, end - q), 'hdr', t('Extra field record', 'Ek alan kaydı'), `${kind} · ${by(n)}`, t('The extra field is a run of records: a 2-byte ID, a 2-byte data size, then the data.', 'Ek alan art arda gelen kayıtlardan oluşur: 2 byte’lık kimlik, 2 byte’lık veri boyutu, ardından veri.'));
        if (over) B.bad();
        continue;
      }
      out.at = q;
      B.add(q, 2, 'hdr', t('Extra field ID', 'Ek alan kimliği'), kind, t('Which kind of record this is. The extra field is a run of records: ID, data size, data.', 'Kaydın türü. Ek alan art arda gelen kayıtlardan oluşur: kimlik, veri boyutu, veri.'));
      B.add(q + 2, 2, 'len', t('Extra field data size', 'Ek alan veri boyutu'), by(n));
      q += 4;
      if (q + n > end || n < keys.reduce((a, x) => a + Z64[x]![1], 0)) B.bad();
      const stop = Math.min(q + n, end);
      for (const x of keys) {
        const [name, w, fmt] = Z64[x]!;
        if (q + w > Math.min(stop, b.length)) break;
        const v = int(q, w);
        if (full.includes(x)) out[x] = v;
        q = B.add(q, w, x === 'dk' ? 'hdr' : 'len', name, fmt(v), t('The real value of the header field that is filled with FF bytes; a field that is not has no value here, except that a local header holds both sizes.', 'FF byte’larıyla doldurulmuş başlık alanının gerçek değeri. Dolu olmayan alanın burada değeri yoktur; yalnızca yerel başlık iki boyutu birden tutar.'));
        if (x === 'off' && Number(v) + shift >= b.length) B.bad(true);
      }
      if (q < stop) q = B.add(q, stop - q, 'dat', t('Extra field data · ', 'Ek alan verisi · ') + code, by(stop - q));
    }
    if (q < end) B.add(q, end - q, 'dat', t('Rest of the extra field', 'Ek alanın kalanı'), by(end - q), t('No further record was read here. Tools that align file data leave zero bytes at the end of the extra field.', 'Burada başka kayıt okunmadı. Dosya verisini hizalayan araçlar ek alanın sonunda sıfır byte’lar bırakır.'));
    return out;
  };
  /** Tour sentence on the values taken from the ZIP64 record, or nothing. */
  const from64 = (x: Record<string, Int>) => {
    const a = [
      x.us !== undefined && t('uncompressed size ', 'açık boyut ') + bytes(x.us),
      x.cs !== undefined && t('compressed size ', 'sıkıştırılmış boyut ') + bytes(x.cs),
      x.off !== undefined && t('local header offset ', 'yerel başlık ofseti ') + place(x.off),
      x.dk !== undefined && t('disk number ', 'disk numarası ') + x.dk,
    ].filter(Boolean).join(', ');
    return a && t(
      ` Header fields filled with FF bytes have their real values in the ZIP64 record of the extra field at ${hx(x.at!)}: ${a}.`,
      ` FF byte’larıyla doldurulmuş başlık alanlarının gerçek değerleri ek alanın ${hx(x.at!)} konumundaki ZIP64 kaydındadır: ${a}.`,
    );
  };
  const COMMON: Spec = [
    ['fl', 2, 'hdr', FL, flags, t('Bit 0 encryption, bit 3 sizes after the data, bit 11 UTF-8 file name.', 'Bit 0 şifreleme, bit 3 boyutların veriden sonra gelmesi, bit 11 UTF-8 dosya adı.')],
    ['m', 2, 'hdr', t('Compression method', 'Sıkıştırma yöntemi'), method],
    ['t', 2, 'hdr', t('Modification time (DOS)', 'Değişiklik saati (DOS)'), dosTime, t('DOS format: hour 5 bits, minute 6 bits, second/2 5 bits.', 'DOS biçimi: saat 5 bit, dakika 6 bit, saniye/2 5 bit.')],
    ['d', 2, 'hdr', t('Modification date (DOS)', 'Değişiklik tarihi (DOS)'), dosDate, t('DOS format: year since 1980 7 bits, month 4 bits, day 5 bits.', 'DOS biçimi: 1980’den itibaren yıl 7 bit, ay 4 bit, gün 5 bit.')],
    ['crc', 4, 'chk', 'CRC-32', hx, t('CRC-32 of the uncompressed data.', 'Sıkıştırılmamış verinin CRC-32’si.')],
    ['cs', 4, 'len', t('Compressed size', 'Sıkıştırılmış boyut'), or64('cs', by)],
    ['us', 4, 'len', t('Uncompressed size', 'Açık boyut'), or64('us', by)],
    ['nl', 2, 'len', t('File name length', 'Ad uzunluğu'), by],
    ['xl', 2, 'len', t('Extra field length', 'Ek alan uzunluğu'), by],
  ];

  /** Bytes left to search for data descriptors. Entries do not overlap, so one pass over the file is enough for all of them together. */
  let searchable = b.length;
  /** The widths, 4 or 8, at which a data descriptor with its CRC-32 at `o` gives these sizes. */
  const widths = (o: number, cs: Int, us?: Int) => [4, 8].filter((w) => o + 4 + 2 * w <= b.length && int(o + 4, w) === cs && (us === undefined || int(o + 4 + w, w) === us));

  /** `c` comes from the central directory: with a data descriptor (bit 3) the local header holds zeros. Without one, the sizes are looked up in the entry itself. */
  const local = (p: number, c?: { cs: Int; us: Int; crc: number }): number => {
    const nl = r.u16(p + 26);
    const xl = r.u16(p + 28);
    const name = text(p + 30, nl, r.u16(p + 6));
    B.group(t('Local file · ', 'Yerel dosya · ') + name);
    real = extra(p + 30 + nl, xl, [...(r.u32(p + 22) === MAX32 ? ['us'] : []), ...(r.u32(p + 18) === MAX32 ? ['cs'] : [])], true);
    const v = seq(r, S, p, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 03 04', t('Local file header (0x04034B50). “PK” are the initials of Phil Katz, who created the format.', 'Yerel dosya başlığı (0x04034B50). “PK”, formatın yaratıcısı Phil Katz’ın baş harfleri.')],
      ['ver', 2, 'hdr', t('Version needed', 'Gereken sürüm'), ver],
      ...COMMON,
    ]);
    let q = v._end;
    q = B.add(q, nl, 'str', t('File name', 'Dosya adı'), name);
    q += xl;
    const m = Number(v.m);
    const bit3 = !!(Number(v.fl) & 8);
    let { cs: csize, us, crc } = c ?? { cs: real.cs ?? Number(v.cs), us: real.us ?? Number(v.us), crc: Number(v.crc) };
    /** The CRC-32 and the sizes of a data descriptor at `o`, 4 or 8 bytes wide: writers differ, so what follows (the next signature or the end of the file) decides, then the ZIP64 record. */
    const widthAt = (o: number, fit: number[]) => fit.length === 1 ? fit[0]! : (fit.length ? fit : [4, 8]).find((w) => o + 4 + 2 * w === b.length || at(b, o + 4 + 2 * w, 'PK')) ?? (real.at === undefined ? 4 : 8);
    // no central directory and no size in the header: the data ends where a descriptor gives the distance to it as the compressed size
    const lost = !c && bit3 && !csize;
    let found = false;
    for (let i = q; lost && !found && i + 16 <= b.length && searchable > 0; i++, searchable--) {
      if (b[i] !== 0x50 || r.u32(i) !== 0x08074b50) continue;
      const fit = widths(i + 4, i - q);
      if (!fit.length) continue;
      found = true;
      const w = widthAt(i + 4, fit);
      [csize, us, crc] = [i - q, int(i + 8 + w, w), r.u32(i + 4)];
    }
    const cs = Number(csize);
    if (toured < TOUR_FILES) {
      toured++;
      const sum = hx(bit3 ? crc : Number(v.crc));
      // a streamed ZIP (bit 3) leaves these at 0, or the sizes at 0xFFFFFFFF with ZIP64
      const late = bit3 && !(Number(v.crc) && Number(v.cs));
      B.step(p, q - p, late && !c ? t(
        `Jump to the local header of “${name}” at ${hx(p)}. Flag bit 3 is set and its CRC-32 and sizes are not filled in. The file’s data starts right after it, at ${hx(q)}`,
        `“${name}” dosyasının ${hx(p)} konumundaki yerel başlığına atla. 3. bayrak biti açık; CRC-32 ve boyutlar burada doldurulmamış. Dosyanın verisi hemen ardından, ${hx(q)} konumunda başlar`,
      ) + (found ? t(
        `, and ends at ${hx(q + cs)}, where a data descriptor (PK 07 08) gives ${size(t, cs)} as the compressed size.`,
        ` ve ${hx(q + cs)} konumunda biter; oradaki veri tanımlayıcı (PK 07 08) sıkıştırılmış boyutu ${size(t, cs)} olarak verir.`,
      ) : '.') : late ? t(
        `Jump to the local header of “${name}” at ${hx(p)}. It repeats the name and method, but flag bit 3 is set and its CRC-32 and sizes are not filled in: take them from the central directory. The file’s data starts right after it, at ${hx(q)}.`,
        `“${name}” dosyasının ${hx(p)} konumundaki yerel başlığına atla. Adı ve yöntemi tekrarlar, ama 3. bayrak biti açık; CRC-32 ve boyutlar burada doldurulmamış: onları merkezi dizinden al. Dosyanın verisi hemen ardından, ${hx(q)} konumunda başlar.`,
      ) : t(
        `Jump to the local header of “${name}” at ${hx(p)}. It repeats the name, method and sizes, and the file’s data starts right after it, at ${hx(q)}.`,
        `“${name}” dosyasının ${hx(p)} konumundaki yerel başlığına atla. Adı, yöntemi ve boyutları tekrarlar; dosyanın verisi hemen ardından, ${hx(q)} konumunda başlar.`,
      ) + from64(real));
      if (cs) B.step(q, cs, Number(v.fl) & 1
        ? t(`The ${bytes(csize)} of data are encrypted (flag bit 0): without the password a reader cannot get at the file, and these bytes cannot be checked against its CRC-32 as they are.`, `${bytes(csize)} veri şifreli (bayrakta bit 0): parola olmadan okuyucu dosyanın içeriğine ulaşamaz ve bu byte’lar bu halleriyle dosyanın CRC-32’siyle karşılaştırılamaz.`)
        : m === 0
        ? t(`Read the stored data (${bytes(csize)}) as it is and check it against the CRC-32 ${sum}.`, `Saklanan ${bytes(csize)} veriyi olduğu gibi oku ve CRC-32 ${sum} ile karşılaştır.`)
        : t(`Read the ${methodName(m)} data (${bytes(csize)}), decompress it and check the result against the CRC-32 ${sum}.`, `${bytes(csize)} ${methodName(m)} verisini oku, aç ve sonucu CRC-32 ${sum} ile karşılaştır.`));
    }
    let check = '';
    // encrypted data cannot be checked against the CRC of the plain data
    const good = m !== 0 || Number(v.fl) & 1 || q + cs > b.length || crc32(b, q, q + cs) === (bit3 ? crc : Number(v.crc));
    if (m === 0 && !(Number(v.fl) & 1) && q + cs <= b.length) check = good ? t(' · CRC valid', ' · CRC doğru') : t(' · CRC MISMATCH', ' · CRC UYUŞMUYOR');
    q = B.add(q, cs, 'dat', t('File data', 'Dosya verisi'), by(csize) + check, m === 0
      ? t('Uncompressed content; readable as is.', 'Sıkıştırılmamış içerik; olduğu gibi okunabilir.')
      : t('Compressed content (', 'Sıkıştırılmış içerik (') + (M[m] ?? t('unknown method', 'bilinmeyen yöntem')) + ').');
    if (!good) B.bad();
    if (bit3 && q + 12 <= b.length) {
      const sig = r.u32(q) === 0x08074b50 ? 4 : 0;
      const fit = widths(q + sig, csize, us);
      if (lost && !fit.length) return q; // nothing says how long the data is
      const w = widthAt(q + sig, fit);
      B.group(t('Data descriptor · ', 'Veri tanımlayıcı · ') + name);
      if (sig) q = B.add(q, 4, 'sig', t('Signature', 'İmza'), 'PK 07 08', t('Optional data descriptor signature.', 'İsteğe bağlı veri tanımlayıcı imzası.'));
      const wide = w === 8 ? t('8 bytes wide, as in ZIP64; 4 bytes in an ordinary ZIP.', 'ZIP64’teki gibi 8 byte; sıradan bir ZIP’te 4 byte.') : '';
      q = seq(r, B, q, [['crc', 4, 'chk', 'CRC-32', hx], ['cs', w, 'len', t('Compressed size', 'Sıkıştırılmış boyut'), by, wide], ['us', w, 'len', t('Uncompressed size', 'Açık boyut'), by, wide]])._end;
    }
    return q;
  };

  const CAP = t(`Only the first ${MAX_ENTRIES.toLocaleString('en')} entries are mapped; the rest of the archive is left unmapped.`, `Yalnızca ilk ${MAX_ENTRIES.toLocaleString('tr')} kayıt eşlendi; arşivin kalanı tanımsız bırakıldı.`);
  if (!end) {
    // shortcut: no EOCD means a truncated or streamed ZIP; walk local headers in order instead
    B.step(0, 4, t(
      'No end of central directory record in the last 64 KiB: the archive is cut short or was never finished. Walk the local headers from offset 0 instead, one after another.',
      'Son 64 KiB içinde merkezi dizin sonu kaydı yok: arşiv kesik ya da hiç tamamlanmamış. Bunun yerine yerel başlıkları 0. ofsetten başlayarak birbiri ardına oku.',
    ));
    let p = 0;
    let k = 0;
    for (; k < MAX_ENTRIES && p + 30 <= b.length && r.u32(p) === 0x04034b50; k++) p = local(p);
    const capped = k === MAX_ENTRIES && p + 30 <= b.length && r.u32(p) === 0x04034b50;
    if (capped) B.partial(CAP);
    B.short(capped ? b.length : Math.min(p, b.length));
    return;
  }
  const { e, z64, count, size: cdSize, dir } = end;
  const has64 = z64 >= 0;

  B.step(e, 22, t(
    `Start at the end: search backwards from the last byte for PK 05 06. The end of central directory record is at ${hx(e)}, ${size(t, b.length - e)} before the end of the file. A reader cannot start at offset 0, because the file list is at the end and a comment of up to 65,535 bytes may follow it.`,
    `Sondan başla: son byte’tan geriye doğru PK 05 06 ara. Merkezi dizin sonu kaydı ${hx(e)} konumunda, dosyanın sonundan ${size(t, b.length - e)} önce. Okuyucu 0. ofsetten başlayamaz, çünkü dosya listesi sondadır ve ardından 65.535 byte’a kadar bir yorum gelebilir.`,
  ));
  // ZIP64: a locator just before the EOCD points at a record with the 64-bit count and directory offset
  const l = e - 20;
  const locals: { off: number; cs: Int; us: Int; crc: number }[] = [];
  let p = dir;
  if (has64) B.step(l, 20, t(
    `Just before it sits a ZIP64 locator (PK 06 07). Follow it to the ZIP64 record at ${hx(z64)}, which holds the 64-bit entry count and directory offset.`,
    `Hemen önünde bir ZIP64 bulucusu (PK 06 07) durur. Onu izleyerek ${hx(z64)} konumundaki ZIP64 kaydına git; 64 bitlik kayıt sayısı ve dizin ofseti oradadır.`,
  ));
  const in64 = has64 && r.u32(e + 12) === MAX32;
  B.step(has64 ? z64 + 32 : e + 10, has64 ? 24 : 10, shift ? t(
    `It counts ${count} ${count === 1 ? 'entry' : 'entries'} and says the central directory is ${size(t, cdSize)} long, at ${hx(dir - shift)}. But the directory ends where the end records begin, so it really starts at ${hx(dir)}: every offset in this archive is off by ${size(t, Math.abs(shift))}, because it counts from where the ZIP itself starts. Jump to the directory: the file list comes from it, not from the local headers.`,
    `${count} kayıt sayar ve merkezi dizinin ${hx(dir - shift)} konumunda, ${size(t, cdSize)} uzunluğunda olduğunu söyler. Oysa dizin, son kayıtların başladığı yerde biter; yani gerçekte ${hx(dir)} konumunda başlar: bu arşivdeki bütün ofsetler ${size(t, Math.abs(shift))} kayık, çünkü ZIP’in kendi başından sayılıyorlar. Dizine atla: dosya listesi yerel başlıklardan değil, oradan gelir.`,
  ) : t(
    `It counts ${count} ${count === 1 ? 'entry' : 'entries'} and says the central directory is ${size(t, cdSize)} long, at ${hx(p)}. Jump there: the file list comes from the central directory, not from the local headers.`,
    `${count} kayıt sayar ve merkezi dizinin ${hx(p)} konumunda, ${size(t, cdSize)} uzunluğunda olduğunu söyler. Oraya atla: dosya listesi yerel başlıklardan değil, merkezi dizinden gelir.`,
  ));
  let rest = -1;
  for (let k = 0; k < count && k < MAX_ENTRIES && p + 46 <= b.length && r.u32(p) === 0x02014b50; k++) {
    const nl = r.u16(p + 28);
    const xl = r.u16(p + 30);
    const cl = r.u16(p + 32);
    const fl = r.u16(p + 8);
    const name = text(p + 46, nl, fl);
    B.group(t('Central directory · ', 'Merkezi dizin · ') + name);
    const full = [...(r.u32(p + 24) === MAX32 ? ['us'] : []), ...(r.u32(p + 20) === MAX32 ? ['cs'] : []), ...(r.u32(p + 42) === MAX32 ? ['off'] : []), ...(r.u16(p + 34) === 0xffff ? ['dk'] : [])];
    real = extra(p + 46 + nl, xl, full, false);
    const v = seq(r, S, p, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 01 02', t('Central directory entry (0x02014B50). Archivers read the file list from here.', 'Merkezi dizin kaydı (0x02014B50). Arşivleyiciler dosya listesini buradan okur.')],
      ['mb', 2, 'hdr', MB, (x) => (OS[Number(x) >> 8] ?? t('system ', 'sistem ') + (Number(x) >> 8)) + ' · ' + ver(Number(x) & 255), t('High byte is the operating system, low byte the ZIP specification version.', 'Üst byte işletim sistemi, alt byte ZIP spesifikasyon sürümü.')],
      ['ver', 2, 'hdr', t('Version needed', 'Gereken sürüm'), ver],
      ...COMMON,
      ['cl', 2, 'len', t('Comment length', 'Yorum uzunluğu'), by],
      ['dk', 2, 'hdr', t('Disk number start', 'Başlangıç diski'), or64('dk', String)],
      ['ia', 2, 'hdr', IA, hx, t('Bit 0: may be a text file.', 'Bit 0: metin dosyası olabilir.')],
      ['ea', 4, 'hdr', EA, unixMode, t('On Unix the high 16 bits hold the file mode (permissions).', 'Unix’te üst 16 bit dosya kipi (izinler) olur.')],
      ['off', 4, 'len', OFF, or64('off', place), t('Distance of this file’s local header from the start of the archive.', 'Bu dosyanın yerel başlığının arşivin başından uzaklığı.')],
    ]);
    let q = B.add(v._end, nl, 'str', t('File name', 'Dosya adı'), name);
    q += xl;
    if (cl) q = B.add(q, cl, 'str', t('File comment', 'Dosya yorumu'), text(q, cl, fl));
    const { cs, us, off } = { cs: real.cs ?? v.cs!, us: real.us ?? v.us!, off: real.off ?? v.off! };
    const head = shift ? Number(off) + shift : off; // a lying ZIP64 offset may be too large for a number
    locals.push({ off: Number(head), cs, us, crc: Number(v.crc) });
    if (k < TOUR_FILES) B.step(p, q - p, t(
      `Central directory entry ${k + 1} of ${count}: “${name}”, ${methodName(Number(v.m))}, ${bytes(cs)} compressed and ${bytes(us)} uncompressed. Its local header is at ${hx(head)}.`,
      `Merkezi dizin kaydı ${k + 1}/${count}: “${name}”, ${methodName(Number(v.m))}, sıkıştırılmış ${bytes(cs)}, açık ${bytes(us)}. Yerel başlığı ${hx(head)} konumunda.`,
    ) + from64(real));
    else if (k === TOUR_FILES) rest = p;
    p = q;
  }
  const capped = locals.length === MAX_ENTRIES && count > MAX_ENTRIES;
  if (capped) B.partial(CAP);
  if (rest >= 0) B.step(rest, (capped ? Math.max(p, Math.min(dir + cdSize, e)) : p) - rest, t(
    `The other ${count - TOUR_FILES} entries are read the same way. That is the whole file list, read without touching any file data.`,
    `Kalan ${count - TOUR_FILES} kayıt aynı biçimde okunur. Bu, hiçbir dosya verisine dokunmadan okunan dosya listesinin tamamıdır.`,
  ) + (capped ? ' ' + CAP : ''));
  // only when the entries end right where the end records start is their length surely the directory's
  const wrong = p === (has64 ? z64 : e) && p - dir !== cdSize;
  if (wrong) B.step(dir, Math.max(p - dir, 1), t(
    `The entries end at ${hx(p)}: they take ${size(t, p - dir)}, not the ${size(t, cdSize)} the end record gives as the directory size.`,
    `Kayıtlar ${hx(p)} konumunda bitiyor: ${size(t, p - dir)} tutuyorlar; son kaydın dizin boyutu olarak verdiği ise ${size(t, cdSize)}.`,
  ));
  const CS = t('Central directory size', 'Merkezi dizin boyutu');
  // seq adds these fields, so the wrong size is marked as it is added
  const W: Builder = !wrong ? B : { ...B, add: (o, n, k, name, val, desc) => {
    if (name !== CS) return B.add(o, n, k, name, val, desc);
    const q = B.add(o, n, k, name, val + t(' · the entries take ', ' · kayıtların tuttuğu yer ') + by(p - dir), desc);
    B.bad();
    return q;
  } };

  if (has64) {
    B.group(t('ZIP64 end of central directory', 'ZIP64 merkezi dizin sonu'));
    const w = seq(r, in64 ? W : B, z64, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 06 06', t('ZIP64 end of central directory record (0x06064B50), for archives past the 16-bit and 32-bit limits or written to a stream.', 'ZIP64 merkezi dizin sonu kaydı (0x06064B50); 16 ve 32 bit sınırlarını aşan ya da bir akışa yazılan arşivler için.')],
      ['sz', 8, 'len', t('Record size', 'Kayıt boyutu'), by, t('Size of the rest of this record, without the first 12 bytes.', 'Bu kaydın ilk 12 byte dışındaki boyutu.')],
      ['mb', 2, 'hdr', t('Version made by', 'Oluşturan sürüm'), (x) => ver(Number(x) & 255)],
      ['ver', 2, 'hdr', t('Version needed', 'Gereken sürüm'), ver],
      ['dn', 4, 'hdr', t('Disk number', 'Disk numarası')],
      ['cd', 4, 'hdr', t('Disk where the directory starts', 'Dizinin başladığı disk')],
      ['n1', 8, 'hdr', t('Entries on this disk', 'Bu diskteki kayıt sayısı')],
      ['n', 8, 'hdr', t('Total entries', 'Toplam kayıt sayısı')],
      ['cs', 8, 'len', CS, by],
      ['co', 8, 'len', t('Central directory offset', 'Merkezi dizin ofseti'), place],
    ]);
    const ext = Math.min(Number(w.sz) + 12, l - z64) - 56;
    if (ext > 0) B.add(w._end, ext, 'dat', t('Extensible data', 'Genişletilebilir veri'), by(ext));
    B.group(t('ZIP64 end of central directory locator', 'ZIP64 merkezi dizin sonu bulucusu'));
    seq(r, B, l, [
      ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 06 07', t('ZIP64 locator (0x07064B50): where the ZIP64 record is.', 'ZIP64 bulucusu (0x07064B50): ZIP64 kaydının yeri.')],
      ['dk', 4, 'hdr', t('Disk with the ZIP64 record', 'ZIP64 kaydının diski')],
      ['o', 8, 'len', t('ZIP64 record offset', 'ZIP64 kaydı ofseti'), place],
      ['nd', 4, 'hdr', t('Total disks', 'Toplam disk sayısı')],
    ]);
  }

  B.group(t('End of central directory (EOCD)', 'Merkezi dizin sonu (EOCD)'));
  const v = seq(r, in64 ? B : W, e, [
    ['sig', 4, 'sig', t('Signature', 'İmza'), () => 'PK 05 06', t('End of central directory record (0x06054B50). Readers search backwards from the end for it.', 'Merkezi dizin sonu kaydı (0x06054B50). Okuyucular dosyanın sonundan geriye bu imzayı arar.')],
    ['dn', 2, 'hdr', t('Disk number', 'Disk numarası')],
    ['cd', 2, 'hdr', t('Disk where the directory starts', 'Dizinin başladığı disk')],
    ['n1', 2, 'hdr', t('Entries on this disk', 'Bu diskteki kayıt sayısı')],
    ['n', 2, 'hdr', t('Total entries', 'Toplam kayıt sayısı')],
    ['cs', 4, 'len', CS, by],
    ['co', 4, 'len', t('Central directory offset', 'Merkezi dizin ofseti'), place, t('0xFFFFFFFF means the real value is in the ZIP64 record.', '0xFFFFFFFF ise gerçek değer ZIP64 kaydındadır.')],
    ['cl', 2, 'len', t('Comment length', 'Yorum uzunluğu'), by],
  ]);
  const cl = Number(v.cl);
  if (cl) B.add(v._end, cl, 'str', t('Archive comment', 'Arşiv yorumu'), text(v._end, cl, 0));

  // entries that point at the same local header share it, so it is read once
  const read = new Set<number>();
  for (const x of locals) if (!read.has(x.off) && x.off + 30 <= b.length && r.u32(x.off) === 0x04034b50) {
    read.add(x.off);
    local(x.off, x);
  }

  // a ZIP that starts with the file has its first local header there, or its directory after 4 bytes (Mozilla)
  const lead = Math.min(dir, has64 ? z64 : e, ...read);
  if (!end.ok || lead <= 0 || (!shift && (at(b, 0, 'PK') || at(b, 4, 'PK')))) return;
  const line = /^[ -~\t]{4,}/.exec(r.str(0, Math.min(lead, 80)))?.[0].trim();
  const what = at(b, 0, '#!') && line ? t('a script: ', 'bir betik: ') + line
    : at(b, 0, 'PK\x03\x04') ? t('starts like another ZIP archive', 'başka bir ZIP arşivi gibi başlıyor')
    : line ? t('starts with the text: ', 'şu metinle başlıyor: ') + line
    : b.subarray(0, lead).every((x) => !x) ? t('all zeros', 'hepsi sıfır') : '';
  B.group(t('Data before the archive', 'Arşivden önceki veri'));
  B.add(0, lead, 'dat', t('Data before the archive', 'Arşivden önceki veri'), by(lead) + (what && ' · ' + what), t('Not part of the ZIP. Readers find an archive from its end, so a script that runs it or a program that unpacks it can stand in front: Python zipapps, executable JARs and self-extracting archives are built like this.', 'ZIP’in parçası değil. Okuyucular arşivi sonundan bulduğu için önüne onu çalıştıran bir betik ya da açan bir program konabilir: Python zipapp’leri, çalıştırılabilir JAR’lar ve kendiliğinden açılan arşivler böyle yapılır.'));
  // two joined archives, or one that was cut and ends in a ZIP it holds: the files of the first are not in the list
  if (at(b, 0, 'PK\x03\x04')) B.bad('warn');
  B.step(0, lead, t(
    `Nothing in the archive points to the first ${size(t, lead)}: they stand in front of it, and a ZIP reader never has to look at them.`,
    `Arşivdeki hiçbir şey ilk ${size(t, lead)} için bir yer göstermez: bu veri arşivin önünde durur ve ZIP okuyucusunun ona bakması gerekmez.`,
  ));
}
