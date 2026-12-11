import { by, crc32, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const chunkDesc = (t: T): Record<string, string> => ({
  IHDR: t('Image header: dimensions, bit depth, colour type.', 'Görüntü başlığı: boyutlar, bit derinliği, renk tipi.'),
  PLTE: t('Colour palette (RGB triples).', 'Renk paleti (RGB üçlüleri).'),
  IDAT: t('Compressed (zlib/DEFLATE) pixel data. Several IDAT chunks are joined before inflating.', 'Sıkıştırılmış (zlib/DEFLATE) piksel verisi. Birden çok IDAT bloğu art arda birleştirilerek açılır.'),
  IEND: t('End-of-file marker; its data is always empty.', 'Dosya sonu işareti; verisi her zaman boştur.'),
  tEXt: t('Keyword, 0x00, Latin-1 text.', 'Anahtar kelime, 0x00, Latin-1 metin.'),
  zTXt: t('Compressed text.', 'Sıkıştırılmış metin.'),
  iTXt: t('UTF-8 text.', 'UTF-8 metin.'),
  pHYs: t('Physical pixel size (DPI).', 'Fiziksel piksel boyutu (DPI).'),
  gAMA: t('Gamma value.', 'Gama değeri.'),
  sRGB: t('sRGB rendering intent.', 'sRGB renk uzayı amacı.'),
  iCCP: t('Embedded ICC colour profile.', 'Gömülü ICC renk profili.'),
  tIME: t('Last modification time.', 'Son değişiklik zamanı.'),
  bKGD: t('Suggested background colour.', 'Önerilen arka plan rengi.'),
  tRNS: t('Transparency.', 'Saydamlık bilgisi.'),
  cHRM: t('Chromaticities.', 'Renk kromatisiteleri.'),
  eXIf: t('Exif metadata.', 'Exif meta verisi.'),
  acTL: t('APNG animation control.', 'APNG animasyon kontrolü.'),
});
const colorTypes = (t: T): Record<number, string> => ({ 0: t('greyscale', 'gri tonlama'), 2: 'RGB', 3: t('palette', 'paletli'), 4: t('greyscale + alpha', 'gri + alfa'), 6: 'RGBA' });

const upper = (s: string, i: number) => s.charCodeAt(i) < 97;
const caseNote = (s: string, t: T) =>
  s.length < 4
    ? ''
    : ' ' +
      t(
        `Letter case carries bits: ${upper(s, 0) ? 'critical' : 'ancillary'} chunk, ${upper(s, 1) ? 'public' : 'private'} type, ${upper(s, 3) ? 'unsafe to copy after edits' : 'safe to copy'}.`,
        `Harf büyüklüğü bit taşır: ${upper(s, 0) ? 'kritik' : 'yardımcı'} blok, ${upper(s, 1) ? 'standart' : 'özel'} tür, ${upper(s, 3) ? 'düzenlemeden sonra kopyalanmamalı' : 'güvenle kopyalanabilir'}.`,
      );

export function png(b: Uint8Array, B: Builder) {
  const { t } = B;
  const CH = chunkDesc(t);
  const r = reader(b, false);
  B.group(t('PNG signature', 'PNG imzası'));
  B.add(0, 8, 'sig', t('Signature', 'İmza'), '89 50 4E 47 0D 0A 1A 0A', t(
    'Every PNG starts with these 8 bytes. 0x89 catches 7-bit transfers, \\r\\n and \\n catch line-ending conversion, 0x1A stops the DOS type command.',
    'Her PNG bu 8 byte ile başlar. 0x89 7-bit aktarımı, \\r\\n ve \\n satır sonu dönüşümlerini yakalar; 0x1A DOS’ta type komutunu durdurur.',
  ));
  let p = 8;
  while (p + 12 <= b.length) {
    const L = r.u32(p);
    const type = r.str(p + 4, 4);
    const d = p + 8;
    B.group(t(`${type} chunk`, `${type} bloğu`));
    B.add(p, 4, 'len', t('Length', 'Uzunluk'), by(L), t('Length of the data field (big-endian). Excludes the type and CRC.', 'Veri alanının uzunluğu (big-endian). Tür ve CRC alanlarını kapsamaz.'));
    B.add(p + 4, 4, 'hdr', t('Chunk type', 'Blok türü'), type, (CH[type] ?? t('A chunk type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan blok türü.')) + caseNote(type, t));
    // bit 5 of each type letter (lower case = 1); the type is read as a big-endian u32
    B.bits([
      { at: 29, name: t('Ancillary', 'Yardımcı'), desc: t('Lower-case first letter: a decoder may skip this chunk. Upper case: critical, needed to show the image.', 'İlk harf küçük: çözücü bu bloğu atlayabilir. Büyük: kritik, görüntüyü göstermek için gerekir.') },
      { at: 21, name: t('Private', 'Özel'), desc: t('Lower-case second letter: a private, unregistered chunk type.', 'İkinci harf küçük: kayıtlı olmayan özel blok türü.') },
      { at: 13, name: t('Reserved', 'Ayrılmış'), desc: t('Third letter must be upper case (0) in this version of PNG.', 'PNG’nin bu sürümünde üçüncü harf büyük (0) olmalı.') },
      { at: 5, name: t('Safe to copy', 'Kopyalanabilir'), desc: t('Lower-case fourth letter: editors that do not know the chunk may copy it unchanged after changing critical chunks.', 'Dördüncü harf küçük: bloğu tanımayan düzenleyiciler kritik blokları değiştirdikten sonra onu olduğu gibi kopyalayabilir.') },
    ], false);
    if (type === 'IHDR' && L >= 13 && d + 13 <= b.length) {
      const ct = b[d + 9]!;
      B.add(d, 4, 'hdr', t('Width', 'Genişlik'), r.u32(d) + ' px');
      B.add(d + 4, 4, 'hdr', t('Height', 'Yükseklik'), r.u32(d + 4) + ' px');
      B.add(d + 8, 1, 'hdr', t('Bit depth', 'Bit derinliği'), b[d + 8], t('Bits per channel or palette index.', 'Kanal ya da palet indeksi başına bit.'));
      B.add(d + 9, 1, 'hdr', t('Colour type', 'Renk tipi'), ct + ' · ' + (colorTypes(t)[ct] ?? t('invalid', 'geçersiz')), t('Bit 0 means palette, bit 1 colour, bit 2 alpha channel.', 'Bit 0 palet, bit 1 renk, bit 2 alfa kanalı demektir.'));
      B.bits([
        { at: 0, name: t('Palette', 'Palet'), desc: t('Pixels are indexes into the PLTE palette.', 'Pikseller PLTE paletine indekstir.') },
        { at: 1, name: t('Colour', 'Renk'), desc: t('Pixels carry red, green and blue; clear means greyscale.', 'Pikseller kırmızı, yeşil ve mavi taşır; kapalıysa gri tonlama.') },
        { at: 2, name: t('Alpha channel', 'Alfa kanalı'), desc: t('Each pixel has its own alpha sample.', 'Her pikselin kendi alfa örneği vardır.') },
      ]);
      B.add(d + 10, 1, 'hdr', t('Compression method', 'Sıkıştırma yöntemi'), b[d + 10] + (b[d + 10] ? t(' · invalid', ' · geçersiz') : ' · deflate'));
      B.add(d + 11, 1, 'hdr', t('Filter method', 'Filtre yöntemi'), b[d + 11] + (b[d + 11] ? t(' · invalid', ' · geçersiz') : t(' · adaptive (5 filters per row)', ' · uyarlamalı (satır başına 5 filtre)')));
      B.add(d + 12, 1, 'hdr', t('Interlace', 'Geçmeli (interlace)'), b[d + 12] ? '1 · Adam7' : t('0 · none', '0 · yok'));
      if (L > 13) B.add(d + 13, L - 13, 'dat', t('Extra data', 'Fazla veri'), by(L - 13));
    } else if (type === 'tEXt' && L) {
      const z = b.indexOf(0, d);
      if (z >= d && z < d + L) {
        B.add(d, z - d, 'str', t('Keyword', 'Anahtar kelime'), r.str(d, z - d));
        B.add(z, 1, 'hdr', t('Separator', 'Ayırıcı'), '0x00');
        B.add(z + 1, d + L - z - 1, 'str', t('Text', 'Metin'), r.str(z + 1, d + L - z - 1), t('Latin-1 encoded text.', 'Latin-1 kodlu metin.'));
      } else B.add(d, L, 'dat', t('Data', 'Veri'), by(L));
    } else if (L) B.add(d, L, 'dat', t('Data', 'Veri'), by(L), CH[type] ?? '');
    if (d + L + 4 > b.length) break;
    const c = r.u32(d + L);
    const ok = crc32(b, p + 4, d + L) === c;
    B.add(d + L, 4, 'chk', 'CRC-32', hx(c) + (ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t(
      'CRC-32 over the type and data bytes. This site recomputes and compares it.',
      'Tür ve veri byte’ları üzerinden hesaplanan CRC-32. Bu site yeniden hesaplayıp karşılaştırır.',
    ));
    if (!ok) B.bad();
    p = d + L + 4;
    if (type === 'IEND') break;
  }
  if (r.str(p - 8, 4) !== 'IEND') B.short(p);
}
