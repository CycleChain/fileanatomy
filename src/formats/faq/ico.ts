import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an ICO or CUR file?', 'Bir ICO ya da CUR dosyası nasıl tanınır?'),
    a: t(
      'An icon starts with 00 00 01 00 at offset 0: a reserved word of 0 and a type of 1. A cursor (CUR) uses the same layout with type 2, so it starts with 00 00 02 00.',
      'Bir simge 0. ofsette 00 00 01 00 ile başlar: 0 değerli ayrılmış word ve 1 değerli tür. İmleç (CUR) aynı düzeni tür 2 ile kullanır, yani 00 00 02 00 ile başlar.',
    ),
  },
  {
    q: t('What is the structure of an ICO file?', 'ICO dosyasının yapısı nasıldır?'),
    a: t(
      'A 6-byte ICONDIR (reserved, type, image count) is followed by one 16-byte ICONDIRENTRY per image, giving width, height, colour count, planes, bits per pixel, data size and data offset. Each entry points to an image stored elsewhere in the file.',
      '6 byte\'lık ICONDIR\'i (ayrılmış alan, tür, görüntü sayısı) her görüntü için bir tane olmak üzere 16 byte\'lık ICONDIRENTRY kayıtları izler; bunlar genişlik, yükseklik, renk sayısı, düzlem, piksel başına bit, veri boyutu ve veri ofsetini verir. Her kayıt dosyanın başka bir yerinde duran bir görüntüyü gösterir.',
    ),
  },
  {
    q: t('What image formats can be inside an ICO?', 'Bir ICO içinde hangi görüntü biçimleri bulunabilir?'),
    a: t(
      'Each image is either a BMP without its 14-byte file header (a DIB header, colour table, XOR colour bitmap and 1-bit AND mask) or a complete PNG file, which Windows Vista and later accept. In the BMP case the DIB height is twice the icon height because it covers both the XOR and AND bitmaps.',
      'Her görüntü ya 14 byte\'lık dosya başlığı olmayan bir BMP\'dir (DIB başlığı, renk tablosu, XOR renk bitmap\'i ve 1 bitlik AND maskesi) ya da Windows Vista ve sonrasının kabul ettiği eksiksiz bir PNG dosyasıdır. BMP durumunda DIB yüksekliği simge yüksekliğinin iki katıdır, çünkü hem XOR hem AND bitmap\'ini kapsar.',
    ),
  },
  {
    q: t('What byte order and size limits does ICO have?', 'ICO hangi byte sırasını ve boyut sınırlarını kullanır?'),
    a: t(
      'All ICO fields are little-endian. Width and height are single bytes where 0 means 256, so a directory entry describes at most 256 x 256 pixels, and the image count is a 16-bit field.',
      'ICO\'daki tüm alanlar little-endian\'dır. Genişlik ve yükseklik tek byte\'tır ve 0 değeri 256 anlamına gelir; bu yüzden bir dizin kaydı en fazla 256 x 256 pikseli tanımlar. Görüntü sayısı 16 bitlik bir alandır.',
    ),
  },
  {
    q: t('How does a CUR file differ from an ICO file?', 'CUR dosyasının ICO dosyasından farkı nedir?'),
    a: t(
      'They share the same layout, but CUR has type 2 in ICONDIR and reuses the planes and bits-per-pixel fields of each ICONDIRENTRY as the hotspot X and Y coordinates, the pixel the pointer clicks with.',
      'İkisi aynı düzeni paylaşır; ancak CUR\'da ICONDIR türü 2\'dir ve her ICONDIRENTRY\'deki düzlem ile piksel başına bit alanları, imlecin tıkladığı piksel olan etkin noktanın X ve Y koordinatları olarak kullanılır.',
    ),
  },
  {
    q: t('Does ICO have a checksum?', 'ICO dosyasında sağlama (checksum) var mı?'),
    a: t(
      'The ICO container itself has no checksum. PNG images embedded in it keep their own CRC-32 on every chunk, while BMP images have none.',
      'ICO kapsayıcısının kendisinde sağlama yoktur. İçine gömülü PNG görüntüleri her chunk\'ta kendi CRC-32 değerini korur, BMP görüntülerinde ise sağlama bulunmaz.',
    ),
  },
  {
    q: t('What usually breaks in an ICO file?', 'Bir ICO dosyasında genellikle ne bozulur?'),
    a: t(
      'Common faults are a data offset or size that points past the end of the file, directory entries whose width or height disagree with the embedded image, and BMP images whose DIB height was not doubled for the AND mask.',
      'Sık görülen hatalar, dosyanın sonunu aşan bir veri ofseti ya da boyutu, genişliği veya yüksekliği gömülü görüntüyle uyuşmayan dizin kayıtları ve AND maskesi için DIB yüksekliği iki katına çıkarılmamış BMP görüntüleridir.',
    ),
  },
  {
    q: t('Can I inspect an ICO or CUR file on this site?', 'Bir ICO ya da CUR dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see ICONDIR, every ICONDIRENTRY and each embedded BMP or PNG image mapped to its bytes, with PNG CRC-32 values checked. The file is parsed in your browser and never leaves it; at most 1024 directory entries are read.',
      'Evet: dosyayı burada açtığınızda ICONDIR, her ICONDIRENTRY ve gömülü her BMP ya da PNG görüntüsü byte\'larıyla eşleştirilir, PNG CRC-32 değerleri de denetlenir. Dosya tarayıcınızda çözümlenir ve tarayıcıdan hiç çıkmaz; en fazla 1024 dizin kaydı okunur.',
    ),
  },
];
