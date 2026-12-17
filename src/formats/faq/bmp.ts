import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a BMP file?', 'Bir BMP dosyası nasıl tanınır?'),
    a: t(
      'A BMP file starts with the two bytes "BM" (42 4D) at offset 0. At offset 14 the DIB header begins with its own size, which tells you the header version.',
      'BMP dosyası 0. ofsette iki byte\'lık "BM" (42 4D) imzasıyla başlar. 14. ofsette DIB başlığı kendi boyutuyla başlar ve bu boyut başlık sürümünü gösterir.',
    ),
  },
  {
    q: t('What is the structure of a BMP file?', 'BMP dosyasının yapısı nasıldır?'),
    a: t(
      'A 14-byte BITMAPFILEHEADER (signature, file size, two reserved words, pixel data offset) is followed by a DIB header, optional bit masks, an optional colour table and the pixel array. The pixel data offset at offset 10 says where the pixels start.',
      '14 byte\'lık BITMAPFILEHEADER\'ı (imza, dosya boyutu, iki ayrılmış word, piksel verisi ofseti) bir DIB başlığı, isteğe bağlı bit maskeleri, isteğe bağlı renk tablosu ve piksel dizisi izler. 10. ofsetteki piksel verisi ofseti piksellerin nereden başladığını söyler.',
    ),
  },
  {
    q: t('What byte order does BMP use, and why is the image upside down?', 'BMP hangi byte sırasını kullanır, görüntü neden ters durur?'),
    a: t(
      'All BMP integers are little-endian. A positive height means rows are stored bottom-up (last row first); a negative height means top-down. Each row is padded to a multiple of 4 bytes.',
      'BMP\'deki tüm tamsayılar little-endian\'dır. Pozitif yükseklik satırların aşağıdan yukarı (son satır önce) saklandığını, negatif yükseklik ise yukarıdan aşağı saklandığını gösterir. Her satır 4 byte\'ın katına tamamlanır.',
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
      'Dosya boyutu ve piksel verisi ofseti 32 bitlik işaretsiz alanlardır; bu yüzden bir BMP 4 GiB\'ın hemen altında (2^32 - 1 byte) kalmak zorundadır. Genişlik ve yükseklik BITMAPINFOHEADER ve sonrasında işaretli 32 bit, eski BITMAPCOREHEADER\'da ise 16 bittir.',
    ),
  },
  {
    q: t('Does BMP have a checksum?', 'BMP dosyasında sağlama (checksum) var mı?'),
    a: t(
      'No. BMP has no checksum or CRC; the only consistency checks are the declared file size against the real size and whether the pixel data offset, colour table and row stride fit inside the file.',
      'Hayır. BMP\'de sağlama ya da CRC yoktur; tek tutarlılık kontrolü, bildirilen dosya boyutunun gerçek boyutla tutması ve piksel verisi ofseti, renk tablosu ile satır adımının dosyaya sığıp sığmadığıdır.',
    ),
  },
  {
    q: t('How does BMP differ from PNG?', 'BMP\'nin PNG\'den farkı nedir?'),
    a: t(
      'BMP usually stores pixels uncompressed (BI_RGB) or with simple RLE, so files are large, while PNG always compresses with Deflate. PNG is big-endian and checks every chunk with CRC-32; BMP is little-endian and has no checksum.',
      'BMP pikselleri genellikle sıkıştırmadan (BI_RGB) ya da basit RLE ile saklar, bu yüzden dosyalar büyüktür; PNG ise her zaman Deflate ile sıkıştırır. PNG big-endian\'dır ve her chunk\'ı CRC-32 ile denetler; BMP little-endian\'dır ve sağlama içermez.',
    ),
  },
  {
    q: t('What is BMP?', 'BMP nedir?'),
    a: t(
      'BMP is the Windows bitmap image format, a raster file that stores pixels row by row, usually without compression. It comes from Windows and OS/2, and it supports 1, 4, 8, 16, 24 and 32 bits per pixel. Images with 8 bits per pixel or fewer use a colour table (palette). 24-bit images store each pixel as three bytes in blue, green, red order. The compression field can select BI_RLE8 or BI_RLE4 run-length encoding, bit-field masks, or an embedded JPEG or PNG.',
      'BMP, Windows\'un bitmap görüntü biçimidir; pikselleri satır satır, genellikle sıkıştırmadan saklayan bir raster dosyasıdır. Biçim Windows ve OS/2\'den gelir; piksel başına 1, 4, 8, 16, 24 ve 32 bit desteklenir. Piksel başına 8 bit ve altındaki görüntüler bir renk tablosu (palet) kullanır. 24 bitlik görüntüler her pikseli mavi, yeşil, kırmızı sırasıyla üç byte olarak saklar. Sıkıştırma alanı BI_RLE8 ya da BI_RLE4 run-length kodlamasını, bit alanı maskelerini ya da gömülü bir JPEG veya PNG\'yi seçebilir.',
    ),
  },
  {
    q: t('What fields are in the BMP file header (BITMAPFILEHEADER)?', 'BMP dosya başlığında (BITMAPFILEHEADER) hangi alanlar var?'),
    a: t(
      'BITMAPFILEHEADER is the first 14 bytes of every BMP file and holds five little-endian fields. Offset 0 (2 bytes) is bfType, the signature 42 4D ("BM"). Offset 2 (4 bytes) is bfSize, the size of the whole file in bytes. Offsets 6 and 8 (2 bytes each) are bfReserved1 and bfReserved2, normally 0. Offset 10 (4 bytes) is bfOffBits, the offset of the pixel array from the start of the file. For example, 42 4D 5E 00 00 00 00 00 00 00 46 00 00 00 is a 94-byte file whose pixels start at offset 70.',
      'BITMAPFILEHEADER her BMP dosyasının ilk 14 byte\'ıdır ve little-endian beş alan içerir. 0. ofset (2 byte) bfType, yani 42 4D ("BM") imzasıdır. 2. ofset (4 byte) bfSize, byte cinsinden dosyanın tamamının boyutudur. 6. ve 8. ofsetler (her biri 2 byte) bfReserved1 ve bfReserved2\'dir ve normalde 0\'dır. 10. ofset (4 byte) bfOffBits, piksel dizisinin dosya başından itibaren ofsetidir. Örneğin 42 4D 5E 00 00 00 00 00 00 00 46 00 00 00, pikselleri 70. ofsette başlayan 94 byte\'lık bir dosyayı gösterir.',
    ),
  },
  {
    q: t('What is a DIB file, and which file extensions do bitmaps use?', 'DIB dosyası nedir, bitmap dosyaları hangi uzantıları kullanır?'),
    a: t(
      'A .dib file is a device-independent bitmap, and on disk it normally has the same layout as a .bmp file, starting with "BM". DIB is also the name of the in-memory form: a DIB header, an optional colour table and the pixel array, without the 14-byte BITMAPFILEHEADER. The Windows clipboard (CF_DIB) and the BMP images inside ICO files use this headerless form. Bitmap files use the extensions .bmp, .dib and .rle, where .rle is used for RLE-compressed bitmaps.',
      '.dib dosyası aygıttan bağımsız bir bitmap\'tir (device-independent bitmap) ve diskte normalde .bmp dosyasıyla aynı yapıdadır, "BM" ile başlar. DIB aynı zamanda bellekteki biçimin adıdır: 14 byte\'lık BITMAPFILEHEADER olmadan bir DIB başlığı, isteğe bağlı bir renk tablosu ve piksel dizisi. Windows panosu (CF_DIB) ve ICO dosyalarının içindeki BMP görüntüleri bu başlıksız biçimi kullanır. Bitmap dosyaları .bmp, .dib ve .rle uzantılarını kullanır; .rle, RLE ile sıkıştırılmış bitmap\'ler için kullanılır.',
    ),
  },
  {
    q: t('How is BMP pixel data laid out?', 'BMP piksel verisi nasıl yerleşir?'),
    a: t(
      'The pixel array starts at bfOffBits and stores one row after another, each padded to a multiple of 4 bytes. The row size in bytes is floor((bits per pixel x width + 31) / 32) x 4. A 5-pixel-wide 8-bit image therefore uses 8 bytes per row: 5 palette indexes and 3 padding bytes. The pixel array size is the row size times the absolute height, so a 5 x 3 8-bit image has 24 bytes of pixels. In an 8-bit image each byte is an index into the colour table. Each colour table entry is 4 bytes (blue, green, red, reserved), or 3 bytes with the old BITMAPCOREHEADER.',
      'Piksel dizisi bfOffBits ofsetinde başlar ve satırları art arda saklar; her satır 4 byte\'ın katına tamamlanır. Bir satırın byte cinsinden boyutu floor((piksel başına bit x genişlik + 31) / 32) x 4 formülüyle bulunur. Bu yüzden 5 piksel genişliğindeki 8 bitlik bir görüntü satır başına 8 byte kullanır: 5 palet indeksi ve 3 dolgu byte\'ı. Piksel dizisinin boyutu, satır boyutu ile yüksekliğin mutlak değerinin çarpımıdır; 5 x 3 boyutlu 8 bitlik bir görüntüde pikseller 24 byte tutar. 8 bitlik bir görüntüde her byte renk tablosunda bir indekstir. Her renk tablosu girdisi 4 byte\'tır (mavi, yeşil, kırmızı, ayrılmış); eski BITMAPCOREHEADER\'da ise 3 byte\'tır.',
    ),
  },
  {
    q: t('Can I inspect a BMP file on this site?', 'Bir BMP dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see the file header, DIB header, masks, colour table entries and pixel array mapped to their bytes, with the declared size checked against the file. The file is parsed in your browser and never leaves it; RLE, JPEG and PNG compressed pixel data is shown but not decoded.',
      'Evet: dosyayı burada açtığınızda dosya başlığı, DIB başlığı, maskeler, renk tablosu girdileri ve piksel dizisi byte\'larıyla eşleştirilir, bildirilen boyut da dosyayla karşılaştırılır. Dosya tarayıcınızda çözümlenir ve tarayıcıdan hiç çıkmaz; RLE, JPEG ve PNG ile sıkıştırılmış piksel verisi gösterilir ama çözülmez.',
    ),
  },
];
