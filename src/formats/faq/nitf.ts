import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a NITF file from its bytes?', 'Bir NITF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A NITF 2.1 file starts with the ASCII text "NITF02.10", and its NATO twin NSIF 1.0 with "NSIF01.00". Two digits of complexity level follow at bytes 9-10, then "BF01" at bytes 11-14. Older NITF 2.0 files start with "NITF02.00" but use a different security layout.',
      'NITF 2.1 dosyası "NITF02.10" ASCII metniyle, NATO karşılığı NSIF 1.0 ise "NSIF01.00" ile başlar. 9-10. byte’larda iki basamaklı karmaşıklık düzeyi, 11-14. byte’larda "BF01" gelir. Eski NITF 2.0 dosyaları "NITF02.00" ile başlar ama farklı bir güvenlik düzeni kullanır.',
    ),
  },
  {
    q: t('Why is everything in a NITF header text?', 'NITF başlığında neden her şey metin?'),
    a: t(
      'Every header and subheader field is fixed-width ASCII: numbers are zero-padded decimal digits and text is padded with spaces. Each field has a set width in MIL-STD-2500C, so a reader finds a field by counting bytes. The background colour is the only binary field in the file header; the 3 bytes after ENCRYP hold red, green and blue.',
      'Her başlık ve alt başlık alanı sabit genişlikli ASCII’dir: sayılar sıfırla doldurulmuş ondalık rakamlar, metinler boşlukla doldurulmuş dizelerdir. MIL-STD-2500C her alanın genişliğini belirler, bu yüzden okuyucu bir alanı byte sayarak bulur. Dosya başlığındaki tek ikili alan arka plan rengidir; ENCRYP’ten sonraki 3 byte kırmızı, yeşil ve maviyi tutar.',
    ),
  },
  {
    q: t('How does a reader find the image data in a NITF file?', 'Okuyucu NITF dosyasında görüntü verisini nasıl bulur?'),
    a: t(
      'The file header ends with a segment table: HL gives the header length, NUMI the number of images, and each image has a 6-digit subheader length (LISH) and a 10-digit data length (LI). Segments follow the header in a fixed order: images, graphics, text, data extensions (DES), reserved extensions. In the sample HL is 404, LISH 439 and LI 64, so the pixels start at byte 843.',
      'Dosya başlığı bir bölüm tablosuyla biter: HL başlık uzunluğunu, NUMI görüntü sayısını verir ve her görüntünün 6 basamaklı alt başlık uzunluğu (LISH) ile 10 basamaklı veri uzunluğu (LI) vardır. Bölümler başlıktan sonra sabit sırayla gelir: görüntüler, grafikler, metinler, veri uzantıları (DES), ayrılmış uzantılar. Örnekte HL 404, LISH 439, LI 64’tür; pikseller 843. byte’ta başlar.',
    ),
  },
  {
    q: t('What do the security fields in a NITF file mean?', 'NITF dosyasındaki güvenlik alanları ne anlama gelir?'),
    a: t(
      'The file header and every subheader carry the same 167-byte security block. Its first byte is the classification: U unclassified, R restricted, C confidential, S secret, T top secret. The other 15 fields hold the classification system, codewords, handling and release instructions, declassification and downgrade rules, and the authority. In an unclassified file they are usually blank.',
      'Dosya başlığı ve her alt başlık aynı 167 byte’lık güvenlik bloğunu taşır. İlk byte sınıftır: U tasnif dışı, R hizmete özel, C özel, S gizli, T çok gizli. Diğer 15 alan sınıflandırma sistemini, kod sözcüklerini, işleme ve dağıtım talimatlarını, gizlilik kaldırma ve derece düşürme kurallarını ve makamı tutar. Gizli olmayan bir dosyada çoğunlukla boştur.',
    ),
  },
  {
    q: t('What is the NITF complexity level (CLEVEL)?', 'NITF karmaşıklık düzeyi (CLEVEL) nedir?'),
    a: t(
      'CLEVEL at bytes 9-10 names the smallest class of reader that must handle the file. Level 03 allows images up to 2048 × 2048 pixels and files under 50 MB, 05 up to 8192 × 8192 and under 1 GB, 06 up to 65 536 × 65 536 and under 2 GB, 07 files under 10 GB, and 09 marks a file that goes past at least one limit of level 07. The level also bounds the number of segments and bands.',
      '9-10. byte’lardaki CLEVEL, dosyayı işlemesi gereken en küçük okuyucu sınıfını adlandırır. 03 düzeyi en fazla 2048 × 2048 piksel görüntülere ve 50 MB’tan küçük dosyalara, 05 en fazla 8192 × 8192 piksele ve 1 GB’tan küçük dosyalara, 06 en fazla 65 536 × 65 536 piksele ve 2 GB’tan küçük dosyalara, 07 10 GB’tan küçük dosyalara izin verir; 09, 07 düzeyinin en az bir sınırını aşan dosyayı gösterir. Düzey bölüm ve bant sayılarını da sınırlar.',
    ),
  },
];
