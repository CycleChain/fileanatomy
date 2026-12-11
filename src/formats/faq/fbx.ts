import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a binary FBX file?', 'İkili bir FBX dosyasını nasıl tanırım?'),
    a: t(
      'It starts with the text "Kaydara FBX Binary", two spaces, a zero byte, 1A 00 and a 32-bit version such as 7400 (FBX 7.4). An ASCII FBX starts with a "; FBX" comment instead.',
      '"Kaydara FBX Binary" metni, iki boşluk, bir sıfır byte, 1A 00 ve 7400 (FBX 7.4) gibi 32 bit bir sürümle başlar. ASCII FBX ise bunun yerine bir "; FBX" yorumuyla başlar.',
    ),
  },
  {
    q: t('How is an FBX file organised?', 'Bir FBX dosyası nasıl düzenlenir?'),
    a: t(
      'As a tree of named node records. Top-level nodes include FBXHeaderExtension, GlobalSettings, Definitions, Objects (Geometry, Model, Material...), Connections that link objects by ID, and Takes for animation.',
      'Adlandırılmış düğüm kayıtlarından oluşan bir ağaç olarak. Üst düzey düğümler arasında FBXHeaderExtension, GlobalSettings, Definitions, Objects (Geometry, Model, Material...), nesneleri kimlikle bağlayan Connections ve animasyon için Takes vardır.',
    ),
  },
  {
    q: t('What are the property type codes in FBX?', 'FBX’teki özellik tür kodları nelerdir?'),
    a: t(
      'One letter per value: Y int16, C bool, I int32, F float, D double, L int64, S string, R raw bytes; lowercase f, d, l, i and b are arrays, which can be zlib-compressed. Vertex positions are usually a d array named Vertices.',
      'Her değer için bir harf: Y int16, C bool, I int32, F float, D double, L int64, S dize, R ham byte; küçük harfli f, d, l, i ve b zlib ile sıkıştırılabilen dizilerdir. Köşe konumları genellikle Vertices adlı bir d dizisidir.',
    ),
  },
  {
    q: t('What changed in FBX 7.5?', 'FBX 7.5’te ne değişti?'),
    a: t(
      'Version 7500 widened the end offset, property count and property list length of every node record from 32 to 64 bits, so files over 4 GiB can be written. The null record that ends a child list grows from 13 to 25 bytes.',
      '7500 sürümü, dosyaların 4 GiB’ı aşabilmesi için her düğüm kaydının bitiş konumunu, özellik sayısını ve özellik listesi uzunluğunu 32 bitten 64 bite genişletti. Alt listeyi bitiren boş kayıt 13 byte’tan 25 byte’a çıkar.',
    ),
  },
];
