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
      'Yes: open it here and every header field, the optional fields, the DEFLATE stream and the trailer are mapped to their bytes; the file never leaves your browser. The site checks the FHCRC header CRC but does not inflate the data, so the trailer CRC-32 and ISIZE are shown without being checked, the last 8 bytes are always read as the trailer, and further concatenated members stay inside the DEFLATE field.',
      'Evet: dosyayı burada açtığınızda tüm başlık alanları, isteğe bağlı alanlar, DEFLATE akışı ve kapanış ait oldukları byte’lara eşlenir; dosya tarayıcınızdan hiç çıkmaz. Site FHCRC başlık sağlamasını denetler ama veriyi açmaz; bu yüzden kapanıştaki CRC-32 ve ISIZE denetlenmeden gösterilir, son 8 byte her zaman kapanış olarak okunur ve art arda eklenmiş diğer üyeler DEFLATE alanının içinde kalır.',
    ),
  },
];
