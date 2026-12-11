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
];
