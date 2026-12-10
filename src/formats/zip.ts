import { by, crc32, hx, pad, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import { seq } from '../core/model';
import type { Builder, Spec } from '../core/model';

const METHODS: Record<number, string> = { 0: 'stored (sıkıştırmasız)', 8: 'deflate', 9: 'deflate64', 12: 'bzip2', 14: 'LZMA', 93: 'zstd', 95: 'xz', 99: 'AES şifreli' };
const OS: Record<number, string> = { 0: 'MS-DOS', 3: 'Unix', 10: 'NTFS', 19: 'macOS' };

const ver = (x: Int) => ((Number(x) / 10) | 0) + '.' + (Number(x) % 10);
const flags = (x: Int) => {
  const f = Number(x);
  const a: string[] = [];
  if (f & 1) a.push('şifreli');
  if (f & 8) a.push('veri tanımlayıcı var');
  if (f & 0x800) a.push('UTF-8 ad');
  return hx(f) + (a.length ? ' · ' + a.join(', ') : '');
};
const method = (x: Int) => x + ' · ' + (METHODS[Number(x)] ?? 'bilinmiyor');
const dosTime = (x: Int) => {
  const t = Number(x);
  return `${pad(t >> 11)}:${pad((t >> 5) & 63)}:${pad((t & 31) * 2)}`;
};
const dosDate = (x: Int) => {
  const d = Number(x);
  return `${(d >> 9) + 1980}-${pad((d >> 5) & 15)}-${pad(d & 31)}`;
};
const unixMode = (x: Int) => {
  const m = Number(x) >>> 16;
  return hx(x) + (m ? ' · Unix izinleri ' + (m & 0o7777).toString(8) : '');
};

const COMMON: Spec = [
  ['fl', 2, 'hdr', 'Genel amaçlı bayraklar', flags, 'Bit 0 şifreleme, bit 3 boyutların veriden sonra gelmesi, bit 11 UTF-8 dosya adı.'],
  ['m', 2, 'hdr', 'Sıkıştırma yöntemi', method],
  ['t', 2, 'hdr', 'Değişiklik saati (DOS)', dosTime, 'DOS biçimi: saat 5 bit, dakika 6 bit, saniye/2 5 bit.'],
  ['d', 2, 'hdr', 'Değişiklik tarihi (DOS)', dosDate, 'DOS biçimi: 1980’den itibaren yıl 7 bit, ay 4 bit, gün 5 bit.'],
  ['crc', 4, 'chk', 'CRC-32', hx, 'Sıkıştırılmamış verinin CRC-32’si.'],
  ['cs', 4, 'len', 'Sıkıştırılmış boyut', by],
  ['us', 4, 'len', 'Açık boyut', by],
  ['nl', 2, 'len', 'Ad uzunluğu', by],
  ['xl', 2, 'len', 'Ek alan uzunluğu', by],
];

const MAX_ENTRIES = 5000;

export function zip(b: Uint8Array, B: Builder) {
  const r = reader(b, true);

  const local = (p: number, cs: number): number => {
    const nl = r.u16(p + 26);
    const xl = r.u16(p + 28);
    B.group('Yerel dosya · ' + r.utf(p + 30, nl));
    const v = seq(r, B, p, [
      ['sig', 4, 'sig', 'İmza', () => 'PK 03 04', 'Yerel dosya başlığı (0x04034B50). “PK”, formatın yaratıcısı Phil Katz’ın baş harfleri.'],
      ['ver', 2, 'hdr', 'Gereken sürüm', ver],
      ...COMMON,
    ]);
    let q = v._end;
    q = B.add(q, nl, 'str', 'Dosya adı', r.utf(q, nl));
    if (xl) q = B.add(q, xl, 'dat', 'Ek alan', by(xl), 'Etiket-uzunluk kayıtları: ZIP64 boyutları, Unix zaman damgaları, NTFS zamanları.');
    let check = '';
    if (Number(v.m) === 0 && q + cs <= b.length) check = crc32(b, q, q + cs) === Number(v.crc) ? ' · CRC doğru' : ' · CRC UYUŞMUYOR';
    const m = Number(v.m);
    q = B.add(q, cs, 'dat', 'Dosya verisi', by(cs) + check, m === 0 ? 'Sıkıştırılmamış içerik; olduğu gibi okunabilir.' : 'Sıkıştırılmış içerik (' + (METHODS[m] ?? 'bilinmeyen yöntem') + ').');
    if (Number(v.fl) & 8 && q + 12 <= b.length) {
      B.group('Veri tanımlayıcı · ' + r.utf(p + 30, nl));
      if (r.u32(q) === 0x08074b50) q = B.add(q, 4, 'sig', 'İmza', 'PK 07 08', 'İsteğe bağlı veri tanımlayıcı imzası.');
      q = seq(r, B, q, [['crc', 4, 'chk', 'CRC-32', hx], ['cs', 4, 'len', 'Sıkıştırılmış boyut', by], ['us', 4, 'len', 'Açık boyut', by]])._end;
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
    let p = 0;
    for (let k = 0; k < MAX_ENTRIES && p + 30 <= b.length && r.u32(p) === 0x04034b50; k++) p = local(p, r.u32(p + 18));
    return;
  }

  // shortcut: ZIP64 records (0xFFFFFFFF sizes and offsets) are not followed yet
  const locals: [number, number][] = [];
  let p = r.u32(e + 16);
  for (let k = 0; k < r.u16(e + 10) && k < MAX_ENTRIES && p + 46 <= b.length && r.u32(p) === 0x02014b50; k++) {
    const nl = r.u16(p + 28);
    const xl = r.u16(p + 30);
    const cl = r.u16(p + 32);
    B.group('Merkezi dizin · ' + r.utf(p + 46, nl));
    const v = seq(r, B, p, [
      ['sig', 4, 'sig', 'İmza', () => 'PK 01 02', 'Merkezi dizin kaydı (0x02014B50). Arşivleyiciler dosya listesini buradan okur.'],
      ['mb', 2, 'hdr', 'Oluşturan sürüm', (x) => (OS[Number(x) >> 8] ?? 'sistem ' + (Number(x) >> 8)) + ' · ' + ver(Number(x) & 255), 'Üst byte işletim sistemi, alt byte ZIP spesifikasyon sürümü.'],
      ['ver', 2, 'hdr', 'Gereken sürüm', ver],
      ...COMMON,
      ['cl', 2, 'len', 'Yorum uzunluğu', by],
      ['dk', 2, 'hdr', 'Başlangıç diski'],
      ['ia', 2, 'hdr', 'İç öznitelikler', hx, 'Bit 0: metin dosyası olabilir.'],
      ['ea', 4, 'hdr', 'Dış öznitelikler', unixMode, 'Unix’te üst 16 bit dosya kipi (izinler) olur.'],
      ['off', 4, 'len', 'Yerel başlık ofseti', hx, 'Bu dosyanın yerel başlığının dosya başından uzaklığı.'],
    ]);
    let q = B.add(v._end, nl, 'str', 'Dosya adı', r.utf(v._end, nl));
    if (xl) q = B.add(q, xl, 'dat', 'Ek alan', by(xl));
    if (cl) q = B.add(q, cl, 'str', 'Dosya yorumu', r.utf(q, cl));
    locals.push([Number(v.off), Number(v.cs)]);
    p = q;
  }

  B.group('Merkezi dizin sonu (EOCD)');
  const v = seq(r, B, e, [
    ['sig', 4, 'sig', 'İmza', () => 'PK 05 06', 'Merkezi dizin sonu kaydı (0x06054B50). Okuyucular dosyanın sonundan geriye bu imzayı arar.'],
    ['dn', 2, 'hdr', 'Disk numarası'],
    ['cd', 2, 'hdr', 'Dizinin başladığı disk'],
    ['n1', 2, 'hdr', 'Bu diskteki kayıt sayısı'],
    ['n', 2, 'hdr', 'Toplam kayıt sayısı'],
    ['cs', 4, 'len', 'Merkezi dizin boyutu', by],
    ['co', 4, 'len', 'Merkezi dizin ofseti', hx, '0xFFFFFFFF ise gerçek değer ZIP64 kaydındadır.'],
    ['cl', 2, 'len', 'Yorum uzunluğu', by],
  ]);
  const cl = Number(v.cl);
  if (cl) B.add(v._end, cl, 'str', 'Arşiv yorumu', r.utf(v._end, cl));

  for (const [o, cs] of locals) if (o + 30 <= b.length && r.u32(o) === 0x04034b50) local(o, cs);
}
