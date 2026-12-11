import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a Quake .mdl file?', 'Quake .mdl dosyası nedir?'),
    a: t(
      'An alias model from id Software’s Quake (1996): the format for monsters, weapons and pickups, such as progs/player.mdl. One file holds the skins, the triangle mesh and every animation frame as a full set of vertex positions. Half-Life also uses the .mdl extension, but its files start with IDST and are a different format.',
      'id Software’ın Quake (1996) oyununa ait bir alias modeli: progs/player.mdl gibi canavarlar, silahlar ve toplanabilir eşyalar için kullanılan format. Tek dosya kaplamaları, üçgen ağını ve her animasyon karesini tam bir köşe konumları kümesi olarak tutar. Half-Life da .mdl uzantısını kullanır ama dosyaları IDST ile başlar ve başka bir formattır.',
    ),
  },
  {
    q: t('How is an MDL file laid out?', 'MDL dosyası nasıl düzenlenir?'),
    a: t(
      'An 84-byte header (IDPO, version 6, scale, origin, bounding radius, eye position, the skin, vertex, triangle and frame counts, sync type, flags and size), then the skins, one 12-byte texture coordinate per vertex, one 16-byte triangle each, and the frames. All integers and floats are little-endian. The sample is 308 bytes: header, a 68-byte skin, 48 bytes of texture coordinates, 64 bytes of triangles and a 44-byte frame.',
      '84 byte’lık başlık (IDPO, sürüm 6, ölçek, orijin, sınır yarıçapı, göz konumu, kaplama, köşe, üçgen ve kare sayıları, eşzamanlama türü, bayraklar ve boyut), ardından kaplamalar, köşe başına 12 byte’lık doku koordinatı, üçgen başına 16 byte ve kareler. Tüm tamsayılar ve float’lar little-endian’dır. Örnek 308 byte: başlık, 68 byte’lık kaplama, 48 byte doku koordinatı, 64 byte üçgen ve 44 byte’lık bir kare.',
    ),
  },
  {
    q: t('How are vertex positions stored in an MDL?', 'MDL’de köşe konumları nasıl saklanır?'),
    a: t(
      'Each vertex of each frame is 4 bytes: x, y and z as one unsigned byte each, plus an index into a table of 162 precomputed normals. The position in Quake units is byte × scale + origin, with scale and origin from the header. In the sample the scale is 0.125, so the byte 255 becomes 31.875 units.',
      'Her karenin her köşesi 4 byte’tır: x, y ve z için birer işaretsiz byte, artı 162 hazır normalden oluşan bir tabloya dizin. Quake birimi cinsinden konum byte × ölçek + orijindir; ölçek ve orijin başlıktadır. Örnekte ölçek 0,125 olduğundan 255 byte’ı 31,875 birim olur.',
    ),
  },
  {
    q: t('Where are the colours of an MDL skin?', 'MDL kaplamasının renkleri nerede?'),
    a: t(
      'Not in the model. A skin is one byte per pixel, row by row, and each byte is an index into the 256-colour Quake palette in gfx/palette.lmp. The skin width and height in the header apply to every skin, and a skin group stores several images with the time each one ends.',
      'Modelde değil. Kaplama satır satır piksel başına bir byte’tır ve her byte gfx/palette.lmp içindeki 256 renkli Quake paletine bir dizindir. Başlıktaki kaplama genişliği ve yüksekliği her kaplama için geçerlidir; kaplama grubu birkaç görüntüyü her birinin bittiği zamanla saklar.',
    ),
  },
  {
    q: t('What is a frame group in an MDL?', 'MDL’de kare grubu nedir?'),
    a: t(
      'A frame whose type is not 0: a count, an overall bounding box, one end time per pose in seconds, then the poses. The engine loops through them on its own, as torches and flames do, while QuakeC still sees one frame number. The sync type in the header says whether every copy runs in step (0) or starts at a random time (1).',
      'Türü 0 olmayan bir kare: bir sayı, genel bir sınır kutusu, her poz için saniye cinsinden bitiş zamanı, ardından pozlar. Motor bunları meşaleler ve alevlerdeki gibi kendiliğinden döngüyle oynatır; QuakeC ise tek bir kare numarası görür. Başlıktaki eşzamanlama türü her kopyanın aynı anda mı (0) yoksa rastgele bir anda mı (1) başladığını söyler.',
    ),
  },
];
