import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a HEIC file from its bytes?', 'Bir HEIC dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'Bytes 4 to 7 are "ftyp" (66 74 79 70), and the major brand at offset 8 is usually "heic" (68 65 69 63), or "heix" for 10-bit and other extended HEVC profiles. If the major brand is "mif1", the file is a HEIF image and the compatible brands from offset 16 name the codec: "heic" or "heix" for HEVC, "avif" for AV1.',
      '4-7. ofsetlerdeki byte’lar "ftyp"tir (66 74 79 70); 8. ofsetteki ana marka genellikle "heic" (68 65 69 63), 10 bit ve diğer genişletilmiş HEVC profillerinde ise "heix"tir. Ana marka "mif1" ise dosya bir HEIF görselidir ve codec’i 16. ofsetten başlayan uyumlu markalar söyler: HEVC için "heic" ya da "heix", AV1 için "avif".',
    ),
  },
  {
    q: t('Where are the pixels in a HEIC file?', 'HEIC dosyasında pikseller nerede?'),
    a: t(
      'In mdat, as HEVC-coded data, not as plain pixel values. The meta box before it is the index: pitm names the main image, iinf gives the type of every item, and iloc gives each item’s offset and length. If the main image is a grid, it has no pixels of its own, and the dimg reference in iref lists its tiles in order.',
      'mdat içinde, düz piksel değerleri olarak değil HEVC ile kodlanmış veri olarak. Ondan önceki meta kutusu dizindir: pitm ana görseli, iinf her öğenin türünü, iloc ise her öğenin ofsetini ve uzunluğunu verir. Ana görsel bir grid ise kendi pikseli yoktur; karolarını iref içindeki dimg referansı sırasıyla listeler.',
    ),
  },
  {
    q: t('Why is one photo stored as many tiles?', 'Tek bir fotoğraf neden çok sayıda karo olarak saklanır?'),
    a: t(
      'Because each tile can be decoded on its own. A program can decode several tiles at once, or only the ones a zoomed view needs. Apple described 512 × 512 pixel tiles for iOS 11 photos. The sample here uses four 64 × 64 tiles, which cover 128 × 128 pixels; the grid item cuts the result to 120 × 100.',
      'Çünkü her karo tek başına çözülebilir. Bir program birkaç karoyu aynı anda ya da yalnızca yakınlaştırılan bölgenin karolarını çözebilir. Apple, iOS 11 fotoğraflarının karo boyutunu 512 × 512 piksel olarak açıklamıştı. Buradaki örnek, 128 × 128 pikseli kaplayan dört adet 64 × 64 karo kullanır; grid öğesi sonucu 120 × 100’e kırpar.',
    ),
  },
  {
    q: t('What is the difference between HEIC, HEIF and AVIF?', 'HEIC, HEIF ve AVIF arasındaki fark nedir?'),
    a: t(
      'HEIF is the container: boxes that list images, their properties and their metadata, with any codec. HEIC is a HEIF file whose images are coded with HEVC (item type hvc1, setup in hvcC). AVIF is built on the same container but codes its images with AV1 (item type av01, setup in av1C). The brands in ftyp say which one a file is.',
      'HEIF kapsayıcıdır: görselleri, özelliklerini ve meta verilerini listeleyen kutulardan oluşur ve herhangi bir codec’le kullanılabilir. HEIC, görselleri HEVC ile kodlanmış bir HEIF dosyasıdır (öğe türü hvc1, ayarları hvcC’de). AVIF aynı kapsayıcının üzerine kuruludur ama görsellerini AV1 ile kodlar (öğe türü av01, ayarları av1C’de). Dosyanın hangisi olduğunu ftyp içindeki markalar söyler.',
    ),
  },
  {
    q: t('Does a HEIC photo contain location data?', 'HEIC fotoğrafı konum verisi içerir mi?'),
    a: t(
      'It can. An item of type Exif holds the same TIFF structure as in a JPEG, and tag 0x8825 there points to the GPS directory with latitude and longitude. The sample has an invented position: 12° 34′ 56″ N, 65° 43′ 21″ E. An XMP item, of type mime, can carry metadata too. Open your photo here to see which items it has; the file is not uploaded.',
      'İçerebilir. Exif türündeki bir öğe, JPEG’dekiyle aynı TIFF yapısını taşır; oradaki 0x8825 etiketi enlem ve boylamı tutan GPS dizinini gösterir. Örnekte uydurma bir konum var: 12° 34′ 56″ K, 65° 43′ 21″ D. Türü mime olan bir XMP öğesi de meta veri taşıyabilir. Hangi öğelerin bulunduğunu görmek için fotoğrafınızı burada açın; dosya yüklenmez.',
    ),
  },
  {
    q: t('Why can some programs not open a HEIC file?', 'Bazı programlar HEIC dosyasını neden açamaz?'),
    a: t(
      'A program needs two parts: a reader for the HEIF boxes and a decoder for HEVC. If either is missing, the photo does not open. Microsoft, for example, lists two separate Microsoft Store extensions for its Photos app, one for HEIF and one for HEVC. Safari shows HEIC images from version 17 on. Renaming the file to .jpg changes no bytes, so it does not help; the photo has to be converted.',
      'Bir programa iki parça gerekir: HEIF kutularını okuyan bir okuyucu ve bir HEVC çözücü. Biri eksikse fotoğraf açılmaz. Örneğin Microsoft, Fotoğraflar uygulaması için biri HEIF, öbürü HEVC için Microsoft Store’dan kurulan iki ayrı uzantı paketi listeler. Safari, HEIC görsellerini 17. sürümden beri gösterir. Dosyanın adını .jpg yapmak hiçbir byte’ı değiştirmediği için işe yaramaz; fotoğrafın dönüştürülmesi gerekir.',
    ),
  },
  {
    q: t('How does a HEIC file store rotation?', 'HEIC dosyası döndürmeyi nasıl saklar?'),
    a: t(
      'As a property of the image, not in the pixels. The irot box has one byte whose low 2 bits count 90° steps anticlockwise, so 3 means 270°. An imir box mirrors the image and a clap box crops it. The coded data stays as it was, and the reader applies these steps after decoding.',
      'Piksellerde değil, görselin bir özelliği olarak. irot kutusunun tek byte’ının alt 2 biti, saat yönünün tersine 90°’lik adımları sayar; yani 3, 270° demektir. imir kutusu görseli aynalar, clap kutusu kırpar. Kodlanmış veri olduğu gibi kalır; okuyucu bu adımları çözdükten sonra uygular.',
    ),
  },
];
