import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How is a Fallout 2 .dat file laid out?', 'Bir Fallout 2 .dat dosyası nasıl düzenlenir?'),
    a: t(
      'Three parts in this order: the file data from byte 0, the directory tree, and an 8-byte footer. The tree starts with a 32-bit file count, then one entry per file: a 32-bit name length, the name, a 1-byte compressed flag, the unpacked size, the packed size and the data offset, all little-endian. The sample has 150 bytes of data, a 96-byte tree and the footer.',
      'Bu sırayla üç bölüm: 0. byte’tan başlayan dosya verisi, dizin ağacı ve 8 byte’lık alt bilgi. Ağaç 32 bitlik dosya sayısıyla başlar, ardından her dosya için bir girdi gelir: 32 bitlik ad uzunluğu, ad, 1 byte’lık sıkıştırma bayrağı, açılmış boyut, paketli boyut ve veri ofseti; hepsi little-endian. Örnekte 150 byte veri, 96 byte’lık ağaç ve alt bilgi var.',
    ),
  },
  {
    q: t('How does a reader find the files in a Fallout 2 DAT?', 'Okuyucu bir Fallout 2 DAT içindeki dosyaları nasıl bulur?'),
    a: t(
      'It starts at the end. The last 4 bytes are the archive size, which must equal the file length; the 4 bytes before them are the tree size. The tree starts tree size + 8 bytes before the end of the file, and each entry gives the offset of its file from byte 0.',
      'Sondan başlar. Son 4 byte arşiv boyutudur ve dosya uzunluğuna eşit olmalıdır; ondan önceki 4 byte ağaç boyutudur. Ağaç dosyanın sonundan ağaç boyutu + 8 byte önce başlar ve her girdi kendi dosyasının 0. byte’tan ofsetini verir.',
    ),
  },
  {
    q: t('What compression does Fallout 2 DAT use?', 'Fallout 2 DAT hangi sıkıştırmayı kullanır?'),
    a: t(
      'zlib. When an entry’s compressed flag is 1 its bytes are a zlib stream: a 2-byte header such as 78 DA, deflate data and a big-endian Adler-32 of the unpacked bytes. When the flag is 0 the file is stored as is and the packed size equals the unpacked size.',
      'zlib. Bir girdinin sıkıştırma bayrağı 1 olduğunda byte’ları bir zlib akışıdır: 78 DA gibi 2 byte’lık başlık, deflate verisi ve açılmış byte’ların big-endian Adler-32’si. Bayrak 0 olduğunda dosya olduğu gibi saklanır ve paketli boyut açılmış boyuta eşittir.',
    ),
  },
  {
    q: t('How is Fallout 2 DAT different from the Fallout 1 DAT?', 'Fallout 2 DAT, Fallout 1 DAT’tan nasıl ayrılır?'),
    a: t(
      'Fallout 1 archives are big-endian, put a directory list at the start and compress with LZSS. Fallout 2 archives are little-endian, keep the file data first and the directory tree at the end with full backslash paths per file, and compress with zlib.',
      'Fallout 1 arşivleri big-endian’dır, dizin listesini başa koyar ve LZSS ile sıkıştırır. Fallout 2 arşivleri little-endian’dır, dosya verisini başta ve her dosya için tam ters eğik çizgili yolu olan dizin ağacını sonda tutar ve zlib ile sıkıştırır.',
    ),
  },
  {
    q: t('Does a Fallout 2 DAT have a magic number?', 'Fallout 2 DAT’ın sihirli sayısı var mı?'),
    a: t(
      'No. Byte 0 is the first byte of the first file, often a zlib header. The archive is recognised from its footer: the last 4 bytes equal the file length, the tree size fits in the file, and the tree’s first entry has a printable name, a flag of 0 or 1 and data that ends before the tree.',
      'Hayır. 0. byte ilk dosyanın ilk byte’ıdır; çoğu zaman bir zlib başlığıdır. Arşiv alt bilgisinden tanınır: son 4 byte dosya uzunluğuna eşittir, ağaç boyutu dosyaya sığar ve ağacın ilk girdisinde yazdırılabilir bir ad, 0 ya da 1 bayrak ve ağaçtan önce biten veri vardır.',
    ),
  },
];
