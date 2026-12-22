import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a binary FBX file?', 'İkili bir FBX dosyasını nasıl tanırım?'),
    a: t(
      'It starts with the text "Kaydara FBX Binary", two spaces, a zero byte, 1A 00 (1A 01 in a big-endian file) and a 32-bit version such as 7400 (FBX 7.4). An ASCII FBX usually starts with a "; FBX" comment instead.',
      '"Kaydara FBX Binary" metni, iki boşluk, bir sıfır byte, 1A 00 (big-endian dosyada 1A 01) ve 7400 (FBX 7.4) gibi 32 bit bir sürümle başlar. ASCII FBX ise bunun yerine genellikle bir "; FBX" yorumuyla başlar.',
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
      'One letter per value: Y int16, C one byte (a bool, or a letter such as T), Z int8, I int32, F float, D double, L int64, S string, R raw bytes; lowercase f, d, l, i and b are arrays, which can be zlib-compressed. Vertex positions are usually a d array named Vertices.',
      'Her değer için bir harf: Y int16, C tek byte (bir bool ya da T gibi bir harf), Z int8, I int32, F float, D double, L int64, S dize, R ham byte; küçük harfli f, d, l, i ve b zlib ile sıkıştırılabilen dizilerdir. Köşe konumları genellikle Vertices adlı bir d dizisidir.',
    ),
  },
  {
    q: t('What changed in FBX 7.5?', 'FBX 7.5’te ne değişti?'),
    a: t(
      'Version 7500 widened the end offset, property count and property list length of every node record from 32 to 64 bits, so files over 4 GiB can be written. The null record that ends a child list grows from 13 to 25 bytes.',
      '7500 sürümü, dosyaların 4 GiB’ı aşabilmesi için her düğüm kaydının bitiş konumunu, özellik sayısını ve özellik listesi uzunluğunu 32 bitten 64 bite genişletti. Alt listeyi bitiren boş kayıt 13 byte’tan 25 byte’a çıkar.',
    ),
  },
  {
    q: t('What does FBX mean, and what is Kaydara?', 'FBX ne demek, Kaydara nedir?'),
    a: t(
      'FBX comes from Filmbox, a motion capture program by the Canadian company Kaydara. Alias bought Kaydara in 2004, and Autodesk bought Alias in 2006, so FBX is now an Autodesk format. That history is why every binary FBX still starts with the text "Kaydara FBX Binary". The format is proprietary: Autodesk ships the FBX SDK instead of a public specification.',
      'FBX adı, Kanadalı Kaydara şirketinin hareket yakalama programı Filmbox’tan gelir. Alias 2004’te Kaydara’yı, Autodesk de 2006’da Alias’ı satın aldı; bu yüzden FBX bugün bir Autodesk biçimidir. Her ikili FBX dosyasının hâlâ "Kaydara FBX Binary" metniyle başlamasının nedeni bu geçmiştir. Biçim kapalıdır: Autodesk herkese açık bir belirtim yerine FBX SDK’yı dağıtır.',
    ),
  },
  {
    q: t('What is in the 27-byte binary FBX header?', '27 byte’lık ikili FBX başlığında ne var?'),
    a: t(
      'Bytes 0 to 20 are "Kaydara FBX Binary", two spaces and a zero byte. Byte 21 is 1A, and byte 22 gives the byte order of every number after it: 0 for little-endian, which is the usual case, and 1 for big-endian. Bytes 23 to 26 are the version as a uint32: 7400 (E8 1C 00 00 in little-endian) means FBX 7.4, and 7500 means FBX 7.5. The first node record starts at offset 27.',
      'Byte 0 ile 20 arası "Kaydara FBX Binary", iki boşluk ve bir sıfır byte’ıdır. Byte 21 1A’dır; byte 22 ise ardından gelen her sayının byte sırasını verir: olağan durum olan little-endian için 0, big-endian için 1. Byte 23 ile 26 arası uint32 olarak sürümdür: 7400 (little-endian’da E8 1C 00 00) FBX 7.4, 7500 ise FBX 7.5 demektir. İlk düğüm kaydı 27. konumda başlar.',
    ),
  },
  {
    q: t('How is an FBX node record laid out?', 'Bir FBX düğüm kaydı nasıl dizilir?'),
    a: t(
      'Before version 7500, a record starts with a 13-byte header: a uint32 end offset, a uint32 property count, a uint32 property list length in bytes and a uint8 name length. The end offset is the absolute file position where the record ends. The name follows, then the properties, then any child records. A null record of 13 zero bytes ends each child list and the top-level list. From version 7500 the three counts are uint64, so the header and the null record are 25 bytes.',
      '7500 sürümünden önce bir kayıt 13 byte’lık bir başlıkla başlar: uint32 bitiş konumu, uint32 özellik sayısı, byte cinsinden uint32 özellik listesi uzunluğu ve uint8 ad uzunluğu. Bitiş konumu, kaydın bittiği mutlak dosya konumudur. Ardından ad, sonra özellikler, sonra varsa alt kayıtlar gelir. 13 sıfır byte’lık bir boş kayıt, her alt listeyi ve üst düzey listeyi bitirir. 7500 sürümünden itibaren üç sayı alanı uint64 olur; bu yüzden başlık ve boş kayıt 25 byte’tır.',
    ),
  },
];
