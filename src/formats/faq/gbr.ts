import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .gbr file?', '.gbr dosyası nedir?'),
    a: t(
      'A GIMP brush: one small bitmap that GIMP stamps along a stroke. The file is a short big-endian header with the size, version, width, height and bytes per pixel, then the brush name, then the raw pixels with no compression. GIMP loads .gbr files from the brushes folder of the user profile.',
      'GIMP fırçası: GIMP’in bir darbe boyunca damgaladığı tek küçük bit eşlem. Dosya boyutu, sürümü, genişliği, yüksekliği ve piksel başına byte sayısını taşıyan kısa bir big-endian başlık, ardından fırça adı, ardından sıkıştırmasız ham piksellerden oluşur. GIMP .gbr dosyalarını kullanıcı profilindeki brushes klasöründen yükler.',
    ),
  },
  {
    q: t('How do I recognise a GIMP brush from its bytes?', 'Bir GIMP fırçasını byte’larından nasıl tanırım?'),
    a: t(
      'A version 2 brush has the four bytes "GIMP" (47 49 4D 50) at offset 20, after five big-endian 32-bit numbers; the second of them is the version, 00 00 00 02. GIMP patterns (.pat) use the same layout with "GPAT" there instead. Version 1 brushes have no magic and are recognised only by a header that fits the file size.',
      'Sürüm 2 fırçada beş big-endian 32 bitlik sayıdan sonra 20. ofsette "GIMP" (47 49 4D 50) dört byte’ı bulunur; bu sayıların ikincisi sürümdür, 00 00 00 02. GIMP desenleri (.pat) aynı düzeni kullanır ama orada "GPAT" vardır. Sürüm 1 fırçalarda sihirli sayı yoktur ve yalnızca dosya boyutuna uyan bir başlıktan tanınır.',
    ),
  },
  {
    q: t('What is the difference between a greyscale and a colour brush?', 'Gri tonlamalı ve renkli fırça arasındaki fark nedir?'),
    a: t(
      'The bytes-per-pixel field at offset 16 decides. With 1, each pixel is a mask value from 0 (no paint) to 255 (full paint) and GIMP paints with the current foreground colour. With 4, each pixel is red, green, blue and alpha, and the brush paints its own colours, like a stamp.',
      '16. ofsetteki piksel başına byte alanı karar verir. 1 ise her piksel 0 (boya yok) ile 255 (tam boya) arasında bir maske değeridir ve GIMP o anki ön plan rengiyle boyar. 4 ise her piksel kırmızı, yeşil, mavi ve alfadır; fırça bir damga gibi kendi renkleriyle boyar.',
    ),
  },
  {
    q: t('What does the spacing value in a GIMP brush mean?', 'GIMP fırçasındaki aralık değeri ne anlama gelir?'),
    a: t(
      'Spacing, the 32-bit number at offset 24 of a version 2 brush, is the default gap between stamps along a stroke as a percentage of the brush size. The sample stores 25, so a 12-pixel brush is stamped every 3 pixels. Version 1 brushes have no spacing field.',
      'Aralık, sürüm 2 fırçada 24. ofsetteki 32 bitlik sayıdır; bir darbe boyunca damgalar arasındaki varsayılan boşluğu fırça boyutunun yüzdesi olarak verir. Örnek dosya 25 saklar; 12 piksellik fırça her 3 pikselde bir damgalanır. Sürüm 1 fırçalarda aralık alanı yoktur.',
    ),
  },
  {
    q: t('Where is the brush name stored, and how long can it be?', 'Fırça adı nerede saklanır ve ne kadar uzun olabilir?'),
    a: t(
      'Right after the fixed header: at offset 28 in version 2 and offset 20 in version 1. It is UTF-8 text ending in a zero byte, and its length is not stored separately: the header size in the first four bytes covers it, so the name is header size minus 28 (or 20) bytes long.',
      'Sabit başlığın hemen ardından: sürüm 2’de 28. ofsette, sürüm 1’de 20. ofsette. Sıfır byte ile biten UTF-8 metindir ve uzunluğu ayrıca saklanmaz: ilk dört byte’taki başlık boyutu adı da kapsar; ad, başlık boyutu eksi 28 (ya da 20) byte uzunluğundadır.',
    ),
  },
];
