// What the signature dictionary adds to the carve table (src/core/carve.ts MAGIC): signatures the
// registry's match() checks but carving leaves out because they are short or not at the start, and per
// signature how look-alikes are told apart, written from what this repository's matchers and parsers check.
import type { T } from '../core/i18n';

/** [format keys, magic, offset]; a negative offset counts from the end of the file. Each is a byte check in that format's match(). */
export const EXTRA: [string[], string, number][] = [
  [['gzip'], '\x1f\x8b', 0],
  [['bmp'], 'BM', 0],
  [['ico'], '\0\0\x01\0', 0],
  [['mp3', 'aac'], 'ID3', 0],
  [['iso'], 'CD001', 0x8001],
  [['max3ds'], 'MM', 0],
  [['macho'], '\xfe\xed\xfa\xcf', 0],
  [['zip'], 'PK\x05\x06', 0],
  [['dmg'], 'koly', -512],
  [['dicom'], 'DICM', 128],
  [['tiff'], 'II*\0', 0],
  [['tiff'], 'MM\0*', 0],
  [['gbr'], 'GIMP', 20],
  [['icc'], 'acsp', 36],
  [['nitf'], 'NITF02.10', 0],
  [['nitf'], 'NSIF01.00', 0],
  [['pif'], 'PIF\0', 0],
  [['tim'], '\x10\0\0\0', 0],
  [['wmf'], '\xd7\xcd\xc6\x9a', 0],
  [['xwd'], '\0\0\0\x07', 4],
  [['mo'], '\xde\x12\x04\x95', 0],
  [['mo'], '\x95\x04\x12\xde', 0],
  [['tsm'], '\x16\xd1\x16\xd1', 0],
];

/** The carve table keys WebAssembly on the byte after its leading zero; the dictionary shows the real header. */
export const SHOWN: Record<string, [string, number]> = { 'asm\x01\0\0\0': ['\0asm\x01\0\0\0', 0] };

type Text = (t: T) => string;

/** How to tell each signature from its look-alikes, by slug (the first four bytes, lowercase hex, dash-joined). */
export const APART: Record<string, Text> = {
  '89-50-4e-47': (t) => t('Nothing else starts with 89 50 4E 47 0D 0A 1A 0A. The first chunk must be IHDR with a length of 13 (00 00 00 0D 49 48 44 52); carving inside other files checks exactly that before calling it a PNG. An ICO icon can contain whole PNG images after its directory.', 'Başka hiçbir şey 89 50 4E 47 0D 0A 1A 0A ile başlamaz. İlk blok, uzunluğu 13 olan IHDR olmalıdır (00 00 00 0D 49 48 44 52); başka dosyaların içinde arama yaparken PNG demeden önce tam olarak bu denetlenir. Bir ICO simgesi dizininden sonra bütün PNG görüntüleri taşıyabilir.'),
  '50-4b-03-04': (t) => t('ZIP, DOCX, XLSX, PPTX, APK and JAR all start with this local file header, so the first bytes name only the container. The entry names decide: [Content_Types].xml with word/document.xml is DOCX, xl/workbook.xml is XLSX, ppt/presentation.xml is PPTX, and AndroidManifest.xml with classes.dex is an APK.', 'ZIP, DOCX, XLSX, PPTX, APK ve JAR bu yerel dosya başlığıyla başlar; ilk byte’lar yalnızca kapsayıcıyı adlandırır. Kayıt adları karar verir: [Content_Types].xml ile word/document.xml DOCX’tir, xl/workbook.xml XLSX’tir, ppt/presentation.xml PPTX’tir; AndroidManifest.xml ile classes.dex ise APK’dır.'),
  '7f-45-4c-46': (t) => t('After 7F 45 4C 46 an ELF file has EI_CLASS (01 for 32-bit, 02 for 64-bit), EI_DATA (01 little-endian, 02 big-endian) and EI_VERSION 01. A chance match in other data rarely has all three, which is what the carving check requires.', 'ELF dosyasında 7F 45 4C 46’dan sonra EI_CLASS (32 bit için 01, 64 bit için 02), EI_DATA (01 little-endian, 02 big-endian) ve EI_VERSION 01 gelir. Başka verideki tesadüfi bir eşleşmede üçü nadiren birlikte bulunur; içerideki aramanın istediği de budur.'),
  'ff-d8-ff': (t) => t('Three bytes are common in other data, so the byte after FF D8 FF matters: a real JPEG continues with an APPn marker (E0 to EF), DQT (DB), DHT (C4), a SOF0 to SOF3 frame header or a comment (FE). E0 usually means a JFIF header, E1 an Exif one.', 'Üç byte başka verilerde sık görülür; bu yüzden FF D8 FF’den sonraki byte önemlidir: gerçek bir JPEG bir APPn işaretçisiyle (E0–EF), DQT (DB), DHT (C4), SOF0–SOF3 çerçeve başlığı ya da yorumla (FE) devam eder. E0 genellikle JFIF başlığı, E1 Exif başlığı demektir.'),
  '47-49-46-38': (t) => t('GIF8 is followed by 37 61 (“7a”) or 39 61 (“9a”): GIF87a or GIF89a. Only GIF89a can carry animation, transparency and comments in extension blocks.', 'GIF8’i 37 61 (“7a”) ya da 39 61 (“9a”) izler: GIF87a ya da GIF89a. Yalnızca GIF89a uzantı bloklarında animasyon, saydamlık ve yorum taşıyabilir.'),
  '52-49-46-46': (t) => t('RIFF is a container: WAV, AVI and WebP all start with 52 49 46 46 and a 32-bit little-endian size. The form type at offset 8 names the real format: 57 41 56 45 (“WAVE”), 41 56 49 20 (“AVI ”) or 57 45 42 50 (“WEBP”).', 'RIFF bir kapsayıcıdır: WAV, AVI ve WebP 52 49 46 46 ve 32 bit little-endian bir boyutla başlar. 8 ofsetindeki form türü asıl formatı adlandırır: 57 41 56 45 (“WAVE”), 41 56 49 20 (“AVI ”) ya da 57 45 42 50 (“WEBP”).'),
  '66-4c-61-43': (t) => t('fLaC is always followed by a metadata block header whose first block is STREAMINFO (type 0), 34 bytes long. An Ogg FLAC stream instead starts with OggS and carries the same fLaC inside its first page.', 'fLaC’ı her zaman ilk bloğu 34 byte uzunluğunda STREAMINFO (tür 0) olan bir meta veri blok başlığı izler. Ogg FLAC akışı ise OggS ile başlar ve aynı fLaC’ı ilk sayfasının içinde taşır.'),
  '4f-67-67-53': (t) => t('Every Ogg page starts with OggS, version 00 and a header type, so the signature repeats through the file. The codec is named in the first packet: 4F 70 75 73 48 65 61 64 (“OpusHead”) for Opus or 01 76 6F 72 62 69 73 for Vorbis.', 'Her Ogg sayfası OggS, sürüm 00 ve bir başlık türüyle başlar; imza dosya boyunca tekrar eder. Codec ilk pakette adlandırılır: Opus için 4F 70 75 73 48 65 61 64 (“OpusHead”), Vorbis için 01 76 6F 72 62 69 73.'),
  '00-61-73-6d': (t) => t('00 61 73 6D (“\\0asm”) is followed by the version 01 00 00 00 and then sections with ids from 0 to 12. Inside other files the search keys on the four bytes after the leading zero, since runs of zeros are everywhere.', '00 61 73 6D (“\\0asm”) ardından 01 00 00 00 sürümü ve 0–12 arası kimlikli bölümler gelir. Başka dosyaların içinde arama, sıfır dizileri her yerde olduğu için baştaki sıfırdan sonraki dört byte’a bakar.'),
  'ca-fe-ba-be': (t) => t('A Mach-O universal (fat) binary also starts with CA FE BA BE. The next bytes decide: a Java class file has its minor and major version there, and the major version must be 45 or higher; a fat binary has a small architecture count.', 'Mach-O evrensel (fat) ikilisi de CA FE BA BE ile başlar. Sonraki byte’lar karar verir: Java class dosyasında orada alt ve ana sürüm vardır ve ana sürüm 45 ya da üstü olmalıdır; fat ikilide küçük bir mimari sayısı durur.'),
  '53-51-4c-69': (t) => t('The full 16-byte header string “SQLite format 3” plus a 00 byte is unique. The page size follows at offset 16 as a big-endian power of two from 512 to 32768, or 00 01 for 65536.', '16 byte’lık “SQLite format 3” başlık dizesi ve bir 00 byte’ı benzersizdir. 16 ofsetinde sayfa boyutu, 512 ile 32768 arasında big-endian bir ikinin kuvveti olarak ya da 65536 için 00 01 olarak gelir.'),
  '25-50-44-46': (t) => t('%PDF- is followed by the version, such as 31 2E 37 (“1.7”). Readers accept the header within the first 1024 bytes, so some PDFs have junk before it; the end of the file has %%EOF and the startxref offset.', '%PDF-’i 31 2E 37 (“1.7”) gibi sürüm izler. Okuyucular başlığı ilk 1024 byte içinde kabul eder; bu yüzden bazı PDF’lerin önünde çöp veri olur. Dosyanın sonunda %%EOF ve startxref ofseti bulunur.'),
  '4d-5a': (t) => t('MZ alone also starts old DOS programs. A Windows PE file has the offset e_lfanew at 0x3C, and at that offset the bytes 50 45 00 00 (“PE\\0\\0”); only then is it PE, which is what the carving check requires.', 'MZ tek başına eski DOS programlarını da başlatır. Bir Windows PE dosyasında 0x3C’de e_lfanew ofseti ve o ofsette 50 45 00 00 (“PE\\0\\0”) byte’ları bulunur; ancak o zaman PE’dir ve içerideki aramanın istediği de budur.'),
  'cf-fa-ed-fe': (t) => t('CF FA ED FE is a 64-bit little-endian Mach-O (arm64 and x86-64 today); CE FA ED FE is the 32-bit one and FE ED FA CF the big-endian 64-bit one. The CPU type follows the magic and at least one load command must be present.', 'CF FA ED FE 64 bit little-endian bir Mach-O’dur (bugün arm64 ve x86-64); CE FA ED FE 32 bit olanı, FE ED FA CF ise big-endian 64 bit olanıdır. Sihirli sayının ardından işlemci türü gelir ve en az bir yükleme komutu bulunmalıdır.'),
  'fe-ed-fa-cf': (t) => t('FE ED FA CF is the big-endian byte order of the 64-bit Mach-O magic; every later header field is big-endian too. Current Apple systems write the little-endian form, CF FA ED FE.', 'FE ED FA CF, 64 bit Mach-O sihirli sayısının big-endian sırasıdır; sonraki tüm başlık alanları da big-endian’dır. Güncel Apple sistemleri little-endian biçimini, CF FA ED FE’yi yazar.'),
  '66-74-79-70': (t) => t('“ftyp” at offset 4 is the type of the first ISO base media box, shared by MP4, QuickTime MOV, AVIF and HEIF. The major brand at offset 8 decides: 69 73 6F 6D (“isom”) or “mp42” for MP4, 71 74 20 20 (“qt  ”) for MOV, 61 76 69 66 (“avif”) for AVIF.', '4 ofsetindeki “ftyp”, ilk ISO temel medya kutusunun türüdür; MP4, QuickTime MOV, AVIF ve HEIF ortaktır. 8 ofsetindeki ana marka karar verir: MP4 için 69 73 6F 6D (“isom”) ya da “mp42”, MOV için 71 74 20 20 (“qt  ”), AVIF için 61 76 69 66 (“avif”).'),
  '75-73-74-61': (t) => t('tar has no signature at offset 0: “ustar” sits at offset 257 inside the first 512-byte header. POSIX archives continue with 00 30 30 (“\\0 00”), GNU tar with 20 20 00 (“  \\0”). Very old tar files have no magic at all.', 'tar’ın 0 ofsetinde imzası yoktur: “ustar”, ilk 512 byte’lık başlığın içinde 257 ofsetinde durur. POSIX arşivleri 00 30 30 (“\\0 00”), GNU tar 20 20 00 (“  \\0”) ile devam eder. Çok eski tar dosyalarında hiç sihirli sayı yoktur.'),
  '2d-2d-2d-2d': (t) => t('“-----BEGIN ” starts any PEM block; the label after it names what follows: CERTIFICATE, PRIVATE KEY, PUBLIC KEY, CERTIFICATE REQUEST. The Base64 body decodes to DER, which starts with 30 for a SEQUENCE.', '“-----BEGIN ” her PEM bloğunu başlatır; ardından gelen etiket içeriği adlandırır: CERTIFICATE, PRIVATE KEY, PUBLIC KEY, CERTIFICATE REQUEST. Base64 gövde DER’e çözülür ve DER bir SEQUENCE için 30 ile başlar.'),
  '21-3c-61-72': (t) => t('“!<arch>\\n” starts every Unix ar archive, including static libraries (.a). A Debian package is an ar archive whose first member is named “debian-binary”, and that member holds “2.0”.', '“!<arch>\\n” statik kütüphaneler (.a) dahil her Unix ar arşivini başlatır. Debian paketi, ilk üyesinin adı “debian-binary” olan ve o üyede “2.0” bulunan bir ar arşividir.'),
  '1a-45-df-a3': (t) => t('1A 45 DF A3 is the EBML header element shared by Matroska and WebM. The DocType element inside it decides: “matroska” or “webm”.', '1A 45 DF A3, Matroska ve WebM’in ortak EBML başlık öğesidir. İçindeki DocType öğesi karar verir: “matroska” ya da “webm”.'),
  '37-7a-bc-af': (t) => t('The six bytes 37 7A BC AF 27 1C are followed by the format version (00 04 today) and a CRC-32 of the next 20 bytes, which point to the header at the end of the archive.', 'Altı byte’lık 37 7A BC AF 27 1C’yi biçim sürümü (bugün 00 04) ve sonraki 20 byte’ın CRC-32’si izler; bu 20 byte arşivin sonundaki başlığı gösterir.'),
  '52-61-72-21': (t) => t('“Rar!” 1A 07 is followed by 01 00 for RAR 5 or by 00 for RAR 1.5 to 4. The two versions have different header layouts: RAR 5 uses variable-length integers and a CRC-32 per header.', '“Rar!” 1A 07’yi RAR 5 için 01 00, RAR 1.5–4 için 00 izler. İki sürümün başlık düzeni farklıdır: RAR 5 değişken uzunluklu tamsayılar ve her başlık için bir CRC-32 kullanır.'),
  'd0-cf-11-e0': (t) => t('D0 CF 11 E0 A1 B1 1A E1 starts every Compound File: MSI installers, but also old Word .doc, Excel .xls and Outlook .msg files. An MSI is recognised by the CLSID of its root storage entry, not by the first bytes.', 'D0 CF 11 E0 A1 B1 1A E1 her Compound File’ı başlatır: MSI kurulum dosyaları, ama aynı zamanda eski Word .doc, Excel .xls ve Outlook .msg dosyaları. Bir MSI ilk byte’larından değil, kök depolama kaydının CLSID’sinden tanınır.'),
  '67-6c-54-46': (t) => t('“glTF” marks the binary GLB form; version 02 00 00 00 and the total length follow, then a JSON chunk and an optional BIN chunk. A text .gltf file has no magic and starts with “{”.', '“glTF” ikili GLB biçimini işaretler; ardından 02 00 00 00 sürümü ve toplam uzunluk, sonra bir JSON bloğu ve isteğe bağlı bir BIN bloğu gelir. Metin .gltf dosyasının sihirli sayısı yoktur ve “{” ile başlar.'),
  '4b-61-79-64': (t) => t('“Kaydara FBX Binary  ” plus 00 1A 00 marks binary FBX; the 32-bit version follows (for example 7400 for FBX 7.4). ASCII FBX files start with a “; FBX” comment instead.', '“Kaydara FBX Binary  ” ve 00 1A 00 ikili FBX’i işaretler; ardından 32 bit sürüm gelir (örneğin FBX 7.4 için 7400). ASCII FBX dosyaları ise “; FBX” yorumuyla başlar.'),
  '42-4c-45-4e': (t) => t('Blender 5.0 and later write “BLENDER17-01v” and a four-digit version such as “0502”: a 17-byte header with 64-bit little-endian block headers. Older files use a 12-byte header: “BLENDER”, then “_” for 32-bit or “-” for 64-bit pointers, “v” for little-endian or “V” for big-endian, and a three-digit version such as “300”. A compressed .blend starts with a zstd frame (28 B5 2F FD) instead.', 'Blender 5.0 ve sonrası “BLENDER17-01v” ve “0502” gibi dört basamaklı bir sürüm yazar: 64 bit little-endian blok başlıklı, 17 byte’lık bir başlık. Eski dosyalar 12 byte’lık bir başlık kullanır: “BLENDER”i 32 bit işaretçiler için “_” ya da 64 bit için “-”, little-endian için “v” ya da big-endian için “V” ve “300” gibi üç basamaklı bir sürüm izler. Sıkıştırılmış .blend ise bir zstd çerçevesiyle (28 B5 2F FD) başlar.'),
  '44-44-53-20': (t) => t('“DDS ” must be followed by the header size 124 (7C 00 00 00); the match checks it. The pixel format’s FourCC, such as “DXT1” or “DX10”, names the compression.', '“DDS ”i 124 başlık boyutu (7C 00 00 00) izlemelidir; eşleştirici bunu denetler. Piksel formatının “DXT1” ya da “DX10” gibi FourCC’si sıkıştırmayı adlandırır.'),
  '1f-8b': (t) => t('Two bytes are short, so a reader confirms gzip by the next byte, the compression method 08 (DEFLATE), and flags that use no reserved bits. A .tar.gz and a .svgz are both gzip; the name inside the header, when stored, hints at the content.', 'İki byte kısadır; okuyucu gzip’i bir sonraki byte olan 08 (DEFLATE) sıkıştırma yöntemiyle ve ayrılmış bitleri kullanmayan bayraklarla doğrular. .tar.gz ve .svgz ikisi de gzip’tir; başlıkta saklanıyorsa içerideki ad içeriğe ipucu verir.'),
  '42-4d': (t) => t('“BM” is short and occurs in text, so check that the file size field at offset 2 and the pixel data offset at offset 10 fit inside the file. OS/2 bitmaps use other two-letter codes such as “BA” and “IC”.', '“BM” kısadır ve metinde geçer; bu yüzden 2 ofsetindeki dosya boyutu alanının ve 10 ofsetindeki piksel verisi ofsetinin dosyanın içine sığdığını denetleyin. OS/2 bit eşlemleri “BA” ve “IC” gibi başka iki harfli kodlar kullanır.'),
  '00-00-01-00': (t) => t('00 00 01 00 is an icon directory (type 1); 00 00 02 00 is the same layout for a cursor (.cur). The image count at offset 4 must be at least 1, and each image is a BMP without its file header or a whole PNG.', '00 00 01 00 bir simge dizinidir (tür 1); 00 00 02 00 bir imleç (.cur) için aynı düzendir. 4 ofsetindeki görüntü sayısı en az 1 olmalıdır ve her görüntü dosya başlığı olmayan bir BMP ya da bütün bir PNG’dir.'),
  '49-44-33': (t) => t('“ID3” starts a metadata tag, not an audio format: MP3 files usually carry one, and ADTS AAC files sometimes do. Skip the tag by its size and read the first frame: an MP3 frame header starts with FF Fx or FF Ex, an ADTS AAC frame with FF F1 or FF F9.', '“ID3” bir ses formatını değil, bir meta veri etiketini başlatır: MP3 dosyalarında genellikle bulunur, ADTS AAC dosyalarında bazen. Etiketi boyutuyla atlayıp ilk çerçeveyi okuyun: MP3 çerçeve başlığı FF Fx ya da FF Ex ile, ADTS AAC çerçevesi FF F1 ya da FF F9 ile başlar.'),
  '43-44-30-30': (t) => t('An ISO 9660 image keeps its first 32 KB for boot code, so “CD001” appears at offset 32769 (0x8001), right after the volume descriptor type byte. The same identifier repeats in every following 2048-byte volume descriptor.', 'Bir ISO 9660 görüntüsü ilk 32 KB’ını önyükleme kodu için ayırır; bu yüzden “CD001” 32769 (0x8001) ofsetinde, birim tanımlayıcı tür byte’ının hemen ardından görünür. Aynı kimlik sonraki her 2048 byte’lık birim tanımlayıcısında tekrar eder.'),
  '4d-4d': (t) => t('4D 4D is the 3DS main chunk ID stored little-endian; two bytes are weak, so the match also needs a version chunk (02 00) of 10 bytes or a 3D editor chunk (3D 3D) right after the 6-byte header. TIFF big-endian files start with “MM” too, followed by 00 2A.', '4D 4D, little-endian saklanan 3DS ana blok kimliğidir; iki byte zayıftır, bu yüzden eşleştirici 6 byte’lık başlığın hemen ardından 10 byte’lık bir sürüm bloğu (02 00) ya da 3B düzenleyici bloğu (3D 3D) da ister. Big-endian TIFF dosyaları da “MM” ile başlar, ardından 00 2A gelir.'),
  '50-4b-05-06': (t) => t('A ZIP file that starts with 50 4B 05 06 is an empty archive: only the 22-byte end of central directory record, with zero entries. In a normal ZIP the same record is at the end.', '50 4B 05 06 ile başlayan bir ZIP dosyası boş bir arşivdir: yalnızca sıfır kayıtlı, 22 byte’lık merkezi dizin sonu kaydı. Normal bir ZIP’te aynı kayıt sondadır.'),
  '6b-6f-6c-79': (t) => t('A DMG keeps its signature at the end: the 512-byte “koly” trailer, with version 4 and header size 512 (00 00 02 00) right after the magic. The start of the file is whatever the image holds, often a partition map or compressed chunks.', 'DMG imzasını sonda tutar: 512 byte’lık “koly” trailer’ı; sihirli sayının hemen ardından sürüm 4 ve başlık boyutu 512 (00 00 02 00) gelir. Dosyanın başı görüntünün içerdiği şeydir; çoğu zaman bir bölüm haritası ya da sıkıştırılmış bloklar.'),
  '44-49-43-4d': (t) => t('“DICM” sits at offset 128 after the preamble, followed by 02 00 00 00, the File Meta group length tag. Bare data sets have no prefix at all.', '“DICM” önsözden sonra 128 ofsetinde durur; ardından dosya meta grup uzunluğu etiketi 02 00 00 00 gelir. Çıplak veri kümelerinde önek yoktur.'),
  '49-49-2a-00': (t) => t('49 49 2A 00 is little-endian TIFF, 4D 4D 00 2A big-endian; BigTIFF has 2B in place of 2A. DNG and many camera raw files share this header.', '49 49 2A 00 little-endian, 4D 4D 00 2A big-endian TIFF’tir; BigTIFF’te 2A yerine 2B vardır. DNG ve birçok kamera raw dosyası bu başlığı paylaşır.'),
  '4d-4d-00-2a': (t) => t('49 49 2A 00 is little-endian TIFF, 4D 4D 00 2A big-endian; BigTIFF has 2B in place of 2A. DNG and many camera raw files share this header.', '49 49 2A 00 little-endian, 4D 4D 00 2A big-endian TIFF’tir; BigTIFF’te 2A yerine 2B vardır. DNG ve birçok kamera raw dosyası bu başlığı paylaşır.'),
  '47-49-4d-50': (t) => t('GIMP at offset 20 follows five big-endian 32-bit fields, version 2. GIMP patterns (.pat) share the layout with GPAT there; version 1 brushes lack magic.', '20. ofsetteki GIMP, sürümü 2 olan beş big-endian 32 bitlik alanı izler. GIMP desenleri (.pat) orada GPAT taşır; sürüm 1 fırçalarda sihirli sayı yoktur.'),
  '61-63-73-70': (t) => t('Only ICC profiles have acsp at offset 36; byte 8 is the major version (2 or 4), and inside JPEG the same bytes follow an APP2 ICC_PROFILE header.', 'Yalnızca ICC profillerinde 36. ofsette acsp bulunur; 8. byte ana sürümdür (2 ya da 4); JPEG içinde aynı byte’lar APP2 ICC_PROFILE başlığından sonra gelir.'),
  '4e-49-54-46': (t) => t('NITF02.10 is NITF 2.1 and NSIF01.00 its NATO twin; both carry two CLEVEL digits and BF01 next. NITF02.00 is version 2.0.', 'NITF02.10 NITF 2.1’dir, NSIF01.00 ise NATO karşılığı; ikisinde de ardından iki CLEVEL rakamı ve BF01 gelir. NITF02.00 2.0 sürümüdür.'),
  '4e-53-49-46': (t) => t('NITF02.10 is NITF 2.1 and NSIF01.00 its NATO twin; both carry two CLEVEL digits and BF01 next. NITF02.00 is version 2.0.', 'NITF02.10 NITF 2.1’dir, NSIF01.00 ise NATO karşılığı; ikisinde de ardından iki CLEVEL rakamı ve BF01 gelir. NITF02.00 2.0 sürümüdür.'),
  'b1-68-de-3a': (t) => t('B1 68 DE 3A, then the first page offset; the byte there is 0A, the PCX manufacturer byte. A lone PCX page starts with 0A itself.', 'B1 68 DE 3A, ardından ilk sayfa ofseti gelir; oradaki byte PCX üretici byte’ı 0A’dır. Tek bir PCX sayfası doğrudan 0A ile başlar.'),
  '50-49-46-00': (t) => t('Windows .pif program information files share the extension but not the bytes; a real PIF image follows "PIF\\0" with a known 16-bit image type at offset 12.', 'Windows .pif program bilgi dosyaları uzantıyı paylaşır, byte’ları değil; gerçek PIF görüntüsünde "PIF\\0" ardından 12. ofsette bilinen bir görüntü türü gelir.'),
  '10-00-00-00': (t) => t('Many binary files begin with the 32-bit value 16; a TIM also needs flags 0-4 or 8-12 and a first block length of 12 plus width × height × 2.', 'Birçok ikili dosya 32 bitlik 16 değeriyle başlar; TIM ayrıca 0-4 ya da 8-12 bayraklarını ve 12 artı genişlik × yükseklik × 2 uzunlukta ilk bloğu ister.'),
  'd7-cd-c6-9a': (t) => t('D7 CD C6 9A is the Aldus placeable key; a real WMF has META_HEADER at offset 22: 01 00 or 02 00, then 09 00 and version 00 03 or 00 01.', 'D7 CD C6 9A Aldus yerleştirilebilir anahtarıdır; gerçek WMF’te 22 ofsetinde META_HEADER gelir: 01 00 ya da 02 00, ardından 09 00 ve 00 03 ya da 00 01 sürümü.'),
  '00-00-00-07': (t) => t('Zeros then 07 appear in many binaries; in XWD the 4 bytes before give the header size (100 + window name) and the pixmap format at offset 8 is 0, 1 or 2.', 'Sıfırlar ve ardından 07 pek çok dosyada geçer; XWD’de önceki 4 byte başlık boyutunu (100 + pencere adı) verir, 8 ofsetindeki pixmap biçimi 0, 1 ya da 2’dir.'),
  'de-12-04-95': (t) => t('DE 12 04 95 is 0x950412DE little-endian; big-endian catalogs start 95 04 12 DE. Then come the revision (major 0 or 1), the string count and two table offsets of 28 or more.', 'DE 12 04 95, little-endian 0x950412DE’dir; big-endian kataloglar 95 04 12 DE ile başlar. Ardından revizyon (ana numarası 0 ya da 1), dize sayısı ve 28 ya da daha büyük iki tablo ofseti gelir.'),
  '95-04-12-de': (t) => t('95 04 12 DE is the gettext magic 0x950412DE big-endian, written by msgfmt on a big-endian host or with --endianness=big; every later field is big-endian too. Little-endian catalogs start DE 12 04 95.', '95 04 12 DE, gettext sihirli sayısı 0x950412DE’nin big-endian biçimidir; msgfmt bunu big-endian bir makinede ya da --endianness=big ile yazar; sonraki tüm alanlar da big-endian’dır. Little-endian kataloglar DE 12 04 95 ile başlar.'),
  '16-d1-16-d1': (t) => t('TSM files start 16 D1 16 D1 then version 01; the last 8 bytes point back at the index. WAL segments and .tombstone files lack this magic.', 'TSM dosyaları 16 D1 16 D1 ve 01 sürümüyle başlar; son 8 byte dizini gösterir. WAL parçaları ve .tombstone dosyaları bu sihirli sayıyı taşımaz.'),
};

/** Opening sentences for signatures the generic one would overstate. */
export const LEAD: Record<string, Text> = {
  '49-44-33': (t) => t('At offset 0, the bytes 49 44 33 (“ID3”) start an ID3v2 metadata tag, which most MP3 files and some AAC files begin with; the audio frames come after it.', '0 ofsetinde 49 44 33 (“ID3”) byte’ları bir ID3v2 meta veri etiketini başlatır; çoğu MP3 dosyası ve bazı AAC dosyaları bununla başlar, ses çerçeveleri ondan sonra gelir.'),
  '50-4b-05-06': (t) => t('At offset 0, the bytes 50 4B 05 06 (“PK..”) identify an empty ZIP archive: an end of central directory record with no entries before it.', '0 ofsetinde 50 4B 05 06 (“PK..”) byte’ları boş bir ZIP arşivini tanımlar: öncesinde hiç kayıt olmayan bir merkezi dizin sonu kaydı.'),
};

/** Glossary terms each signature belongs with. */
export const SIG_TERMS: Record<string, string[]> = {
  '89-50-4e-47': ['chunk', 'crc-32'],
  '50-4b-03-04': ['local-file-header', 'central-directory'],
  '50-4b-05-06': ['central-directory'],
  '7f-45-4c-46': ['endianness', 'segment', 'section'],
  '52-49-46-46': ['riff', 'fourcc', 'chunk'],
  '00-61-73-6d': ['leb128', 'section'],
  'ca-fe-ba-be': ['constant-pool', 'bytecode'],
  '4d-5a': ['dos-stub', 'rich-header'],
  'cf-fa-ed-fe': ['load-command', 'endianness'],
  'fe-ed-fa-cf': ['load-command', 'endianness'],
  '66-74-79-70': ['box', 'fourcc'],
  '75-73-74-61': ['padding', 'checksum'],
  '2d-2d-2d-2d': ['pem', 'asn1-der'],
  '1a-45-df-a3': ['ebml', 'varint'],
  '37-7a-bc-af': ['crc-32', 'varint'],
  '52-61-72-21': ['varint', 'crc-32'],
  'd0-cf-11-e0': ['sector', 'bom'],
  '53-51-4c-69': ['page', 'b-tree'],
  '25-50-44-46': ['xref-table'],
  'ff-d8-ff': ['marker', 'exif'],
  '1f-8b': ['deflate', 'crc-32'],
  '49-44-33': ['id3', 'sync-word'],
  '4f-67-67-53': ['page', 'crc-32'],
  '43-44-30-30': ['sector'],
  '6b-6f-6c-79': ['zlib'],
  '4d-4d': ['chunk'],
};
