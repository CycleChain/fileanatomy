import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is the difference between .gltf and .glb?', '.gltf ile .glb arasındaki fark nedir?'),
    a: t(
      'Both are glTF 2.0. A .gltf is the JSON scene description, with buffers and images in separate files or as base64 data URIs. A .glb packs the same JSON and one binary buffer into a single file of chunks.',
      'İkisi de glTF 2.0’dır. .gltf, arabellekleri ve görselleri ayrı dosyalarda ya da base64 veri URI’leri olarak tutan JSON sahne tanımıdır. .glb aynı JSON’u ve tek bir ikili arabelleği bloklardan oluşan tek bir dosyada toplar.',
    ),
  },
  {
    q: t('How do I recognise a GLB file from its bytes?', 'Bir GLB dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with "glTF", then the version 2 and the total length as little-endian 32-bit integers. The first chunk is always JSON (type 4A 53 4F 4E, "JSON"), padded with spaces to a multiple of 4 bytes.',
      '"glTF" ile başlar; ardından little-endian 32 bit tamsayılar olarak sürüm 2 ve toplam uzunluk gelir. İlk blok her zaman JSON’dur (tür 4A 53 4F 4E, "JSON") ve boşluklarla 4 byte’ın katına doldurulur.',
    ),
  },
  {
    q: t('How does glTF find vertex data in the binary buffer?', 'glTF ikili arabellekteki köşe verisini nasıl bulur?'),
    a: t(
      'Through two levels: a bufferView is a byte range of a buffer, and an accessor reads it as typed elements, such as 24 VEC3 floats. A mesh primitive names accessors for POSITION, NORMAL, TEXCOORD_0 and its indices.',
      'İki seviyede: bufferView bir arabelleğin byte aralığıdır, accessor ise onu 24 VEC3 float gibi türlü öğeler olarak okur. Bir ağ ilkeli POSITION, NORMAL, TEXCOORD_0 ve dizinleri için erişimcileri adlandırır.',
    ),
  },
  {
    q: t('Which units and axes does glTF use?', 'glTF hangi birimleri ve eksenleri kullanır?'),
    a: t(
      'Metres, a right-handed system with +Y up and +Z forward, and angles in radians. That is why exporters often rotate Z-up scenes from Blender or 3ds Max on the way out.',
      'Metre, +Y yukarı ve +Z ileri olan sağ elli bir sistem ve radyan cinsinden açılar. Bu yüzden dışa aktarıcılar Blender ya da 3ds Max’in Z yukarı sahnelerini çıkışta çoğunlukla döndürür.',
    ),
  },
];
