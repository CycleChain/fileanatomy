import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an STL file?', 'STL dosyası nedir?'),
    a: t(
      'A 3D model stored as a list of triangles that cover its surface. For each triangle the file gives the three corners and a normal, the direction that points out of the solid. 3D Systems made the format in the late 1980s for stereolithography, and it is still a common input for 3D printing. It holds no curves, no part names, no units and no colours.',
      'Yüzeyini kaplayan üçgenlerin listesi olarak saklanan bir 3D modeldir. Dosya her üçgen için üç köşeyi ve katının dışına bakan yönü, yani normali verir. Biçimi 1980’lerin sonunda 3D Systems, stereolitografi için hazırladı; bugün de 3D baskıda yaygın bir girdidir. Eğri, parça adı, birim ya da renk içermez.',
    ),
  },
  {
    q: t('How do I open an STL file?', 'STL dosyası nasıl açılır?'),
    a: t(
      'To see the shape, open it in a slicer such as PrusaSlicer or Cura, in Blender or in a CAD program. To see what is inside, open it on this page: it shows the triangle count, the bounding box and every triangle with its bytes. The file stays on your computer.',
      'Şekli görmek için dosyayı PrusaSlicer ya da Cura gibi bir dilimleyicide, Blender’da ya da bir CAD programında açın. İçindekileri görmek için bu sayfada açın: üçgen sayısını, sınırlayıcı kutuyu ve her üçgeni byte’larıyla gösterir. Dosya bilgisayarınızdan çıkmaz.',
    ),
  },
  {
    q: t('What is the difference between binary and ASCII STL?', 'İkili (binary) STL ile ASCII STL arasındaki fark nedir?'),
    a: t(
      'They hold the same triangles. Binary STL uses 50 bytes for each one, after an 80-byte header and a count. ASCII STL writes every number as text between the words facet and endfacet, so it is readable but several times larger. The model does not become more exact in either: both are meant to carry single-precision numbers.',
      'İkisi de aynı üçgenleri taşır. İkili STL, 80 byte’lık başlık ve bir sayıdan sonra her üçgen için 50 byte kullanır. ASCII STL ise her sayıyı facet ile endfacet sözcükleri arasında metin olarak yazar; okunabilir, ama birkaç kat büyüktür. İkisi de modeli ötekinden daha hassas saklamaz: iki biçim de tek duyarlıklı sayılar için tasarlanmıştır.',
    ),
  },
  {
    q: t('How do I tell whether an STL file is binary or ASCII?', 'Bir STL dosyasının ikili mi ASCII mi olduğunu nasıl anlarım?'),
    a: t(
      'Do not trust the first word alone. ASCII files start with “solid”, but some binary files have that word in their header too. Read the 32-bit little-endian number at offset 80: if 84 + 50 × that number is the file size, the file is binary. This page uses the same test.',
      'Yalnızca ilk sözcüğe güvenmeyin. ASCII dosyalar “solid” ile başlar, ama bazı ikili dosyaların başlığında da bu sözcük bulunur. 80 ofsetindeki 32 bit little-endian sayıyı okuyun: 84 + 50 × bu sayı dosya boyutuna eşitse dosya ikilidir. Bu sayfa da aynı denetimi kullanır.',
    ),
  },
  {
    q: t('Does an STL file store units such as millimetres or inches?', 'STL dosyası milimetre ya da inç gibi bir birim saklar mı?'),
    a: t(
      'No. The coordinates are plain numbers. When a model comes out 25.4 times too small or too large, one program wrote inches and the other read millimetres. The bounding box on this page shows the size in the units of the file: compare it with the size the part should have and scale the model.',
      'Hayır. Koordinatlar birimsiz sayılardır. Model 25,4 kat küçük ya da büyük geliyorsa bir program inç yazmış, öteki milimetre okumuştur. Bu sayfadaki sınırlayıcı kutu boyutu dosyanın kendi birimiyle gösterir: parçanın olması gereken boyutuyla karşılaştırıp modeli ölçekleyin.',
    ),
  },
  {
    q: t('Why is my STL file so large?', 'STL dosyam neden bu kadar büyük?'),
    a: t(
      'A binary STL grows by 50 bytes per triangle, and curved surfaces need many triangles. Each corner is stored again in every triangle that touches it, which is about six times in a closed mesh. To make the file smaller, export binary instead of ASCII, allow a larger deviation in the export dialog, or reduce the mesh. A million triangles take 50 MB.',
      'İkili STL her üçgenle 50 byte büyür ve eğri yüzeyler çok sayıda üçgen ister. Her köşe, değdiği her üçgende yeniden yazılır; bu, kapalı bir ağda ortalama altı kez demektir. Dosyayı küçültmek için ASCII yerine ikili dışa aktarın, dışa aktarma penceresinde daha büyük bir sapmaya izin verin ya da ağı sadeleştirin. Bir milyon üçgen 50 MB tutar.',
    ),
  },
  {
    q: t('Can an STL file have colour?', 'STL dosyası renk taşıyabilir mi?'),
    a: t(
      'Not by the standard. Some programs put a 15-bit colour into the two attribute bytes of a triangle. VisCAM and SolidView keep blue in the lowest bits, Materialise Magics keeps red there and adds COLOR= to the header, so the same bytes can mean two colours. Many programs ignore them. For colour, 3MF or OBJ is the better choice.',
      'Standarda göre hayır. Bazı programlar üçgenin iki öznitelik byte’ına 15 bitlik bir renk koyar. VisCAM ve SolidView en düşük bitlerde maviyi, Materialise Magics kırmızıyı tutar ve başlığa COLOR= ekler; bu yüzden aynı byte’lar iki ayrı renk anlamına gelebilir. Birçok program bunları yok sayar. Renk için 3MF ya da OBJ daha uygundur.',
    ),
  },
  {
    q: t('What does a wrong normal in an STL file mean?', 'STL dosyasında yanlış normal ne demektir?'),
    a: t(
      'The stored direction and the order of the three corners say different things about which side is outside. Some programs use the normal, others only the order, so the part may look inside out in one of them. This page compares the two for every triangle. A normal of 0, 0, 0 is no fault in practice: the reader computes it from the corners.',
      'Saklanan yön ile üç köşenin sırası, hangi tarafın dış olduğu konusunda farklı şey söylüyordur. Bazı programlar normali, bazıları yalnızca sırayı kullanır; parça bu yüzden birinde ters yüz görünebilir. Bu sayfa her üçgende ikisini karşılaştırır. 0, 0, 0 olan normal uygulamada hata sayılmaz: okuyucu onu köşelerden hesaplar.',
    ),
  },
];
