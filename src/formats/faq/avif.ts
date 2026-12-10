import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an AVIF file from its bytes?', 'Bir AVIF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'Bytes 4 to 7 are "ftyp", and the major brand at offset 8, or one of the compatible brands after it, is "avif" (a still image) or "avis" (an image sequence). The ftyp box usually also lists mif1 and miaf.',
      '4-7. byte’lar "ftyp"tir ve 8. konumdaki ana marka ya da ardından gelen uyumlu markalardan biri "avif" (tek görsel) ya da "avis"tir (görsel dizisi). ftyp kutusu genellikle mif1 ve miaf’ı da listeler.',
    ),
  },
  {
    q: t('Where are the pixels in an AVIF file?', 'AVIF dosyasında pikseller nerede?'),
    a: t(
      'In mdat, as one AV1 intra frame. The iloc box in meta gives each item’s byte offset and length, pitm says which item is the main image, and infe says the item type is av01.',
      'mdat içinde, tek bir AV1 iç kare olarak. meta içindeki iloc kutusu her öğenin byte konumunu ve uzunluğunu verir, pitm hangi öğenin ana görsel olduğunu söyler, infe de öğe türünün av01 olduğunu söyler.',
    ),
  },
  {
    q: t('Where are the width and height stored?', 'Genişlik ve yükseklik nerede saklanır?'),
    a: t(
      'In the ispe property inside meta/iprp/ipco. ipma links properties to items by 1-based index, so an image item can share ispe, pixi, av1C and colr with its thumbnail or alpha plane.',
      'meta/iprp/ipco içindeki ispe özelliğinde. ipma özellikleri öğelere 1’den başlayan dizinle bağlar; böylece bir görsel öğesi ispe, pixi, av1C ve colr’ı küçük resmi ya da alfa düzlemiyle paylaşabilir.',
    ),
  },
  {
    q: t('How does AVIF store transparency?', 'AVIF saydamlığı nasıl saklar?'),
    a: t(
      'As a second AV1 image item, monochrome, linked to the main image with an auxl reference in iref and marked with an auxC property naming the alpha URN.',
      'İkinci bir AV1 görsel öğesi olarak; tek renkli, iref içinde auxl başvurusuyla ana görsele bağlı ve alfa URN’sini adlandıran bir auxC özelliğiyle işaretli.',
    ),
  },
  {
    q: t('Why is AVIF smaller than JPEG or WebP?', 'AVIF neden JPEG ya da WebP’den küçüktür?'),
    a: t(
      'AV1 intra coding has larger and more flexible transform blocks, better prediction and film grain synthesis. The container adds only a few hundred bytes of boxes, which matters only for tiny images like the 8×8 sample.',
      'AV1 iç kodlaması daha büyük ve esnek dönüşüm bloklarına, daha iyi tahmine ve film greni sentezine sahiptir. Kapsayıcı yalnızca birkaç yüz byte’lık kutu ekler; bu da sadece 8×8 örnekteki gibi çok küçük görsellerde önemlidir.',
    ),
  },
];
