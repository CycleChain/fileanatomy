import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a gzip file?', 'Bir gzip dosyası nasıl tanınır?'),
    a: t(
      'A gzip file starts at offset 0 with the bytes 1F 8B (ID1 ID2), almost always followed by 08, the compression method byte for DEFLATE. The .gz extension is only a convention; the signature is what counts.',
      'gzip dosyası ofset 0’da 1F 8B (ID1 ID2) byte’larıyla başlar; ardından neredeyse her zaman DEFLATE yöntemini gösteren 08 gelir. .gz uzantısı yalnızca bir alışkanlıktır, belirleyici olan imzadır.',
    ),
  },
  {
    q: t('What is the structure of a gzip file?', 'Bir gzip dosyasının yapısı nasıldır?'),
    a: t(
      'Each member has a 10-byte fixed header (ID1, ID2, CM, FLG, MTIME, XFL, OS), optional fields chosen by FLG (FEXTRA, FNAME, FCOMMENT, FHCRC), the DEFLATE stream, and an 8-byte trailer with CRC-32 and ISIZE. A file may contain several members back to back, and decompressing it yields their contents joined together.',
      'Her üye 10 byte’lık sabit bir başlıktan (ID1, ID2, CM, FLG, MTIME, XFL, OS), FLG’ye göre gelen isteğe bağlı alanlardan (FEXTRA, FNAME, FCOMMENT, FHCRC), DEFLATE akışından ve CRC-32 ile ISIZE’ı tutan 8 byte’lık kapanıştan oluşur. Bir dosyada art arda birden çok üye olabilir; açıldığında içerikleri uç uca eklenmiş olarak çıkar.',
    ),
  },
  {
    q: t('What byte order does gzip use?', 'gzip hangi byte sırasını kullanır?'),
    a: t(
      'Little-endian: multi-byte numbers such as MTIME, XLEN, CRC-32 and ISIZE store the least significant byte first (RFC 1952).',
      'Little-endian: MTIME, XLEN, CRC-32 ve ISIZE gibi çok byte’lı sayılarda en düşük anlamlı byte önce yazılır (RFC 1952).',
    ),
  },
  {
    q: t('How does gzip check integrity?', 'gzip bütünlüğü nasıl denetler?'),
    a: t(
      'The trailer holds the CRC-32 of the uncompressed data and ISIZE, the uncompressed size modulo 2^32; a decompressor compares both after inflating. If the FHCRC flag is set, the header also carries a CRC-16, the low 16 bits of the CRC-32 of the header bytes before it.',
      'Kapanışta sıkıştırılmamış verinin CRC-32’si ve açık boyutun 2^32 modundaki değeri olan ISIZE bulunur; açıcı, veriyi açtıktan sonra ikisini de karşılaştırır. FHCRC bayrağı açıksa başlıkta da kendinden önceki başlık byte’larının CRC-32’sinin alt 16 biti olan bir CRC-16 yer alır.',
    ),
  },
  {
    q: t('Is there a size limit for gzip?', 'gzip’in bir boyut sınırı var mı?'),
    a: t(
      'The data itself has no limit, but ISIZE is only 32 bits, so for inputs of 4 GiB or more it holds only the size modulo 2^32. A tool that takes the size from ISIZE alone therefore reports a wrong size for such files.',
      'Verinin kendisi için bir sınır yoktur, ancak ISIZE yalnızca 32 bit olduğundan 4 GiB ve üzeri girdilerde boyutun yalnızca 2^32 modundaki değerini tutar. Bu yüzden boyutu yalnızca ISIZE’dan okuyan bir araç böyle dosyalarda yanlış boyut gösterir.',
    ),
  },
  {
    q: t('What is the difference between gzip and ZIP?', 'gzip ile ZIP arasındaki fark nedir?'),
    a: t(
      'Both usually use DEFLATE, but gzip compresses a single stream with no file directory, while ZIP stores many files, each compressed separately, and lists them in a central directory at the end. To bundle many files, gzip is paired with tar, which gives .tar.gz.',
      'İkisi de genellikle DEFLATE kullanır, ama gzip dosya dizini olmayan tek bir akışı sıkıştırır; ZIP ise her biri ayrı sıkıştırılmış birçok dosyayı saklar ve sonda bir merkezi dizinde listeler. Birçok dosyayı paketlemek için gzip tar ile birlikte kullanılır, sonuç .tar.gz olur.',
    ),
  },
  {
    q: t('What usually breaks in a gzip file?', 'Bir gzip dosyasında genelde ne bozulur?'),
    a: t(
      'Truncation is the most common fault: the DEFLATE stream ends early and the 8-byte trailer is missing, giving errors such as "unexpected end of file". A transfer in text mode, which rewrites line endings, corrupts the binary stream, and decompression then fails with a CRC or format error.',
      'En sık sorun dosyanın kesik kalmasıdır: DEFLATE akışı erken biter, 8 byte’lık kapanış eksik kalır ve "unexpected end of file" gibi hatalar alınır. Satır sonlarını değiştiren metin kipinde aktarım da ikili akışı bozar; açma işlemi CRC ya da biçim hatasıyla durur.',
    ),
  },
  {
    q: t('Can I inspect a gzip file on this site?', 'Bir gzip dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open it here and every header field, the optional fields, the DEFLATE stream and the trailer are mapped to their bytes; the file never leaves your browser. The site inflates the data, up to 64 MB, and checks the CRC-32 and ISIZE of the trailer and the FHCRC of the header; concatenated members are mapped one by one. The Contents tab lists the file inside, or all files of a .tar.gz, and its Open button shows one of them without a separate unpacking step.',
      'Evet: dosyayı burada açtığınızda tüm başlık alanları, isteğe bağlı alanlar, DEFLATE akışı ve kapanış ait oldukları byte’lara eşlenir; dosya tarayıcınızdan hiç çıkmaz. Site veriyi 64 MB’a kadar açar, kapanıştaki CRC-32 ile ISIZE’ı ve başlıktaki FHCRC’yi denetler; art arda eklenmiş üyeler tek tek eşlenir. İçerik sekmesi içindeki dosyayı, .tar.gz ise bütün dosyaları listeler; Aç düğmesi, dosyayı ayrıca çıkarmanıza gerek kalmadan gösterir.',
    ),
  },
  {
    q: t('What is the gzip format?', 'gzip biçimi nedir?'),
    a: t(
      'gzip is a single-stream compression format defined in RFC 1952: a 10-byte header, a DEFLATE stream (RFC 1951) and an 8-byte trailer. It compresses one stream, not a set of files, so several files are first packed with tar into a .tar.gz or .tgz file. The same format is used on the web as HTTP Content-Encoding: gzip, and its MIME type is application/gzip (RFC 6713).',
      'gzip, RFC 1952’de tanımlanan tek akışlık bir sıkıştırma biçimidir: 10 byte’lık başlık, DEFLATE akışı (RFC 1951) ve 8 byte’lık kapanış. Bir dosya kümesini değil tek bir akışı sıkıştırır; bu yüzden birden çok dosya önce tar ile paketlenip .tar.gz ya da .tgz dosyası yapılır. Aynı biçim web’de HTTP Content-Encoding: gzip olarak kullanılır; MIME türü application/gzip’tir (RFC 6713).',
    ),
  },
  {
    q: t('What does each byte of the gzip header mean?', 'gzip başlığının her byte’ı ne anlama gelir?'),
    a: t(
      'Offsets 0 and 1 hold ID1 and ID2 (1F 8B), and offset 2 holds CM, 08 for DEFLATE. Offset 3 is FLG: FTEXT 0x01, FHCRC 0x02, FEXTRA 0x04, FNAME 0x08 and FCOMMENT 0x10, while bits 0xE0 are reserved and must be 0. Offsets 4 to 7 hold MTIME, a little-endian Unix time where 0 means none. Offset 8 is XFL (2 = best compression, 4 = fastest) and offset 9 is OS (0 FAT, 3 Unix, 7 Macintosh, 11 NTFS, 255 unknown). Optional fields follow in this order: FEXTRA (2-byte XLEN plus data), FNAME and FCOMMENT (zero-terminated ISO 8859-1 text) and FHCRC (2 bytes). In this site’s sample, 1F 8B 08 1E 00 B8 38 69 02 03 means DEFLATE, FHCRC, FEXTRA, FNAME and FCOMMENT set, MTIME 2025-12-10 00:00 UTC, best compression and Unix.',
      'Ofset 0 ve 1’de ID1 ve ID2 (1F 8B), ofset 2’de CM bulunur; DEFLATE için 08’dir. Ofset 3 FLG’dir: FTEXT 0x01, FHCRC 0x02, FEXTRA 0x04, FNAME 0x08 ve FCOMMENT 0x10; 0xE0 bitleri ayrılmıştır ve 0 olmalıdır. Ofset 4–7 MTIME’ı tutar: little-endian bir Unix zamanıdır, 0 ise zaman yok demektir. Ofset 8 XFL (2 = en iyi sıkıştırma, 4 = en hızlı), ofset 9 ise OS’tir (0 FAT, 3 Unix, 7 Macintosh, 11 NTFS, 255 bilinmiyor). İsteğe bağlı alanlar şu sırayla gelir: FEXTRA (2 byte’lık XLEN ve veri), FNAME ve FCOMMENT (sıfırla biten ISO 8859-1 metin) ve FHCRC (2 byte). Bu sitenin örneğinde 1F 8B 08 1E 00 B8 38 69 02 03; DEFLATE, açık FHCRC, FEXTRA, FNAME ve FCOMMENT bayrakları, 2025-12-10 00:00 UTC MTIME, en iyi sıkıştırma ve Unix anlamına gelir.',
    ),
  },
  {
    q: t('How do I read the original file name and size from a .gz file?', 'Bir .gz dosyasından özgün dosya adını ve boyutunu nasıl okurum?'),
    a: t(
      'The name is the zero-terminated FNAME field, present only when FLG bit 0x08 is set; it starts at offset 10, or after the FEXTRA field when that is present. The size is ISIZE, the last 4 bytes of the file in little-endian order, and the 4 bytes before it are the CRC-32 of the uncompressed data. In this site’s sample FNAME is "anatomy.txt" and the trailer 7B E5 37 2D E4 00 00 00 gives CRC-32 0x2D37E57B and an original size of 228 bytes. gzip -l shows the original size, gzip -lv adds the CRC, and gzip -dN restores the stored name and time.',
      'Ad, sıfırla biten FNAME alanıdır ve yalnızca FLG’nin 0x08 biti açıksa bulunur; ofset 10’da, FEXTRA alanı varsa onun ardından başlar. Boyut ISIZE’dır: dosyanın little-endian sıradaki son 4 byte’ı; ondan önceki 4 byte da sıkıştırılmamış verinin CRC-32’sidir. Bu sitenin örneğinde FNAME "anatomy.txt"tir; 7B E5 37 2D E4 00 00 00 kapanışı 0x2D37E57B CRC-32’sini ve 228 byte’lık özgün boyutu verir. gzip -l özgün boyutu gösterir, gzip -lv buna CRC’yi ekler, gzip -dN ise saklanan adı ve zamanı geri yükler.',
    ),
  },
];
