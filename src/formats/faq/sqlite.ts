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
    q: t('How is an SQLite file organised?', 'Bir SQLite dosyası nasıl düzenlenir?'),
    a: t(
      'The file is a sequence of equal-sized pages numbered from 1; page 1 holds the 100-byte header followed by the root of the sqlite_schema table. Each table and index is a B-tree of pages; the remaining pages are overflow, freelist, pointer-map or the lock-byte page.',
      'Dosya 1’den numaralanan eşit boyutlu sayfalardan oluşur; sayfa 1, 100 byte’lık başlığı ve ardından sqlite_schema tablosunun kökünü taşır. Her tablo ve indeks sayfalardan oluşan bir B-tree’dir; geri kalan sayfalar overflow, freelist, pointer-map ya da lock-byte sayfasıdır.',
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
];
