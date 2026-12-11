import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('Is a Heroes of Might and Magic II .BMP file a Windows bitmap?', 'Heroes of Might and Magic II .BMP dosyası bir Windows bitmap’i mi?'),
    a: t(
      'No. It only shares the extension. A Windows bitmap starts with the two letters "BM" and a 14-byte file header; the Heroes II file starts with the bytes 21 00 and has a 6-byte header with no palette, no compression field and no row padding. Image viewers that expect "BM" reject it.',
      'Hayır, yalnızca uzantısı aynıdır. Windows bitmap’i "BM" harfleriyle ve 14 byte’lık dosya başlığıyla başlar; Heroes II dosyası 21 00 byte’larıyla başlar ve paleti, sıkıştırma alanı ve satır dolgusu olmayan 6 byte’lık bir başlığı vardır. "BM" bekleyen görüntüleyiciler onu reddeder.',
    ),
  },
  {
    q: t('What is in the 6-byte header?', '6 byte’lık başlıkta ne var?'),
    a: t(
      'Three little-endian 16-bit values: the magic, stored as the bytes 21 00, the width in pixels and the height in pixels. The sample stores 21 00 08 00 04 00, an 8 × 4 image. Nothing else follows the header but the pixels.',
      'Üç little-endian 16 bitlik değer: 21 00 byte’ları olarak saklanan sihirli sayı, piksel cinsinden genişlik ve piksel cinsinden yükseklik. Örnek dosya 21 00 08 00 04 00 saklar: 8 × 4 bir görüntü. Başlıktan sonra piksellerden başka bir şey gelmez.',
    ),
  },
  {
    q: t('How big is a Heroes II BMP file?', 'Bir Heroes II BMP dosyası ne kadar büyüktür?'),
    a: t(
      'Exactly 6 + width × height bytes, because each pixel is one byte and rows have no padding. The 8 × 4 sample is 38 bytes and the 3 × 7 preset is 27 bytes. File Anatomy only recognises the format when the size matches this rule, since two zero-padded bytes are too weak a signature on their own.',
      'Tam olarak 6 + genişlik × yükseklik byte’tır; çünkü her piksel bir byte’tır ve satırlarda dolgu yoktur. 8 × 4 örnek 38 byte, 3 × 7 hazır ayar 27 byte’tır. File Anatomy formatı yalnızca boyut bu kurala uyduğunda tanır; tek başına iki byte’lık imza çok zayıftır.',
    ),
  },
  {
    q: t('Where are the colours stored?', 'Renkler nerede saklanır?'),
    a: t(
      'Not in the file. The images in HEROES2.AGG that use this layout are the black-and-white cursors, and the fheroes2 engine reads their pixel bytes as codes: 1 is drawn white (index 11 of the game palette, KB.PAL), 2 in the palette colour named by the first header byte, and every other value is left transparent.',
      'Dosyada değil. HEROES2.AGG içinde bu düzeni kullanan görüntüler siyah beyaz imleçlerdir; fheroes2 motoru piksel byte’larını kod olarak okur: 1 beyaz (oyun paleti KB.PAL’ın 11. dizini), 2 başlığın ilk byte’ının belirttiği palet renginde çizilir, diğer her değer saydam bırakılır.',
    ),
  },
  {
    q: t('In what order are the pixels stored?', 'Pikseller hangi sırayla saklanır?'),
    a: t(
      'Row by row from the top, left to right within each row, with no compression. Byte 6 is the top-left pixel and the last byte of the file is the bottom-right one.',
      'Sıkıştırma olmadan, en üst satırdan başlayarak satır satır ve her satırda soldan sağa. 6. byte sol üst piksel, dosyanın son byte’ı sağ alt pikseldir.',
    ),
  },
];
