import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an ELF file?', 'Bir ELF dosyası nasıl tanınır?'),
    a: t(
      'An ELF file starts at offset 0 with the four bytes 7F 45 4C 46, that is 0x7F followed by ASCII "ELF". The next bytes of e_ident give the class at offset 4 (1 = 32-bit, 2 = 64-bit) and the byte order at offset 5 (1 = little-endian, 2 = big-endian).',
      'ELF dosyası ofset 0’da 7F 45 4C 46 byte’larıyla, yani 0x7F ve ardından ASCII "ELF" ile başlar. e_ident’in sonraki byte’ları 4. ofsette sınıfı (1 = 32 bit, 2 = 64 bit), 5. ofsette byte sırasını (1 = little-endian, 2 = big-endian) verir.',
    ),
  },
  {
    q: t('What is the structure of an ELF file?', 'Bir ELF dosyasının yapısı nasıldır?'),
    a: t(
      'A fixed ELF header (52 bytes for 32-bit, 64 bytes for 64-bit) points to two tables: the program header table, which describes the segments the loader maps into memory, and the section header table, which describes sections such as .text, .data and .symtab for linkers and debuggers. Linking needs the section header table and loading needs the program header table, so each is optional in files that serve only the other purpose.',
      'Sabit bir ELF başlığı (32 bitte 52 byte, 64 bitte 64 byte) iki tabloya işaret eder: yükleyicinin belleğe eşlediği segmentleri anlatan program başlık tablosu ve bağlayıcılar ile hata ayıklayıcılar için .text, .data, .symtab gibi bölümleri anlatan bölüm başlık tablosu. Bağlama için bölüm başlık tablosu, yükleme için program başlık tablosu gerekir; bu yüzden yalnızca diğer amaca hizmet eden dosyalarda her biri isteğe bağlıdır.',
    ),
  },
  {
    q: t('Is ELF little-endian or big-endian?', 'ELF little-endian mı, big-endian mı?'),
    a: t(
      'Either: the EI_DATA byte at offset 5 sets the byte order for every multi-byte field after e_ident. x86, x86-64 and most ARM and RISC-V files are little-endian, while s390x and many MIPS, PowerPC and SPARC files are big-endian.',
      'İkisi de olabilir: 5. ofsetteki EI_DATA byte’ı, e_ident’ten sonraki tüm çok byte’lı alanların byte sırasını belirler. x86, x86-64 ve çoğu ARM ile RISC-V dosyası little-endian, s390x ile birçok MIPS, PowerPC ve SPARC dosyası big-endian’dır.',
    ),
  },
  {
    q: t('What kinds of ELF files are there?', 'Hangi tür ELF dosyaları vardır?'),
    a: t(
      'The e_type field tells them apart: 1 ET_REL is a relocatable object file (.o), 2 ET_EXEC a fixed-address executable, 3 ET_DYN a shared object (.so) or position-independent executable, and 4 ET_CORE a core dump. Most modern Linux programs are PIE and therefore show as ET_DYN.',
      'e_type alanı bunları ayırır: 1 ET_REL yeniden konumlandırılabilir nesne dosyası (.o), 2 ET_EXEC sabit adresli çalıştırılabilir dosya, 3 ET_DYN paylaşımlı nesne (.so) ya da konumdan bağımsız çalıştırılabilir dosya, 4 ET_CORE ise bellek dökümüdür. Modern Linux programlarının çoğu PIE olduğundan ET_DYN görünür.',
    ),
  },
  {
    q: t('Does ELF have a checksum?', 'ELF’in bir sağlaması var mı?'),
    a: t(
      'No: the ELF header and tables contain no checksum, and the loader does not verify file contents. Integrity is checked outside the format, for example by package manager hashes or signatures.',
      'Hayır: ELF başlığında ve tablolarında sağlama yoktur, yükleyici de dosya içeriğini doğrulamaz. Bütünlük biçimin dışında, örneğin paket yöneticisinin özetleri ya da imzalarıyla denetlenir.',
    ),
  },
  {
    q: t('What are the size limits of ELF?', 'ELF’in boyut sınırları nelerdir?'),
    a: t(
      'ELF32 uses 32-bit offsets and addresses, so it is limited to 4 GiB, while ELF64 uses 64-bit ones. e_phnum and e_shnum are 16-bit: with 0xFFFF or more program headers e_phnum is PN_XNUM (0xFFFF) and the real count is in sh_info of section header 0, and with 0xFF00 or more sections e_shnum is 0 and the count is in its sh_size.',
      'ELF32 32 bitlik ofset ve adresler kullandığı için 4 GiB ile sınırlıdır, ELF64 ise 64 bitlik değerler kullanır. e_phnum ve e_shnum 16 bittir: 0xFFFF ya da daha fazla program başlığı varsa e_phnum PN_XNUM (0xFFFF) olur ve gerçek sayı 0 numaralı bölüm başlığının sh_info alanına yazılır; 0xFF00 ya da daha fazla bölüm varsa e_shnum 0 olur ve sayı aynı başlığın sh_size alanında durur.',
    ),
  },
  {
    q: t('What is the difference between ELF and PE?', 'ELF ile PE arasındaki fark nedir?'),
    a: t(
      'ELF is the executable format of Linux and most Unix systems and starts with 7F 45 4C 46; PE is the Windows format, starting with the MZ DOS header and a "PE\\0\\0" signature at the offset stored at 0x3C. PE’s optional header has a CheckSum field, which Windows checks mainly for drivers; ELF has no checksum field.',
      'ELF, Linux ve çoğu Unix sisteminin çalıştırılabilir biçimidir ve 7F 45 4C 46 ile başlar; PE ise Windows biçimidir, MZ DOS başlığıyla başlar ve 0x3C’de saklanan ofsette bir "PE\\0\\0" imzası taşır. PE’nin isteğe bağlı başlığında Windows’un özellikle sürücülerde denetlediği bir CheckSum alanı vardır; ELF’te sağlama alanı yoktur.',
    ),
  },
  {
    q: t('Can I inspect an ELF file on this site?', 'Bir ELF dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open it here to see e_ident, the ELF header, the program headers, the section headers named from .shstrtab and each section’s contents, all mapped to their bytes; the file never leaves your browser. The site shows at most 256 program headers and 512 sections, and shows symbol and relocation tables as one field per section rather than entry by entry.',
      'Evet: dosyayı burada açtığınızda e_ident, ELF başlığı, program başlıkları, adları .shstrtab’dan okunan bölüm başlıkları ve her bölümün içeriği byte’larına eşlenmiş olarak görünür; dosya tarayıcınızdan hiç çıkmaz. Site en çok 256 program başlığı ve 512 bölüm gösterir; sembol ve yeniden konumlandırma tablolarını kayıt kayıt değil, bölüm başına tek alan olarak gösterir.',
    ),
  },
  {
    q: t('What do the 16 bytes of e_ident mean?', 'e_ident’in 16 byte’ı ne anlama gelir?'),
    a: t(
      'Bytes 0 to 3 are the magic 7F 45 4C 46. Byte 4, EI_CLASS, is 1 for 32-bit and 2 for 64-bit. Byte 5, EI_DATA, is 1 for little-endian and 2 for big-endian. Byte 6, EI_VERSION, is always 1. Byte 7, EI_OSABI, names the ABI: 0 System V, 3 GNU/Linux, 9 FreeBSD. Byte 8 is the ABI version and bytes 9 to 15 are zero padding. The sample starts 7F 45 4C 46 02 01 01 00: a 64-bit, little-endian, version 1, System V file.',
      '0 ile 3 arasındaki byte’lar 7F 45 4C 46 sihirli sayısıdır. 4. byte, EI_CLASS, 32 bit için 1, 64 bit için 2’dir. 5. byte, EI_DATA, little-endian için 1, big-endian için 2’dir. 6. byte, EI_VERSION, her zaman 1’dir. 7. byte, EI_OSABI, ABI’yi adlandırır: 0 System V, 3 GNU/Linux, 9 FreeBSD. 8. byte ABI sürümüdür; 9 ile 15 arasındaki byte’lar sıfır dolgudur. Örnek 7F 45 4C 46 02 01 01 00 ile başlar: 64 bit, little-endian, sürüm 1, System V bir dosya.',
    ),
  },
  {
    q: t('How do I tell which CPU an ELF file is for?', 'Bir ELF dosyasının hangi işlemci için olduğunu nasıl anlarım?'),
    a: t(
      'Read e_machine, the 16-bit field at offset 18, in the byte order set by EI_DATA. Common values are 0x03 for x86, 0x3E for x86-64, 0x28 for 32-bit ARM, 0xB7 for AArch64, 0xF3 for RISC-V, 0x08 for MIPS, 0x15 for 64-bit PowerPC and 0x16 for s390x. The sample has 3E 00 at offset 18, so it is an x86-64 executable.',
      'EI_DATA’nın belirlediği byte sırasıyla 18. konumdaki 16 bitlik e_machine alanını okuyun. Sık görülen değerler: x86 için 0x03, x86-64 için 0x3E, 32 bit ARM için 0x28, AArch64 için 0xB7, RISC-V için 0xF3, MIPS için 0x08, 64 bit PowerPC için 0x15 ve s390x için 0x16. Örnekte 18. konumda 3E 00 vardır; yani dosya bir x86-64 çalıştırılabilir dosyasıdır.',
    ),
  },
];
