import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a tar file?', 'Bir tar dosyası nasıl tanınır?'),
    a: t(
      'A POSIX ustar archive has the magic "ustar" plus a NUL (75 73 74 61 72 00) at offset 257 of each header, followed by the version "00" (30 30) at offset 263; old GNU tar writes "ustar", two spaces and a NUL (75 73 74 61 72 20 20 00) across those 8 bytes instead. Pre-POSIX (V7) archives have no magic, so they can only be recognised by a valid header checksum.',
      'POSIX ustar arşivinde her başlığın 257. ofsetinde "ustar" ve bir NUL (75 73 74 61 72 00), 263. ofsetinde de "00" (30 30) sürümü bulunur; eski GNU tar bu 8 byte’a "ustar", iki boşluk ve bir NUL (75 73 74 61 72 20 20 00) yazar. POSIX öncesi (V7) arşivlerde imza yoktur; bunlar ancak geçerli başlık sağlamasıyla tanınabilir.',
    ),
  },
  {
    q: t('What is the structure of a tar archive?', 'Bir tar arşivinin yapısı nasıldır?'),
    a: t(
      'Everything is in 512-byte blocks: each entry is a 512-byte header followed by its data, padded with zeros to the next 512-byte boundary. The archive ends with two blocks of zeros, and GNU tar by default pads the whole file to a multiple of its 10240-byte record (20 blocks).',
      'Her şey 512 byte’lık bloklardan oluşur: her kayıt 512 byte’lık bir başlık ve ardından bir sonraki 512 byte sınırına kadar sıfırla doldurulmuş verisidir. Arşiv iki sıfır blokla biter; GNU tar varsayılan olarak tüm dosyayı 10240 byte’lık (20 blok) kayıt boyutunun katına tamamlar.',
    ),
  },
  {
    q: t('What byte order does tar use?', 'tar hangi byte sırasını kullanır?'),
    a: t(
      'Mostly none: numbers such as size, mode and mtime are stored as octal ASCII text, so they read the same on any machine. Only the GNU base-256 extension, used when a value does not fit in octal, stores a big-endian binary number marked by the high bit of the first byte.',
      'Çoğunlukla hiçbiri: boyut, kip ve mtime gibi sayılar sekizlik ASCII metin olarak saklandığından her makinede aynı okunur. Yalnızca değer sekizliğe sığmadığında kullanılan GNU base-256 uzantısı, ilk byte’ın üst bitiyle işaretlenen big-endian ikili bir sayı yazar.',
    ),
  },
  {
    q: t('How is a tar header checked?', 'Bir tar başlığı nasıl denetlenir?'),
    a: t(
      'The 8-byte checksum field at offset 148 holds, in octal, the sum of all 512 header bytes taken as unsigned values, with the checksum field itself counted as eight spaces (0x20). It covers only the header; tar has no checksum for file data.',
      '148. ofsetteki 8 byte’lık sağlama alanı, 512 başlık byte’ının işaretsiz toplamını sekizlik olarak tutar; hesapta sağlama alanının kendisi sekiz boşluk (0x20) sayılır. Yalnızca başlığı kapsar; tar’da dosya verisi için bir sağlama yoktur.',
    ),
  },
  {
    q: t('What are the size and name limits in tar?', 'tar’da boyut ve ad sınırları nelerdir?'),
    a: t(
      'In plain ustar the size field is 11 octal digits, so one file can be at most 8 GiB minus 1 byte, and a path is limited to a 100-byte name plus a 155-byte prefix. Larger files and longer names need PAX extended headers or GNU extensions (base-256 numbers, long name entries of type L and K).',
      'Düz ustar’da boyut alanı 11 sekizlik basamaktır; bu yüzden bir dosya en çok 8 GiB eksi 1 byte olabilir, yol ise 100 byte’lık ad artı 155 byte’lık önek (prefix) ile sınırlıdır. Daha büyük dosyalar ve daha uzun adlar için PAX genişletilmiş başlıkları ya da GNU uzantıları (base-256 sayılar, L ve K türündeki uzun ad kayıtları) gerekir.',
    ),
  },
  {
    q: t('What is the difference between tar and ZIP?', 'tar ile ZIP arasındaki fark nedir?'),
    a: t(
      'tar only bundles files and does not compress; it is usually compressed as a whole by gzip, bzip2, xz or zstd (.tar.gz, .tar.xz). ZIP compresses each file separately and has a central directory, so a single file can be extracted directly, while a compressed tar has to be decompressed from the start up to that file.',
      'tar dosyaları yalnızca bir araya getirir, sıkıştırmaz; genelde gzip, bzip2, xz ya da zstd ile bütün olarak sıkıştırılır (.tar.gz, .tar.xz). ZIP her dosyayı ayrı sıkıştırır ve bir merkezi dizine sahiptir; bu sayede tek bir dosya doğrudan çıkarılabilir; sıkıştırılmış tar’da ise akışın baştan o dosyaya kadar açılması gerekir.',
    ),
  },
  {
    q: t('What usually breaks in a tar archive?', 'Bir tar arşivinde genelde ne bozulur?'),
    a: t(
      'A truncated archive loses its last entries and the two zero end blocks, and GNU tar reports "Unexpected EOF in archive". When a header checksum does not match, often after a damaged transfer, GNU tar reports "Skipping to next header" and searches for the next block that checksums correctly, so that entry is lost.',
      'Kesik bir arşiv son kayıtlarını ve iki sıfır bitiş bloğunu kaybeder; GNU tar "Unexpected EOF in archive" hatası verir. Çoğu zaman bozuk bir aktarımdan sonra bir başlığın sağlaması tutmadığında GNU tar "Skipping to next header" uyarısı verir ve sağlaması doğru olan bir sonraki bloğu arar; o kayıt kaybolur.',
    ),
  },
  {
    q: t('Can I inspect a tar file on this site?', 'Bir tar dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open a .tar here and every header, data block, padding and end block is mapped, with each header checksum recomputed; the file never leaves your browser. The site detects archives by the ustar magic, or by a valid checksum in the first header for V7 archives, which have no magic; it shows entries after the first 20000 as trailing data. The Contents tab lists the files, and its Open button shows one of them without unpacking the archive. A .tar.gz opens as gzip, a .tar.xz as XZ and a .tar.lzma as LZMA; their Contents tab lists and opens the files of the tar in the same way, within the first 64 MB of unpacked data. Tars packed with bzip2 or zstd are not unpacked here.',
      'Evet: bir .tar dosyasını burada açtığınızda her başlık, veri bloğu, dolgu ve bitiş bloğu haritalanır, her başlığın sağlaması yeniden hesaplanır; dosya tarayıcınızdan hiç çıkmaz. Site arşivi ustar imzasından, imzası olmayan V7 arşivlerini ise ilk başlığın geçerli sağlamasından tanır; ilk 20000 kayıttan sonrasını artık veri olarak gösterir. İçerik sekmesi dosyaları listeler; Aç düğmesi, arşivi çıkarmadan bunlardan birini gösterir. .tar.gz dosyası gzip, .tar.xz dosyası XZ, .tar.lzma dosyası LZMA olarak açılır; İçerik sekmeleri tar’daki dosyaları aynı biçimde listeler ve açar, ama yalnızca açılmış verinin ilk 64 MB’ında olanları. bzip2 ya da zstd ile sıkıştırılmış tar’lar burada açılmaz.',
    ),
  },
];
