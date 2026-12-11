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
];
