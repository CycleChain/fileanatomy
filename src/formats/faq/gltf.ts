import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a glTF file?', 'glTF dosyası nedir?'),
    a: t(
      'A glTF file is a 3D scene or model in glTF 2.0, the GL Transmission Format published by the Khronos Group. It comes in two forms: .gltf is JSON text with the media type model/gltf+json, and .glb is a binary container with the media type model/gltf-binary. Both describe scenes, nodes, meshes, materials, textures, cameras, skins and animations, and keep vertex and animation data in binary buffers.',
      'glTF dosyası, Khronos Group’un yayımladığı GL Transmission Format’ın 2.0 sürümünde bir 3D sahne ya da modeldir. İki biçimi vardır: .gltf, model/gltf+json ortam türünde JSON metnidir; .glb ise model/gltf-binary ortam türünde ikili bir kapsayıcıdır. İkisi de sahneleri, düğümleri, mesh’leri, malzemeleri, dokuları, kameraları, iskeletleri ve animasyonları tanımlar; köşe ve animasyon verisini ikili arabelleklerde tutar.',
    ),
  },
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
  {
    q: t('What is the structure of a glTF file?', 'Bir glTF dosyasının yapısı nedir?'),
    a: t(
      'A glTF file is one JSON object whose top-level arrays refer to each other by index. scenes list root nodes; nodes hold transforms and point to meshes, cameras or skins. Meshes point to accessors and materials, and accessors read bufferViews of buffers. Materials point to textures, and each texture pairs an image with a sampler. Only the asset object, with version "2.0", is required.',
      'Bir glTF dosyası, üst düzey dizileri birbirine indeksle başvuran tek bir JSON nesnesidir. scenes kök düğümleri listeler; nodes dönüşümleri tutar ve mesh’lere, kameralara ya da iskeletlere (skin) işaret eder. Mesh’ler accessor’lara ve malzemelere, accessor’lar da buffer’ların bufferView’larına işaret eder. Malzemeler dokulara işaret eder; her doku bir görüntüyü bir örnekleyiciyle (sampler) eşler. Yalnızca version değeri "2.0" olan asset nesnesi zorunludur.',
    ),
  },
  {
    q: t('What is the glTF binary (GLB) file layout?', 'glTF ikili (GLB) dosya düzeni nasıldır?'),
    a: t(
      'A 12-byte header followed by chunks. The header is the magic 0x46546C67 (bytes 67 6C 54 46, "glTF"), the version 2 and the total file length, each a little-endian uint32. Each chunk is a uint32 length, a uint32 type and the data. The JSON chunk (type 0x4E4F534A) comes first, then an optional BIN chunk (type 0x004E4942, "BIN" and a zero byte). JSON is padded with spaces and BIN with zero bytes to a multiple of 4. This site’s sample starts 67 6C 54 46 02 00 00 00 98 07 00 00 (glTF, version 2, length 1944), then a 1076-byte JSON chunk and an 840-byte BIN chunk: 12 + 8 + 1076 + 8 + 840 = 1944.',
      '12 byte’lık bir başlık ve ardından chunk’lar. Başlık; sihirli değer 0x46546C67 (67 6C 54 46 byte’ları, "glTF"), sürüm 2 ve toplam dosya uzunluğundan oluşur; her biri little-endian uint32’dir. Her chunk bir uint32 uzunluk, bir uint32 tür ve veriden oluşur. Önce JSON chunk’ı (tür 0x4E4F534A), ardından isteğe bağlı BIN chunk’ı (tür 0x004E4942, "BIN" ve bir sıfır byte’ı) gelir. JSON boşluklarla, BIN sıfır byte’larıyla 4’ün katına tamamlanır. Bu sitenin örneği 67 6C 54 46 02 00 00 00 98 07 00 00 (glTF, sürüm 2, uzunluk 1944) ile başlar; ardından 1076 byte’lık bir JSON chunk’ı ve 840 byte’lık bir BIN chunk’ı gelir: 12 + 8 + 1076 + 8 + 840 = 1944.',
    ),
  },
  {
    q: t('Where is the glTF format specification?', 'glTF format belirtimi nerede?'),
    a: t(
      'The Khronos Group publishes the glTF 2.0 specification, released in June 2017, together with a JSON schema. The same version is an international standard, ISO/IEC 12113:2022. Extensions such as KHR_draco_mesh_compression and KHR_texture_basisu are specified in the Khronos glTF repository.',
      'Khronos Group, glTF 2.0 belirtimini bir JSON şemasıyla birlikte yayımlar; bu sürüm Haziran 2017’de çıktı. Aynı sürüm uluslararası bir standarttır: ISO/IEC 12113:2022. KHR_draco_mesh_compression ve KHR_texture_basisu gibi uzantılar Khronos’un glTF deposunda tanımlanır.',
    ),
  },
];
