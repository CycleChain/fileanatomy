import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an Allegro .dat file from its bytes?', 'Bir Allegro .dat dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'An Allegro 4 datafile starts with the packfile magic "slh." (73 6C 68 2E) when it is stored as is, followed by "ALL." (41 4C 4C 2E) and a 32-bit big-endian object count. A datafile compressed as a whole with LZSS starts with "slh!" (73 6C 68 21) instead, and "ALL." only appears after unpacking. Allegro’s pack tool writes the same "slh!" in front of any file it compresses.',
      'Bir Allegro 4 veri dosyası olduğu gibi saklandığında "slh." (73 6C 68 2E) packfile sihirli sayısıyla başlar, ardından "ALL." (41 4C 4C 2E) ve 32 bit big-endian nesne sayısı gelir. Tamamı LZSS ile sıkıştırılmış veri dosyası ise "slh!" (73 6C 68 21) ile başlar ve "ALL." ancak açıldıktan sonra görünür. Allegro’nun pack aracı sıkıştırdığı her dosyanın başına aynı "slh!" değerini yazar.',
    ),
  },
  {
    q: t('How is an object stored in an Allegro datafile?', 'Allegro veri dosyasında bir nesne nasıl saklanır?'),
    a: t(
      'Zero or more property chunks come first, each "prop", a 4-character property type, a 32-bit size and the text. Then the 4-character object type (DATA, BMP, FONT, FILE, PAL, SAMP...), the compressed size, the uncompressed size and the data. In the sample the DATA object NOTE holds 25 bytes and both sizes read 25.',
      'Önce sıfır ya da daha fazla özellik parçası gelir: her biri "prop", 4 karakterlik özellik türü, 32 bit boyut ve metindir. Ardından 4 karakterlik nesne türü (DATA, BMP, FONT, FILE, PAL, SAMP...), sıkıştırılmış boyut, sıkıştırılmamış boyut ve veri gelir. Örnekte NOTE adlı DATA nesnesi 25 byte taşır ve iki boyut da 25’tir.',
    ),
  },
  {
    q: t('Where does an Allegro datafile keep object names?', 'Allegro veri dosyası nesne adlarını nerede tutar?'),
    a: t(
      'In a NAME property in front of the object, not in the object itself. The grabber also writes ORIG with the source file and DATE with its modification time. The header file the grabber generates turns these names into index constants such as TILE.',
      'Nesnenin kendisinde değil, önündeki NAME özelliğinde. Grabber ayrıca kaynak dosyayı ORIG’de, değişiklik zamanını DATE’te yazar. Grabber’ın ürettiği başlık dosyası bu adları TILE gibi dizin sabitlerine çevirir.',
    ),
  },
  {
    q: t('What do "slh!" and a negative uncompressed size mean?', '"slh!" ve negatif sıkıştırılmamış boyut ne anlama gelir?'),
    a: t(
      '"slh!" means the whole file after the magic is one LZSS stream, so nothing inside can be read without unpacking. With individual compression the file stays "slh." and each object is packed on its own: its uncompressed size is stored negated, and the data is that object’s LZSS stream.',
      '"slh!" sihirli sayıdan sonraki tüm dosyanın tek bir LZSS akışı olduğunu, yani açmadan içinden hiçbir şeyin okunamayacağını belirtir. Tek tek sıkıştırmada dosya "slh." kalır ve her nesne kendi başına paketlenir: sıkıştırılmamış boyutu eksi işaretli saklanır, veri de o nesnenin LZSS akışıdır.',
    ),
  },
  {
    q: t('How is a bitmap stored in an Allegro datafile?', 'Allegro veri dosyasında bitmap nasıl saklanır?'),
    a: t(
      'A BMP object starts with three 16-bit big-endian values: the colour depth (8, 15, 16, 24 or 32, or -32 for 32-bit with alpha), the width and the height. The pixels follow row by row. The sample’s TILE is 8-bit, 4 × 4 px, so 6 header bytes and 16 pixel bytes; the palette lives in a separate PAL object.',
      'BMP nesnesi üç adet 16 bit big-endian değerle başlar: renk derinliği (8, 15, 16, 24 ya da 32; alfalı 32 bit için -32), genişlik ve yükseklik. Pikseller satır satır gelir. Örnekteki TILE 8 bit ve 4 × 4 px’tir: 6 başlık byte’ı ve 16 piksel byte’ı; palet ayrı bir PAL nesnesindedir.',
    ),
  },
];
