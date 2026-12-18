import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an SQLite database file?', 'Bir SQLite veritabanı dosyası nasıl tanınır?'),
    a: t(
      'The file starts at offset 0 with the 16-byte string "SQLite format 3" plus a NUL byte: 53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00. These bytes open the 100-byte database header.',
      'Dosya ofset 0’da "SQLite format 3" dizesi ve bir NUL byte’tan oluşan 16 byte ile başlar: 53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00. Bu byte’lar 100 byte’lık veritabanı başlığını açar.',
    ),
  },
  {
    q: t('What is the structure of the SQLite file format?', 'SQLite dosya formatının yapısı nasıldır?'),
    a: t(
      'The file is a sequence of equal-sized pages numbered from 1; page 1 holds the 100-byte header followed by the root of the sqlite_schema table. Each table and index is a B-tree of pages; the remaining pages are overflow, freelist, pointer-map or the lock-byte page. This site’s sample uses 512-byte pages and holds 8 of them, 4096 bytes in all.',
      'Dosya 1’den numaralanan eşit boyutlu sayfalardan oluşur; sayfa 1, 100 byte’lık başlığı ve ardından sqlite_schema tablosunun kökünü taşır. Her tablo ve indeks sayfalardan oluşan bir B-tree’dir; geri kalan sayfalar overflow, freelist, pointer-map ya da lock-byte sayfasıdır. Bu sitenin örneği 512 byte’lık sayfalar kullanır ve bunlardan 8 tane, toplam 4096 byte taşır.',
    ),
  },
  {
    q: t('What is the layout of an SQLite database page?', 'Bir SQLite veritabanı sayfasının düzeni nasıldır?'),
    a: t(
      'Every B-tree page starts with an 8-byte page header, or 12 bytes on interior pages, followed by an array of 2-byte cell pointers, unallocated space, and the cell content area, which fills from the end of the page toward the start. On page 1 the page header starts at offset 100, right after the database header. The page header holds the page type at offset 0 (2 interior index, 5 interior table, 10 leaf index, 13 leaf table), the first freeblock at 1, the cell count at 3, the start of the cell content area at 5 (0 means 65536) and the number of fragmented free bytes at 7. Interior pages add the right-most child page number at offset 8. In this site’s sample, the page header of page 1 at offset 100 reads 0D 00 00 00 02 01 4C 00: a leaf table page with 2 cells whose content starts at offset 332, and its cell pointers are 01 8F (399) and 01 4C (332).',
      'Her B-tree sayfası 8 byte’lık bir sayfa başlığıyla (iç sayfalarda 12 byte) başlar; ardından 2 byte’lık hücre işaretçileri dizisi, ayrılmamış alan ve sayfanın sonundan başına doğru dolan hücre içerik alanı gelir. Sayfa 1’de sayfa başlığı, veritabanı başlığının hemen ardından ofset 100’de başlar. Sayfa başlığı ofset 0’da sayfa türünü (2 iç indeks, 5 iç tablo, 10 yaprak indeks, 13 yaprak tablo), 1’de ilk boş bloğu, 3’te hücre sayısını, 5’te hücre içerik alanının başlangıcını (0, 65536 demektir) ve 7’de parçalanmış boş byte sayısını tutar. İç sayfalar ofset 8’de en sağdaki alt sayfanın numarasını ekler. Bu sitenin örneğinde sayfa 1’in ofset 100’deki başlığı 0D 00 00 00 02 01 4C 00 olarak okunur: içeriği ofset 332’de başlayan 2 hücreli bir yaprak tablo sayfası; hücre işaretçileri 01 8F (399) ve 01 4C’dir (332).',
    ),
  },
  {
    q: t('What byte order does SQLite use?', 'SQLite hangi byte sırasını kullanır?'),
    a: t(
      'All multi-byte integers in the header and on pages are big-endian, and varints of 1 to 9 bytes are big-endian too. Text is stored in the encoding at header offset 56: 1 for UTF-8, 2 for UTF-16le, 3 for UTF-16be.',
      'Başlıktaki ve sayfalardaki çok byte’lı tüm tamsayılar big-endian’dır; 1 ile 9 byte arasındaki varint’ler de big-endian’dır. Metin, başlıkta ofset 56’da belirtilen kodlamayla saklanır: 1 UTF-8, 2 UTF-16le, 3 UTF-16be demektir.',
    ),
  },
  {
    q: t('What are the page size and database size limits?', 'Sayfa boyutu ve veritabanı boyutu sınırları nelerdir?'),
    a: t(
      'The page size at offset 16 is a power of two from 512 to 65536; because the field is 2 bytes, 65536 is stored as 1. With at most 4,294,967,294 pages of 65536 bytes, a database can reach about 281 TB.',
      'Ofset 16’daki sayfa boyutu 512 ile 65536 arasında bir ikinin kuvvetidir; alan 2 byte olduğundan 65536 değeri 1 olarak saklanır. En fazla 4.294.967.294 sayfa ve 65536 byte’lık sayfalarla bir veritabanı yaklaşık 281 TB’a ulaşabilir.',
    ),
  },
  {
    q: t('Does SQLite checksum its pages?', 'SQLite sayfalarını sağlama toplamıyla korur mu?'),
    a: t(
      'No, pages of the main database file carry no checksum by default; only the WAL file and the rollback journal use checksums. To check a database, run PRAGMA integrity_check, which walks every B-tree and reports inconsistencies.',
      'Hayır, ana veritabanı dosyasının sayfalarında varsayılan olarak sağlama toplamı yoktur; sağlamayı yalnızca WAL dosyası ve rollback journal kullanır. Bir veritabanını denetlemek için tüm B-tree’leri dolaşıp tutarsızlıkları bildiren PRAGMA integrity_check komutunu çalıştırın.',
    ),
  },
  {
    q: t('How is the database file different from the -wal and -journal files?', 'Veritabanı dosyası -wal ve -journal dosyalarından nasıl ayrılır?'),
    a: t(
      'The -journal file holds original page copies for rolling back a transaction, and the -wal file holds new pages not yet written back to the database. In WAL mode, the header bytes at offsets 18 and 19 are 2 instead of 1, and committed changes may live only in the -wal file until a checkpoint.',
      '-journal dosyası bir işlemi geri almak için sayfaların özgün kopyalarını, -wal dosyası ise henüz veritabanına geri yazılmamış yeni sayfaları tutar. WAL kipinde başlıkta ofset 18 ve 19’daki byte’lar 1 yerine 2 olur ve onaylanmış değişiklikler bir checkpoint’e kadar yalnızca -wal dosyasında bulunabilir.',
    ),
  },
  {
    q: t('What usually corrupts an SQLite database?', 'Bir SQLite veritabanını genellikle ne bozar?'),
    a: t(
      'Copying or deleting the database file without its -wal or -journal file while it is in use, which loses or half-applies transactions. Broken file locking, for example on some network file systems, and storage that ignores fsync are the other common causes.',
      'Kullanımdayken veritabanı dosyasını -wal ya da -journal dosyası olmadan kopyalamak veya silmek; bu, işlemlerin kaybolmasına ya da yarım uygulanmasına yol açar. Diğer yaygın nedenler, bazı ağ dosya sistemlerindeki gibi bozuk dosya kilitleme ve fsync’i yok sayan depolama aygıtlarıdır.',
    ),
  },
  {
    q: t('Can I inspect an SQLite database on this site?', 'Bir SQLite veritabanını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open it here to see the header, every B-tree page, cell and record value mapped to its bytes, plus overflow, freelist and pointer-map pages. The file never leaves your browser. Column names are shown only for sqlite_schema rows, and -wal and -journal files are not parsed.',
      'Evet: dosyayı burada açın; başlık, her B-tree sayfası, hücre ve kayıt değeri ile overflow, freelist ve pointer-map sayfaları byte’larıyla eşlenir. Dosya tarayıcınızdan hiç çıkmaz. Sütun adları yalnızca sqlite_schema satırlarında gösterilir; -wal ve -journal dosyaları ayrıştırılmaz.',
    ),
  },
  {
    q: t('What is a .sqlite or .db file?', 'Bir .sqlite ya da .db dosyası nedir?'),
    a: t(
      'It is a complete SQLite database, with every table, index and view, stored in one ordinary file. The extension does not change the format: .sqlite, .sqlite3, .db and .db3 files, and many app files with no extension at all, start with the same "SQLite format 3" header. You can open one with the sqlite3 command-line shell, for example sqlite3 file.db ".tables", or open it on this page to see its bytes.',
      'Tablo, indeks ve görünümlerinin tamamıyla birlikte tek bir sıradan dosyada saklanan eksiksiz bir SQLite veritabanıdır. Uzantı biçimi değiştirmez: .sqlite, .sqlite3, .db ve .db3 dosyaları ile hiç uzantısı olmayan pek çok uygulama dosyası aynı "SQLite format 3" başlığıyla başlar. Böyle bir dosyayı sqlite3 komut satırı kabuğuyla, örneğin sqlite3 dosya.db ".tables" komutuyla açabilir ya da byte’larını görmek için bu sayfada açabilirsiniz.',
    ),
  },
  {
    q: t('What fields are in the 100-byte SQLite header?', '100 byte’lık SQLite başlığında hangi alanlar var?'),
    a: t(
      'The header starts with the 16-byte magic string, then the 2-byte page size at offset 16 and the 1-byte file format write and read versions at offsets 18 and 19. Offset 20 holds the reserved bytes per page, and offsets 21 to 23 hold the payload fractions 64, 32 and 32. From offset 24 come 4-byte big-endian fields: file change counter (24), database size in pages (28), first freelist trunk page (32), freelist page count (36), schema cookie (40), schema format number 1 to 4 (44), default page cache size (48), largest root B-tree page for auto-vacuum (52), text encoding (56), user_version (60), incremental-vacuum flag (64) and application_id (68). Bytes 72 to 91 are reserved and must be zero, offset 92 holds the version-valid-for number and offset 96 the SQLite version that last wrote the file.',
      'Başlık 16 byte’lık imza dizesiyle başlar; ardından ofset 16’da 2 byte’lık sayfa boyutu, ofset 18 ve 19’da 1’er byte’lık dosya biçimi yazma ve okuma sürümleri gelir. Ofset 20 sayfa başına ayrılmış byte sayısını, ofset 21–23 ise 64, 32 ve 32 olan payload oranlarını tutar. Ofset 24’ten itibaren 4 byte’lık big-endian alanlar gelir: dosya değişiklik sayacı (24), sayfa cinsinden veritabanı boyutu (28), ilk freelist trunk sayfası (32), freelist sayfa sayısı (36), şema çerezi (40), 1–4 arası şema biçim numarası (44), varsayılan sayfa önbelleği boyutu (48), auto-vacuum için en büyük kök B-tree sayfası (52), metin kodlaması (56), user_version (60), incremental-vacuum bayrağı (64) ve application_id (68). 72–91 arası byte’lar ayrılmıştır ve sıfır olmalıdır; ofset 92 version-valid-for numarasını, ofset 96 ise dosyayı son yazan SQLite sürümünü tutar.',
    ),
  },
  {
    q: t('Which SQLite version wrote a database file?', 'Bir veritabanı dosyasını hangi SQLite sürümü yazdı?'),
    a: t(
      'The 4-byte big-endian value at offset 96 is the SQLITE_VERSION_NUMBER of the library that last wrote the file, computed as X × 1000000 + Y × 1000 + Z. In this site’s sample the bytes 00 2E 8D F8 decode to 3051000, which is SQLite 3.51.0. The value is current only when the 4 bytes at offset 92 equal the file change counter at offset 24; in the sample both are 6.',
      'Ofset 96’daki 4 byte’lık big-endian değer, dosyayı son yazan kütüphanenin SQLITE_VERSION_NUMBER değeridir ve X × 1000000 + Y × 1000 + Z olarak hesaplanır. Bu sitenin örneğinde 00 2E 8D F8 byte’ları 3051000 eder; bu da SQLite 3.51.0 demektir. Değer yalnızca ofset 92’deki 4 byte, ofset 24’teki dosya değişiklik sayacına eşitse günceldir; örnekte ikisi de 6’dır.',
    ),
  },
];
