// How each format is told: its key, name, category and matcher, in detection order. The browser gets this file as a
// bundle of its own with only the matchers in it (scripts/build.ts), so naming a file's format does not download the parsers.
import { at, reader } from '../core/bytes';
import { tarMatch, zipEnds } from '../core/listing';
import { machoMatch } from './macho';
import { avifMatch, heicMatch, movMatch } from './mp4';
import { x509Match } from './x509';
import { debMatch } from './deb';
import { arMatch } from './ar';
import { coffMatch } from './coff';
import { svgMatch } from './svg';
import { tgaMatch } from './tga';
import { ddsMatch } from './dds';
import { aacMatch } from './aac';
import { id3End } from './id3';
import { aiffMatch } from './aiff';
import { aviMatch } from './avi';
import { mkvMatch, webmMatch } from './mkv';
import { flvMatch } from './flv';
import { swfMatch } from './swf';
import { sevenZipMatch } from './sevenzip';
import { rarMatch } from './rar';
import { isoMatch } from './iso';
import { apkMatch, docxMatch, pptxMatch, xlsxMatch } from './ooxml';
import { dmgMatch } from './dmg';
import { udfMatch } from './udf';
import { msiMatch } from './msi';
import { objMatch } from './obj';
import { gltfMatch } from './gltf';
import { fbxMatch } from './fbx';
import { blendMatch } from './blend';
import { max3dsMatch } from './max3ds';
import { gr2Match } from './gr2';
import { dicomMatch } from './dicom';
import { tiffMatch } from './tiff';
import { gbrMatch } from './gbr';
import { iccMatch } from './icc';
import { nitfMatch } from './nitf';
import { pcxMatch } from './pcx';
import { dcxMatch } from './dcx';
import { pifMatch } from './pif';
import { timMatch } from './tim';
import { wmfMatch } from './wmf';
import { xwdMatch } from './xwd';
import { dbfMatch } from './dbf';
import { moMatch } from './mo';
import { tsmMatch } from './tsm';
import { wadMatch } from './wad';
import { quakepakMatch } from './quakepak';
import { heapspakMatch } from './heapspak';
import { gtvolMatch } from './gtvol';
import { vppMatch } from './vpp';
import { allegroMatch } from './allegro';
import { md2Match } from './md2';
import { mdlMatch } from './mdl';
import { pudMatch } from './pud';
import { lzmaMatch } from './lzma';
import { nbtMatch } from './nbt';
import { mcaMatch } from './mca';
import { homm2bmpMatch } from './homm2bmp';
import { dune2pakMatch } from './dune2pak';
import { aggMatch } from './agg';
import { fallout1datMatch } from './fallout1dat';
import { fallout2datMatch } from './fallout2dat';
import { ftldatMatch } from './ftldat';
import { rwsMatch } from './rws';
import { ggufMatch } from './gguf';
import { parquetMatch } from './parquet';
import { pcapMatch } from './pcap';
import { psdMatch } from './psd';
import { safetensorsMatch } from './safetensors';
import { stlMatch } from './stl';

export type CategoryKey = 'images' | 'audio' | 'video' | 'archives' | 'executables' | 'documents' | 'databases' | 'security' | 'models' | 'games';

const kind = <K extends string>(key: K, name: string, category: CategoryKey, match: (b: Uint8Array) => boolean) => ({ key, name, category, match });

/** `match` is true when the file looks like the format; it gets the whole file and reads only its first bytes. The first match wins. */
export const KINDS = [
  kind('png', 'PNG', 'images', (b) => at(b, 0, '\x89PNG\r\n\x1a\n')),
  kind('docx', 'DOCX', 'documents', docxMatch),
  kind('xlsx', 'XLSX', 'documents', xlsxMatch),
  kind('pptx', 'PPTX', 'documents', pptxMatch),
  kind('apk', 'APK', 'executables', apkMatch),
  kind('zip', 'ZIP', 'archives', (b) => at(b, 0, 'PK\x03\x04') || at(b, 0, 'PK\x05\x06') || at(b, 4, 'PK\x01\x02')), // the last one: Mozilla puts the directory first, after 4 bytes
  kind('elf', 'ELF', 'executables', (b) => at(b, 0, '\x7fELF')),
  kind('jpeg', 'JPEG', 'images', (b) => at(b, 0, '\xff\xd8\xff')),
  kind('gif', 'GIF', 'images', (b) => at(b, 0, 'GIF8')),
  kind('webp', 'WebP', 'images', (b) => at(b, 0, 'RIFF') && at(b, 8, 'WEBP')),
  kind('bmp', 'BMP', 'images', (b) => at(b, 0, 'BM') && b.length >= 18),
  kind('wav', 'WAV', 'audio', (b) => at(b, 0, 'RIFF') && at(b, 8, 'WAVE')),
  kind('rf64', 'RF64 / BW64', 'audio', (b) => (at(b, 0, 'RF64') || at(b, 0, 'BW64')) && at(b, 8, 'WAVE')),
  kind('aiff', 'AIFF', 'audio', aiffMatch),
  kind('caf', 'CAF', 'audio', (b) => at(b, 0, 'caff\0') && b.length >= 8),
  kind('flac', 'FLAC', 'audio', (b) => at(b, id3End(b), 'fLaC')),
  kind('ogg', 'Ogg', 'audio', (b) => at(b, 0, 'OggS')),
  kind('gzip', 'gzip', 'archives', (b) => at(b, 0, '\x1f\x8b')),
  kind('wasm', 'WebAssembly', 'executables', (b) => at(b, 0, '\0asm')),
  kind('class', 'Java class', 'executables', (b) => at(b, 0, '\xca\xfe\xba\xbe') && b.length >= 8 && ((b[6]! << 8) | b[7]!) >= 45),
  kind('sqlite', 'SQLite', 'databases', (b) => at(b, 0, 'SQLite format 3\0')),
  kind('mo', 'gettext MO', 'databases', moMatch),
  kind('tsm', 'InfluxDB TSM', 'databases', tsmMatch),
  kind('parquet', 'Parquet', 'databases', parquetMatch),
  kind('gguf', 'GGUF', 'databases', ggufMatch),
  kind('pcap', 'PCAP / pcapng', 'databases', pcapMatch),
  kind('pdf', 'PDF', 'documents', (b) => at(b, 0, '%PDF-')),
  kind('pe', 'PE / EXE', 'executables', (b) => at(b, 0, 'MZ')),
  kind('macho', 'Mach-O', 'executables', machoMatch),
  kind('avif', 'AVIF', 'images', avifMatch),
  kind('heic', 'HEIC', 'images', heicMatch), // after AVIF, which lists mif1 too
  kind('mov', 'QuickTime', 'video', movMatch),
  kind('mp4', 'MP4', 'video', (b) => ['ftyp', 'styp', 'moov', 'mdat'].some((s) => at(b, 4, s))),
  kind('tar', 'tar', 'archives', tarMatch),
  // the same four bytes start a 512-byte ICC profile (its size) and a Mac resource fork (data offset 256, then a map offset of 256 + the data length)
  kind('ico', 'ICO', 'images', (b) => (at(b, 0, '\0\0\x01\0') || at(b, 0, '\0\0\x02\0')) && b.length > 6 && b[4]! + b[5]! > 0 && !iccMatch(b) && !(b[2] === 1 && b.length >= 16 && reader(b, false).u32(4) === 256 + reader(b, false).u32(8))),
  kind('aac', 'AAC', 'audio', aacMatch),
  kind('mp3', 'MP3', 'audio', (b) => at(b, 0, 'ID3') || (b.length >= 4 && b[0] === 0xff && b[1] !== 0xfe && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x18) !== 0x08 && (b[1]! & 0x06) !== 0 && b[2]! >> 4 !== 15 && b[2]! >> 4 !== 0 && (b[2]! & 0x0c) !== 0x0c)),
  kind('x509', 'X.509 / PEM', 'security', x509Match),
  kind('deb', 'Debian package', 'executables', debMatch),
  kind('ar', 'ar archive', 'archives', arMatch),
  kind('coff', 'COFF object', 'executables', coffMatch),
  kind('svg', 'SVG', 'images', svgMatch),
  // No magic: a length, then JSON with an object as its first member. Before TGA, whose header check some of these lengths can meet.
  kind('safetensors', 'Safetensors', 'databases', safetensorsMatch),
  kind('tga', 'TGA', 'images', tgaMatch),
  kind('dds', 'DDS', 'images', ddsMatch),
  kind('dicom', 'DICOM', 'images', dicomMatch),
  kind('tiff', 'TIFF', 'images', tiffMatch),
  kind('psd', 'PSD', 'images', psdMatch),
  kind('gbr', 'GIMP brush', 'images', gbrMatch),
  kind('icc', 'ICC profile', 'images', iccMatch),
  kind('nitf', 'NITF', 'images', nitfMatch),
  kind('pcx', 'PCX', 'images', pcxMatch),
  kind('dcx', 'DCX', 'images', dcxMatch),
  kind('pif', 'PIF', 'images', pifMatch),
  kind('tim', 'PSX TIM', 'images', timMatch),
  kind('wmf', 'WMF', 'images', wmfMatch),
  kind('xwd', 'XWD', 'images', xwdMatch),
  kind('avi', 'AVI', 'video', aviMatch),
  kind('mkv', 'Matroska', 'video', mkvMatch),
  kind('webm', 'WebM', 'video', webmMatch),
  kind('flv', 'FLV', 'video', flvMatch),
  kind('swf', 'SWF', 'video', swfMatch),
  kind('sevenzip', '7-Zip', 'archives', sevenZipMatch),
  kind('rar', 'RAR', 'archives', rarMatch),
  kind('iso', 'ISO 9660', 'archives', isoMatch),
  kind('dmg', 'DMG', 'executables', dmgMatch),
  kind('xz', 'XZ', 'archives', (b) => at(b, 0, '\xfd7zXZ\0')), // after DMG: an image with LZMA chunks starts with one
  // After ISO: a bridge disc carries both and is read as ISO 9660; after DMG: a raw disk image may hold a UDF volume.
  kind('udf', 'UDF', 'archives', udfMatch),
  kind('msi', 'MSI', 'executables', msiMatch),
  kind('obj', 'OBJ', 'models', objMatch),
  kind('gltf', 'glTF', 'models', gltfMatch),
  kind('fbx', 'FBX', 'models', fbxMatch),
  kind('blend', 'Blender', 'models', blendMatch),
  kind('max3ds', '3DS', 'models', max3dsMatch),
  kind('gr2', 'Granny 3D', 'models', gr2Match),
  // No magic: 84 + 50 × count is the file size, or the first normals fit their vertices. After the models that have one.
  kind('stl', 'STL', 'models', stlMatch),
  kind('wad', 'Doom WAD', 'games', wadMatch),
  kind('quakepak', 'Quake PAK', 'games', quakepakMatch),
  kind('heapspak', 'Heaps PAK', 'games', heapspakMatch),
  kind('gtvol', 'Gran Turismo VOL', 'games', gtvolMatch),
  kind('vpp', 'Saints Row 2 VPP_PC', 'games', vppMatch),
  kind('allegro', 'Allegro DAT', 'games', allegroMatch),
  kind('md2', 'Quake II MD2', 'games', md2Match),
  kind('mdl', 'Quake MDL', 'games', mdlMatch),
  kind('pud', 'Warcraft II PUD', 'games', pudMatch),
  // No magic: the header must hold what xz accepts. Before NBT, whose test an .lzma file with lc 1, lp 1 and pb 0 (0A) can meet.
  kind('lzma', 'LZMA', 'archives', lzmaMatch),
  kind('nbt', 'Minecraft NBT', 'games', nbtMatch),
  kind('homm2bmp', 'Heroes of Might and Magic BMP', 'games', homm2bmpMatch),
  // Last: DBF has no magic, only a version byte and header lengths, so every magic-based format goes first.
  kind('dbf', 'dBASE DBF', 'databases', dbfMatch),
  kind('mca', 'Minecraft region', 'games', mcaMatch),
  // No magic either: these game archives are told only by their table arithmetic, so they come after every magic-based format.
  kind('dune2pak', 'Dune II PAK', 'games', dune2pakMatch),
  kind('agg', 'Heroes of Might and Magic AGG', 'games', aggMatch),
  kind('fallout1dat', 'Fallout DAT', 'games', fallout1datMatch),
  kind('fallout2dat', 'Fallout 2 DAT', 'games', fallout2datMatch),
  kind('ftldat', 'FTL DAT', 'games', ftldatMatch),
  kind('rws', 'RenderWare binary stream', 'games', rwsMatch),
];
export type FormatKey = (typeof KINDS)[number]['key'];

/** Formats recognised by magic bytes but not parsed yet. */
const GUESSES: [string, string, ((b: Uint8Array) => boolean)?][] = [

  ['\x28\xb5\x2f\xfd', 'Zstandard'],
  ['BZh', 'bzip2'],
  ['wOF2', 'WOFF2'],
  // other data starts 00 01 00 00 too: a font goes on with 1 to 64 tables, and the first one's tag is at 12
  ['\0\x01\0\0', 'TrueType font', (b) => b[4] === 0 && b[5]! >= 1 && b[5]! <= 64 && b.length >= 16 && b.subarray(12, 16).every((c) => c >= 0x20 && c <= 0x7e)],
  ['OTTO', 'OpenType font'],
  ['-----BEGIN PGP ', 'OpenPGP armour'],
];

/** The first of `formats` that matches; the name alone for a file recognised but not parsed, '?' for the rest. */
export function detectIn<F extends { name: string; match: (b: Uint8Array) => boolean }>(formats: F[], b: Uint8Array): { name: string; format: F | null } {
  const format = formats.find((f) => f.match(b));
  if (format) return { name: format.name, format };
  const guess = GUESSES.find(([m, , ok]) => at(b, 0, m) && (!ok || ok(b)))?.[1];
  // nothing claims its start: it may still be a ZIP with other bytes in front, such as a Python zipapp or an executable JAR
  const zip = !guess && formats.find((f) => f.name === 'ZIP');
  if (zip && zipEnds(b)) return { name: zip.name, format: zip };
  return { name: guess ?? '?', format: null };
}
