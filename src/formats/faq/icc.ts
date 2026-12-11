import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an ICC profile from its bytes?', 'Bir ICC profilini byte’larından nasıl tanırım?'),
    a: t(
      'The four bytes "acsp" (61 63 73 70) sit at offset 36 of the 128-byte header. The file starts with the profile size as a big-endian 32-bit number, and byte 8 is the major version: 2 or 4 in almost every profile in use. The device class at offset 12 and the colour space at offset 16 are four-letter codes such as "mntr" and "RGB ".',
      '128 byte’lık başlığın 36. ofsetinde "acsp" (61 63 73 70) dört byte’ı durur. Dosya big-endian 32 bitlik profil boyutuyla başlar ve 8. byte ana sürümdür: kullanılan profillerin neredeyse hepsinde 2 ya da 4. 12. ofsetteki aygıt sınıfı ve 16. ofsetteki renk uzayı "mntr" ve "RGB " gibi dört harfli kodlardır.',
    ),
  },
  {
    q: t('What is the difference between ICC v2 and v4 profiles?', 'ICC v2 ve v4 profilleri arasındaki fark nedir?'),
    a: t(
      'Version 4 replaced the textDescriptionType ("desc") and textType of version 2 with multiLocalizedUnicodeType ("mluc"), which holds the same text in several languages as UTF-16. It added the parametric curve type ("para"), the lutAToB and lutBToA types, a required chromatic adaptation tag ("chad") and the profile ID, an MD5 of the profile at offset 84. Readers that only know version 2 cannot read the "mluc" description.',
      'Sürüm 4, sürüm 2’nin textDescriptionType ("desc") ve textType türlerinin yerine aynı metni birden çok dilde UTF-16 olarak tutan multiLocalizedUnicodeType ("mluc") türünü getirdi. Parametrik eğri türünü ("para"), lutAToB ve lutBToA türlerini, zorunlu renksel uyarlama etiketini ("chad") ve 84. ofsetteki profilin MD5 özeti olan profil kimliğini ekledi. Yalnızca sürüm 2’yi bilen okuyucular "mluc" açıklamasını okuyamaz.',
    ),
  },
  {
    q: t('How is the ICC profile ID calculated?', 'ICC profil kimliği nasıl hesaplanır?'),
    a: t(
      'The profile ID at bytes 84-99 is the MD5 of the whole profile, taken with three header fields set to zero first: the profile flags (bytes 44-47), the rendering intent (bytes 64-67) and the profile ID itself. Sixteen zero bytes mean the ID was not computed; version 2 profiles always leave it zero.',
      '84-99. byte’lardaki profil kimliği, önce üç başlık alanı sıfırlanarak alınan tüm profilin MD5 özetidir: profil bayrakları (44-47. byte’lar), görüntü oluşturma amacı (64-67. byte’lar) ve profil kimliğinin kendisi. On altı sıfır byte kimliğin hesaplanmadığı anlamına gelir; sürüm 2 profilleri onu her zaman sıfır bırakır.',
    ),
  },
  {
    q: t('Why do several tags point to the same offset?', 'Neden birden çok etiket aynı ofseti gösteriyor?'),
    a: t(
      'The tag table is a list of 12-byte entries (signature, offset, size), and the specification lets several entries share one data element. An RGB profile whose three channels use the same tone curve stores that curve once and points rTRC, gTRC and bTRC at it; in this sample all three point to 0x228.',
      'Etiket tablosu 12 byte’lık girdilerden (imza, ofset, boyut) oluşan bir listedir ve belirtim birden çok girdinin tek bir veri öğesini paylaşmasına izin verir. Üç kanalı aynı ton eğrisini kullanan bir RGB profili bu eğriyi bir kez saklar ve rTRC, gTRC ve bTRC’yi ona yönlendirir; bu örnekte üçü de 0x228’i gösterir.',
    ),
  },
  {
    q: t('Where are ICC profiles stored inside images?', 'ICC profilleri görüntülerin içinde nerede saklanır?'),
    a: t(
      'The bytes are the same as in an .icc or .icm file. JPEG splits the profile across APP2 segments that start with "ICC_PROFILE" and a sequence number, PNG keeps it zlib-compressed in an iCCP chunk, WebP in an ICCP chunk, and TIFF in tag 34675. The embedded flag, bit 0 at offset 44, may be set when a profile is stored this way.',
      'Byte’lar bir .icc ya da .icm dosyasındakilerle aynıdır. JPEG profili "ICC_PROFILE" ve bir sıra numarasıyla başlayan APP2 segmentlerine böler, PNG zlib ile sıkıştırılmış olarak iCCP bloğunda, WebP ICCP bloğunda, TIFF ise 34675 numaralı etikette tutar. Profil bu şekilde saklandığında 44. ofsetteki bit 0, yani gömülü bayrağı açılabilir.',
    ),
  },
];
