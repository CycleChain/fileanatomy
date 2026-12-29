import type { Lang, T } from '../core/i18n';
import { KINDS } from './kinds';
import type { CategoryKey, FormatKey } from './kinds';
import type { Parser } from './load';
import { fields, findFiles, tell, unwrap } from './parse';
import type { CarveOptions } from '../core/carve';
import type { Model } from '../core/model';
import { elf } from './elf';
import { jpeg } from './jpeg';
import { gif } from './gif';
import { webp } from './webp';
import { bmp } from './bmp';
import { wav } from './wav';
import { aiff } from './aiff';
import { caf } from './caf';
import { flac } from './flac';
import { ogg } from './ogg';
import { gzip } from './gzip';
import { xz } from './xz';
import { lzma } from './lzma';
import { wasm } from './wasm';
import { javaClass } from './javaClass';
import { sqlite } from './sqlite';
import { pdf } from './pdf';
import { pe } from './pe';
import { macho } from './macho';
import { heic } from './heic';
import { mp4 } from './mp4';
import { tar } from './tar';
import { ico } from './ico';
import { mp3 } from './mp3';
import { png } from './png';
import { zip } from './zip';
import { x509 } from './x509';
import { deb } from './deb';
import { ar } from './ar';
import { coff } from './coff';
import { svg } from './svg';
import { tga } from './tga';
import { dds } from './dds';
import { aac } from './aac';
import { avi } from './avi';
import { mkv } from './mkv';
import { flv } from './flv';
import { swf } from './swf';
import { sevenZip } from './sevenzip';
import { rar } from './rar';
import { iso } from './iso';
import { apk, docx, pptx, xlsx } from './ooxml';
import { dmg } from './dmg';
import { udf } from './udf';
import { msi } from './msi';
import { obj } from './obj';
import { gltf } from './gltf';
import { fbx } from './fbx';
import { blend } from './blend';
import { max3ds } from './max3ds';
import { gr2 } from './gr2';
import { dicom } from './dicom';
import { tiff } from './tiff';
import { gbr } from './gbr';
import { icc } from './icc';
import { nitf } from './nitf';
import { pcx } from './pcx';
import { dcx } from './dcx';
import { pif } from './pif';
import { tim } from './tim';
import { wmf } from './wmf';
import { xwd } from './xwd';
import { dbf } from './dbf';
import { mo } from './mo';
import { tsm } from './tsm';
import { wad } from './wad';
import { quakepak } from './quakepak';
import { heapspak } from './heapspak';
import { gtvol } from './gtvol';
import { vpp } from './vpp';
import { allegro } from './allegro';
import { md2 } from './md2';
import { mdl } from './mdl';
import { pud } from './pud';
import { nbt } from './nbt';
import { mca } from './mca';
import { homm2bmp } from './homm2bmp';
import { dune2pak } from './dune2pak';
import { agg } from './agg';
import { fallout1dat } from './fallout1dat';
import { fallout2dat } from './fallout2dat';
import { ftldat } from './ftldat';
import { rws } from './rws';
import { stl } from './stl';
import { psd } from './psd';
import { gguf } from './gguf';
import { safetensors } from './safetensors';
import { parquet } from './parquet';
import { pcap } from './pcap';

export type { CategoryKey };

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
  { key: 'databases', name: (t) => t('Data files', 'Veri dosyaları'), summary: (t) => t('Databases and other data files: SQLite pages, Parquet columns, dBASE records, GGUF and safetensors models, PCAP network captures. Also gettext strings and InfluxDB TSM blocks.', 'Veritabanları ve diğer veri dosyaları: SQLite sayfaları, Parquet sütunları, dBASE kayıtları, GGUF ve safetensors modelleri, PCAP ağ yakalamaları. gettext dizeleri ve InfluxDB TSM blokları da buradadır.') },
  { key: 'security', name: (t) => t('Certificates & keys', 'Sertifikalar ve anahtarlar'), summary: (t) => t('Certificates and keys: ASN.1 DER structures, the algorithms they use and how private keys are encrypted.', 'Sertifikalar ve anahtarlar: ASN.1 DER yapıları, kullandıkları algoritmalar ve özel anahtarların nasıl şifrelendiği.') },
  { key: 'models', name: (t) => t('3D models', '3B modeller'), summary: (t) => t('3D model and scene files: meshes, vertices and faces, materials, node trees and binary chunks.', '3B model ve sahne dosyaları: ağlar, köşeler ve yüzler, malzemeler, düğüm ağaçları ve ikili bloklar.') },
  { key: 'games', name: (t) => t('Game data', 'Oyun verileri'), summary: (t) => t('Files games ship their data in: resource archives with their directories, maps, models, sprites and save data.', 'Oyunların verilerini taşıdığı dosyalar: dizinleriyle kaynak arşivleri, haritalar, modeller, sprite’lar ve kayıt verileri.') },
];

interface About {
  parser: Parser;
  /** The sample file under samples/, in its format's folder: `<key>/<file>`. */
  sample: string;
  /** File name extensions, lowercase, without the dot; the search box matches them. */
  exts: string[];
  mime: string;
  summary: (t: T) => string;
  sampleNote: (t: T) => string;
}

export interface Format extends About {
  key: string;
  name: string;
  category: CategoryKey;
  /** True when the file looks like this format; gets the whole file, reads only its first bytes. */
  match: (b: Uint8Array) => boolean;
}

/** What each format adds to its line in kinds.ts, where the detection order is. */
const ABOUT: Record<FormatKey, About> = {
  png: {
    parser: png, sample: 'png/sample.png', exts: ['png', 'apng'], mime: 'image/png',
    summary: (t) => t('Lossless image made of chunks, each with a length, a type and a CRC-32.', 'Bloklardan oluşan kayıpsız görsel; her blokta uzunluk, tür ve CRC-32 var.'),
    sampleNote: (t) => t('Sample: 4×4 RGB image with a tEXt comment (made for this project).', 'Örnek: 4×4 RGB görüntü, tEXt yorumu ile (bu proje için üretildi).'),
  },
  docx: {
    parser: docx, sample: 'docx/sample.docx', exts: ['docx', 'docm', 'dotx'], mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    summary: (t) => t('Word document (Office Open XML): a ZIP package of XML parts. Each local header, name and compressed part is mapped and named: [Content_Types].xml, the relationships, word/document.xml with the body, styles, settings, theme and the core and app properties.', 'Word belgesi (Office Open XML): XML parçalarından oluşan bir ZIP paketi. Her yerel başlık, ad ve sıkıştırılmış parça eşlenir ve adlandırılır: [Content_Types].xml, ilişkiler, gövdeyi taşıyan word/document.xml, stiller, ayarlar, tema ve temel ile uygulama özellikleri.'),
    sampleNote: (t) => t('Sample: a heading and one paragraph (3.4 KB), saved by macOS textutil for this project.', 'Örnek: bir başlık ve bir paragraf (3,4 KB); bu proje için macOS textutil ile kaydedildi.'),
  },
  xlsx: {
    parser: xlsx, sample: 'xlsx/sample.xlsx', exts: ['xlsx', 'xlsm', 'xltx'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    summary: (t) => t('Excel workbook (Office Open XML): a ZIP package of XML parts. The map names each part: the workbook with its sheet list, one XML part per worksheet, shared strings, styles, theme, relationships and properties.', 'Excel çalışma kitabı (Office Open XML): XML parçalarından oluşan bir ZIP paketi. Harita her parçayı adlandırır: sayfa listesiyle çalışma kitabı, her çalışma sayfası için bir XML parçası, paylaşılan dizeler, stiller, tema, ilişkiler ve özellikler.'),
    sampleNote: (t) => t('Sample: one sheet with two text cells, a number and a formula (4.9 KB), written with openpyxl for this project.', 'Örnek: iki metin hücresi, bir sayı ve bir formül içeren tek sayfa (4,9 KB); bu proje için openpyxl ile yazıldı.'),
  },
  pptx: {
    parser: pptx, sample: 'pptx/sample.pptx', exts: ['pptx', 'pptm', 'potx'], mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    summary: (t) => t('PowerPoint presentation (Office Open XML): a ZIP package of XML parts. The map names each part: presentation.xml with the slide list, every slide, layout and master, the theme, media, relationships and properties.', 'PowerPoint sunumu (Office Open XML): XML parçalarından oluşan bir ZIP paketi. Harita her parçayı adlandırır: slayt listesiyle presentation.xml, her slayt, düzen ve asıl, tema, medya, ilişkiler ve özellikler.'),
    sampleNote: (t) => t('Sample: one title slide on the default template (28 KB, 38 parts), written with python-pptx for this project.', 'Örnek: varsayılan şablonda tek başlık slaydı (28 KB, 38 parça); bu proje için python-pptx ile yazıldı.'),
  },
  apk: {
    parser: apk, sample: 'apk/sample.apk', exts: ['apk'], mime: 'application/vnd.android.package-archive',
    summary: (t) => t('Android package: a ZIP archive with AndroidManifest.xml, classes.dex, resources.arsc and the META-INF v1 signature, plus the APK Signing Block before the central directory, mapped pair by pair (v2, v3, padding) with its size and magic.', 'Android paketi: AndroidManifest.xml, classes.dex, resources.arsc ve META-INF v1 imzası içeren bir ZIP arşivi; ayrıca merkezi dizinden önce gelen ve çift çift (v2, v3, dolgu), boyutu ve sihirli değeriyle eşlenen APK İmza Bloğu.'),
    sampleNote: (t) => t('Sample: an app with one class and no activity (8.4 KB), built with aapt2 and d8 and signed with apksigner (v2 and v3) using a throwaway key for this project.', 'Örnek: tek sınıflı, etkinliği olmayan bir uygulama (8,4 KB); bu proje için aapt2 ve d8 ile derlendi, geçici bir anahtarla apksigner (v2 ve v3) ile imzalandı.'),
  },
  zip: {
    parser: zip, sample: 'zip/sample.zip', exts: ['zip', 'jar', 'epub', 'odt'], mime: 'application/zip',
    summary: (t) => t('Archive with a local header before each file and a central directory at the end.', 'Her dosyadan önce yerel başlık, sonda merkezi dizin bulunan arşiv.'),
    sampleNote: (t) => t('Sample: two files, one stored and one deflated (made for this project).', 'Örnek: biri sıkıştırmasız, biri deflate iki dosya (bu proje için üretildi).'),
  },
  elf: {
    parser: elf, sample: 'elf/exit42.elf', exts: ['elf', 'so', 'o', 'out'], mime: 'application/x-elf',
    summary: (t) => t('Executable and object format of Linux and most Unix systems.', 'Linux ve çoğu Unix sisteminin çalıştırılabilir ve nesne dosyası formatı.'),
    sampleNote: (t) => t('Sample: a tiny x86-64 program that calls exit(42) (made for this project).', 'Örnek: x86-64’te exit(42) çağıran küçük program (bu proje için üretildi).'),
  },
  jpeg: {
    parser: jpeg, sample: 'jpeg/sample.jpg', exts: ['jpg', 'jpeg', 'jfif', 'jpe'], mime: 'image/jpeg',
    summary: (t) => t('Marker segments of a JPEG/JFIF file: SOI, APP0 JFIF header, APP1 Exif (TIFF IFDs with tag names and values, thumbnail), comments, quantization and Huffman tables, frame and scan headers, entropy-coded scan data with restart markers, EOI and trailing data.', 'JPEG/JFIF dosyasının işaretçi segmentleri: SOI, APP0 JFIF başlığı, APP1 Exif (etiket adları ve değerleriyle TIFF IFD’leri, küçük resim), yorumlar, niceleme ve Huffman tabloları, çerçeve ve tarama başlıkları, RST işaretçileriyle entropi kodlu tarama verisi, EOI ve sondaki veri.'),
    sampleNote: (t) => t('A 16×8 baseline JPEG made for this site with Pillow: JFIF APP0, an Exif APP1 with three IFD0 tags, a comment, two DQT, SOF0 with 4:2:0 sampling, four DHT and one scan.', 'Bu site için Pillow ile üretilmiş 16×8 temel (baseline) JPEG: JFIF APP0, üç IFD0 etiketli Exif APP1, bir yorum, iki DQT, 4:2:0 örneklemeli SOF0, dört DHT ve bir tarama.'),
  },
  gif: {
    parser: gif, sample: 'gif/sample.gif', exts: ['gif'], mime: 'image/gif',
    summary: (t) => t('Blocks of a GIF87a/89a file: header, logical screen descriptor, global and local colour tables, graphic control, comment, plain text and application extensions (NETSCAPE loop count), image descriptors, LZW image data and the trailer.', 'GIF87a/89a dosyasının blokları: başlık, mantıksal ekran tanımlayıcısı, genel ve yerel renk tabloları, grafik kontrol, yorum, düz metin ve uygulama uzantıları (NETSCAPE döngü sayısı), görüntü tanımlayıcıları, LZW görüntü verisi ve sonlandırıcı.'),
    sampleNote: (t) => t('A two-frame animated GIF made for this site with Pillow: 8×8 canvas, 4-colour global palette, NETSCAPE2.0 looping, a comment, graphic control extensions with transparency, and a 6×6 second frame with its own local colour table.', 'Bu site için Pillow ile üretilmiş iki kareli animasyonlu GIF: 8×8 tuval, 4 renkli genel palet, NETSCAPE2.0 döngüsü, bir yorum, saydamlıklı grafik kontrol uzantıları ve kendi yerel renk tablosu olan 6×6 ikinci kare.'),
  },
  webp: {
    parser: webp, sample: 'webp/sample.webp', exts: ['webp'], mime: 'image/webp',
    summary: (t) => t('Google image format in a RIFF container: VP8 lossy or VP8L lossless data, with optional alpha, animation and metadata chunks.', 'RIFF kapsayıcısında Google görsel formatı: VP8 kayıplı ya da VP8L kayıpsız veri; isteğe bağlı alfa, animasyon ve meta veri blokları.'),
    sampleNote: (t) => t('Sample: 8×8 lossy image with an alpha channel and XMP metadata (made for this project).', 'Örnek: alfa kanalı ve XMP meta verisi olan 8×8 kayıplı görüntü (bu proje için üretildi).'),
  },
  bmp: {
    parser: bmp, sample: 'bmp/sample.bmp', exts: ['bmp', 'dib'], mime: 'image/bmp',
    summary: (t) => t('Windows bitmap: a file header, a DIB header that names its version, an optional colour table and rows of pixels.', 'Windows bit eşlemi: dosya başlığı, sürümünü belirten DIB başlığı, isteğe bağlı renk tablosu ve piksel satırları.'),
    sampleNote: (t) => t('Sample: 5×3 8-bit image with a 4-colour palette and padded rows (made for this project).', 'Örnek: 4 renkli paleti ve dolgulu satırları olan 5×3, 8 bit görüntü (bu proje için üretildi).'),
  },
  wav: {
    parser: wav, sample: 'wav/tone.wav', exts: ['wav', 'wave'], mime: 'audio/wav',
    summary: (t) => t('Uncompressed audio in a RIFF container: a fmt chunk describing the samples, then a data chunk, plus optional metadata chunks.', 'RIFF kapsayıcısında sıkıştırılmamış ses: örnekleri tanımlayan bir fmt bloğu, ardından data bloğu ve isteğe bağlı meta veri blokları.'),
    sampleNote: (t) => t('Sample: 50 ms 440 Hz tone, 8 kHz mono 16-bit PCM, with a LIST INFO title (made for this project).', 'Örnek: 50 ms’lik 440 Hz ton, 8 kHz mono 16 bit PCM, LIST INFO başlığı ile (bu proje için üretildi).'),
  },
  rf64: {
    parser: wav, sample: 'rf64/sample.wav', exts: ['wav', 'rf64', 'bw64'], mime: 'audio/wav',
    summary: (t) => t('WAV for recordings over 4 GiB: the file starts with RF64 or BW64 instead of RIFF, and a ds64 chunk right after the header holds the 64-bit sizes that the 32-bit fields point to with FFFFFFFF. The other chunks are those of WAV; bext adds broadcast details, chna and axml describe the tracks with ADM.', '4 GiB’ı aşan kayıtlar için WAV: dosya RIFF yerine RF64 ya da BW64 ile başlar; başlığın hemen ardındaki ds64 bloğu, 32 bit alanların FFFFFFFF ile gösterdiği 64 bit boyutları tutar. Öteki bloklar WAV’dakilerdir; bext yayıncılık bilgilerini ekler, chna ile axml izleri ADM ile tanımlar.'),
    sampleNote: (t) => t('Sample: a 50 ms 440 Hz tone, 8 kHz mono 16-bit PCM, in an RF64 file with a ds64 chunk and a bext chunk with invented values (1 534 bytes), written by a script for this project.', 'Örnek: 50 ms’lik 440 Hz ton, 8 kHz mono 16 bit PCM; ds64 bloğu ve uydurma değerli bir bext bloğu taşıyan RF64 dosyası (1 534 byte); bu proje için bir betikle yazıldı.'),
  },
  aiff: {
    parser: aiff, sample: 'aiff/sample.aiff', exts: ['aif', 'aiff', 'aifc'], mime: 'audio/aiff',
    summary: (t) => t('Audio Interchange File Format, Apple’s big-endian container for sound: a FORM header, a COMM chunk with channels, frames, sample size and an 80-bit sample rate, and an SSND chunk with the samples. Markers, loops, comments and names have chunks of their own. AIFF-C (AIFC) adds a compression type such as sowt, fl32, ulaw or ima4.', 'Audio Interchange File Format, Apple’ın ses için big-endian kapsayıcısı: bir FORM başlığı, kanal ve çerçeve sayısını, örnek boyutunu ve 80 bitlik örnekleme hızını tutan COMM bloğu, örnekleri taşıyan SSND bloğu. İşaretlerin, döngülerin, yorumların ve adların kendi blokları vardır. AIFF-C (AIFC) buna sowt, fl32, ulaw ya da ima4 gibi bir sıkıştırma türü ekler.'),
    sampleNote: (t) => t('Sample: 50 ms 440 Hz tone, 8 kHz mono 16-bit PCM, with a name, two markers, a sustain loop between them and a comment, made for this project (988 bytes).', 'Örnek: 50 ms’lik 440 Hz ton, 8 kHz mono 16 bit PCM; bir ad, iki işaret, bunların arasında bir sürdürme döngüsü ve bir yorum taşır, bu proje için üretildi (988 byte).'),
  },
  caf: {
    parser: caf, sample: 'caf/sample.caf', exts: ['caf', 'caff'], mime: 'audio/x-caf',
    summary: (t) => t('Apple’s Core Audio Format: a chain of chunks with 64-bit sizes that can hold any codec, with the format first, the audio in a data chunk and a packet table when packets differ in size.', 'Apple’ın Core Audio Format’ı: her codec’i taşıyabilen, 64 bit boyutlu bir blok zinciri; önce biçim tanımı, data bloğunda ses ve paketlerin boyutu değişiyorsa bir paket tablosu.'),
    sampleNote: (t) => t('Sample: 50 ms 440 Hz tone, 8 kHz mono 16-bit big-endian PCM, with a channel layout and two information strings, made for this project (953 bytes).', 'Örnek: 50 ms’lik 440 Hz ton, 8 kHz mono 16 bit big-endian PCM; kanal düzeni ve iki bilgi metni ile, bu proje için üretildi (953 byte).'),
  },
  flac: {
    parser: flac, sample: 'flac/tone.flac', exts: ['flac'], mime: 'audio/flac',
    summary: (t) => t('Lossless audio: metadata blocks (STREAMINFO, tags, seek table) followed by frames, each with a CRC-8 header and a CRC-16 trailer.', 'Kayıpsız ses: meta veri blokları (STREAMINFO, etiketler, arama tablosu) ve ardından her biri CRC-8 başlık ve CRC-16 kapanışı olan çerçeveler.'),
    sampleNote: (t) => t('Sample: 0.2 s 440 Hz tone, 8 kHz mono 16-bit, four frames, with a seek table, a TITLE tag and padding (made for this project).', 'Örnek: 0,2 sn’lik 440 Hz ton, 8 kHz mono 16 bit, dört çerçeve; arama tablosu, TITLE etiketi ve dolgu ile (bu proje için üretildi).'),
  },
  ogg: {
    parser: ogg, sample: 'ogg/sample.opus', exts: ['ogg', 'opus', 'oga'], mime: 'audio/ogg',
    summary: (t) => t('Stream of pages, each with a capture pattern, a granule position, a lacing table and a CRC; carries Opus, Vorbis, FLAC or Theora.', 'Her biri yakalama deseni, granül konumu, segment tablosu ve CRC taşıyan sayfalardan oluşan akış; Opus, Vorbis, FLAC ya da Theora taşır.'),
    sampleNote: (t) => t('Sample: 0.1 s of a 440 Hz tone encoded as mono Opus in three pages (made for this project).', 'Örnek: mono Opus olarak kodlanmış 0,1 sn’lik 440 Hz ton, üç sayfada (bu proje için üretildi).'),
  },
  gzip: {
    parser: gzip, sample: 'gzip/sample.txt.gz', exts: ['gz', 'tgz'], mime: 'application/gzip',
    summary: (t) => t('Single compressed file (RFC 1952): a small header with optional name, comment and extra field, a DEFLATE stream and a CRC-32/size trailer.', 'Tek bir sıkıştırılmış dosya (RFC 1952): isteğe bağlı ad, yorum ve ek alan içeren küçük bir başlık, DEFLATE akışı ve CRC-32/boyut kapanışı.'),
    sampleNote: (t) => t('Sample: a short text with every optional header field (extra, name, comment, header CRC) set (made for this project).', 'Örnek: tüm isteğe bağlı başlık alanları (ek alan, ad, yorum, başlık CRC’si) dolu kısa bir metin (bu proje için üretildi).'),
  },
  xz: {
    parser: xz, sample: 'xz/sample.txt.xz', exts: ['xz', 'txz'], mime: 'application/x-xz',
    summary: (t) => t('LZMA2-compressed data in streams of blocks: each block has a header with its filters, a row of LZMA2 chunks and a check such as CRC-64, and an index of all blocks and a footer close the stream. A .tar.xz holds a whole tar archive.', 'Bloklardan oluşan akışlarda LZMA2 ile sıkıştırılmış veri: her blokta filtrelerini sayan bir başlık, art arda LZMA2 parçaları ve CRC-64 gibi bir sağlama bulunur; akışı bütün blokların dizini ve bir kapanış bitirir. Bir .tar.xz bütün bir tar arşivini tutar.'),
    sampleNote: (t) => t('Sample: two lines of text packed by xz with two threads, so that the block header gives both sizes; made for this project (200 bytes)', 'Örnek: xz’nin iki iş parçacığıyla paketlediği iki satır metin; bu yüzden blok başlığı iki boyutu da veriyor; bu proje için üretildi (200 byte)'),
  },
  lzma: {
    parser: lzma, sample: 'lzma/sample.txt.lzma', exts: ['lzma', 'tlz'], mime: 'application/x-lzma',
    summary: (t) => t('The older LZMA file format, also called LZMA alone: a 13-byte header with the coder settings, the dictionary size and the unpacked size, then one stream of range-coded data. It has no signature and no checksum. A .tar.lzma holds a whole tar archive.', '“LZMA alone” diye de anılan eski LZMA dosya formatı: kodlayıcı ayarlarını, sözlük boyutunu ve açık boyutu veren 13 byte’lık bir başlık, ardından aralık kodlamalı tek bir veri akışı. İmzası ve sağlaması yoktur. Bir .tar.lzma bütün bir tar arşivini tutar.'),
    sampleNote: (t) => t('Sample: two lines of text packed by xz --format=lzma, which leaves the size open and ends the data with a marker; made for this project (141 bytes)', 'Örnek: xz --format=lzma ile paketlenmiş iki satır metin; boyut boş bırakılmış ve veri bir işaretle bitiyor; bu proje için üretildi (141 byte)'),
  },
  wasm: {
    parser: wasm, sample: 'wasm/anatomy.wasm', exts: ['wasm'], mime: 'application/wasm',
    summary: (t) => t('WebAssembly binary module: the \\0asm header, then every section (type, import, function, table, memory, global, export, start, element, datacount, code, data, tag, custom) with its id and LEB128 size, decoded entries, function signatures, typed references, constant init expressions, function bodies and the debug name section.', 'WebAssembly ikili modülü: \\0asm başlığı, ardından kimliği ve LEB128 boyutuyla her bölüm (type, import, function, table, memory, global, export, start, element, datacount, code, data, tag, custom); çözülmüş kayıtlar, fonksiyon imzaları, türlü referanslar, sabit başlangıç ifadeleri, fonksiyon gövdeleri ve hata ayıklama ad bölümü.'),
    sampleNote: (t) => t('A 170-byte module written byte by byte for this site: an imported env.log, an exported add(i32, i32) function, a start function, one table, one memory, a mutable global, a data segment holding “hello wasm” and a name section.', 'Bu site için byte byte yazılmış 170 byte’lık modül: içe aktarılan env.log, dışa aktarılan add(i32, i32) fonksiyonu, bir başlangıç fonksiyonu, bir tablo, bir bellek, değiştirilebilir bir global, “hello wasm” içeren bir veri segmenti ve bir ad bölümü.'),
  },
  class: {
    parser: javaClass, sample: 'class/Anatomy.class', exts: ['class'], mime: 'application/java-vm',
    summary: (t) => t('Java class file: magic, version (mapped to the Java release), every constant pool entry with resolved references, class flags, this/super class and interfaces, each field and method with its access flags and descriptor, and attributes such as Code, ConstantValue, LineNumberTable and SourceFile.', 'Java sınıf dosyası: imza, sürüm (Java sürümüne eşlenmiş), referansları çözülmüş her sabit havuzu kaydı, sınıf bayrakları, this/super sınıfı ve arayüzler, erişim bayrakları ve tanımlayıcısıyla her alan ve metot; Code, ConstantValue, LineNumberTable ve SourceFile gibi öznitelikler.'),
    sampleNote: (t) => t('A 1.1 KB class compiled for this site with javac --release 17: a Runnable with a long and a double constant, a loop and a string concatenation through invokedynamic.', 'Bu site için javac --release 17 ile derlenmiş 1,1 KB’lık sınıf: bir long ve bir double sabiti, bir döngü ve invokedynamic üzerinden string birleştirme içeren bir Runnable.'),
  },
  sqlite: {
    parser: sqlite, sample: 'sqlite/sample.sqlite', exts: ['sqlite', 'sqlite3', 'db'], mime: 'application/vnd.sqlite3',
    summary: (t) => t('SQLite 3 database: 100-byte header, b-tree pages with cell pointers, cells, records and column values, overflow chains, freelist trunk and leaf pages, pointer-map pages.', 'SQLite 3 veritabanı: 100 byte’lık başlık, hücre işaretçileri, hücreler, kayıtlar ve sütun değerleriyle b-tree sayfaları, taşma zincirleri, boş liste gövde ve yaprak sayfaları, işaretçi haritası sayfaları.'),
    sampleNote: (t) => t('A 4 KB database with 512-byte pages: one table with four rows (one long enough to spill onto an overflow page), an index, and a dropped table whose pages now sit on the freelist.', '512 byte’lık sayfalı 4 KB’lık veritabanı: dört satırlı bir tablo (biri taşma sayfasına geçecek kadar uzun), bir dizin ve sayfaları artık boş listede duran silinmiş bir tablo.'),
  },
  mo: {
    parser: mo, sample: 'mo/sample.mo', exts: ['mo', 'gmo'], mime: 'application/x-gettext-translation',
    summary: (t) => t('GNU gettext compiled message catalog: a 28-byte header with the magic in either byte order, the string count and the table offsets, two tables of length and offset pairs, a hash table of string indexes, then the NUL-terminated msgids and translations, the PO header among them.', 'GNU gettext derlenmiş ileti kataloğu: her iki byte sırasında sihirli sayıyı, dize sayısını ve tablo ofsetlerini taşıyan 28 byte’lık başlık, uzunluk ve ofset çiftlerinden oluşan iki tablo, dize indeksleri taşıyan bir hash tablosu, ardından aralarında PO başlığının da bulunduğu NUL ile biten msgid’ler ve çeviriler.'),
    sampleNote: (t) => t('Sample: three English strings with Turkish translations and a PO header naming File Anatomy as the translator, little-endian with a 5-slot hash table (342 bytes), compiled with msgfmt for this project.', 'Örnek: Türkçe çevirileri olan üç İngilizce dize ve çevirmen olarak File Anatomy’yi adlandıran bir PO başlığı; 5 yuvalı hash tablolu, little-endian (342 byte); bu proje için msgfmt ile derlendi.'),
  },
  tsm: {
    parser: tsm, sample: 'tsm/sample.tsm', exts: ['tsm'], mime: 'application/octet-stream',
    summary: (t) => t('InfluxDB TSM storage file: magic and version, data blocks with a checked CRC-32, block type and the encoding of each timestamp and value section, the key index with time ranges, and the footer.', 'InfluxDB TSM depolama dosyası: sihirli sayı ve sürüm, CRC-32’si denetlenen veri blokları, blok türü ve her zaman damgası ile değer bölümünün kodlaması, zaman aralıklarıyla anahtar dizini ve alt bilgi.'),
    sampleNote: (t) => t('Sample written byte by byte for this project after the tsm1 source: a float series cpu,host=a#!~#usage with four Gorilla-encoded points and an integer series with five run-length points, both on run-length timestamps (185 bytes).', 'Bu proje için tsm1 kaynağına göre byte byte yazılmış örnek: dört Gorilla kodlu noktalı cpu,host=a#!~#usage float serisi ve beş run-length noktalı bir tamsayı serisi, ikisi de run-length zaman damgalı (185 byte).'),
  },
  parquet: {
    parser: parquet, sample: 'parquet/sample.parquet', exts: ['parquet'], mime: 'application/vnd.apache.parquet',
    summary: (t) => t('Apache Parquet file (.parquet): a table stored column by column, with row groups, compressed pages and a Thrift footer at the end that holds the schema. Every field of the footer, the page headers, column and offset indexes and Bloom filters is named, page checksums are compared, and values are shown for pages that are not compressed. Files with an encrypted footer (PARE) are read as far as they can be without the key.', 'Apache Parquet dosyası (.parquet): sütun sütun saklanan bir tablo; satır grupları, sıkıştırılmış sayfalar ve sonda şemayı tutan bir Thrift alt bilgisi içerir. Alt bilginin, sayfa başlıklarının, sütun ve ofset dizinlerinin ve Bloom filtrelerinin her alanı adlandırılır, sayfa sağlamaları karşılaştırılır, sıkıştırılmamış sayfaların değerleri gösterilir. Alt bilgisi şifreli dosyalar (PARE) anahtar olmadan okunabildiği kadar okunur.'),
    sampleNote: (t) => t('Sample: eight orders in four columns and two row groups, with a dictionary, nulls, page checksums and a page index; written by Apache Arrow for this project (1 667 bytes).', 'Örnek: dört sütun ve iki satır grubunda sekiz sipariş; sözlük, null değerler, sayfa sağlamaları ve sayfa dizini içerir; bu proje için Apache Arrow ile yazıldı (1 667 byte).'),
  },
  gguf: {
    parser: gguf, sample: 'gguf/sample.gguf', exts: ['gguf'], mime: 'application/octet-stream',
    summary: (t) => t('GGUF model file (.gguf): the format of llama.cpp, Ollama and LM Studio, with the metadata, the tensor list and the weights, usually quantized, in one file. The page lists every metadata key, names the type of each tensor, such as Q4_K or Q8_0, and checks that its size and offset fit. Versions 1 to 3 and big-endian files are read.', 'GGUF model dosyası (.gguf): llama.cpp, Ollama ve LM Studio’nun formatı; meta veri, tensör listesi ve çoğunlukla kuantize edilmiş ağırlıklar tek dosyadadır. Sayfa bütün meta veri anahtarlarını listeler, her tensörün Q4_K ya da Q8_0 gibi türünü adlandırır, boyutunun ve ofsetinin tutup tutmadığını denetler. 1–3 arası sürümler ve big-endian dosyalar okunur.'),
    sampleNote: (t) => t('Sample: a tiny llama-style model with 18 metadata pairs and three tensors stored as Q4_K, F32 and Q8_0; the weights are invented; made for this project (3 936 bytes).', 'Örnek: 18 meta veri çifti ve Q4_K, F32 ve Q8_0 olarak saklanan üç tensörü olan llama tarzı minik bir model; ağırlıkları uydurmadır; bu proje için üretildi (3 936 byte).'),
  },
  pcap: {
    parser: pcap, sample: 'pcap/sample.pcap', exts: ['pcap', 'pcapng', 'cap'], mime: 'application/vnd.tcpdump.pcap',
    summary: (t) => t('A PCAP file is a recording of network packets, as tcpdump and Wireshark save it: a 24-byte header, then each packet with its time and size. The newer pcapng format is a chain of blocks that also holds interfaces, comments and host names. Both are read here, with the Ethernet, IPv4, IPv6, TCP, UDP, ICMP, ARP and DNS headers inside the packets.', 'PCAP dosyası, tcpdump ve Wireshark’ın kaydettiği ağ paketlerinin kaydıdır: 24 byte’lık bir başlık, ardından zamanı ve boyutuyla her paket. Daha yeni olan pcapng biçimi, arayüzleri, yorumları ve makine adlarını da tutan bir blok zinciridir. İkisi de burada okunur; paketlerin içindeki Ethernet, IPv4, IPv6, TCP, UDP, ICMP, ARP ve DNS başlıkları da gösterilir.'),
    sampleNote: (t) => t('Sample: a web request, made for this project: a DNS query, ARP and a short HTTP connection in 12 packets, with documentation addresses only (1 081 bytes).', 'Örnek: bu proje için üretilmiş bir web isteği; bir DNS sorgusu, ARP ve kısa bir HTTP bağlantısı, 12 paket, yalnızca belgelere ayrılmış adreslerle (1 081 byte).'),
  },
  pdf: {
    parser: pdf, sample: 'pdf/sample.pdf', exts: ['pdf'], mime: 'application/pdf',
    summary: (t) => t('PDF document: header and binary marker, indirect objects with dictionaries and streams, cross-reference table entries checked against object offsets, trailer, startxref and %%EOF.', 'PDF belgesi: başlık ve ikili veri işareti, sözlük ve akışlarıyla dolaylı nesneler, nesne ofsetlerine göre doğrulanan çapraz başvuru tablosu kayıtları, trailer, startxref ve %%EOF.'),
    sampleNote: (t) => t('An 822-byte one-page PDF made for this site: catalog, page tree, a plain and a FlateDecode content stream, a font, document info and a classic xref table.', 'Bu site için hazırlanmış 822 byte’lık tek sayfalık PDF: katalog, sayfa ağacı, düz ve FlateDecode içerik akışı, bir yazı tipi, belge bilgisi ve klasik xref tablosu.'),
  },
  pe: {
    parser: pe, sample: 'pe/hello.exe', exts: ['exe', 'dll', 'sys', 'efi', 'scr'], mime: 'application/vnd.microsoft.portable-executable',
    summary: (t) => t('Windows executables and DLLs: MS-DOS header and stub, Rich header, COFF and optional headers, data directories, section table, imports and the image checksum.', 'Windows çalıştırılabilirleri ve DLL’leri: MS-DOS başlığı ve saplaması, Rich başlığı, COFF ve isteğe bağlı başlıklar, veri dizinleri, bölüm tablosu, içe aktarımlar ve görüntü sağlaması.'),
    sampleNote: (t) => t('A 2 KB 64-bit console program written byte by byte for this site: it calls ExitProcess(42) from KERNEL32.dll, carries a small Rich header with a valid key, an empty .bss section, a valid checksum and a 16-byte overlay.', 'Bu site için byte byte yazılmış 2 KB’lık 64-bit konsol programı: KERNEL32.dll’den ExitProcess(42) çağırır; anahtarı doğru küçük bir Rich başlığı, boş bir .bss bölümü, doğru bir sağlama ve 16 byte’lık ek veri (overlay) taşır.'),
  },
  macho: {
    parser: macho, sample: 'macho/hello.macho', exts: ['dylib', 'bundle', 'macho'], mime: 'application/x-mach-binary',
    summary: (t) => t('macOS and iOS binaries, 64- and 32-bit, and universal (fat) files with every slice: Mach-O header, load commands, segments and sections, symbol and string tables, chained fixups and the embedded code signature.', 'macOS ve iOS ikilileri (64 ve 32 bit) ile evrensel (fat) dosyaların her dilimi: Mach-O başlığı, yükleme komutları, segmentler ve bölümler, sembol ve string tabloları, zincirli düzeltmeler ve gömülü kod imzası.'),
    sampleNote: (t) => t('A tiny arm64 macOS program compiled with clang for this site: it returns a byte of the string “Hello from File Anatomy”. It has __PAGEZERO, __TEXT with three sections, __LINKEDIT and an ad-hoc code signature; most of its 16 KB is page-alignment padding.', 'Bu site için clang ile derlenmiş küçük bir arm64 macOS programı: “Hello from File Anatomy” string’inden bir byte döndürür. __PAGEZERO, üç bölümlü __TEXT, __LINKEDIT ve ad-hoc kod imzası içerir; 16 KB’ının çoğu sayfa hizalama dolgusudur.'),
  },
  avif: {
    parser: mp4, sample: 'avif/sample.avif', exts: ['avif', 'avifs'], mime: 'image/avif',
    summary: (t) => t('AV1 Image File Format: HEIF boxes around an AV1-coded image. ftyp carries the avif brand; meta holds the pict handler, the primary item, item locations (iloc), item info, and properties such as size (ispe), bit depth (pixi), AV1 config and colour; mdat holds the AV1 data.', 'AV1 Image File Format: AV1 ile kodlanmış bir görselin etrafındaki HEIF kutuları. ftyp avif markasını taşır; meta pict işleyicisini, birincil öğeyi, öğe konumlarını (iloc), öğe bilgisini ve boyut (ispe), bit derinliği (pixi), AV1 yapılandırması ve renk gibi özellikleri tutar; mdat AV1 verisini taşır.'),
    sampleNote: (t) => t('Sample: an 8×8 gradient, 8-bit 4:2:0 (302 bytes), encoded with avifenc for this project.', 'Örnek: 8×8 gradyan, 8 bit 4:2:0 (302 byte); bu proje için avifenc ile kodlandı.'),
  },
  heic: {
    parser: heic, sample: 'heic/sample.heic', exts: ['heic', 'heif', 'heics', 'hif'], mime: 'image/heic',
    summary: (t) => t('HEIF photo as phones and macOS write it: boxes around images coded with HEVC. meta lists the items (tiles, grid, thumbnail, Exif, XMP), links them and gives each its size, HEVC configuration, colour, rotation and place; mdat holds the coded data. Also covers other HEIF images without an AVIF brand.', 'Telefonların ve macOS’un yazdığı HEIF fotoğrafı: HEVC ile kodlanmış görsellerin etrafındaki kutular. meta öğeleri (karolar, grid, küçük resim, Exif, XMP) listeler, birbirine bağlar ve her birinin boyutunu, HEVC yapılandırmasını, rengini, dönüşünü ve yerini verir; mdat kodlanmış veriyi taşır. AVIF markası taşımayan diğer HEIF görselleri de buraya girer.'),
    sampleNote: (t) => t('Sample: a 120×100 picture drawn for this project, stored as a phone does: a grid of four 64×64 HEVC tiles, a thumbnail and an Exif item with invented camera values (2 080 bytes).', 'Örnek: bu proje için çizilmiş 120×100 bir resim; telefonların yaptığı gibi saklanır: dört adet 64×64 HEVC karosundan oluşan bir grid, bir küçük resim ve uydurma kamera değerleri taşıyan bir Exif öğesi (2 080 byte).'),
  },
  mov: {
    parser: mp4, sample: 'mov/sample.mov', exts: ['mov', 'qt'], mime: 'video/quicktime',
    summary: (t) => t('QuickTime movie: a tree of atoms (size, type, body). ftyp with the qt brand, a wide placeholder, mdat with the media and moov with tracks, sample descriptions and sample tables.', 'QuickTime filmi: atomlardan (boyut, tür, gövde) oluşan bir ağaç. qt markalı ftyp, wide yer tutucusu, medyayı taşıyan mdat ve izleri, örnek tanımlarını ve örnek tablolarını taşıyan moov.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 MJPEG test pattern at 2 fps (1 414 bytes), written by FFmpeg for this project.', 'Örnek: 2 fps hızında 16×16 MJPEG test deseninin bir saniyesi (1 414 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  mp4: {
    parser: mp4, sample: 'mp4/sample.mp4', exts: ['mp4', 'm4a', 'm4v', '3gp'], mime: 'video/mp4',
    summary: (t) => t('ISO base media file: nested boxes (ftyp, moov, mdat), each with a size and a four-character type.', 'ISO temel medya dosyası: her biri boyut ve dört karakterli tür taşıyan iç içe kutular (ftyp, moov, mdat).'),
    sampleNote: (t) => t('Sample: 1-second, 16×16 H.264 video with two frames, moov before mdat (made for this project).', 'Örnek: iki kareli, 1 saniyelik 16×16 H.264 video; moov, mdat’tan önce (bu proje için üretildi).'),
  },
  tar: {
    parser: tar, sample: 'tar/sample.tar', exts: ['tar'], mime: 'application/x-tar',
    summary: (t) => t('Uncompressed archive of 512-byte blocks: a header per entry with octal fields and a checksum, followed by the file data.', '512 byte’lık bloklardan oluşan sıkıştırmasız arşiv: her kayıt için sekizlik alanlar ve sağlama içeren bir başlık, ardından dosya verisi.'),
    sampleNote: (t) => t('Sample: a directory, a file with a PAX comment record and a symbolic link (made for this project).', 'Örnek: bir dizin, PAX yorum kaydı olan bir dosya ve bir sembolik bağlantı (bu proje için üretildi).'),
  },
  ico: {
    parser: ico, sample: 'ico/sample.ico', exts: ['ico', 'cur'], mime: 'image/vnd.microsoft.icon',
    summary: (t) => t('Windows icon or cursor: a directory of sizes, each pointing to a BMP-style image or a full PNG.', 'Windows simgesi ya da imleci: her biri BMP tarzı bir görüntüyü ya da tam bir PNG’yi gösteren boyut dizini.'),
    sampleNote: (t) => t('Sample: a 16×16 32-bit BMP icon and a 32×32 PNG icon in one file (made for this project).', 'Örnek: tek dosyada 16×16, 32 bit BMP simgesi ve 32×32 PNG simgesi (bu proje için üretildi).'),
  },
  aac: {
    parser: aac, sample: 'aac/sample.aac', exts: ['aac', 'adts'], mime: 'audio/aac',
    summary: (t) => t('Raw AAC audio in ADTS frames: each frame starts with a 7-byte header (sync word, profile, sample rate, channels, frame length) and an optional CRC, followed by the encoded audio. ID3v2 tags may come first or between frames.', 'ADTS çerçevelerinde ham AAC sesi: her çerçeve 7 byte’lık bir başlıkla (eşzamanlama sözcüğü, profil, örnekleme hızı, kanallar, çerçeve uzunluğu) ve isteğe bağlı CRC ile başlar, ardından kodlanmış ses gelir. Önde ya da çerçeve aralarında ID3v2 etiketleri olabilir.'),
    sampleNote: (t) => t('Sample: 0.15 s of a 440 Hz tone, AAC LC mono at 22 050 Hz, five ADTS frames (766 bytes), encoded with FFmpeg for this project.', 'Örnek: 440 Hz tonun 0,15 saniyesi, 22 050 Hz mono AAC LC, beş ADTS çerçevesi (766 byte); bu proje için FFmpeg ile kodlandı.'),
  },
  mp3: {
    parser: mp3, sample: 'mp3/tone.mp3', exts: ['mp3'], mime: 'audio/mpeg',
    summary: (t) => t('MPEG audio: an ID3v2 tag with text frames, then self-contained frames, each starting with a 4-byte sync header, and an optional ID3v1 tag at the end.', 'MPEG ses: metin çerçeveli bir ID3v2 etiketi, ardından her biri 4 byte’lık eşleme başlığıyla başlayan bağımsız çerçeveler ve sonda isteğe bağlı ID3v1 etiketi.'),
    sampleNote: (t) => t('Sample: 0.25 s 440 Hz tone, MPEG-2.5 Layer III 8 kbps mono, with ID3v2.3 and ID3v1 titles and a LAME Info frame (made for this project).', 'Örnek: 0,25 sn’lik 440 Hz ton, MPEG-2.5 Layer III 8 kbps mono; ID3v2.3 ve ID3v1 başlıkları ve LAME Info çerçevesi ile (bu proje için üretildi).'),
  },
  x509: {
    parser: x509, sample: 'x509/sample.crt', exts: ['crt', 'cer', 'pem', 'der', 'key', 'csr', 'p8'], mime: 'application/x-x509-ca-cert',
    summary: (t) => t('X.509 certificates and PEM keys: the PEM armour, then every ASN.1 DER element mapped back to its base64 characters; version, serial, issuer, validity, subject, public key, extensions and signature, with the key type and size, the curve, the signature hash and the encryption of private keys (PBES2 or legacy DEK-Info) named.', 'X.509 sertifikaları ve PEM anahtarları: PEM zırhı, ardından base64 karakterlerine geri eşlenmiş her ASN.1 DER öğesi; sürüm, seri, düzenleyen, geçerlilik, konu, açık anahtar, uzantılar ve imza; anahtar türü ve boyutu, eğri, imza özeti ve özel anahtarların şifrelemesi (PBES2 ya da eski DEK-Info) adlandırılmış olarak.'),
    sampleNote: (t) => t('Sample: a self-signed certificate for fileanatomy.com with an EC P-256 key, signed with ECDSA SHA-256, with SAN, key usage, extended key usage and key identifiers (made for this project).', 'Örnek: fileanatomy.com için EC P-256 anahtarlı, ECDSA SHA-256 ile imzalanmış; SAN, anahtar kullanımı, genişletilmiş anahtar kullanımı ve anahtar kimlikleri içeren kendinden imzalı bir sertifika (bu proje için üretildi).'),
  },
  deb: {
    parser: deb, sample: 'deb/sample.deb', exts: ['deb', 'udeb'], mime: 'application/vnd.debian.binary-package',
    summary: (t) => t('Debian package: a Unix ar archive with three members (debian-binary, control.tar, data.tar), each behind a 60-byte text header; the compression of each tar is named and gzip members are split into header, DEFLATE data and trailer. Static libraries (.a) use the same ar container.', 'Debian paketi: her biri 60 byte’lık metin başlığının ardında duran üç üyeli (debian-binary, control.tar, data.tar) bir Unix ar arşivi; her tar’ın sıkıştırması adlandırılır, gzip üyeleri başlık, DEFLATE verisi ve kapanış olarak ayrılır. Statik kütüphaneler (.a) da aynı ar kapsayıcısını kullanır.'),
    sampleNote: (t) => t('Sample: a 766-byte package with a control file and one README, built with Python’s tarfile and gzip (made for this project).', 'Örnek: bir control dosyası ve tek bir README içeren 766 byte’lık paket; Python’un tarfile ve gzip modülleriyle üretildi (bu proje için).'),
  },
  ar: {
    parser: ar, sample: 'ar/sample.a', exts: ['a', 'lib', 'rlib', 'ar'], mime: 'application/x-archive',
    summary: (t) => t('Static library or other Unix ar archive: object files one after another, each behind a 60-byte text header, with a symbol table that says which member defines each symbol. GNU, BSD and macOS, and Windows .lib tables are decoded and every entry is checked against the member headers; thin archives are read too.', 'Statik kütüphane ya da başka bir Unix ar arşivi: her biri 60 byte’lık bir metin başlığının ardında art arda duran nesne dosyaları ve her sembolü hangi üyenin tanımladığını söyleyen bir sembol tablosu. GNU, BSD ve macOS ile Windows .lib tabloları çözülür, her kayıt üye başlıklarıyla karşılaştırılır; ince (thin) arşivler de okunur.'),
    sampleNote: (t) => t('Sample: three small x86-64 ELF object files packed by llvm-ar in the GNU layout, one with a name too long for its header; made for this project (2 390 bytes).', 'Örnek: llvm-ar ile GNU düzeninde paketlenmiş üç küçük x86-64 ELF nesne dosyası; birinin adı başlığına sığmayacak kadar uzun; bu proje için üretildi (2 390 byte).'),
  },
  coff: {
    parser: coff, sample: 'coff/sample.obj', exts: ['obj', 'o'], mime: 'application/x-coff',
    summary: (t) => t('COFF object file (.obj): what a compiler for Windows writes before linking, with sections, relocations, a symbol table and a string table. Import records and /bigobj objects are read too, section checksums are compared, and the Disassembly panel shows x86 and ARM64 code. It is not the Wavefront OBJ 3D model, which has the same extension.', 'COFF nesne dosyası (.obj): Windows derleyicisinin bağlamadan önce yazdığı, bölümler, yeniden konumlamalar, sembol tablosu ve string tablosu taşıyan dosya. İçe aktarma kayıtları ve /bigobj nesneleri de okunur, bölüm sağlamaları karşılaştırılır, Disassembly paneli x86 ve ARM64 kodunu gösterir. Aynı uzantıyı kullanan Wavefront OBJ 3D modeliyle ilgisi yoktur.'),
    sampleNote: (t) => t('Sample: a small C file compiled by clang for 64-bit Windows, with two functions, four relocations and a #pragma for the linker; made for this project (777 bytes).', 'Örnek: clang ile 64 bit Windows için derlenmiş küçük bir C dosyası; iki fonksiyon, dört yeniden konumlama ve bağlayıcı için bir #pragma içerir; bu proje için üretildi (777 byte).'),
  },
  svg: {
    parser: svg, sample: 'svg/sample.svg', exts: ['svg'], mime: 'image/svg+xml',
    summary: (t) => t('Scalable Vector Graphics: XML text with an optional prolog (XML declaration, comments, DOCTYPE) and an <svg> root element whose width, height and viewBox set the drawing size; each top-level element, tag and text run is a field.', 'Ölçeklenebilir vektör grafikleri: isteğe bağlı bir girişi (XML bildirimi, yorumlar, DOCTYPE) ve width, height ile viewBox öznitelikleri çizim boyutunu belirleyen bir <svg> kök öğesi olan XML metni; her üst düzey öğe, etiket ve metin parçası bir alandır.'),
    sampleNote: (t) => t('Sample: a 595-byte drawing with a gradient, a rectangle, a circle and a text label, written by hand for this project.', 'Örnek: bir gradyan, bir dikdörtgen, bir daire ve bir metin etiketi içeren 595 byte’lık çizim; bu proje için elle yazıldı.'),
  },
  safetensors: {
    parser: safetensors, sample: 'safetensors/sample.safetensors', exts: ['safetensors'], mime: 'application/octet-stream',
    summary: (t) => t('Safetensors file (.safetensors): the weights of an AI model as named tensors, with a JSON header that gives the type, shape and offsets of each one. Language models, Stable Diffusion checkpoints and LoRA files use it. The page lists every tensor and the metadata, and checks that sizes match and no bytes are left over.', 'Safetensors dosyası (.safetensors): bir yapay zekâ modelinin ağırlıkları; her tensörün türünü, şeklini ve ofsetlerini veren JSON başlığıyla birlikte. Dil modelleri, Stable Diffusion modelleri ve LoRA dosyaları bu formatı kullanır. Sayfa bütün tensörleri ve meta veriyi listeler, boyutların tuttuğunu ve açıkta byte kalmadığını denetler.'),
    sampleNote: (t) => t('Sample: four small tensors of the types I64, F32, F16 and BOOL with a title in the metadata; the values are invented; made for this project (1 488 bytes).', 'Örnek: I64, F32, F16 ve BOOL türlerinde dört küçük tensör ve meta veride bir başlık; değerler uydurmadır; bu proje için üretildi (1 488 byte).'),
  },
  tga: {
    parser: tga, sample: 'tga/sample.tga', exts: ['tga', 'icb', 'vda', 'vst'], mime: 'image/x-tga',
    summary: (t) => t('Truevision TGA: an 18-byte header with the image type, size and pixel depth, an optional image ID and colour map, pixels stored raw or as run-length packets, and the TGA 2.0 extension area and footer at the end.', 'Truevision TGA: görüntü türünü, boyutu ve piksel derinliğini taşıyan 18 byte’lık başlık, isteğe bağlı görüntü kimliği ve palet, ham ya da run-length paketleri olarak saklanan pikseller, sonda da TGA 2.0 uzantı alanı ve alt bilgisi.'),
    sampleNote: (t) => t('Sample: an 8×4 true-colour image with RLE packets, an extension area and the TGA 2.0 footer (592 bytes), made for this project.', 'Örnek: RLE paketleri, uzantı alanı ve TGA 2.0 alt bilgisi olan 8×4 gerçek renkli görüntü (592 byte); bu proje için hazırlandı.'),
  },
  dds: {
    parser: dds, sample: 'dds/sample.dds', exts: ['dds'], mime: 'image/vnd-ms.dds',
    summary: (t) => t('DirectDraw Surface texture: the "DDS " magic, a 124-byte header with the size, mip count and pixel format (FourCC or bit masks), an optional DX10 header with the DXGI format, then every mip level of every face and array slice.', 'DirectDraw Surface dokusu: "DDS " sihirli sayısı, boyutu, mip sayısını ve piksel biçimini (FourCC ya da bit maskeleri) taşıyan 124 byte’lık başlık, DXGI biçimli isteğe bağlı DX10 başlığı, ardından her yüzün ve dizi diliminin her mip seviyesi.'),
    sampleNote: (t) => t('Sample: a 16×16 DXT1 texture with five mip levels (312 bytes), written by ImageMagick for this project.', 'Örnek: beş mip seviyeli 16×16 DXT1 dokusu (312 byte); bu proje için ImageMagick ile yazıldı.'),
  },
  dicom: {
    parser: dicom, sample: 'dicom/sample.dcm', exts: ['dcm', 'dicom'], mime: 'application/dicom',
    summary: (t) => t('DICOM Part 10 medical image file: a 128-byte preamble, the DICM prefix, the File Meta Information group with the transfer syntax, then data elements of tag, VR, length and value, from patient and study attributes to Pixel Data.', 'DICOM Part 10 tıbbi görüntü dosyası: 128 byte’lık önsöz, DICM öneki, aktarım sözdizimini taşıyan dosya meta bilgisi grubu, ardından hasta ve çalışma özniteliklerinden Pixel Data’ya kadar etiket, VR, uzunluk ve değerden oluşan veri öğeleri.'),
    sampleNote: (t) => t('Sample: an 8×8 8-bit greyscale Secondary Capture image in explicit VR little endian, patient name ANONYMOUS and synthetic UIDs (764 bytes), made byte by byte for this project.', 'Örnek: açık VR little endian, hasta adı ANONYMOUS ve yapay UID’li 8×8 8 bit gri tonlamalı Secondary Capture görüntüsü (764 byte); bu proje için byte byte hazırlandı.'),
  },
  tiff: {
    parser: tiff, sample: 'tiff/sample.tif', exts: ['tif', 'tiff', 'exif'], mime: 'image/tiff',
    summary: (t) => t('Tagged Image File Format, the same structure Exif metadata uses: an 8-byte header with the byte order (II or MM), the number 42 and the offset of IFD0. Each IFD lists 12-byte tag entries and the next IFD offset; strip offsets and byte counts point to the pixels.', 'Tagged Image File Format; Exif meta verisi de aynı yapıyı kullanır: byte sırasını (II ya da MM), 42 sayısını ve IFD0 ofsetini taşıyan 8 byte’lık başlık. Her IFD 12 byte’lık etiket girdilerini ve sonraki IFD ofsetini listeler; şerit ofsetleri ve byte sayıları piksellere işaret eder.'),
    sampleNote: (t) => t('Sample: an 8×4 RGB image with Exif and GPS IFDs and one uncompressed strip (496 bytes), written by Pillow for this project.', 'Örnek: Exif ve GPS IFD’leri ve sıkıştırmasız tek bir şeridi olan 8×4 RGB görüntü (496 byte); bu proje için Pillow ile yazıldı.'),
  },
  psd: {
    parser: psd, sample: 'psd/sample.psd', exts: ['psd', 'psb'], mime: 'image/vnd.adobe.photoshop',
    summary: (t) => t('The PSD file format of Adobe Photoshop keeps every layer, mask and blend mode of an image, with one merged picture at the end. A 26-byte header starts with 8BPS; then come colour mode data, image resources (8BIM blocks such as the ICC profile and XMP), layer records with their channels, and the merged image as raw, PackBits or ZIP data. PSB, the large document format, uses version 2 and 8-byte lengths.', 'Adobe Photoshop’un PSD dosya formatı, bir görüntünün bütün katmanlarını, maskelerini ve karıştırma modlarını, sonda da tek bir birleşik görüntüyü saklar. 26 byte’lık başlık 8BPS ile başlar; ardından renk modu verisi, görüntü kaynakları (ICC profili ve XMP gibi 8BIM blokları), kanallarıyla katman kayıtları ve ham, PackBits ya da ZIP verisi olarak birleşik görüntü gelir. Büyük belge biçimi PSB, sürüm 2’yi ve 8 byte’lık uzunlukları kullanır.'),
    sampleNote: (t) => t('Sample: a 24×16 RGB document with a background, a group with one layer, and a hidden layer with a mask, made byte by byte for this project (2 120 bytes).', 'Örnek: arka planı, içinde bir katman olan bir grubu ve maskeli gizli bir katmanı bulunan 24×16 RGB belge; bu proje için byte byte üretildi (2 120 byte).'),
  },
  gbr: {
    parser: gbr, sample: 'gbr/sample.gbr', exts: ['gbr'], mime: 'image/x-gimp-gbr',
    summary: (t) => t('GIMP brush: a big-endian header with the header size, version, width, height and bytes per pixel, the "GIMP" magic and stroke spacing in version 2, a UTF-8 brush name, then raw greyscale or RGBA pixels.', 'GIMP fırçası: başlık boyutunu, sürümü, genişliği, yüksekliği ve piksel başına byte sayısını taşıyan big-endian başlık, sürüm 2’de "GIMP" sihirli sayısı ve darbe aralığı, UTF-8 fırça adı, ardından ham gri tonlamalı ya da RGBA pikseller.'),
    sampleNote: (t) => t('Sample: a 12×12 soft round greyscale brush named "File Anatomy round" with 25 % spacing (191 bytes), written byte by byte for this project.', 'Örnek: %25 aralıklı, "File Anatomy round" adlı 12×12 yumuşak yuvarlak gri tonlamalı fırça (191 byte); bu proje için byte byte yazıldı.'),
  },
  icc: {
    parser: icc, sample: 'icc/sample.icc', exts: ['icc', 'icm'], mime: 'application/vnd.iccprofile',
    summary: (t) => t('ICC colour profile: a 128-byte header with the profile size, version, device class, colour spaces, rendering intent, D50 illuminant and MD5 profile ID, then a tag table of signature, offset and size entries pointing to typed data elements such as mluc text, XYZ numbers and tone curves.', 'ICC renk profili: profil boyutunu, sürümü, aygıt sınıfını, renk uzaylarını, görüntü oluşturma amacını, D50 aydınlatıcısını ve MD5 profil kimliğini taşıyan 128 byte’lık başlık, ardından mluc metni, XYZ sayıları ve ton eğrileri gibi türlü veri öğelerini gösteren imza, ofset ve boyut girdilerinden oluşan etiket tablosu.'),
    sampleNote: (t) => t('Sample: a version 4.4 sRGB display profile with ten tags, three of them sharing one parametric tone curve, and a valid MD5 profile ID, made byte by byte for this project (584 bytes).', 'Örnek: on etiketi olan, üçü tek bir parametrik ton eğrisini paylaşan ve geçerli MD5 profil kimliği taşıyan sürüm 4.4 sRGB ekran profili; bu proje için byte byte hazırlandı (584 byte).'),
  },
  nitf: {
    parser: nitf, sample: 'nitf/sample.ntf', exts: ['ntf', 'nitf', 'nsf'], mime: 'application/vnd.nitf',
    summary: (t) => t('National Imagery Transmission Format 2.1 and its NATO twin NSIF 1.0: an ASCII file header of fixed-width fields with the version, complexity level, date, title and a 167-byte security block, then a table of segment lengths. Image, graphic, text and data extension segments follow, each a subheader of named ASCII fields and its data.', 'National Imagery Transmission Format 2.1 ve NATO karşılığı NSIF 1.0: sürümü, karmaşıklık düzeyini, tarihi, başlığı ve 167 byte’lık güvenlik bloğunu taşıyan sabit genişlikli alanlardan oluşan bir ASCII dosya başlığı, ardından bölüm uzunlukları tablosu. Sonra görüntü, grafik, metin ve veri uzantısı bölümleri gelir; her biri adlandırılmış ASCII alanlardan oluşan bir alt başlık ve verisidir.'),
    sampleNote: (t) => t('Sample: an 8×8 8-bit greyscale image, uncompressed and UNCLASSIFIED, in a NITF 2.1 file with synthetic text only (907 bytes), written byte by byte for this project.', 'Örnek: yalnızca yapay metin taşıyan bir NITF 2.1 dosyasında sıkıştırmasız ve UNCLASSIFIED işaretli 8×8 boyutunda 8 bit gri görüntü (907 byte); bu proje için byte byte yazıldı.'),
  },
  pcx: {
    parser: pcx, sample: 'pcx/sample.pcx', exts: ['pcx', 'pcc'], mime: 'image/x-pcx',
    summary: (t) => t('ZSoft PCX image: a 128-byte header with the version, RLE encoding, bit depth, image window, DPI, 16-colour EGA palette, plane count and bytes per line, then run-length encoded scan lines and, in 8-bit files, a 256-colour VGA palette after a 0x0C marker at the end.', 'ZSoft PCX görüntüsü: sürümü, RLE kodlamasını, bit derinliğini, görüntü penceresini, DPI’ı, 16 renkli EGA paletini, düzlem sayısını ve satır başına byte’ı taşıyan 128 byte’lık başlık, ardından run-length kodlu tarama satırları ve 8 bitlik dosyalarda sonda 0x0C işaretçisinden sonra 256 renkli VGA paleti.'),
    sampleNote: (t) => t('Sample: a 16×8 8-bit paletted image with run and literal scan lines and the 256-colour VGA palette (993 bytes), written by Pillow for this project.', 'Örnek: tekrar ve düz tarama satırları ile 256 renkli VGA paleti olan 16×8, 8 bitlik paletli görüntü (993 byte); bu proje için Pillow ile yazıldı.'),
  },
  dcx: {
    parser: dcx, sample: 'dcx/sample.dcx', exts: ['dcx'], mime: 'image/x-dcx',
    summary: (t) => t('Multi-page PCX (DCX): the 0x3ADE68B1 magic, a table of up to 1023 page offsets ended by a zero, then one complete PCX image per page, each with its 128-byte header, RLE scan lines and optional VGA palette.', 'Çok sayfalı PCX (DCX): 0x3ADE68B1 sihirli sayısı, sıfırla biten en fazla 1023 sayfa ofsetlik bir tablo, ardından her sayfa için 128 byte’lık başlığı, RLE tarama satırları ve isteğe bağlı VGA paletiyle eksiksiz bir PCX görüntüsü.'),
    sampleNote: (t) => t('Sample: two 24-bit PCX pages, 4×2 and 3×3 pixels, behind a full 1024-slot page table (4 386 bytes), written by ImageMagick for this project.', 'Örnek: tam 1024 yuvalı sayfa tablosunun ardından 4×2 ve 3×3 piksellik iki 24 bitlik PCX sayfası (4 386 byte); bu proje için ImageMagick ile yazıldı.'),
  },
  pif: {
    parser: pif, sample: 'pif/sample.pif', exts: ['pif'], mime: 'image/x-pif',
    summary: (t) => t('Portable Image Format: the "PIF\\0" signature, a 12-byte file header with the file size and pixel data offset, a 16-byte information header with the image type, bits per pixel, size and compression, an optional colour table, then raw or run-length encoded pixels.', 'Portable Image Format: "PIF\\0" imzası, dosya boyutunu ve piksel verisi ofsetini taşıyan 12 byte’lık dosya başlığı, görüntü türünü, piksel başına biti, boyutu ve sıkıştırmayı taşıyan 16 byte’lık bilgi başlığı, isteğe bağlı renk tablosu, ardından ham ya da run-length kodlu pikseller.'),
    sampleNote: (t) => t('Sample: an 8×4 indexed image with a 4-colour RGB888 table and five RLE packets (57 bytes), written byte by byte for this project.', 'Örnek: 4 renkli RGB888 tablolu ve beş RLE paketli 8×4 indeksli görüntü (57 byte); bu proje için byte byte yazıldı.'),
  },
  tim: {
    parser: tim, sample: 'tim/sample.tim', exts: ['tim'], mime: 'image/x-sony-tim',
    summary: (t) => t('PlayStation TIM texture: an 8-byte header with the 0x10 ID and the pixel mode flags, an optional CLUT block of 16-bit colours, and an image block placed at an X, Y position in the console\'s video memory.', 'PlayStation TIM dokusu: 0x10 kimliğini ve piksel modu bayraklarını taşıyan 8 byte’lık başlık, 16 bitlik renklerden oluşan isteğe bağlı bir CLUT bloğu ve konsolun video belleğinde bir X, Y konumuna yerleşen görüntü bloğu.'),
    sampleNote: (t) => t('Sample: a 16×8 4-bit image with a 16-colour CLUT (128 bytes), written byte by byte for this project.', 'Örnek: 16 renkli CLUT’lu 16×8 boyutunda 4 bitlik görüntü (128 byte); bu proje için byte byte yazıldı.'),
  },
  wmf: {
    parser: wmf, sample: 'wmf/sample.wmf', exts: ['wmf'], mime: 'image/wmf',
    summary: (t) => t('Windows Metafile: an optional 22-byte Aldus placeable header with the bounding box, units per inch and an XOR checksum, an 18-byte META_HEADER, then GDI drawing records, each a size in 16-bit words and a function number, up to META_EOF.', 'Windows Metafile: sınır kutusu, inç başına birim ve XOR sağlaması taşıyan isteğe bağlı 22 byte’lık Aldus yerleştirilebilir başlığı, 18 byte’lık META_HEADER, ardından META_EOF’a kadar her biri 16 bitlik sözcük cinsinden bir boyut ve bir işlev numarası taşıyan GDI çizim kayıtları.'),
    sampleNote: (t) => t('Sample: a placeable metafile that draws a rectangle, an ellipse, a line and the text “File Anatomy” with one pen and one brush (216 bytes), written byte by byte for this project.', 'Örnek: bir kalem ve bir fırçayla dikdörtgen, elips, çizgi ve “File Anatomy” metnini çizen yerleştirilebilir metafile (216 byte); bu proje için byte byte yazıldı.'),
  },
  xwd: {
    parser: xwd, sample: 'xwd/sample.xwd', exts: ['xwd'], mime: 'image/x-xwindowdump',
    summary: (t) => t('X Window Dump: a big-endian header of 25 32-bit fields with the pixmap format, depth, size, byte order and visual class, then the window name, 12-byte colour map entries and the pixels as scan lines or bit planes.', 'X Window Dump: pixmap biçimini, derinliği, boyutu, byte sırasını ve görsel sınıfını taşıyan 25 adet 32 bitlik alandan oluşan big-endian başlık, ardından pencere adı, 12 byte’lık palet girdileri ve tarama satırları ya da bit düzlemleri olarak pikseller.'),
    sampleNote: (t) => t('Sample: an 8×4 8-bit PseudoColor dump of a window named "File Anatomy" with a 4-entry colour map (193 bytes), written byte by byte for this project.', 'Örnek: 4 girdilik paleti olan, "File Anatomy" adlı bir pencerenin 8×4 boyutlu 8 bit PseudoColor dökümü (193 byte); bu proje için byte byte yazıldı.'),
  },
  avi: {
    parser: avi, sample: 'avi/sample.avi', exts: ['avi'], mime: 'video/x-msvideo',
    summary: (t) => t('Audio Video Interleave: a RIFF form of chunks. LIST hdrl holds the main header and one stream list per track (stream header, BITMAPINFOHEADER or WAVEFORMATEX), LIST movi holds the interleaved frames, and idx1 indexes them.', 'Audio Video Interleave: parçalardan oluşan bir RIFF formu. LIST hdrl ana başlığı ve her iz için bir akış listesini (akış başlığı, BITMAPINFOHEADER ya da WAVEFORMATEX), LIST movi iç içe kareleri taşır, idx1 bunları dizinler.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 MJPEG test pattern at 2 fps with 8 kHz PCM audio (18 894 bytes, most of it OpenDML padding), written by FFmpeg for this project.', 'Örnek: 2 fps hızında 16×16 MJPEG test deseni ve 8 kHz PCM sesten oluşan bir saniye (18 894 byte, çoğu OpenDML dolgusu); bu proje için FFmpeg ile yazıldı.'),
  },
  flv: {
    parser: flv, sample: 'flv/sample.flv', exts: ['flv'], mime: 'video/x-flv',
    summary: (t) => t('Flash Video: a 9-byte header, then audio, video and script tags one after another. Each tag has a type, a 24-bit size and a time in milliseconds, and its own size follows it. It carried web video for years and is still what RTMP streams are recorded to.', 'Flash Video: 9 byte’lık başlık, ardından peş peşe ses, video ve betik etiketleri. Her etiketin türü, 24 bitlik boyutu ve milisaniye olarak zamanı vardır; ardından kendi boyutu gelir. Web videosunu yıllarca taşıdı; RTMP yayınları hâlâ bu biçimde kaydedilir.'),
    sampleNote: (t) => t('Sample: 0.6 seconds of a 64×48 H.264 test pattern at 10 fps with a 440 Hz AAC tone and an onMetaData tag (3 174 bytes), written by FFmpeg for this project.', 'Örnek: 10 fps hızında 64×48 H.264 test deseninin 0,6 saniyesi, 440 Hz AAC ton ve bir onMetaData etiketi (3 174 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  swf: {
    parser: swf, sample: 'swf/sample.swf', exts: ['swf'], mime: 'application/vnd.adobe.flash.movie',
    summary: (t) => t('A Flash movie: an 8-byte header, the stage size, the frame rate and a list of tags that define shapes, images, sounds and ActionScript and place them frame by frame. FWS files are plain, CWS packed with zlib and ZWS with LZMA.', 'Flash filmi: 8 byte’lık başlık, sahne boyutu, kare hızı ve şekilleri, resimleri, sesleri ve ActionScript’i tanımlayıp kare kare yerleştiren bir etiket listesi. FWS dosyaları sıkıştırılmamıştır; CWS zlib, ZWS ise LZMA ile sıkıştırılır.'),
    sampleNote: (t) => t('Sample: an uncompressed 160×120 movie of two frames with a shape, a JPEG, an MP3 sound, a sprite and one ActionScript link (1 491 bytes), written byte by byte for this project.', 'Örnek: bir şekil, bir JPEG, bir MP3 sesi, bir sprite ve bir ActionScript bağlantısı olan iki karelik, sıkıştırılmamış 160×120 film (1 491 byte); bu proje için byte byte yazıldı.'),
  },
  mkv: {
    parser: mkv, sample: 'mkv/sample.mkv', exts: ['mkv', 'mka', 'mks', 'mk3d'], mime: 'video/x-matroska',
    summary: (t) => t('Matroska: an EBML tree of elements, each a variable-length ID, size and data. The EBML header names the document type; one Segment holds SeekHead, Info, Tracks, Clusters of SimpleBlocks, Cues and Tags.', 'Matroska: her biri değişken uzunluklu kimlik, boyut ve veriden oluşan EBML öğe ağacı. EBML başlığı belge türünü söyler; tek bir Segment SeekHead, Info, Tracks, SimpleBlock’lardan oluşan Cluster’lar, Cues ve Tags taşır.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 MJPEG test pattern at 2 fps with a title tag (1 241 bytes), written by FFmpeg for this project.', 'Örnek: 2 fps hızında 16×16 MJPEG test deseninin bir saniyesi ve başlık etiketi (1 241 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  webm: {
    parser: mkv, sample: 'webm/sample.webm', exts: ['webm'], mime: 'video/webm',
    summary: (t) => t('WebM: the Matroska EBML layout with DocType "webm" and royalty-free codecs. The map shows the header, SeekHead, Info, the VP8/VP9/AV1 and Opus/Vorbis tracks, each Cluster with its blocks, and Cues.', 'WebM: DocType "webm" ve telifsiz codec’lerle Matroska EBML düzeni. Harita başlığı, SeekHead’i, Info’yu, VP8/VP9/AV1 ve Opus/Vorbis izlerini, bloklarıyla her Cluster’ı ve Cues’u gösterir.'),
    sampleNote: (t) => t('Sample: one second of a 16×16 VP8 test pattern with Opus audio (2 255 bytes), written by FFmpeg for this project.', 'Örnek: Opus sesli 16×16 VP8 test deseninin bir saniyesi (2 255 byte); bu proje için FFmpeg ile yazıldı.'),
  },
  sevenzip: {
    parser: sevenZip, sample: 'sevenzip/sample.7z', exts: ['7z'], mime: 'application/x-7z-compressed',
    summary: (t) => t('7-Zip archive: a 32-byte signature header with the offset, size and CRC of the header at the end, the packed streams, then the header: pack info, folders with their coder chains (LZMA2, LZMA, BCJ, AES...), unpack sizes, substreams and the file list with names, times and attributes.', '7-Zip arşivi: sondaki başlığın konumunu, boyutunu ve CRC’sini taşıyan 32 byte’lık imza başlığı, paketli akışlar, ardından başlık: paket bilgisi, kodlayıcı zincirleriyle (LZMA2, LZMA, BCJ, AES...) klasörler, açılmış boyutlar, alt akışlar ve adlar, zamanlar ve özniteliklerle dosya listesi.'),
    sampleNote: (t) => t('Sample: a folder with notes.md and hello.txt, compressed with LZMA2 in one solid block and a plain header (236 bytes), made with 7-Zip -mhc=off for this project.', 'Örnek: notes.md içeren bir klasör ve hello.txt; tek bir katı blokta LZMA2 ile sıkıştırılmış, düz başlıklı (236 byte); bu proje için 7-Zip -mhc=off ile yapıldı.'),
  },
  rar: {
    parser: rar, sample: 'rar/sample.rar', exts: ['rar'], mime: 'application/vnd.rar',
    summary: (t) => t('RAR archive: the signature, then blocks, each with a header CRC, size, type and flags. RAR 5 uses variable-length integers: a main header, file headers (flags, sizes, attributes, time, data CRC, compression, host OS, name) followed by the packed data, service headers and an end block. RAR 4 block headers are mapped too.', 'RAR arşivi: imza, ardından her biri başlık CRC’si, boyut, tür ve bayraklar taşıyan bloklar. RAR 5 değişken uzunluklu tamsayılar kullanır: bir ana başlık, ardından paketli verinin geldiği dosya başlıkları (bayraklar, boyutlar, öznitelikler, zaman, veri CRC’si, sıkıştırma, ana işletim sistemi, ad), hizmet başlıkları ve bir son bloğu. RAR 4 blok başlıkları da eşlenir.'),
    sampleNote: (t) => t('Sample: a folder with notes.md and hello.txt, stored uncompressed in RAR 5 (164 bytes), built byte by byte for this project and checked with 7-Zip.', 'Örnek: notes.md içeren bir klasör ve hello.txt; RAR 5 içinde sıkıştırılmadan saklandı (164 byte); bu proje için byte byte oluşturuldu ve 7-Zip ile denetlendi.'),
  },
  iso: {
    parser: iso, sample: 'iso/sample.iso', exts: ['iso', 'img'], mime: 'application/x-iso9660-image',
    summary: (t) => t('ISO 9660 disc image: 2048-byte sectors. A 32 KiB system area, volume descriptors from sector 16 (primary, Joliet, El Torito boot record, terminator), L and M path tables, directory records with Rock Ridge entries, and file data on sector boundaries.', 'ISO 9660 disk kalıbı: 2048 byte’lık sektörler. 32 KiB sistem alanı, 16. sektörden itibaren birim tanımlayıcıları (birincil, Joliet, El Torito önyükleme kaydı, sonlandırıcı), L ve M yol tabloları, Rock Ridge kayıtlı dizin kayıtları ve sektör sınırlarında dosya verisi.'),
    sampleNote: (t) => t('Sample: a DOCS folder with NOTES.MD and HELLO.TXT, with Joliet and Rock Ridge (29 sectors, 59 392 bytes), made with hdiutil makehybrid for this project.', 'Örnek: NOTES.MD içeren bir DOCS klasörü ve HELLO.TXT; Joliet ve Rock Ridge ile (29 sektör, 59 392 byte); bu proje için hdiutil makehybrid ile yapıldı.'),
  },
  dmg: {
    parser: dmg, sample: 'dmg/sample.dmg', exts: ['dmg'], mime: 'application/x-apple-diskimage',
    summary: (t) => t('Apple disk image (UDIF): the data fork of compressed chunks (zlib, bzip2, LZFSE, LZMA, raw), each mapped to the partition and sectors it expands to, the XML property list with the blkx chunk tables, and the 512-byte koly trailer with offsets, checksums and the sector count.', 'Apple disk kalıbı (UDIF): her biri açıldığı bölüme ve sektörlere eşlenen sıkıştırılmış parçalardan (zlib, bzip2, LZFSE, LZMA, ham) oluşan veri çatalı, blkx parça tablolarını taşıyan XML özellik listesi ve konumları, sağlamaları ve sektör sayısını taşıyan 512 byte’lık koly kapanışı.'),
    sampleNote: (t) => t('Sample: a 10 MB FAT12 volume with hello.txt, compressed as UDZO (4 377 bytes), made with hdiutil for this project.', 'Örnek: hello.txt içeren 10 MB’lık FAT12 birimi, UDZO olarak sıkıştırıldı (4 377 byte); bu proje için hdiutil ile yapıldı.'),
  },
  udf: {
    parser: udf, sample: 'udf/sample.udf', exts: ['udf', 'iso', 'img'], mime: 'application/octet-stream',
    summary: (t) => t('UDF disc image with no ISO 9660 part: the volume recognition sequence (BEA01, NSR02 or NSR03, TEA01), the anchor in sector 256, and the main and reserve volume descriptors with their checksums. From there the partition, the file set, the file entries, directories and file data are mapped by name. Metadata, virtual and sparable partitions are followed through their tables, for sectors of 512 to 4096 bytes.', 'ISO 9660 bölümü olmayan UDF disk kalıbı: birim tanıma dizisi (BEA01, NSR02 ya da NSR03, TEA01), 256. sektördeki çapa ve sağlamalarıyla ana ve yedek birim tanımlayıcıları. Buradan bölüm, dosya kümesi, dosya kayıtları, dizinler ve dosya verisi adlarıyla eşlenir. Meta veri, sanal ve yedeklenebilir bölümler tabloları üzerinden izlenir; 512-4096 byte’lık sektörler okunur.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: a UDF 2.01 volume with 512-byte sectors, a docs folder with notes.md and güneş.txt, and hello.txt (258 sectors, most of them zeros, 132 096 bytes).', 'Bu proje için byte byte yazılmış örnek: 512 byte’lık sektörlü bir UDF 2.01 birimi; notes.md ve güneş.txt içeren bir docs klasörü ve hello.txt (çoğu sıfır olan 258 sektör, 132 096 byte).'),
  },
  msi: {
    parser: msi, sample: 'msi/sample.msi', exts: ['msi', 'msp', 'msm'], mime: 'application/x-msi',
    summary: (t) => t('Windows Installer package: a Compound File Binary with a 512-byte header and DIFAT, FAT and mini FAT sectors, 128-byte directory entries and streams. Table stream names are decoded, and SummaryInformation, the string pool, the table list and the Property table are shown as values.', 'Windows Installer paketi: 512 byte’lık başlık ve DIFAT, FAT ve mini FAT sektörleri, 128 byte’lık dizin kayıtları ve akışlar içeren bir Compound File Binary. Tablo akış adları çözülür; SummaryInformation, dize havuzu, tablo listesi ve Property tablosu değer olarak gösterilir.'),
    sampleNote: (t) => t('Sample: a minimal installer database with summary information, a string pool and a Property table (3 584 bytes), written byte by byte for this project and checked with 7-Zip and olefile.', 'Örnek: özet bilgi, dize havuzu ve Property tablosu içeren en küçük kurulum veritabanı (3 584 byte); bu proje için byte byte yazıldı, 7-Zip ve olefile ile denetlendi.'),
  },
  obj: {
    parser: obj, sample: 'obj/sample.obj', exts: ['obj'], mime: 'model/obj',
    summary: (t) => t('Wavefront OBJ: a text model, one statement per line. The map names every line: vertices, texture coordinates, normals and faces (numbered), object and group names, smoothing groups, material library and material uses, comments.', 'Wavefront OBJ: satır başına bir ifade içeren metin model. Harita her satırı adlandırır: köşeler, doku koordinatları, normaller ve yüzler (numaralı), nesne ve grup adları, yumuşatma grupları, malzeme kütüphanesi ve malzeme kullanımları, yorumlar.'),
    sampleNote: (t) => t('Sample: a cube with normals and UVs (914 bytes), exported from Blender for this project.', 'Örnek: normalleri ve UV’leriyle bir küp (914 byte); bu proje için Blender’dan dışa aktarıldı.'),
  },
  gltf: {
    parser: gltf, sample: 'gltf/sample.glb', exts: ['glb', 'gltf'], mime: 'model/gltf-binary',
    summary: (t) => t('glTF 2.0: in a GLB, the 12-byte header, the JSON chunk with one field per top-level member (asset, scenes, nodes, meshes, materials, accessors, bufferViews, buffers) and the BIN chunk, where every buffer view is named by the mesh attributes that read it. A JSON .gltf maps its members the same way. glTF 1.0 is read too, as JSON and in its older 20-byte container, with its techniques, programs and GLSL shaders.', 'glTF 2.0: GLB’de 12 byte’lık başlık, her üst düzey üye (asset, scenes, nodes, meshes, materials, accessors, bufferViews, buffers) için bir alan içeren JSON bloğu ve her arabellek görünümünün onu okuyan ağ öznitelikleriyle adlandırıldığı BIN bloğu. JSON .gltf üyelerini aynı biçimde eşler. glTF 1.0 da JSON olarak ve 20 byte başlıklı eski kabında okunur; teknikleri, programları ve GLSL gölgelendiricileriyle birlikte.'),
    sampleNote: (t) => t('Sample: a cube with normals, UVs and one material as GLB (1 944 bytes), exported from Blender for this project.', 'Örnek: normalleri, UV’leri ve bir malzemesiyle GLB olarak bir küp (1 944 byte); bu proje için Blender’dan dışa aktarıldı.'),
  },
  fbx: {
    parser: fbx, sample: 'fbx/sample.fbx', exts: ['fbx'], mime: 'application/vnd.autodesk.fbx',
    summary: (t) => t('Binary FBX: the Kaydara header with its byte order and version, then the node tree. Every node record maps its end offset, property count, property list length and name, each typed property (int, float, double, string, raw, and arrays with their zlib sizes) and its child records with the null record that closes them. Versions 7500 and later use 64-bit record fields. Text (ASCII) FBX is mapped statement by statement, with object, connection, vertex and polygon counts.', 'İkili FBX: byte sırası ve sürümüyle Kaydara başlığı, ardından düğüm ağacı. Her düğüm kaydı bitiş konumunu, özellik sayısını, özellik listesi uzunluğunu ve adını, her türlü özelliği (int, float, double, dize, ham ve zlib boyutlarıyla diziler) ve alt kayıtlarını onları kapatan boş kayıtla eşler. 7500 ve sonraki sürümler 64 bit kayıt alanları kullanır. Metin (ASCII) FBX ifade ifade; nesne, bağlantı, köşe ve çokgen sayılarıyla eşlenir.'),
    sampleNote: (t) => t('Sample: a cube with one material as FBX 7.4 (15 180 bytes), exported from Blender for this project.', 'Örnek: bir malzemeli küp, FBX 7.4 (15 180 byte); bu proje için Blender’dan dışa aktarıldı.'),
  },
  blend: {
    parser: blend, sample: 'blend/sample.blend', exts: ['blend'], mime: 'application/x-blender',
    summary: (t) => t('Uncompressed .blend file: the header (old 12-byte or Blender 5.0+ 17-byte), then every file block with its code, SDNA index, old address, length and count. The DNA1 catalogue is decoded, so each block is named by its struct type, and datablocks by their ID name (OB, ME, MA...).', 'Sıkıştırılmamış .blend dosyası: başlık (eski 12 byte’lık ya da Blender 5.0+ 17 byte’lık), ardından kodu, SDNA dizini, eski adresi, uzunluğu ve sayısıyla her dosya bloğu. DNA1 kataloğu çözülür; böylece her blok yapı türüyle, veri blokları da ID adlarıyla (OB, ME, MA...) adlandırılır.'),
    sampleNote: (t) => t('Sample: a cube object, its mesh and one material written from Blender 5.2 without compression (164 413 bytes, mostly the DNA1 catalogue).', 'Örnek: bir küp nesnesi, ağı ve bir malzemesi; Blender 5.2’den sıkıştırmadan yazıldı (164 413 byte, çoğu DNA1 kataloğu).'),
  },
  max3ds: {
    parser: max3ds, sample: 'max3ds/sample.3ds', exts: ['3ds'], mime: 'application/x-3ds',
    summary: (t) => t('3D Studio mesh: a tree of chunks, each with its ID and length. Materials show their name and colours; objects their triangle mesh with every vertex, texture coordinate and face, face material groups and the local matrix.', '3D Studio ağı: her biri kimliği ve uzunluğuyla bloklardan oluşan bir ağaç. Malzemeler adlarını ve renklerini, nesneler de her köşe, doku koordinatı ve yüzüyle üçgen ağlarını, yüz malzeme gruplarını ve yerel matrisi gösterir.'),
    sampleNote: (t) => t('Sample: a cube object with UVs and one material (473 bytes), written byte by byte for this project.', 'Örnek: UV’leri ve bir malzemesiyle bir küp nesnesi (473 byte); bu proje için byte byte yazıldı.'),
  },
  gr2: {
    parser: gr2, sample: 'gr2/sample.gr2', exts: ['gr2'], mime: 'application/octet-stream',
    summary: (t) => t('Granny 3D (.gr2): the 16-byte signature with its byte order and pointer size, the file header with a checked CRC-32, root type and object references and tags, every 44-byte section header, section data, and the relocation and mixed-marshalling tables; those of compressed sections are shown as one block each.', 'Granny 3D (.gr2): bayt sırası ve işaretçi boyutuyla 16 byte’lık imza, denetlenen CRC-32’si, kök tür ve nesne başvuruları ve etiketleriyle dosya başlığı, her 44 byte’lık bölüm başlığı, bölüm verisi, yer değiştirme ve karma dönüştürme tabloları; sıkıştırılmış bölümlerin tabloları birer blok olarak gösterilir.'),
    sampleNote: (t) => t('Sample: a minimal little-endian 32-bit file with three uncompressed sections and one relocation (288 bytes), written byte by byte for this project from LSLib’s description of the format.', 'Örnek: üç sıkıştırılmamış bölüm ve bir yer değiştirme içeren en küçük little-endian 32 bit dosya (288 byte); bu proje için LSLib’in format tanımından byte byte yazıldı.'),
  },
  stl: {
    parser: stl, sample: 'stl/sample.stl', exts: ['stl'], mime: 'model/stl',
    summary: (t) => t('STL file for 3D printing: a list of triangles with their normals, in binary or ASCII form, shown byte by byte with triangle count and bounding box. The size is checked against the count and every normal against its vertices, and the colour conventions of Materialise Magics and VisCAM are decoded. STL does not store units.', '3D baskı için STL dosyası: normalleriyle üçgenlerin listesi, ikili ya da ASCII biçimde; üçgen sayısı ve sınırlayıcı kutuyla birlikte byte byte gösterilir. Boyut üçgen sayısıyla, her normal kendi köşeleriyle karşılaştırılır; Materialise Magics ve VisCAM renk düzenleri çözülür. STL birim saklamaz.'),
    sampleNote: (t) => t('Sample: a wedge of 30 × 20 × 15 made of 8 triangles, binary; written byte by byte for this project (484 bytes).', 'Örnek: 8 üçgenden oluşan 30 × 20 × 15 boyutunda ikili bir kama; bu proje için byte byte yazıldı (484 byte).'),
  },
  wad: {
    parser: wad, sample: 'wad/sample.wad', exts: ['wad'], mime: 'application/x-doom',
    summary: (t) => t('Doom WAD game data file: a 12-byte header with "IWAD" or "PWAD", the lump count and the directory offset, the lumps as plain blocks, and a directory of 16-byte entries giving each lump\'s offset, size and 8-byte name, size-0 markers such as MAP01 included.', 'Doom WAD oyun veri dosyası: "IWAD" ya da "PWAD", lump sayısı ve dizin ofsetini taşıyan 12 byte’lık başlık, düz bloklar olarak lump’lar ve MAP01 gibi boyutu 0 olan işaretçiler dahil her lump’ın ofsetini, boyutunu ve 8 byte’lık adını veren 16 byte’lık girdilerden oluşan dizin.'),
    sampleNote: (t) => t('Sample: a PWAD with a one-sector map MAP01 (a size-0 marker, then THINGS, LINEDEFS, SIDEDEFS, VERTEXES and SECTORS lumps) and the directory at the end (346 bytes), written byte by byte for this project.', 'Örnek: tek sektörlü MAP01 haritalı (boyutu 0 olan bir işaretçi, ardından THINGS, LINEDEFS, SIDEDEFS, VERTEXES ve SECTORS lump’ları), dizini sonda olan bir PWAD (346 byte); bu proje için byte byte yazıldı.'),
  },
  quakepak: {
    parser: quakepak, sample: 'quakepak/sample.pak', exts: ['pak'], mime: 'application/octet-stream',
    summary: (t) => t('Quake and Quake II PACK archive: the ASCII magic PACK, a little-endian directory offset and length, the files stored uncompressed, then a directory of 64-byte entries, each a 56-byte NUL-padded path, the file offset and its size.', 'Quake ve Quake II PACK arşivi: ASCII PACK sihirli sayısı, little-endian dizin ofseti ve uzunluğu, sıkıştırılmadan saklanan dosyalar, ardından her biri NUL ile doldurulmuş 56 byte’lık yol, dosya ofseti ve boyutundan oluşan 64 byte’lık girdilerle dizin.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: three short text files, progs/readme.txt, maps/test.ent and scripts/hello.cfg, followed by the directory at offset 0x85 (325 bytes).', 'Bu proje için byte byte yazılmış örnek: üç kısa metin dosyası, progs/readme.txt, maps/test.ent ve scripts/hello.cfg; ardından 0x85 ofsetinde dizin (325 byte).'),
  },
  heapspak: {
    parser: heapspak, sample: 'heapspak/sample.pak', exts: ['pak'], mime: 'application/octet-stream',
    summary: (t) => t('Heaps game engine resource pak (hxd.fmt.pak): "PAK", a version byte, header and data sizes, a tree of directory and file entries with names, flags, data positions, sizes and Adler-32 checksums, the DATA marker, then the files’ bytes.', 'Heaps oyun motoru kaynak paketi (hxd.fmt.pak): "PAK", sürüm byte’ı, başlık ve veri boyutları, adları, bayrakları, veri konumları, boyutları ve Adler-32 sağlama toplamlarıyla dizin ve dosya girdilerinden oluşan ağaç, DATA işaretçisi, ardından dosyaların byte’ları.'),
    sampleNote: (t) => t('Sample: a pak with a text directory holding hello.txt and a 16-byte tiles.bin at the root, written byte by byte the way the Heaps writer lays it out (119 bytes), made for this project.', 'Örnek: hello.txt’yi içeren text dizini ve kökte 16 byte’lık tiles.bin bulunan, Heaps yazıcısının düzeniyle byte byte yazılmış pak (119 byte); bu proje için hazırlandı.'),
  },
  gtvol: {
    parser: gtvol, sample: 'gtvol/sample.vol', exts: ['vol'], mime: 'application/octet-stream',
    summary: (t) => t('Gran Turismo 2 (PlayStation) GT2.VOL GTFS volume: the "GTFS" magic, offset and entry counts, a table of 32-bit offsets that are 2048-byte block addresses with the padding in their low 11 bits, a directory of 32-byte entries (timestamp, offset index, flags, name) and the stored files.', 'Gran Turismo 2 (PlayStation) GT2.VOL GTFS birimi: "GTFS" sihirli sayısı, ofset ve girdi sayıları, alt 11 bitinde dolguyu taşıyan 2048 byte’lık blok adreslerinden oluşan 32 bitlik ofset tablosu, 32 byte’lık girdilerden (zaman damgası, ofset dizini, bayraklar, ad) oluşan dizin ve saklanan dosyalar.'),
    sampleNote: (t) => t('Sample: a synthetic volume with a root entry and two small files, readme.txt and data.bin, in 2048-byte blocks, written byte by byte for this project (8 192 bytes).', 'Örnek: bir kök girdisi ile readme.txt ve data.bin adlı iki küçük dosya içeren, 2048 byte’lık bloklardan oluşan yapay birim; bu proje için byte byte yazıldı (8 192 byte).'),
  },
  vpp: {
    parser: vpp, sample: 'vpp/sample.vpp_pc', exts: ['vpp_pc'], mime: 'application/octet-stream',
    summary: (t) => t('Saints Row 2 VPP_PC package, Volition packfile version 4: a 2048-byte header with the magic, names, flags and block sizes, 28-byte directory entries, pools of file names and extensions, then the stored files, one zlib stream when flag bits 0 and 1 are both set, or one zlib stream per file when only bit 0 is set, each block aligned to 2048 bytes.', 'Saints Row 2 VPP_PC paketi, Volition paket dosyası sürüm 4: sihirli sayı, adlar, bayraklar ve blok boyutlarını taşıyan 2048 byte’lık başlık, 28 byte’lık dizin girdileri, dosya adı ve uzantı havuzları, ardından düz saklanan dosyalar, 0. ve 1. bayrak bitleri birlikte açıksa tek bir zlib akışı, yalnızca 0. bit açıksa dosya başına bir zlib akışı; her blok 2048 byte’a hizalı.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: a stored package holding two small text files, readme.txt and settings.xtbl, with every block padded to 2048 bytes (10 240 bytes).', 'Bu proje için byte byte yazılmış örnek: readme.txt ve settings.xtbl adlı iki küçük metin dosyasını düz saklayan, her bloğu 2048 byte’a doldurulmuş bir paket (10 240 byte).'),
  },
  allegro: {
    parser: allegro, sample: 'allegro/sample.dat', exts: ['dat'], mime: 'application/x-allegro-dat',
    summary: (t) => t('Allegro 4 datafile: the packfile magic "slh." or "slh!" (the whole file packed with LZSS), "ALL." and a big-endian object count, then objects that each carry NAME, ORIG and DATE property chunks, a four-character type such as DATA, BMP, FONT or a nested FILE, compressed and uncompressed sizes and the data.', 'Allegro 4 veri dosyası: "slh." ya da "slh!" (tüm dosya LZSS ile paketli) packfile sihirli sayısı, "ALL." ve big-endian nesne sayısı, ardından her biri NAME, ORIG ve DATE özellik parçaları, DATA, BMP, FONT ya da iç içe FILE gibi dört karakterlik tür, sıkıştırılmış ve sıkıştırılmamış boyutlar ve veri taşıyan nesneler.'),
    sampleNote: (t) => t('Sample: an unpacked datafile with a DATA object named NOTE and a 4×4 8-bit BMP object named TILE (115 bytes), made byte by byte for this project.', 'Örnek: NOTE adlı bir DATA nesnesi ve TILE adlı 4×4 8 bit BMP nesnesi taşıyan paketsiz veri dosyası (115 byte); bu proje için byte byte hazırlandı.'),
  },
  md2: {
    parser: md2, sample: 'md2/sample.md2', exts: ['md2'], mime: 'application/octet-stream',
    summary: (t) => t('Quake II MD2 model: a 68-byte header with the IDP2 magic, version 8, skin size, counts and lump offsets, then skin names, texture coordinates, triangles, frames of byte-compressed vertices with their scale and translate, and the GL strip and fan command list.', 'Quake II MD2 modeli: IDP2 sihirli sayısı, 8 sürümü, kaplama boyutu, sayılar ve bölüm ofsetleriyle 68 byte’lık başlık, ardından kaplama adları, doku koordinatları, üçgenler, ölçek ve ötelemeleriyle byte’a sıkıştırılmış köşelerden oluşan kareler ve GL şerit ve yelpaze komut listesi.'),
    sampleNote: (t) => t('Sample: a tetrahedron with one skin name, four texture coordinates, four triangles, one frame and a 6-vertex triangle strip (332 bytes), written byte by byte for this project.', 'Örnek: bir kaplama adı, dört doku koordinatı, dört üçgen, bir kare ve 6 köşelik üçgen şeridiyle bir dört yüzlü (332 byte); bu proje için byte byte yazıldı.'),
  },
  mdl: {
    parser: mdl, sample: 'mdl/sample.mdl', exts: ['mdl'], mime: 'application/octet-stream',
    summary: (t) => t('Quake alias model from id Software, the format of its monsters, weapons and pickups: an 84-byte IDPO version 6 header with scale, origin and counts, then palette-indexed skins, texture coordinates, triangles and frames whose vertices are packed into 4 bytes each.', 'id Software’ın Quake oyununda canavarlar, silahlar ve toplanabilir eşyalar için kullanılan alias modeli: ölçek, orijin ve sayıları taşıyan 84 byte’lık IDPO sürüm 6 başlığı, ardından palet dizinli kaplamalar, doku koordinatları, üçgenler ve köşeleri 4’er byte’a paketlenmiş kareler.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: a tetrahedron of 4 vertices and 4 triangles with one 8×8 skin and one frame named tetra1 (308 bytes).', 'Bu proje için byte byte yazılmış örnek: 4 köşe ve 4 üçgenden oluşan, 8×8 tek kaplamalı ve tetra1 adlı tek kareli bir dört yüzlü (308 byte).'),
  },
  pud: {
    parser: pud, sample: 'pud/sample.pud', exts: ['pud'], mime: 'application/octet-stream',
    summary: (t) => t('Warcraft II PUD map: a chain of sections, each a 4-character name, a 32-bit little-endian length and its data, from TYPE with the text WAR2 MAP through the version, players, races, map size, tile map and the 8-byte unit records.', 'Warcraft II PUD haritası: her biri 4 karakterlik ad, 32 bit little-endian uzunluk ve veriden oluşan bölümler zinciri; WAR2 MAP metnini taşıyan TYPE’tan sürüme, oyunculara, ırklara, harita boyutuna, karo haritasına ve 8 byte’lık birim kayıtlarına kadar.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: a synthetic 32x32 forest map with made-up tile numbers, a human and a computer player, a human start location and a gold mine holding 10000 gold (7 512 bytes).', 'Bu proje için byte byte yazılmış örnek: uydurma karo numaralı yapay 32x32 orman haritası, bir insan ve bir bilgisayar oyuncusu, bir insan başlangıç noktası ve 10000 altınlık bir altın madeni (7 512 byte).'),
  },
  nbt: {
    parser: nbt, sample: 'nbt/sample.nbt', exts: ['nbt', 'dat', 'schematic', 'mcstructure'], mime: 'application/octet-stream',
    summary: (t) => t('Minecraft Named Binary Tag (NBT): a tree of typed, named tags under a root TAG_Compound, used by level.dat, player data and structure files, big-endian in Java edition and little-endian in Bedrock edition. Each tag is a type byte, a 16-bit name length, the name and its payload, mapped as one group per tag named by its path. Bedrock’s .mcstructure files and its level.dat, with the 8-byte version and length header, are read too.', 'Minecraft Named Binary Tag (NBT): level.dat, oyuncu verisi ve yapı dosyalarının kullandığı, kök TAG_Compound altında türlü ve adlı etiketlerden oluşan bir ağaç; Java sürümünde big-endian, Bedrock sürümünde little-endian’dır. Her etiket bir tür byte’ı, 16 bit ad uzunluğu, ad ve yükten oluşur; her etiket yoluyla adlandırılmış ayrı bir grup olarak gösterilir. Bedrock’un .mcstructure dosyaları ve 8 byte’lık sürüm ve uzunluk başlığı taşıyan level.dat dosyası da okunur.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: an uncompressed level.dat-like tree, a Data compound holding one tag of every type, from LevelName "hello world" to a list of compounds (310 bytes).', 'Bu proje için byte byte yazılmış örnek: sıkıştırılmamış, level.dat benzeri bir ağaç; LevelName "hello world" değerinden compound listesine kadar her türden bir etiket tutan bir Data compound’u (310 byte).'),
  },
  mca: {
    parser: mca, sample: 'mca/sample.mca', exts: ['mca', 'mcr'], mime: 'application/octet-stream',
    summary: (t) => t('Minecraft region file (.mca Anvil, .mcr McRegion): up to 32×32 chunks in 4096-byte sectors, with no magic number. The first sector is a table of 1024 chunk locations, each a 3-byte sector offset and a sector count, the second a table of timestamps. Each chunk is a length, a compression byte and NBT data, most often zlib, padded to the end of its last sector.', 'Minecraft bölge dosyası (.mca Anvil, .mcr McRegion): 4096 byte’lık sektörlerde en çok 32×32 chunk; sihirli sayısı yoktur. İlk sektör, her biri 3 byte’lık sektör ofseti ve sektör sayısından oluşan 1024 chunk konumunun tablosu, ikincisi zaman damgalarının tablosudur. Her chunk bir uzunluk, bir sıkıştırma byte’ı ve çoğunlukla zlib ile sıkıştırılmış NBT verisidir; son sektörünün sonuna kadar doldurulur.'),
    sampleNote: (t) => t('Sample written by a script for this project: two small zlib chunks of invented blocks, chunk 1, 0 in sector 2 and chunk 3, 2 in sector 4, with one free sector between them (20 480 bytes).', 'Bu proje için bir betikle yazılmış örnek: uydurma bloklardan oluşan iki küçük zlib chunk’ı, sektör 2’de chunk 1, 0 ve sektör 4’te chunk 3, 2; aralarında bir boş sektör var (20 480 byte).'),
  },
  homm2bmp: {
    parser: homm2bmp, sample: 'homm2bmp/sample.bmp', exts: ['bmp'], mime: 'application/octet-stream',
    summary: (t) => t('Heroes of Might and Magic II BMP image from the HEROES2.AGG archive, not a Windows bitmap: a 6-byte header with the 0x0021 magic, width and height, then one palette index byte per pixel, row by row from the top, with no compression and no palette of its own.', 'HEROES2.AGG arşivinden Heroes of Might and Magic II BMP görüntüsü, Windows bitmap’i değil: 0x0021 sihirli sayısını, genişliği ve yüksekliği taşıyan 6 byte’lık başlık, ardından en üst satırdan başlayarak satır satır piksel başına bir palet dizini byte’ı; sıkıştırma ve kendi paleti yok.'),
    sampleNote: (t) => t('Sample: an 8×4 image of 32 distinct palette indexes (38 bytes), written byte by byte for this project.', 'Örnek: 32 farklı palet dizininden oluşan 8×4 görüntü (38 byte); bu proje için byte byte yazıldı.'),
  },
  dbf: {
    parser: dbf, sample: 'dbf/sample.dbf', exts: ['dbf'], mime: 'application/x-dbf',
    summary: (t) => t('dBASE and FoxPro DBF table: a 32-byte header with the version, last update date, record count, header and record lengths and language driver, 32-byte column descriptors ended by 0x0D, the Visual FoxPro database backlink, then fixed-length records that each start with a deletion flag and hold typed column values.', 'dBASE ve FoxPro DBF tablosu: sürümü, son güncelleme tarihini, kayıt sayısını, başlık ve kayıt uzunluklarını ve dil sürücüsünü taşıyan 32 byte’lık başlık, 0x0D ile biten 32 byte’lık sütun tanımlayıcıları, Visual FoxPro veritabanı geri bağlantısı, ardından her biri bir silme işaretiyle başlayıp türlü sütun değerleri taşıyan sabit uzunluklu kayıtlar.'),
    sampleNote: (t) => t('Sample: a dBASE III table with three columns (name, count, date) and three records, the second marked deleted (202 bytes), made for this project.', 'Örnek: üç sütunlu (ad, sayı, tarih) ve üç kayıtlı, ikinci kaydı silinmiş olarak işaretli bir dBASE III tablosu (202 byte); bu proje için hazırlandı.'),
  },
  dune2pak: {
    parser: dune2pak, sample: 'dune2pak/sample.pak', exts: ['pak'], mime: 'application/octet-stream',
    summary: (t) => t('Westwood Dune II PAK archive: no magic number, a table of entries that each hold a 32-bit little-endian file offset and a NUL-terminated DOS 8.3 name, ended by a zero offset or the archive size, then the stored files, each running to the next offset.', 'Westwood Dune II PAK arşivi: sihirli sayı yok; her biri 32 bit little-endian bir dosya ofseti ve NUL ile biten DOS 8.3 biçimli bir ad taşıyan girdilerden oluşan, sıfır ofsetle ya da arşiv boyutuyla biten bir tablo, ardından her biri sonraki ofsete kadar süren saklanmış dosyalar.'),
    sampleNote: (t) => t('Sample: a three-file archive with TEST.VOC (a 16-sample 8-bit Creative Voice clip), README.TXT and PALETTE.PAL (16 RGB colours), written byte by byte for this project (184 bytes).', 'Örnek: TEST.VOC (16 örneklik 8 bitlik Creative Voice klibi), README.TXT ve PALETTE.PAL (16 RGB renk) içeren üç dosyalı arşiv; bu proje için byte byte yazıldı (184 byte).'),
  },
  agg: {
    parser: agg, sample: 'agg/sample.agg', exts: ['agg'], mime: 'application/octet-stream',
    summary: (t) => t('Heroes of Might and Magic II AGG resource archive: a 16-bit file count, a table of 12-byte entries with each name\'s 32-bit hash (checked), offset and size, the files stored uncompressed, and a block of 15-byte DOS 8.3 names at the very end in table order.', 'Heroes of Might and Magic II AGG kaynak arşivi: 16 bitlik dosya sayısı, her adın 32 bitlik özetini (denetlenir), ofsetini ve boyutunu taşıyan 12 byte’lık girdilerden oluşan tablo, sıkıştırmasız saklanan dosyalar ve en sonda tablo sırasıyla 15 byte’lık DOS 8.3 adlarından oluşan blok.'),
    sampleNote: (t) => t('Sample: an archive of three synthetic files, a 25-byte text note and two small binary patterns, with matching name hashes (136 bytes), written byte by byte for this project.', 'Örnek: eşleşen ad özetleriyle 25 byte’lık bir metin notu ve iki küçük ikili desenden oluşan üç yapay dosyalık arşiv (136 byte); bu proje için byte byte yazıldı.'),
  },
  fallout1dat: {
    parser: fallout1dat, sample: 'fallout1dat/sample.dat', exts: ['dat'], mime: 'application/octet-stream',
    summary: (t) => t('Fallout 1 DAT archive: a big-endian header with the directory count and timestamp, the length-prefixed directory names, then one block per directory with its file count and file entries. Each entry shows its storage mode bits (0x20 plain, 0x40 LZSS), offset, original and packed size, and the file data is mapped per file.', 'Fallout 1 DAT arşivi: dizin sayısı ve zaman damgasıyla big-endian başlık, uzunluk önekli dizin adları, ardından dosya sayısı ve dosya girdileriyle dizin başına bir blok. Her girdi saklama kipi bitlerini (0x20 düz, 0x40 LZSS), ofsetini, özgün ve paketli boyutunu gösterir; dosya verisi dosya dosya eşlenir.'),
    sampleNote: (t) => t('Sample: an archive with two directories, "." and TEXT, holding three small plain text files (194 bytes), written byte by byte for this project.', 'Örnek: "." ve TEXT adlı iki dizinde üç küçük düz metin dosyası taşıyan bir arşiv (194 byte); bu proje için byte byte yazıldı.'),
  },
  fallout2dat: {
    parser: fallout2dat, sample: 'fallout2dat/sample.dat', exts: ['dat'], mime: 'application/octet-stream',
    summary: (t) => t('Fallout 2 DAT archive, little-endian with no magic: file data from byte 0, a directory tree of backslash paths with compressed flag, sizes and offsets, and an 8-byte footer giving the tree size and the file length. Compressed files are zlib streams with their header, deflate data and Adler-32.', 'Fallout 2 DAT arşivi, sihirli sayısı olmayan little-endian: 0. byte’tan başlayan dosya verisi, sıkıştırma bayrağı, boyutlar ve ofsetlerle ters eğik çizgili yolların dizin ağacı ve ağaç boyutu ile dosya uzunluğunu veren 8 byte’lık alt bilgi. Sıkıştırılmış dosyalar başlık, deflate verisi ve Adler-32 taşıyan zlib akışlarıdır.'),
    sampleNote: (t) => t('Sample written by a script for this project: three small synthetic text and binary files under TEXT, DATA and ART, the middle one zlib-compressed with Python\'s zlib, then the directory tree and footer (254 bytes).', 'Bu proje için bir betikle yazılmış örnek: TEXT, DATA ve ART altında üç küçük yapay metin ve ikili dosya, ortadaki Python zlib ile sıkıştırılmış; ardından dizin ağacı ve alt bilgi (254 byte).'),
  },
  ftldat: {
    parser: ftldat, sample: 'ftldat/sample.dat', exts: ['dat'], mime: 'application/octet-stream',
    summary: (t) => t('FTL: Faster Than Light resource archive in its pre-1.6.1 layout, as used by data.dat and resource.dat files. A slot count, an index of 32-bit offsets where 0 marks an empty slot, and one entry per file with its data size, path length, forward-slash path and uncompressed bytes.', 'FTL: Faster Than Light kaynak arşivinin 1.6.1 öncesi düzeni; data.dat ve resource.dat dosyalarında kullanılır. Bir yuva sayısı, 0’ın boş yuvayı gösterdiği 32 bitlik ofsetlerden bir dizin ve her dosya için veri boyutu, yol uzunluğu, eğik çizgili yol ve sıkıştırılmamış byte’larıyla bir girdi.'),
    sampleNote: (t) => t('Sample written byte by byte for this project: a 4-slot index with slot 2 empty and three small synthetic files, data/sample.xml, data/notes.txt and data/config.xml (332 bytes).', 'Bu proje için byte byte yazılmış örnek: 2. yuvası boş 4 yuvalı bir dizin ve üç küçük yapay dosya, data/sample.xml, data/notes.txt ve data/config.xml (332 byte).'),
  },
  rws: {
    parser: rws, sample: 'rws/sample.dff', exts: ['dff', 'txd', 'rws'], mime: 'application/octet-stream',
    summary: (t) => t('RenderWare binary stream (.dff models, .txd texture dictionaries): nested chunks, each a little-endian type, a body size that excludes the 12-byte header and a library ID stamp holding the RenderWare version and build; Clump, Frame List, Geometry List, Geometry, Material, Atomic and Texture Dictionary chunks hold further chunks, with a Struct child for their own fields.', 'RenderWare ikili akışı (.dff modelleri, .txd doku sözlükleri): her biri little-endian tür, 12 byte’lık başlığı saymayan gövde boyutu ve RenderWare sürümünü ve derlemesini tutan kütüphane kimliği damgasından oluşan iç içe parçalar; Clump, Frame List, Geometry List, Geometry, Material, Atomic ve Texture Dictionary parçaları başka parçalar tutar, kendi alanları için bir Struct alt parçası taşır.'),
    sampleNote: (t) => t('Sample made byte by byte for this project: a Clump stamped RenderWare 3.6.0.3 with one identity frame, a geometry of 1 triangle and 3 vertices with UVs and one material, and one atomic (464 bytes).', 'Bu proje için byte byte hazırlanmış örnek: RenderWare 3.6.0.3 damgalı, bir birim çerçeve, UV’li ve tek malzemeli 1 üçgen ve 3 köşelik bir geometri ve bir atomic taşıyan Clump (464 byte).'),
  },
};

export const FORMATS: Format[] = KINDS.map((k) => ({ ...k, ...ABOUT[k.key] }));

/** Never throws: a parser that fails midway keeps the fields it found and reports why. `scan` sets how embedded files are searched. */
export function parse(b: Uint8Array, lang: Lang = 'en', scan: CarveOptions = {}): Model {
  const m = fields(FORMATS, b, lang);
  findFiles(m, FORMATS, b, lang, scan);
  return m;
}

/** Parses a file as opened: a zstd-compressed .blend is decompressed first, and `b` is the bytes the fields cover. */
export function parseFile(b: Uint8Array, lang: Lang = 'en'): { m: Model; b: Uint8Array } {
  const file = unwrap(b, lang);
  const m = parse(file.b, lang);
  tell(m, file);
  return { m, b: file.b };
}
