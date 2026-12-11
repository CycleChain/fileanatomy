import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is inside a Heroes of Might and Magic II .AGG file?', 'Heroes of Might and Magic II .AGG dosyasının içinde ne var?'),
    a: t(
      'An AGG file is a plain resource archive. It starts with a 16-bit little-endian file count, then one 12-byte entry per file (name hash, offset, size), then the files themselves stored back to back without compression. The file names sit at the very end, 15 bytes each, in the same order as the entries.',
      'AGG dosyası düz bir kaynak arşividir. 16 bitlik little-endian bir dosya sayısıyla başlar, ardından dosya başına 12 byte’lık bir girdi (ad özeti, ofset, boyut) ve sıkıştırmasız olarak art arda saklanan dosyaların kendisi gelir. Dosya adları en sonda, her biri 15 byte ve girdilerle aynı sıradadır.',
    ),
  },
  {
    q: t('How do I recognise an AGG file when it has no magic number?', 'Sihirli sayısı olmayan bir AGG dosyasını nasıl tanırım?'),
    a: t(
      'Check that the layout agrees with itself: the count times 12 bytes of table plus the count times 15 bytes of names fit in the file, every offset and size points between the table and the name block in ascending order, the names are printable 8.3 names ended by a zero byte, and the first entry\'s hash equals the hash of the first name.',
      'Yerleşimin kendi içinde tutarlı olduğunu denetleyin: sayının 12 byte katı tablo ile sayının 15 byte katı ad dosyaya sığmalı, her ofset ve boyut artan sırayla tablo ile ad bloğu arasını göstermeli, adlar sıfır byte ile biten yazdırılabilir 8.3 adları olmalı ve ilk girdinin özeti ilk adın özetine eşit olmalıdır.',
    ),
  },
  {
    q: t('How is the AGG file name hash computed?', 'AGG dosya adı özeti nasıl hesaplanır?'),
    a: t(
      'The name is read from its last character to its first and each character is upper-cased. For each one the 32-bit hash is rotated left by 5 bits, the character is added to a running sum, and the sum plus the character is added to the hash. README.TXT gives 0x9266B958, the first entry of this page\'s sample.',
      'Ad son karakterinden ilkine doğru okunur ve her karakter büyük harfe çevrilir. Her karakter için 32 bitlik özet 5 bit sola döndürülür, karakter birikimli bir toplama eklenir ve toplam ile karakter özete eklenir. Bu sayfadaki örneğin ilk girdisi README.TXT için sonuç 0x9266B958’dir.',
    ),
  },
  {
    q: t('Are files in an AGG archive compressed?', 'AGG arşivindeki dosyalar sıkıştırılmış mıdır?'),
    a: t(
      'No. Each file\'s bytes are stored as they are, from its offset for its size. The resources inside (sprites, tiles, palettes, sounds) have their own formats, some of them run-length encoded, but the archive adds no compression or per-file header.',
      'Hayır. Her dosyanın byte’ları ofsetinden başlayıp boyutu kadar olduğu gibi saklanır. İçerideki kaynakların (sprite’lar, karolar, paletler, sesler) kendi formatları vardır ve bazıları run-length kodludur, ama arşiv sıkıştırma ya da dosya başına başlık eklemez.',
    ),
  },
  {
    q: t('Is the first Heroes of Might and Magic AGG the same format?', 'İlk Heroes of Might and Magic’in AGG dosyası aynı format mı?'),
    a: t(
      'No. HEROES.AGG from the first game uses 14-byte table entries, with a 16-bit field and the size stored twice instead of an offset, so this page maps only the Heroes II layout with 12-byte entries and 15-byte names.',
      'Hayır. İlk oyunun HEROES.AGG dosyası 14 byte’lık tablo girdileri kullanır ve ofset yerine 16 bitlik bir alan ile iki kez yazılmış boyut taşır; bu yüzden bu sayfa yalnızca 12 byte’lık girdili ve 15 byte’lık adlı Heroes II yerleşimini eşler.',
    ),
  },
];
