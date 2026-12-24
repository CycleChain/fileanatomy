import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a COFF .obj file?', 'COFF .obj dosyası nedir?'),
    a: t(
      'The result of compiling one source file for Windows, before linking. It holds machine code and data in sections, a table of the functions and variables it defines or needs, and a list of the places where addresses are still missing. The linker joins such objects and libraries into an EXE or DLL.',
      'Windows için derlenen tek bir kaynak dosyanın bağlanmadan önceki sonucudur. Makine kodunu ve verileri bölümlerde, tanımladığı ya da ihtiyaç duyduğu fonksiyon ve değişkenleri bir tabloda, adresi henüz bilinmeyen yerleri de bir listede tutar. Bağlayıcı böyle nesneleri ve kütüphaneleri EXE ya da DLL olarak birleştirir.',
    ),
  },
  {
    q: t('Is my .obj file a 3D model or a compiled object?', '.obj dosyam 3D model mi, derlenmiş nesne mi?'),
    a: t(
      'Open it in a text editor. A Wavefront OBJ model is readable text with lines that start with v, vn or f. A COFF object is binary, and for x64 its first two bytes are 64 86, for 32-bit x86 4C 01, for ARM64 64 AA. The two formats have nothing in common but the extension; this site recognises both by their content.',
      'Bir metin düzenleyicide açın. Wavefront OBJ modeli, v, vn ya da f ile başlayan satırlardan oluşan okunur bir metindir. COFF nesnesi ise ikilidir; ilk iki byte’ı x64 için 64 86, 32 bit x86 için 4C 01, ARM64 için 64 AA olur. İki biçimin uzantıdan başka ortak yanı yoktur; bu site ikisini de içeriğinden tanır.',
    ),
  },
  {
    q: t('Can I run or open an .obj file directly?', '.obj dosyasını doğrudan çalıştırabilir miyim?'),
    a: t(
      'No. Its code still has empty addresses and it may call functions from other files, so Windows cannot start it. Link it first, for example with link.exe or lld-link. To look inside, open it on this page: the Disassembly panel shows x86 and ARM64 code. In a terminal, dumpbin /all file.obj lists the headers and tables and dumpbin /disasm file.obj the code; llvm-readobj and llvm-objdump -d do the same.',
      'Hayır. Kodundaki bazı adresler henüz boştur ve başka dosyalardaki fonksiyonları çağırıyor olabilir; bu yüzden Windows onu başlatamaz. Önce link.exe ya da lld-link gibi bir bağlayıcıyla bağlanması gerekir. İçine bakmak için dosyayı bu sayfada açın: Disassembly paneli x86 ve ARM64 kodunu gösterir. Terminalde dumpbin /all dosya.obj başlıkları ve tabloları, dumpbin /disasm dosya.obj ise kodu listeler; llvm-readobj ve llvm-objdump -d de aynı işi görür.',
    ),
  },
  {
    q: t('What does /bigobj change in the file?', '/bigobj dosyada neyi değiştirir?'),
    a: t(
      'An ordinary object counts its sections in 16 bits, which large C++ files with many templates can exceed. With /bigobj the file starts with 00 00 FF FF, a longer header counts sections in 32 bits, and each symbol record has 20 bytes instead of 18. The sections and relocations stay as they were.',
      'Sıradan bir nesne bölümlerini 16 bitle sayar; çok sayıda şablon içeren büyük C++ dosyaları bu sınırı aşabilir. /bigobj ile dosya 00 00 FF FF ile başlar, daha uzun bir başlık bölümleri 32 bitle sayar ve her sembol kaydı 18 yerine 20 byte olur. Bölümler ve yeniden konumlamalar aynı kalır.',
    ),
  },
  {
    q: t('What is the .drectve section?', '.drectve bölümü nedir?'),
    a: t(
      'Text with options for the linker. #pragma comment(lib, "user32") in C puts a /DEFAULTLIB option for user32 there, and __declspec(dllexport) adds /EXPORT. The linker reads the text as if it stood on its command line and does not copy it into the program.',
      'Bağlayıcı için seçenekler içeren bir metindir. C kodundaki #pragma comment(lib, "user32") satırı buraya user32 için bir /DEFAULTLIB seçeneği yazar, __declspec(dllexport) ise /EXPORT ekler. Bağlayıcı bu metni kendi komut satırında yazılmış gibi okur ve programa kopyalamaz.',
    ),
  },
  {
    q: t('Are all members of a .lib file COFF objects?', '.lib dosyasının bütün üyeleri COFF nesnesi midir?'),
    a: t(
      'In a static library, usually yes. An import library, which only describes a DLL, holds mostly import records: 20 bytes, then the name of a function and of the DLL. They start with 00 00 FF FF and have no code. The .lib file itself is an ar archive; open it here and its members are listed in the Contents tab.',
      'Statik kütüphanede çoğunlukla evet. Yalnızca bir DLL’i tarif eden içe aktarma kütüphanesinde ise çoğunlukla içe aktarma kayıtları bulunur: 20 byte, ardından bir fonksiyonun ve DLL’in adı. Bunlar 00 00 FF FF ile başlar ve kod içermez. .lib dosyasının kendisi bir ar arşividir; burada açtığınızda üyeleri İçerik sekmesinde listelenir.',
    ),
  },
];
