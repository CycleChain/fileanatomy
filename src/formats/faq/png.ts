import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is the PNG file signature (magic bytes) in hex?', 'PNG dosya imzası (sihirli byte’lar) hex olarak nedir?'),
    a: t(
      'The PNG file signature is the 8 bytes 89 50 4E 47 0D 0A 1A 0A at offset 0, written "\\x89PNG\\r\\n\\x1a\\n" as a C string. Every valid PNG starts with exactly these bytes. The first chunk after it must be IHDR, so bytes 12 to 15 read 49 48 44 52.',
      'PNG dosya imzası, ofset 0’daki 89 50 4E 47 0D 0A 1A 0A şeklindeki 8 byte’tır; C dizesi olarak "\\x89PNG\\r\\n\\x1a\\n" diye yazılır. Geçerli her PNG tam olarak bu byte’larla başlar. Hemen ardından gelen ilk blok IHDR olmak zorundadır; bu yüzden 12–15. byte’larda 49 48 44 52 bulunur.',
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
      'It checks at two levels: every chunk ends with its own CRC-32, and the zlib stream inside IDAT ends with an Adler-32 checksum of the uncompressed data. A CRC mismatch in a critical chunk such as IHDR or IDAT means the file is damaged.',
      'İki düzeyde denetler: her blok kendi CRC-32 değeriyle biter, IDAT içindeki zlib akışı ise sıkıştırılmamış verinin Adler-32 sağlamasıyla biter. IHDR ya da IDAT gibi kritik bir bloktaki CRC uyuşmazlığı dosyanın hasarlı olduğunu gösterir.',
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
    q: t('Why are the PNG magic bytes 89 50 4E 47 0D 0A 1A 0A?', 'PNG sihirli byte’ları neden 89 50 4E 47 0D 0A 1A 0A?'),
    a: t(
      'Each of the 8 signature bytes catches a specific kind of damage or misidentification. 89 has its high bit set, so a 7-bit channel that clears the high bit changes it, and it keeps the file from being taken for text. 50 4E 47 is "PNG" in ASCII, so the format is readable in a hex dump. 0D 0A is a DOS line ending (CR LF), which breaks if a transfer converts it to a Unix LF. 1A is Ctrl-Z, which stops the DOS type command from printing the rest of the file. The final 0A is a Unix line ending (LF), which breaks if a transfer converts it to CR LF.',
      '8 byte’lık imzanın her byte’ı belirli bir bozulmayı ya da yanlış tanımayı yakalar. 89’un en yüksek biti 1’dir; en yüksek biti silen 7 bitlik bir kanal bu byte’ı değiştirir, ayrıca bu byte dosyanın metin sanılmasını önler. 50 4E 47 ASCII’de "PNG"dir, bu sayede biçim hex dökümünde okunabilir. 0D 0A bir DOS satır sonudur (CR LF); aktarım bunu Unix LF’ye çevirirse imza bozulur. 1A, Ctrl-Z karakteridir ve DOS’taki type komutunun dosyanın geri kalanını ekrana basmasını durdurur. Son 0A bir Unix satır sonudur (LF); aktarım bunu CR LF’ye çevirirse imza bozulur.',
    ),
  },
  {
    q: t('What are the first bytes of a PNG file, byte by byte?', 'Bir PNG dosyasının ilk byte’ları tek tek ne anlama gelir?'),
    a: t(
      'The first 33 bytes of every PNG are the signature and the IHDR chunk. Offsets 0-7 hold the signature 89 50 4E 47 0D 0A 1A 0A. Offsets 8-11 hold the IHDR length, always 00 00 00 0D (13). Offsets 12-15 hold the type 49 48 44 52 ("IHDR"). Offsets 16-19 hold the width and 20-23 the height, both big-endian. Offset 24 is the bit depth, 25 the colour type, 26 the compression method, 27 the filter method and 28 the interlace method. Offsets 29-32 hold the CRC, and the next chunk starts at offset 33. A 4 x 4 image with 8-bit RGB has 00 00 00 04 00 00 00 04 08 02 00 00 00 at offsets 16-28 and the CRC 26 93 09 29.',
      'Her PNG’nin ilk 33 byte’ı imza ve IHDR bloğudur. 0–7. ofsetlerde 89 50 4E 47 0D 0A 1A 0A imzası bulunur. 8–11. ofsetler IHDR uzunluğunu tutar ve bu değer her zaman 00 00 00 0D’dir (13). 12–15. ofsetlerde 49 48 44 52 ("IHDR") türü bulunur. 16–19. ofsetler genişliği, 20–23. ofsetler yüksekliği tutar; ikisi de big-endian’dır. 24. ofset bit derinliği, 25 renk türü, 26 sıkıştırma yöntemi, 27 filtre yöntemi, 28 ise geçmeli (interlace) yöntemdir. 29–32. ofsetler CRC’yi tutar ve sonraki blok 33. ofsette başlar. 8 bit RGB kullanan 4 x 4 bir görüntüde 16–28. ofsetlerde 00 00 00 04 00 00 00 04 08 02 00 00 00, CRC olarak da 26 93 09 29 bulunur.',
    ),
  },
  {
    q: t('How is the PNG chunk CRC calculated, and which bytes does it cover?', 'PNG blok CRC değeri nasıl hesaplanır, hangi byte’ları kapsar?'),
    a: t(
      'A PNG chunk CRC is a CRC-32 over the 4 chunk type bytes and the data bytes, never the length field, stored big-endian in the 4 bytes after the data. It is the standard CRC-32 of ISO 3309 and ITU-T V.42, with polynomial 0x04C11DB7 (0xEDB88320 in bit-reversed form). The register starts at FF FF FF FF and the result is XORed with FF FF FF FF, the same CRC-32 that zlib and ZIP use. In this site’s sample, the CRC-32 of the 17 bytes 49 48 44 52 00 00 00 04 00 00 00 04 08 02 00 00 00 (the IHDR type and data) is 26 93 09 29, the value stored at offsets 29-32. IEND carries no data, so its CRC is always AE 42 60 82.',
      'PNG blok CRC değeri, uzunluk alanını hiç katmadan 4 byte’lık blok türü ve veri byte’ları üzerinden hesaplanan bir CRC-32’dir ve verinin ardından gelen 4 byte’a big-endian olarak yazılır. ISO 3309 ve ITU-T V.42’deki standart CRC-32’dir; polinomu 0x04C11DB7’dir (bit sırası ters çevrilmiş hâli 0xEDB88320). Yazmaç FF FF FF FF ile başlar ve sonuç FF FF FF FF ile XOR’lanır; bu, zlib ve ZIP’in kullandığı CRC-32’nin aynısıdır. Bu sitenin örneğinde 49 48 44 52 00 00 00 04 00 00 00 04 08 02 00 00 00 şeklindeki 17 byte’ın (IHDR türü ve verisi) CRC-32 değeri 26 93 09 29’dur; 29–32. ofsetlerde saklanan değer budur. IEND veri taşımadığından CRC değeri her zaman AE 42 60 82’dir.',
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
