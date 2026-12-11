import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an MD2 file?', 'MD2 dosyası nedir?'),
    a: t(
      'A Quake II model: one animated mesh with its skin names, texture coordinates, triangles, a list of vertex frames and a list of GL commands. It starts with the ASCII letters IDP2 and the version 8, followed by a 68-byte header that gives every count and offset. Other games built on the Quake II engine and many modelling tools read it too.',
      'Bir Quake II modeli: kaplama adları, doku koordinatları, üçgenleri, köşe kareleri listesi ve GL komut listesiyle animasyonlu tek bir ağ. ASCII IDP2 harfleri ve 8 sürümüyle başlar; ardından her sayıyı ve ofseti veren 68 byte’lık başlık gelir. Quake II motoru üzerine kurulan başka oyunlar ve pek çok modelleme aracı da onu okur.',
    ),
  },
  {
    q: t('How are MD2 vertex positions stored?', 'MD2 köşe konumları nasıl saklanır?'),
    a: t(
      'Compressed to one unsigned byte per axis. Each frame stores a scale and a translate as three 32-bit floats each, and the real position is byte × scale + translate. The fourth byte of every vertex is an index into a fixed table of 162 normals used for lighting. In the sample the scale is 2/255 and the translate -1, so the bytes 255 and 0 become 1 and -1.',
      'Eksen başına bir unsigned byte’a sıkıştırılmış olarak. Her kare üçer 32 bitlik kayan noktadan oluşan bir ölçek ve bir öteleme saklar; gerçek konum byte × ölçek + öteleme olur. Her köşenin dördüncü byte’ı aydınlatmada kullanılan 162 normallik sabit tabloya bir dizindir. Örnekte ölçek 2/255 ve öteleme -1’dir; böylece 255 ve 0 byte’ları 1 ve -1 olur.',
    ),
  },
  {
    q: t('How does MD2 animation work?', 'MD2 animasyonu nasıl çalışır?'),
    a: t(
      'By whole frames, not bones. Every frame repeats all vertices with its own scale, translate and a 16-byte name such as run1 or stand01, and the game blends between two frames to animate. The two-frame preset keeps the same vertex bytes and only changes the second frame’s z scale and translate, which moves the top corner from z 1 to z 2.',
      'Kemiklerle değil, tam karelerle. Her kare tüm köşeleri kendi ölçeği, ötelemesi ve run1 ya da stand01 gibi 16 byte’lık bir adla yineler; oyun canlandırmak için iki kare arasında geçiş yapar. İki kareli hazır ayar aynı köşe byte’larını korur, yalnızca ikinci karenin z ölçeğini ve ötelemesini değiştirir; bu üst köşeyi z 1’den z 2’ye taşır.',
    ),
  },
  {
    q: t('What are the GL commands in an MD2 file?', 'MD2 dosyasındaki GL komutları nedir?'),
    a: t(
      'A precomputed drawing list for OpenGL. Each command starts with a signed 32-bit count: positive draws a triangle strip, negative a triangle fan, with that many vertices. Each vertex is the texture s and t as floats and a vertex index; a count of 0 ends the list. The sample draws all four faces of its tetrahedron as one strip of 6 vertices.',
      'OpenGL için önceden hesaplanmış bir çizim listesi. Her komut işaretli 32 bitlik bir sayıyla başlar: pozitif üçgen şeridi, negatif üçgen yelpazesi çizer, o kadar köşeyle. Her köşe kayan nokta olarak doku s ve t’si ile bir köşe dizinidir; 0 sayısı listeyi bitirir. Örnek, dört yüzlüsünün dört yüzünü 6 köşelik tek bir şerit olarak çizer.',
    ),
  },
  {
    q: t('Where is the texture of an MD2 model?', 'MD2 modelinin dokusu nerede?'),
    a: t(
      'In a separate image file. The model only stores skin paths, 64 bytes each, usually pointing to PCX images in the game’s file system, plus the skin width and height. Texture coordinates are stored in skin pixels and divided by that size: in the sample s 63 on a 64-pixel-wide skin gives 0.984.',
      'Ayrı bir görüntü dosyasında. Model yalnızca her biri 64 byte olan ve genelde oyunun dosya sistemindeki PCX görüntülerini gösteren kaplama yollarını, ayrıca kaplama genişliğini ve yüksekliğini saklar. Doku koordinatları kaplama pikseli olarak saklanır ve bu boyuta bölünür: örnekte 64 piksel genişliğindeki kaplamada s 63, 0.984 verir.',
    ),
  },
  {
    q: t('What is the difference between MDL, MD2 and MD3?', 'MDL, MD2 ve MD3 arasındaki fark nedir?'),
    a: t(
      'They are the model formats of Quake, Quake II and Quake III. Quake MDL starts with IDPO and embeds its skin pixels; MD2 starts with IDP2, version 8, and only names external skins; MD3 starts with IDP3 and stores vertices as 16-bit values in surfaces with tags for attaching parts.',
      'Bunlar Quake, Quake II ve Quake III’ün model formatlarıdır. Quake MDL IDPO ile başlar ve kaplama piksellerini içinde taşır; MD2 IDP2 ve 8 sürümüyle başlar ve yalnızca dış kaplamaları adlandırır; MD3 IDP3 ile başlar, köşeleri parçaları bağlamak için etiketleri olan yüzeylerde 16 bitlik değerler olarak saklar.',
    ),
  },
];
