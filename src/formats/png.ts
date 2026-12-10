import { by, crc32, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

const CHUNKS: Record<string, string> = {
  IHDR: 'Görüntü başlığı: boyutlar, bit derinliği, renk tipi.',
  PLTE: 'Renk paleti (RGB üçlüleri).',
  IDAT: 'Sıkıştırılmış (zlib/DEFLATE) piksel verisi. Birden çok IDAT bloğu art arda birleştirilerek açılır.',
  IEND: 'Dosya sonu işareti; verisi her zaman boştur.',
  tEXt: 'Anahtar kelime, 0x00, Latin-1 metin.',
  zTXt: 'Sıkıştırılmış metin.',
  iTXt: 'UTF-8 metin.',
  pHYs: 'Fiziksel piksel boyutu (DPI).',
  gAMA: 'Gama değeri.',
  sRGB: 'sRGB renk uzayı amacı.',
  iCCP: 'Gömülü ICC renk profili.',
  tIME: 'Son değişiklik zamanı.',
  bKGD: 'Önerilen arka plan rengi.',
  tRNS: 'Saydamlık bilgisi.',
  cHRM: 'Renk kromatisiteleri.',
  eXIf: 'Exif meta verisi.',
  acTL: 'APNG animasyon kontrolü.',
};
const COLOR_TYPES: Record<number, string> = { 0: 'gri tonlama', 2: 'RGB', 3: 'paletli', 4: 'gri + alfa', 6: 'RGBA' };

const upper = (t: string, i: number) => t.charCodeAt(i) < 97;
const caseNote = (t: string) =>
  t.length < 4
    ? ''
    : ` Harf büyüklüğü bit taşır: ${upper(t, 0) ? 'kritik' : 'yardımcı'} blok, ${upper(t, 1) ? 'standart' : 'özel'} tür, ${upper(t, 3) ? 'düzenlemeden sonra kopyalanmamalı' : 'güvenle kopyalanabilir'}.`;

export function png(b: Uint8Array, B: Builder) {
  const r = reader(b, false);
  B.group('PNG imzası');
  B.add(0, 8, 'sig', 'İmza', '89 50 4E 47 0D 0A 1A 0A', 'Her PNG bu 8 byte ile başlar. 0x89 7-bit aktarımı, \\r\\n ve \\n satır sonu dönüşümlerini yakalar; 0x1A DOS’ta type komutunu durdurur.');
  let p = 8;
  while (p + 12 <= b.length) {
    const L = r.u32(p);
    const t = r.str(p + 4, 4);
    const d = p + 8;
    B.group(t + ' bloğu');
    B.add(p, 4, 'len', 'Uzunluk', by(L), 'Veri alanının uzunluğu (big-endian). Tür ve CRC alanlarını kapsamaz.');
    B.add(p + 4, 4, 'hdr', 'Blok türü', t, (CHUNKS[t] ?? 'Bu sayfada açıklaması olmayan blok türü.') + caseNote(t));
    if (t === 'IHDR' && L >= 13 && d + 13 <= b.length) {
      B.add(d, 4, 'hdr', 'Genişlik', r.u32(d) + ' px');
      B.add(d + 4, 4, 'hdr', 'Yükseklik', r.u32(d + 4) + ' px');
      B.add(d + 8, 1, 'hdr', 'Bit derinliği', b[d + 8], 'Kanal ya da palet indeksi başına bit.');
      B.add(d + 9, 1, 'hdr', 'Renk tipi', b[d + 9] + ' · ' + (COLOR_TYPES[b[d + 9]!] ?? 'geçersiz'), 'Bit 0 palet, bit 1 renk, bit 2 alfa kanalı demektir.');
      B.add(d + 10, 1, 'hdr', 'Sıkıştırma yöntemi', b[d + 10] + (b[d + 10] ? ' · geçersiz' : ' · deflate'));
      B.add(d + 11, 1, 'hdr', 'Filtre yöntemi', b[d + 11] + (b[d + 11] ? ' · geçersiz' : ' · uyarlamalı (satır başına 5 filtre)'));
      B.add(d + 12, 1, 'hdr', 'Geçmeli (interlace)', b[d + 12] ? '1 · Adam7' : '0 · yok');
      if (L > 13) B.add(d + 13, L - 13, 'dat', 'Fazla veri', by(L - 13));
    } else if (t === 'tEXt' && L) {
      const z = b.indexOf(0, d);
      if (z >= d && z < d + L) {
        B.add(d, z - d, 'str', 'Anahtar kelime', r.str(d, z - d));
        B.add(z, 1, 'hdr', 'Ayırıcı', '0x00');
        B.add(z + 1, d + L - z - 1, 'str', 'Metin', r.str(z + 1, d + L - z - 1), 'Latin-1 kodlu metin.');
      } else B.add(d, L, 'dat', 'Veri', by(L));
    } else if (L) B.add(d, L, 'dat', 'Veri', by(L), CHUNKS[t] ?? '');
    if (d + L + 4 > b.length) break;
    const c = r.u32(d + L);
    const ok = crc32(b, p + 4, d + L) === c;
    B.add(d + L, 4, 'chk', 'CRC-32', hx(c) + (ok ? ' · doğru' : ' · UYUŞMUYOR'), 'Tür ve veri byte’ları üzerinden hesaplanan CRC-32. Bu sayfa yeniden hesaplayıp karşılaştırır.');
    p = d + L + 4;
    if (t === 'IEND') break;
  }
}
