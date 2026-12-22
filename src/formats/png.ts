import { by, crc32, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

const chunkDesc = (t: T, cgbi: boolean): Record<string, string> => ({
  CgBI: t('Apple’s iOS variant of PNG: IDAT holds raw DEFLATE data without the zlib header, and pixels are stored as BGRA with the colours already multiplied by alpha. A standard decoder rejects the file.', 'PNG’nin Apple iOS türü: IDAT, zlib başlığı olmadan ham DEFLATE verisi tutar; pikseller, renkler alfayla önceden çarpılmış olarak BGRA sırasında saklanır. Standart bir çözücü dosyayı reddeder.'),
  IHDR: t('Image header: dimensions, bit depth, colour type.', 'Görüntü başlığı: boyutlar, bit derinliği, renk tipi.'),
  PLTE: t('Colour palette (RGB triples).', 'Renk paleti (RGB üçlüleri).'),
  IDAT: cgbi ? t('Compressed (raw DEFLATE, no zlib header) pixel data. Several IDAT chunks are joined before inflating.', 'Sıkıştırılmış (ham DEFLATE, zlib başlığı yok) piksel verisi. Birden çok IDAT bloğu art arda birleştirilerek açılır.') : t('Compressed (zlib/DEFLATE) pixel data. Several IDAT chunks are joined before inflating.', 'Sıkıştırılmış (zlib/DEFLATE) piksel verisi. Birden çok IDAT bloğu art arda birleştirilerek açılır.'),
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

/** Chunks the read-order tour describes one by one before it skips to IEND. */
const TOUR_CHUNKS = 12;

/** What a reader does with the chunk at `p`; a run of IDAT chunks is described as one. */
function tourSay(b: Uint8Array, p: number, type: string, L: number, t: T, CH: Record<string, string>, cgbi: boolean) {
  const r = reader(b, false);
  const at = hx(p);
  if (type === 'IHDR' && L >= 13 && p + 21 <= b.length) {
    const ct = b[p + 17]!;
    const w = r.u32(p + 8), h = r.u32(p + 12), bd = b[p + 16]!, kind = colorTypes(t)[ct] ?? '?';
    return t(
      `Read ${cgbi ? 'IHDR, which here follows CgBI' : 'the first chunk, which must be IHDR'}: a 4-byte length (${L}), the type, then the image header: ${w} × ${h} pixels, ${bd} bits per sample, colour type ${ct} (${kind}). Check its CRC-32, computed over the type and data.`,
      `${cgbi ? 'Burada CgBI’dan sonra gelen IHDR bloğunu' : 'IHDR olmak zorunda olan ilk bloğu'} oku: 4 byte’lık uzunluk (${L}), tür, ardından görüntü başlığı: ${w} × ${h} piksel, örnek başına ${bd} bit, renk tipi ${ct} (${kind}). Tür ve veri üzerinden hesaplanan CRC-32’sini denetle.`,
    );
  }
  if (type === 'IDAT') {
    let q = p, n = 0, z = 0;
    while (q + 8 <= b.length && r.str(q + 4, 4) === 'IDAT') {
      const l = r.u32(q);
      n++;
      z += l;
      q += 12 + l;
    }
    const [en, tr] = cgbi ? ['raw DEFLATE data', 'ham DEFLATE verisini'] : ['zlib stream', 'zlib akışını'];
    return n > 1
      ? t(`${n} IDAT chunks from ${at}, ${size(t, z)} of compressed pixels in all. A decoder joins their data into one ${cgbi ? 'raw DEFLATE' : 'zlib'} stream, inflates it and undoes the filter at the start of each row.`, `${at} konumundan başlayan ${n} IDAT bloğu, toplam ${size(t, z)} sıkıştırılmış piksel. Çözücü verilerini tek bir ${cgbi ? 'ham DEFLATE' : 'zlib'} akışında birleştirir, açar ve her satırın başındaki filtreyi geri alır.`)
      : t(`IDAT chunk at ${at}: ${size(t, z)} of compressed pixels. A decoder inflates the ${en} and undoes the filter at the start of each row.`, `${at} konumundaki IDAT bloğu: ${size(t, z)} sıkıştırılmış piksel. Çözücü ${tr} açar ve her satırın başındaki filtreyi geri alır.`);
  }
  if (type === 'IEND') return t(`IEND at ${at}: an empty chunk that ends the image. The reader stops here, whatever follows.`, `${at} konumundaki IEND: görüntüyü bitiren boş blok. Okuyucu, ardından ne gelirse gelsin burada durur.`);
  const what = CH[type] ? ' ' + CH[type] : '';
  // bit 5 of the first letter: lower case means ancillary
  return (b[p + 4]! & 0x20)
    ? t(`${type} chunk at ${at}, ${size(t, L)} of data.${what} It is ancillary (lower-case first letter): a decoder that does not need it skips it by its length.`, `${at} konumundaki ${type} bloğu, ${size(t, L)} veri.${what} Yardımcı bir bloktur (ilk harf küçük): ona ihtiyacı olmayan çözücü uzunluğuna bakarak atlar.`)
    : t(`${type} chunk at ${at}, ${size(t, L)} of data.${what} It is critical (upper-case first letter): a decoder that does not know it must stop.`, `${at} konumundaki ${type} bloğu, ${size(t, L)} veri.${what} Kritik bir bloktur (ilk harf büyük): onu tanımayan çözücü durmak zorundadır.`);
}

export function png(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const cgbi = b.length >= 16 && r.str(12, 4) === 'CgBI';
  const CH = chunkDesc(t, cgbi);
  B.group(t('PNG signature', 'PNG imzası'));
  B.add(0, 8, 'sig', t('Signature', 'İmza'), '89 50 4E 47 0D 0A 1A 0A', t(
    'Every PNG starts with these 8 bytes. 0x89 catches 7-bit transfers, \\r\\n and \\n catch line-ending conversion, 0x1A stops the DOS type command.',
    'Her PNG bu 8 byte ile başlar. 0x89 7-bit aktarımı, \\r\\n ve \\n satır sonu dönüşümlerini yakalar; 0x1A DOS’ta type komutunu durdurur.',
  ));
  B.step(0, 8, t(
    'Check the first 8 bytes against 89 50 4E 47 0D 0A 1A 0A. They say this is a PNG, and they would be damaged if a transfer had changed line endings or cleared the high bit.',
    'İlk 8 byte’ı 89 50 4E 47 0D 0A 1A 0A ile karşılaştır. Bunlar dosyanın PNG olduğunu söyler; bir aktarım satır sonlarını değiştirmiş ya da en yüksek biti silmiş olsaydı bozulurlardı.',
  ));
  let p = 8;
  let prev = '';
  let toured = 0;
  while (p + 12 <= b.length) {
    const L = r.u32(p);
    const type = r.str(p + 4, 4);
    const d = p + 8;
    // one step per chunk, one for a run of IDAT chunks, and always the IEND that ends the walk
    if (type === 'IEND' || (toured < TOUR_CHUNKS && !(type === 'IDAT' && prev === 'IDAT'))) {
      toured++;
      B.step(p, 12 + L, tourSay(b, p, type, L, t, CH, cgbi));
    }
    prev = type;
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
      B.add(d + 9, 1, 'hdr', t('Colour type', 'Renk tipi'), ct + ' · ' + (colorTypes(t)[ct] ?? t('invalid', 'geçersiz')), t('Bit 0 means palette, bit 1 colour, bit 2 alpha channel.', 'Bit 0 palet, bit 1 renk, bit 2 alfa kanalı demektir.') + (cgbi ? t(' After CgBI, RGBA pixels are stored in BGRA order.', ' CgBI’dan sonra RGBA pikseller BGRA sırasında saklanır.') : ''));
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
