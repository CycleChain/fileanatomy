// Well-known byte values that are not file signatures: fill patterns, byte order marks, markers inside
// formats. Curated by hand; where each one really occurs is found at build time in samples/ (src/site/dict.ts).
import type { T } from '../core/i18n';

export interface Pattern {
  slug: string;
  name: (t: T) => string;
  /** The byte values, lowercase hex without spaces; the first is the canonical one, the rest are variants (other byte order). */
  hex: string[];
  /** Only counts at offset 0 of a file or at the start of a text field (byte order marks). */
  start?: true;
  /** Field names (English) an occurrence should sit in, when one does; otherwise the first occurrence is shown. */
  prefer?: RegExp;
  /** Answer-first definition: what the bytes are, in one quotable sentence, then context. */
  what: (t: T) => string;
  /** Where it turns up and how to tell it from a chance match. */
  where: (t: T) => string;
  /** Format keys it belongs to or is often seen in. */
  keys: string[];
  /** Glossary slugs. */
  terms: string[];
}

export const PATTERNS: Pattern[] = [
  {
    slug: 'cafebabe', name: () => 'CAFEBABE', hex: ['cafebabe'], keys: ['class', 'macho'], terms: ['magic-number', 'endianness'],
    what: (t) => t(
      'CA FE BA BE is the magic number of a compiled Java class file, stored big-endian at offset 0 and followed by the class file’s minor and major version. The same four bytes also open a Mach-O universal (fat) binary that holds code for several CPU types.',
      'CA FE BA BE, derlenmiş bir Java class dosyasının sihirli sayısıdır; 0 ofsetinde big-endian olarak durur ve ardından class dosyasının alt ve üst sürümü gelir. Aynı dört byte, birden çok işlemci türü için kod taşıyan Mach-O evrensel (fat) ikililerini de açar.'),
    where: (t) => t(
      'To tell the two apart, read the next four bytes. A class file has its minor and major version there, and the major version is 45 or higher. A fat Mach-O has the number of architectures, a small number such as 00 00 00 02.',
      'İkisini ayırmak için sonraki dört byte’a bakın. Class dosyasında orada alt ve ana sürüm vardır ve ana sürüm 45 ya da daha büyüktür. Fat Mach-O’da ise mimari sayısı durur; 00 00 00 02 gibi küçük bir sayı.'),
  },
  {
    slug: 'feedface', name: () => 'FEEDFACE / FEEDFACF', hex: ['feedface', 'cefaedfe', 'feedfacf', 'cffaedfe'], keys: ['macho'], terms: ['magic-number', 'endianness', 'load-command'],
    what: (t) => t(
      'FE ED FA CE and FE ED FA CF are the Mach-O magic numbers for 32-bit and 64-bit programs on Apple platforms. A little-endian file stores them byte-swapped, so an arm64 or x86-64 Mach-O starts with CF FA ED FE.',
      'FE ED FA CE ve FE ED FA CF, Apple platformlarında 32 ve 64 bit programların Mach-O sihirli sayılarıdır. Little-endian bir dosya bunları ters sırada saklar; bu yüzden arm64 ya da x86-64 Mach-O dosyası CF FA ED FE ile başlar.'),
    where: (t) => t(
      'The last byte says the word size: CE for 32-bit, CF for 64-bit. The byte order of the four bytes says the byte order of every later header field. Load commands follow the 28- or 32-byte header.',
      'Son byte kelime boyunu söyler: 32 bit için CE, 64 bit için CF. Dört byte’ın sırası, sonraki tüm başlık alanlarının byte sırasını da söyler. 28 ya da 32 byte’lık başlığın ardından yükleme komutları gelir.'),
  },
  {
    slug: 'deadbeef', name: () => 'DEADBEEF', hex: ['deadbeef', 'efbeadde'], keys: [], terms: ['endianness'],
    what: (t) => t(
      'DE AD BE EF is a hexspeak filler value: programmers write 0xDEADBEEF into memory or into fields so that uninitialised or freed data stands out in a hex dump. Stored as a little-endian 32-bit integer it appears as EF BE AD DE.',
      'DE AD BE EF bir hexspeak dolgu değeridir: programcılar 0xDEADBEEF’i belleğe ya da alanlara yazar, böylece başlatılmamış ya da serbest bırakılmış veri hex dökümünde göze çarpar. Little-endian 32 bit tamsayı olarak saklandığında EF BE AD DE görünür.'),
    where: (t) => t(
      'It is not the signature of any format. In a file it usually marks a placeholder, a test value or memory copied into a dump. Four bytes can also occur by chance inside compressed data, so check the field it sits in.',
      'Hiçbir formatın imzası değildir. Bir dosyada genellikle yer tutucuyu, test değerini ya da dökümün içine kopyalanmış belleği gösterir. Dört byte sıkıştırılmış verinin içinde tesadüfen de çıkabilir; içinde durduğu alana bakın.'),
  },
  {
    slug: 'baadf00d', name: () => 'BAADF00D', hex: ['baadf00d', '0df0adba'], keys: ['pe'], terms: ['endianness'],
    what: (t) => t(
      'BA AD F0 0D (0xBAADF00D) marks heap memory that was allocated but never initialised, in Windows heaps running with debugging enabled. As a little-endian 32-bit value it is stored as 0D F0 AD BA.',
      'BA AD F0 0D (0xBAADF00D), hata ayıklama açık çalışan Windows heap’lerinde ayrılmış ama hiç başlatılmamış belleği işaretler. Little-endian 32 bit değer olarak 0D F0 AD BA diye saklanır.'),
    where: (t) => t(
      'Seen in crash dumps and in data a program wrote out without setting it first. A file that contains it was usually built from memory that should have been cleared.',
      'Çökme dökümlerinde ve bir programın önce değer vermeden dışarı yazdığı verilerde görülür. Bunu içeren bir dosya genellikle temizlenmesi gereken bellekten üretilmiştir.'),
  },
  {
    slug: 'int3-padding', name: (t) => t('CC int3 padding', 'CC int3 dolgusu'), hex: ['cccccccc'], keys: ['pe', 'elf', 'coff'], terms: ['padding', 'alignment', 'section'],
    what: (t) => t(
      'A run of CC bytes (CC CC CC CC …) is a run of x86 INT3 breakpoint instructions (opcode CC), the filler compilers put in the gaps between functions. A jump into the padding stops in the debugger instead of running on; MSVC debug builds also fill uninitialised stack memory with 0xCC.',
      'Ardışık CC byte’ları (CC CC CC CC …) ardışık x86 INT3 kesme noktası komutlarıdır (işlem kodu CC); derleyiciler fonksiyonlar arasındaki boşlukları bununla doldurur. Dolguya yapılan bir atlama çalışmaya devam etmek yerine hata ayıklayıcıda durur. MSVC hata ayıklama derlemeleri başlatılmamış yığın belleğini de 0xCC ile doldurur.'),
    where: (t) => t(
      'In a program it sits inside the code section, after a return instruction and up to the next 16-byte boundary. Elsewhere, for example in an image, a CC run is just pixel data.',
      'Bir programda kod bölümünün içinde, bir dönüş komutundan sonra ve bir sonraki 16 byte sınırına kadar durur. Başka yerlerde, örneğin bir görselde, CC dizisi yalnızca piksel verisidir.'),
  },
  {
    slug: 'cdcdcdcd', name: () => 'CDCDCDCD', hex: ['cdcdcdcd'], keys: [], terms: [],
    what: (t) => t(
      'CD CD CD CD fills heap memory that the Microsoft C runtime’s debug heap has just handed out with malloc or new, before the program writes to it.',
      'CD CD CD CD, Microsoft C çalışma zamanının hata ayıklama heap’inin malloc ya da new ile yeni verdiği belleği, program ona yazmadan önce doldurur.'),
    where: (t) => t(
      'Reading CD bytes in a dump or in written data means a value was used before it was set. Release builds do not fill memory, so the pattern points to a debug build.',
      'Bir dökümde ya da yazılmış veride CD byte’ları görmek, bir değerin atanmadan kullanıldığını gösterir. Sürüm derlemeleri belleği doldurmaz; desen bir hata ayıklama derlemesine işaret eder.'),
  },
  {
    slug: 'fdfdfdfd', name: () => 'FDFDFDFD', hex: ['fdfdfdfd'], keys: [], terms: ['padding'],
    what: (t) => t(
      'FD FD FD FD is the “no man’s land” guard the Microsoft debug heap puts on both sides of every allocation; when the runtime later finds these bytes changed, a buffer overrun or underrun happened.',
      'FD FD FD FD, Microsoft hata ayıklama heap’inin her ayırmanın iki yanına koyduğu “sahipsiz bölge” korumasıdır; çalışma zamanı bu byte’ları değişmiş bulursa bir taşma ya da alt taşma olmuştur.'),
    where: (t) => t(
      'Four guard bytes sit right before and right after the user’s block. Seeing them in a file means heap memory, guards included, was written out.',
      'Dört koruma byte’ı kullanıcı bloğunun hemen önünde ve arkasında durur. Bunları bir dosyada görmek, korumalarıyla birlikte heap belleğinin dışarı yazıldığını gösterir.'),
  },
  {
    slug: 'dddddddd', name: () => 'DDDDDDDD', hex: ['dddddddd'], keys: [], terms: [],
    what: (t) => t(
      'DD DD DD DD (“dead”) fills memory the Microsoft debug heap has freed, so a pointer that is used after free reads an obvious value.',
      'DD DD DD DD (“dead”), Microsoft hata ayıklama heap’inin serbest bıraktığı belleği doldurur; serbest bırakıldıktan sonra kullanılan bir işaretçi böylece belirgin bir değer okur.'),
    where: (t) => t(
      'A pointer or length made of DD bytes in a crash dump is a use-after-free.',
      'Bir çökme dökümünde DD byte’larından oluşan bir işaretçi ya da uzunluk, serbest bırakıldıktan sonra kullanım hatasıdır.'),
  },
  {
    slug: 'feeefeee', name: () => 'FEEEFEEE', hex: ['feeefeee', 'eefeeefe'], keys: [], terms: [],
    what: (t) => t(
      'FE EE FE EE is the value Windows HeapFree writes over freed heap memory when the heap runs with debugging enabled. As a little-endian 32-bit value it is stored as EE FE EE FE.',
      'FE EE FE EE, Windows HeapFree’nin hata ayıklama açıkken serbest bırakılan heap belleğinin üzerine yazdığı değerdir. Little-endian 32 bit değer olarak EE FE EE FE diye saklanır.'),
    where: (t) => t(
      'It works like DD DD DD DD one level lower, in the operating system heap rather than the C runtime.',
      'DD DD DD DD gibi çalışır, ama bir katman aşağıda: C çalışma zamanında değil, işletim sisteminin heap’inde.'),
  },
  {
    slug: 'abababab', name: () => 'ABABABAB', hex: ['abababab'], keys: [], terms: [],
    what: (t) => t(
      'AB AB AB AB is the guard Windows HeapAlloc places after an allocated block when heap debugging is on; it lets the heap check catch writes past the end.',
      'AB AB AB AB, heap hata ayıklaması açıkken Windows HeapAlloc’un ayrılan bloğun arkasına koyduğu korumadır; heap denetimi sonun ötesine yazmayı bununla yakalar.'),
    where: (t) => t(
      'It follows the user block, so in a dump it marks where an allocation ended.',
      'Kullanıcı bloğunun arkasından gelir; bir dökümde ayırmanın nerede bittiğini gösterir.'),
  },
  {
    slug: 'utf-8-bom', name: (t) => t('UTF-8 byte order mark (ï»¿, %EF%BB%BF)', 'UTF-8 byte sırası işareti (BOM, ï»¿, %EF%BB%BF)'), hex: ['efbbbf'], start: true, keys: ['svg', 'gltf'], terms: ['bom'],
    what: (t) => t(
      'EF BB BF (shown as ï»¿ when misread, %EF%BB%BF in a URL) at the very start of a text file is the UTF-8 byte order mark: the character U+FEFF encoded in UTF-8, which says the text is UTF-8.',
      'Bir metin dosyasının en başındaki EF BB BF (yanlış okununca ï»¿, URL’de %EF%BB%BF görünür), UTF-8 byte sırası işaretidir (BOM): U+FEFF karakterinin UTF-8 kodlaması; metnin UTF-8 olduğunu söyler.'),
    where: (t) => t(
      'UTF-8 has no byte order, so the mark only names the encoding. Many parsers skip it, but some refuse it: a JSON or XML reader that does not expect it sees three bytes before the first character. A program that reads the file as Windows-1252 or Latin-1 shows the mark as ï»¿, one that reads it as Windows-1251 shows п»ї. In a URL it appears as %EF%BB%BF, often because the address was copied from a file saved with a BOM; delete those nine characters from the address. To remove it from a file, save the file as UTF-8 without BOM, or drop the first three bytes when they are EF BB BF.',
      'UTF-8’in byte sırası yoktur; işaret yalnızca kodlamayı adlandırır. Çoğu ayrıştırıcı onu atlar ama bazıları reddeder: onu beklemeyen bir JSON ya da XML okuyucu ilk karakterden önce üç byte görür. Dosyayı Windows-1252 ya da Latin-1 olarak okuyan bir program işareti ï»¿, Windows-1251 olarak okuyan п»ї diye gösterir. URL içinde %EF%BB%BF olarak görünür; çoğu zaman adres BOM’lu bir dosyadan kopyalanmıştır, bu dokuz karakteri adresten silin. Dosyadan kaldırmak için dosyayı BOM’suz UTF-8 olarak kaydedin ya da EF BB BF ise ilk üç byte’ı silin.'),
  },
  {
    slug: 'utf-16le-bom', name: (t) => t('UTF-16 LE byte order mark', 'UTF-16 LE byte sırası işareti'), hex: ['fffe'], start: true, keys: [], terms: ['bom', 'endianness'],
    what: (t) => t(
      'FF FE at the start of a text says it is UTF-16 in little-endian byte order: U+FEFF stored low byte first.',
      'Bir metnin başındaki FF FE, metnin little-endian byte sırasında UTF-16 olduğunu söyler: U+FEFF düşük byte önce saklanmıştır.'),
    where: (t) => t(
      'If the next two bytes are 00 00, the text is UTF-32 LE instead. Two bytes alone match by chance in binary data, so the mark counts only at the start of a text.',
      'Sonraki iki byte 00 00 ise metin UTF-32 LE’dir. İki byte ikili veride tesadüfen eşleşir; bu yüzden işaret yalnızca bir metnin başında sayılır.'),
  },
  {
    slug: 'utf-16be-bom', name: (t) => t('UTF-16 BE byte order mark', 'UTF-16 BE byte sırası işareti'), hex: ['feff'], start: true, keys: [], terms: ['bom', 'endianness'],
    what: (t) => t(
      'FE FF at the start of a text says it is UTF-16 in big-endian byte order: U+FEFF stored high byte first.',
      'Bir metnin başındaki FE FF, metnin big-endian byte sırasında UTF-16 olduğunu söyler: U+FEFF yüksek byte önce saklanmıştır.'),
    where: (t) => t(
      'U+FFFE is not a character, so a reader that sees FE FF where it expected FF FE knows to swap every pair of bytes.',
      'U+FFFE bir karakter değildir; FF FE beklediği yerde FE FF gören okuyucu her byte çiftini çevirmesi gerektiğini bilir.'),
  },
  {
    slug: 'utf-32le-bom', name: (t) => t('UTF-32 LE byte order mark', 'UTF-32 LE byte sırası işareti'), hex: ['fffe0000'], start: true, keys: [], terms: ['bom', 'endianness'],
    what: (t) => t('FF FE 00 00 at the start of a text says it is UTF-32 in little-endian byte order: each character takes four bytes, least significant byte first.', 'Bir metnin başındaki FF FE 00 00, metnin little-endian byte sırasında UTF-32 olduğunu söyler: her karakter dört byte tutar, en düşük anlamlı byte önce gelir.'),
    where: (t) => t('It begins like the UTF-16 LE mark, so a reader checks the third and fourth bytes before deciding.', 'UTF-16 LE işareti gibi başlar; okuyucu karar vermeden önce üçüncü ve dördüncü byte’a bakar.'),
  },
  {
    slug: 'utf-32be-bom', name: (t) => t('UTF-32 BE byte order mark', 'UTF-32 BE byte sırası işareti'), hex: ['0000feff'], start: true, keys: [], terms: ['bom', 'endianness'],
    what: (t) => t('00 00 FE FF at the start of a text says it is UTF-32 in big-endian byte order: each character takes four bytes, most significant byte first.', 'Bir metnin başındaki 00 00 FE FF, metnin big-endian byte sırasında UTF-32 olduğunu söyler: her karakter dört byte tutar, en yüksek anlamlı byte önce gelir.'),
    where: (t) => t('Rare in files; the leading zero bytes also make it easy to confuse with padding when it is not at offset 0.', 'Dosyalarda nadirdir; baştaki sıfır byte’ları, 0 ofsetinde değilken dolguyla karıştırılmasını kolaylaştırır.'),
  },
  {
    slug: 'zero-padding', name: (t) => t('00 zero padding', '00 sıfır dolgusu'), hex: ['00'.repeat(16)], prefer: /pad|reserved|unused|system area/i, keys: ['tar', 'iso', 'pe', 'flac', 'dicom', 'vpp', 'gtvol', 'rf64', 'udf', 'mca'], terms: ['padding', 'alignment', 'sector'],
    what: (t) => t(
      'A run of 00 bytes (00 00 00 00 …) is padding: filler that moves the next structure to an aligned offset or fills a fixed-size block. tar pads every entry to 512 bytes and a PE file pads each section to its FileAlignment with zeros.',
      'Ardışık 00 byte’ları (00 00 00 00 …) dolgudur: sonraki yapıyı hizalı bir ofsete taşıyan ya da sabit boyutlu bir bloğu dolduran boşluk. tar her kaydı 512 byte’a, PE dosyası her bölümü FileAlignment değerine sıfırlarla tamamlar.'),
    where: (t) => t(
      'Zeros are also real values (a count of 0, an empty name), so the structure around them decides: padding is what the format’s sizes and offsets skip over.',
      'Sıfırlar gerçek değer de olabilir (0 sayısı, boş bir ad); bu yüzden karar çevredeki yapıya kalır: dolgu, formatın boyut ve ofsetlerinin atladığı kısımdır.'),
  },
  {
    slug: 'ff-padding', name: (t) => t('FF padding', 'FF dolgusu'), hex: ['ff'.repeat(16)], prefer: /pad|reserved|unused|toc|difat/i, keys: ['mp3', 'msi'], terms: ['padding'],
    what: (t) => t(
      'A run of FF bytes (FF FF FF FF …) is the other common filler: erased flash memory reads as FF, and some formats use FF to mean “unused” or “none”, for example the free DIFAT slots of a Compound File (MSI) header.',
      'Ardışık FF byte’ları (FF FF FF FF …) diğer yaygın dolgudur: silinmiş flash bellek FF okunur ve bazı formatlar “kullanılmıyor” ya da “yok” demek için FF kullanır; örneğin Compound File (MSI) başlığındaki boş DIFAT yuvaları.'),
    where: (t) => t(
      'FF FF FF FF read as a 32-bit integer is −1 or 0xFFFFFFFF, a frequent “no value” marker, so a short run is often a field, not padding. In an RF64 audio file it means that the real size is in the ds64 chunk.',
      'FF FF FF FF 32 bit tamsayı olarak −1 ya da 0xFFFFFFFF’tir ve sık kullanılan bir “değer yok” işaretidir; bu yüzden kısa bir dizi çoğu zaman dolgu değil bir alandır. RF64 ses dosyasında gerçek boyutun ds64 bloğunda olduğunu söyler.'),
  },
  {
    slug: 'nop-sled', name: (t) => t('90 NOP sled', '90 NOP kızağı'), hex: ['90'.repeat(8)], keys: ['pe', 'elf'], terms: ['padding'],
    what: (t) => t(
      'A run of 90 bytes (90 90 90 90 …) is a run of x86 NOP instructions, which the processor executes without doing anything except moving on to the next byte. Assemblers use short NOP runs to align code; a long run in front of injected code is a “NOP sled” that lets an exploit land anywhere and slide into its payload.',
      'Ardışık 90 byte’ları (90 90 90 90 …) ardışık x86 NOP komutlarıdır; işlemci bunları hiçbir şey yapmadan yürütür ve yalnızca bir sonraki byte’a geçer. Derleyiciler kodu hizalamak için kısa NOP dizileri kullanır; enjekte edilmiş kodun önündeki uzun bir dizi ise saldırının herhangi bir yere düşüp yüküne kaymasını sağlayan “NOP kızağı”dır.'),
    where: (t) => t(
      'Modern compilers align with multi-byte NOPs such as 0F 1F 00 or 66 0F 1F 44 00 00, so a long run of single 90 bytes in a program is unusual and worth a look.',
      'Modern derleyiciler 0F 1F 00 ya da 66 0F 1F 44 00 00 gibi çok byte’lı NOP’larla hizalar; bu yüzden bir programda tek byte’lık 90’lardan oluşan uzun bir dizi alışılmadıktır ve incelemeye değer.'),
  },
  {
    slug: 'zip-data-descriptor', name: (t) => t('ZIP data descriptor (PK 07 08)', 'ZIP veri tanımlayıcısı (PK 07 08)'), hex: ['504b0708'], keys: ['zip', 'docx', 'apk'], terms: ['crc-32', 'local-file-header'],
    what: (t) => t(
      '50 4B 07 08 (“PK\\x07\\x08”) starts a ZIP data descriptor: the CRC-32 and sizes of an entry, written after its data when the writer did not know them in advance.',
      '50 4B 07 08 (“PK\\x07\\x08”) bir ZIP veri tanımlayıcısını başlatır: yazıcı önceden bilmediğinde, bir kaydın CRC-32’si ve boyutları verisinden sonra yazılır.'),
    where: (t) => t(
      'Bit 3 of the local header’s general purpose flags says a descriptor follows. The signature itself is optional in the specification, so a reader must not rely on finding it.',
      'Yerel başlığın genel amaçlı bayraklarındaki 3. bit, ardından bir tanımlayıcı geldiğini söyler. İmzanın kendisi spesifikasyonda isteğe bağlıdır; okuyucu onu bulacağına güvenmemelidir.'),
  },
  {
    slug: 'zip-central-directory', name: (t) => t('ZIP central directory header (PK 01 02)', 'ZIP merkezi dizin başlığı (PK 01 02)'), hex: ['504b0102'], keys: ['zip', 'docx', 'xlsx', 'pptx', 'apk'], terms: ['central-directory'],
    what: (t) => t(
      '50 4B 01 02 (“PK\\x01\\x02”) starts one central directory record of a ZIP archive: the entry’s name, sizes, CRC-32 and the offset of its local header.',
      '50 4B 01 02 (“PK\\x01\\x02”), bir ZIP arşivinin merkezi dizinindeki tek bir kaydı başlatır: kaydın adı, boyutları, CRC-32’si ve yerel başlığının ofseti.'),
    where: (t) => t(
      'The records sit together near the end of the archive, one per entry, and the end of central directory record points to the first one.',
      'Kayıtlar arşivin sonuna yakın, her kayıt için bir tane olmak üzere art arda durur; merkezi dizin sonu kaydı ilkini gösterir.'),
  },
  {
    slug: 'zip-end-of-central-directory', name: (t) => t('ZIP end of central directory (PK 05 06)', 'ZIP merkezi dizin sonu (PK 05 06)'), hex: ['504b0506'], keys: ['zip', 'docx', 'xlsx', 'pptx', 'apk'], terms: ['central-directory', 'offset-table'],
    what: (t) => t(
      '50 4B 05 06 (“PK\\x05\\x06”) starts the end of central directory record, the 22-byte block at the end of a ZIP archive where a reader begins: it holds the entry count and the offset of the central directory.',
      '50 4B 05 06 (“PK\\x05\\x06”), bir ZIP arşivinin sonundaki 22 byte’lık merkezi dizin sonu kaydını başlatır; okuyucu buradan başlar: kayıt sayısını ve merkezi dizinin ofsetini tutar.'),
    where: (t) => t(
      'A comment of up to 65,535 bytes may follow it, so readers search backwards from the end. An empty ZIP file is only this record and starts with these bytes.',
      'Ardından 65.535 byte’a kadar bir yorum gelebilir; bu yüzden okuyucular sondan geriye doğru arar. Boş bir ZIP dosyası yalnızca bu kayıttan oluşur ve bu byte’larla başlar.'),
  },
  {
    slug: 'x86-64-prologue', name: (t) => t('x86-64 function prologue (55 48 89 E5)', 'x86-64 fonksiyon girişi (55 48 89 E5)'), hex: ['554889e5'], keys: ['macho', 'elf', 'pe'], terms: ['section', 'entry-point'],
    what: (t) => t(
      '55 48 89 E5 is the classic x86-64 function prologue: push rbp (55) then mov rbp, rsp (48 89 E5), which sets up a stack frame at the start of a function.',
      '55 48 89 E5 klasik x86-64 fonksiyon girişidir: push rbp (55) ve ardından mov rbp, rsp (48 89 E5); bir fonksiyonun başında yığın çerçevesini kurar.'),
    where: (t) => t(
      'Finding it at the start of the code section, or at an entry point, is a strong hint the bytes are x86-64 machine code. Optimised code often omits the frame pointer, so its absence proves nothing.',
      'Bunu kod bölümünün başında ya da bir giriş noktasında bulmak, byte’ların x86-64 makine kodu olduğuna güçlü bir işarettir. Optimize edilmiş kod çoğu zaman çerçeve işaretçisini atlar; yokluğu bir şey kanıtlamaz.'),
  },
];
