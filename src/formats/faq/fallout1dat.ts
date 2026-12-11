import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a Fallout 1 DAT file?', 'Bir Fallout 1 DAT dosyasını nasıl tanırım?'),
    a: t(
      'It has no magic number. The file starts with four big-endian 32-bit values: the directory count, an unknown value (usually 0x0A), an unknown value that is 0, and a timestamp. Right after them come the directory names, each a length byte and that many characters, starting with "." for the root. The first directory block then holds a file count and a field that is 16 in known archives.',
      'Sihirli sayısı yoktur. Dosya dört big-endian 32 bitlik değerle başlar: dizin sayısı, bilinmeyen bir değer (genellikle 0x0A), 0 olan bilinmeyen bir değer ve bir zaman damgası. Hemen ardından her biri bir uzunluk byte’ı ve o kadar karakterden oluşan dizin adları gelir; ilki kök için "."dır. Sonra gelen ilk dizin bloğu bir dosya sayısı ve bilinen arşivlerde 16 olan bir alan taşır.',
    ),
  },
  {
    q: t('How is Fallout 1 DAT different from Fallout 2 DAT?', 'Fallout 1 DAT ile Fallout 2 DAT arasındaki fark nedir?'),
    a: t(
      'They are unrelated formats with the same extension. Fallout 1 DAT is big-endian, puts its directory tree at the start, groups files by directory and uses LZSS compression. Fallout 2 DAT is little-endian, keeps a flat file list near the end of the file, and compresses with zlib.',
      'Aynı uzantıyı taşıyan ilgisiz iki formattır. Fallout 1 DAT big-endian’dır, dizin ağacını başa koyar, dosyaları dizinlere göre gruplar ve LZSS sıkıştırması kullanır. Fallout 2 DAT little-endian’dır, düz dosya listesini dosyanın sonuna yakın tutar ve zlib ile sıkıştırır.',
    ),
  },
  {
    q: t('What do the attribute values 0x20 and 0x40 mean?', '0x20 ve 0x40 öznitelik değerleri ne anlama gelir?'),
    a: t(
      'The storage mode sits in bits 4-7 of each file entry’s attributes. 0x20 means the file is stored as is, so its original size is also its stored size and the packed size is 0. 0x40 means the file is stored as LZSS blocks, and the packed size gives the stored length. 0x10, or a zero word, means one LZSS stream without block headers.',
      'Saklama kipi her dosya girdisindeki özniteliklerin 4-7. bitlerindedir. 0x20 dosyanın olduğu gibi saklandığını söyler; özgün boyutu aynı zamanda saklanan boyutudur ve paketli boyut 0’dır. 0x40 dosyanın LZSS blokları olarak saklandığını söyler; saklanan uzunluğu paketli boyut verir. 0x10 ya da sıfır sözcük, blok başlıkları olmayan tek bir LZSS akışı demektir.',
    ),
  },
  {
    q: t('How does Fallout 1 LZSS decompression work?', 'Fallout 1 LZSS açma nasıl çalışır?'),
    a: t(
      'A compressed file is a series of blocks, each led by a big-endian 16-bit word. Its low 15 bits give the bytes that follow; bit 15 set means they are raw, clear means they are an LZSS stream. LZSS uses a 4096-byte ring filled with spaces and starts writing at 0xFEE. Each flag byte is read low bit first: a set bit copies one literal byte, a clear bit reads two bytes lo, hi with offset lo | (hi & 0xF0) << 4 and length (hi & 0x0F) + 3.',
      'Sıkıştırılmış dosya, her biri big-endian 16 bitlik bir sözcükle başlayan bloklardan oluşur. Sözcüğün alt 15 biti ardından gelen byte sayısını verir; bit 15 açıksa bunlar ham, kapalıysa bir LZSS akışıdır. LZSS boşlukla dolu 4096 byte’lık bir halka kullanır ve yazmaya 0xFEE’den başlar. Her bayrak byte’ı alt bitten başlayarak okunur: açık bit bir düz byte kopyalar, kapalı bit lo, hi olarak iki byte okur; ofset lo | (hi & 0xF0) << 4, uzunluk (hi & 0x0F) + 3’tür.',
    ),
  },
  {
    q: t('Where does a file’s data start in a Fallout 1 DAT?', 'Fallout 1 DAT içinde bir dosyanın verisi nerede başlar?'),
    a: t(
      'The offset in the file entry is absolute, counted from the first byte of the archive. In the sample, README.TXT has offset 0x86, right after the directory blocks, and is 29 plain bytes long; the two files of the TEXT directory follow it at 0xA3 and 0xAF.',
      'Dosya girdisindeki ofset mutlaktır ve arşivin ilk byte’ından sayılır. Örnekte README.TXT’nin ofseti dizin bloklarının hemen ardındaki 0x86’dır ve 29 düz byte uzunluğundadır; TEXT dizininin iki dosyası onu 0xA3 ve 0xAF’de izler.',
    ),
  },
];
