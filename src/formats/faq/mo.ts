import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .mo file?', '.mo dosyası nedir?'),
    a: t(
      'A GNU gettext machine object: the compiled form of a .po translation file. msgfmt turns each msgid and msgstr pair into NUL-terminated strings with two lookup tables and a hash table, so a program can find the translation of a text at run time without parsing the PO text.',
      'GNU gettext makine nesnesi: bir .po çeviri dosyasının derlenmiş hâli. msgfmt her msgid ve msgstr çiftini iki arama tablosu ve bir hash tablosuyla NUL ile biten dizelere çevirir; böylece program bir metnin çevirisini PO metnini ayrıştırmadan çalışma anında bulur.',
    ),
  },
  {
    q: t('How do I recognise an MO file from its bytes?', 'Bir MO dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'The first four bytes are the number 0x950412DE in the byte order of the machine that wrote it: DE 12 04 95 for little-endian, 95 04 12 DE for big-endian. The revision that follows has a major number of 0 or 1, and the two table offsets point past the 28-byte header.',
      'İlk dört byte, dosyayı yazan makinenin byte sırasıyla 0x950412DE sayısıdır: little-endian için DE 12 04 95, big-endian için 95 04 12 DE. Ardından gelen revizyonun ana numarası 0 ya da 1’dir ve iki tablo ofseti 28 byte’lık başlığın ötesini gösterir.',
    ),
  },
  {
    q: t('How do I see the strings inside a .mo file?', '.mo dosyasındaki dizeleri nasıl görürüm?'),
    a: t(
      'Each table entry at the offsets in bytes 12 and 16 is a 32-bit length and a 32-bit offset; the string sits at that offset and ends in a NUL byte. The original table is sorted by msgid, and entry i of the translation table is the msgstr for entry i of the original table. msgunfmt turns the file back into PO text.',
      '12. ve 16. byte’lardaki ofsetlerde duran her tablo girdisi 32 bitlik bir uzunluk ve 32 bitlik bir ofsettir; dize o ofsette durur ve bir NUL byte’ıyla biter. Özgün tablo msgid’ye göre sıralıdır; çeviri tablosunun i. girdisi özgün tablonun i. girdisinin msgstr’sidir. msgunfmt dosyayı yeniden PO metnine çevirir.',
    ),
  },
  {
    q: t('Where are the charset and the plural rule stored?', 'Karakter kümesi ve çoğul kuralı nerede saklanır?'),
    a: t(
      'In the PO header: the translation of the empty msgid, usually the first entry because the empty string sorts first. It is text with one "Name: value" line per field, such as Content-Type: text/plain; charset=UTF-8 and Plural-Forms: nplurals=2; plural=(n != 1);.',
      'PO başlığında: boş msgid’nin çevirisi; boş dize en önce sıralandığı için genellikle ilk girdidir. Alan başına bir "Ad: değer" satırı olan metindir; Content-Type: text/plain; charset=UTF-8 ve Plural-Forms: nplurals=2; plural=(n != 1); gibi.',
    ),
  },
  {
    q: t('How are plural forms stored in an MO file?', 'Çoğul biçimler MO dosyasında nasıl saklanır?'),
    a: t(
      'As one string with NUL bytes inside. The original is the singular msgid, a NUL byte and the msgid_plural; the translation is every msgstr[n] in order, separated by NUL bytes. The length in the table covers all parts, and the Plural-Forms expression picks the index at run time.',
      'İçinde NUL byte’ları olan tek bir dize olarak. Özgün dize tekil msgid, bir NUL byte’ı ve msgid_plural’dır; çeviri ise sırayla NUL byte’larıyla ayrılmış her msgstr[n]’dir. Tablodaki uzunluk tüm parçaları kapsar ve Plural-Forms ifadesi çalışma anında dizini seçer.',
    ),
  },
  {
    q: t('What is the hash table in an MO file for?', 'MO dosyasındaki hash tablosu ne işe yarar?'),
    a: t(
      'It makes lookups constant time. The slot is the hashpjw hash of the msgid modulo the table size; a slot holds the string index plus 1, or 0 when empty, and collisions step by 1 + hash % (size − 2). The size is a prime; a size of 0 means no hash table, and readers binary-search the sorted original table instead.',
      'Aramayı sabit süreli yapar. Yuva, msgid’nin hashpjw değerinin tablo boyutuna göre modudur; yuva dize indeksi artı 1’i ya da boşsa 0’ı tutar ve çakışmalarda 1 + hash % (boyut − 2) adım atılır. Boyut bir asal sayıdır; 0 boyut hash tablosu olmadığı anlamına gelir ve okuyucular sıralı özgün tabloda ikili arama yapar.',
    ),
  },
];
