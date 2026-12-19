import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a Saints Row 2 VPP_PC file?', 'Bir Saints Row 2 VPP_PC dosyasını nasıl tanırım?'),
    a: t(
      'It starts with CE 0A 89 51, the 32-bit value 0x51890ACE stored little-endian, followed by the version 04 00 00 00. Other Volition packfiles keep the same magic but carry another version number and a different header, so the version tells them apart.',
      'CE 0A 89 51 ile başlar; bu, little-endian saklanan 32 bitlik 0x51890ACE değeridir ve ardından 04 00 00 00 sürümü gelir. Diğer Volition paket dosyaları aynı sihirli sayıyı korur ama başka bir sürüm numarası ve farklı bir başlık taşır; ikisini sürüm ayırır.',
    ),
  },
  {
    q: t('Why is a VPP_PC file full of zeros?', 'VPP_PC dosyası neden sıfırlarla dolu?'),
    a: t(
      'Every block starts on a 2048-byte boundary, the size of a DVD sector: the header, the directory, the file names, the extensions and the data. Each block is padded with zeros up to the next boundary, so even the two-file sample is 10240 bytes for 77 bytes of file data.',
      'Her blok 2048 byte’lık bir sınırda, yani bir DVD sektörü boyunda başlar: başlık, dizin, dosya adları, uzantılar ve veri. Her blok sonraki sınıra kadar sıfırla doldurulur; bu yüzden iki dosyalık örnek 77 byte dosya verisi için 10240 byte’tır.',
    ),
  },
  {
    q: t('Where are the file names stored in a VPP_PC package?', 'VPP_PC paketinde dosya adları nerede saklanır?'),
    a: t(
      'Not in the directory. Each 28-byte entry holds an offset into a pool of NUL-terminated names and another into a pool of extensions, so "readme" and "txt" are stored apart and several files can point at the same extension string.',
      'Dizinde değil. Her 28 byte’lık girdi NUL ile biten adlardan oluşan bir havuza bir ofset, uzantılardan oluşan bir havuza da başka bir ofset tutar; böylece "readme" ve "txt" ayrı saklanır ve birçok dosya aynı uzantı dizesine işaret edebilir.',
    ),
  },
  {
    q: t('Is the data in a VPP_PC file compressed?', 'VPP_PC dosyasındaki veri sıkıştırılmış mı?'),
    a: t(
      'Only when bit 0 of the flags at offset 0x14C is set. With bit 1 set too, the data block is one zlib stream whose length is the compressed data size at 0x16C, and the directory offsets point into the decompressed bytes; with bit 1 clear, each file is its own zlib stream at its offset. A stored package has 0xFFFFFFFF in that field.',
      'Yalnızca 0x14C ofsetindeki bayrakların 0. biti açıksa. 1. bit de açıksa veri bloğu, uzunluğu 0x16C’deki sıkıştırılmış veri boyutu olan tek bir zlib akışıdır ve dizin ofsetleri açılmış byte’ların içine işaret eder; 1. bit kapalıysa her dosya kendi ofsetinde ayrı bir zlib akışıdır. Düz saklanan bir pakette bu alan 0xFFFFFFFF’tir.',
    ),
  },
  {
    q: t('Is the VPP_PC format officially documented?', 'VPP_PC biçimi resmî olarak belgelenmiş mi?'),
    a: t(
      'No. Volition never published a specification for version 4; the layout comes from modding community notes and tools, and a Volition developer’s forum description of the packfile header. Some header words and one directory field are still unknown and are always 0 on disk.',
      'Hayır. Volition sürüm 4 için bir belirtim yayımlamadı; yapı modlama topluluğunun notlarından ve araçlarından, bir Volition geliştiricisinin paket başlığını anlatan forum yazısından gelir. Bazı başlık sözcükleri ve bir dizin alanı hâlâ bilinmiyor ve diskte her zaman 0’dır.',
    ),
  },
];
