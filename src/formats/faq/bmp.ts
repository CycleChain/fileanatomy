import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a BMP file?', 'Bir BMP dosyası nasıl tanınır?'),
    a: t(
      'A BMP file starts with the two bytes "BM" (42 4D) at offset 0. At offset 14 the DIB header begins with its own size, which tells you the header version.',
      'BMP dosyası 0. ofsette iki byte’lık "BM" (42 4D) imzasıyla başlar. 14. ofsette DIB başlığı kendi boyutuyla başlar ve bu boyut başlık sürümünü gösterir.',
    ),
  },
  {
    q: t('What is the structure of a bitmap (BMP) file?', 'Bir bitmap (BMP) dosyasının yapısı nasıldır?'),
    a: t(
      'A BMP file has four parts in this order: a 14-byte BITMAPFILEHEADER, a DIB header, an optional colour table and the pixel array. With the common 40-byte BITMAPINFOHEADER, the DIB header fills offsets 14 to 53 and the colour table starts at offset 54. Three 4-byte bit masks follow a BITMAPINFOHEADER when the compression is BI_BITFIELDS. The pixel data offset (bfOffBits) at offset 10 says where the pixel array starts. In this site\'s 94-byte sample, a colour table of 4 entries fills offsets 54 to 69 and the pixels start at offset 70.',
      'BMP dosyası bu sırayla dört bölümden oluşur: 14 byte’lık BITMAPFILEHEADER, bir DIB başlığı, isteğe bağlı bir renk tablosu ve piksel dizisi. Yaygın 40 byte’lık BITMAPINFOHEADER ile DIB başlığı 14–53. ofsetleri kaplar ve renk tablosu 54. ofsette başlar. Sıkıştırma BI_BITFIELDS olduğunda BITMAPINFOHEADER’ın ardından 4’er byte’lık üç bit maskesi gelir. 10. ofsetteki piksel verisi ofseti (bfOffBits) piksel dizisinin nerede başladığını söyler. Bu sitenin 94 byte’lık örneğinde 4 girdilik bir renk tablosu 54–69. ofsetleri kaplar ve pikseller 70. ofsette başlar.',
    ),
  },
  {
    q: t('What byte order does BMP use, and why is the image upside down?', 'BMP hangi byte sırasını kullanır, görüntü neden ters durur?'),
    a: t(
      'All BMP integers are little-endian. A positive height means rows are stored bottom-up (last row first); a negative height means top-down. Each row is padded to a multiple of 4 bytes.',
      'BMP’deki tüm tamsayılar little-endian’dır. Pozitif yükseklik satırların aşağıdan yukarı (son satır önce) saklandığını, negatif yükseklik ise yukarıdan aşağı saklandığını gösterir. Her satır 4 byte’ın katına tamamlanır.',
    ),
  },
  {
    q: t('Which BMP header versions exist?', 'Hangi BMP başlık sürümleri var?'),
    a: t(
      'The DIB header size identifies the version; the common ones are 12 bytes for BITMAPCOREHEADER, 40 for BITMAPINFOHEADER, 52 and 56 for V2/V3, 108 for BITMAPV4HEADER and 124 for BITMAPV5HEADER. V4 adds masks, colour space and gamma; V5 adds rendering intent and an embedded or linked ICC profile.',
      'Sürümü DIB başlık boyutu belirler; yaygın olanlar BITMAPCOREHEADER için 12, BITMAPINFOHEADER için 40, V2/V3 için 52 ve 56, BITMAPV4HEADER için 108, BITMAPV5HEADER için 124 byte. V4 maskeleri, renk uzayını ve gamayı ekler; V5 ise görüntüleme amacı ile gömülü ya da bağlantılı ICC profilini ekler.',
    ),
  },
  {
    q: t('How big can a BMP file be?', 'Bir BMP dosyası en fazla ne kadar büyük olabilir?'),
    a: t(
      'The file size and pixel data offset are 32-bit unsigned fields, so a BMP is limited to just under 4 GiB (2^32 - 1 bytes). Width and height are signed 32-bit values in BITMAPINFOHEADER and later, but 16-bit in the old BITMAPCOREHEADER.',
      'Dosya boyutu ve piksel verisi ofseti 32 bitlik işaretsiz alanlardır; bu yüzden bir BMP 4 GiB’ın hemen altında (2^32 - 1 byte) kalmak zorundadır. Genişlik ve yükseklik BITMAPINFOHEADER ve sonrasında işaretli 32 bit, eski BITMAPCOREHEADER’da ise 16 bittir.',
    ),
  },
  {
    q: t('Does BMP have a checksum?', 'BMP dosyasında sağlama (checksum) var mı?'),
    a: t(
      'No. BMP has no checksum or CRC; the only consistency checks are the declared file size against the real size and whether the pixel data offset, colour table and row stride fit inside the file.',
      'Hayır. BMP’de sağlama ya da CRC yoktur; tek tutarlılık kontrolü, bildirilen dosya boyutunun gerçek boyutla tutması ve piksel verisi ofseti, renk tablosu ile satır adımının dosyaya sığıp sığmadığıdır.',
    ),
  },
  {
    q: t('How does BMP differ from PNG?', 'BMP’nin PNG’den farkı nedir?'),
    a: t(
      'BMP usually stores pixels uncompressed (BI_RGB) or with simple RLE, so files are large, while PNG always compresses with Deflate. PNG is big-endian and checks every chunk with CRC-32; BMP is little-endian and has no checksum.',
      'BMP pikselleri genellikle sıkıştırmadan (BI_RGB) ya da basit RLE ile saklar, bu yüzden dosyalar büyüktür; PNG ise her zaman Deflate ile sıkıştırır. PNG big-endian’dır ve her chunk’ı CRC-32 ile denetler; BMP little-endian’dır ve sağlama içermez.',
    ),
  },
  {
    q: t('What is BMP?', 'BMP nedir?'),
    a: t(
      'BMP is the Windows bitmap image format, a raster file that stores pixels row by row, usually without compression. It comes from Windows and OS/2, and it supports 1, 4, 8, 16, 24 and 32 bits per pixel. Images with 8 bits per pixel or fewer use a colour table (palette). 24-bit images store each pixel as three bytes in blue, green, red order. The compression field can select BI_RLE8 or BI_RLE4 run-length encoding, bit-field masks, or an embedded JPEG or PNG.',
      'BMP, Windows’un bitmap görüntü biçimidir; pikselleri satır satır, genellikle sıkıştırmadan saklayan bir raster dosyasıdır. Biçim Windows ve OS/2’den gelir; piksel başına 1, 4, 8, 16, 24 ve 32 bit desteklenir. Piksel başına 8 bit ve altındaki görüntüler bir renk tablosu (palet) kullanır. 24 bitlik görüntüler her pikseli mavi, yeşil, kırmızı sırasıyla üç byte olarak saklar. Sıkıştırma alanı BI_RLE8 ya da BI_RLE4 run-length kodlamasını, bit alanı maskelerini ya da gömülü bir JPEG veya PNG’yi seçebilir.',
    ),
  },
  {
    q: t('What is BITMAPFILEHEADER, the BMP file header?', 'BMP dosya başlığı BITMAPFILEHEADER nedir?'),
    a: t(
      'BITMAPFILEHEADER is the 14-byte header at the start of every BMP file, and it holds five little-endian fields. Offset 0 (2 bytes) is bfType, the signature 42 4D ("BM"). Offset 2 (4 bytes) is bfSize, the size of the whole file in bytes. Offsets 6 and 8 (2 bytes each) are bfReserved1 and bfReserved2, normally 0. Offset 10 (4 bytes) is bfOffBits, the offset of the pixel array from the start of the file. For example, 42 4D 5E 00 00 00 00 00 00 00 46 00 00 00 is a 94-byte file whose pixels start at offset 70.',
      'BITMAPFILEHEADER her BMP dosyasının ilk 14 byte’ıdır ve little-endian beş alan içerir. 0. ofset (2 byte) bfType, yani 42 4D ("BM") imzasıdır. 2. ofset (4 byte) bfSize, byte cinsinden dosyanın tamamının boyutudur. 6. ve 8. ofsetler (her biri 2 byte) bfReserved1 ve bfReserved2’dir ve normalde 0’dır. 10. ofset (4 byte) bfOffBits, piksel dizisinin dosya başından itibaren ofsetidir. Örneğin 42 4D 5E 00 00 00 00 00 00 00 46 00 00 00, pikselleri 70. ofsette başlayan 94 byte’lık bir dosyayı gösterir.',
    ),
  },
  {
    q: t('What fields are in BITMAPINFOHEADER?', 'BITMAPINFOHEADER’da hangi alanlar var?'),
    a: t(
      'BITMAPINFOHEADER is the 40-byte DIB header that follows the file header, at file offsets 14 to 53, with eleven little-endian fields. biSize (offset 14, 4 bytes) is 40. biWidth (18, 4 bytes) and biHeight (22, 4 bytes) are signed, and a negative height means the rows are stored top-down. biPlanes (26, 2 bytes) must be 1 and biBitCount (28, 2 bytes) is the number of bits per pixel. biCompression (30, 4 bytes) is 0 for BI_RGB, 1 BI_RLE8, 2 BI_RLE4, 3 BI_BITFIELDS, 4 BI_JPEG or 5 BI_PNG. biSizeImage (34, 4 bytes) is the pixel array size in bytes and may be 0 for BI_RGB. biXPelsPerMeter (38) and biYPelsPerMeter (42) give the resolution, and 2835 pixels per metre is about 72 dpi. biClrUsed (46) is the number of colour table entries, where 0 means the full 2^biBitCount entries for 1, 4 and 8 bits per pixel. biClrImportant (50) is the number of important colours, where 0 means all of them. This site\'s sample has width 5, height 3, 8 bits per pixel, BI_RGB, an image size of 24 and 4 colours used.',
      'BITMAPINFOHEADER, dosya başlığının ardından 14–53. dosya ofsetlerinde duran 40 byte’lık DIB başlığıdır ve little-endian on bir alan içerir. biSize (ofset 14, 4 byte) 40’tır. biWidth (18, 4 byte) ve biHeight (22, 4 byte) işaretlidir; negatif yükseklik satırların yukarıdan aşağı saklandığını gösterir. biPlanes (26, 2 byte) 1 olmak zorundadır, biBitCount (28, 2 byte) piksel başına bit sayısıdır. biCompression (30, 4 byte) BI_RGB için 0, BI_RLE8 için 1, BI_RLE4 için 2, BI_BITFIELDS için 3, BI_JPEG için 4, BI_PNG için 5’tir. biSizeImage (34, 4 byte) byte cinsinden piksel dizisi boyutudur ve BI_RGB için 0 olabilir. biXPelsPerMeter (38) ve biYPelsPerMeter (42) çözünürlüğü verir; metre başına 2835 piksel yaklaşık 72 dpi’dir. biClrUsed (46) renk tablosu girdi sayısıdır; 1, 4 ve 8 bitlik piksellerde 0, 2^biBitCount girdinin tamamı demektir. biClrImportant (50) önemli renklerin sayısıdır; 0 hepsi demektir. Bu sitenin örneğinde genişlik 5, yükseklik 3, piksel başına 8 bit, BI_RGB, 24 görüntü boyutu ve kullanılan 4 renk bulunur.',
    ),
  },
  {
    q: t('Where is the BMP file format specification?', 'BMP dosya formatı belirtimi nerede?'),
    a: t(
      'There is no single BMP specification document: Microsoft defines the format through the Windows GDI structures documented on Microsoft Learn and declared in wingdi.h. The file header is BITMAPFILEHEADER. The DIB header is one of BITMAPCOREHEADER, BITMAPINFOHEADER, BITMAPV4HEADER and BITMAPV5HEADER. Colour table entries are RGBQUAD (4 bytes), or RGBTRIPLE (3 bytes) after a BITMAPCOREHEADER. The Microsoft Learn pages on bitmap storage and bitmap compression describe the row order and the RLE codes.',
      'Tek bir BMP belirtim belgesi yoktur: Microsoft biçimi, Microsoft Learn’de belgelenen ve wingdi.h içinde bildirilen Windows GDI yapılarıyla tanımlar. Dosya başlığı BITMAPFILEHEADER’dır. DIB başlığı BITMAPCOREHEADER, BITMAPINFOHEADER, BITMAPV4HEADER ve BITMAPV5HEADER’dan biridir. Renk tablosu girdileri RGBQUAD (4 byte) ya da BITMAPCOREHEADER’dan sonra RGBTRIPLE’dır (3 byte). Microsoft Learn’deki bitmap depolama ve bitmap sıkıştırma sayfaları satır sırasını ve RLE kodlarını anlatır.',
    ),
  },
  {
    q: t('What is a DIB file, and which file extensions do bitmaps use?', 'DIB dosyası nedir, bitmap dosyaları hangi uzantıları kullanır?'),
    a: t(
      'A .dib file is a device-independent bitmap, and on disk it normally has the same layout as a .bmp file, starting with "BM". DIB is also the name of the in-memory form: a DIB header, an optional colour table and the pixel array, without the 14-byte BITMAPFILEHEADER. The Windows clipboard (CF_DIB) and the BMP images inside ICO files use this headerless form. Bitmap files use the extensions .bmp, .dib and .rle, where .rle is used for RLE-compressed bitmaps.',
      '.dib dosyası aygıttan bağımsız bir bitmap’tir (device-independent bitmap) ve diskte normalde .bmp dosyasıyla aynı yapıdadır, "BM" ile başlar. DIB aynı zamanda bellekteki biçimin adıdır: 14 byte’lık BITMAPFILEHEADER olmadan bir DIB başlığı, isteğe bağlı bir renk tablosu ve piksel dizisi. Windows panosu (CF_DIB) ve ICO dosyalarının içindeki BMP görüntüleri bu başlıksız biçimi kullanır. Bitmap dosyaları .bmp, .dib ve .rle uzantılarını kullanır; .rle, RLE ile sıkıştırılmış bitmap’ler için kullanılır.',
    ),
  },
  {
    q: t('How is BMP pixel data laid out?', 'BMP piksel verisi nasıl yerleşir?'),
    a: t(
      'The pixel array starts at bfOffBits and stores one row after another, each padded to a multiple of 4 bytes. The row size in bytes is floor((bits per pixel x width + 31) / 32) x 4. A 5-pixel-wide 8-bit image therefore uses 8 bytes per row: 5 palette indexes and 3 padding bytes. The pixel array size is the row size times the absolute height, so a 5 x 3 8-bit image has 24 bytes of pixels. In an 8-bit image each byte is an index into the colour table. Each colour table entry is 4 bytes (blue, green, red, reserved), or 3 bytes with the old BITMAPCOREHEADER.',
      'Piksel dizisi bfOffBits ofsetinde başlar ve satırları art arda saklar; her satır 4 byte’ın katına tamamlanır. Bir satırın byte cinsinden boyutu floor((piksel başına bit x genişlik + 31) / 32) x 4 formülüyle bulunur. Bu yüzden 5 piksel genişliğindeki 8 bitlik bir görüntü satır başına 8 byte kullanır: 5 palet indeksi ve 3 dolgu byte’ı. Piksel dizisinin boyutu, satır boyutu ile yüksekliğin mutlak değerinin çarpımıdır; 5 x 3 boyutlu 8 bitlik bir görüntüde pikseller 24 byte tutar. 8 bitlik bir görüntüde her byte renk tablosunda bir indekstir. Her renk tablosu girdisi 4 byte’tır (mavi, yeşil, kırmızı, ayrılmış); eski BITMAPCOREHEADER’da ise 3 byte’tır.',
    ),
  },
  {
    q: t('Can I inspect a BMP file on this site?', 'Bir BMP dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see the file header, DIB header, masks, colour table entries and pixel array mapped to their bytes, with the declared size checked against the file. The file is parsed in your browser and never leaves it; RLE, JPEG and PNG compressed pixel data is shown but not decoded.',
      'Evet: dosyayı burada açtığınızda dosya başlığı, DIB başlığı, maskeler, renk tablosu girdileri ve piksel dizisi byte’larıyla eşleştirilir, bildirilen boyut da dosyayla karşılaştırılır. Dosya tarayıcınızda çözümlenir ve tarayıcıdan hiç çıkmaz; RLE, JPEG ve PNG ile sıkıştırılmış piksel verisi gösterilir ama çözülmez.',
    ),
  },
];
