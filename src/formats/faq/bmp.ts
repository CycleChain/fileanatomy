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
    q: t('Can I inspect a BMP file on this site?', 'Bir BMP dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see the file header, DIB header, masks, colour table entries and pixel array mapped to their bytes, with the declared size checked against the file. The file is parsed in your browser and never leaves it; RLE, JPEG and PNG compressed pixel data is shown but not decoded.',
      'Evet: dosyayı burada açtığınızda dosya başlığı, DIB başlığı, maskeler, renk tablosu girdileri ve piksel dizisi byte\'larıyla eşleştirilir, bildirilen boyut da dosyayla karşılaştırılır. Dosya tarayıcınızda çözümlenir ve tarayıcıdan hiç çıkmaz; RLE, JPEG ve PNG ile sıkıştırılmış piksel verisi gösterilir ama çözülmez.',
    ),
  },
];
