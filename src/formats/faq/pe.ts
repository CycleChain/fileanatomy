import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a PE (EXE or DLL) file?', 'Bir PE (EXE veya DLL) dosyası nasıl tanınır?'),
    a: t(
      'It starts with the MS-DOS signature 4D 5A ("MZ") at offset 0. The 4-byte little-endian e_lfanew field at offset 0x3C gives the offset of the PE signature 50 45 00 00 ("PE\\0\\0"), which is what separates a PE file from a plain MS-DOS program.',
      'Dosya ofset 0’da 4D 5A ("MZ") MS-DOS imzasıyla başlar. Ofset 0x3C’deki 4 byte’lık little-endian e_lfanew alanı, PE imzasının (50 45 00 00, "PE\\0\\0") ofsetini verir; PE dosyasını düz bir MS-DOS programından ayıran da bu imzadır.',
    ),
  },
  {
    q: t('What is the overall structure of a PE file?', 'Bir PE dosyasının genel yapısı nasıldır?'),
    a: t(
      'A 64-byte DOS header and DOS stub come first, then the PE signature, the 20-byte COFF file header, the optional header with its data directories, and a section table of 40-byte entries. The raw data of sections such as .text, .data and .rdata follows, and anything past the last section is an overlay.',
      'En başta 64 byte’lık DOS başlığı ve DOS stub gelir; ardından PE imzası, 20 byte’lık COFF dosya başlığı, veri dizinleriyle birlikte isteğe bağlı başlık (optional header) ve 40 byte’lık girdilerden oluşan bölüm tablosu yer alır. Sonra .text, .data ve .rdata gibi bölümlerin ham verisi gelir; son bölümden sonra kalan her şey overlay’dir.',
    ),
  },
  {
    q: t('What is the difference between PE32 and PE32+?', 'PE32 ile PE32+ arasındaki fark nedir?'),
    a: t(
      'The Magic field at the start of the optional header is 0x10B for PE32 (32-bit) and 0x20B for PE32+ (64-bit). PE32+ drops the BaseOfData field and widens ImageBase and the stack and heap sizes to 64 bits; the COFF Machine field tells the CPU, for example 0x14C for x86, 0x8664 for x64 and 0xAA64 for ARM64.',
      'Optional header’ın başındaki Magic alanı PE32 (32-bit) için 0x10B, PE32+ (64-bit) için 0x20B’dir. PE32+ BaseOfData alanını kaldırır ve ImageBase ile stack ve heap boyutlarını 64 bite genişletir; işlemciyi COFF Machine alanı söyler, örneğin x86 için 0x14C, x64 için 0x8664, ARM64 için 0xAA64.',
    ),
  },
  {
    q: t('What byte order does a PE file use?', 'PE dosyası hangi byte sırasını kullanır?'),
    a: t(
      'Little-endian, always, whatever the target CPU. All multi-byte header fields, RVAs and offsets are stored least significant byte first.',
      'Hedef işlemci ne olursa olsun her zaman little-endian. Tüm çok byte’lı başlık alanları, RVA’lar ve ofsetler en düşük anlamlı byte önce gelecek şekilde saklanır.',
    ),
  },
  {
    q: t('How is a PE file checked for integrity?', 'PE dosyasının bütünlüğü nasıl denetlenir?'),
    a: t(
      'The optional header has a CheckSum field that the loader requires only for drivers, DLLs loaded at boot and DLLs loaded into critical system processes, so many ordinary EXEs leave it at 0. Real tamper protection comes from an Authenticode signature in the certificate table, whose hash covers the file except the CheckSum field, the certificate table directory entry and the certificate table itself.',
      'Optional header’da bir CheckSum alanı vardır; yükleyici bunu yalnızca sürücüler, açılışta yüklenen DLL’ler ve kritik sistem süreçlerine yüklenen DLL’ler için ister, bu yüzden birçok sıradan EXE’de değeri 0’dır. Asıl kurcalama koruması sertifika tablosundaki Authenticode imzasından gelir; onun özeti CheckSum alanı, sertifika tablosunun dizin girdisi ve sertifika tablosunun kendisi dışında dosyanın tamamını kapsar.',
    ),
  },
  {
    q: t('How does PE differ from ELF?', 'PE’nin ELF’ten farkı nedir?'),
    a: t(
      'ELF starts directly with 7F 45 4C 46 at offset 0 and can be little- or big-endian, while PE hides behind an MS-DOS header and is always little-endian. PE locates imports, exports and resources through its data directories, RVA and size pairs (16 in a standard image), whereas ELF uses program headers for loading and section headers for linking.',
      'ELF doğrudan ofset 0’da 7F 45 4C 46 ile başlar ve little- ya da big-endian olabilir; PE ise bir MS-DOS başlığının arkasında durur ve her zaman little-endian’dır. PE içe aktarmaları, dışa aktarmaları ve kaynakları RVA ve boyut çiftlerinden oluşan veri dizinleriyle (standart bir imajda 16 tane) bulur; ELF ise yükleme için program başlıklarını, bağlama için bölüm başlıklarını kullanır.',
    ),
  },
  {
    q: t('What usually breaks or gets corrupted in a PE file?', 'PE dosyasında en sık ne bozulur?'),
    a: t(
      'A truncated download leaves a section whose PointerToRawData plus SizeOfRawData runs past the end of the file, and a wrong e_lfanew makes Windows treat the file as a plain DOS program or reject it. Patching any byte covered by the Authenticode hash invalidates the signature, and tools that strip the overlay also drop the certificate table, which normally sits at the end of the file.',
      'Yarım kalan bir indirme, PointerToRawData ile SizeOfRawData toplamı dosya sonunu aşan bir bölüm bırakır; hatalı bir e_lfanew ise Windows’un dosyayı düz bir DOS programı saymasına ya da reddetmesine yol açar. Authenticode özetinin kapsadığı herhangi bir byte’ı değiştirmek imzayı geçersiz kılar; overlay’i silen araçlar da normalde dosyanın sonunda duran sertifika tablosunu birlikte atar.',
    ),
  },
  {
    q: t('Can I inspect my own EXE or DLL on this site?', 'Kendi EXE veya DLL dosyamı bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here and it is parsed in your browser, it never leaves your device. The map covers the DOS and Rich headers, COFF and optional headers with a CheckSum check, data directories, sections, imports, the certificate table and the COFF symbol table; exports, resources, base relocations and debug data are not decoded and stay inside their section.',
      'Evet: dosyayı burada açın, tarayıcınızda çözümlenir ve cihazınızdan hiç çıkmaz. Harita DOS ve Rich başlıklarını, CheckSum denetimiyle COFF ve optional header’ı, veri dizinlerini, bölümleri, içe aktarmaları, sertifika tablosunu ve COFF sembol tablosunu kapsar; dışa aktarmalar, kaynaklar, taban yer değiştirmeleri (base relocations) ve hata ayıklama verisi çözülmez, kendi bölümlerinin içinde kalır.',
    ),
  },
  {
    q: t('Which file types use the PE format?', 'Hangi dosya türleri PE formatını kullanır?'),
    a: t(
      'Every Windows executable image is a PE file, whatever its extension: .exe programs, .dll libraries, .sys drivers, .ocx ActiveX controls, .cpl Control Panel items and .scr screen savers. .mui files are resource-only DLLs that hold translated text, and .efi files are UEFI applications in PE32+ form. .NET assemblies are PE files too, with a CLR header in data directory 14. Object files (.obj) are plain COFF, not PE, and .lib files are archives of COFF objects: neither has a DOS header or a "PE\\0\\0" signature.',
      'Uzantısı ne olursa olsun her Windows çalıştırılabilir kalıbı bir PE dosyasıdır: .exe programlar, .dll kütüphaneler, .sys sürücüler, .ocx ActiveX denetimleri, .cpl Denetim Masası öğeleri ve .scr ekran koruyucular. .mui dosyaları çevrilmiş metin tutan, yalnızca kaynak içeren DLL’lerdir; .efi dosyaları PE32+ biçimindeki UEFI uygulamalarıdır. .NET derlemeleri de PE dosyasıdır; 14. veri dizininde bir CLR başlığı taşırlar. Nesne dosyaları (.obj) PE değil düz COFF’tur; .lib dosyaları da COFF nesnelerinden oluşan arşivlerdir: ikisinde de DOS başlığı ya da "PE\\0\\0" imzası yoktur.',
    ),
  },
  {
    q: t('How do I tell a DLL from an EXE?', 'Bir DLL’i bir EXE’den nasıl ayırırım?'),
    a: t(
      'Read the Characteristics field of the COFF header, 22 bytes after the start of the PE signature. Bit 0x2000 (IMAGE_FILE_DLL) set means a DLL, and bit 0x0002 (IMAGE_FILE_EXECUTABLE_IMAGE) is set in both. The Subsystem field of the optional header then shows what kind of image it is: 1 native (drivers), 2 Windows GUI, 3 console, 10 EFI application. The sample has Characteristics 0x0022 and Subsystem 3, so it is a console EXE.',
      'PE imzasının başlangıcından 22 byte sonraki COFF başlığının Characteristics alanını okuyun. 0x2000 biti (IMAGE_FILE_DLL) açıksa dosya bir DLL’dir; 0x0002 biti (IMAGE_FILE_EXECUTABLE_IMAGE) ikisinde de açıktır. İsteğe bağlı başlığın Subsystem alanı da kalıbın türünü gösterir: 1 yerel (sürücüler), 2 Windows GUI, 3 konsol, 10 EFI uygulaması. Örnekte Characteristics 0x0022, Subsystem 3’tür; yani dosya bir konsol EXE’sidir.',
    ),
  },
];
