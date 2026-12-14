// Glossary of the binary-format terms the byte maps use. Definitions are curated; which formats and
// fields use a term is found at build time by matching the parsers' own field and group names
// (src/site/dict.ts), so the lists stay true to what the site actually maps.
import type { T } from '../core/i18n';
import type { Kind } from '../core/model';

/** Where a term shows up in a parsed sample: a format key, and an English field name, group name or kind. */
export interface Use {
  k?: string;
  f?: RegExp;
  g?: RegExp;
  kind?: Kind;
}

/** A small decoder shown on the term's page; the code is in src/site/decode.ts. */
export type Demo = 'leb128' | 'endian' | 'crc32' | 'adler32' | 'entropy' | 'fourcc' | 'unixtime' | 'dosdate';

export interface Term {
  slug: string;
  name: (t: T) => string;
  /** Other names people search for. */
  also?: string[];
  /** Answer-first definition with an example in hex. */
  def: (t: T) => string;
  /** How the term works in real files, beyond the definition: the “In practice” section of its page. */
  more?: (t: T) => string;
  uses: Use[];
  demo?: Demo;
  /** Related glossary slugs. */
  see?: string[];
}

const ZIPS = ['zip', 'docx', 'xlsx', 'pptx', 'apk'];
const zips = (u: Omit<Use, 'k'>): Use[] => ZIPS.map((k) => ({ k, ...u }));

export const TERMS: Term[] = [
  {
    slug: 'endianness', name: (t) => t('Endianness (byte order)', 'Endianness (byte sırası)'), also: ['byte order', 'little-endian', 'big-endian'], demo: 'endian', see: ['bom', 'magic-number'],
    def: (t) => t(
      'Endianness is the order in which the bytes of a multi-byte number are stored: little-endian puts the lowest byte first, so the 32-bit value 1 is 01 00 00 00, and big-endian puts the highest byte first, 00 00 00 01. Every format fixes one order or stores a flag that says which.',
      'Endianness, çok byte’lı bir sayının byte’larının saklanma sırasıdır: little-endian en düşük byte’ı öne koyar, 32 bit 1 değeri 01 00 00 00 olur; big-endian en yüksek byte’ı öne koyar, 00 00 00 01. Her format bir sırayı sabitler ya da hangisi olduğunu söyleyen bir bayrak saklar.'),
    uses: [{ f: /^(Byte order|Endianness|EI_DATA)$/ }],
  },
  {
    slug: 'leb128', name: () => 'LEB128', also: ['ULEB128', 'SLEB128', 'little endian base 128'], demo: 'leb128', see: ['varint', 'vlq'],
    def: (t) => t(
      'LEB128 (Little Endian Base 128) stores an integer in 7-bit groups, lowest group first, with the high bit of each byte set when another byte follows: E5 8E 26 decodes to 624485. WebAssembly encodes every count, size and index this way; signed LEB128 sign-extends from the last group.',
      'LEB128 (Little Endian Base 128) bir tamsayıyı 7 bitlik gruplar halinde, en düşük grup önce saklar; her byte’ın yüksek biti, ardından başka byte geldiğinde 1’dir: E5 8E 26, 624485 olarak çözülür. WebAssembly her sayıyı, boyutu ve indeksi böyle kodlar; işaretli LEB128 son gruptan işaret genişletir.'),
    uses: [{ k: 'wasm', f: /^(Section size|Count|Type index|Index|Body \d+ size|Item name length|\d+ (Module|Export) name length|Custom name length|Subsection size|Data size|Minimum|Maximum)$/ }],
  },
  {
    slug: 'varint', name: (t) => t('Variable-length integer (varint)', 'Değişken uzunluklu tamsayı (varint)'), also: ['vint', 'variable-length quantity'], demo: 'leb128', see: ['leb128', 'vlq', 'ebml'],
    def: (t) => t(
      'A varint is an integer stored in as few bytes as its value needs, with a marker that says where it ends: small numbers take one byte, so 05 is 5 while 96 01 is 150 in the LEB128 style. RAR 5 headers, 7-Zip headers and Matroska element sizes all use their own varint flavour.',
      'Varint, değerinin gerektirdiği kadar az byte’ta saklanan ve nerede bittiğini söyleyen bir işaret taşıyan tamsayıdır: küçük sayılar tek byte alır; LEB128 tarzında 05, 5’tir ve 96 01, 150’dir. RAR 5 başlıkları, 7-Zip başlıkları ve Matroska öğe boyutları kendi varint türlerini kullanır.'),
    uses: [{ k: 'rar', f: /^(Header size|Header type|Header flags|Archive flags|File flags|Unpacked size|Attributes|Compression|Host OS|Name length|Data size|End flags)$/ }, { k: 'sevenzip', f: /^(Property ID|Pack position|Pack streams|Pack sizes|Unpack sizes|File count|Property size|Files per folder|File sizes)$/ }, { k: 'mkv', f: /^Element size$/ }, { k: 'webm', f: /^Element size$/ }],
  },
  {
    slug: 'vlq', name: (t) => t('VLQ (variable-length quantity)', 'VLQ (değişken uzunluklu nicelik)'), also: ['variable-length quantity'], demo: 'leb128', see: ['varint', 'leb128'],
    def: (t) => t(
      'A VLQ stores an integer in 7-bit groups like LEB128 but highest group first, with the top bit set on every byte except the last: 81 00 is 128. Standard MIDI files use it for delta times and source maps use a base64 variant of it.',
      'VLQ bir tamsayıyı LEB128 gibi 7 bitlik gruplarla, ama en yüksek grup önce saklar; son byte dışında her byte’ın üst biti 1’dir: 81 00, 128’dir. Standart MIDI dosyaları zaman farkları için, kaynak haritaları ise base64 türevi için kullanır.'),
    uses: [],
  },
  {
    slug: 'magic-number', name: (t) => t('Magic number (file signature)', 'Sihirli sayı (dosya imzası)'), also: ['file signature', 'magic bytes'], see: ['fourcc', 'endianness'],
    def: (t) => t(
      'A magic number is a fixed byte sequence at a known offset that names a file’s format, such as 89 50 4E 47 at the start of every PNG or 7F 45 4C 46 at the start of every ELF program. Readers check it before trusting anything else in the file.',
      'Sihirli sayı, bilinen bir ofsette duran ve dosyanın formatını adlandıran sabit bir byte dizisidir; her PNG’nin başındaki 89 50 4E 47 ya da her ELF programının başındaki 7F 45 4C 46 gibi. Okuyucular dosyadaki başka hiçbir şeye güvenmeden önce onu denetler.'),
    uses: [{ kind: 'sig' }],
  },
  {
    slug: 'fourcc', name: () => 'FourCC', also: ['four-character code', 'chunk ID', 'box type'], demo: 'fourcc', see: ['chunk', 'box', 'riff'],
    def: (t) => t(
      'A FourCC is a four-byte code made of printable ASCII letters that names a chunk, box or codec, such as 49 48 44 52 (“IHDR”) in PNG or 66 74 79 70 (“ftyp”) in MP4. It is cheap to compare as one 32-bit integer and still readable in a hex dump.',
      'FourCC, bir bloğu, kutuyu ya da codec’i adlandıran, yazdırılabilir ASCII harflerden oluşan dört byte’lık bir koddur; PNG’deki 49 48 44 52 (“IHDR”) ya da MP4’teki 66 74 79 70 (“ftyp”) gibi. Tek bir 32 bit tamsayı olarak ucuzca karşılaştırılır ve hex dökümünde okunabilir kalır.'),
    uses: [{ f: /^(Chunk type|Chunk ID|Box type|FourCC|Form type|List type|Sub-chunk ID|Handler type|Block code|Stream type|Handler)$/ }, { k: 'icc', f: /^(Tag signature|Type signature|Device class|Colour space|Profile connection space)$/ }],
  },
  {
    slug: 'chunk', name: (t) => t('Chunk', 'Blok (chunk)'), also: ['block', 'segment'], see: ['fourcc', 'tlv', 'riff', 'box'],
    def: (t) => t(
      'A chunk is a self-describing block of a file: a length, a type code and the data, so a reader can skip types it does not know. A PNG chunk is a 4-byte big-endian length, a FourCC such as 49 44 41 54 (“IDAT”), the data and a CRC-32.',
      'Blok (chunk), dosyanın kendini tanımlayan bir parçasıdır: bir uzunluk, bir tür kodu ve veri; böylece okuyucu tanımadığı türleri atlayabilir. Bir PNG bloğu 4 byte’lık big-endian uzunluk, 49 44 41 54 (“IDAT”) gibi bir FourCC, veri ve bir CRC-32’den oluşur.'),
    uses: [{ g: /chunk$/i }, { k: 'max3ds', f: /^Chunk (ID|length)$/ }, { k: 'gltf', f: /^Chunk (length|type)$/ }],
  },
  {
    slug: 'box', name: (t) => t('Box (atom)', 'Kutu (atom)'), also: ['atom', 'ISO BMFF box'], see: ['fourcc', 'chunk'],
    def: (t) => t(
      'A box, called an atom in QuickTime, is the building block of MP4, MOV, AVIF and HEIF files: a 32-bit big-endian size, a FourCC type such as 6D 6F 6F 76 (“moov”), then data that may hold more boxes. A size of 1 means a 64-bit size follows.',
      'Kutu (QuickTime’ta atom), MP4, MOV, AVIF ve HEIF dosyalarının yapı taşıdır: 32 bit big-endian bir boyut, 6D 6F 6F 76 (“moov”) gibi bir FourCC türü, ardından başka kutular içerebilen veri. Boyutun 1 olması, ardından 64 bit bir boyut geldiğini gösterir.'),
    uses: [{ f: /^Box (size|type)$/ }],
  },
  {
    slug: 'riff', name: () => 'RIFF', also: ['Resource Interchange File Format'], see: ['chunk', 'fourcc'],
    def: (t) => t(
      'RIFF is a chunk container that starts with 52 49 46 46 (“RIFF”), a 32-bit little-endian size and a form type at offset 8 that names the real format: 57 41 56 45 (“WAVE”), 41 56 49 20 (“AVI ”) or 57 45 42 50 (“WEBP”).',
      'RIFF, 52 49 46 46 (“RIFF”) ile başlayan bir blok kapsayıcısıdır; ardından 32 bit little-endian bir boyut ve 8 ofsetinde asıl formatı adlandıran form türü gelir: 57 41 56 45 (“WAVE”), 41 56 49 20 (“AVI ”) ya da 57 45 42 50 (“WEBP”).'),
    uses: [{ g: /^RIFF/ }],
  },
  {
    slug: 'ebml', name: () => 'EBML', also: ['Extensible Binary Meta Language'], see: ['varint', 'tlv'],
    def: (t) => t(
      'EBML is the binary tree format under Matroska and WebM: every element is an ID, a size and data, and both the ID and the size are variable-length integers whose leading zero bits give their length. Every file starts with the EBML header element 1A 45 DF A3.',
      'EBML, Matroska ve WebM’in altındaki ikili ağaç formatıdır: her öğe bir kimlik, bir boyut ve veridir; kimlik de boyut da baştaki sıfır bitleri uzunluklarını veren değişken uzunluklu tamsayılardır. Her dosya 1A 45 DF A3 EBML başlık öğesiyle başlar.'),
    more: (t) => t(
      'The length of an EBML variable-length integer is the position of its first 1 bit: 1xxxxxxx is one byte, 01xxxxxx xxxxxxxx two bytes, and so on up to eight. IDs keep that marker bit, so 1A 45 DF A3 is a 4-byte ID; sizes drop it, so 81 means a size of 1 and 42 86 a size of 0x286. A size with every value bit set (FF for one byte) means unknown, which live streams use for the Segment and its Clusters because the total length is not known while recording. Inside the EBML header the DocType element holds “matroska” or “webm”, and the Segment element (18 53 80 67) holds everything else: track information, clusters of blocks and the cues index.',
      'Bir EBML değişken uzunluklu tamsayısının uzunluğu, ilk 1 bitinin konumudur: 1xxxxxxx bir byte, 01xxxxxx xxxxxxxx iki byte, böyle sekize kadar. Kimlikler bu işaret bitini korur, bu yüzden 1A 45 DF A3 4 byte’lık bir kimliktir; boyutlar onu atar, bu yüzden 81 boyut 1, 42 86 ise 0x286 boyutu demektir. Bütün değer bitleri açık bir boyut (bir byte için FF) bilinmeyen boyut anlamına gelir; canlı yayınlar kayıt sırasında toplam uzunluk bilinmediği için Segment ve Cluster’larında bunu kullanır. EBML başlığının içindeki DocType öğesi “matroska” ya da “webm” tutar; Segment öğesi (18 53 80 67) ise geri kalan her şeyi tutar: iz bilgileri, blok kümeleri ve cues dizini.'),
    uses: [{ k: 'mkv', f: /^(EBML|DocType|Element size|EBMLVersion)$/ }, { k: 'webm', f: /^(EBML|DocType|Element size|EBMLVersion)$/ }],
  },
  {
    slug: 'tlv', name: (t) => t('TLV (type-length-value)', 'TLV (tür-uzunluk-değer)'), also: ['type-length-value', 'tag-length-value'], see: ['asn1-der', 'chunk', 'ebml'],
    def: (t) => t(
      'TLV (type-length-value) is the pattern of writing each item as a type tag, then its length, then the value, so readers can skip what they do not understand. ASN.1 DER certificates are TLV all the way down: 30 82 03 1E opens a SEQUENCE of 0x31E bytes.',
      'TLV (tür-uzunluk-değer), her öğeyi önce bir tür etiketi, sonra uzunluğu, sonra değeri olarak yazma düzenidir; okuyucu anlamadığını atlayabilir. ASN.1 DER sertifikaları baştan sona TLV’dir: 30 82 03 1E, 0x31E byte’lık bir SEQUENCE açar.'),
    uses: [{ k: 'x509', f: /^(Certificate|TBSCertificate|Validity|SubjectPublicKeyInfo|Extension list)$/ }, { k: 'max3ds', f: /^Chunk (ID|length)$/ }, { k: 'dicom', f: /^(Tag|VR|Length|Value)$/ }],
  },
  {
    slug: 'asn1-der', name: () => 'ASN.1 DER', also: ['DER', 'ASN.1', 'BER'], see: ['tlv'],
    def: (t) => t(
      'DER (Distinguished Encoding Rules) is the strict binary encoding of ASN.1 used by X.509 certificates and keys: every value is a tag byte, a length and the content, such as 02 01 02 for the INTEGER 2. Exactly one encoding is allowed per value, so signatures over it are stable.',
      'DER (Ayırt Edici Kodlama Kuralları), X.509 sertifikaları ve anahtarlarının kullandığı katı ASN.1 ikili kodlamasıdır: her değer bir etiket byte’ı, bir uzunluk ve içerikten oluşur; 2 tamsayısı için 02 01 02 gibi. Her değer için tek bir kodlamaya izin verilir; bu yüzden üzerine atılan imzalar kararlıdır.'),
    uses: [{ k: 'x509', f: /^(Certificate|TBSCertificate|Version|Serial number|Issuer|Validity|Subject|Signature value)$/ }],
  },
  {
    slug: 'crc-32', name: () => 'CRC-32', also: ['CRC32', 'cyclic redundancy check'], demo: 'crc32', see: ['checksum', 'adler-32'],
    def: (t) => t(
      'CRC-32 is a 32-bit checksum computed by polynomial division over the bytes; it catches accidental damage such as flipped bits, not deliberate changes. The text “123456789” has the CRC-32 CB F4 39 26, and PNG, ZIP, gzip and 7-Zip all store one per block or file.',
      'CRC-32, byte’lar üzerinde polinom bölmesiyle hesaplanan 32 bitlik bir sağlamadır; değişen bitler gibi kazara hasarı yakalar, kasıtlı değişikliği değil. “123456789” metninin CRC-32’si CB F4 39 26’dır; PNG, ZIP, gzip ve 7-Zip her blok ya da dosya için bir tane saklar.'),
    uses: [{ f: /CRC/ }],
  },
  {
    slug: 'adler-32', name: () => 'Adler-32', also: ['Adler32', 'zlib checksum'], demo: 'adler32', see: ['crc-32', 'checksum', 'zlib'],
    def: (t) => t(
      'Adler-32 is the 32-bit checksum at the end of every zlib stream: two running sums modulo 65521, stored big-endian. It is faster than CRC-32 but weaker on short inputs; “Wikipedia” gives 11 E6 03 98.',
      'Adler-32, her zlib akışının sonundaki 32 bitlik sağlamadır: 65521 modunda iki yürüyen toplam, big-endian saklanır. CRC-32’den hızlıdır ama kısa girdilerde daha zayıftır; “Wikipedia” için 11 E6 03 98 verir.'),
    more: (t) => t(
      'A starts at 1 and adds each byte; B adds A after every byte; the checksum is B × 65536 + A. Because both sums start small, an input of a few bytes leaves most of the 32 bits unused, which is why it is weak on short data. In a zlib stream the four Adler-32 bytes come right after the last DEFLATE block and cover the uncompressed data, so a reader can only check them after inflating everything; gzip uses CRC-32 instead. In PNG every IDAT chunk has its own CRC-32, while the single Adler-32 at the end of the joined IDAT data checks the decompressed scanlines.',
      'A 1’den başlar ve her byte’ı ekler; B her byte’tan sonra A’yı ekler; sağlama B × 65536 + A’dır. İki toplam da küçük başladığı için birkaç byte’lık bir girdi 32 bitin çoğunu kullanılmamış bırakır; kısa veride zayıf olmasının nedeni budur. Bir zlib akışında dört Adler-32 byte’ı son DEFLATE bloğundan hemen sonra gelir ve sıkıştırılmamış veriyi kapsar; bu yüzden okuyucu onları ancak her şeyi açtıktan sonra denetleyebilir. gzip bunun yerine CRC-32 kullanır. PNG’de her IDAT bloğunun kendi CRC-32’si vardır; birleştirilmiş IDAT verisinin sonundaki tek Adler-32 ise açılmış tarama satırlarını denetler.'),
    uses: [{ f: /Adler/ }],
  },
  {
    slug: 'checksum', name: (t) => t('Checksum', 'Sağlama (checksum)'), also: ['hash', 'integrity check'], see: ['crc-32', 'adler-32'],
    def: (t) => t(
      'A checksum is a small value computed from a range of bytes and stored next to them, so a reader can recompute it and detect damage. A tar header stores its checksum as octal text, such as 30 31 30 37 35 34 00 20 (“010754”).',
      'Sağlama (checksum), bir byte aralığından hesaplanıp yanında saklanan küçük bir değerdir; okuyucu onu yeniden hesaplayıp hasarı fark edebilir. Bir tar başlığı sağlamasını 30 31 30 37 35 34 00 20 (“010754”) gibi sekizlik metin olarak saklar.'),
    uses: [{ kind: 'chk' }],
  },
  {
    slug: 'overlay', name: (t) => t('Overlay (appended data)', 'Overlay (eklenmiş veri)'), also: ['appended data', 'trailing data'], see: ['entropy', 'section'],
    def: (t) => t(
      'An overlay is data appended after the last byte a format’s own structures describe, for example after the last section of a PE file. Installers and self-extracting archives keep their payload there, and code signatures are stored there too.',
      'Overlay, bir formatın kendi yapılarının tanımladığı son byte’tan sonra eklenmiş veridir; örneğin bir PE dosyasının son bölümünden sonra. Kurulum programları ve kendini açan arşivler yüklerini orada tutar; kod imzaları da orada saklanır.'),
    more: (t) => t(
      'A PE file’s overlay starts where the last section’s raw data ends (PointerToRawData + SizeOfRawData), and the loader never maps it into memory. NSIS, Inno Setup and self-extracting 7-Zip and RAR archives append their compressed payload there and read it back by opening their own file. An Authenticode signature is overlay data too, but it is listed in the certificate data directory, which records its file offset and size, and the signature hash skips that range. ELF and Mach-O files can carry the same kind of data after their last segment or their __LINKEDIT data. High entropy at the end of an executable usually means an overlay of compressed or encrypted data.',
      'Bir PE dosyasının overlay’i son bölümün ham verisinin bittiği yerde (PointerToRawData + SizeOfRawData) başlar ve yükleyici onu belleğe hiç eşlemez. NSIS, Inno Setup ve kendini açan 7-Zip ve RAR arşivleri sıkıştırılmış yüklerini oraya ekler ve kendi dosyalarını açarak geri okur. Authenticode imzası da overlay verisidir, ama dosya ofsetini ve boyutunu kaydeden sertifika veri dizininde listelenir ve imza özeti o aralığı atlar. ELF ve Mach-O dosyaları da aynı türden veriyi son segmentlerinin ya da __LINKEDIT verilerinin ardından taşıyabilir. Bir çalıştırılabilir dosyanın sonundaki yüksek entropi genellikle sıkıştırılmış ya da şifrelenmiş veriden oluşan bir overlay demektir.'),
    uses: [{ g: /^Overlay$/ }],
  },
  {
    slug: 'entropy', name: (t) => t('Entropy', 'Entropi'), also: ['Shannon entropy', 'randomness'], demo: 'entropy', see: ['overlay', 'deflate'],
    def: (t) => t(
      'Entropy measures how unpredictable a run of bytes is, from 0 bits per byte (all the same, like 00 00 00 00) to 8 (every value equally likely). Compressed or encrypted data sits near 8, which is how packed programs and hidden archives stand out.',
      'Entropi, bir byte dizisinin ne kadar öngörülemez olduğunu ölçer: byte başına 0 bit (00 00 00 00 gibi hepsi aynı) ile 8 bit (her değer eşit olasılıkta) arasında. Sıkıştırılmış ya da şifrelenmiş veri 8’e yakındır; paketlenmiş programlar ve gizli arşivler böyle göze çarpar.'),
    uses: [{ k: 'gzip', f: /^DEFLATE stream$/ }, { k: 'jpeg', f: /^Entropy-coded data$/ }, { k: 'deb', f: /^Compressed tar$/ }],
  },
  {
    slug: 'rich-header', name: (t) => t('Rich header', 'Rich başlığı'), also: ['Rich signature', 'DanS'], see: ['dos-stub', 'section'],
    def: (t) => t(
      'The Rich header is an undocumented block that Microsoft’s linker writes between the DOS stub and the PE header: a list of the tool builds that made the object files, XOR-masked with a key and ending in 52 69 63 68 (“Rich”) plus that key.',
      'Rich başlığı, Microsoft bağlayıcısının DOS stub ile PE başlığı arasına yazdığı belgelenmemiş bir bloktur: nesne dosyalarını üreten araç sürümlerinin listesi; bir anahtarla XOR maskelenmiştir ve 52 69 63 68 (“Rich”) ile o anahtarla biter.'),
    more: (t) => t(
      'To read it, find “Rich” after the DOS stub and take the 4-byte key that follows it, then XOR backwards with that key until the bytes decode to “DanS”, the start marker, followed by three zero padding words. Each entry between them is 8 bytes: a product ID and build number in one 32-bit value, for example a Visual Studio 2022 C++ compiler build, then how many object files that tool produced. The key is a checksum over the DOS header and the entries, so editing the list without recomputing it can be detected. Because it records the exact compiler and linker builds, malware analysts use it to group samples made with the same toolchain; it does nothing at run time, and linkers other than Microsoft’s, such as MinGW’s, do not write one.',
      'Okumak için DOS stub’ından sonra “Rich”i bulun ve ardından gelen 4 byte’lık anahtarı alın; sonra byte’lar başlangıç işareti olan “DanS”e çözülene kadar o anahtarla geriye doğru XOR uygulayın; ardından üç sıfır dolgu sözcüğü gelir. Aradaki her kayıt 8 byte’tır: tek bir 32 bitlik değerde bir ürün kimliği ve derleme numarası, örneğin bir Visual Studio 2022 C++ derleyici derlemesi, ardından o aracın kaç nesne dosyası ürettiği. Anahtar, DOS başlığı ve kayıtlar üzerinden hesaplanan bir sağlamadır; bu yüzden listeyi anahtarı yeniden hesaplamadan değiştirmek fark edilebilir. Tam derleyici ve bağlayıcı derlemelerini kaydettiği için kötü amaçlı yazılım analistleri onu aynı araç zinciriyle yapılmış örnekleri gruplamak için kullanır; çalışma zamanında hiçbir işe yaramaz ve MinGW’nunki gibi Microsoft dışı bağlayıcılar onu yazmaz.'),
    uses: [{ k: 'pe', g: /^Rich header$/ }],
  },
  {
    slug: 'dos-stub', name: (t) => t('DOS header and stub', 'DOS başlığı ve stub'), also: ['MZ header', 'e_lfanew'], see: ['rich-header', 'magic-number'],
    def: (t) => t(
      'Every Windows PE file starts with a 64-byte DOS header, 4D 5A (“MZ”), and a tiny DOS program that prints “This program cannot be run in DOS mode.” The header’s e_lfanew field at offset 0x3C gives the offset of the real PE header, 50 45 00 00.',
      'Her Windows PE dosyası 64 byte’lık bir DOS başlığıyla, 4D 5A (“MZ”), ve “This program cannot be run in DOS mode.” yazan minik bir DOS programıyla başlar. Başlığın 0x3C ofsetindeki e_lfanew alanı asıl PE başlığının, 50 45 00 00, ofsetini verir.'),
    more: (t) => t(
      'The stub is a real 16-bit DOS program: run under DOS, it prints the message and exits through INT 21h. Linkers can replace it (MSVC’s /STUB option), and some packers and size-minimising tools squeeze it out so that e_lfanew points almost straight after the header. Microsoft linkers place the Rich header between the stub and the PE header: an XOR-masked list of the tools that built the file. Because the loader reads only e_magic and e_lfanew, the rest of the DOS header can be zero or hold other data; tiny hand-made PE files overlap the PE header with the DOS header itself.',
      'Stub gerçek bir 16 bit DOS programıdır: DOS altında çalıştırılınca mesajı yazar ve INT 21h ile çıkar. Bağlayıcılar onu değiştirebilir (MSVC’nin /STUB seçeneği); bazı paketleyiciler ve boyut küçültme araçları onu sıkıştırıp e_lfanew’in neredeyse başlığın hemen arkasını göstermesini sağlar. Microsoft bağlayıcıları stub ile PE başlığı arasına Rich başlığını koyar: dosyayı derleyen araçların XOR ile maskelenmiş bir listesi. Yükleyici yalnızca e_magic ve e_lfanew alanlarını okuduğu için DOS başlığının geri kalanı sıfır olabilir ya da başka veri tutabilir; elle yapılmış minik PE dosyaları PE başlığını DOS başlığının üstüne bindirir.'),
    uses: [{ k: 'pe', f: /^(e_magic|e_lfanew|DOS stub program)$/ }],
  },
  {
    slug: 'section', name: (t) => t('Section', 'Bölüm (section)'), also: ['section header', '.text'], see: ['segment', 'alignment', 'relocation'],
    def: (t) => t(
      'A section is a named range of an executable or object file with one kind of content, such as .text for code or .rodata for constants; a section header table lists each one’s name, file offset, size and flags. Linkers work with sections; loaders mostly work with segments.',
      'Bölüm (section), çalıştırılabilir ya da nesne dosyasının tek tür içerik taşıyan adlandırılmış aralığıdır; kod için .text, sabitler için .rodata gibi. Bölüm başlık tablosu her birinin adını, dosya ofsetini, boyutunu ve bayraklarını listeler. Bağlayıcılar bölümlerle, yükleyiciler çoğunlukla segmentlerle çalışır.'),
    uses: [{ k: 'elf', f: /^(sh_name|sh_offset|sh_size|sh_type)$/ }, { k: 'pe', g: /^Section header/ }, { k: 'macho', f: /^sectname$/ }, { k: 'wasm', f: /^Section (id|size)$/ }],
  },
  {
    slug: 'segment', name: (t) => t('Segment', 'Segment'), also: ['program header', 'LC_SEGMENT'], see: ['section', 'load-command', 'alignment'],
    def: (t) => t(
      'A segment is a range of an executable that the loader maps into memory as one unit with one set of permissions, such as read and execute for code. ELF lists segments in program headers (PT_LOAD is type 01 00 00 00) and Mach-O in LC_SEGMENT_64 load commands.',
      'Segment, yükleyicinin tek bir izin kümesiyle (kod için okuma ve çalıştırma gibi) belleğe tek parça olarak eşlediği çalıştırılabilir aralığıdır. ELF segmentleri program başlıklarında (PT_LOAD türü 01 00 00 00), Mach-O ise LC_SEGMENT_64 yükleme komutlarında listeler.'),
    more: (t) => t(
      'Each ELF PT_LOAD program header gives a file range (p_offset, p_filesz) and a memory range (p_vaddr, p_memsz); when p_memsz is larger the extra bytes are zero-filled, which is how .bss takes no space in the file. p_offset and p_vaddr must be equal modulo the page alignment in p_align, so the loader can map pages straight from the file. A typical executable has a read-and-execute segment for code, a read-only one for constants and a read-and-write one for data; other program header types carry the interpreter path (PT_INTERP), the dynamic linking data (PT_DYNAMIC) or the stack permissions (PT_GNU_STACK). Sections are the linker’s finer view of the same bytes: a stripped binary can run with no section table at all, but never without its segments.',
      'Her ELF PT_LOAD program başlığı bir dosya aralığı (p_offset, p_filesz) ve bir bellek aralığı (p_vaddr, p_memsz) verir; p_memsz daha büyükse fazla byte’lar sıfırla doldurulur; .bss dosyada böylece yer kaplamaz. p_offset ve p_vaddr, p_align’daki sayfa hizalamasına bölündüğünde aynı kalanı vermelidir; böylece yükleyici sayfaları doğrudan dosyadan eşleyebilir. Tipik bir çalıştırılabilir dosyada kod için okuma ve çalıştırma, sabitler için salt okuma ve veri için okuma ve yazma segmenti bulunur; diğer program başlığı türleri yorumlayıcı yolunu (PT_INTERP), dinamik bağlama verisini (PT_DYNAMIC) ya da yığın izinlerini (PT_GNU_STACK) taşır. Bölümler bağlayıcının aynı byte’lara daha ince bakışıdır: soyulmuş bir ikili bölüm tablosu hiç olmadan çalışabilir, ama segmentleri olmadan asla.'),
    uses: [{ k: 'elf', f: /^(p_type|p_offset|p_vaddr|p_filesz|p_memsz)$/ }, { k: 'macho', f: /^(segname|vmaddr|vmsize|fileoff|filesize)$/ }],
  },
  {
    slug: 'load-command', name: (t) => t('Load command (Mach-O)', 'Yükleme komutu (Mach-O)'), also: ['LC_SEGMENT_64', 'LC_MAIN'], see: ['segment', 'section'],
    def: (t) => t(
      'A load command is one entry in the table after a Mach-O header: a 32-bit command type and size, then its fields. 19 00 00 00 (LC_SEGMENT_64) maps a segment, LC_MAIN gives the entry point and LC_LOAD_DYLIB names a library to link.',
      'Yükleme komutu, Mach-O başlığından sonraki tablodaki bir kayıttır: 32 bit bir komut türü ve boyutu, ardından alanları. 19 00 00 00 (LC_SEGMENT_64) bir segment eşler, LC_MAIN giriş noktasını verir ve LC_LOAD_DYLIB bağlanacak bir kütüphaneyi adlandırır.'),
    more: (t) => t(
      'The header’s ncmds and sizeofcmds fields say how many commands follow and how many bytes they take; in 64-bit files every cmdsize is a multiple of 8, so a reader walks the table by adding cmdsize. LC_SEGMENT_64 carries the segment name (__TEXT, __DATA, __LINKEDIT), its offset and size in the file, its address and size in memory, and the sections inside it. Other common commands: LC_SYMTAB and LC_DYSYMTAB point to the symbol tables, LC_UUID gives the build’s unique ID, LC_BUILD_VERSION the minimum OS version, LC_CODE_SIGNATURE the offset of the signature inside __LINKEDIT, and LC_RPATH a library search path. Command types with the 0x80000000 bit set (LC_REQ_DYLD) must be understood by the loader, or it refuses to run the file.',
      'Başlıktaki ncmds ve sizeofcmds alanları kaç komut geldiğini ve kaç byte tuttuklarını söyler; 64 bit dosyalarda her cmdsize 8’in katıdır, bu yüzden okuyucu tabloyu cmdsize ekleyerek gezer. LC_SEGMENT_64 segment adını (__TEXT, __DATA, __LINKEDIT), dosyadaki ofsetini ve boyutunu, bellekteki adresini ve boyutunu ve içindeki bölümleri taşır. Diğer yaygın komutlar: LC_SYMTAB ve LC_DYSYMTAB sembol tablolarını gösterir, LC_UUID derlemenin benzersiz kimliğini, LC_BUILD_VERSION en düşük işletim sistemi sürümünü, LC_CODE_SIGNATURE __LINKEDIT içindeki imzanın ofsetini, LC_RPATH ise bir kütüphane arama yolunu verir. 0x80000000 biti açık komut türlerini (LC_REQ_DYLD) yükleyicinin anlaması gerekir; anlamazsa dosyayı çalıştırmaz.'),
    uses: [{ k: 'macho', f: /^(cmd|cmdsize)$/ }],
  },
  {
    slug: 'relocation', name: (t) => t('Relocation', 'Yeniden konumlama (relocation)'), also: ['fixup', 'reloc'], see: ['section', 'segment'],
    def: (t) => t(
      'A relocation is a note that says “patch the address at this offset once you know where things are loaded”. Object files are full of them; a loaded program uses them when it cannot sit at its preferred address, and Granny 3D files use them to turn offsets into pointers.',
      'Yeniden konumlama (relocation), “her şeyin nereye yüklendiğini öğrenince bu ofsetteki adresi düzelt” diyen bir nottur. Nesne dosyaları bunlarla doludur; yüklenen bir program tercih ettiği adrese oturamadığında bunları kullanır, Granny 3D dosyaları ise ofsetleri işaretçiye çevirmek için kullanır.'),
    more: (t) => t(
      'In an ELF object file each relocation entry names an offset to patch, a symbol and a type such as R_X86_64_PC32, which says how to compute the value: here the symbol’s address plus an addend, minus the place being patched. Shared libraries are compiled position-independent, so only a few relocations are left for the dynamic loader, mostly in the global offset table. A PE image keeps its base relocations in the .reloc section, grouped by 4 KB page: each block has a page RVA and a size, then 16-bit entries made of a 4-bit type and a 12-bit offset. When ASLR loads the image away from its preferred base, the loader adds the difference to every listed address; an executable built without relocations loads at its preferred address or not at all.',
      'Bir ELF nesne dosyasında her yeniden konumlama kaydı yamanacak bir ofseti, bir sembolü ve değerin nasıl hesaplanacağını söyleyen R_X86_64_PC32 gibi bir türü adlandırır: bu örnekte değer, sembolün adresi artı bir ekleme değeri, eksi yamanan konumdur. Paylaşılan kütüphaneler konumdan bağımsız derlenir; bu yüzden dinamik yükleyiciye, çoğu global ofset tablosunda olmak üzere, yalnızca birkaç yeniden konumlama kalır. Bir PE görüntüsü taban yeniden konumlamalarını .reloc bölümünde, 4 KB’lık sayfalara göre gruplanmış olarak tutar: her blokta bir sayfa RVA’sı ve bir boyut, ardından 4 bitlik bir tür ve 12 bitlik bir ofsetten oluşan 16 bitlik kayıtlar bulunur. ASLR görüntüyü tercih ettiği tabandan başka bir yere yüklediğinde yükleyici listelenen her adrese farkı ekler; yeniden konumlamalar olmadan derlenmiş bir çalıştırılabilir dosya ya tercih ettiği adrese yüklenir ya da hiç yüklenmez.'),
    uses: [{ k: 'macho', f: /^(reloff|nreloc)$/ }, { k: 'gr2', f: /^Relocation/ }],
  },
  {
    slug: 'alignment', name: (t) => t('Alignment', 'Hizalama (alignment)'), also: ['aligned offset', 'FileAlignment'], see: ['padding', 'section'],
    def: (t) => t(
      'Alignment is the rule that a structure must start at an offset that is a multiple of some number, such as 4, 512 or 4096; the bytes skipped to reach it are padding. A PE file’s FileAlignment is usually 0x200, so every section starts at a multiple of 512.',
      'Hizalama, bir yapının belirli bir sayının (4, 512 ya da 4096 gibi) katı olan bir ofsette başlaması kuralıdır; oraya ulaşmak için atlanan byte’lar dolgudur. Bir PE dosyasının FileAlignment değeri genellikle 0x200’dür; her bölüm 512’nin bir katında başlar.'),
    uses: [{ f: /^(SectionAlignment|FileAlignment|p_align|sh_addralign|align|Alignment|Block align)$/ }],
  },
  {
    slug: 'padding', name: (t) => t('Padding', 'Dolgu (padding)'), also: ['pad bytes', 'filler'], see: ['alignment', 'sector'],
    def: (t) => t(
      'Padding is filler bytes, usually 00, that carry no data and only move the next structure to an aligned offset or fill a block to its size. A RIFF chunk with an odd length gets one 00 pad byte; a tar entry is padded with zeros to 512 bytes.',
      'Dolgu, veri taşımayan, yalnızca sonraki yapıyı hizalı bir ofsete taşıyan ya da bir bloğu boyutuna tamamlayan byte’lardır; genellikle 00. Tek uzunluklu bir RIFF bloğu bir 00 dolgu byte’ı alır; bir tar kaydı 512 byte’a sıfırlarla tamamlanır.'),
    uses: [{ f: /^(Padding|Pad byte|Block padding|Alignment padding|Mini sector padding)$/ }, { g: /padding/i }],
  },
  {
    slug: 'bom', name: (t) => t('Byte order mark (BOM)', 'Byte sırası işareti (BOM)'), also: ['BOM', 'U+FEFF'], see: ['endianness'],
    def: (t) => t(
      'A byte order mark is the character U+FEFF placed at the start of a text to name its encoding and byte order: EF BB BF for UTF-8, FF FE for UTF-16 little-endian, FE FF for big-endian. Compound files (MSI) reuse the idea: their header’s byte order field is FE FF.',
      'Byte sırası işareti (BOM), bir metnin başına konan ve kodlamasını ve byte sırasını adlandıran U+FEFF karakteridir: UTF-8 için EF BB BF, little-endian UTF-16 için FF FE, big-endian için FE FF. Compound dosyalar (MSI) bu fikri yeniden kullanır: başlıklarındaki byte sırası alanı FE FF’tir.'),
    more: (t) => t(
      'A BOM is optional and only helps where the encoding is not already known: UTF-8 has no byte order, so EF BB BF only says “this is UTF-8”, and the Unicode standard neither requires nor recommends it there. Tools that do not expect it break on it: a shell script that starts EF BB BF 23 21 is no longer recognised by its “#!” line, and the first column name of a CSV file gains an invisible character. UTF-32 has marks of its own, FF FE 00 00 and 00 00 FE FF; since both little-endian marks start FF FE, a reader must check for the four-byte UTF-32 mark before the two-byte UTF-16 one. Windows Notepad and Excel have long written UTF-8 with a BOM, and without one Excel may read a UTF-8 CSV in a legacy code page.',
      'BOM isteğe bağlıdır ve yalnızca kodlamanın zaten bilinmediği yerde işe yarar: UTF-8’in byte sırası yoktur, bu yüzden EF BB BF yalnızca “bu UTF-8’dir” der ve Unicode standardı orada onu ne zorunlu tutar ne de önerir. Onu beklemeyen araçlar bozulur: EF BB BF 23 21 ile başlayan bir kabuk betiği artık “#!” satırıyla tanınmaz, bir CSV dosyasının ilk sütun adı da görünmez bir karakter kazanır. UTF-32’nin kendi işaretleri vardır, FF FE 00 00 ve 00 00 FE FF; iki little-endian işaret de FF FE ile başladığı için okuyucu dört byte’lık UTF-32 işaretini iki byte’lık UTF-16 işaretinden önce denetlemelidir. Windows Not Defteri ve Excel uzun süre UTF-8’i BOM’la yazdı; BOM olmadan Excel bir UTF-8 CSV dosyasını eski bir kod sayfasıyla okuyabilir.'),
    uses: [{ k: 'msi', f: /^Byte order$/ }],
  },
  {
    slug: 'null-terminator', name: (t) => t('Null terminator', 'Null sonlandırıcı'), also: ['NUL', 'C string', 'zero-terminated'], see: ['padding'],
    def: (t) => t(
      'A null terminator is the 00 byte that ends a C-style string, so the string’s length does not need storing: 66 6F 6F 00 is “foo”. PNG text chunks separate keyword and text with one, and gzip ends its stored file name with one.',
      'Null sonlandırıcı, C tarzı bir dizeyi bitiren 00 byte’ıdır; böylece dizenin uzunluğunu saklamak gerekmez: 66 6F 6F 00, “foo”dur. PNG metin blokları anahtar sözcük ile metni bununla ayırır, gzip ise sakladığı dosya adını bununla bitirir.'),
    uses: [{ k: 'png', f: /^Separator$/ }, { k: 'gzip', f: /^Terminator$/ }, { k: 'blend', f: /^Separator$/ }],
  },
  {
    slug: 'offset-table', name: (t) => t('Offset table', 'Ofset tablosu'), also: ['pointer table', 'index'], see: ['central-directory'],
    def: (t) => t(
      'An offset table is a list of positions inside the file where other structures start, so a reader can jump straight to them instead of scanning. SQLite pages hold a cell pointer array, ICO files list each image’s data offset and ZIP’s central directory gives each entry’s local header offset.',
      'Ofset tablosu, dosyanın içinde başka yapıların başladığı konumların listesidir; okuyucu taramak yerine doğrudan oraya atlayabilir. SQLite sayfaları bir hücre işaretçi dizisi taşır, ICO dosyaları her görüntünün veri ofsetini listeler ve ZIP’in merkezi dizini her kaydın yerel başlık ofsetini verir.'),
    uses: [{ f: /^(Cell pointer array|Image data offset|Local header offset|Pixel data offset|Central directory offset|xref offset|Data offset|Sections offset)$/ }, { k: 'dcx', f: /^Page \d+ offset$/ }, { k: 'icc', f: /^Tag data offset$/ }],
  },
  {
    slug: 'central-directory', name: (t) => t('Central directory (ZIP)', 'Merkezi dizin (ZIP)'), also: ['EOCD', 'end of central directory'], see: ['local-file-header', 'offset-table'],
    def: (t) => t(
      'The central directory is the table of contents at the end of a ZIP archive: one 50 4B 01 02 record per entry, then the end of central directory record 50 4B 05 06 that says where the table starts. Readers start from the end, which is why appended data does not break a ZIP.',
      'Merkezi dizin, bir ZIP arşivinin sonundaki içindekiler tablosudur: her kayıt için bir 50 4B 01 02 kaydı, ardından tablonun nerede başladığını söyleyen 50 4B 05 06 merkezi dizin sonu kaydı. Okuyucular sondan başlar; bu yüzden eklenmiş veri bir ZIP’i bozmaz.'),
    uses: zips({ g: /^(Central directory|End of central directory)/ }),
  },
  {
    slug: 'local-file-header', name: (t) => t('Local file header (ZIP)', 'Yerel dosya başlığı (ZIP)'), also: ['PK 03 04'], see: ['central-directory', 'crc-32', 'deflate'],
    def: (t) => t(
      'A local file header, 50 4B 03 04 (“PK\\x03\\x04”), comes right before each entry’s data in a ZIP archive and repeats its name, sizes, CRC-32 and compression method. It is what a ZIP file starts with, and what DOCX, XLSX, PPTX, APK and JAR files start with too.',
      'Yerel dosya başlığı, 50 4B 03 04 (“PK\\x03\\x04”), bir ZIP arşivinde her kaydın verisinden hemen önce gelir ve adını, boyutlarını, CRC-32’sini ve sıkıştırma yöntemini tekrarlar. ZIP dosyası bununla başlar; DOCX, XLSX, PPTX, APK ve JAR dosyaları da.'),
    uses: zips({ g: /^Local file/ }),
  },
  {
    slug: 'deflate', name: () => 'DEFLATE', also: ['inflate', 'RFC 1951'], see: ['zlib', 'huffman-coding', 'entropy'],
    def: (t) => t(
      'DEFLATE is the compression method of ZIP, gzip and PNG: LZ77 back-references plus Huffman coding, in blocks whose 3-bit header holds a last-block flag and a 2-bit type: stored, fixed or dynamic Huffman. In a ZIP header it is compression method 08 00.',
      'DEFLATE, ZIP, gzip ve PNG’nin sıkıştırma yöntemidir: LZ77 geri başvuruları artı Huffman kodlaması; 3 bitlik başlığı bir son-blok bayrağı ve 2 bitlik türü (saklanmış, sabit ya da dinamik Huffman) taşıyan bloklarla. Bir ZIP başlığında sıkıştırma yöntemi 08 00’dır.'),
    uses: [{ k: 'gzip', f: /^DEFLATE stream$/ }, ...zips({ f: /^Compression method$/ })],
  },
  {
    slug: 'zlib', name: () => 'zlib', also: ['RFC 1950'], see: ['deflate', 'adler-32'],
    def: (t) => t(
      'zlib is a thin wrapper around a DEFLATE stream: a 2-byte header such as 78 9C, the compressed data and an Adler-32 checksum. PNG image data, PDF streams and DMG chunks use it.',
      'zlib, bir DEFLATE akışının etrafındaki ince bir sarmalayıcıdır: 78 9C gibi 2 byte’lık bir başlık, sıkıştırılmış veri ve bir Adler-32 sağlaması. PNG görüntü verisi, PDF akışları ve DMG blokları bunu kullanır.'),
    uses: [{ k: 'dmg', f: /zlib/ }],
  },
  {
    slug: 'huffman-coding', name: (t) => t('Huffman coding', 'Huffman kodlaması'), also: ['DHT', 'prefix code'], see: ['deflate', 'entropy'],
    def: (t) => t(
      'Huffman coding gives frequent symbols short bit codes and rare ones long codes, with no code a prefix of another. JPEG stores its tables in DHT segments (marker FF C4) and DEFLATE builds them per block.',
      'Huffman kodlaması sık sembollere kısa, seyrek olanlara uzun bit kodları verir ve hiçbir kod diğerinin öneki değildir. JPEG tablolarını DHT segmentlerinde (işaretçi FF C4) saklar, DEFLATE her blok için kurar.'),
    more: (t) => t(
      'A Huffman code is built by repeatedly merging the two least frequent symbols into one node, so each symbol’s code length roughly follows −log2 of its probability. Formats do not store the tree: they store the code length of every symbol, and the decoder rebuilds the canonical code by handing out consecutive values in order of length. A JPEG DHT segment has a class and table ID byte, then 16 counts of codes of length 1 to 16, then the symbol values in order; a baseline JPEG can define up to four tables, two DC and two AC. A DEFLATE block either uses the fixed code from the specification or sends its own code lengths, themselves compressed with a small Huffman code. A code can never spend less than one whole bit per symbol, which is why arithmetic coding packs some data tighter.',
      'Huffman kodu, en seyrek iki sembolü tekrar tekrar tek bir düğümde birleştirerek kurulur; böylece her sembolün kod uzunluğu kabaca olasılığının −log2’sini izler. Formatlar ağacı saklamaz: her sembolün kod uzunluğunu saklar, çözücü de standart (kanonik) kodu uzunluk sırasına göre ardışık değerler dağıtarak yeniden kurar. Bir JPEG DHT segmentinde bir sınıf ve tablo kimliği byte’ı, ardından 1’den 16’ya kadar her uzunluktaki kod sayısını veren 16 sayı ve sırasıyla sembol değerleri gelir; temel bir JPEG en fazla dört tablo tanımlayabilir, iki DC ve iki AC. Bir DEFLATE bloğu ya belirtimdeki sabit kodu kullanır ya da kendi kod uzunluklarını gönderir; bu uzunluklar da küçük bir Huffman koduyla sıkıştırılır. Bir kod sembol başına bir tam bitten azını harcayamaz; aritmetik kodlamanın bazı verileri daha sıkı paketlemesinin nedeni budur.'),
    uses: [{ k: 'jpeg', g: /^DHT segment$/ }],
  },
  {
    slug: 'marker', name: (t) => t('Marker (JPEG)', 'İşaretçi (JPEG)'), also: ['SOI', 'EOI', 'segment marker'], see: ['huffman-coding', 'exif'],
    def: (t) => t(
      'A JPEG marker is an FF byte followed by a code byte that starts a segment: FF D8 starts the image, FF E1 an Exif segment, FF DA the scan data and FF D9 ends it. Inside scan data an FF data byte is written as FF 00 so it cannot look like a marker.',
      'JPEG işaretçisi, bir segmenti başlatan FF byte’ı ve ardından gelen kod byte’ıdır: FF D8 görüntüyü başlatır, FF E1 bir Exif segmentini, FF DA tarama verisini başlatır ve FF D9 bitirir. Tarama verisinin içinde FF veri byte’ı, işaretçiye benzemesin diye FF 00 olarak yazılır.'),
    more: (t) => t(
      'Most segments follow their marker with a 2-byte big-endian length that counts itself but not the marker, so a reader can skip any segment it does not know: FF E0 00 10 is a 16-byte APP0 segment, usually “JFIF”. The markers without a length are SOI (FF D8), EOI (FF D9), the restart markers RST0 to RST7 (FF D0 to FF D7) inside scan data, and TEM (FF 01). Before the first scan come the tables and the frame header: DQT (FF DB) for quantisation, DHT (FF C4) for Huffman tables, and SOF0 (FF C0) for baseline or SOF2 (FF C2) for progressive images. Any number of FF bytes may pad the space before a marker.',
      'Çoğu segment, işaretçisinin ardından kendini sayan ama işaretçiyi saymayan 2 byte’lık big-endian bir uzunluk taşır; böylece okuyucu tanımadığı her segmenti atlayabilir: FF E0 00 10, genellikle “JFIF” olan 16 byte’lık bir APP0 segmentidir. Uzunluğu olmayan işaretçiler SOI (FF D8), EOI (FF D9), tarama verisi içindeki RST0–RST7 yeniden başlatma işaretçileri (FF D0–FF D7) ve TEM’dir (FF 01). İlk taramadan önce tablolar ve çerçeve başlığı gelir: niceleme için DQT (FF DB), Huffman tabloları için DHT (FF C4) ve temel görüntüler için SOF0 (FF C0) ya da aşamalı görüntüler için SOF2 (FF C2). Bir işaretçiden önceki boşluğu istenen sayıda FF byte’ı doldurabilir.'),
    uses: [{ k: 'jpeg', f: /^Marker$/ }],
  },
  {
    slug: 'exif', name: () => 'Exif', also: ['APP1', 'EXIF metadata'], see: ['ifd', 'marker', 'endianness'],
    def: (t) => t(
      'Exif is camera metadata stored in a JPEG APP1 segment (FF E1) that starts with 45 78 69 66 00 00 (“Exif\\0\\0”) followed by a small TIFF structure: a byte order mark (49 49 or 4D 4D), the number 42 and IFDs of tags such as camera model, date and GPS position.',
      'Exif, bir JPEG APP1 segmentinde (FF E1) saklanan kamera meta verisidir; 45 78 69 66 00 00 (“Exif\\0\\0”) ile başlar ve küçük bir TIFF yapısı izler: bir byte sırası işareti (49 49 ya da 4D 4D), 42 sayısı ve kamera modeli, tarih ve GPS konumu gibi etiketlerin IFD’leri.'),
    uses: [{ k: 'jpeg', g: /Exif/ }, { k: 'tiff', g: /^Exif IFD$/ }],
  },
  {
    slug: 'ifd', name: (t) => t('IFD (image file directory)', 'IFD (görüntü dosyası dizini)'), also: ['TIFF IFD', 'tag directory'], see: ['exif', 'offset-table'],
    def: (t) => t(
      'An IFD is a TIFF table of 12-byte tag entries (tag ID, type, count, value or offset) followed by the offset of the next IFD, or 00 00 00 00 at the end. Exif metadata in JPEG files uses the same structure.',
      'IFD, 12 byte’lık etiket kayıtlarından (etiket kimliği, tür, sayı, değer ya da ofset) oluşan bir TIFF tablosudur; ardından sonraki IFD’nin ofseti ya da sonda 00 00 00 00 gelir. JPEG dosyalarındaki Exif meta verisi aynı yapıyı kullanır.'),
    more: (t) => t(
      'The last four bytes of the 8-byte TIFF header give the offset of the first IFD, and each IFD starts with a 2-byte entry count. A value of up to four bytes is stored inside the entry itself; anything longer, such as a string, a rational or an array, is stored elsewhere and the entry holds its offset. Field types include 2 for ASCII, 3 for a 16-bit SHORT, 4 for a 32-bit LONG and 5 for a RATIONAL, two LONGs as numerator and denominator. Multi-page TIFFs chain one IFD per page; Exif hangs sub-IFDs off tags such as 0x8769 (Exif IFD) and 0x8825 (GPS), and in a JPEG every offset counts from the start of the TIFF header inside the APP1 segment, not from the start of the file. An offset that points outside the file or back into an earlier IFD is a classic sign of a damaged or hostile file.',
      '8 byte’lık TIFF başlığının son dört byte’ı ilk IFD’nin ofsetini verir; her IFD 2 byte’lık bir kayıt sayısıyla başlar. Dört byte’a kadar bir değer kaydın içinde saklanır; bir dize, bir rasyonel sayı ya da bir dizi gibi daha uzun olanlar başka yerde saklanır ve kayıt onların ofsetini tutar. Alan türleri arasında ASCII için 2, 16 bitlik SHORT için 3, 32 bitlik LONG için 4 ve pay ile paydadan oluşan iki LONG olan RATIONAL için 5 bulunur. Çok sayfalı TIFF’ler her sayfa için bir IFD zincirler; Exif, 0x8769 (Exif IFD) ve 0x8825 (GPS) gibi etiketlere alt IFD’ler bağlar ve bir JPEG’de her ofset dosyanın başından değil, APP1 segmentinin içindeki TIFF başlığının başından sayılır. Dosyanın dışını ya da önceki bir IFD’yi gösteren bir ofset, hasarlı ya da kötü niyetli bir dosyanın klasik işaretidir.'),
    uses: [{ k: 'jpeg', f: /^(Entry count|Next IFD offset|IFD\d+ offset)$/ }, { k: 'tiff', f: /^(Entry count|Next IFD offset|IFD\d+ offset)$/ }],
  },
  {
    slug: 'sync-word', name: (t) => t('Sync word', 'Eşzamanlama sözcüğü (sync word)'), also: ['frame sync', 'sync code'], see: ['magic-number'],
    def: (t) => t(
      'A sync word is a bit pattern that marks the start of every frame in a stream, so a player can join mid-stream or skip damage: MP3 frames start with 11 set bits (FF Ex or FF Fx), ADTS AAC with FF F1 or FF F9, and FLAC frames with FF F8 (fixed block size) or FF F9 (variable block size).',
      'Eşzamanlama sözcüğü, bir akıştaki her çerçevenin başını işaretleyen bir bit desenidir; oynatıcı akışın ortasından katılabilir ya da hasarı atlayabilir: MP3 çerçeveleri 11 bit 1 ile (FF Ex ya da FF Fx), ADTS AAC FF F1 ya da FF F9 ile, FLAC çerçeveleri FF F8 (sabit blok boyutu) ya da FF F9 (değişken blok boyutu) ile başlar.'),
    uses: [{ f: /^(Sync word|Sync \/ version \/ layer|Sync code|Capture pattern)$/ }],
  },
  {
    slug: 'id3', name: (t) => t('ID3 tag', 'ID3 etiketi'), also: ['ID3v2', 'ID3v1'], see: ['sync-word', 'padding'],
    def: (t) => t(
      'An ID3v2 tag is the metadata block at the start of many MP3 (and some AAC) files: 49 44 33 (“ID3”), a version, flags and a size stored as four 7-bit bytes, then frames such as TIT2 for the title. The older ID3v1 tag is 128 bytes at the very end, starting with “TAG”.',
      'ID3v2 etiketi, birçok MP3 (ve bazı AAC) dosyasının başındaki meta veri bloğudur: 49 44 33 (“ID3”), bir sürüm, bayraklar ve dört 7 bitlik byte olarak saklanan bir boyut, ardından başlık için TIT2 gibi çerçeveler. Eski ID3v1 etiketi en sonda, “TAG” ile başlayan 128 byte’tır.'),
    more: (t) => t(
      'The size after the flags is “syncsafe”: four bytes of 7 bits each, so no byte has its top bit set and a player hunting for the FF Ex sync of an MP3 frame cannot mistake the tag size for audio. 00 00 02 01 means 2 × 128 + 1 = 257 bytes, not counting the 10-byte header. Each ID3v2.3 or v2.4 frame has a 4-character ID, a size and two flag bytes: TIT2 is the title, TPE1 the artist, TALB the album, COMM a comment and APIC an embedded picture, often a whole JPEG or PNG of the cover. Text frames start with an encoding byte: 00 for ISO-8859-1, 01 for UTF-16 with a BOM and, in v2.4 only, 03 for UTF-8. Padding of zero bytes after the frames lets an editor grow the tag without rewriting the audio.',
      'Bayraklardan sonraki boyut “syncsafe”tir: her biri 7 bitlik dört byte; böylece hiçbir byte’ın üst biti açık olmaz ve bir MP3 çerçevesinin FF Ex eşitlemesini arayan oynatıcı etiket boyutunu ses sanmaz. 00 00 02 01, 10 byte’lık başlık hariç 2 × 128 + 1 = 257 byte demektir. Her ID3v2.3 ya da v2.4 çerçevesinin 4 karakterlik bir kimliği, bir boyutu ve iki bayrak byte’ı vardır: TIT2 başlık, TPE1 sanatçı, TALB albüm, COMM yorum, APIC ise çoğu zaman kapağın bütün bir JPEG ya da PNG’si olan gömülü bir resimdir. Metin çerçeveleri bir kodlama byte’ıyla başlar: ISO-8859-1 için 00, BOM’lu UTF-16 için 01 ve yalnızca v2.4’te UTF-8 için 03. Çerçevelerden sonraki sıfır byte dolgusu, bir düzenleyicinin sesi yeniden yazmadan etiketi büyütmesini sağlar.'),
    uses: [{ k: 'mp3', g: /^ID3v/ }],
  },
  {
    slug: 'page', name: (t) => t('Page', 'Sayfa (page)'), also: ['database page', 'Ogg page'], see: ['b-tree', 'crc-32'],
    def: (t) => t(
      'A page is a fixed-size or self-delimited unit a format is read and written in, such as a 4096-byte SQLite page or an Ogg page. An SQLite database is an array of pages of the size in its header (often 4096), and an Ogg stream is a sequence of pages that each start with 4F 67 67 53 (“OggS”) and carry a CRC-32.',
      'Sayfa, bir formatın okunup yazıldığı sabit boyutlu ya da kendini sınırlayan birimdir; 4096 byte’lık bir SQLite sayfası ya da bir Ogg sayfası gibi. Bir SQLite veritabanı, başlığındaki boyutta (çoğu zaman 4096) sayfalardan oluşan bir dizidir; bir Ogg akışı ise her biri 4F 67 67 53 (“OggS”) ile başlayan ve bir CRC-32 taşıyan sayfaların dizisidir.'),
    uses: [{ k: 'sqlite', g: /^Page / }, { k: 'ogg', g: /^Page / }],
  },
  {
    slug: 'b-tree', name: (t) => t('B-tree', 'B-ağacı (B-tree)'), also: ['btree', 'b+tree'], see: ['page', 'offset-table'],
    def: (t) => t(
      'A B-tree is a balanced tree of pages where each page holds sorted keys and pointers to child pages, so a lookup touches only a few pages. SQLite stores every table and index as a B-tree; a leaf table page has the page type byte 0D.',
      'B-ağacı, her sayfanın sıralı anahtarlar ve alt sayfalara işaretçiler tuttuğu dengeli bir sayfa ağacıdır; bir arama yalnızca birkaç sayfaya dokunur. SQLite her tabloyu ve indeksi bir B-ağacı olarak saklar; yaprak tablo sayfasının sayfa türü byte’ı 0D’dir.'),
    uses: [{ k: 'sqlite', g: /b-tree/ }],
  },
  {
    slug: 'sector', name: (t) => t('Sector', 'Sektör'), also: ['block', 'logical block'], see: ['page', 'padding'],
    def: (t) => t(
      'A sector is the fixed-size block a disk image or compound file is addressed in: 2048 bytes for ISO 9660, 512 or 4096 for a Compound File (MSI) with a sector shift of 09 00 or 0C 00. Structures are found by sector number times sector size.',
      'Sektör, bir disk görüntüsünün ya da compound dosyanın adreslendiği sabit boyutlu bloktur: ISO 9660 için 2048 byte, sektör kaydırması 09 00 ya da 0C 00 olan Compound File (MSI) için 512 ya da 4096. Yapılar, sektör numarası çarpı sektör boyutuyla bulunur.'),
    uses: [{ k: 'msi', f: /^(Sector shift|Mini sector shift|FAT sector|Start sector)$/ }, { k: 'iso', f: /^(Logical block size|Extent location)$/ }],
  },
  {
    slug: 'import-table', name: (t) => t('Import table', 'İçe aktarma tablosu (import table)'), also: ['IAT', 'imports'], see: ['section', 'rva'],
    def: (t) => t(
      'The import table of a Windows PE file lists the DLLs a program needs and the functions it uses from each, such as KERNEL32.dll ExitProcess; the loader fills the import address table with their real addresses at start-up.',
      'Bir Windows PE dosyasının içe aktarma tablosu, programın ihtiyaç duyduğu DLL’leri ve her birinden kullandığı fonksiyonları listeler; KERNEL32.dll ExitProcess gibi. Yükleyici başlangıçta içe aktarma adres tablosunu gerçek adreslerle doldurur.'),
    more: (t) => t(
      'The import data directory (entry 1 of the optional header) points to an array of 20-byte IMAGE_IMPORT_DESCRIPTOR records, one per DLL and ended by an all-zero record. Each record holds the RVAs of the DLL name, the import lookup table (OriginalFirstThunk) and the import address table (FirstThunk). A lookup entry is either an RVA to a hint/name pair, a 2-byte hint followed by a name such as “ExitProcess”, or, with its top bit set, an ordinal number. Before loading both tables hold the same values; the loader then overwrites the IAT with the functions’ addresses, and the code calls through it. Delay-loaded DLLs have a table of their own, and bound imports pre-fill the IAT with the addresses of one Windows build.',
      'İçe aktarma veri dizini (isteğe bağlı başlığın 1. kaydı), her DLL için bir tane olan ve tamamı sıfır bir kayıtla biten 20 byte’lık IMAGE_IMPORT_DESCRIPTOR kayıtlarından oluşan bir diziyi gösterir. Her kayıt DLL adının, içe aktarma arama tablosunun (OriginalFirstThunk) ve içe aktarma adres tablosunun (FirstThunk) RVA’larını tutar. Bir arama girdisi ya bir ipucu/ad çiftine, yani 2 byte’lık bir ipucu ve ardından “ExitProcess” gibi bir ada giden bir RVA’dır ya da en üst biti açıksa bir sıra numarasıdır. Yüklemeden önce iki tablo aynı değerleri tutar; ardından yükleyici IAT’nin üzerine fonksiyonların adreslerini yazar ve kod çağrılarını onun üzerinden yapar. Gecikmeli yüklenen DLL’lerin kendi tablosu vardır; bağlı içe aktarmalar ise IAT’yi tek bir Windows derlemesinin adresleriyle önceden doldurur.'),
    uses: [{ k: 'pe', g: /^(Import|Import directory)/ }],
  },
  {
    slug: 'rva', name: (t) => t('RVA (relative virtual address)', 'RVA (göreli sanal adres)'), also: ['relative virtual address', 'virtual address'], see: ['entry-point', 'section'],
    def: (t) => t(
      'An RVA is an address inside a loaded PE image, counted from the image base rather than from the start of the file; to find it in the file, take the section that contains it and add that section’s file offset minus its virtual address.',
      'RVA, yüklenmiş bir PE görüntüsünün içinde, dosyanın başından değil görüntü tabanından sayılan bir adrestir; dosyada bulmak için onu içeren bölümü alıp o bölümün dosya ofsetini ekleyip sanal adresini çıkarın.'),
    more: (t) => t(
      'A worked example: if the .text section has VirtualAddress 0x1000 and PointerToRawData 0x400, the RVA 0x1234 is at file offset 0x1234 − 0x1000 + 0x400 = 0x634. A virtual address (VA) is the image base plus the RVA, so with the usual 0x140000000 base of 64-bit programs the same code sits at 0x140001234 once loaded. RVAs fill the PE format: the entry point, the data directories (imports, exports, resources, relocations) and the import tables all store RVAs, while the section table and the certificate table use file offsets. An RVA that falls in no section, or in the zero-filled tail beyond a section’s SizeOfRawData, has no bytes in the file.',
      'Bir örnek: .text bölümünün VirtualAddress değeri 0x1000, PointerToRawData değeri 0x400 ise 0x1234 RVA’sı dosyada 0x1234 − 0x1000 + 0x400 = 0x634 ofsetindedir. Sanal adres (VA), görüntü tabanı artı RVA’dır; 64 bit programların olağan 0x140000000 tabanıyla aynı kod yüklendikten sonra 0x140001234’te durur. PE formatı RVA’larla doludur: giriş noktası, veri dizinleri (içe aktarmalar, dışa aktarmalar, kaynaklar, yer değiştirmeler) ve içe aktarma tabloları RVA saklar; bölüm tablosu ve sertifika tablosu ise dosya ofseti kullanır. Hiçbir bölüme düşmeyen ya da bir bölümün SizeOfRawData değerinin ötesindeki sıfırla doldurulan kısma düşen bir RVA’nın dosyada byte’ı yoktur.'),
    uses: [{ k: 'pe', f: /^(AddressOfEntryPoint|BaseOfCode|BaseOfData)$/ }],
  },
  {
    slug: 'entry-point', name: (t) => t('Entry point', 'Giriş noktası (entry point)'), also: ['e_entry', 'AddressOfEntryPoint', 'LC_MAIN'], see: ['rva', 'segment'],
    def: (t) => t(
      'The entry point is the address where a program starts running after the loader has mapped it: e_entry in an ELF header, AddressOfEntryPoint (an RVA) in a PE optional header and the entryoff of LC_MAIN in Mach-O.',
      'Giriş noktası, yükleyici programı eşledikten sonra programın çalışmaya başladığı adrestir: ELF başlığında e_entry, PE isteğe bağlı başlığında AddressOfEntryPoint (bir RVA) ve Mach-O’da LC_MAIN’in entryoff alanı.'),
    more: (t) => t(
      'In a PE file AddressOfEntryPoint is an RVA, so the loader adds the image base; in an ELF executable e_entry is already a virtual address, and in a position-independent executable the loader adds the random load base. The entry point is usually not main: it is C runtime start-up code (_start on Linux, mainCRTStartup in MSVC programs) that sets up the stack, the arguments and the libraries and then calls main. A DLL’s entry point is DllMain, called on load and unload, and it may be 0 when the DLL has none. TLS callbacks in a PE file run before its entry point, which malware uses to run code before a debugger stops there.',
      'PE dosyasında AddressOfEntryPoint bir RVA’dır, bu yüzden yükleyici görüntü tabanını ekler; ELF çalıştırılabilir dosyasında e_entry zaten bir sanal adrestir, konumdan bağımsız bir çalıştırılabilir dosyada ise yükleyici rastgele yükleme tabanını ekler. Giriş noktası genellikle main değildir: yığını, argümanları ve kütüphaneleri hazırlayıp ardından main’i çağıran C çalışma zamanı başlangıç kodudur (Linux’ta _start, MSVC programlarında mainCRTStartup). Bir DLL’in giriş noktası yüklemede ve kaldırmada çağrılan DllMain’dir; DLL’de yoksa 0 olabilir. PE dosyasındaki TLS geri çağırmaları giriş noktasından önce çalışır; kötü amaçlı yazılımlar bunu, hata ayıklayıcı orada durmadan önce kod çalıştırmak için kullanır.'),
    uses: [{ k: 'elf', f: /^e_entry$/ }, { k: 'pe', f: /^AddressOfEntryPoint$/ }, { k: 'macho', f: /^entryoff$/ }],
  },
  {
    slug: 'constant-pool', name: (t) => t('Constant pool', 'Sabit havuzu (constant pool)'), also: ['cp_info'], see: ['bytecode', 'magic-number'],
    def: (t) => t(
      'The constant pool is the table near the start of a Java class file that holds every name, string and number the class refers to; instructions point into it by index. Each entry starts with a tag byte, such as 01 for a UTF-8 string or 07 for a class reference.',
      'Sabit havuzu, bir Java class dosyasının başına yakın duran ve sınıfın başvurduğu her adı, dizeyi ve sayıyı tutan tablodur; komutlar ona indeksle başvurur. Her kayıt bir etiket byte’ıyla başlar; UTF-8 dize için 01, sınıf başvurusu için 07 gibi.'),
    more: (t) => t(
      'The pool follows the magic number and version, and its 2-byte count is one more than the number of entries, because index 0 is unused and entries are numbered from 1. A Long or Double entry (tags 05 and 06) takes two index slots, a design the JVM specification itself calls a poor choice. Entries point at each other: a Methodref (0A) points to a Class (07) and a NameAndType (0C), which point to Utf8 (01) entries holding names such as “main” and descriptors such as “([Ljava/lang/String;)V”. Strings use modified UTF-8, where the zero character takes two bytes (C0 80), so a string in the pool never contains a 00 byte. Instructions such as ldc and invokevirtual name their constant by its index.',
      'Havuz sihirli sayı ve sürümden sonra gelir; başındaki 2 byte’lık sayı kayıt sayısından bir fazladır, çünkü 0 indeksi kullanılmaz ve kayıtlar 1’den numaralanır. Bir Long ya da Double kaydı (05 ve 06 etiketleri) iki indeks yeri kaplar; JVM belirtimi bu tasarımı kendisi kötü bir seçim olarak niteler. Kayıtlar birbirini gösterir: bir Methodref (0A) bir Class (07) ve bir NameAndType (0C) kaydını gösterir; onlar da “main” gibi adları ve “([Ljava/lang/String;)V” gibi tanımlayıcıları tutan Utf8 (01) kayıtlarını gösterir. Dizeler değiştirilmiş UTF-8 kullanır; bu biçimde sıfır karakteri iki byte (C0 80) kaplar, böylece havuzdaki bir dizede hiç 00 byte’ı bulunmaz. ldc ve invokevirtual gibi komutlar sabitlerini indeksiyle adlandırır.'),
    uses: [{ k: 'class', g: /^Constant pool$/ }],
  },
  {
    slug: 'bytecode', name: (t) => t('Bytecode', 'Bytecode'), also: ['opcode', 'instruction'], see: ['constant-pool', 'leb128'],
    def: (t) => t(
      'Bytecode is compact instructions for a virtual machine rather than a CPU: one opcode byte, sometimes followed by operands. In a Java class file 2A is aload_0 and B1 is return; in WebAssembly 20 is local.get and 6A is i32.add.',
      'Bytecode, bir işlemci için değil bir sanal makine için yazılmış kısa komutlardır: bir işlem kodu byte’ı, bazen ardından işlenenler. Bir Java class dosyasında 2A aload_0, B1 return’dür; WebAssembly’de 20 local.get, 6A i32.add’dir.'),
    more: (t) => t(
      'A JVM method’s bytecode lives in its Code attribute, after the maximum stack depth, the number of local variables and a 4-byte code length; a WebAssembly function body sits in the code section after a LEB128 size and its local declarations, and ends with 0B (end). Both machines are stack-based: in Java 2A B4 00 02 loads this and reads a field (getfield #2), and in Wasm 20 00 20 01 6A pushes two locals and adds them. Operands are either inline constants or indexes into a table: the constant pool in Java, the type, function and global indexes in Wasm. The JVM verifies stack types before it runs a method and Wasm validates every function when the module loads, so malformed bytecode is rejected before it runs.',
      'Bir JVM metodunun bytecode’u, en büyük yığın derinliği, yerel değişken sayısı ve 4 byte’lık kod uzunluğundan sonra Code özniteliğinde durur; bir WebAssembly fonksiyon gövdesi kod bölümünde, bir LEB128 boyutu ve yerel değişken bildirimlerinden sonra yer alır ve 0B (end) ile biter. İki makine de yığın tabanlıdır: Java’da 2A B4 00 02 this’i yükler ve bir alanı okur (getfield #2), Wasm’da 20 00 20 01 6A iki yerel değişkeni yığına koyar ve toplar. İşlenenler ya satır içi sabitlerdir ya da bir tabloya indekstir: Java’da sabit havuzu, Wasm’da tür, fonksiyon ve global indeksleri. JVM bir metodu çalıştırmadan önce yığın türlerini doğrular, Wasm da modül yüklenirken her fonksiyonu doğrular; bu yüzden bozuk bytecode çalışmadan reddedilir.'),
    uses: [{ k: 'class', f: /^(aload_\d|iload_\d|istore_\d|iconst_\d|return|invoke\w+ .*)$/ }, { k: 'wasm', f: /^(local\.get \d+|i32\.add|end|i32\.const \d+|call \d+.*)$/ }],
  },
  {
    slug: 'xref-table', name: (t) => t('Cross-reference table (PDF)', 'Çapraz başvuru tablosu (PDF)'), also: ['xref', 'startxref'], see: ['offset-table'],
    def: (t) => t(
      'A PDF cross-reference table lists the byte offset of every object, one 20-byte line each such as “0000000015 00000 n”; the startxref line near %%EOF gives the table’s own offset, so a reader opens a PDF from the end.',
      'PDF çapraz başvuru tablosu, her nesnenin byte ofsetini listeler; her biri “0000000015 00000 n” gibi 20 byte’lık bir satırdır. %%EOF’a yakın startxref satırı tablonun kendi ofsetini verir; bu yüzden okuyucu bir PDF’i sondan açar.'),
    more: (t) => t(
      'Each entry line is exactly 20 bytes: a 10-digit offset, a space, a 5-digit generation number, a space, n for an object in use or f for a free one, and a 2-byte end of line. The fixed width lets a reader find object N by seeking (N − first) × 20 bytes into the subsection that starts with object first. When a PDF is edited incrementally, the new objects and a new xref section are appended after the old %%EOF, and the trailer’s /Prev key points back to the previous table. Since PDF 1.5 the table can instead be a compressed cross-reference stream (/Type /XRef) with binary fields; a reader that finds a broken offset rebuilds the table by scanning for “obj” keywords.',
      'Her girdi satırı tam 20 byte’tır: 10 basamaklı bir ofset, bir boşluk, 5 basamaklı bir nesil numarası, bir boşluk, kullanımdaki nesne için n ya da boş nesne için f ve 2 byte’lık bir satır sonu. Sabit genişlik sayesinde okuyucu N nesnesini, first nesnesiyle başlayan alt bölümün içinde (N − first) × 20 byte ilerleyerek bulur. Bir PDF artımlı olarak düzenlendiğinde yeni nesneler ve yeni bir xref bölümü eski %%EOF’un arkasına eklenir; trailer’daki /Prev anahtarı önceki tabloyu gösterir. PDF 1.5’ten beri tablo bunun yerine ikili alanlı, sıkıştırılmış bir çapraz başvuru akışı (/Type /XRef) olabilir; bozuk bir ofset bulan okuyucu tabloyu “obj” anahtar sözcüklerini tarayarak yeniden kurar.'),
    uses: [{ k: 'pdf', g: /^(Cross-reference table|startxref)/ }],
  },
  {
    slug: 'unix-timestamp', name: (t) => t('Unix timestamp', 'Unix zaman damgası'), also: ['epoch time', 'time_t', 'TimeDateStamp'], demo: 'unixtime', see: ['dos-date-time', 'endianness'],
    def: (t) => t(
      'A Unix timestamp counts seconds since 1970-01-01 00:00:00 UTC; as a 32-bit little-endian field, 00 00 00 00 is the epoch and 80 8E 0A 66 is 2024-04-01. PE headers (TimeDateStamp), gzip (MTIME) and many others store one.',
      'Unix zaman damgası, 1970-01-01 00:00:00 UTC’den beri geçen saniyeleri sayar; 32 bit little-endian bir alan olarak 00 00 00 00 başlangıçtır ve 80 8E 0A 66, 2024-04-01’dir. PE başlıkları (TimeDateStamp), gzip (MTIME) ve birçok başka format bir tane saklar.'),
    more: (t) => t(
      'A signed 32-bit timestamp runs out at 2038-01-19 03:14:07 UTC (7F FF FF FF); one second later it wraps to 1901, the year 2038 problem. Formats that kept 32 bits read them differently: gzip’s MTIME, read as unsigned, lasts until 2106, and 0 there means no time was stored. A PE header’s TimeDateStamp no longer has to be a date at all: with deterministic builds the linker writes a hash of its inputs, so a value in the future or far in the past is normal. Unix timestamps ignore leap seconds and carry no time zone; JavaScript and many APIs count milliseconds instead, so a 13-digit number is usually milliseconds and a 10-digit one seconds.',
      'İşaretli 32 bitlik bir zaman damgası 2038-01-19 03:14:07 UTC’de (7F FF FF FF) tükenir; bir saniye sonra 1901’e döner: 2038 yılı sorunu. 32 biti koruyan formatlar onu farklı okur: gzip’in MTIME alanı işaretsiz okunursa 2106’ya kadar yeter ve orada 0, saat saklanmadığı anlamına gelir. Bir PE başlığındaki TimeDateStamp artık bir tarih olmak zorunda bile değildir: belirlenimci (deterministic) derlemelerde bağlayıcı girdilerinin bir özetini yazar; bu yüzden gelecekte ya da çok geçmişte bir değer normaldir. Unix zaman damgaları artık saniyeleri yok sayar ve saat dilimi taşımaz; JavaScript ve birçok API bunun yerine milisaniye sayar, bu yüzden 13 basamaklı bir sayı genellikle milisaniye, 10 basamaklı bir sayı saniyedir.'),
    uses: [{ k: 'pe', f: /^TimeDateStamp$/ }, { k: 'gzip', f: /^Modification time \(MTIME\)$/ }, { k: 'tar', f: /^Modification time$/ }, { k: 'deb', f: /^Modification time$/ }],
  },
  {
    slug: 'dos-date-time', name: (t) => t('DOS date and time', 'DOS tarihi ve saati'), also: ['MS-DOS timestamp', 'FAT time'], demo: 'dosdate', see: ['unix-timestamp'],
    def: (t) => t(
      'A DOS date and time packs a timestamp into two 16-bit little-endian fields: the date as year-since-1980, month and day, and the time as hours, minutes and seconds divided by 2. ZIP local and central headers store modification times this way, so ZIP times are even seconds in local time.',
      'DOS tarihi ve saati, bir zaman damgasını iki 16 bit little-endian alana sıkıştırır: tarih 1980’den beri yıl, ay ve gün; saat ise saat, dakika ve 2’ye bölünmüş saniye olarak. ZIP yerel ve merkezi başlıkları değişiklik zamanlarını böyle saklar; bu yüzden ZIP zamanları yerel saatle çift saniyedir.'),
    more: (t) => t(
      'The date word holds the year minus 1980 in bits 15 to 9, the month in bits 8 to 5 and the day in bits 4 to 0; the time word holds the hour in bits 15 to 11, the minute in bits 10 to 5 and the seconds divided by two in bits 4 to 0. So the date 0x5821 is 2024-01-01, the time 0x6000 is 12:00:00, and the range ends on 2107-12-31. A ZIP header stores the time word before the date word, both little-endian, so 00 60 21 58 reads as 12:00 on 1 January 2024. There is no time zone, so an archive made in another zone shows a shifted time; that is why the Info-ZIP “UT” extra field (0x5455) adds a Unix timestamp. FAT directory entries use the same two words for files on USB sticks and memory cards.',
      'Tarih sözcüğü 15–9. bitlerde yıl eksi 1980’i, 8–5. bitlerde ayı ve 4–0. bitlerde günü tutar; saat sözcüğü 15–11. bitlerde saati, 10–5. bitlerde dakikayı ve 4–0. bitlerde ikiye bölünmüş saniyeyi tutar. Böylece 0x5821 tarihi 2024-01-01, 0x6000 saati 12:00:00 olur ve aralık 2107-12-31’de biter. Bir ZIP başlığı saat sözcüğünü tarih sözcüğünden önce saklar, ikisi de little-endian’dır; bu yüzden 00 60 21 58, 1 Ocak 2024 saat 12:00 olarak okunur. Saat dilimi yoktur, bu yüzden başka bir dilimde yapılmış bir arşiv kaymış bir saat gösterir; Info-ZIP’in “UT” ek alanının (0x5455) bir Unix zaman damgası eklemesinin nedeni budur. FAT dizin kayıtları da USB belleklerdeki ve hafıza kartlarındaki dosyalar için aynı iki sözcüğü kullanır.'),
    uses: zips({ f: /^Modification (time|date) \(DOS\)$/ }),
  },
  {
    slug: 'flags', name: (t) => t('Flags (bit field)', 'Bayraklar (bit alanı)'), also: ['bit field', 'bitmask'], see: ['endianness'],
    def: (t) => t(
      'A flags field packs several yes-or-no settings into the bits of one integer; bit 0 is the lowest bit of the value, so in the little-endian 16-bit field 08 00 only bit 3 is set. ZIP uses bit 3 of its general purpose flags to say a data descriptor follows.',
      'Bayrak alanı, birkaç evet-hayır ayarını tek bir tamsayının bitlerine sığdırır; bit 0 değerin en düşük bitidir, bu yüzden little-endian 16 bit 08 00 alanında yalnızca bit 3 açıktır. ZIP, genel amaçlı bayraklarının 3. bitiyle ardından bir veri tanımlayıcısı geldiğini söyler.'),
    more: (t) => t(
      'To test a flag, AND the value with its mask: bit 3 is 0x08, so (flags & 0x08) != 0 means it is set. Read the whole field in the format’s byte order first: in a big-endian 16-bit field the same bit 3 is 00 08, while the bytes 08 00 would mean bit 11. Bits that a specification marks as reserved must usually be 0, and checking them is a cheap way to tell a real header from random data, as gzip readers do with the FLG byte. A PE file’s Characteristics field is a typical example: 0x0002 marks an executable image, 0x0020 one that can use addresses above 2 GB and 0x2000 a DLL. Unknown bits set by a newer writer are either ignored or, when a format calls them critical, a reason to refuse the file.',
      'Bir bayrağı denetlemek için değeri maskesiyle AND işlemine sokun: 3. bit 0x08’dir, bu yüzden (flags & 0x08) != 0 bitin açık olduğu anlamına gelir. Önce bütün alanı formatın byte sırasıyla okuyun: big-endian 16 bitlik bir alanda aynı 3. bit 00 08’dir, 08 00 byte’ları ise 11. bit demek olur. Belirtimin ayrılmış olarak işaretlediği bitler genellikle 0 olmalıdır; bunları denetlemek, gzip okuyucularının FLG byte’ıyla yaptığı gibi, gerçek bir başlığı rastgele veriden ayırmanın ucuz bir yoludur. Bir PE dosyasının Characteristics alanı tipik bir örnektir: 0x0002 çalıştırılabilir bir görüntüyü, 0x0020 2 GB üstü adresleri kullanabilen bir görüntüyü, 0x2000 ise bir DLL’i işaretler. Daha yeni bir yazıcının açtığı bilinmeyen bitler ya yok sayılır ya da format onları kritik sayıyorsa dosyayı reddetmek için bir nedendir.'),
    uses: [{ f: /^(General purpose flags|Flags|Characteristics|flags|Header flags|Flags \(FLG\)|Packed flags|Feature flags)$/ }],
  },
  {
    slug: 'pem', name: () => 'PEM', also: ['Base64 armour', '-----BEGIN CERTIFICATE-----'], see: ['asn1-der'],
    def: (t) => t(
      'PEM is DER data written as Base64 text between a “-----BEGIN …-----” line and an “-----END …-----” line, so certificates and keys survive email and copy-paste. The file starts with 2D 2D 2D 2D 2D 42 45 47 49 4E 20 (“-----BEGIN ”).',
      'PEM, DER verisinin “-----BEGIN …-----” satırı ile “-----END …-----” satırı arasında Base64 metin olarak yazılmış halidir; böylece sertifikalar ve anahtarlar e-postadan ve kopyala-yapıştırdan sağ çıkar. Dosya 2D 2D 2D 2D 2D 42 45 47 49 4E 20 (“-----BEGIN ”) ile başlar.'),
    uses: [{ k: 'x509', f: /^PEM (begin|end)/ }],
  },
  {
    slug: 'uuid', name: (t) => t('UUID / GUID', 'UUID / GUID'), also: ['GUID', 'CLSID'], see: ['endianness'],
    def: (t) => t(
      'A UUID (GUID on Windows) is a 16-byte identifier, written as 32 hex digits in five groups, that names a build, a class or a file system. Mach-O stores the build’s UUID in LC_UUID byte for byte, while Windows structures such as MSI CLSIDs store the first three groups little-endian, so the same GUID reads differently in a hex dump.',
      'UUID (Windows’ta GUID), beş gruba ayrılmış 32 hex basamakla yazılan ve bir derlemeyi, bir sınıfı ya da bir dosya sistemini adlandıran 16 byte’lık bir kimliktir. Mach-O derlemenin UUID’sini LC_UUID’de byte byte saklar; MSI CLSID’leri gibi Windows yapıları ise ilk üç grubu little-endian saklar; aynı GUID hex dökümünde farklı okunur.'),
    uses: [{ k: 'macho', f: /^uuid$/ }, { k: 'msi', f: /^(Header CLSID|CLSID)$/ }],
  },
];
