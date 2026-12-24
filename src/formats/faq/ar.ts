import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .a file?', '.a dosyası nedir?'),
    a: t(
      'A static library: a Unix ar archive that packs object files (.o) into one file, usually with a symbol table in front. A linker copies the object files it needs from it into the program. The file starts with !<arch> and a newline, 21 3C 61 72 63 68 3E 0A.',
      'Statik kütüphanedir: nesne dosyalarını (.o) tek dosyada toplayan ve çoğunlukla başında bir sembol tablosu bulunan bir Unix ar arşivi. Bağlayıcı, gereken nesne dosyalarını buradan programa kopyalar. Dosya !<arch> ve bir satır sonuyla, 21 3C 61 72 63 68 3E 0A ile başlar.',
    ),
  },
  {
    q: t('How do I see which object files a static library holds?', 'Bir statik kütüphanede hangi nesne dosyaları olduğunu nasıl görürüm?'),
    a: t(
      'Open it on this page and go to the Contents tab: it lists every object file, and Open shows one of them; an ELF, Mach-O or COFF object appears with its headers and sections, and the Disassembly panel shows its x86 or AArch64 code. In a terminal, ar t libfoo.a lists the names, ar x libfoo.a takes the files out and nm libfoo.a prints their symbols.',
      'Dosyayı bu sayfada açıp İçerik sekmesine geçin: sekme bütün nesne dosyalarını listeler; Aç düğmesi birini gösterir; ELF, Mach-O ve COFF nesneleri başlıkları ve bölümleriyle görünür, x86 ve AArch64 kodları da Disassembly panelinde okunur. Terminalde ar t libfoo.a adları listeler, ar x libfoo.a dosyaları çıkarır, nm libfoo.a sembollerini yazar.',
    ),
  },
  {
    q: t('What is the member named “/” or __.SYMDEF?', '“/” ya da __.SYMDEF adlı üye nedir?'),
    a: t(
      'The symbol table. It pairs every function and variable the library offers with the file offset of the member that defines it, so a linker does not have to open every object file. GNU ar calls it “/” and writes it big-endian; BSD and macOS call it __.SYMDEF and use the byte order of the computer that made it. ranlib adds the table when it is missing.',
      'Sembol tablosudur. Kütüphanenin sunduğu her fonksiyon ve değişkeni, onu tanımlayan üyenin dosyadaki ofsetiyle eşler; böylece bağlayıcının bütün nesne dosyalarını açması gerekmez. GNU ar buna “/” der ve big-endian yazar; BSD ve macOS ise __.SYMDEF adını ve arşivi oluşturan bilgisayarın byte sırasını kullanır. Tablo yoksa ranlib ekler.',
    ),
  },
  {
    q: t('Why does a member have a name like /0 or #1/20?', 'Bir üyenin adı neden /0 ya da #1/20 gibi görünür?'),
    a: t(
      'The name field has 16 characters, so longer names are kept elsewhere. In GNU and Windows archives /0 means offset 0 in the member named “//”, which holds the long names. In BSD and macOS archives #1/20 means that the first 20 bytes of the data are the name.',
      'Ad alanı 16 karakterdir; daha uzun adlar başka yerde durur. GNU ve Windows arşivlerinde /0, uzun adları tutan “//” adlı üyenin 0. ofseti demektir. BSD ve macOS arşivlerinde #1/20, verinin ilk 20 byte’ının ad olduğunu söyler.',
    ),
  },
  {
    q: t('What is the difference between a .lib and a .a file?', '.lib ile .a dosyası arasındaki fark nedir?'),
    a: t(
      'Both are ar archives with the same signature. A Windows .lib has two symbol tables, both named “/”: the second one is little-endian and sorted by name. Its members are COFF objects, and each of them opens from the Contents tab. A .lib may also be an import library, which has no code and only says which functions come from which DLL.',
      'İkisi de aynı imzayı taşıyan ar arşivleridir. Windows .lib dosyasında ikisi de “/” adlı iki sembol tablosu bulunur: ikincisi little-endian ve ada göre sıralıdır. Üyeleri COFF nesneleridir ve her biri İçerik sekmesinden açılır. Bir .lib içe aktarma kütüphanesi de olabilir; o zaman kod taşımaz, yalnızca hangi fonksiyonun hangi DLL’den geldiğini söyler.',
    ),
  },
  {
    q: t('What is a thin archive?', 'İnce (thin) arşiv nedir?'),
    a: t(
      'An archive that starts with !<thin> instead of !<arch> and holds the paths of its object files, but not their data. Build systems use it to save disk space and time. It works only while those files stay where they are, so do not hand one to somebody else as a library.',
      '!<arch> yerine !<thin> ile başlayan ve nesne dosyalarının verisini değil, yalnızca yollarını tutan arşivdir. Derleme sistemleri diskten ve zamandan kazanmak için kullanır. Yalnızca o dosyalar yerinde durdukça çalışır; bu yüzden başkasına kütüphane olarak vermeyin.',
    ),
  },
  {
    q: t('How do I open a macOS library for more than one CPU?', 'Birden çok işlemci için olan bir macOS kütüphanesini nasıl açarım?'),
    a: t(
      'Such a file is a universal (fat) file and starts with CA FE BA BE, so this site opens it as Mach-O. Its Contents tab lists one library per CPU, such as x86-64.a and ARM64.a, and Open shows its members. In a terminal, lipo -thin arm64 libfoo.a -output arm64.a takes one out.',
      'Böyle bir dosya evrensel (fat) dosyadır ve CA FE BA BE ile başlar; bu site onu Mach-O olarak açar. İçerik sekmesi her işlemci için bir kütüphane listeler; örneğin x86-64.a ve ARM64.a. Aç düğmesi üyelerini gösterir. Terminalde lipo -thin arm64 libfoo.a -output arm64.a birini ayrı dosyaya çıkarır.',
    ),
  },
];
