import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an XZ file?', 'XZ dosyası nedir?'),
    a: t(
      'An .xz file holds one stream of data compressed with LZMA2, together with a check of that data. Like gzip it packs a single file, so several files are first joined with tar into a .tar.xz (or .txz). Linux distributions use it for source archives and packages, because it packs smaller than gzip; packing takes longer and needs more memory.',
      '.xz dosyası, LZMA2 ile sıkıştırılmış tek bir veri akışını ve bu verinin sağlamasını tutar. gzip gibi tek bir dosyayı paketler; bu yüzden birden çok dosya önce tar ile birleştirilir ve .tar.xz (ya da .txz) olur. Linux dağıtımları onu kaynak arşivlerinde ve paketlerde kullanır, çünkü gzip’ten daha küçük paketler; buna karşılık paketleme daha uzun sürer ve daha çok bellek ister.',
    ),
  },
  {
    q: t('How do I open a .tar.xz file?', '.tar.xz dosyası nasıl açılır?'),
    a: t(
      'On Linux and macOS, tar -xf archive.tar.xz unpacks it. On Windows, 7-Zip opens it in two steps, first the .xz and then the .tar. To look inside without unpacking, open the file on this page: the Contents tab lists the files of the tar, and Open shows one of them. This runs in your browser, nothing is uploaded, and it reaches the files within the first 64 MB of unpacked data.',
      'Linux ve macOS’ta tar -xf arsiv.tar.xz komutu açar. Windows’ta 7-Zip iki adımda açar: önce .xz, sonra .tar. Çıkarmadan içine bakmak için dosyayı bu sayfada açın: İçerik sekmesi tar’daki dosyaları listeler, Aç düğmesi de bunlardan birini gösterir. Bu iş tarayıcınızda yapılır, hiçbir şey yüklenmez; açılmış verinin ilk 64 MB’ında duran dosyalara ulaşılır.',
    ),
  },
  {
    q: t('How do I recognise an XZ file by its bytes?', 'Bir XZ dosyası byte’larından nasıl tanınır?'),
    a: t(
      'It starts with FD 37 7A 58 5A 00: the byte FD, the text “7zXZ” and a zero byte. It ends with 59 5A, “YZ”, unless zero bytes follow as padding. The two bytes after the signature are the stream flags: 00 04 means that every block has a CRC-64, 00 01 a CRC-32.',
      'FD 37 7A 58 5A 00 ile başlar: FD byte’ı, “7zXZ” metni ve bir sıfır byte’ı. Ardından dolgu olarak sıfır byte’lar gelmiyorsa 59 5A, yani “YZ” ile biter. İmzadan sonraki iki byte akış bayraklarıdır: 00 04 her blokta bir CRC-64, 00 01 ise bir CRC-32 olduğunu söyler.',
    ),
  },
  {
    q: t('What is the structure of an XZ file?', 'Bir XZ dosyasının yapısı nasıldır?'),
    a: t(
      'A file is one or more streams. Each has a 12-byte header, blocks, an index and a 12-byte footer. A block has a header that names its filters, the LZMA2 chunks and a check of the unpacked data. The index lists the size of every block, and the footer says how long the index is, so a reader can start at the end of the file, find all blocks and unpack only the one it needs.',
      'Dosya bir ya da daha çok akıştan oluşur. Her akışta 12 byte’lık bir başlık, bloklar, bir dizin ve 12 byte’lık bir kapanış bulunur. Bir blokta filtrelerini adlandıran bir başlık, LZMA2 parçaları ve açılmış verinin sağlaması vardır. Dizin her bloğun boyutunu listeler, kapanış da dizinin uzunluğunu verir; böylece okuyucu dosyanın sonundan başlayıp bütün blokları bulabilir ve yalnızca gerekeni açabilir.',
    ),
  },
  {
    q: t('What is the difference between .xz, .lzma and .7z?', '.xz, .lzma ve .7z arasındaki fark nedir?'),
    a: t(
      'All three can hold LZMA data. An .lzma file is the old form: a 13-byte header and raw LZMA, with no signature and no checksum. An .xz file adds a signature, blocks, checks and an index, and uses LZMA2. A .7z file is an archive that stores many files with their names, times and folders; .xz holds one file and no name.',
      'Üçü de LZMA verisi tutabilir. .lzma eski biçimdir: 13 byte’lık bir başlık ve çıplak LZMA; imzası da sağlaması da yoktur. .xz bunlara imza, bloklar, sağlamalar ve bir dizin ekler ve LZMA2 kullanır. .7z ise adları, zamanları ve klasörleriyle birçok dosya saklayan bir arşivdir; .xz tek bir dosya tutar ve adını saklamaz.',
    ),
  },
  {
    q: t('How do I check whether an XZ file is damaged?', 'Bir XZ dosyasının bozuk olup olmadığı nasıl anlaşılır?'),
    a: t(
      'xz -t file.xz unpacks it without writing anything and reports damage; xz -lvv file.xz lists the blocks. This page checks the CRC-32 of the headers, the index and the footer, compares the index with the blocks, and unpacks up to 64 MB to compare the CRC-32 or CRC-64 of each block. A SHA-256 check is shown but not computed. “Unexpected end of input” means that the file is cut short, most often by an incomplete download.',
      'xz -t dosya.xz hiçbir şey yazmadan açar ve hasarı bildirir; xz -lvv dosya.xz blokları listeler. Bu sayfa başlıkların, dizinin ve kapanışın CRC-32 değerlerini denetler, dizini bloklarla karşılaştırır ve her bloğun CRC-32 ya da CRC-64 değerini karşılaştırmak için 64 MB’a kadar açar. SHA-256 sağlaması gösterilir, ama hesaplanmaz. “Unexpected end of input” dosyanın kesik olduğu anlamına gelir; en sık nedeni yarım kalmış bir indirmedir.',
    ),
  },
  {
    q: t('Can one byte of an XZ file be read without unpacking all of it?', 'Bir XZ dosyasının tek bir byte’ı, tamamı açılmadan okunabilir mi?'),
    a: t(
      'Only if the file has several blocks. Each block unpacks on its own, so a reader looks in the index for the block that holds the byte and unpacks from the start of that block. xz writes several blocks when it packs a large file with more than one thread, or when --block-size is given; a file packed with one thread is a single block.',
      'Yalnızca dosyada birden çok blok varsa. Her blok kendi başına açılır; okuyucu byte’ı tutan bloğu dizinde bulur ve o bloğun başından açar. xz, büyük bir dosyayı birden çok iş parçacığıyla paketlerken ya da --block-size verildiğinde birden çok blok yazar; tek iş parçacığıyla paketlenen dosya tek bir bloktur.',
    ),
  },
];
