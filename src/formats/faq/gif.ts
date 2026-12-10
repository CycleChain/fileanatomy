import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a GIF file?', 'Bir GIF dosyası nasıl tanınır?'),
    a: t(
      'A GIF starts at offset 0 with the 6 ASCII bytes GIF87a (47 49 46 38 37 61) or GIF89a (47 49 46 38 39 61). A complete file ends with the trailer byte 3B.',
      'GIF, ofset 0’da 6 byte’lık ASCII GIF87a (47 49 46 38 37 61) ya da GIF89a (47 49 46 38 39 61) imzasıyla başlar. Eksiksiz bir dosya 3B trailer byte’ıyla biter.',
    ),
  },
  {
    q: t('What is the structure of a GIF file?', 'GIF dosyasının yapısı nasıldır?'),
    a: t(
      'The header is followed by the logical screen descriptor and an optional global colour table. Then come extension blocks (introduced by 21) and images (introduced by 2C, each with an optional local colour table and LZW data in sub-blocks), and the trailer 3B closes the file.',
      'Başlığın ardından mantıksal ekran tanımlayıcısı ve isteğe bağlı genel renk tablosu gelir. Sonra uzantı blokları (21 ile başlar) ve görüntüler (2C ile başlar; her birinin isteğe bağlı yerel renk tablosu ve alt bloklar halinde LZW verisi vardır) sıralanır, dosyayı da 3B trailer’ı kapatır.',
    ),
  },
  {
    q: t('What byte order does GIF use, and what are its limits?', 'GIF hangi byte sırasını kullanır, sınırları nelerdir?'),
    a: t(
      'All multi-byte numbers in GIF are little-endian. Canvas and image sizes are 16-bit, so at most 65,535 x 65,535 pixels, and a colour table holds at most 256 colours. Data is split into sub-blocks of at most 255 bytes, each preceded by its length, and a 00 byte ends the chain.',
      'GIF’teki tüm çok byte’lı sayılar little-endian’dır. Tuval ve görüntü boyutları 16 bittir, yani en fazla 65.535 x 65.535 piksel; bir renk tablosu da en fazla 256 renk tutar. Veri, her birinin önünde uzunluğu bulunan en fazla 255 byte’lık alt bloklara bölünür ve 00 byte’ı zinciri bitirir.',
    ),
  },
  {
    q: t('Does GIF have a checksum?', 'GIF’in bir sağlaması var mı?'),
    a: t(
      'No. GIF has no CRC or checksum; damage is only detected structurally, for example by a missing block terminator, an unknown block introducer or a missing 3B trailer.',
      'Hayır. GIF’te CRC ya da başka bir sağlama yoktur; hasar yalnızca yapısal olarak fark edilir, örneğin eksik bir blok sonlandırıcı, tanınmayan bir blok başlatıcı ya da eksik bir 3B trailer’ı ile.',
    ),
  },
  {
    q: t('What is the difference between GIF87a and GIF89a, and how does animation work?', 'GIF87a ile GIF89a arasındaki fark nedir, animasyon nasıl çalışır?'),
    a: t(
      'GIF89a defines the graphic control, comment, plain text and application extensions; the graphic control extension (21 F9) gives each frame a delay in hundredths of a second, a disposal method and an optional transparent colour index. Looping comes from the NETSCAPE2.0 application extension, a de facto convention outside the GIF89a specification, where a loop count of 0 means repeat forever.',
      'GIF89a grafik kontrol, yorum, düz metin ve uygulama uzantılarını tanımlar; grafik kontrol uzantısı (21 F9) her kareye yüzde bir saniye cinsinden gecikme, bir atma (disposal) yöntemi ve isteğe bağlı saydam renk indeksi verir. Döngü, GIF89a belirtiminde yer almayan ama fiilen standart olan NETSCAPE2.0 uygulama uzantısından gelir; döngü sayısının 0 olması sonsuza kadar tekrar demektir.',
    ),
  },
  {
    q: t('How is GIF different from PNG?', 'GIF’in PNG’den farkı nedir?'),
    a: t(
      'Both are lossless, but GIF is limited to a palette of at most 256 colours per image, has only on-off transparency through one palette index and compresses with LZW. PNG also supports truecolour, a full alpha channel and DEFLATE compression, and checks every chunk with a CRC-32.',
      'İkisi de kayıpsızdır, ama GIF görüntü başına en fazla 256 renklik bir paletle sınırlıdır, saydamlığı yalnızca tek bir palet indeksiyle açık/kapalı yapabilir ve LZW ile sıkıştırır. PNG ise gerçek renk, tam alfa kanalı ve DEFLATE sıkıştırmayı destekler ve her bloğu bir CRC-32 ile denetler.',
    ),
  },
  {
    q: t('Why does a GIF stop animating or show garbage?', 'Bir GIF neden takılır ya da bozuk görünür?'),
    a: t(
      'A file cut short loses its last frames and the 3B trailer, so viewers show only what was decoded and stop there. A wrong sub-block length makes the reader land in the middle of the data and misread every block after it.',
      'Yarıda kesilmiş bir dosya son karelerini ve 3B trailer’ını kaybeder; görüntüleyiciler yalnızca çözebildikleri kadarını gösterip orada durur. Yanlış bir alt blok uzunluğu ise okuyucuyu verinin ortasına düşürür ve sonraki tüm blokların yanlış okunmasına yol açar.',
    ),
  },
  {
    q: t('Can I inspect my own GIF on this site?', 'Kendi GIF dosyamı bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see the header, screen descriptor, colour tables, every extension and image descriptor, and the loop count. The file never leaves your browser; LZW data is shown as one field and not decompressed, and a comment shows only the beginning of its first sub-block.',
      'Evet: dosyayı burada açtığınızda başlığı, ekran tanımlayıcısını, renk tablolarını, tüm uzantıları ve görüntü tanımlayıcılarını ve döngü sayısını görürsünüz. Dosya tarayıcınızdan çıkmaz; LZW verisi açılmaz, tek bir alan olarak gösterilir ve bir yorumun yalnızca ilk alt bloğunun başı görünür.',
    ),
  },
];
