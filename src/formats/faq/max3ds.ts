import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How is a .3ds file built?', 'Bir .3ds dosyası nasıl kurulur?'),
    a: t(
      'As nested chunks. Each starts with a 2-byte ID and a 4-byte length that counts its own 6-byte header, so a reader can skip any chunk it does not know. The whole file is one main chunk, 4D 4D.',
      'İç içe bloklar olarak. Her biri 2 byte’lık bir kimlik ve kendi 6 byte’lık başlığını da sayan 4 byte’lık bir uzunlukla başlar; böylece okuyucu bilmediği bir bloğu atlayabilir. Bütün dosya tek bir ana bloktur: 4D 4D.',
    ),
  },
  {
    q: t('Where is the geometry in a .3ds file?', '.3ds dosyasında geometri nerede?'),
    a: t(
      'Under the 3D editor chunk (3D3D): each named object (4000) holds a triangle mesh (4100) with a vertex list (4110, float x y z), a face list (4120, three vertex indexes and flags each) and texture coordinates (4140).',
      '3B düzenleyici bloğunun (3D3D) altında: her adlandırılmış nesne (4000), bir köşe listesi (4110, float x y z), bir yüz listesi (4120, her biri üç köşe dizini ve bayraklar) ve doku koordinatları (4140) içeren bir üçgen ağ (4100) tutar.',
    ),
  },
  {
    q: t('What are the limits of the 3DS format?', '3DS formatının sınırları nelerdir?'),
    a: t(
      'Counts are 16-bit, so one mesh holds at most 65 535 vertices and faces. Only triangles are stored, names are limited to 10 characters plus a zero byte, and texture file names follow the 8.3 DOS pattern.',
      'Sayılar 16 bittir; bu yüzden bir ağ en çok 65 535 köşe ve yüz tutar. Yalnızca üçgenler saklanır, adlar 10 karakter ve bir sıfır byte ile sınırlıdır, doku dosya adları da 8.3 DOS kalıbına uyar.',
    ),
  },
  {
    q: t('Where does the material of a face come from?', 'Bir yüzün malzemesi nereden gelir?'),
    a: t(
      'Materials are defined once in AFFF chunks with a name (A000) and colours (A010 ambient, A020 diffuse, A030 specular). A face material group (4130) inside the face list names a material and lists the faces that use it.',
      'Malzemeler AFFF bloklarında bir kez, adları (A000) ve renkleriyle (A010 ortam, A020 dağınık, A030 yansıma) tanımlanır. Yüz listesindeki bir yüz malzeme grubu (4130) bir malzemeyi adlandırır ve onu kullanan yüzleri listeler.',
    ),
  },
  {
    q: t('What is a .3ds file?', '.3ds dosyası nedir?'),
    a: t(
      'A 3D model in the binary format of Autodesk 3D Studio, the DOS program released in 1990. It stores meshes, materials, lights, cameras and keyframe animation in nested chunks. 3ds Max saves its own scenes as .max and uses .3ds only for import and export. 3ds Max and many 3D converters still read it, and Blender reads it through its 3DS import add-on.',
      '1990’da çıkan DOS programı Autodesk 3D Studio’nun ikili biçiminde bir 3D model. Mesh’leri, malzemeleri, ışıkları, kameraları ve anahtar kare animasyonunu iç içe chunk’larda saklar. 3ds Max kendi sahnelerini .max olarak kaydeder ve .3ds’yi yalnızca içe ve dışa aktarma için kullanır. 3ds Max ve birçok 3D dönüştürücü onu hâlâ okur; Blender ise 3DS içe aktarma eklentisiyle okur.',
    ),
  },
  {
    q: t('How do I recognise a .3ds file from its bytes?', 'Bir .3ds dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with 4D 4D, the main chunk ID 0x4D4D, followed by a little-endian uint32 length equal to the file size. The first child is usually the version chunk 0002 with a 4-byte version such as 3, then the 3D editor chunk 3D3D. Two bytes are a weak signature, so also check that the length matches the file size.',
      '4D 4D ile, yani ana chunk kimliği 0x4D4D ile başlar; ardından dosya boyutuna eşit little-endian uint32 bir uzunluk gelir. İlk alt chunk genellikle 3 gibi 4 byte’lık bir sürüm taşıyan 0002 sürüm chunk’ı, ardından 3D3D 3D düzenleyici chunk’ıdır. İki byte zayıf bir imzadır; bu yüzden uzunluğun dosya boyutuyla eşleştiğini de kontrol edin.',
    ),
  },
  {
    q: t('Is every .3ds file a 3D model?', 'Her .3ds dosyası bir 3D model midir?'),
    a: t(
      'No. Nintendo 3DS cartridge dumps also use the .3ds extension, in a different format called NCSD. Those files have the text "NCSD" at offset 0x100. A 3D Studio model starts with 4D 4D instead.',
      'Hayır. Nintendo 3DS kartuş dökümleri de .3ds uzantısını kullanır, ama NCSD adlı farklı bir biçimdedir. Bu dosyalarda 0x100 konumunda "NCSD" metni bulunur. Bir 3D Studio modeli ise 4D 4D ile başlar.',
    ),
  },
];
