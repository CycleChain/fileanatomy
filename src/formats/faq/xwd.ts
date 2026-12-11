import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an XWD file?', 'XWD dosyası nedir?'),
    a: t(
      'An X Window Dump: a screenshot of one X11 window or the whole screen, written by the xwd program and shown again by xwud. It is an uncompressed image: a 100-byte header, the window name, the colour map, then the pixels exactly as the X server held them.',
      'X Window Dump: xwd programının yazdığı ve xwud ile yeniden gösterilen, tek bir X11 penceresinin ya da tüm ekranın görüntüsü. Sıkıştırmasız bir görüntüdür: 100 byte’lık başlık, pencere adı, palet, ardından X sunucusunun tuttuğu hâliyle pikseller.',
    ),
  },
  {
    q: t('How do I recognise an XWD file from its bytes?', 'Bir XWD dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'There is no magic text. The first 4 bytes are the header size (100 plus the window name, so 00 00 00 71 in the sample) and the next 4 are the version, 00 00 00 07 for X11 dumps. The rest of the header must make sense: a pixmap format of 0, 1 or 2, a visual class from 0 to 5 and a non-zero width and height.',
      'Sihirli metin yoktur. İlk 4 byte başlık boyutudur (100 artı pencere adı; örnekte 00 00 00 71), sonraki 4 byte sürümdür ve X11 dökümlerinde 00 00 00 07’dir. Başlığın geri kalanı da tutarlı olmalıdır: 0, 1 ya da 2 olan pixmap biçimi, 0-5 arası görsel sınıfı, sıfır olmayan genişlik ve yükseklik.',
    ),
  },
  {
    q: t('Where do the pixels start in an XWD file?', 'XWD dosyasında pikseller nerede başlar?'),
    a: t(
      'At header size + number of colours × 12. The header size field already includes the zero-terminated window name, and each colour map entry is 12 bytes. In the sample that is 113 + 4 × 12 = 161, and the pixel data runs for bytes per line × height = 8 × 4 = 32 bytes.',
      'Başlık boyutu + renk sayısı × 12 konumunda. Başlık boyutu alanı sıfırla biten pencere adını zaten içerir ve her palet girdisi 12 byte’tır. Örnekte bu 113 + 4 × 12 = 161’dir ve piksel verisi satır başına byte × yükseklik = 8 × 4 = 32 byte sürer.',
    ),
  },
  {
    q: t('Is XWD big-endian or little-endian?', 'XWD big-endian mı little-endian mı?'),
    a: t(
      'Both. The header and the colour map entries are written big-endian on every machine. The pixel data keeps the byte order of the X server that made the dump, given by the byte order field: 0 is LSBFirst (little-endian), 1 is MSBFirst (big-endian).',
      'İkisi de. Başlık ve palet girdileri her makinede big-endian yazılır. Piksel verisi ise dökümü yapan X sunucusunun byte sırasını korur; bunu byte sırası alanı verir: 0 LSBFirst (little-endian), 1 MSBFirst (big-endian).',
    ),
  },
  {
    q: t('What is the difference between ZPixmap, XYPixmap and XYBitmap?', 'ZPixmap, XYPixmap ve XYBitmap arasındaki fark nedir?'),
    a: t(
      'ZPixmap (2) stores whole pixels, scan line after scan line, which is what xwd writes by default. XYPixmap (1) stores one bit plane per depth bit, most significant first, each plane a full image of bytes per line × height. XYBitmap (0) is a single plane for 1-bit images.',
      'ZPixmap (2) tam pikselleri tarama satırı ardına tarama satırı saklar; xwd varsayılan olarak bunu yazar. XYPixmap (1) her derinlik biti için bir bit düzlemi saklar, en anlamlısı önce; her düzlem satır başına byte × yükseklik boyutunda tam bir görüntüdür. XYBitmap (0) 1 bitlik görüntüler için tek düzlemdir.',
    ),
  },
  {
    q: t('What does each XWD colour map entry hold?', 'Her XWD palet girdisinde ne var?'),
    a: t(
      '12 bytes: the 32-bit pixel value, red, green and blue as 16-bit intensities from 0 to 65535, a flags byte whose bits 0, 1 and 2 (DoRed, DoGreen, DoBlue) say which channels are set, and one padding byte. The number of colours field says how many entries are stored.',
      '12 byte: 32 bitlik piksel değeri, 0-65535 arası 16 bitlik yoğunluklar olarak kırmızı, yeşil ve mavi, 0, 1 ve 2. bitleri (DoRed, DoGreen, DoBlue) hangi kanalların ayarlandığını söyleyen bir bayrak byte’ı ve bir dolgu byte’ı. Kaç girdi saklandığını renk sayısı alanı verir.',
    ),
  },
];
