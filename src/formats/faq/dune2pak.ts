import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a Dune II PAK file?', 'Dune II PAK dosyası nedir?'),
    a: t(
      'It is the resource archive Westwood Studios used in Dune II (1992) and other DOS games of that time: a table of file offsets and names, then the stored files one after another. Nothing is compressed by the archive itself; graphics, sounds and texts inside it use their own formats, such as VOC sounds.',
      'Westwood Studios’un Dune II’de (1992) ve o dönemin başka DOS oyunlarında kullandığı kaynak arşividir: dosya ofsetleri ve adlarından oluşan bir tablo, ardından art arda saklanan dosyalar. Arşivin kendisi hiçbir şeyi sıkıştırmaz; içindeki grafikler, sesler ve metinler VOC sesleri gibi kendi biçimlerini kullanır.',
    ),
  },
  {
    q: t('How do I recognise a Dune II PAK file without a magic number?', 'Sihirli sayısı olmayan bir Dune II PAK dosyasını nasıl tanırım?'),
    a: t(
      'By arithmetic. The first 4 bytes are a little-endian offset that equals the length of the table, because the first file starts right after it. Each entry is that 4-byte offset and a NUL-terminated 8.3 name, the offsets go up, and the table ends with 00 00 00 00 exactly where the first file starts. In this sample the first offset is 0x30 and the terminator sits at 0x2C.',
      'Aritmetikle. İlk 4 byte little-endian bir ofsettir ve tablonun uzunluğuna eşittir, çünkü ilk dosya hemen ardından başlar. Her girdi bu 4 byte’lık ofset ve NUL ile biten 8.3 biçimli bir addır; ofsetler artar ve tablo tam ilk dosyanın başladığı yerde 00 00 00 00 ile biter. Bu örnekte ilk ofset 0x30’dur ve sonlandırıcı 0x2C’de durur.',
    ),
  },
  {
    q: t('Where is the size of each file stored in a PAK?', 'PAK içinde her dosyanın boyutu nerede saklanır?'),
    a: t(
      'Nowhere. A file runs from its offset to the next entry’s offset; the last file runs to the end of the archive. In the sample, TEST.VOC starts at 0x30 and README.TXT at 0x61, so TEST.VOC is 0x61 − 0x30 = 49 bytes.',
      'Hiçbir yerde. Bir dosya kendi ofsetinden sonraki girdinin ofsetine kadar sürer; son dosya arşivin sonuna kadar gider. Örnekte TEST.VOC 0x30’da, README.TXT 0x61’de başlar; bu yüzden TEST.VOC 0x61 − 0x30 = 49 byte’tır.',
    ),
  },
  {
    q: t('Why do some PAK tables end with the file size instead of zero?', 'Bazı PAK tabloları neden sıfır yerine dosya boyutuyla biter?'),
    a: t(
      'The oldest Westwood PAK layout, used by Eye of the Beholder (1991), writes a last offset equal to the archive size, so the last file’s size follows the same rule as the others; Dune II writes 0. This page accepts both. The "Table ended by the file size" preset ends its table with 0x46, its own length of 70 bytes.',
      'En eski Westwood PAK yerleşimi, Eye of the Beholder’da (1991) kullanılan, arşiv boyutuna eşit bir son ofset yazar; böylece son dosyanın boyutu da diğerleriyle aynı kurala uyar. Dune II ise 0 yazar. Bu sayfa ikisini de kabul eder. "Dosya boyutuyla biten tablo" ön ayarı tablosunu kendi uzunluğu olan 70 byte’ı, yani 0x46’yı yazarak bitirir.',
    ),
  },
  {
    q: t('Are PAK file names case-sensitive or longer than 12 characters?', 'PAK dosya adları büyük/küçük harfe duyarlı mı, 12 karakterden uzun olabilir mi?'),
    a: t(
      'No. The names are DOS 8.3 names, up to 8 characters, a dot and up to 3 more, written in capitals by the original tools and looked up without regard to case. There are no folders: the archive is a flat list.',
      'Hayır. Adlar DOS 8.3 adlarıdır: en fazla 8 karakter, bir nokta ve en fazla 3 karakter daha; özgün araçlar büyük harfle yazar ve büyük/küçük harf ayırmadan arar. Klasör yoktur: arşiv düz bir listedir.',
    ),
  },
];
