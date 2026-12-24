import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a ZIP file?', 'Bir ZIP dosyası nasıl tanınır?'),
    a: t(
      'A ZIP file normally starts with the local file header signature "PK\\x03\\x04", bytes 50 4B 03 04, at offset 0. An empty archive starts with the end of central directory signature 50 4B 05 06 instead, and self-extracting archives, Python zipapps and executable JARs have a program or a script before the first header. Readers find those archives from the end record, and so does this page.',
      'Bir ZIP dosyası normalde ofset 0’da "PK\\x03\\x04" yerel dosya başlığı imzasıyla, yani 50 4B 03 04 byte’larıyla başlar. Boş bir arşiv bunun yerine 50 4B 05 06 merkezi dizin sonu (EOCD) imzasıyla başlar; kendiliğinden açılan arşivlerde, Python zipapp’lerinde ve çalıştırılabilir JAR’larda ise ilk başlıktan önce bir program ya da betik bulunur. Okuyucular bu arşivleri sondaki kayıttan bulur; bu sayfa da öyle yapar.'
    ),
  },
  {
    q: t('What is the structure of a ZIP file?', 'Bir ZIP dosyasının yapısı nasıldır?'),
    a: t(
      'Each entry is a local file header followed by its (usually compressed) data and an optional data descriptor. After the entries comes the central directory, one 50 4B 01 02 record per entry with the offset of its local header, and the archive ends with the end of central directory record (EOCD).',
      'Her girdi bir yerel dosya başlığı, ardından (genellikle sıkıştırılmış) verisi ve isteğe bağlı bir veri tanımlayıcıdan (data descriptor) oluşur. Girdilerden sonra merkezi dizin (central directory) gelir: her girdi için yerel başlığının ofsetini tutan bir 50 4B 01 02 kaydı. Arşiv, merkezi dizin sonu kaydıyla (EOCD) biter.'
    ),
  },
  {
    q: t('Why do ZIP readers start from the end of the file?', 'ZIP okuyucuları neden dosyanın sonundan başlar?'),
    a: t(
      'The central directory is the authoritative list of entries, and its location is stored in the EOCD record at the end. The EOCD is 22 bytes plus a comment of up to 65 535 bytes, so readers scan backwards through at most the last 65 557 bytes for 50 4B 05 06.',
      'Girdilerin esas listesi merkezi dizindir ve yeri sondaki EOCD kaydında yazar. EOCD 22 byte artı en çok 65 535 byte’lık yorumdan oluşur; bu yüzden okuyucular 50 4B 05 06 imzasını bulmak için en çok son 65 557 byte’ı geriye doğru tarar.'
    ),
  },
  {
    q: t('What byte order and size limits does ZIP have?', 'ZIP hangi byte sırasını kullanır, boyut sınırları nelerdir?'),
    a: t(
      'All fields are little-endian. Without ZIP64 an archive holds at most 65 535 entries, and each size and offset is a 32-bit field, so files and archives must stay under 4 GiB; ZIP64 extensions mark these fields 0xFFFFFFFF (or 0xFFFF for counts) and store 64-bit values elsewhere.',
      'Tüm alanlar little-endian’dır. ZIP64 olmadan bir arşiv en çok 65 535 girdi tutar; her boyut ve ofset 32 bit olduğundan dosyalar ve arşiv 4 GiB’nin altında kalmalıdır. ZIP64 uzantıları bu alanları 0xFFFFFFFF (sayılar için 0xFFFF) yapar ve 64 bit değerleri başka yerde saklar.'
    ),
  },
  {
    q: t('How does ZIP check integrity?', 'ZIP bütünlüğü nasıl denetler?'),
    a: t(
      'Each entry stores a CRC-32 of its uncompressed data, the same reflected CRC-32 (0xEDB88320) used by gzip and PNG. When general purpose flag bit 3 is set, the CRC and sizes are written as zero in the local header and given in a data descriptor after the data, often with the signature 50 4B 07 08.',
      'Her girdi, sıkıştırılmamış verisinin CRC-32’sini saklar; bu, gzip ve PNG’dekiyle aynı yansıtılmış CRC-32’dir (0xEDB88320). Genel amaçlı bayrakların 3. biti açıksa CRC ve boyutlar yerel başlıkta sıfır yazılır ve verinin ardından gelen, çoğu zaman 50 4B 07 08 imzalı bir veri tanımlayıcıda verilir.'
    ),
  },
  {
    q: t('What is the difference between ZIP and gzip?', 'ZIP ile gzip arasındaki fark nedir?'),
    a: t(
      'gzip (1F 8B) compresses a single stream and has no directory, so several files are usually first bundled with tar. ZIP compresses each file separately, most often with method 8 (Deflate) or method 0 (stored), and its central directory lets a reader extract one file without reading the others.',
      'gzip (1F 8B) tek bir akışı sıkıştırır ve dizini yoktur; birden çok dosya genellikle önce tar ile paketlenir. ZIP her dosyayı ayrı sıkıştırır, çoğunlukla yöntem 8 (Deflate) ya da yöntem 0 (stored) ile; merkezi dizin sayesinde okuyucu diğerlerini okumadan tek bir dosyayı çıkarabilir.'
    ),
  },
  {
    q: t('Why is my ZIP file reported as corrupt?', 'ZIP dosyam neden bozuk görünüyor?'),
    a: t(
      'The most common cause is a truncated download or copy: the central directory and EOCD sit at the end, so they are the first parts lost. Other causes are data put in front without adjusting the offsets, which some tools refuse although the files are intact (this page works out the shift), text-mode transfers that change line endings, and CRC mismatches from damaged data.',
      'En sık neden kesilmiş bir indirme ya da kopyalamadır: merkezi dizin ve EOCD sonda durduğu için ilk kaybolan kısımlar onlardır. Diğer nedenler, ofsetler düzeltilmeden başa veri eklenmesi (dosyalar sağlam olsa da bazı araçlar bunu reddeder; bu sayfa kaymayı hesaplar), satır sonlarını değiştiren metin modu aktarımları ve hasarlı veriden kaynaklanan CRC uyuşmazlıklarıdır.'
    ),
  },
  {
    q: t('Can I inspect a ZIP file on this site?', 'Bir ZIP dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes. Open the file here and its local headers, data descriptors, central directory and EOCD are mapped in the browser; the file never leaves your device. The map checks the CRC-32 of stored entries; that of a compressed entry is checked when you open the file from the Contents tab. ZIP64 sizes and offsets are followed, at most 5000 entries are mapped and listed, and without an EOCD the local headers are walked in order.',
      'Evet. Dosyayı burada açın; yerel başlıklar, veri tanımlayıcılar, merkezi dizin ve EOCD tarayıcıda eşlenir, dosya cihazınızdan çıkmaz. Harita stored girdilerin CRC-32’sini denetler; sıkıştırılmış bir girdininki, dosyayı İçerik sekmesinden açtığınızda denetlenir. ZIP64 boyut ve ofsetleri izlenir, en çok 5000 girdi eşlenir ve listelenir; EOCD yoksa yerel başlıklar sırayla taranır.'
    ),
  },
  {
    q: t('How do I look inside a file in a ZIP without unpacking the archive?', 'ZIP’teki bir dosyanın içine arşivi çıkarmadan nasıl bakarım?'),
    a: t(
      'Open the ZIP on this page, go to the Contents tab and press Open next to the file. The page unpacks only that file, in your browser, and shows it like any other: its format, its fields and, for an archive inside the archive, a Contents tab of its own. The button that starts with “← Back to” returns to the ZIP. Stored, Deflate, Deflate64, BZip2, LZMA, XZ and Zstandard entries open, and a compressed one may unpack to at most 64 MB. An encrypted entry, or one packed with another method such as PPMd, has no button; its row gives the reason.',
      'ZIP’i bu sayfada açın, İçerik sekmesine geçin ve dosyanın yanındaki Aç düğmesine basın. Sayfa yalnızca o dosyayı tarayıcınızda açar ve herhangi bir dosya gibi gösterir: formatı, alanları ve arşiv içindeki bir arşivse kendi İçerik sekmesi. “dosyasına dön” yazan düğme ZIP’e geri götürür. Stored, Deflate, Deflate64, BZip2, LZMA, XZ ve Zstandard girdileri açılır; sıkıştırılmış bir girdi açılınca en çok 64 MB olabilir. Şifreli girdilerde ve PPMd gibi başka bir yöntemle sıkıştırılmış olanlarda düğme yoktur; satırda nedeni yazar.'
    ),
  },
  {
    q: t('Why does an EXE file list files like a ZIP?', 'Bir EXE neden ZIP gibi dosya listeler?'),
    a: t(
      'A self-extracting archive is a program with a ZIP behind it. Windows loads only the program, and ZIP readers look for the end record from the end of the file, so both work. When the program is signed, the certificate table comes after the ZIP, with up to 7 zero bytes in between, or it stands inside the archive comment. This page finds the ZIP in all three cases and lists its files on the Contents tab of the EXE.',
      'Kendi kendini açan arşiv, arkasında bir ZIP bulunan bir programdır. Windows yalnızca programı yükler, ZIP okuyucuları da son kaydı dosyanın sonundan başlayarak arar; bu yüzden ikisi de çalışır. Program imzalıysa sertifika tablosu ZIP’in ardından gelir ve araya en çok 7 sıfır byte’ı girer, ya da tablo arşiv yorumunun içinde durur. Bu sayfa ZIP’i üç durumda da bulur ve dosyalarını EXE’nin İçerik sekmesinde listeler.'
    ),
  },
];
