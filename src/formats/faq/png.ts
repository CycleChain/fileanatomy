import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a PNG file?', 'Bir PNG dosyası nasıl tanınır?'),
    a: t(
      'Every PNG starts at offset 0 with the 8-byte signature 89 50 4E 47 0D 0A 1A 0A. The first chunk after it must be IHDR, so bytes 12 to 15 read 49 48 44 52.',
      'Her PNG, ofset 0’da 89 50 4E 47 0D 0A 1A 0A şeklindeki 8 byte’lık imzayla başlar. Hemen ardından gelen ilk blok IHDR olmak zorundadır; bu yüzden 12–15. byte’larda 49 48 44 52 bulunur.',
    ),
  },
  {
    q: t('What is the structure of a PNG file?', 'PNG dosyasının yapısı nasıldır?'),
    a: t(
      'After the signature comes a sequence of chunks, each made of a 4-byte data length, a 4-byte type, the data and a 4-byte CRC. IHDR comes first, IEND comes last, and the compressed image data sits in one or more consecutive IDAT chunks.',
      'İmzadan sonra bloklar art arda gelir; her blok 4 byte veri uzunluğu, 4 byte tür, verinin kendisi ve 4 byte CRC’den oluşur. İlk blok IHDR, son blok IEND’dir; sıkıştırılmış görüntü verisi ise bir ya da daha fazla ardışık IDAT bloğunda durur.',
    ),
  },
  {
    q: t('What byte order does PNG use, and how large can it be?', 'PNG hangi byte sırasını kullanır, ne kadar büyük olabilir?'),
    a: t(
      'All multi-byte integers in PNG are big-endian (network byte order). Chunk lengths, width and height are limited to 2^31 - 1, and a chunk length of 0 is valid, as in IEND.',
      'PNG’deki tüm çok byte’lı tamsayılar big-endian’dır (ağ byte sırası). Blok uzunluğu, genişlik ve yükseklik en fazla 2^31 - 1 olabilir; IEND’de olduğu gibi 0 uzunluklu blok da geçerlidir.',
    ),
  },
  {
    q: t('How does PNG detect corruption?', 'PNG bozulmayı nasıl tespit eder?'),
    a: t(
      'Each chunk ends with a CRC-32 computed over its type and data bytes, not over the length. The zlib stream inside IDAT also carries its own Adler-32 checksum at the end.',
      'Her blok, uzunluk alanı hariç tür ve veri byte’ları üzerinden hesaplanan bir CRC-32 ile biter. IDAT içindeki zlib akışının sonunda ayrıca kendi Adler-32 sağlaması bulunur.',
    ),
  },
  {
    q: t('What do the upper- and lower-case letters in chunk names mean?', 'Blok adlarındaki büyük ve küçük harfler ne anlama gelir?'),
    a: t(
      'Bit 5 of each type byte is a flag: an upper-case first letter marks a critical chunk, an upper-case second letter a public one, the third letter must be upper case, and a lower-case fourth letter means the chunk is safe to copy after edits. That is why IHDR is critical and tEXt is ancillary.',
      'Tür byte’larının her birindeki 5. bit bir bayraktır: ilk harf büyükse blok kritiktir, ikinci harf büyükse standart (public) bir türdür, üçüncü harf büyük olmak zorundadır, dördüncü harf küçükse blok düzenlemeden sonra güvenle kopyalanabilir. IHDR’nin kritik, tEXt’in yardımcı olmasının nedeni budur.',
    ),
  },
  {
    q: t('What is the difference between PNG and JPEG?', 'PNG ile JPEG arasındaki fark nedir?'),
    a: t(
      'PNG is lossless: it filters each row and compresses it with DEFLATE, and supports a full alpha channel. JPEG as normally used is lossy, built from DCT-coded 8x8 blocks, has no alpha channel and no built-in checksum, so it is smaller for photos but worse for sharp edges and text.',
      'PNG kayıpsızdır: her satırı filtreleyip DEFLATE ile sıkıştırır ve tam alfa kanalını destekler. JPEG ise yaygın kullanımıyla kayıplıdır, DCT ile kodlanmış 8x8 bloklardan oluşur, alfa kanalı ve yerleşik sağlaması yoktur; fotoğraflarda daha küçük dosya verir ama keskin kenar ve yazılarda daha kötü sonuç verir.',
    ),
  },
  {
    q: t('Why does a PNG fail to open, and what is APNG?', 'Bir PNG neden açılmaz, APNG nedir?'),
    a: t(
      'The usual causes are a truncated file with no IEND, a CRC mismatch, or line-ending conversion, which the 0D 0A and 0A bytes of the signature are designed to reveal. APNG adds animation through the acTL, fcTL and fdAT chunks and is part of the PNG third edition; decoders that ignore those chunks show the static image stored in IDAT.',
      'En sık nedenler IEND’i olmayan yarım kalmış bir dosya, CRC uyuşmazlığı ya da satır sonu dönüşümüdür; imzadaki 0D 0A ve 0A byte’ları tam da bunu ortaya çıkarmak için vardır. APNG, animasyonu acTL, fcTL ve fdAT bloklarıyla ekler ve PNG üçüncü sürümünün parçasıdır; bu blokları tanımayan çözücüler IDAT’taki durağan görüntüyü gösterir.',
    ),
  },
  {
    q: t('Can I inspect my own PNG on this site?', 'Kendi PNG dosyamı bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here and every chunk is mapped, with IHDR and tEXt decoded and each CRC-32 recomputed and compared. The file never leaves your browser; IDAT data is shown compressed, and zTXt and iTXt appear as single data fields.',
      'Evet: dosyayı burada açtığınızda her blok haritalanır, IHDR ve tEXt çözülür ve her CRC-32 yeniden hesaplanıp karşılaştırılır. Dosya tarayıcınızdan çıkmaz; IDAT verisi sıkıştırılmış haliyle gösterilir, zTXt ve iTXt ise tek bir veri alanı olarak görünür.',
    ),
  },
];
