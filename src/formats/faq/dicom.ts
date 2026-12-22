import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a DICOM file from its bytes?', 'Bir DICOM dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A DICOM Part 10 file has the four letters "DICM" (44 49 43 4D) at offset 128, after a 128-byte preamble. The next bytes are the first File Meta Information element, tag (0002,0000), stored as 02 00 00 00. Files without "DICM" are bare data sets, as some older systems wrote them, and have no fixed signature.',
      'Bir DICOM Part 10 dosyasında 128 byte’lık önsözün ardından, 128 ofsetinde "DICM" (44 49 43 4D) dört harfi bulunur. Sonraki byte’lar ilk dosya meta bilgisi öğesidir: 02 00 00 00 olarak saklanan (0002,0000) etiketi. "DICM" taşımayan dosyalar bazı eski sistemlerin yazdığı çıplak veri kümeleridir ve sabit bir imzaları yoktur.',
    ),
  },
  {
    q: t('What is the 128-byte DICOM preamble for?', '128 byte’lık DICOM önsözü ne işe yarar?'),
    a: t(
      'The standard leaves it to applications and asks that it be zero when unused. Some writers put a TIFF header there so that the same file opens as a TIFF image too; this is also why a hostile preamble can hide a second file format, and why readers should not trust it.',
      'Standart bu alanı uygulamalara bırakır ve kullanılmıyorsa sıfır olmasını ister. Bazı yazıcılar buraya bir TIFF başlığı koyar; böylece aynı dosya TIFF görüntüsü olarak da açılır. Kötü niyetli bir önsözün ikinci bir dosya formatı gizleyebilmesinin ve okuyucuların ona güvenmemesi gerekmesinin nedeni de budur.',
    ),
  },
  {
    q: t('What is the difference between implicit and explicit VR?', 'Örtük ve açık VR arasındaki fark nedir?'),
    a: t(
      'Every data element starts with a 4-byte tag (group, element). In explicit VR the tag is followed by two letters naming the value representation, such as UI or US, then a 16-bit length, or 2 reserved bytes and a 32-bit length for OB, OW, SQ, UN and UT. In implicit VR the tag is followed directly by a 32-bit length and the reader looks the type up in the data dictionary. The transfer syntax UID (0002,0010) says which is used: 1.2.840.10008.1.2 is implicit, 1.2.840.10008.1.2.1 explicit, both little-endian. A few files break this and store implicit data under an explicit UID; the missing VR letters after the first tag show it. The File Meta group itself is always explicit VR little-endian.',
      'Her veri öğesi 4 byte’lık bir etiketle (grup, öğe) başlar. Açık VR’de etiketi UI ya da US gibi değer gösterimini adlandıran iki harf, ardından 16 bitlik uzunluk; OB, OW, SQ, UN ve UT için ise 2 ayrılmış byte ve 32 bitlik uzunluk izler. Örtük VR’de etiketi doğrudan 32 bitlik uzunluk izler ve okuyucu türü veri sözlüğünden bulur. Hangisinin kullanıldığını aktarım sözdizimi UID’si (0002,0010) söyler: 1.2.840.10008.1.2 örtük, 1.2.840.10008.1.2.1 açıktır; ikisi de little-endian’dır. Az sayıda dosya buna uymaz ve açık bir UID altında örtük veri saklar; ilk etiketten sonra VR harflerinin olmaması bunu gösterir. Dosya meta grubunun kendisi her zaman açık VR little-endian’dır.',
    ),
  },
  {
    q: t('How do DICOM sequences and undefined lengths work?', 'DICOM dizileri ve tanımsız uzunluklar nasıl çalışır?'),
    a: t(
      'A sequence (VR SQ) holds items, each a nested data set introduced by the tag (FFFE,E000) and a 32-bit length. Either length can be FFFFFFFF, meaning undefined: an item then ends with an item delimiter (FFFE,E00D) and the sequence with a sequence delimiter (FFFE,E0DD), each followed by a zero length. Items and delimiters never carry a VR, even in explicit VR files.',
      'Bir dizi (VR SQ) öğeler taşır; her öğe (FFFE,E000) etiketi ve 32 bitlik bir uzunlukla başlayan iç içe bir veri kümesidir. Her iki uzunluk da FFFFFFFF, yani tanımsız olabilir: bu durumda öğe bir öğe sınırlayıcıyla (FFFE,E00D), dizi de bir dizi sınırlayıcıyla (FFFE,E0DD) biter; ikisini de sıfır bir uzunluk izler. Öğeler ve sınırlayıcılar açık VR dosyalarında bile VR taşımaz.',
    ),
  },
  {
    q: t('Where are the pixels in a DICOM file?', 'DICOM dosyasında pikseller nerede?'),
    a: t(
      'In the Pixel Data element (7FE0,0010), usually the last one. Uncompressed, it is Rows × Columns × Samples per Pixel values of Bits Allocated bits each, as OB or OW: the sample is 8 × 8 pixels of 8 bits, 64 bytes. With a compressed transfer syntax such as JPEG or JPEG 2000 the length is undefined and the element holds a Basic Offset Table item followed by one item per compressed fragment.',
      'Genellikle sonuncu olan Pixel Data öğesinde (7FE0,0010). Sıkıştırmasızken OB ya da OW olarak her biri Bits Allocated bit olan Satırlar × Sütunlar × piksel başına örnek kadar değer tutar: örnek dosya 8 bitlik 8 × 8 piksel, yani 64 byte’tır. JPEG ya da JPEG 2000 gibi sıkıştırılmış bir aktarım sözdiziminde uzunluk tanımsızdır ve öğe bir temel ofset tablosu öğesi, ardından sıkıştırılmış her parça için bir öğe taşır.',
    ),
  },
  {
    q: t('Does a DICOM file contain patient information?', 'DICOM dosyası hasta bilgisi içerir mi?'),
    a: t(
      'Usually yes: the data set stores Patient’s Name (0010,0010), Patient ID (0010,0020), birth date, sex and study details next to the image, and some images have text burned into the pixels. De-identification as described in PS3.15 removes or replaces those elements. The sample here was made for this project and holds only "ANONYMOUS" and synthetic UIDs.',
      'Genellikle evet: veri kümesi görüntünün yanında Hasta adı (0010,0010), Hasta kimliği (0010,0020), doğum tarihi, cinsiyet ve çalışma ayrıntılarını saklar; bazı görüntülerde metin piksellere de yazılıdır. PS3.15’te anlatılan kimliksizleştirme bu öğeleri siler ya da değiştirir. Buradaki örnek bu proje için hazırlandı ve yalnızca "ANONYMOUS" ile yapay UID’ler taşır.',
    ),
  },
];
