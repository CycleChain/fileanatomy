import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a 7z file from its bytes?', 'Bir 7z dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with the six bytes 37 7A BC AF 27 1C: "7z" and four fixed bytes. Next come the format version (0.4 today) and a CRC-32 that protects the following 20 bytes.',
      '37 7A BC AF 27 1C altı byte’ıyla başlar: "7z" ve dört sabit byte. Ardından biçim sürümü (bugün 0.4) ve sonraki 20 byte’ı koruyan bir CRC-32 gelir.',
    ),
  },
  {
    q: t('Why is the 7z file list at the end of the file?', '7z dosya listesi neden dosyanın sonunda?'),
    a: t(
      'So 7-Zip can write the archive in one pass: it compresses the data first, then writes the header that describes it and finally fills in the offset, size and CRC in the start header.',
      '7-Zip arşivi tek geçişte yazabilsin diye: önce veriyi sıkıştırır, sonra onu tanımlayan başlığı yazar ve en son başlangıç başlığındaki konum, boyut ve CRC’yi doldurur.',
    ),
  },
  {
    q: t('Why can’t this site list the files in most 7z archives?', 'Bu site neden çoğu 7z arşivindeki dosyaları listeleyemiyor?'),
    a: t(
      'By default 7-Zip compresses the header too: the end of the file then holds an encoded header (property 0x17) that only describes a packed stream. The names are inside that stream, compressed with LZMA. Archives made with -mhc=off keep a plain header that this site decodes. A listed file has an Open button only when it is stored or packed with nothing but Deflate or Zstandard. LZMA and LZMA2, which most 7z archives use, are not unpacked here.',
      '7-Zip varsayılan olarak başlığı da sıkıştırır: dosyanın sonunda yalnızca bir paketli akışı tanımlayan kodlanmış bir başlık (özellik 0x17) bulunur. Adlar LZMA ile sıkıştırılmış olarak o akışın içindedir. -mhc=off ile yapılan arşivler bu sitenin çözdüğü düz başlığı korur. Listelenen bir dosyanın yanında Aç düğmesi, ancak sıkıştırılmadan saklandıysa ya da yalnızca Deflate veya Zstandard ile sıkıştırıldıysa bulunur. Çoğu 7z arşivinin kullandığı LZMA ve LZMA2 burada açılmaz.',
    ),
  },
  {
    q: t('What is a folder in 7z?', '7z’de klasör nedir?'),
    a: t(
      'Not a directory: a folder is one chain of coders (for example BCJ then LZMA2) that turns one packed stream into one unpacked stream. In a solid archive many files share a folder, so their sizes are listed in SubStreamsInfo and the last one is implied.',
      'Dizin değil: klasör, bir paketli akışı bir açılmış akışa dönüştüren tek bir kodlayıcı zinciridir (örneğin önce BCJ sonra LZMA2). Katı (solid) arşivde birçok dosya bir klasörü paylaşır; bu yüzden boyutları SubStreamsInfo içinde listelenir ve sonuncusu çıkarımla bulunur.',
    ),
  },
  {
    q: t('How does 7z store numbers?', '7z sayıları nasıl saklar?'),
    a: t(
      'As variable-length NUMBERs: the count of leading 1 bits in the first byte says how many little-endian bytes follow, and the rest of the first byte holds the high bits. Values under 128 take one byte.',
      'Değişken uzunluklu NUMBER olarak: ilk byte’taki baştaki 1 bitlerinin sayısı, ardından kaç little-endian byte geldiğini söyler; ilk byte’ın kalanı yüksek bitleri taşır. 128’in altındaki değerler bir byte tutar.',
    ),
  },
];
