import { H2, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { size } from '../core/model';
import { nums } from './bmp';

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
  0x57: ['1252', 'the current ANSI code page, assumed Western here', 'geçerli ANSI kod sayfası, burada Batı Avrupa varsayılıyor'],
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

/** Columns the tour names one by one, in the descriptors and in the first record; the rest are summed up. */
const TOUR_COLS = 10;
const TOUR_CELLS = 6;

/** The read-order tour: the 32-byte header, the column descriptors to 0x0D, then the records from the header length on. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const num = nums(t);
  if (len < HDR) return B.step(0, len, t(`The file is only ${size(t, len)} long; the header needs 32.`, `Dosya yalnızca ${size(t, len)}; başlık 32 byte ister.`));
  const r = reader(b, true);
  const ver = b[0]!;
  const vfp = isVfp(ver);
  const [count, hl, rl] = [r.u32(4), r.u16(8), r.u16(10)];
  // dBASE marks a memo file in bit 7 of the version byte, Visual FoxPro in bit 1 of byte 28; FoxPro 2 (0xF5) by the version alone
  const memo = vfp ? (b[28]! & 2 ? '.fpt' : '') : ver === 0xf5 ? '.fpt' : ver !== 0xfb && (ver & 7) === 3 && ver & 0x80 ? '.dbt' : '';
  const name = versionName(t, ver);
  B.step(0, 1, t(`Read the 32-byte header from the start. The version byte is 0x${H2[ver]}: `, `32 byte’lık başlığı baştan oku. Sürüm byte’ı 0x${H2[ver]}: `)
    + (name ?? t('not a version this site knows, so the rest may not follow the dBASE layout', 'bu sitenin tanıdığı bir sürüm değil; geri kalanı dBASE düzenine uymayabilir'))
    + (memo && !vfp ? t(`. ${ver === 0xf5 ? 'This version says' : 'Bit 7 is set, which says'} a ${memo} memo file goes with the table; that is a separate file, not part of this one.`, `. ${ver === 0xf5 ? 'Bu sürüm' : 'Açık olan 7. bit'} tablonun yanında bir ${memo} memo dosyası olduğunu söyler; o ayrı bir dosyadır, bu dosyanın parçası değildir.`) : '.'));
  B.step(1, 3, t(`The last update date, one byte each: year ${b[1]} + 1900 = ${1900 + b[1]!}, month ${b[2]}, day ${b[3]}.`, `Son güncelleme tarihi, her biri bir byte: yıl ${b[1]} + 1900 = ${1900 + b[1]!}, ay ${b[2]}, gün ${b[3]}.`));
  B.step(4, 4, t(`The record count, ${num(count)}, deleted records included.`, `Kayıt sayısı ${num(count)}; silinmiş kayıtlar dahil.`));
  B.step(8, 2, t(`The header length, ${num(hl)} (${hx(hl)}): the first record starts there.`, `Başlık uzunluğu ${num(hl)} (${hx(hl)}): ilk kayıt orada başlar.`));
  B.step(10, 2, t(`The record length, ${num(rl)}: every record takes that many bytes, its deletion flag included.`, `Kayıt uzunluğu ${num(rl)}: her kayıt, silme işareti dahil bu kadar byte tutar.`));
  if (vfp) B.step(28, 1, t(`Visual FoxPro keeps its table flags in byte 28: 0x${H2[b[28]!]}. `, `Visual FoxPro tablo bayraklarını 28. byte’ta tutar: 0x${H2[b[28]!]}. `)
    + (memo ? t('Bit 1 is set: a .fpt memo file goes with the table; it is a separate file, not part of this one.', '1. bit açık: tablonun yanında bir .fpt memo dosyası vardır; o ayrı bir dosyadır, bu dosyanın parçası değildir.') : t('Bit 1 is clear: no .fpt memo file goes with the table.', '1. bit kapalı: tablonun yanında .fpt memo dosyası yoktur.')));
  const lang = LANG[b[29]!];
  B.step(29, 1, t(`The language driver at byte 29 is 0x${H2[b[29]!]}`, `29. byte’taki dil sürücüsü 0x${H2[b[29]!]}`)
    + (lang ? t(`: ${lang[1]}, code page ${lang[0]}. Decode the text columns with it.`, `: ${lang[2]}, kod sayfası ${lang[0]}. Metin sütunlarını bununla çöz.`)
      : b[29] ? t(', which this site does not map to a code page.', '; bu site onu bir kod sayfasına eşlemiyor.') : t(': not set, so the file does not say which code page its text is in.', ': ayarlanmamış; dosya metninin hangi kod sayfasında olduğunu söylemiyor.')));

  const cols: Col[] = [];
  let p = HDR;
  let w = 1;
  while (p < len && b[p] !== 0x0d && cols.length < MAX_COLS) {
    const k = cols.length + 1;
    if (p + DESC > len) return B.step(p, len - p, t(`Column descriptor ${k} at ${hx(p)} needs 32 bytes, but the file ends at ${hx(len)}.`, `${hx(p)} konumundaki ${k}. sütun tanımlayıcısı 32 byte ister, ama dosya ${hx(len)} konumunda bitiyor.`));
    const c = { name: nameOf(b.subarray(p, p + 11)), type: String.fromCharCode(b[p + 11]!), len: b[p + 16]!, dec: b[p + 17]! };
    cols.push(c);
    if (k <= TOUR_COLS) B.step(p, DESC, t(`Column ${k} at ${hx(p)}: name “${c.name}”, type ${c.type} (${typeName(t, c.type)}), ${size(t, c.len)}${c.dec ? `, ${c.dec} decimal${c.dec === 1 ? '' : 's'}` : ''}. `, `${hx(p)} konumunda ${k}. sütun: adı “${c.name}”, türü ${c.type} (${typeName(t, c.type)}), ${size(t, c.len)}${c.dec ? `, ${c.dec} ondalık` : ''}. `)
      + (c.len === 1 ? t(`In a record it takes byte ${num(w)}.`, `Kayıtta ${num(w)}. byte’ı tutar.`) : c.len ? t(`In a record it takes bytes ${num(w)} to ${num(w + c.len - 1)}.`, `Kayıtta ${num(w)}. ile ${num(w + c.len - 1)}. byte’lar arasını tutar.`) : t('It takes no room in a record.', 'Kayıtta yer tutmaz.')));
    w += c.len;
    p += DESC;
  }
  if (cols.length > TOUR_COLS) B.step(HDR + TOUR_COLS * DESC, p - HDR - TOUR_COLS * DESC, t(`Read the other ${num(cols.length - TOUR_COLS)} descriptors the same way, 32 bytes each, up to ${hx(p)}.`, `Kalan ${num(cols.length - TOUR_COLS)} tanımlayıcıyı da aynı biçimde, 32’şer byte olarak ${hx(p)} konumuna kadar oku.`));
  if (p >= len || b[p] !== 0x0d) {
    const why = p >= len ? t(`the file ends at ${hx(len)} before the 0x0D that should end them`, `dosya, onları bitirmesi gereken 0x0D gelmeden ${hx(len)} konumunda bitiyor`) : t('there is still no 0x0D, so this walk stops', 'hâlâ 0x0D yok; bu okuma burada durur');
    return B.step(cols.length ? p - DESC : 0, cols.length ? DESC : HDR, t(`After ${num(cols.length)} column descriptors ${why}.`, `${num(cols.length)} sütun tanımlayıcısından sonra ${why}.`));
  }
  const need = HDR + cols.length * DESC + 1 + (vfp ? BACKLINK : 0);
  const sum = cols.length <= 8 ? `1 + ${cols.map((c) => c.len).join(' + ') || '0'}` : t(`1 + the ${cols.length} column lengths`, `1 + ${cols.length} sütun uzunluğu`);
  B.step(p, 1, t(`0x0D at ${hx(p)} ends the descriptors: ${num(cols.length)} column${cols.length === 1 ? '' : 's'}. `, `${hx(p)} konumundaki 0x0D tanımlayıcıları bitirir: ${num(cols.length)} sütun. `)
    + t(`32 + ${cols.length} × 32 + 1${vfp ? ' + 263' : ''} = ${num(need)}`, `32 + ${cols.length} × 32 + 1${vfp ? ' + 263' : ''} = ${num(need)}`)
    + (need === hl ? t(', the header length.', ', yani başlık uzunluğu.') : t(`, but the header length says ${num(hl)}; the records start where the header length puts them.`, `, ama başlık uzunluğu ${num(hl)} diyor; kayıtlar başlık uzunluğunun gösterdiği yerde başlar.`))
    + t(` ${sum} = ${num(w)}`, ` ${sum} = ${num(w)}`)
    + (w === rl ? t(', the record length.', ', yani kayıt uzunluğu.') : t(`, but the record length says ${num(rl)}.`, `, ama kayıt uzunluğu ${num(rl)} diyor.`)));
  p++;
  if (vfp && p + BACKLINK <= hl && p + BACKLINK <= len) {
    const s = latin1(b.subarray(p, p + BACKLINK)).replace(/\0[\s\S]*$/, '');
    B.step(p, BACKLINK, s
      ? t(`Visual FoxPro puts a 263-byte database backlink after the terminator: the table belongs to the database “${s}”.`, `Visual FoxPro sonlandırıcının ardına 263 byte’lık bir veritabanı geri bağlantısı koyar: tablo “${s}” veritabanına aittir.`)
      : t('Visual FoxPro puts a 263-byte database backlink after the terminator. Its first byte is 00: a free table, in no .dbc database.', 'Visual FoxPro sonlandırıcının ardına 263 byte’lık bir veritabanı geri bağlantısı koyar. İlk byte’ı 00: hiçbir .dbc veritabanına ait olmayan serbest bir tablo.'));
  }
  if (hl < p) return B.step(8, 2, t(`The header length, ${hx(hl)}, points before the end of the column descriptors at ${hx(p)}: the records cannot start there.`, `Başlık uzunluğu ${hx(hl)}, sütun tanımlayıcılarının bittiği ${hx(p)} konumundan önceyi gösteriyor: kayıtlar orada başlayamaz.`));
  if (hl >= len) return B.step(8, 2, t(`The records should start at ${hx(hl)}, but the file ends at ${hx(len)}: `, `Kayıtlar ${hx(hl)} konumunda başlamalıydı, ama dosya ${hx(len)} konumunda bitiyor: `)
    + (count ? t(`all ${num(count)} records are missing.`, `${num(count)} kaydın hepsi eksik.`) : t('there are no records, and no 0x1A end-of-file marker.', 'kayıt yok, 0x1A dosya sonu işareti de yok.')));
  if (count && !rl) return B.step(10, 2, t('With a record length of 0 no record can be read.', 'Kayıt uzunluğu 0 olunca hiçbir kayıt okunamaz.'));

  const fit = rl ? Math.floor((len - hl) / rl) : 0;
  const n = Math.min(count, fit);
  const flag = (o: number) => `${H2[b[o]!]}: ` + (b[o] === 0x20 ? t('a space, so the record is live.', 'bir boşluk, yani kayıt canlı.')
    : b[o] === 0x2a ? t('*, so the record is marked deleted; its bytes stay in the file until the table is packed.', '*, yani kayıt silinmiş olarak işaretli; byte’ları tablo sıkıştırılana kadar dosyada kalır.')
    : t('neither a space nor *: not a flag the format defines.', 'ne boşluk ne *: biçimin tanımladığı bir işaret değil.'));
  const steps: [number, number, string][] = [];
  if (n) {
    steps.push([hl, 1, t(`Jump to the header length, ${hx(hl)}: record 1 starts with its deletion flag, ${flag(hl)}`, `Başlık uzunluğunun gösterdiği ${hx(hl)} konumuna atla: 1. kayıt silme işaretiyle başlar, ${flag(hl)}`)]);
    let off = 1;
    let shown = 0;
    let k = 0;
    for (; k < cols.length && off < rl && shown < TOUR_CELLS; k++) {
      const c = cols[k]!;
      if (!c.len) continue;
      const z = Math.min(c.len, rl - off);
      const q = hl + off;
      const v = cell(t, c, b.subarray(q, q + z));
      const text = c.type === 'C' || c.type === 'V' ? `“${v}”` : v;
      const label = c.name || t(`Column ${k + 1}`, `Sütun ${k + 1}`);
      const box = c.type === 'M' || c.type === 'G' || c.type === 'P' || (c.type === 'B' && z !== 8);
      steps.push([q, z, t(`${label} is at ${hx(hl)} + ${off} = ${hx(q)}${off === 1 ? ' (the 1 skips the deletion flag)' : ''}, ${size(t, z)}: ${text}.`, `${label}: ${hx(hl)} + ${off} = ${hx(q)}${off === 1 ? ' (1, silme işaretini atlar)' : ''} konumunda ${size(t, z)}: ${text}.`)
        + (box ? t(` It is a block number in the ${memo || 'memo'} file; the memo itself is in that separate file, not in this one.`, ` Bu, ${memo || 'memo'} dosyasındaki bir blok numarasıdır; memonun kendisi o ayrı dosyadadır, bu dosyada değil.`) : '')]);
      off += z;
      shown++;
    }
    const rest = off < rl ? cols.slice(k).filter((c) => c.len).length : 0;
    if (rest > 0) steps[steps.length - 1]![2] += t(` The other ${num(rest)} column${rest === 1 ? '' : 's'} follow${rest === 1 ? 's' : ''} the same way, to the end of the record at ${hx(hl + rl)}.`, ` Kalan ${num(rest)} sütun da aynı biçimde, ${hx(hl + rl)} konumundaki kayıt sonuna kadar sürer.`);
  }
  if (n >= 2) steps.push([hl + rl, rl, t(`Record 2 starts at ${hx(hl)} + 1 × ${num(rl)} = ${hx(hl + rl)}. Its flag is ${flag(hl + rl)}`, `2. kayıt ${hx(hl)} + 1 × ${num(rl)} = ${hx(hl + rl)} konumunda başlar. İşareti ${flag(hl + rl)}`)]);
  if (n >= 3) {
    const o = hl + (n - 1) * rl;
    steps.push([o, rl, (n > 3 ? t(`Record i starts at ${hx(hl)} + (i − 1) × ${num(rl)}. `, `i. kayıt ${hx(hl)} + (i − 1) × ${num(rl)} konumunda başlar. `) : '')
      + t(`The last of the ${num(n)}${count > n ? ' whole' : ''} records is at ${hx(hl)} + ${num(n - 1)} × ${num(rl)} = ${hx(o)}. Its flag is ${flag(o)}`, `${num(n)}${count > n ? ' tam' : ''} kaydın sonuncusu ${hx(hl)} + ${num(n - 1)} × ${num(rl)} = ${hx(o)} konumunda. İşareti ${flag(o)}`)]);
  }
  p = hl + n * rl;
  let end: string;
  if (count > n) {
    end = (n ? t(`The header counts ${num(count)} records, but after ${num(n)} whole one${n === 1 ? '' : 's'} the file ends at ${hx(len)}`, `Başlık ${num(count)} kayıt sayıyor, ama ${num(n)} tam kayıttan sonra dosya ${hx(len)} konumunda bitiyor`)
      : t(`The header counts ${num(count)} records, but the file ends at ${hx(len)} before the first whole one`, `Başlık ${num(count)} kayıt sayıyor, ama dosya ilk tam kayıttan önce ${hx(len)} konumunda bitiyor`))
      + (p < len ? t(`; the ${size(t, len - p)} left at ${hx(p)} ${len - p === 1 ? 'is' : 'are'} not a whole record.`, `; ${hx(p)} konumunda kalan ${size(t, len - p)} tam bir kayıt değil.`) : '.');
  } else if (b[p] === EOF) {
    const at = n ? `${hx(hl)} + ${num(n)} × ${num(rl)} = ${hx(p)}` : hx(p);
    end = t(`${n ? '' : 'There are no records. '}At ${at} the 0x1A end-of-file marker closes the table`, `${n ? '' : 'Kayıt yok. '}${at} konumundaki 0x1A dosya sonu işareti tabloyu kapatır`)
      + (p + 1 < len ? t(`; the ${size(t, len - p - 1)} after it ${len - p === 2 ? 'is' : 'are'} not part of it.`, `; ardından gelen ${size(t, len - p - 1)} tablonun parçası değil.`) : t('. That is the end of the file.', '. Dosya da orada biter.'));
    steps.push([p, 1, end]);
    end = '';
  } else if (p < len) {
    end = (n ? t(`After the last record, at ${hx(p)},`, `Son kayıttan sonra, ${hx(p)} konumunda`) : t(`The header counts no records; at ${hx(p)},`, `Başlık hiç kayıt saymıyor; ${hx(p)} konumunda`))
      + t(` the byte is ${H2[b[p]!]}, not the 0x1A end-of-file marker: the ${size(t, len - p)} from here ${len - p === 1 ? 'is' : 'are'} not part of the table.`, ` byte ${H2[b[p]!]}; 0x1A dosya sonu işareti değil: buradan itibaren ${size(t, len - p)} tablonun parçası değil.`);
  } else end = t(` The file ends at ${hx(len)}, right after the last record, without the 0x1A end-of-file marker the format puts there.`, ` Dosya, son kaydın hemen ardından ${hx(len)} konumunda, biçimin oraya koyduğu 0x1A dosya sonu işareti olmadan bitiyor.`);
  if (end && p < len) steps.push([p, len - p, end.trim()]);
  else if (end) {
    if (steps.length) steps[steps.length - 1]![2] += end.startsWith(' ') ? end : ' ' + end;
    else steps.push([8, 2, end.trim()]);
  }
  for (const [o, z, s] of steps) B.step(o, z, s);
}

export function dbf(b: Uint8Array, B: Builder) {
  const { t } = B;
  tour(b, B);
  const h = slice(b, 0, HDR);
  const r = reader(h, true);
  const ver = h[0]!;
  const vfp = isVfp(ver);
  const [count, hl, rl] = [r.u32(4), r.u16(8), r.u16(10)];

  B.group(t('Header', 'Başlık'));
  B.add(0, 1, 'hdr', t('Version', 'Sürüm'), `0x${H2[ver]} (${versionName(t, ver) ?? t('unknown', 'bilinmiyor')})`, t('Which program wrote the table and whether a memo file (.dbt or .fpt) goes with it.', 'Tabloyu hangi programın yazdığı ve yanında bir memo dosyası (.dbt ya da .fpt) olup olmadığı.'));
  // the bit layout is dBASE's; FoxPro 2 (0xF5), FoxBASE (0xFB) and dBASE 5 (0x05) only use the whole byte
  if ((ver & 7) === 3 && ver !== 0xfb)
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
    p = B.add(p, BACKLINK, 'str', t('Database backlink', 'Veritabanı geri bağlantısı'), s || t('none (free table)', 'yok (serbest tablo)'), t('Path of the .dbc database container the table belongs to; the first byte is 00 for a free table.', 'Tablonun ait olduğu .dbc veritabanı kabının yolu; serbest tabloda ilk byte 00’dır.'));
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
