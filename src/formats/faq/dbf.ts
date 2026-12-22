import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a DBF file from its bytes?', 'Bir DBF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'DBF has no magic number. The first byte is a version such as 0x03 (dBASE III), 0x83 (dBASE III with memo), 0x8B (dBASE IV with memo) or 0x30 (Visual FoxPro), and bytes 1-3 are the last update date: year, month and day, with the year stored either minus 1900 or as its last two digits. The header must add up: the header length at byte 8 is 32 + 32 per column + 1 (plus 263 in Visual FoxPro), the column descriptors end with 0x0D, and the record length at byte 10 is 1 + the lengths of all columns.',
      'DBF’nin sihirli sayısı yoktur. İlk byte 0x03 (dBASE III), 0x83 (memolu dBASE III), 0x8B (memolu dBASE IV) ya da 0x30 (Visual FoxPro) gibi bir sürümdür; 1-3. byte’lar son güncelleme tarihidir: yıl, ay ve gün; yıl ya 1900 eksiğiyle ya da son iki hanesiyle yazılır. Başlık tutarlı olmalıdır: 8. byte’taki başlık uzunluğu 32 + sütun başına 32 + 1’dir (Visual FoxPro’da ayrıca 263), sütunların sonunda 0x0D durur ve 10. byte’taki kayıt uzunluğu 1 + tüm sütun uzunluklarıdır.',
    ),
  },
  {
    q: t('How are deleted records stored in a DBF file?', 'DBF dosyasında silinmiş kayıtlar nasıl saklanır?'),
    a: t(
      'Every record starts with one byte: a space (0x20) for a live record, an asterisk (0x2A) for a deleted one. Deleting only flips that byte, so the data stays in the file and can be recovered until the table is packed, which rewrites it without the deleted records. The sample’s second record, Nibble, is marked this way.',
      'Her kayıt tek bir byte ile başlar: canlı kayıt için boşluk (0x20), silinmiş kayıt için yıldız (0x2A). Silmek yalnızca bu byte’ı değiştirir; veri dosyada kalır ve tablo sıkıştırılıp silinmiş kayıtlar atılarak yeniden yazılana kadar geri alınabilir. Örnekteki ikinci kayıt, Nibble, bu şekilde işaretlidir.',
    ),
  },
  {
    q: t('How are numbers and dates stored in a DBF record?', 'DBF kaydında sayılar ve tarihler nasıl saklanır?'),
    a: t(
      'In dBASE tables as ASCII text of fixed width: an N column of length 5 holds "   42", right-aligned with spaces, and a D column holds 8 digits YYYYMMDD such as "20261211". A logical L column is one letter: T or Y for true, F or N for false, ? when not set. Visual FoxPro adds binary types: I is a 32-bit little-endian integer, Y a 64-bit currency value scaled by 10 000, and T a Julian day number plus milliseconds. In its V (varchar) columns the last byte can hold the real length of the text; a bit in the hidden _NullFlags column says when.',
      'dBASE tablolarında sabit genişlikli ASCII metin olarak: 5 uzunluğundaki bir N sütunu boşluklarla sağa yaslanmış "   42" tutar, D sütunu ise "20261211" gibi YYYYMMDD biçiminde 8 rakam tutar. Mantıksal L sütunu tek harftir: doğru için T ya da Y, yanlış için F ya da N, ayarlanmamışsa ?. Visual FoxPro ikili türler ekler: I 32 bitlik little-endian tamsayı, Y 10 000 ile ölçeklenmiş 64 bitlik para birimi değeri, T ise Jülyen gün numarası artı milisaniyedir. V (varchar) sütunlarında son byte metnin gerçek uzunluğunu tutabilir; bunu gizli _NullFlags sütunundaki bir bit söyler.',
    ),
  },
  {
    q: t('Where is the text of a memo field kept?', 'Memo alanının metni nerede tutulur?'),
    a: t(
      'Not in the .dbf. An M column holds only a block number, ten ASCII digits in dBASE or a 4-byte integer in Visual FoxPro, that points into a separate memo file: .dbt for dBASE, .fpt for FoxPro. Bit 7 of the version byte (0x83, 0x8B) says such a file goes with the table; without it the memo text is lost.',
      '.dbf içinde değil. M sütunu yalnızca bir blok numarası tutar; dBASE’de on ASCII rakam, Visual FoxPro’da 4 byte’lık tamsayı. Bu numara ayrı bir memo dosyasını gösterir: dBASE için .dbt, FoxPro için .fpt. Sürüm byte’ının 7. biti (0x83, 0x8B) böyle bir dosyanın tabloyla birlikte geldiğini söyler; o dosya olmadan memo metni kaybolur.',
    ),
  },
  {
    q: t('Which code page is a DBF file written in?', 'DBF dosyası hangi kod sayfasıyla yazılır?'),
    a: t(
      'Byte 29, the language driver ID, names it: 0x01 is DOS code page 437, 0x03 Windows 1252, 0x57 the current ANSI code page (this site assumes 1252), 0x6B Turkish DOS 857 and 0xCA Turkish Windows 1254. When it is 0, as in many dBASE III files, the reader has to guess, and shapefiles often carry the code page in a separate .cpg file instead. This site then reads text outside ASCII as UTF-8 when it is valid UTF-8, else as Windows-1252, and says so.',
      '29. byte, dil sürücüsü kimliği, bunu söyler: 0x01 DOS kod sayfası 437, 0x03 Windows 1252, 0x57 geçerli ANSI kod sayfası (bu site 1252 varsayar), 0x6B Türkçe DOS 857, 0xCA ise Türkçe Windows 1254’tür. Birçok dBASE III dosyasında olduğu gibi 0 ise okuyucu tahmin etmek zorundadır; shapefile’lar kod sayfasını çoğu zaman ayrı bir .cpg dosyasında taşır. Bu site o durumda ASCII dışındaki metni, geçerli UTF-8 ise UTF-8, değilse Windows-1252 olarak okur ve bunu belirtir.',
    ),
  },
];
