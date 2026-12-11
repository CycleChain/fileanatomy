import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a DCX file?', 'DCX dosyası nedir?'),
    a: t(
      'DCX is the multi-page form of ZSoft PCX, used above all for fax software and scanned documents. It is a small table of page offsets followed by complete PCX images, one per page. Nothing in a page changes: cut a page out at its offset and it opens as an ordinary .pcx file.',
      'DCX, ZSoft PCX’in çok sayfalı biçimidir; en çok faks yazılımlarında ve taranmış belgelerde kullanılır. Küçük bir sayfa ofseti tablosunun ardından her sayfa için eksiksiz bir PCX görüntüsü gelir. Sayfanın içinde hiçbir şey değişmez: bir sayfayı ofsetinden kesip alırsanız sıradan bir .pcx dosyası olarak açılır.',
    ),
  },
  {
    q: t('How do I recognise a DCX file from its bytes?', 'Bir DCX dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with B1 68 DE 3A, the number 0x3ADE68B1 stored little-endian. The next 4 bytes are the offset of the first page, and the byte at that offset is 0x0A, the manufacturer byte every PCX header starts with. A plain PCX file starts with 0x0A itself.',
      'B1 68 DE 3A ile başlar; bu, little-endian saklanan 0x3ADE68B1 sayısıdır. Sonraki 4 byte ilk sayfanın ofsetidir ve o ofsetteki byte, her PCX başlığının başladığı üretici byte’ı 0x0A’dır. Düz bir PCX dosyası doğrudan 0x0A ile başlar.',
    ),
  },
  {
    q: t('How many pages can a DCX file hold?', 'Bir DCX dosyası kaç sayfa tutabilir?'),
    a: t(
      'At most 1023. The page table has 1024 slots of 4 bytes, and a zero offset ends the list, so one slot is always the terminator. Many writers reserve all 1024 slots, which is why the first page often starts at byte 4100 (0x1004), as in this sample; others write only the used slots and the zero.',
      'En fazla 1023. Sayfa tablosunda 4 byte’lık 1024 yuva vardır ve sıfır bir ofset listeyi bitirir; bu yüzden bir yuva her zaman sonlandırıcıdır. Çoğu yazıcı 1024 yuvanın hepsini ayırır; bu örnekte olduğu gibi ilk sayfanın çoğu zaman 4100. byte’ta (0x1004) başlamasının nedeni budur. Diğerleri yalnızca kullanılan yuvaları ve sıfırı yazar.',
    ),
  },
  {
    q: t('Does a DCX file store the size of each page?', 'DCX dosyası her sayfanın boyutunu saklar mı?'),
    a: t(
      'No. The table holds only start offsets. A page runs from its offset to the next page’s offset, and the last page runs to the end of the file. Its width and height come from its own PCX header: Xmax − Xmin + 1 by Ymax − Ymin + 1.',
      'Hayır. Tablo yalnızca başlangıç ofsetlerini tutar. Bir sayfa kendi ofsetinden sonraki sayfanın ofsetine kadar sürer; son sayfa dosyanın sonuna kadar gider. Genişliği ve yüksekliği kendi PCX başlığından gelir: Xmax − Xmin + 1’e Ymax − Ymin + 1.',
    ),
  },
  {
    q: t('Can the pages be stored in a different order than they are shown?', 'Sayfalar gösterildiklerinden farklı bir sırayla saklanabilir mi?'),
    a: t(
      'Yes. The order of the offsets in the table is the page order; where the pages sit in the file does not matter. The "Pages out of table order" preset stores page 2 first, at 0x10, and page 1 after it, at 0x9C.',
      'Evet. Sayfa sırası tablodaki ofsetlerin sırasıdır; sayfaların dosyada nerede durduğu önemli değildir. "Tablo sırası dışında sayfalar" ön ayarı 2. sayfayı önce, 0x10’da, 1. sayfayı ondan sonra, 0x9C’de saklar.',
    ),
  },
];
