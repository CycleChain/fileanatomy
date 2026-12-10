import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a JPEG file?', 'Bir JPEG dosyası nasıl tanınır?'),
    a: t(
      'A JPEG starts at offset 0 with the SOI marker FF D8, usually followed by FF E0 (APP0, JFIF) or FF E1 (APP1, Exif), so the first three bytes are typically FF D8 FF. A complete file ends with the EOI marker FF D9.',
      'JPEG, ofset 0’da SOI işaretçisi FF D8 ile başlar; ardından genellikle FF E0 (APP0, JFIF) ya da FF E1 (APP1, Exif) gelir, bu yüzden ilk üç byte çoğunlukla FF D8 FF’dir. Eksiksiz bir dosya EOI işaretçisi FF D9 ile biter.',
    ),
  },
  {
    q: t('What is the structure of a JPEG file?', 'JPEG dosyasının yapısı nasıldır?'),
    a: t(
      'It is a chain of segments, each starting with a 2-byte marker (FF followed by a code) and, for most markers, a 2-byte length. The headers (APPn, DQT, DHT, SOFn, DRI) come first, then SOS starts the entropy-coded scan data, and EOI closes the image.',
      'Dosya, segmentlerden oluşan bir zincirdir; her segment 2 byte’lık bir işaretçiyle (FF ve ardından bir kod) ve çoğu işaretçide 2 byte’lık bir uzunlukla başlar. Önce başlıklar (APPn, DQT, DHT, SOFn, DRI) gelir, sonra SOS entropi kodlu tarama verisini başlatır ve EOI görüntüyü kapatır.',
    ),
  },
  {
    q: t('What byte order does JPEG use, and what are its size limits?', 'JPEG hangi byte sırasını kullanır, boyut sınırları nelerdir?'),
    a: t(
      'JPEG markers and lengths are big-endian. A segment length is 16 bits and counts its own 2 bytes, so a segment carries at most 65,533 bytes of data, and the 16-bit width and height in SOFn cap an image at 65,535 x 65,535 pixels. The Exif block inside APP1 is a TIFF structure whose byte order is set by II (little-endian) or MM (big-endian).',
      'JPEG işaretçileri ve uzunlukları big-endian’dır. Segment uzunluğu 16 bittir ve kendi 2 byte’ını da sayar; bu yüzden bir segment en fazla 65.533 byte veri taşır, SOFn’deki 16 bitlik genişlik ve yükseklik de görüntüyü 65.535 x 65.535 piksel ile sınırlar. APP1 içindeki Exif bloğu bir TIFF yapısıdır ve byte sırasını II (little-endian) ya da MM (big-endian) belirler.',
    ),
  },
  {
    q: t('Does JPEG have a checksum?', 'JPEG’in bir sağlaması var mı?'),
    a: t(
      'No. Neither T.81 nor JFIF defines a checksum, so a damaged JPEG is usually only noticed when decoding goes wrong. Restart markers (RST0 to RST7, enabled by DRI) let a decoder resynchronise and limit the damage to one interval.',
      'Hayır. Ne T.81 ne de JFIF bir sağlama tanımlar; bu yüzden hasarlı bir JPEG genellikle ancak çözme sırasında bir şeyler ters gidince fark edilir. DRI ile etkinleştirilen yeniden başlatma işaretçileri (RST0–RST7), çözücünün yeniden eşzamanlanmasını sağlar ve hasarı tek bir aralıkla sınırlar.',
    ),
  },
  {
    q: t('What is the difference between baseline and progressive JPEG, and between JFIF and Exif?', 'Baseline ile progressive JPEG, JFIF ile Exif arasındaki fark nedir?'),
    a: t(
      'Baseline images use SOF0 and are sequential: each component is coded completely in one pass, usually in a single scan. Progressive images use SOF2 and spread the coefficients over several scans that refine the picture step by step. JFIF (APP0) and Exif (APP1) are both wrappers around the same T.81 codestream; Exif can carry camera metadata, GPS tags and a thumbnail.',
      'Baseline görüntüler SOF0 kullanır ve sıralıdır: her bileşen tek geçişte, çoğunlukla tek bir taramada eksiksiz kodlanır. Progressive görüntüler SOF2 kullanır ve katsayıları resmi adım adım netleştiren birden çok taramaya dağıtır. JFIF (APP0) ve Exif (APP1), aynı T.81 kod akışını saran iki farklı kaptır; Exif kamera meta verisi, GPS etiketleri ve bir küçük resim taşıyabilir.',
    ),
  },
  {
    q: t('How is JPEG different from PNG?', 'JPEG’in PNG’den farkı nedir?'),
    a: t(
      'JPEG normally compresses lossily with the DCT and quantisation tables (DQT), which suits photos, while PNG is lossless and keeps sharp edges exact. JPEG has no alpha channel and no checksum; PNG supports alpha and checks every chunk with a CRC-32.',
      'JPEG genellikle DCT ve niceleme tablolarıyla (DQT) kayıplı sıkıştırır ve fotoğraflara uygundur; PNG ise kayıpsızdır ve keskin kenarları birebir korur. JPEG’de alfa kanalı ve sağlama yoktur; PNG alfa kanalını destekler ve her bloğu bir CRC-32 ile denetler.',
    ),
  },
  {
    q: t('Why does a JPEG show a grey or broken bottom half?', 'Bir JPEG’in alt kısmı neden gri ya da bozuk görünür?'),
    a: t(
      'The scan data was cut short, typically by an interrupted download or copy, so the file has no FF D9 at the end and decoders fill the missing blocks. A single flipped bit in the entropy-coded data can also garble every following block up to the next restart marker, because there is no checksum to catch it.',
      'Tarama verisi yarıda kesilmiştir; genellikle yarım kalan bir indirme ya da kopyalama yüzünden dosyanın sonunda FF D9 yoktur ve çözücü eksik blokları doldurur. Entropi kodlu verideki tek bir bitin değişmesi de, yakalayacak bir sağlama olmadığından, bir sonraki yeniden başlatma işaretçisine kadar tüm blokları bozabilir.',
    ),
  },
  {
    q: t('Can I inspect my own JPEG on this site?', 'Kendi JPEG dosyamı bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see every marker and segment, the quantisation and Huffman tables, SOF and SOS fields and the Exif IFDs with their tags. The file never leaves your browser; scan data is shown as one field, not decoded into pixels, and stray bytes between segments end the walk.',
      'Evet: dosyayı burada açtığınızda tüm işaretçileri ve segmentleri, niceleme ve Huffman tablolarını, SOF ve SOS alanlarını ve etiketleriyle birlikte Exif IFD’lerini görürsünüz. Dosya tarayıcınızdan çıkmaz; tarama verisi piksele çözülmez, tek bir alan olarak gösterilir ve segmentler arasındaki başıboş byte’lar okumayı orada bitirir.',
    ),
  },
];
