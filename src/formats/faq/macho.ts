import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a Mach-O file?', 'Bir Mach-O dosyası nasıl tanınır?'),
    a: t(
      'By the 4-byte magic at offset 0: a 64-bit Mach-O for arm64 or x86_64 starts with CF FA ED FE, which is 0xFEEDFACF (MH_MAGIC_64) stored little-endian, and a 32-bit one with CE FA ED FE (0xFEEDFACE). A universal (fat) binary instead starts with CA FE BA BE, always big-endian, the same four bytes that open a Java class file.',
      'Ofset 0’daki 4 byte’lık imzadan: arm64 veya x86_64 için 64-bit bir Mach-O, little-endian saklanmış 0xFEEDFACF (MH_MAGIC_64) olan CF FA ED FE ile, 32-bit olanı ise CE FA ED FE (0xFEEDFACE) ile başlar. Evrensel (fat) bir ikili ise her zaman big-endian olan CA FE BA BE ile başlar; Java class dosyaları da aynı dört byte ile açılır.',
    ),
  },
  {
    q: t('What is the overall structure of a Mach-O file?', 'Bir Mach-O dosyasının genel yapısı nasıldır?'),
    a: t(
      'A 32-byte mach_header_64 gives the CPU type, file type and the number and total size of the load commands that follow it. Load commands such as LC_SEGMENT_64, LC_SYMTAB and LC_MAIN describe segments like __TEXT, __DATA and __LINKEDIT, whose contents fill the rest of the file.',
      '32 byte’lık mach_header_64 işlemci türünü, dosya türünü ve ardından gelen yükleme komutlarının sayısını ve toplam boyutunu verir. LC_SEGMENT_64, LC_SYMTAB ve LC_MAIN gibi yükleme komutları __TEXT, __DATA ve __LINKEDIT gibi segmentleri tanımlar; bu segmentlerin içeriği dosyanın geri kalanını doldurur.',
    ),
  },
  {
    q: t('What byte order does Mach-O use?', 'Mach-O hangi byte sırasını kullanır?'),
    a: t(
      'The byte order of the target CPU, so arm64 and x86_64 files are little-endian; a reader that sees the magic reversed (MH_CIGAM_64) must swap every field. Two parts are always big-endian: the fat header of a universal binary and the code signature blobs.',
      'Hedef işlemcinin byte sırası; bu yüzden arm64 ve x86_64 dosyaları little-endian’dır. İmzayı ters (MH_CIGAM_64) gören bir okuyucu her alanı çevirmek zorundadır. İki kısım her zaman big-endian’dır: evrensel ikilinin fat başlığı ve kod imzası blokları.',
    ),
  },
  {
    q: t('Does Mach-O have a checksum?', 'Mach-O’da bir sağlama var mı?'),
    a: t(
      'The header has no checksum. Integrity comes from the code signature that LC_CODE_SIGNATURE points to in __LINKEDIT: a SuperBlob (magic 0xFADE0CC0) whose CodeDirectory (0xFADE0C02) stores a hash for every page of the file up to codeLimit, where the signature itself begins, with the page size written as a power of two.',
      'Başlıkta bir sağlama yoktur. Bütünlüğü, LC_CODE_SIGNATURE’ın __LINKEDIT içinde gösterdiği kod imzası sağlar. Bu bir SuperBlob’dur (magic 0xFADE0CC0); içindeki CodeDirectory (0xFADE0C02), imzanın başladığı codeLimit’e kadar dosyanın her sayfası için bir özet tutar, sayfa boyutu da ikinin kuvveti olarak yazılır.',
    ),
  },
  {
    q: t('What is a universal (fat) binary?', 'Evrensel (fat) ikili nedir?'),
    a: t(
      'It is a container that holds several complete Mach-O files, for example an x86_64 slice and an arm64 slice, behind a big-endian fat header listing each slice with its CPU type, offset and size. The loader picks the slice that matches the running CPU, and lipo -thin extracts one slice as a plain Mach-O.',
      'Birden fazla eksiksiz Mach-O dosyasını, örneğin bir x86_64 ve bir arm64 dilimini, her dilimi işlemci türü, ofseti ve boyutuyla listeleyen big-endian bir fat başlığın arkasında tutan bir kapsayıcıdır. Yükleyici çalışan işlemciye uyan dilimi seçer; lipo -thin ise tek bir dilimi düz bir Mach-O olarak çıkarır.',
    ),
  },
  {
    q: t('How does Mach-O differ from ELF?', 'Mach-O’nun ELF’ten farkı nedir?'),
    a: t(
      'ELF starts with 7F 45 4C 46 and describes the file with separate program header and section header tables. Mach-O instead uses a variable-length list of typed load commands that carry segments and their sections, linked libraries, the entry point and the code signature location.',
      'ELF 7F 45 4C 46 ile başlar ve dosyayı ayrı program başlığı ve bölüm başlığı tablolarıyla tanımlar. Mach-O ise segmentleri ve onların bölümlerini, bağlı kütüphaneleri, giriş noktasını ve kod imzasının yerini taşıyan, türü belli ve uzunluğu değişken yükleme komutlarından oluşan bir liste kullanır.',
    ),
  },
  {
    q: t('Why does a Mach-O binary get killed after I edit it?', 'Düzenlediğim bir Mach-O ikilisi neden öldürülüyor?'),
    a: t(
      'Changing any byte covered by the code signature, for example with a hex editor or install_name_tool, makes its page hashes stop matching. On Apple Silicon all native arm64 code must carry at least an ad-hoc signature, so the kernel kills the process until the file is signed again, for example with codesign -s -.',
      'Kod imzasının kapsadığı herhangi bir byte’ı, örneğin bir hex düzenleyiciyle ya da install_name_tool ile değiştirmek sayfa özetlerinin artık tutmamasına yol açar. Apple Silicon’da tüm yerel arm64 kodunun en azından ad-hoc bir imzası olmalıdır; bu yüzden dosya yeniden imzalanana kadar, örneğin codesign -s - ile, çekirdek süreci öldürür.',
    ),
  },
  {
    q: t('Can I inspect a Mach-O file on this site?', 'Bir Mach-O dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes, for 64-bit Mach-O files: open the file here and it is parsed in your browser, it never leaves your device. You get the header, load commands, sections, symbols, __LINKEDIT data and the code signature with its hash slots, but page hashes are not re-computed, and 32-bit and universal files are not parsed, so extract a 64-bit slice first with lipo -thin.',
      'Evet, 64-bit Mach-O dosyaları için: dosyayı burada açın, tarayıcınızda çözümlenir ve cihazınızdan hiç çıkmaz. Başlığı, yükleme komutlarını, bölümleri, sembolleri, __LINKEDIT verisini ve özet yuvalarıyla kod imzasını görürsünüz; ancak sayfa özetleri yeniden hesaplanmaz, 32-bit ve evrensel dosyalar da çözümlenmez, bu yüzden önce lipo -thin ile 64-bit bir dilim çıkarın.',
    ),
  },
];
