import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a Parquet file?', 'Parquet dosyası nedir?'),
    a: t(
      'A table stored column by column, with the type of every column and with compression. Rows are cut into row groups, and each row group holds one column chunk per column. A footer at the end lists where every chunk is and its smallest and largest value, so a program reads only the columns and rows it needs. It is common in data analysis, with tools such as Spark, DuckDB and pandas.',
      'Sütun sütun saklanan, her sütunun türünü taşıyan ve sıkıştırılmış bir tablodur. Satırlar satır gruplarına bölünür, her satır grubunda sütun başına bir sütun parçası bulunur. Sondaki alt bilgi her parçanın yerini, en küçük ve en büyük değerini listeler; böylece program yalnızca ihtiyaç duyduğu sütunları ve satırları okur. Spark, DuckDB ve pandas gibi araçlarla veri analizinde yaygındır.',
    ),
  },
  {
    q: t('How do I open a .parquet file?', '.parquet dosyası nasıl açılır?'),
    a: t(
      'Open it on this page to see the schema, the row groups, the statistics and the page headers; nothing is uploaded. Values are shown for pages that are not compressed. To get all rows, use DuckDB with SELECT * FROM \'file.parquet\', or pandas with read_parquet. A text editor does not help, because the file is binary.',
      'Bu sayfada açarsanız şemayı, satır gruplarını, istatistikleri ve sayfa başlıklarını görürsünüz; hiçbir şey yüklenmez. Değerler, sıkıştırılmamış sayfalar için gösterilir. Bütün satırları almak için DuckDB’de SELECT * FROM \'dosya.parquet\' sorgusunu ya da pandas’ta read_parquet fonksiyonunu kullanın. Dosya ikili olduğu için metin düzenleyici işe yaramaz.',
    ),
  },
  {
    q: t('What does “Parquet magic bytes not found in footer” mean?', '“Parquet magic bytes not found in footer” hatası ne demek?'),
    a: t(
      'The last 4 bytes of the file are not PAR1. The usual cause is a download or a job that stopped before the footer was written; the file may also be something else with the wrong extension. Get or write the file again. The pages may still be there, but without the footer nothing says which column they belong to, what type they have or how they are compressed.',
      'Dosyanın son 4 byte’ı PAR1 değil demektir. Çoğunlukla indirme ya da dosyayı yazan iş, alt bilgi yazılmadan durmuştur; dosya, uzantısı yanlış verilmiş başka bir şey de olabilir. Dosyayı yeniden indirin ya da yeniden yazdırın. Sayfalar yerinde olabilir, ama alt bilgi olmadan hangi sütuna ait olduklarını, türlerini ve nasıl sıkıştırıldıklarını hiçbir şey söylemez.',
    ),
  },
  {
    q: t('What is the magic number of a Parquet file?', 'Parquet dosyasının sihirli sayısı nedir?'),
    a: t(
      '50 41 52 31, the letters PAR1, at the start and again at the end. When the footer is encrypted, both are 50 41 52 45, PARE. The 4 bytes in front of the closing letters are the length of the footer, little-endian.',
      '50 41 52 31, yani PAR1 harfleri; hem başta hem sonda bulunur. Alt bilgi şifreliyse ikisi de 50 41 52 45, yani PARE olur. Kapanış harflerinin önündeki 4 byte, little-endian olarak alt bilginin uzunluğudur.',
    ),
  },
  {
    q: t('Why is Parquet smaller and faster than CSV?', 'Parquet neden CSV’den küçük ve hızlıdır?'),
    a: t(
      'Values of one column are alike, so they compress well next to each other, and repeated texts are stored once in a dictionary. A query reads only the columns it names and skips row groups whose smallest and largest values rule them out. With few rows it is the other way round: the sample on this page has 1,667 bytes, and the same eight rows are 256 bytes as CSV.',
      'Bir sütunun değerleri birbirine benzer; yan yana durduklarında iyi sıkışırlar ve tekrarlanan metinler sözlükte bir kez saklanır. Sorgu yalnızca adını verdiği sütunları okur, en küçük ve en büyük değerleri uymayan satır gruplarını atlar. Satır azsa durum tersine döner: bu sayfadaki örnek 1.667 byte, aynı sekiz satır CSV olarak 256 byte tutar.',
    ),
  },
  {
    q: t('Which compression does a Parquet file use?', 'Parquet dosyası hangi sıkıştırmayı kullanır?'),
    a: t(
      'It is chosen for each column: none, Snappy, gzip, LZO, Brotli, Zstandard or LZ4. The codec field of a column chunk says which. Only the pages are compressed, each on its own; the footer and the page headers are not. This is also why compressing a .parquet file again saves little.',
      'Her sütun için ayrı seçilir: sıkıştırmasız, Snappy, gzip, LZO, Brotli, Zstandard ya da LZ4. Hangisi olduğunu sütun parçasının codec alanı söyler. Yalnızca sayfalar, her biri ayrı ayrı sıkıştırılır; alt bilgi ve sayfa başlıkları sıkıştırılmaz. Bir .parquet dosyasını yeniden sıkıştırmanın az kazandırması da bundandır.',
    ),
  },
  {
    q: t('What are a row group, a column chunk and a page?', 'Satır grubu, sütun parçası ve sayfa nedir?'),
    a: t(
      'A row group is a slice of the rows. A column chunk is one column of one row group, and it lies in one piece in the file. A page is a part of a column chunk that is compressed and checked as a whole. The specification recommends row groups of 512 MB to 1 GB and data pages of 8 KB; many writers use other sizes.',
      'Satır grubu, satırların bir dilimidir. Sütun parçası, bir satır grubunun tek bir sütunudur ve dosyada tek parça hâlinde durur. Sayfa, sütun parçasının tek seferde sıkıştırılan ve denetlenen bölümüdür. Belirtim 512 MB ile 1 GB arasında satır grupları ve 8 KB’lık veri sayfaları önerir; birçok program başka boyutlar kullanır.',
    ),
  },
  {
    q: t('Does a Parquet file show who made it?', 'Parquet dosyası kimin yazdığını gösterir mi?'),
    a: t(
      'It names the program, not the person. created_by in the footer holds the library and its version, for example parquet-cpp-arrow version 23.0.1. The key-value metadata may hold more, such as the pandas or Arrow schema or notes that a job added. The statistics also show real values of each column, so look at them before you share a file.',
      'Kişiyi değil, programı söyler. Alt bilgideki created_by alanı kütüphaneyi ve sürümünü tutar; örneğin parquet-cpp-arrow version 23.0.1. Anahtar-değer üst verisinde pandas ya da Arrow şeması veya bir işin eklediği notlar gibi başka bilgiler de olabilir. İstatistikler her sütundan gerçek değerler de gösterir; dosyayı paylaşmadan önce bunlara bakın.',
    ),
  },
];
