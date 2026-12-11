import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a RenderWare .dff or .txd file?', 'RenderWare .dff ya da .txd dosyası nedir?'),
    a: t(
      'Both are RenderWare binary streams, the file format of Criterion’s RenderWare Graphics engine used by many PlayStation 2 era games such as Grand Theft Auto III, Vice City and San Andreas. A .dff holds a Clump: frames, geometry, materials and atomics of one model. A .txd holds a Texture Dictionary of platform-specific textures.',
      'İkisi de Criterion’ın RenderWare Graphics motorunun dosya biçimi olan RenderWare ikili akışlarıdır; Grand Theft Auto III, Vice City ve San Andreas gibi birçok PlayStation 2 dönemi oyununda kullanılır. Bir .dff, bir modelin çerçevelerini, geometrisini, malzemelerini ve atomic’lerini tutan bir Clump taşır. Bir .txd, platforma özgü dokulardan oluşan bir Texture Dictionary taşır.',
    ),
  },
  {
    q: t('How is a RenderWare binary stream structured?', 'RenderWare ikili akışı nasıl yapılandırılır?'),
    a: t(
      'As nested chunks. Every chunk starts with three 32-bit little-endian words: the chunk type, the body size (which does not count the 12-byte header) and the library ID stamp. Container chunks such as Clump (0x10), Frame List (0x0E) and Geometry (0x0F) hold more chunks; a Struct (0x01) child carries the parent’s own fields and an Extension (0x03) child holds plugin data. In the sample the Clump’s size is 452 bytes, so the file is 464 bytes.',
      'İç içe parçalar olarak. Her parça üç adet 32 bit little-endian sözcükle başlar: parça türü, gövde boyutu (12 byte’lık başlığı saymaz) ve kütüphane kimliği damgası. Clump (0x10), Frame List (0x0E) ve Geometry (0x0F) gibi kap parçaları başka parçalar tutar; Struct (0x01) alt parçası üst parçanın kendi alanlarını, Extension (0x03) alt parçası eklenti verisini taşır. Örnekte Clump’ın boyutu 452 byte, dosya da 464 byte.',
    ),
  },
  {
    q: t('How do I read the RenderWare version from a file?', 'Bir dosyadan RenderWare sürümünü nasıl okurum?'),
    a: t(
      'From the library ID, the third word of any chunk header. Since 3.1.0.1 the version is ((id >> 14) & 0x3FF00) + 0x30000 combined with (id >> 16) & 0x3F, and the low 16 bits are the build. The sample’s stamp 0x1803FFFF decodes to version 0x36003, RenderWare 3.6.0.3, build 0xFFFF. Older stamps such as 0x310 are just the version shifted right by 8.',
      'Her parça başlığının üçüncü sözcüğü olan kütüphane kimliğinden. 3.1.0.1’den beri sürüm ((id >> 14) & 0x3FF00) + 0x30000 değerinin (id >> 16) & 0x3F ile birleşimidir; alt 16 bit derlemedir. Örnekteki 0x1803FFFF damgası 0x36003 sürümüne, yani RenderWare 3.6.0.3, derleme 0xFFFF’e çözülür. 0x310 gibi eski damgalar yalnızca 8 bit sağa kaydırılmış sürümdür.',
    ),
  },
  {
    q: t('Does a RenderWare file have a magic number?', 'RenderWare dosyasının sihirli sayısı var mı?'),
    a: t(
      'No. A file starts with its first chunk header, so a model begins 10 00 00 00 (Clump) and a texture dictionary 16 00 00 00. A file is recognised by a known top-level chunk type, a chunk size equal to the file length minus 12 (or a chain of chunks that ends exactly at the end of the file) and a library ID that decodes to a 3.x version.',
      'Hayır. Dosya ilk parça başlığıyla başlar; bir model 10 00 00 00 (Clump), bir doku sözlüğü 16 00 00 00 ile başlar. Dosya bilinen bir üst düzey parça türü, dosya uzunluğu eksi 12’ye eşit bir parça boyutu (ya da tam dosya sonunda biten bir parça zinciri) ve 3.x sürümüne çözülen bir kütüphane kimliğiyle tanınır.',
    ),
  },
  {
    q: t('What is inside a Geometry chunk?', 'Geometry parçasının içinde ne var?'),
    a: t(
      'Its Struct holds format flags (positions, textured, prelit, normals, the UV set count in byte 2 and a native bit), the triangle, vertex and morph target counts, then per-vertex colours and texture coordinates, triangles as four 16-bit values (vertex 2, vertex 1, material index, vertex 3) and each morph target’s bounding sphere, positions and normals. A Material List and an Extension follow. The sample has 1 triangle and 3 vertices.',
      'Struct’ı biçim bayraklarını (konumlar, dokulu, önceden aydınlatılmış, normaller, 2. byte’ta UV kümesi sayısı ve yerel bit), üçgen, köşe ve morph hedefi sayılarını tutar; ardından köşe başına renkler ve doku koordinatları, dört 16 bit değer olarak üçgenler (köşe 2, köşe 1, malzeme indeksi, köşe 3) ve her morph hedefinin sınırlayıcı küresi, konumları ve normalleri gelir. Sonra bir Material List ve bir Extension gelir. Örnekte 1 üçgen ve 3 köşe var.',
    ),
  },
];
