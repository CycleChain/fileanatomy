import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is inside an OBJ file?', 'OBJ dosyasında ne vardır?'),
    a: t(
      'Plain text, one statement per line: v lines are vertex positions, vt texture coordinates, vn normals, and f lines faces that refer to them by index. o and g name objects and groups; # starts a comment.',
      'Satır başına bir ifade olan düz metin: v satırları köşe konumları, vt doku koordinatları, vn normaller, f satırları da bunlara dizinle başvuran yüzlerdir. o ve g nesneleri ve grupları adlandırır; # yorum başlatır.',
    ),
  },
  {
    q: t('What does f 1/1/1 2/2/1 3/3/1 mean?', 'f 1/1/1 2/2/1 3/3/1 ne anlama gelir?'),
    a: t(
      'A triangle whose corners each name a vertex, a texture coordinate and a normal, in that order. Indexes start at 1; a negative index counts back from the latest one, and v//n skips the texture coordinate.',
      'Her köşesi sırasıyla bir konumu, bir doku koordinatını ve bir normali gösteren bir üçgen. Dizinler 1’den başlar; negatif dizin son eklenenden geriye sayar, v//n ise doku koordinatını atlar.',
    ),
  },
  {
    q: t('Where are the colours and textures of an OBJ model?', 'OBJ modelinin renkleri ve dokuları nerede?'),
    a: t(
      'In a separate .mtl file named by mtllib. usemtl picks a material for the faces after it; the .mtl defines its colours (Kd, Ks), transparency and texture maps (map_Kd).',
      'mtllib ile adı verilen ayrı bir .mtl dosyasında. usemtl, ardından gelen yüzler için bir malzeme seçer; .mtl de renklerini (Kd, Ks), saydamlığını ve doku haritalarını (map_Kd) tanımlar.',
    ),
  },
  {
    q: t('Does OBJ store animation or units?', 'OBJ animasyon ya da birim saklar mı?'),
    a: t(
      'No. It holds static geometry only, with no unit, up axis, skeleton or animation. Most tools assume Y up; formats such as glTF and FBX carry the rest.',
      'Hayır. Yalnızca durağan geometri tutar; birim, yukarı ekseni, iskelet ya da animasyon yoktur. Çoğu araç Y’nin yukarı olduğunu varsayar; geri kalanını glTF ve FBX gibi formatlar taşır.',
    ),
  },
  {
    q: t('What is an OBJ file?', 'OBJ dosyası nedir?'),
    a: t(
      'An .obj file is usually a 3D model in the Wavefront OBJ format: a plain-text list of vertices and faces. Wavefront Technologies created the format for its Advanced Visualizer software in the 1980s. Almost every 3D program imports and exports it, including Blender, Maya and 3ds Max. The same extension is also used for object files from C and C++ compilers.',
      'Bir .obj dosyası çoğunlukla Wavefront OBJ biçiminde bir 3D modeldir: köşe ve yüzlerden oluşan düz metin bir liste. Wavefront Technologies bu biçimi 1980’lerde Advanced Visualizer yazılımı için geliştirdi. Blender, Maya ve 3ds Max dahil neredeyse her 3D program onu içe ve dışa aktarır. Aynı uzantı, C ve C++ derleyicilerinin ürettiği nesne dosyaları için de kullanılır.',
    ),
  },
  {
    q: t('How do I tell a Wavefront OBJ from a compiled .obj object file?', 'Wavefront OBJ dosyasını derlenmiş bir .obj nesne dosyasından nasıl ayırırım?'),
    a: t(
      'Look at the first bytes. A Wavefront OBJ is readable text that starts with # comments or mtllib, o or v lines. A Microsoft compiler object file is binary COFF and usually starts with the machine type, such as 64 86 for x64 or 4C 01 for 32-bit x86. If a text editor shows unreadable bytes, the file is a compiled object, not a model; this site opens it as a COFF object.',
      'İlk byte’lara bakın. Wavefront OBJ, # yorumları ya da mtllib, o veya v satırlarıyla başlayan okunabilir bir metindir. Microsoft derleyicisinin nesne dosyası ikili COFF’tur ve genellikle makine türüyle başlar: x64 için 64 86, 32 bit x86 için 4C 01 gibi. Metin düzenleyici okunamayan byte’lar gösteriyorsa dosya bir model değil, derlenmiş bir nesnedir; bu site onu COFF nesnesi olarak açar.',
    ),
  },
  {
    q: t('Can OBJ faces have more than three corners?', 'OBJ yüzlerinin üçten fazla köşesi olabilir mi?'),
    a: t(
      'Yes. An f line can list any number of corners, so quads and n-gons are stored as they are: f 1 2 3 4 is a quad. Readers that need triangles split them, usually as a fan from the first corner. OBJ also has l statements for lines and p statements for points.',
      'Evet. Bir f satırı istenen sayıda köşe listeleyebilir; bu yüzden dörtgenler ve çokgenler olduğu gibi saklanır: f 1 2 3 4 bir dörtgendir. Üçgene ihtiyaç duyan okuyucular bunları genellikle ilk köşeden yelpaze biçiminde böler. OBJ’de çizgiler için l, noktalar için p ifadeleri de vardır.',
    ),
  },
];
