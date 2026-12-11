import { H2, by, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const HDR = 32;
const DESC = 32;
const BACKLINK = 263;
const EOF = 0x1a;
/** Column descriptors read before giving up on a terminator. */
const MAX_COLS = 1024;
/** Record cells mapped one by one; the remaining records are one field. */
const MAX_CELLS = 20_000;

/** Version bytes whose header is the 32-byte dBASE III/IV layout; dBASE 7 (0x04, 0x8C) uses a longer one. */
const versionName = (t: T, v: number) =>
  ({
    0x03: t('dBASE III, no memo', 'dBASE III, memo yok'),
    0x05: t('dBASE 5, no memo', 'dBASE 5, memo yok'),
    0x30: t('Visual FoxPro', 'Visual FoxPro'),
    0x31: t('Visual FoxPro, autoincrement', 'Visual FoxPro, otomatik artış'),
    0x32: t('Visual FoxPro, varchar', 'Visual FoxPro, varchar'),
    0x43: t('dBASE IV SQL table, no memo', 'dBASE IV SQL tablosu, memo yok'),
    0x63: t('dBASE IV SQL system table, no memo', 'dBASE IV SQL sistem tablosu, memo yok'),
    0x83: t('dBASE III, memo', 'dBASE III, memo'),
    0x8b: t('dBASE IV, memo', 'dBASE IV, memo'),
    0xcb: t('dBASE IV SQL table, memo', 'dBASE IV SQL tablosu, memo'),
    0xf5: t('FoxPro 2, memo', 'FoxPro 2, memo'),
    0xfb: t('FoxBASE', 'FoxBASE'),
  })[v];

const isVfp = (v: number) => v >= 0x30 && v <= 0x32;

const TYPES = 'BCDFGILMNOPQTVWY+0';

const typeName = (t: T, c: string) =>
  ({
    C: t('character', 'karakter'),
    N: t('numeric', 'sayısal'),
    D: t('date', 'tarih'),
    L: t('logical', 'mantıksal'),
    M: t('memo', 'memo'),
    F: t('float', 'kayan noktalı'),
    I: t('integer', 'tamsayı'),
    B: t('binary or double', 'ikili ya da double'),
    G: t('general (OLE)', 'genel (OLE)'),
    P: t('picture', 'resim'),
    Y: t('currency', 'para birimi'),
    T: t('date and time', 'tarih ve saat'),
    O: t('double', 'double'),
    V: t('varchar', 'varchar'),
    Q: t('varbinary', 'varbinary'),
    W: t('blob', 'blob'),
    '+': t('autoincrement', 'otomatik artış'),
    '0': t('null flags', 'null bayrakları'),
  })[c] ?? t('unknown', 'bilinmiyor');

/** Language driver IDs (byte 29) and the code page each stands for. */
const LANG: Record<number, [string, string, string]> = {
  0x01: ['437', 'DOS USA', 'DOS ABD'],
  0x02: ['850', 'DOS Multilingual', 'DOS çok dilli'],
  0x03: ['1252', 'Windows ANSI', 'Windows ANSI'],
  0x04: ['10000', 'Macintosh', 'Macintosh'],
  0x57: ['1252', 'ANSI', 'ANSI'],
  0x64: ['852', 'DOS Eastern European', 'DOS Doğu Avrupa'],
  0x65: ['866', 'DOS Russian', 'DOS Rusça'],
  0x6b: ['857', 'DOS Turkish', 'DOS Türkçe'],
  0x7d: ['1255', 'Windows Hebrew', 'Windows İbranice'],
  0x7e: ['1256', 'Windows Arabic', 'Windows Arapça'],
  0xc8: ['1250', 'Windows Eastern European', 'Windows Doğu Avrupa'],
  0xc9: ['1251', 'Windows Russian', 'Windows Rusça'],
  0xca: ['1254', 'Windows Turkish', 'Windows Türkçe'],
  0xcb: ['1253', 'Windows Greek', 'Windows Yunanca'],
};

/** n bytes at o, zero-filled past the end of the file, so a cut header still reads. */
const slice = (b: Uint8Array, o: number, n: number) => {
  const s = new Uint8Array(n);
  s.set(b.subarray(o, o + n));
  return s;
};
const latin1 = (s: Uint8Array) => String.fromCharCode(...s);
const nameOf = (s: Uint8Array) => latin1(s.subarray(0, 11)).replace(/\0[\s\S]*$/, '').trim();

/**
 * DBF has no magic, so the header must add up: a known version byte, a real month and day, a header length of
 * 32 + 32 per column + 1 (+ 263 for Visual FoxPro, or + 1 zero byte after the terminator in dBASE), column descriptors with a name and a known type,
 * the 0x0D terminator where the header length puts it, and a record length of 1 + the column lengths.
 */
export function dbfMatch(b: Uint8Array) {
  if (b.length < HDR + DESC + 1 || !versionName((x) => x, b[0]!)) return false;
  if (b[2]! < 1 || b[2]! > 12 || b[3]! < 1 || b[3]! > 31) return false;
  const r = reader(b, true);
  const [hl, rl] = [r.u16(8), r.u16(10)];
  const extra = hl - HDR - 1 - (isVfp(b[0]!) ? BACKLINK : 0);
  const n = Math.floor(extra / DESC);
  const pad = extra - n * DESC;
  // Clipper and some dBASE III writers put a 0x00 after the terminator and count it in the header length
  if (n < 1 || hl > b.length || !(pad === 0 || (pad === 1 && !isVfp(b[0]!) && b[HDR + n * DESC + 1] === 0))) return false;
  let sum = 1;
  for (let i = 0; i < n; i++) {
    const o = HDR + i * DESC;
    if (!/[A-Za-z_]/.test(String.fromCharCode(b[o]!)) || !TYPES.includes(String.fromCharCode(b[o + 11]!))) return false;
    sum += b[o + 16]!;
  }
  return b[HDR + n * DESC] === 0x0d && sum === rl;
}

interface Col {
  name: string;
  type: string;
  len: number;
  dec: number;
}

/** A cell's value, typed by its column. */
function cell(t: T, c: Col, s: Uint8Array) {
  const v = new DataView(s.buffer, s.byteOffset, s.byteLength);
  const a = latin1(s);
  const tr = a.trim();
  const empty = t('empty', 'boş');
  const memo = (n: number) => (n ? t(`block ${n}`, `blok ${n}`) : t('no memo', 'memo yok'));
  switch (c.type) {
    case 'C':
    case 'V':
      return a.replace(/[\0 ]+$/, '');
    case 'N':
    case 'F':
      return tr || empty;
    case 'D':
      return /^\d{8}$/.test(tr) ? `${tr.slice(0, 4)}-${tr.slice(4, 6)}-${tr.slice(6)}` : tr || empty;
    case 'L':
      return /[TtYy]/.test(a) ? `${a} ${t('(true)', '(doğru)')}` : /[FfNn]/.test(a) ? `${a} ${t('(false)', '(yanlış)')}` : `${a === ' ' ? '' : a + ' '}${t('(not set)', '(ayarlanmamış)')}`;
    case 'I':
    case '+':
      return s.length === 4 ? String(v.getInt32(0, true)) : tr;
    case 'Y': {
      if (s.length !== 8) return tr;
      const x = v.getBigInt64(0, true);
      const m = x < 0n ? -x : x;
      return `${x < 0n ? '-' : ''}${m / 10000n}.${String(m % 10000n).padStart(4, '0')}`;
    }
    case 'T': {
      if (s.length !== 8) return tr;
      const jd = v.getUint32(0, true);
      const d = new Date((jd - 2440588) * 86400000 + v.getUint32(4, true));
      return !jd ? empty : isNaN(d.getTime()) ? String(jd) : d.toISOString().slice(0, 19).replace('T', ' ');
    }
    case 'O':
      return s.length === 8 ? String(v.getFloat64(0, true)) : tr;
    case 'B':
      if (s.length === 8) return String(v.getFloat64(0, true));
    // falls through: a 10-byte B column is a dBASE binary memo
    case 'M':
    case 'G':
    case 'P':
      return s.length === 4 ? memo(v.getUint32(0, true)) : /^\d+$/.test(tr) ? memo(Number(tr)) : tr || memo(0);
    default:
      return tr || [...s].map((x) => H2[x]).join(' ');
  }
}

export function dbf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const h = slice(b, 0, HDR);
  const r = reader(h, true);
  const ver = h[0]!;
  const vfp = isVfp(ver);
  const [count, hl, rl] = [r.u32(4), r.u16(8), r.u16(10)];

  B.group(t('Header', 'Başlık'));
  B.add(0, 1, 'hdr', t('Version', 'Sürüm'), `0x${H2[ver]} (${versionName(t, ver) ?? t('unknown', 'bilinmiyor')})`, t('Which program wrote the table and whether a memo file (.dbt or .fpt) goes with it.', 'Tabloyu hangi programın yazdığı ve yanında bir memo dosyası (.dbt ya da .fpt) olup olmadığı.'));
  // the bit layout is dBASE's; FoxPro 2 (0xF5), FoxBASE (0xFB) and dBASE 5 (0x05) only use the whole byte
  if ((ver & 7) === 3)
    B.bits([
      { at: 0, w: 3, name: t('Version number', 'Sürüm numarası'), desc: t('3 for dBASE III and IV tables.', 'dBASE III ve IV tablolarında 3.') },
      { at: 3, name: t('dBASE IV memo', 'dBASE IV memo'), desc: t('A dBASE IV memo file goes with the table.', 'Tablonun yanında bir dBASE IV memo dosyası vardır.') },
      { at: 4, w: 3, name: t('SQL table', 'SQL tablosu'), desc: t('Non-zero for dBASE IV SQL tables.', 'dBASE IV SQL tablolarında sıfırdan farklı.') },
      { at: 7, name: t('Memo file', 'Memo dosyası'), desc: t('A .dbt memo file holds the text of the memo columns.', 'Memo sütunlarının metni bir .dbt dosyasındadır.') },
    ]);
  B.add(1, 3, 'hdr', t('Last update', 'Son güncelleme'), `${1900 + h[1]!}-${String(h[2]).padStart(2, '0')}-${String(h[3]).padStart(2, '0')}`, t('Year since 1900, month and day, one byte each.', '1900’den bu yana yıl, ay ve gün; her biri bir byte.'));
  B.add(4, 4, 'len', t('Record count', 'Kayıt sayısı'), String(count), t('Records in the table, deleted ones included.', 'Silinmişler dahil tablodaki kayıt sayısı.'));
  B.add(8, 2, 'len', t('Header length', 'Başlık uzunluğu'), by(hl), t('Where the first record starts: 32 + 32 per column + 1, plus 263 in Visual FoxPro.', 'İlk kaydın başladığı yer: 32 + sütun başına 32 + 1, Visual FoxPro’da ayrıca 263.'));
  B.add(10, 2, 'len', t('Record length', 'Kayıt uzunluğu'), by(rl), t('One deletion flag byte plus the lengths of all columns.', 'Bir silme işareti byte’ı artı tüm sütunların uzunlukları.'));
  B.add(12, 2, 'dat', t('Reserved', 'Ayrılmış'), by(2));
  B.add(14, 1, 'hdr', t('Incomplete transaction', 'Tamamlanmamış işlem'), h[14] ? t('yes', 'evet') : t('no', 'hayır'), t('dBASE IV sets it while a transaction is open.', 'dBASE IV bir işlem açıkken bunu ayarlar.'));
  B.add(15, 1, 'hdr', t('Encryption flag', 'Şifreleme işareti'), h[15] ? t('encrypted', 'şifreli') : t('not encrypted', 'şifresiz'), t('dBASE IV sets it when the records are encrypted.', 'dBASE IV kayıtlar şifreliyse bunu ayarlar.'));
  B.add(16, 12, 'dat', t('Multi-user area', 'Çok kullanıcılı alan'), by(12), t('Reserved for dBASE IV in a multi-user environment.', 'Çok kullanıcılı ortamda dBASE IV için ayrılmış.'));
  if (vfp) {
    B.add(28, 1, 'hdr', t('Table flags', 'Tablo bayrakları'), `0x${H2[h[28]!]}`, t('Visual FoxPro: structural .cdx index, memo file, part of a database container.', 'Visual FoxPro: yapısal .cdx dizini, memo dosyası, veritabanı kabının parçası.'));
    B.bits([
      { at: 0, name: t('Structural .cdx', 'Yapısal .cdx'), desc: t('A compound index file with the same name goes with the table.', 'Tablonun yanında aynı adlı bir birleşik dizin dosyası vardır.') },
      { at: 1, name: t('Has memo', 'Memo var'), desc: t('A .fpt memo file goes with the table.', 'Tablonun yanında bir .fpt memo dosyası vardır.') },
      { at: 2, name: t('Database container', 'Veritabanı kabı'), desc: t('The table is itself a .dbc database container.', 'Tablo kendisi bir .dbc veritabanı kabıdır.') },
    ]);
  } else {
    B.add(28, 1, 'hdr', t('Production MDX flag', 'Üretim MDX işareti'), h[28] ? t('.mdx index', '.mdx dizini') : t('no index', 'dizin yok'), t('1 when a production .mdx index file with the same name goes with the table.', 'Tablonun yanında aynı adlı bir üretim .mdx dizin dosyası varsa 1.'));
    B.bits([{ at: 0, name: t('Production .mdx', 'Üretim .mdx'), desc: t('The table has a production index file.', 'Tablonun üretim dizin dosyası vardır.') }]);
  }
  const lang = LANG[h[29]!];
  B.add(29, 1, 'hdr', t('Language driver', 'Dil sürücüsü'), `0x${H2[h[29]!]} (${lang ? t(`${lang[1]}, code page ${lang[0]}`, `${lang[2]}, kod sayfası ${lang[0]}`) : h[29] ? t('unknown', 'bilinmiyor') : t('not set', 'ayarlanmamış')})`, t('The code page the text columns are written in.', 'Metin sütunlarının yazıldığı kod sayfası.'));
  B.add(30, 2, 'dat', t('Reserved', 'Ayrılmış'), by(2));
  if (b.length <= HDR) return B.short(b.length);

  const cols: Col[] = [];
  let p = HDR;
  while (p < b.length && b[p] !== 0x0d && cols.length < MAX_COLS) {
    const d = slice(b, p, DESC);
    const c = { name: nameOf(d), type: String.fromCharCode(d[11]!), len: d[16]!, dec: d[17]! };
    cols.push(c);
    B.group(t(`Column ${cols.length}: ${c.name}`, `Sütun ${cols.length}: ${c.name}`));
    B.add(p, 11, 'str', t('Column name', 'Sütun adı'), c.name, t('Up to 10 characters, padded with zero bytes.', 'En çok 10 karakter, sıfır byte’larla doldurulur.'));
    B.add(p + 11, 1, 'hdr', t('Column type', 'Sütun türü'), `${c.type} (${typeName(t, c.type)})`, t('One ASCII letter: C character, N numeric, D date, L logical, M memo and more.', 'Tek ASCII harf: C karakter, N sayısal, D tarih, L mantıksal, M memo ve diğerleri.'));
    B.add(p + 12, 4, 'hdr', t('Data address', 'Veri adresi'), String(new DataView(d.buffer).getUint32(12, true)), t('Used in memory by dBASE; Visual FoxPro stores the column’s offset in the record.', 'dBASE bellekte kullanır; Visual FoxPro sütunun kayıt içindeki konumunu saklar.'));
    B.add(p + 16, 1, 'len', t('Column length', 'Sütun uzunluğu'), by(c.len), t('Bytes the column takes in every record.', 'Sütunun her kayıtta kapladığı byte.'));
    B.add(p + 17, 1, 'hdr', t('Decimal count', 'Ondalık basamak'), String(c.dec), t('Digits after the decimal point in N and F columns.', 'N ve F sütunlarında ondalık noktadan sonraki basamak sayısı.'));
    if (vfp) {
      B.add(p + 18, 1, 'hdr', t('Column flags', 'Sütun bayrakları'), `0x${H2[d[18]!]}`, t('Visual FoxPro column attributes.', 'Visual FoxPro sütun öznitelikleri.'));
      B.bits([
        { at: 0, name: t('System column', 'Sistem sütunu'), desc: t('Hidden from the user, such as _NullFlags.', '_NullFlags gibi kullanıcıdan gizli.') },
        { at: 1, name: t('Nullable', 'Null olabilir'), desc: t('The column can hold NULL.', 'Sütun NULL tutabilir.') },
        { at: 2, name: t('Binary', 'İkili'), desc: t('Character or memo data with no code page translation.', 'Kod sayfası çevirisi yapılmayan karakter ya da memo verisi.') },
        { at: 3, name: t('Autoincrement', 'Otomatik artış'), desc: t('The value grows by the step on every new record.', 'Değer her yeni kayıtta adım kadar artar.') },
      ]);
      B.add(p + 19, 4, 'hdr', t('Next autoincrement value', 'Sonraki otomatik artış değeri'), String(new DataView(d.buffer).getUint32(19, true)));
      B.add(p + 23, 1, 'hdr', t('Autoincrement step', 'Otomatik artış adımı'), String(d[23]));
      B.add(p + 24, 8, 'dat', t('Reserved', 'Ayrılmış'), by(8));
    } else {
      B.add(p + 18, 14, 'dat', t('Reserved', 'Ayrılmış'), by(14), t('Work area ID, SET FIELDS flag and the dBASE IV index flag; usually zero in files.', 'Çalışma alanı kimliği, SET FIELDS işareti ve dBASE IV dizin işareti; dosyalarda genelde sıfır.'));
    }
    p += DESC;
  }
  if (p >= b.length) return B.short(b.length);
  B.group(t('Header terminator', 'Başlık sonlandırıcı'));
  p = B.add(p, 1, 'sig', t('Header terminator', 'Başlık sonlandırıcı'), H2[b[p]!], t('0x0D ends the column descriptors.', '0x0D sütun tanımlayıcılarını bitirir.'));

  const start = Math.max(p, hl);
  if (vfp && p + BACKLINK <= start) {
    B.group(t('Database backlink', 'Veritabanı geri bağlantısı'));
    const s = latin1(slice(b, p, BACKLINK)).replace(/\0[\s\S]*$/, '');
    p = B.add(p, BACKLINK, 'str', t('Database backlink', 'Veritabanı geri bağlantısı'), s || t('none (free table)', 'yok (serbest tablo)'), t('Path of the .dbc database container the table belongs to; all zeros for a free table.', 'Tablonun ait olduğu .dbc veritabanı kabının yolu; serbest tabloda tamamı sıfır.'));
  }
  if (p < start) p = B.add(p, start - p, 'dat', t('Header padding', 'Başlık dolgusu'), by(start - p), t('Bytes between the terminator and the first record that the header length leaves.', 'Başlık uzunluğunun sonlandırıcı ile ilk kayıt arasında bıraktığı byte’lar.'));
  if (start >= b.length) {
    if (start > b.length || count) B.short(b.length);
    return;
  }

  // records that fit in the file; the header's count may claim more
  const fit = rl ? Math.floor((b.length - start) / rl) : 0;
  const n = Math.min(count, fit);
  const shown = Math.min(n, Math.max(1, Math.floor(MAX_CELLS / (cols.length + 1))));
  p = start;
  for (let i = 0; i < shown; i++, p += rl) {
    const del = b[p] === 0x2a;
    B.group(del ? t(`Record ${i + 1} (deleted)`, `Kayıt ${i + 1} (silinmiş)`) : t(`Record ${i + 1}`, `Kayıt ${i + 1}`));
    let q = B.add(p, 1, 'hdr', t('Deletion flag', 'Silme işareti'), `${H2[b[p]!]} (${del ? t('deleted', 'silinmiş') : b[p] === 0x20 ? t('active', 'etkin') : t('invalid', 'geçersiz')})`, t('A space for a live record, * for one marked deleted but still in the file until the table is packed.', 'Canlı kayıt için boşluk, silinmiş olarak işaretlenmiş ama tablo sıkıştırılana kadar dosyada duran kayıt için *.'));
    for (const [k, c] of cols.entries()) {
      const z = Math.min(c.len, p + rl - q);
      if (!c.len) continue;
      if (z <= 0) break;
      q = B.add(q, z, c.type === 'C' || c.type === 'V' ? 'str' : 'dat', c.name || t(`Column ${k + 1}`, `Sütun ${k + 1}`), cell(t, c, b.subarray(q, q + z)), `${c.type} (${typeName(t, c.type)}), ${by(c.len)}${c.dec ? t(`, ${c.dec} decimals`, `, ${c.dec} ondalık`) : ''}`);
    }
    if (q < p + rl) B.add(q, p + rl - q, 'dat', t('Record padding', 'Kayıt dolgusu'), by(p + rl - q), t('Record bytes past the last column: the record length is larger than the columns add up to.', 'Son sütundan sonraki kayıt byte’ları: kayıt uzunluğu sütunların toplamından büyük.'));
  }
  if (n > shown) {
    B.group(t('More records', 'Diğer kayıtlar'));
    B.add(p, (n - shown) * rl, 'dat', t('More records', 'Diğer kayıtlar'), t(`${n - shown} records`, `${n - shown} kayıt`), t(`Only the first ${shown} records are mapped one by one.`, `Yalnızca ilk ${shown} kayıt tek tek gösterilir.`));
  }
  p = start + n * rl;
  if (count > n) {
    if (p < b.length) {
      B.group(t('Partial record', 'Yarım kayıt'));
      B.add(p, b.length - p, 'dat', t('Partial record', 'Yarım kayıt'), by(b.length - p), t('The start of a record the file ends inside.', 'Dosyanın içinde bittiği bir kaydın başı.'));
    }
    return B.short(b.length);
  }
  if (p < b.length && b[p] === EOF) {
    B.group(t('End of file', 'Dosya sonu'));
    p = B.add(p, 1, 'sig', t('End-of-file marker', 'Dosya sonu işareti'), '1A', t('0x1A (Ctrl-Z) after the last record.', 'Son kayıttan sonra 0x1A (Ctrl-Z).'));
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the end of the table.', 'Tablonun bitişinden sonraki byte’lar.'));
    B.trailing();
  }
}
