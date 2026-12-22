import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a TIFF file from its bytes?', 'Bir TIFF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A TIFF starts with 49 49 2A 00 ("II" and 42, little-endian) or 4D 4D 00 2A ("MM" and 42, big-endian). The next 4 bytes are the offset of the first IFD, which is at least 8. BigTIFF uses 43 (2B) instead of 42 and 8-byte offsets.',
      'TIFF 49 49 2A 00 ("II" ve 42, little-endian) ya da 4D 4D 00 2A ("MM" ve 42, big-endian) ile başlar. Sonraki 4 byte ilk IFD’nin ofsetidir ve en az 8’dir. BigTIFF 42 yerine 43 (2B) ve 8 byte’lık ofsetler kullanır.',
    ),
  },
  {
    q: t('What is the difference between Exif and TIFF?', 'Exif ile TIFF arasındaki fark nedir?'),
    a: t(
      'Exif is not a separate layout: it is a TIFF header and IFDs with camera tags. In a JPEG it sits in the APP1 segment after the 6 bytes "Exif\\0\\0", and its offsets count from the TIFF header, not from the start of the JPEG. A HEIC photo keeps the same block in an item of type Exif. A TIFF image keeps the same tags in an Exif IFD that tag 0x8769 points to.',
      'Exif ayrı bir düzen değildir: kamera etiketleri taşıyan bir TIFF başlığı ve IFD’lerdir. JPEG’de 6 byte’lık "Exif\\0\\0"dan sonra APP1 segmentinde durur ve ofsetleri JPEG’in başından değil, TIFF başlığından sayılır. HEIC fotoğrafı aynı bloğu Exif türünde bir öğede tutar. Bir TIFF görüntüsü aynı etiketleri 0x8769 etiketinin gösterdiği Exif IFD’sinde tutar.',
    ),
  },
  {
    q: t('What is inside a TIFF IFD entry?', 'Bir TIFF IFD girdisinde ne var?'),
    a: t(
      'Each entry is 12 bytes: a 2-byte tag, a 2-byte type (3 SHORT, 4 LONG, 5 RATIONAL, 2 ASCII…), a 4-byte count of values and 4 bytes that hold the values when they fit, or else their offset. The IFD starts with a 2-byte entry count and ends with the 4-byte offset of the next IFD.',
      'Her girdi 12 byte’tır: 2 byte etiket, 2 byte tür (3 SHORT, 4 LONG, 5 RATIONAL, 2 ASCII…), 4 byte değer sayısı ve değerler sığıyorsa onları, sığmıyorsa ofsetlerini tutan 4 byte. IFD 2 byte’lık girdi sayısıyla başlar ve sonraki IFD’nin 4 byte’lık ofsetiyle biter.',
    ),
  },
  {
    q: t('Where are the pixels in a TIFF file?', 'TIFF dosyasında pikseller nerede?'),
    a: t(
      'Anywhere the IFD says. StripOffsets lists where each strip starts, StripByteCounts how long it is, and RowsPerStrip how many rows each holds; tiled files use TileOffsets and TileByteCounts instead. The sample has one 96-byte strip (8 × 4 pixels × 3 bytes) at offset 0x190, after the IFDs.',
      'IFD nerede diyorsa orada. StripOffsets her şeridin nerede başladığını, StripByteCounts ne kadar uzun olduğunu, RowsPerStrip kaç satır taşıdığını listeler; döşemeli dosyalar bunun yerine TileOffsets ve TileByteCounts kullanır. Örnekte IFD’lerden sonra 0x190 ofsetinde 96 byte’lık tek bir şerit (8 × 4 piksel × 3 byte) var.',
    ),
  },
  {
    q: t('How does one TIFF file hold several pages?', 'Tek bir TIFF dosyası nasıl birden çok sayfa taşır?'),
    a: t(
      'Each page is its own IFD, and the last 4 bytes of an IFD give the offset of the next one; 0 ends the chain. Multi-page faxes and scans work this way. In Exif, IFD0 describes the main image and the next IFD (IFD1) the thumbnail.',
      'Her sayfa kendi IFD’sidir ve bir IFD’nin son 4 byte’ı sonrakinin ofsetini verir; 0 zinciri bitirir. Çok sayfalı fakslar ve taramalar böyle çalışır. Exif’te IFD0 ana görüntüyü, sonraki IFD (IFD1) küçük resmi tanımlar.',
    ),
  },
  {
    q: t('Where is the GPS location stored in Exif?', 'Exif’te GPS konumu nerede saklanır?'),
    a: t(
      'In a separate GPS IFD that tag 0x8825 in IFD0 points to. Its tags have their own numbers: 0 is GPSVersionID, 1 and 2 the latitude reference and value, 3 and 4 the longitude, each coordinate stored as three RATIONALs for degrees, minutes and seconds. Removing that IFD removes the location.',
      'IFD0’daki 0x8825 etiketinin gösterdiği ayrı bir GPS IFD’sinde. Etiketlerinin kendi numaraları vardır: 0 GPSVersionID, 1 ve 2 enlem referansı ve değeri, 3 ve 4 boylam; her koordinat derece, dakika ve saniye için üç RATIONAL olarak saklanır. O IFD silinirse konum da silinir.',
    ),
  },
];
