import { at, inflate, INFLATE_MAX } from '../core/bytes';
import { locale, translator } from '../core/i18n';
import type { Lang, T } from '../core/i18n';
import { builder, MAX_FIELDS } from '../core/model';
import { carve } from '../core/carve';
import type { CarveOptions } from '../core/carve';
import type { Builder, Model } from '../core/model';
import { elf } from './elf';
import { jpeg } from './jpeg';
import { gif } from './gif';
import { webp } from './webp';
import { bmp } from './bmp';
import { wav } from './wav';
import { flac } from './flac';
import { ogg } from './ogg';
import { gzip } from './gzip';
import { wasm } from './wasm';
import { javaClass } from './javaClass';
import { sqlite } from './sqlite';
import { pdf } from './pdf';
import { pe } from './pe';
import { macho } from './macho';
import { avifMatch, movMatch, mp4 } from './mp4';
import { tar } from './tar';
import { ico } from './ico';
import { mp3 } from './mp3';
import { png } from './png';
import { zip } from './zip';
import { x509, x509Match } from './x509';
import { deb, debMatch } from './deb';
import { svg, svgMatch } from './svg';
import { tga, tgaMatch } from './tga';
import { dds, ddsMatch } from './dds';
import { aac, aacMatch } from './aac';
import { avi, aviMatch } from './avi';
import { mkv, mkvMatch, webmMatch } from './mkv';
import { sevenZip, sevenZipMatch } from './sevenzip';
import { rar, rarMatch } from './rar';
import { iso, isoMatch } from './iso';
import { apk, apkMatch, docx, docxMatch, pptx, pptxMatch, xlsx, xlsxMatch } from './ooxml';
import { dmg, dmgMatch } from './dmg';
import { msi, msiMatch } from './msi';
import { obj, objMatch } from './obj';
import { gltf, gltfMatch } from './gltf';
import { fbx, fbxMatch } from './fbx';
import { blend, blendMatch } from './blend';
import { max3ds, max3dsMatch } from './max3ds';
import { gr2, gr2Match } from './gr2';
import { dicom, dicomMatch } from './dicom';
import { tiff, tiffMatch } from './tiff';
import { gbr, gbrMatch } from './gbr';
import { icc, iccMatch } from './icc';
import { nitf, nitfMatch } from './nitf';
import { pcx, pcxMatch } from './pcx';
import { dcx, dcxMatch } from './dcx';
import { pif, pifMatch } from './pif';
import { tim, timMatch } from './tim';
import { wmf, wmfMatch } from './wmf';
import { xwd, xwdMatch } from './xwd';
import { dbf, dbfMatch } from './dbf';
import { mo, moMatch } from './mo';
import { tsm, tsmMatch } from './tsm';

export type CategoryKey = 'images' | 'audio' | 'video' | 'archives' | 'executables' | 'documents' | 'databases' | 'security' | 'models';

export interface Category {
  key: CategoryKey;
  name: (t: T) => string;
  summary: (t: T) => string;
}

export const CATEGORIES: Category[] = [
  { key: 'images', name: (t) => t('Images', 'Görseller'), summary: (t) => t('Raster and vector image formats: headers, palettes, compressed pixel data.', 'Raster ve vektör görsel formatları: başlıklar, paletler, sıkıştırılmış piksel verisi.') },
  { key: 'audio', name: (t) => t('Audio', 'Ses'), summary: (t) => t('Sound files: stream headers, metadata tags, frames and sample data.', 'Ses dosyaları: akış başlıkları, meta veri etiketleri, çerçeveler ve örnek verisi.') },
  { key: 'video', name: (t) => t('Video', 'Video'), summary: (t) => t('Media containers: boxes and pages that carry tracks, timing and codec setup.', 'Medya kapsayıcıları: izleri, zamanlamayı ve codec ayarlarını taşıyan kutular ve sayfalar.') },
  { key: 'archives', name: (t) => t('Archives', 'Arşivler'), summary: (t) => t('Containers that pack and compress files: entries, directories, checksums.', 'Dosyaları paketleyip sıkıştıran kapsayıcılar: kayıtlar, dizinler, sağlamalar.') },
  { key: 'executables', name: (t) => t('Executables', 'Çalıştırılabilirler'), summary: (t) => t('Programs and libraries: headers, segments, sections the loader maps into memory.', 'Programlar ve kütüphaneler: yükleyicinin belleğe eşlediği başlıklar, segmentler, bölümler.') },
  { key: 'documents', name: (t) => t('Documents', 'Belgeler'), summary: (t) => t('Page and office document formats: PDF objects and cross-reference tables, Word, Excel and PowerPoint packages and their XML parts.', 'Sayfa ve ofis belgesi formatları: PDF nesneleri ve çapraz başvuru tabloları, Word, Excel ve PowerPoint paketleri ve XML parçaları.') },
  { key: 'databases', name: (t) => t('Databases', 'Veritabanları'), summary: (t) => t('Single-file databases and data stores: SQLite pages and B-tree cells, dBASE records, gettext string tables and InfluxDB TSM blocks.', 'Tek dosyalık veritabanları ve veri depoları: SQLite sayfaları ve B-ağacı hücreleri, dBASE kayıtları, gettext dize tabloları ve InfluxDB TSM blokları.') },
  { key: 'security', name: (t) => t('Certificates & keys', 'Sertifikalar ve anahtarlar'), summary: (t) => t('Certificates and keys: ASN.1 DER structures, the algorithms they use and how private keys are encrypted.', 'Sertifikalar ve anahtarlar: ASN.1 DER yapıları, kullandıkları algoritmalar ve özel anahtarların nasıl şifrelendiği.') },
  { key: 'models', name: (t) => t('3D models', '3B modeller'), summary: (t) => t('3D model and scene files: meshes, vertices and faces, materials, node trees and binary chunks.', '3B model ve sahne dosyaları: ağlar, köşeler ve yüzler, malzemeler, düğüm ağaçları ve ikili bloklar.') },
];

type Parser = (b: Uint8Array, B: Builder) => void;

export interface Format {
  key: string;
  name: string;
  category: CategoryKey;
  /** True when the file looks like this format; gets the whole file, reads only its first bytes. */
  match: (b: Uint8Array) => boolean;
  parser: Parser;
  /** The sample file under samples/, in its format's folder: `<key>/<file>`. */
  sample: string;
  /** File name extensions, lowercase, without the dot; the search box matches them. */
  exts: string[];
  mime: string;
  summary: (t: T) => string;
  sampleNote: (t: T) => string;
}

export const FORMATS: Format[] = [
  {
    key: 'png', name: 'PNG', category: 'images', match: (b) => at(b, 0, '\x89PNG\r\n\x1a\n'), parser: png, sample: 'png/sample.png', exts: ['png', 'apng'], mime: 'image/png',
    summary: (t) => t('Lossless image made of chunks, each with a length, a type and a CRC-32.', 'Bloklardan oluşan kayıpsız görsel; her blokta uzunluk, tür ve CRC-32 var.'),
    sampleNote: (t) => t('Sample: 4×4 RGB image with a tEXt comment (made for this project).', 'Örnek: 4×4 RGB görüntü, tEXt yorumu ile (bu proje için üretildi).'),
  },
  {
    key: 'docx', name: 'DOCX', category: 'documents', match: docxMatch, parser: docx, sample: 'docx/sample.docx', exts: ['docx', 'docm', 'dotx'], mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    summary: (t) => t('Word document (Office Open XML): a ZIP package of XML parts. Each local header, name and compressed part is mapped and named: [Content_Types].xml, the relationships, word/document.xml with the body, styles, settings, theme and the core and app properties.', 'Word belgesi (Office Open XML): XML parçalarından oluşan bir ZIP paketi. Her yerel başlık, ad ve sıkıştırılmış parça eşlenir ve adlandırılır: [Content_Types].xml, ilişkiler, gövdeyi taşıyan word/document.xml, stiller, ayarlar, tema ve temel ile uygulama özellikleri.'),
    sampleNote: (t) => t('Sample: a heading and one paragraph (3.4 KB), saved by macOS textutil for this project.', 'Örnek: bir başlık ve bir paragraf (3,4 KB); bu proje için macOS textutil ile kaydedildi.'),
  },
  {
    key: 'xlsx', name: 'XLSX', category: 'documents', match: xlsxMatch, parser: xlsx, sample: 'xlsx/sample.xlsx', exts: ['xlsx', 'xlsm', 'xltx'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    summary: (t) => t('Excel workbook (Office Open XML): a ZIP package of XML parts. The map names each part: the workbook with its sheet list, one XML part per worksheet, shared strings, styles, theme, relationships and properties.', 'Excel çalışma kitabı (Office Open XML): XML parçalarından oluşan bir ZIP paketi. Harita her parçayı adlandırır: sayfa listesiyle çalışma kitabı, her çalışma sayfası için bir XML parçası, paylaşılan dizeler, stiller, tema, ilişkiler ve özellikler.'),
    sampleNote: (t) => t('Sample: one sheet with two text cells, a number and a formula (4.9 KB), written with openpyxl for this project.', 'Örnek: iki metin hücresi, bir sayı ve bir formül içeren tek sayfa (4,9 KB); bu proje için openpyxl ile yazıldı.'),
  },
  {
    key: 'pptx', name: 'PPTX', category: 'documents', match: pptxMatch, parser: pptx, sample: 'pptx/sample.pptx', exts: ['pptx', 'pptm', 'potx'], mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    summary: (t) => t('PowerPoint presentation (Office Open XML): a ZIP package of XML parts. The map names each part: presentation.xml with the slide list, every slide, layout and master, the theme, media, relationships and properties.', 'PowerPoint sunumu (Office Open XML): XML parçalarından oluşan bir ZIP paketi. Harita her parçayı adlandırır: slayt listesiyle presentation.xml, her slayt, düzen ve asıl, tema, medya, ilişkiler ve özellikler.'),
    sampleNote: (t) => t('Sample: one title slide on the default template (28 KB, 38 parts), written with python-pptx for this project.', 'Örnek: varsayılan şablonda tek başlık slaydı (28 KB, 38 parça); bu proje için python-pptx ile yazıldı.'),
  },
  {
    key: 'apk', name: 'APK', category: 'executables', match: apkMatch, parser: apk, sample: 'apk/sample.apk', exts: ['apk'], mime: 'application/vnd.android.package-archive',
    summary: (t) => t('Android package: a ZIP archive with AndroidManifest.xml, classes.dex, resources.arsc and the META-INF v1 signature, plus the APK Signing Block before the central directory, mapped pair by pair (v2, v3, padding) with its size and magic.', 'Android paketi: AndroidManifest.xml, classes.dex, resources.arsc ve META-INF v1 imzası içeren bir ZIP arşivi; ayrıca merkezi dizinden önce gelen ve çift çift (v2, v3, dolgu), boyutu ve sihirli değeriyle eşlenen APK İmza Bloğu.'),
    sampleNote: (t) => t('Sample: an app with one class and no activity (8.4 KB), built with aapt2 and d8 and signed with apksigner (v2 and v3) using a throwaway key for this project.', 'Örnek: tek sınıflı, etkinliği olmayan bir uygulama (8,4 KB); bu proje için aapt2 ve d8 ile derlendi, geçici bir anahtarla apksigner (v2 ve v3) ile imzalandı.'),
  },
  {
    key: 'zip', name: 'ZIP', category: 'archives', match: (b) => at(b, 0, 'PK\x03\x04') || at(b, 0, 'PK\x05\x06'), parser: zip, sample: 'zip/sample.zip', exts: ['zip', 'jar', 'epub', 'odt'], mime: 'application/zip',
    summary: (t) => t('Archive with a local header before each file and a central directory at the end.', 'Her dosyadan önce yerel başlık, sonda merkezi dizin bulunan arşiv.'),
    sampleNote: (t) => t('Sample: two files, one stored and one deflated (made for this project).', 'Örnek: biri sıkıştırmasız, biri deflate iki dosya (bu proje için üretildi).'),
  },
  {
    key: 'elf', name: 'ELF', category: 'executables', match: (b) => at(b, 0, '\x7fELF'), parser: elf, sample: 'elf/exit42.elf', exts: ['elf', 'so', 'o', 'out'], mime: 'application/x-elf',
    summary: (t) => t('Executable and object format of Linux and most Unix systems.', 'Linux ve çoğu Unix sisteminin çalıştırılabilir ve nesne dosyası formatı.'),
    sampleNote: (t) => t('Sample: a tiny x86-64 program that calls exit(42) (made for this project).', 'Örnek: x86-64’te exit(42) çağıran küçük program (bu proje için üretildi).'),
  },
  {
    key: 'jpeg', name: 'JPEG', category: 'images', match: (b) => at(b, 0, '\xff\xd8\xff'), parser: jpeg, sample: 'jpeg/sample.jpg', exts: ['jpg', 'jpeg', 'jfif', 'jpe'], mime: 'image/jpeg',
    summary: (t) => t('Marker segments of a JPEG/JFIF file: SOI, APP0 JFIF header, APP1 Exif (TIFF IFDs with tag names and values, thumbnail), comments, quantization and Huffman tables, frame and scan headers, entropy-coded scan data with restart markers, EOI and trailing data.', 'JPEG/JFIF dosyasının işaretçi segmentleri: SOI, APP0 JFIF başlığı, APP1 Exif (etiket adları ve değerleriyle TIFF IFD’leri, küçük resim), yorumlar, niceleme ve Huffman tabloları, çerçeve ve tarama başlıkları, RST işaretçileriyle entropi kodlu tarama verisi, EOI ve sondaki veri.'),
    sampleNote: (t) => t('A 16×8 baseline JPEG made for this site with Pillow: JFIF APP0, an Exif APP1 with three IFD0 tags, a comment, two DQT, SOF0 with 4:2:0 sampling, four DHT and one scan.', 'Bu site için Pillow ile üretilmiş 16×8 temel (baseline) JPEG: JFIF APP0, üç IFD0 etiketli Exif APP1, bir yorum, iki DQT, 4:2:0 örneklemeli SOF0, dört DHT ve bir tarama.'),
  },
  {
    key: 'gif', name: 'GIF', category: 'images', match: (b) => at(b, 0, 'GIF8'), parser: gif, sample: 'gif/sample.gif', exts: ['gif'], mime: 'image/gif',
    summary: (t) => t('Blocks of a GIF87a/89a file: header, logical screen descriptor, global and local colour tables, graphic control, comment, plain text and application extensions (NETSCAPE loop count), image descriptors, LZW image data and the trailer.', 'GIF87a/89a dosyasının blokları: başlık, mantıksal ekran tanımlayıcısı, genel ve yerel renk tabloları, grafik kontrol, yorum, düz metin ve uygulama uzantıları (NETSCAPE döngü sayısı), görüntü tanımlayıcıları, LZW görüntü verisi ve sonlandırıcı.'),
    sampleNote: (t) => t('A two-frame animated GIF made for this site with Pillow: 8×8 canvas, 4-colour global palette, NETSCAPE2.0 looping, a comment, graphic control extensions with transparency, and a 6×6 second frame with its own local colour table.', 'Bu site için Pillow ile üretilmiş iki kareli animasyonlu GIF: 8×8 tuval, 4 renkli genel palet, NETSCAPE2.0 döngüsü, bir yorum, saydamlıklı grafik kontrol uzantıları ve kendi yerel renk tablosu olan 6×6 ikinci kare.'),
  },
  {
    key: 'webp', name: 'WebP', category: 'images', match: (b) => at(b, 0, 'RIFF') && at(b, 8, 'WEBP'), parser: webp, sample: 'webp/sample.webp', exts: ['webp'], mime: 'image/webp',
    summary: (t) => t('Google image format in a RIFF container: VP8 lossy or VP8L lossless data, with optional alpha, animation and metadata chunks.', 'RIFF kapsayıcısında Google görsel formatı: VP8 kayıplı ya da VP8L kayıpsız veri; isteğe bağlı alfa, animasyon ve meta veri blokları.'),
    sampleNote: (t) => t('Sample: 8×8 lossy image with an alpha channel and XMP metadata (made for this project).', 'Örnek: alfa kanalı ve XMP meta verisi olan 8×8 kayıplı görüntü (bu proje için üretildi).'),
  },
  {
    key: 'bmp', name: 'BMP', category: 'images', match: (b) => at(b, 0, 'BM') && b.length >= 18, parser: bmp, sample: 'bmp/sample.bmp', exts: ['bmp', 'dib'], mime: 'image/bmp',
    summary: (t) => t('Windows bitmap: a file header, a DIB header that names its version, an optional colour table and rows of pixels.', 'Windows bit eşlemi: dosya başlığı, sürümünü belirten DIB başlığı, isteğe bağlı renk tablosu ve piksel satırları.'),
    sampleNote: (t) => t('Sample: 5×3 8-bit image with a 4-colour palette and padded rows (made for this project).', 'Örnek: 4 renkli paleti ve dolgulu satırları olan 5×3, 8 bit görüntü (bu proje için üretildi).'),
  },
  {
    key: 'wav', name: 'WAV', category: 'audio', match: (b) => at(b, 0, 'RIFF') && at(b, 8, 'WAVE'), parser: wav, sample: 'wav/tone.wav', exts: ['wav', 'wave'], mime: 'audio/wav',
    summary: (t) => t('Uncompressed audio in a RIFF container: a fmt chunk describing the samples, then a data chunk, plus optional metadata chunks.', 'RIFF kapsayıcısında sıkıştırılmamış ses: örnekleri tanımlayan bir fmt bloğu, ardından data bloğu ve isteğe bağlı meta veri blokları.'),
    sampleNote: (t) => t('Sample: 50 ms 440 Hz tone, 8 kHz mono 16-bit PCM, with a LIST INFO title (made for this project).', 'Örnek: 50 ms’lik 440 Hz ton, 8 kHz mono 16 bit PCM, LIST INFO başlığı ile (bu proje için üretildi).'),
  },
  {
    key: 'flac', name: 'FLAC', category: 'audio', match: (b) => at(b, 0, 'fLaC'), parser: flac, sample: 'flac/tone.flac', exts: ['flac'], mime: 'audio/flac',
    summary: (t) => t('Lossless audio: metadata blocks (STREAMINFO, tags, seek table) followed by frames, each with a CRC-8 header and a CRC-16 trailer.', 'Kayıpsız ses: meta veri blokları (STREAMINFO, etiketler, arama tablosu) ve ardından her biri CRC-8 başlık ve CRC-16 kapanışı olan çerçeveler.'),
    sampleNote: (t) => t('Sample: 0.2 s 440 Hz tone, 8 kHz mono 16-bit, four frames, with a seek table, a TITLE tag and padding (made for this project).', 'Örnek: 0,2 sn’lik 440 Hz ton, 8 kHz mono 16 bit, dört çerçeve; arama tablosu, TITLE etiketi ve dolgu ile (bu proje için üretildi).'),
  },
  {
    key: 'ogg', name: 'Ogg', category: 'audio', match: (b) => at(b, 0, 'OggS'), parser: ogg, sample: 'ogg/sample.opus', exts: ['ogg', 'opus', 'oga'], mime: 'audio/ogg',
    summary: (t) => t('Stream of pages, each with a capture pattern, a granule position, a lacing table and a CRC; carries Opus, Vorbis, FLAC or Theora.', 'Her biri yakalama deseni, granül konumu, segment tablosu ve CRC taşıyan sayfalardan oluşan akış; Opus, Vorbis, FLAC ya da Theora taşır.'),
    sampleNote: (t) => t('Sample: 0.1 s of a 440 Hz tone encoded as mono Opus in three pages (made for this project).', 'Örnek: mono Opus olarak kodlanmış 0,1 sn’lik 440 Hz ton, üç sayfada (bu proje için üretildi).'),
  },
  {
    key: 'gzip', name: 'gzip', category: 'archives', match: (b) => at(b, 0, '\x1f\x8b'), parser: gzip, sample: 'gzip/sample.txt.gz', exts: ['gz', 'tgz'], mime: 'application/gzip',
    summary: (t) => t('Single compressed file (RFC 1952): a small header with optional name, comment and extra field, a DEFLATE stream and a CRC-32/size trailer.', 'Tek bir sıkıştırılmış dosya (RFC 1952): isteğe bağlı ad, yorum ve ek alan içeren küçük bir başlık, DEFLATE akışı ve CRC-32/boyut kapanışı.'),
    sampleNote: (t) => t('Sample: a short text with every optional header field (extra, name, comment, header CRC) set (made for this project).', 'Örnek: tüm isteğe bağlı başlık alanları (ek alan, ad, yorum, başlık CRC’si) dolu kısa bir metin (bu proje için üretildi).'),
  },
  {
    key: 'wasm', name: 'WebAssembly', category: 'executables', match: (b) => at(b, 0, '\0asm'), parser: wasm, sample: 'wasm/anatomy.wasm', exts: ['wasm'], mime: 'application/wasm',
    summary: (t) => t('WebAssembly binary module: the \\0asm header, then every section (type, import, function, table, memory, global, export, start, element, datacount, code, data, tag, custom) with its id and LEB128 size, decoded entries, function signatures, typed references, constant init expressions, function bodies and the debug name section.', 'WebAssembly ikili modülü: \\0asm başlığı, ardından kimliği ve LEB128 boyutuyla her bölüm (type, import, function, table, memory, global, export, start, element, datacount, code, data, tag, custom); çözülmüş kayıtlar, fonksiyon imzaları, türlü referanslar, sabit başlangıç ifadeleri, fonksiyon gövdeleri ve hata ayıklama ad bölümü.'),
    sampleNote: (t) => t('A 170-byte module written byte by byte for this site: an imported env.log, an exported add(i32, i32) function, a start function, one table, one memory, a mutable global, a data segment holding “hello wasm” and a name section.', 'Bu site için byte byte yazılmış 170 byte’lık modül: içe aktarılan env.log, dışa aktarılan add(i32, i32) fonksiyonu, bir başlangıç fonksiyonu, bir tablo, bir bellek, değiştirilebilir bir global, “hello wasm” içeren bir veri segmenti ve bir ad bölümü.'),
  },
  {
    key: 'class', name: 'Java class', category: 'executables', match: (b) => at(b, 0, '\xca\xfe\xba\xbe') && b.length >= 8 && ((b[6]! << 8) | b[7]!) >= 45, parser: javaClass, sample: 'class/Anatomy.class', exts: ['class'], mime: 'application/java-vm',
    summary: (t) => t('Java class file: magic, version (mapped to the Java release), every constant pool entry with resolved references, class flags, this/super class and interfaces, each field and method with its access flags and descriptor, and attributes such as Code, ConstantValue, LineNumberTable and SourceFile.', 'Java sınıf dosyası: imza, sürüm (Java sürümüne eşlenmiş), referansları çözülmüş her sabit havuzu kaydı, sınıf bayrakları, this/super sınıfı ve arayüzler, erişim bayrakları ve tanımlayıcısıyla her alan ve metot; Code, ConstantValue, LineNumberTable ve SourceFile gibi öznitelikler.'),
    sampleNote: (t) => t('A 1.1 KB class compiled for this site with javac --release 17: a Runnable with a long and a double constant, a loop and a string concatenation through invokedynamic.', 'Bu site için javac --release 17 ile derlenmiş 1,1 KB’lık sınıf: bir long ve bir double sabiti, bir döngü ve invokedynamic üzerinden string birleştirme içeren bir Runnable.'),
  },
  {
    key: 'sqlite', name: 'SQLite', category: 'databases', match: (b) => at(b, 0, 'SQLite format 3\0'), parser: sqlite, sample: 'sqlite/sample.sqlite', exts: ['sqlite', 'sqlite3', 'db'], mime: 'application/vnd.sqlite3',
    summary: (t) => t('SQLite 3 database: 100-byte header, b-tree pages with cell pointers, cells, records and column values, overflow chains, freelist trunk and leaf pages, pointer-map pages.', 'SQLite 3 veritabanı: 100 byte’lık başlık, hücre işaretçileri, hücreler, kayıtlar ve sütun değerleriyle b-tree sayfaları, taşma zincirleri, boş liste gövde ve yaprak sayfaları, işaretçi haritası sayfaları.'),
    sampleNote: (t) => t('A 4 KB database with 512-byte pages: one table with four rows (one long enough to spill onto an overflow page), an index, and a dropped table whose pages now sit on the freelist.', '512 byte’lık sayfalı 4 KB’lık veritabanı: dört satırlı bir tablo (biri taşma sayfasına geçecek kadar uzun), bir dizin ve sayfaları artık boş listede duran silinmiş bir tablo.'),
  },
  {
    key: 'mo', name: 'gettext MO', category: 'databases', match: moMatch, parser: mo, sample: 'mo/sample.mo', exts: ['mo', 'gmo'], mime: 'application/x-gettext-translation',
    summary: (t) => t('GNU gettext compiled message catalog: a 28-byte header with the magic in either byte order, the string count and the table offsets, two tables of length and offset pairs, a hash table of string indexes, then the NUL-terminated msgids and translations, the PO header among them.', 'GNU gettext derlenmiş ileti kataloğu: her iki byte sırasında sihirli sayıyı, dize sayısını ve tablo ofsetlerini taşıyan 28 byte’lık başlık, uzunluk ve ofset çiftlerinden oluşan iki tablo, dize indeksleri taşıyan bir hash tablosu, ardından aralarında PO başlığının da bulunduğu NUL ile biten msgid’ler ve çeviriler.'),
    sampleNote: (t) => t('Sample: three English strings with Turkish translations and a PO header naming File Anatomy as the translator, little-endian with a 5-slot hash table (342 bytes), compiled with msgfmt for this project.', 'Örnek: Türkçe çevirileri olan üç İngilizce dize ve çevirmen olarak File Anatomy’yi adlandıran bir PO başlığı; 5 yuvalı hash tablolu, little-endian (342 byte); bu proje için msgfmt ile derlendi.'),
  },
  {
    key: 'tsm', name: 'InfluxDB TSM', category: 'databases', match: tsmMatch, parser: tsm, sample: 'tsm/sample.tsm', exts: ['tsm'], mime: 'application/octet-stream',
    summary: (t) => t('InfluxDB TSM storage file: magic and version, data blocks with a checked CRC-32, block type and the encoding of each timestamp and value section, the key index with time ranges, and the footer.', 'InfluxDB TSM depolama dosyası: sihirli sayı ve sürüm, CRC-32’si denetlenen veri blokları, blok türü ve her zaman damgası ile değer bölümünün kodlaması, zaman aralıklarıyla anahtar dizini ve alt bilgi.'),
    sampleNote: (t) => t('Sample written byte by byte for this project after the tsm1 source: a float series cpu,host=a#!~#usage with four Gorilla-encoded points and an integer series with five run-length points, both on run-length timestamps (185 bytes).', 'Bu proje için tsm1 kaynağına göre byte byte yazılmış örnek: dört Gorilla kodlu noktalı cpu,host=a#!~#usage float serisi ve beş run-length noktalı bir tamsayı serisi, ikisi de run-length zaman damgalı (185 byte).'),
  },
  {
    key: 'pdf', name: 'PDF', category: 'documents', match: (b) => at(b, 0, '%PDF-'), parser: pdf, sample: 'pdf/sample.pdf', exts: ['pdf'], mime: 'application/pdf',
    summary: (t) => t('PDF document: header and binary marker, indirect objects with dictionaries and streams, cross-reference table entries checked against object offsets, trailer, startxref and %%EOF.', 'PDF belgesi: başlık ve ikili veri işareti, sözlük ve akışlarıyla dolaylı nesneler, nesne ofsetlerine göre doğrulanan çapraz başvuru tablosu kayıtları, trailer, startxref ve %%EOF.'),
    sampleNote: (t) => t('An 822-byte one-page PDF made for this site: catalog, page tree, a plain and a FlateDecode content stream, a font, document info and a classic xref table.', 'Bu site için hazırlanmış 822 byte’lık tek sayfalık PDF: katalog, sayfa ağacı, düz ve FlateDecode içerik akışı, bir yazı tipi, belge bilgisi ve klasik xref tablosu.'),
  },
  {
    key: 'pe', name: 'PE / EXE', category: 'executables', match: (b) => at(b, 0, 'MZ'), parser: pe, sample: 'pe/hello.exe', exts: ['exe', 'dll', 'sys', 'efi', 'scr'], mime: 'application/vnd.microsoft.portable-executable',
    summary: (t) => t('Windows executables and DLLs: MS-DOS header and stub, Rich header, COFF and optional headers, data directories, section table, imports and the image checksum.', 'Windows çalıştırılabilirleri ve DLL’leri: MS-DOS başlığı ve saplaması, Rich başlığı, COFF ve isteğe bağlı başlıklar, veri dizinleri, bölüm tablosu, içe aktarımlar ve görüntü sağlaması.'),
    sampleNote: (t) => t('A 2 KB 64-bit console program written byte by byte for this site: it calls ExitProcess(42) from KERNEL32.dll, carries a small Rich header with a valid key, an empty .bss section, a valid checksum and a 16-byte overlay.', 'Bu site için byte byte yazılmış 2 KB’lık 64-bit konsol programı: KERNEL32.dll’den ExitProcess(42) çağırır; anahtarı doğru küçük bir Rich başlığı, boş bir .bss bölümü, doğru bir sağlama ve 16 byte’lık ek veri (overlay) taşır.'),
  },
  {
    key: 'macho', name: 'Mach-O', category: 'executables', match: (b) => at(b, 0, '\xCF\xFA\xED\xFE') || at(b, 0, '\xFE\xED\xFA\xCF'), parser: macho, sample: 'macho/hello.macho', exts: ['dylib', 'bundle', 'macho'], mime: 'application/x-mach-binary',
    summary: (t) => t('macOS and iOS 64-bit binaries: mach_header_64, load commands, segments and sections, symbol and string tables, chained fixups and the embedded code signature.', 'macOS ve iOS 64-bit ikilileri: mach_header_64, yükleme komutları, segmentler ve bölümler, sembol ve string tabloları, zincirli düzeltmeler ve gömülü kod imzası.'),
    sampleNote: (t) => t('A tiny arm64 macOS program compiled with clang for this site: it returns a byte of the string “Hello from File Anatomy”. It has __PAGEZERO, __TEXT with three sections, __LINKEDIT and an ad-hoc code signature; most of its 16 KB is page-alignment padding.', 'Bu site için clang ile derlenmiş küçük bir arm64 macOS programı: “Hello from File Anatomy” string’inden bir byte döndürür. __PAGEZERO, üç bölümlü __TEXT, __LINKEDIT ve ad-hoc kod imzası içerir; 16 KB’ının çoğu sayfa hizalama dolgusudur.'),
  },
  {
    key: 'avif', name: 'AVIF', category: 'images', match: avifMatch, parser: mp4, sample: 'avif/sample.avif', exts: ['avif', 'avifs'], mime: 'image/avif',
    summary: (t) => t('AV1 Image File Format: HEIF boxes around an AV1-coded image. ftyp carries the avif brand; meta holds the pict handler, the primary item, item locations (iloc), item info, and properties such as size (ispe), bit depth (pixi), AV1 config and colour; mdat holds the AV1 data.', 'AV1 Image File Format: AV1 ile kodlanmış bir görselin etrafındaki HEIF kutuları. ftyp avif markasını taşır; meta pict işleyicisini, birincil öğeyi, öğe konumlarını (iloc), öğe bilgisini ve boyut (ispe), bit derinliği (pixi), AV1 yapılandırması ve renk gibi özellikleri tutar; mdat AV1 verisini taşır.'),
    sampleNote: (t) => t('Sample: an 8×8 gradient, 8-bit 4:2:0 (302 bytes), encoded with avifenc for this project.', 'Örnek: 8×8 gradyan, 8 bit 4:2:0 (302 byte); bu proje için avifenc ile kodlandı.'),
  },
  {
    key: 'mov', name: 'QuickTime', category: 'video', match: movMatch, parser: mp4, sample: 'mov/sample.mov', exts: ['mov', 'qt'], mime: 'video/quicktime',
    summary: (t) => t('QuickTime movie: a tree of atoms (size, type, body). ftyp with the qt brand, a wide placeholder, mdat with the media and moov with tracks, sample descriptions and sample tables.', 'QuickTime filmi: atomlardan (boyut, tür, gövde) oluşan bir ağaç. qt markalı ftyp, wide yer tutucusu, medyayı taşıyan mdat ve izleri, örnek tanımlarını ve örnek tablolarını taşıyan moov.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 MJPEG test pattern at 2 fps (1 414 bytes), written by FFmpeg for this project.', 'Örnek: 2 fps hızında 16×16 MJPEG test deseninin bir saniyesi (1 414 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  {
    key: 'mp4', name: 'MP4', category: 'video', match: (b) => ['ftyp', 'styp', 'moov', 'mdat'].some((s) => at(b, 4, s)), parser: mp4, sample: 'mp4/sample.mp4', exts: ['mp4', 'm4a', 'm4v', '3gp'], mime: 'video/mp4',
    summary: (t) => t('ISO base media file: nested boxes (ftyp, moov, mdat), each with a size and a four-character type.', 'ISO temel medya dosyası: her biri boyut ve dört karakterli tür taşıyan iç içe kutular (ftyp, moov, mdat).'),
    sampleNote: (t) => t('Sample: 1-second, 16×16 H.264 video with two frames, moov before mdat (made for this project).', 'Örnek: iki kareli, 1 saniyelik 16×16 H.264 video; moov, mdat’tan önce (bu proje için üretildi).'),
  },
  {
    key: 'tar', name: 'tar', category: 'archives', match: (b) => at(b, 257, 'ustar'), parser: tar, sample: 'tar/sample.tar', exts: ['tar'], mime: 'application/x-tar',
    summary: (t) => t('Uncompressed archive of 512-byte blocks: a header per entry with octal fields and a checksum, followed by the file data.', '512 byte’lık bloklardan oluşan sıkıştırmasız arşiv: her kayıt için sekizlik alanlar ve sağlama içeren bir başlık, ardından dosya verisi.'),
    sampleNote: (t) => t('Sample: a directory, a file with a PAX comment record and a symbolic link (made for this project).', 'Örnek: bir dizin, PAX yorum kaydı olan bir dosya ve bir sembolik bağlantı (bu proje için üretildi).'),
  },
  {
    key: 'ico', name: 'ICO', category: 'images', match: (b) => (at(b, 0, '\0\0\x01\0') || at(b, 0, '\0\0\x02\0')) && b.length > 6 && b[4]! + b[5]! > 0, parser: ico, sample: 'ico/sample.ico', exts: ['ico', 'cur'], mime: 'image/vnd.microsoft.icon',
    summary: (t) => t('Windows icon or cursor: a directory of sizes, each pointing to a BMP-style image or a full PNG.', 'Windows simgesi ya da imleci: her biri BMP tarzı bir görüntüyü ya da tam bir PNG’yi gösteren boyut dizini.'),
    sampleNote: (t) => t('Sample: a 16×16 32-bit BMP icon and a 32×32 PNG icon in one file (made for this project).', 'Örnek: tek dosyada 16×16, 32 bit BMP simgesi ve 32×32 PNG simgesi (bu proje için üretildi).'),
  },
  {
    key: 'aac', name: 'AAC', category: 'audio', match: aacMatch, parser: aac, sample: 'aac/sample.aac', exts: ['aac', 'adts'], mime: 'audio/aac',
    summary: (t) => t('Raw AAC audio in ADTS frames: each frame starts with a 7-byte header (sync word, profile, sample rate, channels, frame length) and an optional CRC, followed by the encoded audio. An ID3v2 tag may come first.', 'ADTS çerçevelerinde ham AAC sesi: her çerçeve 7 byte’lık bir başlıkla (eşzamanlama sözcüğü, profil, örnekleme hızı, kanallar, çerçeve uzunluğu) ve isteğe bağlı CRC ile başlar, ardından kodlanmış ses gelir. Önde bir ID3v2 etiketi olabilir.'),
    sampleNote: (t) => t('Sample: 0.15 s of a 440 Hz tone, AAC LC mono at 22 050 Hz, five ADTS frames (766 bytes), encoded with FFmpeg for this project.', 'Örnek: 440 Hz tonun 0,15 saniyesi, 22 050 Hz mono AAC LC, beş ADTS çerçevesi (766 byte); bu proje için FFmpeg ile kodlandı.'),
  },
  {
    key: 'mp3', name: 'MP3', category: 'audio', match: (b) => at(b, 0, 'ID3') || (b.length >= 4 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x18) !== 0x08 && (b[1]! & 0x06) !== 0 && b[2]! >> 4 !== 15 && b[2]! >> 4 !== 0 && (b[2]! & 0x0c) !== 0x0c), parser: mp3, sample: 'mp3/tone.mp3', exts: ['mp3'], mime: 'audio/mpeg',
    summary: (t) => t('MPEG audio: an ID3v2 tag with text frames, then self-contained frames, each starting with a 4-byte sync header, and an optional ID3v1 tag at the end.', 'MPEG ses: metin çerçeveli bir ID3v2 etiketi, ardından her biri 4 byte’lık eşleme başlığıyla başlayan bağımsız çerçeveler ve sonda isteğe bağlı ID3v1 etiketi.'),
    sampleNote: (t) => t('Sample: 0.25 s 440 Hz tone, MPEG-2.5 Layer III 8 kbps mono, with ID3v2.3 and ID3v1 titles and a LAME Info frame (made for this project).', 'Örnek: 0,25 sn’lik 440 Hz ton, MPEG-2.5 Layer III 8 kbps mono; ID3v2.3 ve ID3v1 başlıkları ve LAME Info çerçevesi ile (bu proje için üretildi).'),
  },
  {
    key: 'x509', name: 'X.509 / PEM', category: 'security', match: x509Match, parser: x509, sample: 'x509/sample.crt', exts: ['crt', 'cer', 'pem', 'der', 'key', 'csr', 'p8'], mime: 'application/x-x509-ca-cert',
    summary: (t) => t('X.509 certificates and PEM keys: the PEM armour, then every ASN.1 DER element mapped back to its base64 characters; version, serial, issuer, validity, subject, public key, extensions and signature, with the key type and size, the curve, the signature hash and the encryption of private keys (PBES2 or legacy DEK-Info) named.', 'X.509 sertifikaları ve PEM anahtarları: PEM zırhı, ardından base64 karakterlerine geri eşlenmiş her ASN.1 DER öğesi; sürüm, seri, düzenleyen, geçerlilik, konu, açık anahtar, uzantılar ve imza; anahtar türü ve boyutu, eğri, imza özeti ve özel anahtarların şifrelemesi (PBES2 ya da eski DEK-Info) adlandırılmış olarak.'),
    sampleNote: (t) => t('Sample: a self-signed certificate for fileanatomy.com with an EC P-256 key, signed with ECDSA SHA-256, with SAN, key usage, extended key usage and key identifiers (made for this project).', 'Örnek: fileanatomy.com için EC P-256 anahtarlı, ECDSA SHA-256 ile imzalanmış; SAN, anahtar kullanımı, genişletilmiş anahtar kullanımı ve anahtar kimlikleri içeren kendinden imzalı bir sertifika (bu proje için üretildi).'),
  },
  {
    key: 'deb', name: 'Debian package', category: 'executables', match: debMatch, parser: deb, sample: 'deb/sample.deb', exts: ['deb', 'udeb'], mime: 'application/vnd.debian.binary-package',
    summary: (t) => t('Debian package: a Unix ar archive with three members (debian-binary, control.tar, data.tar), each behind a 60-byte text header; the compression of each tar is named and gzip members are split into header, DEFLATE data and trailer. Static libraries (.a) use the same ar container.', 'Debian paketi: her biri 60 byte’lık metin başlığının ardında duran üç üyeli (debian-binary, control.tar, data.tar) bir Unix ar arşivi; her tar’ın sıkıştırması adlandırılır, gzip üyeleri başlık, DEFLATE verisi ve kapanış olarak ayrılır. Statik kütüphaneler (.a) da aynı ar kapsayıcısını kullanır.'),
    sampleNote: (t) => t('Sample: a 766-byte package with a control file and one README, built with Python’s tarfile and gzip (made for this project).', 'Örnek: bir control dosyası ve tek bir README içeren 766 byte’lık paket; Python’un tarfile ve gzip modülleriyle üretildi (bu proje için).'),
  },
  {
    key: 'svg', name: 'SVG', category: 'images', match: svgMatch, parser: svg, sample: 'svg/sample.svg', exts: ['svg'], mime: 'image/svg+xml',
    summary: (t) => t('Scalable Vector Graphics: XML text with an optional prolog (XML declaration, comments, DOCTYPE) and an <svg> root element whose width, height and viewBox set the drawing size; each top-level element, tag and text run is a field.', 'Ölçeklenebilir vektör grafikleri: isteğe bağlı bir girişi (XML bildirimi, yorumlar, DOCTYPE) ve width, height ile viewBox öznitelikleri çizim boyutunu belirleyen bir <svg> kök öğesi olan XML metni; her üst düzey öğe, etiket ve metin parçası bir alandır.'),
    sampleNote: (t) => t('Sample: a 595-byte drawing with a gradient, a rectangle, a circle and a text label, written by hand for this project.', 'Örnek: bir gradyan, bir dikdörtgen, bir daire ve bir metin etiketi içeren 595 byte’lık çizim; bu proje için elle yazıldı.'),
  },
  {
    key: 'tga', name: 'TGA', category: 'images', match: tgaMatch, parser: tga, sample: 'tga/sample.tga', exts: ['tga', 'icb', 'vda', 'vst'], mime: 'image/x-tga',
    summary: (t) => t('Truevision TGA: an 18-byte header with the image type, size and pixel depth, an optional image ID and colour map, pixels stored raw or as run-length packets, and the TGA 2.0 extension area and footer at the end.', 'Truevision TGA: görüntü türünü, boyutu ve piksel derinliğini taşıyan 18 byte’lık başlık, isteğe bağlı görüntü kimliği ve palet, ham ya da run-length paketleri olarak saklanan pikseller, sonda da TGA 2.0 uzantı alanı ve alt bilgisi.'),
    sampleNote: (t) => t('Sample: an 8×4 true-colour image with RLE packets, an extension area and the TGA 2.0 footer (592 bytes), made for this project.', 'Örnek: RLE paketleri, uzantı alanı ve TGA 2.0 alt bilgisi olan 8×4 gerçek renkli görüntü (592 byte); bu proje için hazırlandı.'),
  },
  {
    key: 'dds', name: 'DDS', category: 'images', match: ddsMatch, parser: dds, sample: 'dds/sample.dds', exts: ['dds'], mime: 'image/vnd-ms.dds',
    summary: (t) => t('DirectDraw Surface texture: the "DDS " magic, a 124-byte header with the size, mip count and pixel format (FourCC or bit masks), an optional DX10 header with the DXGI format, then every mip level of every face and array slice.', 'DirectDraw Surface dokusu: "DDS " sihirli sayısı, boyutu, mip sayısını ve piksel biçimini (FourCC ya da bit maskeleri) taşıyan 124 byte’lık başlık, DXGI biçimli isteğe bağlı DX10 başlığı, ardından her yüzün ve dizi diliminin her mip seviyesi.'),
    sampleNote: (t) => t('Sample: a 16×16 DXT1 texture with five mip levels (312 bytes), written by ImageMagick for this project.', 'Örnek: beş mip seviyeli 16×16 DXT1 dokusu (312 byte); bu proje için ImageMagick ile yazıldı.'),
  },
  {
    key: 'dicom', name: 'DICOM', category: 'images', match: dicomMatch, parser: dicom, sample: 'dicom/sample.dcm', exts: ['dcm', 'dicom'], mime: 'application/dicom',
    summary: (t) => t('DICOM Part 10 medical image file: a 128-byte preamble, the DICM prefix, the File Meta Information group with the transfer syntax, then data elements of tag, VR, length and value, from patient and study attributes to Pixel Data.', 'DICOM Part 10 tıbbi görüntü dosyası: 128 byte’lık önsöz, DICM öneki, aktarım sözdizimini taşıyan dosya meta bilgisi grubu, ardından hasta ve çalışma özniteliklerinden Pixel Data’ya kadar etiket, VR, uzunluk ve değerden oluşan veri öğeleri.'),
    sampleNote: (t) => t('Sample: an 8×8 8-bit greyscale Secondary Capture image in explicit VR little endian, patient name ANONYMOUS and synthetic UIDs (764 bytes), made byte by byte for this project.', 'Örnek: açık VR little endian, hasta adı ANONYMOUS ve yapay UID’li 8×8 8 bit gri tonlamalı Secondary Capture görüntüsü (764 byte); bu proje için byte byte hazırlandı.'),
  },
  {
    key: 'tiff', name: 'TIFF', category: 'images', match: tiffMatch, parser: tiff, sample: 'tiff/sample.tif', exts: ['tif', 'tiff', 'exif'], mime: 'image/tiff',
    summary: (t) => t('Tagged Image File Format, the same structure Exif metadata uses: an 8-byte header with the byte order (II or MM), the number 42 and the offset of IFD0. Each IFD lists 12-byte tag entries and the next IFD offset; strip offsets and byte counts point to the pixels.', 'Tagged Image File Format; Exif meta verisi de aynı yapıyı kullanır: byte sırasını (II ya da MM), 42 sayısını ve IFD0 ofsetini taşıyan 8 byte’lık başlık. Her IFD 12 byte’lık etiket girdilerini ve sonraki IFD ofsetini listeler; şerit ofsetleri ve byte sayıları piksellere işaret eder.'),
    sampleNote: (t) => t('Sample: an 8×4 RGB image with Exif and GPS IFDs and one uncompressed strip (496 bytes), written by Pillow for this project.', 'Örnek: Exif ve GPS IFD’leri ve sıkıştırmasız tek bir şeridi olan 8×4 RGB görüntü (496 byte); bu proje için Pillow ile yazıldı.'),
  },
  {
    key: 'gbr', name: 'GIMP brush', category: 'images', match: gbrMatch, parser: gbr, sample: 'gbr/sample.gbr', exts: ['gbr'], mime: 'image/x-gimp-gbr',
    summary: (t) => t('GIMP brush: a big-endian header with the header size, version, width, height and bytes per pixel, the "GIMP" magic and stroke spacing in version 2, a UTF-8 brush name, then raw greyscale or RGBA pixels.', 'GIMP fırçası: başlık boyutunu, sürümü, genişliği, yüksekliği ve piksel başına byte sayısını taşıyan big-endian başlık, sürüm 2’de "GIMP" sihirli sayısı ve darbe aralığı, UTF-8 fırça adı, ardından ham gri tonlamalı ya da RGBA pikseller.'),
    sampleNote: (t) => t('Sample: a 12×12 soft round greyscale brush named "File Anatomy round" with 25 % spacing (191 bytes), written byte by byte for this project.', 'Örnek: %25 aralıklı, "File Anatomy round" adlı 12×12 yumuşak yuvarlak gri tonlamalı fırça (191 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'icc', name: 'ICC profile', category: 'images', match: iccMatch, parser: icc, sample: 'icc/sample.icc', exts: ['icc', 'icm'], mime: 'application/vnd.iccprofile',
    summary: (t) => t('ICC colour profile: a 128-byte header with the profile size, version, device class, colour spaces, rendering intent, D50 illuminant and MD5 profile ID, then a tag table of signature, offset and size entries pointing to typed data elements such as mluc text, XYZ numbers and tone curves.', 'ICC renk profili: profil boyutunu, sürümü, aygıt sınıfını, renk uzaylarını, görüntü oluşturma amacını, D50 aydınlatıcısını ve MD5 profil kimliğini taşıyan 128 byte’lık başlık, ardından mluc metni, XYZ sayıları ve ton eğrileri gibi türlü veri öğelerini gösteren imza, ofset ve boyut girdilerinden oluşan etiket tablosu.'),
    sampleNote: (t) => t('Sample: a version 4.4 sRGB display profile with ten tags, three of them sharing one parametric tone curve, and a valid MD5 profile ID, made byte by byte for this project (584 bytes).', 'Örnek: on etiketi olan, üçü tek bir parametrik ton eğrisini paylaşan ve geçerli MD5 profil kimliği taşıyan sürüm 4.4 sRGB ekran profili; bu proje için byte byte hazırlandı (584 byte).'),
  },
  {
    key: 'nitf', name: 'NITF', category: 'images', match: nitfMatch, parser: nitf, sample: 'nitf/sample.ntf', exts: ['ntf', 'nitf', 'nsf'], mime: 'application/vnd.nitf',
    summary: (t) => t('National Imagery Transmission Format 2.1 and its NATO twin NSIF 1.0: an ASCII file header of fixed-width fields with the version, complexity level, date, title and a 167-byte security block, then a table of segment lengths. Image, graphic, text and data extension segments follow, each a subheader of named ASCII fields and its data.', 'National Imagery Transmission Format 2.1 ve NATO karşılığı NSIF 1.0: sürümü, karmaşıklık düzeyini, tarihi, başlığı ve 167 byte’lık güvenlik bloğunu taşıyan sabit genişlikli alanlardan oluşan bir ASCII dosya başlığı, ardından bölüm uzunlukları tablosu. Sonra görüntü, grafik, metin ve veri uzantısı bölümleri gelir; her biri adlandırılmış ASCII alanlardan oluşan bir alt başlık ve verisidir.'),
    sampleNote: (t) => t('Sample: an 8×8 8-bit greyscale image, uncompressed and UNCLASSIFIED, in a NITF 2.1 file with synthetic text only (907 bytes), written byte by byte for this project.', 'Örnek: yalnızca yapay metin taşıyan bir NITF 2.1 dosyasında sıkıştırmasız ve UNCLASSIFIED işaretli 8×8 boyutunda 8 bit gri görüntü (907 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'pcx', name: 'PCX', category: 'images', match: pcxMatch, parser: pcx, sample: 'pcx/sample.pcx', exts: ['pcx', 'pcc'], mime: 'image/x-pcx',
    summary: (t) => t('ZSoft PCX image: a 128-byte header with the version, RLE encoding, bit depth, image window, DPI, 16-colour EGA palette, plane count and bytes per line, then run-length encoded scan lines and, in 8-bit files, a 256-colour VGA palette after a 0x0C marker at the end.', 'ZSoft PCX görüntüsü: sürümü, RLE kodlamasını, bit derinliğini, görüntü penceresini, DPI’ı, 16 renkli EGA paletini, düzlem sayısını ve satır başına byte’ı taşıyan 128 byte’lık başlık, ardından run-length kodlu tarama satırları ve 8 bitlik dosyalarda sonda 0x0C işaretçisinden sonra 256 renkli VGA paleti.'),
    sampleNote: (t) => t('Sample: a 16×8 8-bit paletted image with run and literal scan lines and the 256-colour VGA palette (993 bytes), written by Pillow for this project.', 'Örnek: tekrar ve düz tarama satırları ile 256 renkli VGA paleti olan 16×8, 8 bitlik paletli görüntü (993 byte); bu proje için Pillow ile yazıldı.'),
  },
  {
    key: 'dcx', name: 'DCX', category: 'images', match: dcxMatch, parser: dcx, sample: 'dcx/sample.dcx', exts: ['dcx'], mime: 'image/x-dcx',
    summary: (t) => t('Multi-page PCX (DCX): the 0x3ADE68B1 magic, a table of up to 1023 page offsets ended by a zero, then one complete PCX image per page, each with its 128-byte header, RLE scan lines and optional VGA palette.', 'Çok sayfalı PCX (DCX): 0x3ADE68B1 sihirli sayısı, sıfırla biten en fazla 1023 sayfa ofsetlik bir tablo, ardından her sayfa için 128 byte’lık başlığı, RLE tarama satırları ve isteğe bağlı VGA paletiyle eksiksiz bir PCX görüntüsü.'),
    sampleNote: (t) => t('Sample: two 24-bit PCX pages, 4×2 and 3×3 pixels, behind a full 1024-slot page table (4 386 bytes), written by ImageMagick for this project.', 'Örnek: tam 1024 yuvalı sayfa tablosunun ardından 4×2 ve 3×3 piksellik iki 24 bitlik PCX sayfası (4 386 byte); bu proje için ImageMagick ile yazıldı.'),
  },
  {
    key: 'pif', name: 'PIF', category: 'images', match: pifMatch, parser: pif, sample: 'pif/sample.pif', exts: ['pif'], mime: 'image/x-pif',
    summary: (t) => t('Portable Image Format: the "PIF\\0" signature, a 12-byte file header with the file size and pixel data offset, a 16-byte information header with the image type, bits per pixel, size and compression, an optional colour table, then raw or run-length encoded pixels.', 'Portable Image Format: "PIF\\0" imzası, dosya boyutunu ve piksel verisi ofsetini taşıyan 12 byte’lık dosya başlığı, görüntü türünü, piksel başına biti, boyutu ve sıkıştırmayı taşıyan 16 byte’lık bilgi başlığı, isteğe bağlı renk tablosu, ardından ham ya da run-length kodlu pikseller.'),
    sampleNote: (t) => t('Sample: an 8×4 indexed image with a 4-colour RGB888 table and five RLE packets (57 bytes), written byte by byte for this project.', 'Örnek: 4 renkli RGB888 tablolu ve beş RLE paketli 8×4 indeksli görüntü (57 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'tim', name: 'PSX TIM', category: 'images', match: timMatch, parser: tim, sample: 'tim/sample.tim', exts: ['tim'], mime: 'image/x-sony-tim',
    summary: (t) => t('PlayStation TIM texture: an 8-byte header with the 0x10 ID and the pixel mode flags, an optional CLUT block of 16-bit colours, and an image block placed at an X, Y position in the console\'s video memory.', 'PlayStation TIM dokusu: 0x10 kimliğini ve piksel modu bayraklarını taşıyan 8 byte’lık başlık, 16 bitlik renklerden oluşan isteğe bağlı bir CLUT bloğu ve konsolun video belleğinde bir X, Y konumuna yerleşen görüntü bloğu.'),
    sampleNote: (t) => t('Sample: a 16×8 4-bit image with a 16-colour CLUT (128 bytes), written byte by byte for this project.', 'Örnek: 16 renkli CLUT’lu 16×8 boyutunda 4 bitlik görüntü (128 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'wmf', name: 'WMF', category: 'images', match: wmfMatch, parser: wmf, sample: 'wmf/sample.wmf', exts: ['wmf'], mime: 'image/wmf',
    summary: (t) => t('Windows Metafile: an optional 22-byte Aldus placeable header with the bounding box, units per inch and an XOR checksum, an 18-byte META_HEADER, then GDI drawing records, each a size in 16-bit words and a function number, up to META_EOF.', 'Windows Metafile: sınır kutusu, inç başına birim ve XOR sağlaması taşıyan isteğe bağlı 22 byte’lık Aldus yerleştirilebilir başlığı, 18 byte’lık META_HEADER, ardından META_EOF’a kadar her biri 16 bitlik sözcük cinsinden bir boyut ve bir işlev numarası taşıyan GDI çizim kayıtları.'),
    sampleNote: (t) => t('Sample: a placeable metafile that draws a rectangle, an ellipse, a line and the text “File Anatomy” with one pen and one brush (216 bytes), written byte by byte for this project.', 'Örnek: bir kalem ve bir fırçayla dikdörtgen, elips, çizgi ve “File Anatomy” metnini çizen yerleştirilebilir metafile (216 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'xwd', name: 'XWD', category: 'images', match: xwdMatch, parser: xwd, sample: 'xwd/sample.xwd', exts: ['xwd'], mime: 'image/x-xwindowdump',
    summary: (t) => t('X Window Dump: a big-endian header of 25 32-bit fields with the pixmap format, depth, size, byte order and visual class, then the window name, 12-byte colour map entries and the pixels as scan lines or bit planes.', 'X Window Dump: pixmap biçimini, derinliği, boyutu, byte sırasını ve görsel sınıfını taşıyan 25 adet 32 bitlik alandan oluşan big-endian başlık, ardından pencere adı, 12 byte’lık palet girdileri ve tarama satırları ya da bit düzlemleri olarak pikseller.'),
    sampleNote: (t) => t('Sample: an 8×4 8-bit PseudoColor dump of a window named "File Anatomy" with a 4-entry colour map (193 bytes), written byte by byte for this project.', 'Örnek: 4 girdilik paleti olan, "File Anatomy" adlı bir pencerenin 8×4 boyutlu 8 bit PseudoColor dökümü (193 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'avi', name: 'AVI', category: 'video', match: aviMatch, parser: avi, sample: 'avi/sample.avi', exts: ['avi'], mime: 'video/x-msvideo',
    summary: (t) => t('Audio Video Interleave: a RIFF form of chunks. LIST hdrl holds the main header and one stream list per track (stream header, BITMAPINFOHEADER or WAVEFORMATEX), LIST movi holds the interleaved frames, and idx1 indexes them.', 'Audio Video Interleave: parçalardan oluşan bir RIFF formu. LIST hdrl ana başlığı ve her iz için bir akış listesini (akış başlığı, BITMAPINFOHEADER ya da WAVEFORMATEX), LIST movi iç içe kareleri taşır, idx1 bunları dizinler.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 MJPEG test pattern at 2 fps with 8 kHz PCM audio (18 894 bytes, most of it OpenDML padding), written by FFmpeg for this project.', 'Örnek: 2 fps hızında 16×16 MJPEG test deseni ve 8 kHz PCM sesten oluşan bir saniye (18 894 byte, çoğu OpenDML dolgusu); bu proje için FFmpeg ile yazıldı.'),
  },
  {
    key: 'mkv', name: 'Matroska', category: 'video', match: mkvMatch, parser: mkv, sample: 'mkv/sample.mkv', exts: ['mkv', 'mka', 'mks', 'mk3d'], mime: 'video/x-matroska',
    summary: (t) => t('Matroska: an EBML tree of elements, each a variable-length ID, size and data. The EBML header names the document type; one Segment holds SeekHead, Info, Tracks, Clusters of SimpleBlocks, Cues and Tags.', 'Matroska: her biri değişken uzunluklu kimlik, boyut ve veriden oluşan EBML öğe ağacı. EBML başlığı belge türünü söyler; tek bir Segment SeekHead, Info, Tracks, SimpleBlock’lardan oluşan Cluster’lar, Cues ve Tags taşır.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 MJPEG test pattern at 2 fps with a title tag (1 241 bytes), written by FFmpeg for this project.', 'Örnek: 2 fps hızında 16×16 MJPEG test deseninin bir saniyesi ve başlık etiketi (1 241 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  {
    key: 'webm', name: 'WebM', category: 'video', match: webmMatch, parser: mkv, sample: 'webm/sample.webm', exts: ['webm'], mime: 'video/webm',
    summary: (t) => t('WebM: the Matroska EBML layout with DocType "webm" and royalty-free codecs. The map shows the header, SeekHead, Info, the VP8/VP9/AV1 and Opus/Vorbis tracks, each Cluster with its blocks, and Cues.', 'WebM: DocType "webm" ve telifsiz codec’lerle Matroska EBML düzeni. Harita başlığı, SeekHead’i, Info’yu, VP8/VP9/AV1 ve Opus/Vorbis izlerini, bloklarıyla her Cluster’ı ve Cues’u gösterir.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 VP8 test pattern with Opus audio (2 255 bytes), written by FFmpeg for this project.', 'Örnek: Opus sesli 16×16 VP8 test deseninin bir saniyesi (2 255 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  {
    key: 'sevenzip', name: '7-Zip', category: 'archives', match: sevenZipMatch, parser: sevenZip, sample: 'sevenzip/sample.7z', exts: ['7z'], mime: 'application/x-7z-compressed',
    summary: (t) => t('7-Zip archive: a 32-byte signature header with the offset, size and CRC of the header at the end, the packed streams, then the header: pack info, folders with their coder chains (LZMA2, LZMA, BCJ, AES...), unpack sizes, substreams and the file list with names, times and attributes.', '7-Zip arşivi: sondaki başlığın konumunu, boyutunu ve CRC’sini taşıyan 32 byte’lık imza başlığı, paketli akışlar, ardından başlık: paket bilgisi, kodlayıcı zincirleriyle (LZMA2, LZMA, BCJ, AES...) klasörler, açılmış boyutlar, alt akışlar ve adlar, zamanlar ve özniteliklerle dosya listesi.'),
    sampleNote: (t) => t('Sample: a folder with notes.md and hello.txt, compressed with LZMA2 in one solid block and a plain header (236 bytes), made with 7-Zip -mhc=off for this project.', 'Örnek: notes.md içeren bir klasör ve hello.txt; tek bir katı blokta LZMA2 ile sıkıştırılmış, düz başlıklı (236 byte); bu proje için 7-Zip -mhc=off ile yapıldı.'),
  },
  {
    key: 'rar', name: 'RAR', category: 'archives', match: rarMatch, parser: rar, sample: 'rar/sample.rar', exts: ['rar'], mime: 'application/vnd.rar',
    summary: (t) => t('RAR archive: the signature, then blocks, each with a header CRC, size, type and flags. RAR 5 uses variable-length integers: a main header, file headers (flags, sizes, attributes, time, data CRC, compression, host OS, name) followed by the packed data, service headers and an end block. RAR 4 block headers are mapped too.', 'RAR arşivi: imza, ardından her biri başlık CRC’si, boyut, tür ve bayraklar taşıyan bloklar. RAR 5 değişken uzunluklu tamsayılar kullanır: bir ana başlık, ardından paketli verinin geldiği dosya başlıkları (bayraklar, boyutlar, öznitelikler, zaman, veri CRC’si, sıkıştırma, ana işletim sistemi, ad), hizmet başlıkları ve bir son bloğu. RAR 4 blok başlıkları da eşlenir.'),
    sampleNote: (t) => t('Sample: a folder with notes.md and hello.txt, stored uncompressed in RAR 5 (164 bytes), built byte by byte for this project and checked with 7-Zip.', 'Örnek: notes.md içeren bir klasör ve hello.txt; RAR 5 içinde sıkıştırılmadan saklandı (164 byte); bu proje için byte byte oluşturuldu ve 7-Zip ile denetlendi.'),
  },
  {
    key: 'iso', name: 'ISO 9660', category: 'archives', match: isoMatch, parser: iso, sample: 'iso/sample.iso', exts: ['iso'], mime: 'application/x-iso9660-image',
    summary: (t) => t('ISO 9660 disc image: 2048-byte sectors. A 32 KiB system area, volume descriptors from sector 16 (primary, Joliet, El Torito boot record, terminator), L and M path tables, directory records with Rock Ridge entries, and file data on sector boundaries.', 'ISO 9660 disk kalıbı: 2048 byte’lık sektörler. 32 KiB sistem alanı, 16. sektörden itibaren birim tanımlayıcıları (birincil, Joliet, El Torito önyükleme kaydı, sonlandırıcı), L ve M yol tabloları, Rock Ridge kayıtlı dizin kayıtları ve sektör sınırlarında dosya verisi.'),
    sampleNote: (t) => t('Sample: a DOCS folder with NOTES.MD and HELLO.TXT, with Joliet and Rock Ridge (29 sectors, 59 392 bytes), made with hdiutil makehybrid for this project.', 'Örnek: NOTES.MD içeren bir DOCS klasörü ve HELLO.TXT; Joliet ve Rock Ridge ile (29 sektör, 59 392 byte); bu proje için hdiutil makehybrid ile yapıldı.'),
  },
  {
    key: 'dmg', name: 'DMG', category: 'executables', match: dmgMatch, parser: dmg, sample: 'dmg/sample.dmg', exts: ['dmg'], mime: 'application/x-apple-diskimage',
    summary: (t) => t('Apple disk image (UDIF): the data fork of compressed chunks (zlib, bzip2, LZFSE, LZMA, raw), each mapped to the partition and sectors it expands to, the XML property list with the blkx chunk tables, and the 512-byte koly trailer with offsets, checksums and the sector count.', 'Apple disk kalıbı (UDIF): her biri açıldığı bölüme ve sektörlere eşlenen sıkıştırılmış parçalardan (zlib, bzip2, LZFSE, LZMA, ham) oluşan veri çatalı, blkx parça tablolarını taşıyan XML özellik listesi ve konumları, sağlamaları ve sektör sayısını taşıyan 512 byte’lık koly kapanışı.'),
    sampleNote: (t) => t('Sample: a 10 MB FAT12 volume with hello.txt, compressed as UDZO (4 377 bytes), made with hdiutil for this project.', 'Örnek: hello.txt içeren 10 MB’lık FAT12 birimi, UDZO olarak sıkıştırıldı (4 377 byte); bu proje için hdiutil ile yapıldı.'),
  },
  {
    key: 'msi', name: 'MSI', category: 'executables', match: msiMatch, parser: msi, sample: 'msi/sample.msi', exts: ['msi', 'msp', 'msm'], mime: 'application/x-msi',
    summary: (t) => t('Windows Installer package: a Compound File Binary with a 512-byte header and DIFAT, FAT and mini FAT sectors, 128-byte directory entries and streams. Table stream names are decoded, and SummaryInformation, the string pool, the table list and the Property table are shown as values.', 'Windows Installer paketi: 512 byte’lık başlık ve DIFAT, FAT ve mini FAT sektörleri, 128 byte’lık dizin kayıtları ve akışlar içeren bir Compound File Binary. Tablo akış adları çözülür; SummaryInformation, dize havuzu, tablo listesi ve Property tablosu değer olarak gösterilir.'),
    sampleNote: (t) => t('Sample: a minimal installer database with summary information, a string pool and a Property table (3 584 bytes), written byte by byte for this project and checked with 7-Zip and olefile.', 'Örnek: özet bilgi, dize havuzu ve Property tablosu içeren en küçük kurulum veritabanı (3 584 byte); bu proje için byte byte yazıldı, 7-Zip ve olefile ile denetlendi.'),
  },
  {
    key: 'obj', name: 'OBJ', category: 'models', match: objMatch, parser: obj, sample: 'obj/sample.obj', exts: ['obj'], mime: 'model/obj',
    summary: (t) => t('Wavefront OBJ: a text model, one statement per line. The map names every line: vertices, texture coordinates, normals and faces (numbered), object and group names, smoothing groups, material library and material uses, comments.', 'Wavefront OBJ: satır başına bir ifade içeren metin model. Harita her satırı adlandırır: köşeler, doku koordinatları, normaller ve yüzler (numaralı), nesne ve grup adları, yumuşatma grupları, malzeme kütüphanesi ve malzeme kullanımları, yorumlar.'),
    sampleNote: (t) => t('Sample: a cube with normals and UVs (914 bytes), exported from Blender for this project.', 'Örnek: normalleri ve UV’leriyle bir küp (914 byte); bu proje için Blender’dan dışa aktarıldı.'),
  },
  {
    key: 'gltf', name: 'glTF', category: 'models', match: gltfMatch, parser: gltf, sample: 'gltf/sample.glb', exts: ['glb', 'gltf'], mime: 'model/gltf-binary',
    summary: (t) => t('glTF 2.0: in a GLB, the 12-byte header, the JSON chunk with one field per top-level member (asset, scenes, nodes, meshes, materials, accessors, bufferViews, buffers) and the BIN chunk, where every buffer view is named by the mesh attributes that read it. A JSON .gltf maps its members the same way.', 'glTF 2.0: GLB’de 12 byte’lık başlık, her üst düzey üye (asset, scenes, nodes, meshes, materials, accessors, bufferViews, buffers) için bir alan içeren JSON bloğu ve her arabellek görünümünün onu okuyan ağ öznitelikleriyle adlandırıldığı BIN bloğu. JSON .gltf üyelerini aynı biçimde eşler.'),
    sampleNote: (t) => t('Sample: a cube with normals, UVs and one material as GLB (1 944 bytes), exported from Blender for this project.', 'Örnek: normalleri, UV’leri ve bir malzemesiyle GLB olarak bir küp (1 944 byte); bu proje için Blender’dan dışa aktarıldı.'),
  },
  {
    key: 'fbx', name: 'FBX', category: 'models', match: fbxMatch, parser: fbx, sample: 'fbx/sample.fbx', exts: ['fbx'], mime: 'application/vnd.autodesk.fbx',
    summary: (t) => t('Binary FBX: the Kaydara header and version, then the node tree. Every node record maps its end offset, property count, property list length and name, each typed property (int, float, double, string, raw, and arrays with their zlib sizes) and its child records with the null record that closes them. Versions 7500 and later use 64-bit record fields.', 'İkili FBX: Kaydara başlığı ve sürümü, ardından düğüm ağacı. Her düğüm kaydı bitiş konumunu, özellik sayısını, özellik listesi uzunluğunu ve adını, her türlü özelliği (int, float, double, dize, ham ve zlib boyutlarıyla diziler) ve alt kayıtlarını onları kapatan boş kayıtla eşler. 7500 ve sonraki sürümler 64 bit kayıt alanları kullanır.'),
    sampleNote: (t) => t('Sample: a cube with one material as FBX 7.4 (15 180 bytes), exported from Blender for this project.', 'Örnek: bir malzemeli küp, FBX 7.4 (15 180 byte); bu proje için Blender’dan dışa aktarıldı.'),
  },
  {
    key: 'blend', name: 'Blender', category: 'models', match: blendMatch, parser: blend, sample: 'blend/sample.blend', exts: ['blend'], mime: 'application/x-blender',
    summary: (t) => t('Uncompressed .blend file: the header (old 12-byte or Blender 4.1+ 17-byte), then every file block with its code, SDNA index, old address, length and count. The DNA1 catalogue is decoded, so each block is named by its struct type, and datablocks by their ID name (OB, ME, MA...).', 'Sıkıştırılmamış .blend dosyası: başlık (eski 12 byte’lık ya da Blender 4.1+ 17 byte’lık), ardından kodu, SDNA dizini, eski adresi, uzunluğu ve sayısıyla her dosya bloğu. DNA1 kataloğu çözülür; böylece her blok yapı türüyle, veri blokları da ID adlarıyla (OB, ME, MA...) adlandırılır.'),
    sampleNote: (t) => t('Sample: a cube object, its mesh and one material written from Blender 5.2 without compression (164 413 bytes, mostly the DNA1 catalogue).', 'Örnek: bir küp nesnesi, ağı ve bir malzemesi; Blender 5.2’den sıkıştırmadan yazıldı (164 413 byte, çoğu DNA1 kataloğu).'),
  },
  {
    key: 'max3ds', name: '3DS', category: 'models', match: max3dsMatch, parser: max3ds, sample: 'max3ds/sample.3ds', exts: ['3ds'], mime: 'application/x-3ds',
    summary: (t) => t('3D Studio mesh: a tree of chunks, each with its ID and length. Materials show their name and colours; objects their triangle mesh with every vertex, texture coordinate and face, face material groups and the local matrix.', '3D Studio ağı: her biri kimliği ve uzunluğuyla bloklardan oluşan bir ağaç. Malzemeler adlarını ve renklerini, nesneler de her köşe, doku koordinatı ve yüzüyle üçgen ağlarını, yüz malzeme gruplarını ve yerel matrisi gösterir.'),
    sampleNote: (t) => t('Sample: a cube object with UVs and one material (473 bytes), written byte by byte for this project.', 'Örnek: UV’leri ve bir malzemesiyle bir küp nesnesi (473 byte); bu proje için byte byte yazıldı.'),
  },
  {
    key: 'gr2', name: 'Granny 3D', category: 'models', match: gr2Match, parser: gr2, sample: 'gr2/sample.gr2', exts: ['gr2'], mime: 'application/octet-stream',
    summary: (t) => t('Granny 3D (.gr2): the 16-byte signature with its byte order and pointer size, the file header with a checked CRC-32, root type and object references and tags, every 44-byte section header, section data, and the relocation and mixed-marshalling tables of uncompressed sections.', 'Granny 3D (.gr2): bayt sırası ve işaretçi boyutuyla 16 byte’lık imza, denetlenen CRC-32’si, kök tür ve nesne başvuruları ve etiketleriyle dosya başlığı, her 44 byte’lık bölüm başlığı, bölüm verisi ve sıkıştırılmamış bölümlerin yer değiştirme ve karma dönüştürme tabloları.'),
    sampleNote: (t) => t('Sample: a minimal little-endian 32-bit file with three uncompressed sections and one relocation (288 bytes), written byte by byte for this project from LSLib’s description of the format.', 'Örnek: üç sıkıştırılmamış bölüm ve bir yer değiştirme içeren en küçük little-endian 32 bit dosya (288 byte); bu proje için LSLib’in format tanımından byte byte yazıldı.'),
  },
  // Last: DBF has no magic, only a version byte and header lengths, so every magic-based format goes first.
  {
    key: 'dbf', name: 'dBASE DBF', category: 'databases', match: dbfMatch, parser: dbf, sample: 'dbf/sample.dbf', exts: ['dbf'], mime: 'application/x-dbf',
    summary: (t) => t('dBASE and FoxPro DBF table: a 32-byte header with the version, last update date, record count, header and record lengths and language driver, 32-byte column descriptors ended by 0x0D, the Visual FoxPro database backlink, then fixed-length records that each start with a deletion flag and hold typed column values.', 'dBASE ve FoxPro DBF tablosu: sürümü, son güncelleme tarihini, kayıt sayısını, başlık ve kayıt uzunluklarını ve dil sürücüsünü taşıyan 32 byte’lık başlık, 0x0D ile biten 32 byte’lık sütun tanımlayıcıları, Visual FoxPro veritabanı geri bağlantısı, ardından her biri bir silme işaretiyle başlayıp türlü sütun değerleri taşıyan sabit uzunluklu kayıtlar.'),
    sampleNote: (t) => t('Sample: a dBASE III table with three columns (name, count, date) and three records, the second marked deleted (202 bytes), made for this project.', 'Örnek: üç sütunlu (ad, sayı, tarih) ve üç kayıtlı, ikinci kaydı silinmiş olarak işaretli bir dBASE III tablosu (202 byte); bu proje için hazırlandı.'),
  },
];

/** Formats recognised by magic bytes but not parsed yet. */
const GUESSES: [string, string][] = [

  ['\xca\xfe\xba\xbe', 'Mach-O fat binary'],
  ['\x28\xb5\x2f\xfd', 'Zstandard'],
  ['\xfd7zXZ', 'xz'],
  ['BZh', 'bzip2'],
  ['wOF2', 'WOFF2'],
  ['\0\x01\0\0', 'TrueType font'],
  ['OTTO', 'OpenType font'],
];

export function detect(b: Uint8Array): { name: string; format: Format | null } {
  const format = FORMATS.find((f) => f.match(b));
  if (format) return { name: format.name, format };
  return { name: GUESSES.find(([m]) => at(b, 0, m))?.[1] ?? '?', format: null };
}

/** Never throws: a parser that fails midway keeps the fields it found and reports why. `scan` sets how embedded files are searched. */
export function parse(b: Uint8Array, lang: Lang = 'en', scan: CarveOptions = {}): Model {
  const t = translator(lang);
  const { name, format } = detect(b);
  const B = builder(t);
  let err = '';
  if (!format) err = t('No parser for this format yet; bytes are shown raw.', 'Bu format için henüz ayrıştırıcı yok; byte’lar ham gösteriliyor.');
  else {
    try {
      format.parser(b, B);
    } catch (e) {
      err = t('Parsing stopped early: ', 'Ayrıştırma yarıda kaldı: ') + (e instanceof Error ? e.message : String(e));
    }
  }
  const { fields, groups, full, short, traits } = B.done(b);
  if (full && !err) err = t(`Only the first ${MAX_FIELDS.toLocaleString('en-US')} fields are shown; the rest is marked unmapped.`, `Yalnızca ilk ${MAX_FIELDS.toLocaleString('tr-TR')} alan gösteriliyor; kalanı tanımsız işaretlendi.`);
  const m: Model = { fmt: name === '?' ? t('Unknown', 'Tanınmadı') : name, err, fields, groups, ...(format ? {} : { raw: true as const }), full, ...(short === undefined ? {} : { short }), ...(traits ? { traits } : {}) };
  // overlay, embedded files and installer markers: found in what the parser left unmapped, for every format
  const found = carve(m, b, FORMATS, lang, t, scan);
  if (found.length) m.traits = [...(m.traits ?? []), ...found].slice(0, 96);
  return m;
}

const ZSTD = '\x28\xb5\x2f\xfd';

/**
 * Parses a file as opened. A zstd-compressed .blend (Blender 3.0+ "Compress" option) is decompressed
 * and the inner Blender file is parsed and shown instead, so `b` is always the bytes the fields cover
 * and the model keeps its invariant; `m.note` says that offsets refer to the decompressed data.
 */
export function parseFile(b: Uint8Array, lang: Lang = 'en'): { m: Model; b: Uint8Array } {
  if (!at(b, 0, ZSTD)) return { m: parse(b, lang), b };
  const t = translator(lang);
  // a short probe first, so a large zstd file that is not a .blend is not decompressed in full
  const probe = inflate(b, 0, b.length, 'zstd', 16);
  if (!probe) {
    const m = parse(b, lang);
    m.note = t('Zstandard-compressed data: looking inside needs the WebAssembly core, which did not load.', 'Zstandard ile sıkıştırılmış veri: içine bakmak için WebAssembly çekirdeği gerekiyor, ancak yüklenmedi.');
    return { m, b };
  }
  if (!at(probe.out, 0, 'BLENDER')) {
    const m = parse(b, lang);
    m.note = probe.out.length
      ? t('Zstandard-compressed data: only a compressed Blender file is opened and shown decompressed.', 'Zstandard ile sıkıştırılmış veri: yalnızca sıkıştırılmış Blender dosyaları açılıp gösterilir.')
      : t('Zstandard-compressed data that does not decompress: the stream is damaged or cut short.', 'Açılamayan Zstandard verisi: akış bozuk ya da kesik.');
    return { m, b };
  }
  const r = inflate(b, 0, b.length, 'zstd', INFLATE_MAX)!;
  const m = parse(r.out, lang);
  const n = (x: number) => x.toLocaleString(locale(lang));
  m.note = t(
    `Zstandard-compressed Blender file (${n(b.length)} byte): the ${n(r.out.length)} decompressed bytes are shown, and every offset refers to them.`,
    `Zstandard ile sıkıştırılmış Blender dosyası (${n(b.length)} byte): açılan ${n(r.out.length)} byte gösteriliyor, tüm ofsetler onlara göredir.`,
  );
  if (!r.end && !m.err) m.err = t('The zstd stream is damaged, cut short or larger than 64 MiB; only what decompressed is shown.', 'zstd akışı bozuk, kesik ya da 64 MiB’tan büyük; yalnızca açılabilen kısım gösteriliyor.');
  return { m, b: r.out };
}
