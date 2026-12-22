import { H2, at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder, Kind } from '../core/model';
import { MAX_STEPS, size } from '../core/model';
import { nums } from './bmp';
import { TAGS, TIFF_TYPES, tiffValue } from './jpeg';

const MAX_IFDS = 64;
const MAX_ENTRIES = 4096;
// shortcut: strips and tiles past this count stay as unreferenced bytes, raise it if real files need more
const MAX_STRIPS = 50_000;
const EXIF = 'Exif\0\0';

/** Baseline and extension TIFF tags, plus Exif tags the JPEG table does not name. */
const MORE: Record<number, string> = {
  0x00fe: 'NewSubfileType', 0x00ff: 'SubfileType', 0x0100: 'ImageWidth', 0x0101: 'ImageLength', 0x0102: 'BitsPerSample', 0x0103: 'Compression',
  0x0106: 'PhotometricInterpretation', 0x0107: 'Threshholding', 0x010a: 'FillOrder', 0x010d: 'DocumentName', 0x0111: 'StripOffsets',
  0x0115: 'SamplesPerPixel', 0x0116: 'RowsPerStrip', 0x0117: 'StripByteCounts', 0x0118: 'MinSampleValue', 0x0119: 'MaxSampleValue',
  0x011c: 'PlanarConfiguration', 0x011d: 'PageName', 0x0129: 'PageNumber', 0x013c: 'HostComputer', 0x013d: 'Predictor', 0x013e: 'WhitePoint',
  0x013f: 'PrimaryChromaticities', 0x0140: 'ColorMap', 0x0142: 'TileWidth', 0x0143: 'TileLength', 0x0144: 'TileOffsets', 0x0145: 'TileByteCounts',
  0x014a: 'SubIFDs', 0x0152: 'ExtraSamples', 0x0153: 'SampleFormat', 0x0211: 'YCbCrCoefficients', 0x0212: 'YCbCrSubSampling', 0x0214: 'ReferenceBlackWhite',
  0x02bc: 'XMP', 0x83bb: 'IPTC-NAA', 0x8773: 'InterColorProfile', 0x8822: 'ExposureProgram', 0x8830: 'SensitivityType', 0x9010: 'OffsetTime',
  0x9101: 'ComponentsConfiguration', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue', 0x9204: 'ExposureBiasValue', 0x9207: 'MeteringMode',
  0x9209: 'Flash', 0xa402: 'ExposureMode', 0xa403: 'WhiteBalance', 0xa405: 'FocalLengthIn35mmFilm', 0xa406: 'SceneCaptureType',
  0xa420: 'ImageUniqueID', 0xa431: 'BodySerialNumber', 0xa433: 'LensMake', 0xa434: 'LensModel',
};
const TIFF_TAGS = { ...TAGS, ...MORE };
const GPS_TAGS: Record<number, string> = {
  0x00: 'GPSVersionID', 0x01: 'GPSLatitudeRef', 0x02: 'GPSLatitude', 0x03: 'GPSLongitudeRef', 0x04: 'GPSLongitude', 0x05: 'GPSAltitudeRef',
  0x06: 'GPSAltitude', 0x07: 'GPSTimeStamp', 0x08: 'GPSSatellites', 0x09: 'GPSStatus', 0x0a: 'GPSMeasureMode', 0x0b: 'GPSDOP', 0x0c: 'GPSSpeedRef',
  0x0d: 'GPSSpeed', 0x10: 'GPSImgDirectionRef', 0x11: 'GPSImgDirection', 0x12: 'GPSMapDatum', 0x1b: 'GPSProcessingMethod', 0x1d: 'GPSDateStamp',
};
const INTEROP_TAGS: Record<number, string> = { 0x01: 'InteroperabilityIndex', 0x02: 'InteroperabilityVersion' };
const SUB: Record<number, [string, 'tiff' | 'gps' | 'interop']> = { 0x8769: ['Exif IFD', 'tiff'], 0x8825: ['GPS IFD', 'gps'], 0xa005: ['Interop IFD', 'interop'] };
const TYPES: Record<number, [string, number]> = { ...TIFF_TYPES, 13: ['IFD', 4] };

const COMPRESSION: Record<number, string> = { 1: 'none', 2: 'CCITT RLE', 3: 'CCITT G3', 4: 'CCITT G4', 5: 'LZW', 6: 'old JPEG', 7: 'JPEG', 8: 'Deflate', 32773: 'PackBits', 32946: 'Deflate', 34925: 'LZMA', 50000: 'Zstandard' };
const PHOTOMETRIC: Record<number, string> = { 0: 'WhiteIsZero', 1: 'BlackIsZero', 2: 'RGB', 3: 'palette', 4: 'transparency mask', 5: 'CMYK', 6: 'YCbCr', 8: 'CIELab' };

/** Adds the meaning or unit to a decoded value, for the tags whose numbers are codes or measures. */
function meaning(t: T, tag: number, gps: boolean, v: string, R: ReturnType<typeof reader>, type: number, count: number, o: number) {
  if (gps || !v) return v;
  const n = Number(v.split(',')[0]);
  const code = (names: Record<number, string>) => (names[n] ? `${n} · ${names[n]}` : v);
  if (type === 5 && count === 1) {
    const den = R.u32(o + 4);
    const q = Math.round((R.u32(o) / den) * 1e6) / 1e6;
    if (!den && [0x829a, 0x829d, 0x920a, 0x011a, 0x011b].includes(tag)) return `${v} (${t('no value', 'değer yok')})`;
    if (tag === 0x829a) return `${v} (${q} s)`;
    if (tag === 0x829d) return `${v} (f/${q})`;
    if (tag === 0x920a) return `${v} (${q} mm)`;
    if (tag === 0x011a || tag === 0x011b) return `${v} (${q})`;
    return v;
  }
  if (!Number.isFinite(n)) return v; // text, or a float with no value: no code or unit fits it
  if (SUB[tag]) return `${hx(n)} · ${SUB[tag][0]}`;
  switch (tag) {
    case 0x0100: case 0x0101: case 0x0142: case 0x0143: case 0xa002: case 0xa003:
      return `${v} px`;
    case 0x0102:
      return `${v} bit`;
    case 0x0116:
      return t(`${v} rows`, `${v} satır`);
    case 0x0103:
      return n === 1 ? t('1 · none', '1 · yok') : code(COMPRESSION);
    case 0x0106:
      return code(PHOTOMETRIC);
    case 0x011c:
      return code({ 1: t('chunky (RGBRGB…)', 'iç içe (RGBRGB…)'), 2: t('planar', 'düzlemsel') });
    case 0x0128:
      return code({ 1: t('none', 'yok'), 2: t('inch', 'inç'), 3: t('centimetre', 'santimetre') });
    case 0x0112:
      return code({ 1: t('top-left (normal)', 'sol üst (normal)'), 3: t('rotated 180°', '180° döndürülmüş'), 6: t('rotate 90° clockwise', 'saat yönünde 90° döndür'), 8: t('rotate 90° counter-clockwise', 'saat yönünün tersine 90° döndür') });
    case 0xa001:
      return code({ 1: 'sRGB', 65535: t('uncalibrated', 'kalibre edilmemiş') });
    case 0x013d:
      return code({ 1: t('none', 'yok'), 2: t('horizontal differencing', 'yatay fark'), 3: t('floating point', 'kayan nokta') });
  }
  return v;
}

/** The byte-order mark, 42 and an IFD offset of at least 8; also a raw Exif blob ("Exif\0\0" + TIFF header). */
export function tiffMatch(b: Uint8Array) {
  const s = at(b, 0, EXIF) ? 6 : 0;
  if (b.length < s + 8) return false;
  const le = at(b, s, 'II*\0');
  if (!le && !at(b, s, 'MM\0*')) return false;
  return reader(b, le).u32(s + 4) >= 8;
}

export function tiff(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const s = at(b, 0, EXIF) ? 6 : 0;
  // every range handed to the Builder, to name the bytes no structure points at
  const spans: [number, number][] = [];
  const add = (o: number, n: number, k: Kind, name: string, val?: unknown, desc?: string) => {
    spans.push([o, n]);
    return B.add(o, n, k, name, val, desc);
  };
  /** Marks the field added last as pointing past the end of the file. */
  const past = () => {
    B.bad(true);
    B.short(len);
  };

  if (s) {
    B.group(t('Exif header', 'Exif başlığı'));
    add(0, 6, 'sig', t('Exif identifier', 'Exif tanımlayıcısı'), 'Exif\\0\\0', t('"Exif" and two zero bytes: the start of a JPEG APP1 Exif payload. Every offset below counts from the byte-order field after it.', '"Exif" ve iki sıfır byte: bir JPEG APP1 Exif yükünün başı. Aşağıdaki tüm ofsetler bundan sonraki byte sırası alanından sayılır.'));
  }
  const le = b[s] !== 0x4d;
  const R = reader(b, le);
  B.group(t('TIFF header', 'TIFF başlığı'));
  add(s, 2, 'hdr', t('Byte order', 'Byte sırası'), le ? 'II · little-endian' : 'MM · big-endian', t('II (Intel) means every number in the file is little-endian, MM (Motorola) big-endian.', 'II (Intel) dosyadaki her sayının little-endian, MM (Motorola) big-endian olduğu anlamına gelir.'));
  add(s + 2, 2, 'sig', t('TIFF magic', 'TIFF imzası'), s + 4 <= len ? R.u16(s + 2) : '', t('Always 42, in the byte order just given: 2A 00 or 00 2A. BigTIFF uses 43.', 'Az önce verilen byte sırasıyla her zaman 42: 2A 00 ya da 00 2A. BigTIFF 43 kullanır.'));
  const queue: [number, string, 'tiff' | 'gps' | 'interop'][] = [];
  if (s + 8 <= len) {
    const first = R.u32(s + 4);
    add(s + 4, 4, 'len', t('IFD0 offset', 'IFD0 ofseti'), hx(first), t('Offset of the first image file directory, counted from the byte-order field.', 'İlk görüntü dosyası dizininin ofseti; byte sırası alanından sayılır.'));
    if (s + first + 2 > len) past();
    queue.push([first, 'IFD0', 'tiff']);
  } else add(s + 4, 4, 'len', t('IFD0 offset', 'IFD0 ofseti'));
  if (len < s + 8) B.short(len);

  const seen = new Set<number>();
  let page = 0;
  for (let k = 0; k < MAX_IFDS && queue.length; k++) {
    const [off, name, kind] = queue.shift()!;
    const o = s + off;
    if (off < 8 || seen.has(off) || o + 2 > len) continue;
    seen.add(off);
    B.group(name);
    const cnt = R.u16(o);
    add(o, 2, 'len', t('Entry count', 'Girdi sayısı'), cnt, t('Number of 12-byte entries in this directory; entries are sorted by tag.', 'Bu dizindeki 12 byte’lık girdi sayısı; girdiler etikete göre sıralıdır.'));
    const n = Math.min(cnt, MAX_ENTRIES, Math.floor((len - o - 2) / 12));
    if (n < cnt && o + 2 + cnt * 12 > len) B.short(len);
    const names = kind === 'gps' ? GPS_TAGS : kind === 'interop' ? INTEROP_TAGS : TIFF_TAGS;
    const arrays: Record<number, [number, number, number]> = {};
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      const tag = R.u16(e);
      const type = R.u16(e + 2);
      const count = R.u32(e + 4);
      const [tn, ts] = TYPES[type] ?? ['?', 0];
      const size = ts * count;
      const inline = size <= 4;
      const p = inline ? e + 8 : s + R.u32(e + 8);
      const ok = ts > 0 && p >= s && p + size <= len;
      const raw = !ts ? t('unknown type', 'bilinmeyen tür') : ok ? tiffValue(t, b, R, type === 13 ? 4 : type, count, p) : t('out of bounds', 'sınır dışı');
      const v = ok ? meaning(t, tag, kind === 'gps', raw, R, type, count, p) : raw;
      const tagName = names[tag] ?? t('Tag ', 'Etiket ') + hx(tag);
      add(e, 2, 'hdr', tagName, v, t(`Tag ${hx(tag)} in ${name}.`, `${name} içinde ${hx(tag)} etiketi.`));
      add(e + 2, 2, 'hdr', t('Type', 'Tür'), `${type} · ${tn}`, t('1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL, 7 UNDEFINED, 13 IFD; the size of one value follows from it.', '1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL, 7 UNDEFINED, 13 IFD; tek bir değerin boyutu buradan çıkar.'));
      add(e + 4, 4, 'len', t('Count', 'Adet'), count, t('Number of values of that type, not bytes.', 'Byte değil, o türdeki değer sayısı.'));
      if (inline) {
        add(e + 8, 4, 'dat', t('Value', 'Değer'), v, t('Values that fit in 4 bytes sit here, left-aligned.', '4 byte’a sığan değerler burada, sola yaslı durur.'));
        if (kind === 'tiff' && SUB[tag] && s + R.u32(e + 8) + 2 > len) past();
      } else {
        add(e + 8, 4, 'len', t('Value offset', 'Değer ofseti'), hx(R.u32(e + 8)), t('The values are larger than 4 bytes, so this points to them, counted from the TIFF header.', 'Değerler 4 byte’tan büyük; bu alan onları gösterir, TIFF başlığından sayılır.'));
        if (ts && p + size > len) past();
        if (ts && p >= s + 8 && p < len) add(p, size, type === 2 ? 'str' : 'dat', tagName + t(' data', ' verisi'), v);
      }
      if (tag === 0x00fe && inline && kind === 'tiff') {
        B.bits([
          { at: 0, name: t('Reduced resolution', 'Düşük çözünürlük'), desc: t('A smaller version of another image in the file, such as a thumbnail.', 'Dosyadaki başka bir görüntünün küçük hâli, örneğin küçük resim.') },
          { at: 1, name: t('Page', 'Sayfa'), desc: t('One page of a multi-page document.', 'Çok sayfalı bir belgenin bir sayfası.') },
          { at: 2, name: t('Transparency mask', 'Saydamlık maskesi'), desc: t('A 1-bit mask for another image in the file.', 'Dosyadaki başka bir görüntü için 1 bitlik maske.') },
        ], le);
      }
      if (kind === 'tiff' && SUB[tag] && (type === 4 || type === 13)) queue.push([R.u32(e + 8), ...SUB[tag]]);
      if (kind === 'tiff' && tag === 0x014a && ok && (type === 4 || type === 13)) for (let j = 0; j < Math.min(count, 16); j++) queue.push([R.u32(p + j * 4), `SubIFD ${j + 1}`, 'tiff']);
      if (kind === 'tiff' && ok) arrays[tag] = [type, count, p];
    }
    const nx = o + 2 + n * 12;
    if (n === cnt && nx + 4 <= len) {
      const next = R.u32(nx);
      add(nx, 4, 'len', t('Next IFD offset', 'Sonraki IFD ofseti'), next ? hx(next) : t('0 · none', '0 · yok'), t('Offset of the next image directory (the next page or a thumbnail); 0 ends the chain.', 'Sonraki görüntü dizininin (sonraki sayfa ya da küçük resim) ofseti; 0 zinciri bitirir.'));
      if (next && s + next + 2 > len) past();
      if (next && /^IFD\d+$/.test(name)) queue.push([next, `IFD${++page}`, 'tiff']);
    } else if (n === cnt) {
      add(nx, 4, 'len', t('Next IFD offset', 'Sonraki IFD ofseti'));
      B.short(len);
    }

    // pixel data: strips or tiles, each an offset and a byte count
    const num = (tag: number, i: number) => {
      const [type, , p] = arrays[tag]!;
      return type === 3 ? R.u16(p + i * 2) : R.u32(p + i * 4);
    };
    const usable = (tag: number) => !!arrays[tag] && [3, 4, 13].includes(arrays[tag][0]);
    for (const [offTag, lenTag, unit] of [[0x0111, 0x0117, t('Strip', 'Şerit')], [0x0144, 0x0145, t('Tile', 'Döşeme')]] as const) {
      if (!usable(offTag) || !usable(lenTag)) continue;
      const m = Math.min(arrays[offTag]![1], arrays[lenTag]![1], MAX_STRIPS);
      B.group(t(`${name} · pixel data`, `${name} · piksel verisi`));
      for (let i = 0; i < m; i++) {
        const q = s + num(offTag, i);
        const z = num(lenTag, i);
        if (z && q + z > len) B.short(len);
        if (z && q >= s + 8 && q < len) add(q, z, 'dat', unit, `#${i} · ${by(z)}`, t('Compressed or raw pixel rows, as the Compression tag says; StripOffsets and StripByteCounts (or the Tile pair) give its place and size.', 'Compression etiketinin dediği gibi sıkıştırılmış ya da ham piksel satırları; yeri ve boyutu StripOffsets ile StripByteCounts’tan (ya da Tile çiftinden) gelir.'));
      }
    }
    // an old-style JPEG: the image of this IFD, or the thumbnail in Exif's IFD1
    const jo = arrays[0x0201];
    const jl = arrays[0x0202];
    if (jo && jl && [3, 4].includes(jo[0]) && [3, 4].includes(jl[0])) {
      const q = s + (jo[0] === 3 ? R.u16(jo[2]) : R.u32(jo[2]));
      const z = jl[0] === 3 ? R.u16(jl[2]) : R.u32(jl[2]);
      if (z && q >= s + 8 && q < len) {
        B.group(`${name} · JPEG`);
        add(q, z, 'dat', t('JPEG stream', 'JPEG akışı'), by(z), t('A complete JPEG: this directory’s image, or in Exif’s IFD1 the thumbnail.', 'Kendi başına tam bir JPEG: bu dizinin görüntüsü, Exif’in IFD1’inde ise küçük resim.'));
        if (q + z > len) B.short(len);
      }
    }
  }

  // bytes nothing points at, resolved the way the Builder drops overlaps: earliest offset wins
  const holes: [number, number][] = [];
  let end = 0;
  for (const [o, n] of spans.filter(([o, n]) => n > 0 && o >= 0 && o < len).sort((x, y) => x[0] - y[0])) {
    if (o < end) continue;
    if (o > end) holes.push([end, o]);
    end = Math.min(o + n, len);
  }
  const zero = (o: number, z: number) => b.subarray(o, z).every((x) => x === 0);
  // one group per hole, so no group spans the IFDs and data between holes
  const holeGroup = () => B.group(t('Padding and unreferenced bytes', 'Dolgu ve başvurulmayan byte’lar'));
  for (const [o, z] of holes) {
    holeGroup();
    if (z - o === 1 && !b[o]) B.add(o, 1, 'dat', t('Padding', 'Dolgu'), '00', t('One zero byte so the next value starts on an even offset, as TIFF asks.', 'TIFF’in istediği gibi sonraki değer çift ofsette başlasın diye bir sıfır byte.'));
    else B.add(o, z - o, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(z - o), t('No offset in any IFD points here: padding or leftovers from the program that wrote the file.', 'Hiçbir IFD’deki ofset buraya işaret etmez: dolgu ya da dosyayı yazan programdan kalanlar.'));
  }
  if (end < len) {
    if (zero(end, len)) {
      holeGroup();
      B.add(end, len - end, 'dat', t('Padding', 'Dolgu'), by(len - end), t('Zero bytes after the last structure.', 'Son yapıdan sonraki sıfır byte’lar.'));
    } else {
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(end, len - end, 'dat', t('Data after the last structure', 'Son yapıdan sonraki veri'), by(len - end), t('Bytes past everything the IFDs point to: appended data that TIFF readers ignore.', 'IFD’lerin işaret ettiği her şeyin ötesindeki byte’lar: TIFF okuyucularının yok saydığı eklenmiş veri.'));
      B.trailing();
    }
  }
  tour(b, B);
}

/** The entries the tour stops at: the image tags a reader needs to find and size the pixels, and the pointers out of the directory. */
const KEY = new Set([0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0111, 0x0116, 0x0117, 0x0142, 0x0143, 0x0144, 0x0145, 0x0201, 0x0202, 0x8769, 0x8825]);
/** Key tags whose values are arrays, read at their offset as a step of their own. */
const ARRAY = new Set([0x0102, 0x0111, 0x0117, 0x0144, 0x0145]);
// directories walked in a summary step: a next-IFD chain that long is a damaged or hostile file
const MAX_CHAIN = 10_000;
type Entry = { e: number; type: number; count: number; p: number };

/** How a reader opens a TIFF: the header, then each directory in the next-IFD chain, its image tags, and its first and last strip or tile. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const num = nums(t);
  /** A count with its English noun, singular for 1 (Turkish nouns stay singular after a number). */
  const many = (n: number, noun: string) => `${num(n)} ${noun}${n === 1 ? '' : 's'}`;
  const s = at(b, 0, EXIF) ? 6 : 0;
  let used = 0;
  const step = (o: number, n: number, say: string) => {
    used++;
    B.step(o, n, say);
  };
  /** An offset from the TIFF header, with its file position when the two differ. */
  const pos = (off: number) => (s ? t(`${hx(off)} (${hx(s + off)} in the file)`, `${hx(off)} (dosyada ${hx(s + off)})`) : hx(off));
  if (s) step(0, 6, t('The file starts with “Exif” and two zero bytes: a JPEG APP1 Exif payload without its JPEG. A TIFF structure follows, and every offset in it counts from 0x6.', 'Dosya “Exif” ve iki sıfır byte ile başlıyor: JPEG’i olmadan bir JPEG APP1 Exif yükü. Ardından bir TIFF yapısı gelir ve içindeki her ofset 0x6 konumundan sayılır.'));
  if (len < s + 8) return step(s < len ? s : 0, len, t(`The TIFF header needs 8 bytes from ${hx(s)}, but the file ends at ${hx(len)}: there is no IFD offset to follow.`, `TIFF başlığı ${hx(s)} konumundan itibaren 8 byte ister, ama dosya ${hx(len)} konumunda bitiyor: izlenecek IFD ofseti yok.`));
  const le = at(b, s, 'II');
  const pair = (o: number) => `${H2[b[o]!]} ${H2[b[o + 1]!]}`;
  if (!le && !at(b, s, 'MM')) return step(s, 2, t(`The byte order at ${hx(s)} is ${pair(s)}, neither II nor MM, so no number after it can be read.`, `${hx(s)} konumundaki byte sırası ${pair(s)}; ne II ne MM, bu yüzden ardından gelen hiçbir sayı okunamaz.`));
  const R = reader(b, le);
  const endian = le ? 'little-endian' : 'big-endian';
  step(s, 2, le ? t('Read the byte order first: II (Intel), so every number in the file is little-endian.', 'Önce byte sırasını oku: II (Intel), yani dosyadaki her sayı little-endian.') : t('Read the byte order first: MM (Motorola), so every number in the file is big-endian.', 'Önce byte sırasını oku: MM (Motorola), yani dosyadaki her sayı big-endian.'));
  const magic = R.u16(s + 2);
  if (magic !== 42) return step(s + 2, 2, magic === 43
    ? t(`The next two bytes, ${pair(s + 2)}, read ${endian} give 43: a BigTIFF, whose directories use 8-byte offsets. This walk reads only classic TIFF, so it stops here.`, `Sonraki iki byte, ${pair(s + 2)}, ${endian} okununca 43 eder: dizinleri 8 byte’lık ofset kullanan bir BigTIFF. Bu okuma yalnızca klasik TIFF’i izler, burada durur.`)
    : t(`The next two bytes, ${pair(s + 2)}, read ${endian} give ${magic}, not 42: this is not a TIFF header, so there is nothing to follow.`, `Sonraki iki byte, ${pair(s + 2)}, ${endian} okununca 42 değil ${magic} eder: bu bir TIFF başlığı değil, izlenecek bir şey yok.`));
  step(s + 2, 2, t(`The next two bytes, ${pair(s + 2)}, read ${endian} give 42: a classic TIFF with 4-byte offsets.`, `Sonraki iki byte, ${pair(s + 2)}, ${endian} okununca 42 eder: 4 byte’lık ofsetli klasik bir TIFF.`));
  const first = R.u32(s + 4);
  const ifd0 = t(`The IFD0 offset at ${hx(s + 4)} is ${pos(first)}`, `${hx(s + 4)} konumundaki IFD0 ofseti ${pos(first)}`);
  if (first < 8) return step(s + 4, 4, ifd0 + t(', inside the 8-byte header: there is no directory to read.', '; 8 byte’lık başlığın içinde: okunacak dizin yok.'));
  if (s + first + 2 > len) return step(s + 4, 4, ifd0 + t(`, but the file ends at ${hx(len)}: IFD0 is missing, and with it every image tag.`, `, ama dosya ${hx(len)} konumunda bitiyor: IFD0 ve onunla birlikte tüm görüntü etiketleri eksik.`));
  step(s + 4, 4, ifd0 + t(': jump there. A directory may sit anywhere in the file, even after the pixels.', ': oraya atla. Bir dizin dosyanın herhangi bir yerinde, piksellerden sonra bile durabilir.'));

  const cname = (n: number) => (n === 1 ? t('none', 'yok') : n === 6 ? t('old JPEG', 'eski JPEG') : COMPRESSION[n] ?? t('unknown', 'bilinmiyor'));
  const pname = (n: number) => (n === 3 ? t('palette', 'palet') : n === 4 ? t('transparency mask', 'saydamlık maskesi') : PHOTOMETRIC[n] ?? t('unknown', 'bilinmiyor'));
  /** Value i of an entry, when it is a SHORT, LONG or IFD inside the file. */
  const get = (x: Entry | undefined, i: number) => {
    if (!x || i >= x.count || ![3, 4, 13].includes(x.type)) return undefined;
    const w = x.type === 3 ? 2 : 4;
    const q = x.p + i * w;
    if (q < 0 || q + w > len) return undefined;
    return w === 2 ? R.u16(q) : R.u32(q);
  };
  const seen = new Set<number>();

  /** One directory's steps, and the offset of the next one to read, if the chain goes on. */
  function ifd(off: number, k: number) {
    const out: [number, number, string][] = [];
    const name = `IFD${k}`;
    const q = s + off;
    const cnt = R.u16(q);
    const n = Math.min(cnt, Math.floor((len - q - 2) / 12));
    const nx = q + 2 + cnt * 12;
    out.push([q, 2, cnt
      ? t(`${name} at ${hx(q)} starts with its entry count, ${num(cnt)}: entries of 12 bytes each (tag, type, count, then the value or an offset to it) run from ${hx(q + 2)} to ${hx(nx)}.`, `${hx(q)} konumundaki ${name} girdi sayısıyla başlar: ${num(cnt)}. Her biri 12 byte’lık girdiler (etiket, tür, adet, sonra değer ya da değerin ofseti) ${hx(q + 2)} ile ${hx(nx)} arasında durur.`)
        + (n < cnt ? t(` But the file ends at ${hx(len)}: only ${num(n)} whole entr${n === 1 ? 'y is' : 'ies are'} here.`, ` Ama dosya ${hx(len)} konumunda bitiyor: yalnızca ${num(n)} tam girdi var.`) : '')
      : t(`${name} at ${hx(q)} starts with its entry count: 0, so the directory is empty.`, `${hx(q)} konumundaki ${name} girdi sayısıyla başlar: 0, yani dizin boş.`)]);

    const info: Record<number, Entry> = {};
    // PlanarConfiguration comes after RowsPerStrip, but decides what the strip count counts
    let planar1: number | undefined;
    for (let i = 0; i < n && planar1 === undefined; i++) if (R.u16(q + 2 + i * 12) === 0x011c) planar1 = get({ e: 0, type: R.u16(q + 4 + i * 12), count: R.u32(q + 6 + i * 12), p: q + 10 + i * 12 }, 0) ?? 0;
    for (let i = 0; i < n; i++) {
      const e = q + 2 + i * 12;
      const tag = R.u16(e);
      if (info[tag] || (!KEY.has(tag) && tag !== 0x0115 && tag !== 0x011c)) continue;
      const type = R.u16(e + 2);
      const count = R.u32(e + 4);
      const [tn, ts] = TYPES[type] ?? ['?', 0];
      const sz = ts * count;
      const raw = R.u32(e + 8);
      const x: Entry = { e, type, count, p: sz <= 4 ? e + 8 : s + raw };
      info[tag] = x;
      if (!KEY.has(tag)) continue;
      const v = Array.from({ length: Math.min(count, 4) }, (_, j) => get(x, j));
      const v0 = v[0];
      let what = '';
      const odd = v0 === undefined || v.includes(undefined);
      if (odd) what = !count ? t('. The count is 0, so there is no value.', '. Adet 0, yani değer yok.') : ts && x.p + sz <= len ? t('. The values are not SHORT or LONG, so they are not read here.', '. Değerler SHORT ya da LONG değil; burada okunmaz.') : '';
      else {
        const list = v.map((x) => (ARRAY.has(tag) && tag !== 0x0102 && tag !== 0x0117 && tag !== 0x0145 ? pos(x!) : x)).join(', ') + (count > 4 ? ', …' : '');
        const w = get(info[0x0100], 0);
        const h = get(info[0x0101], 0);
        switch (tag) {
          case 0x0100: what = t(`: the image is ${many(v0, 'pixel')} wide.`, `: görüntü ${num(v0)} piksel genişliğinde.`); break;
          case 0x0101: what = t(`: the image is ${many(v0, 'row')} tall.`, `: görüntü ${num(v0)} satır yüksekliğinde.`); break;
          case 0x0102: {
            const all = count <= 16 ? Array.from({ length: count }, (_, j) => get(x, j)) : [];
            const sum = all.length && !all.includes(undefined) ? all.reduce((a, c) => a! + c!, 0)! : 0;
            what = t(`: ${count === 1 ? many(v0, 'bit') : `${list} bits`} per sample`, `: örnek başına ${list} bit`) + (count > 1 && sum ? t(`, so ${many(sum, 'bit')} per pixel.`, `, yani piksel başına ${num(sum)} bit.`) : '.');
            break;
          }
          case 0x0103: what = `: ${v0}, ${cname(v0)}.`; break;
          case 0x0106: what = `: ${v0}, ${pname(v0)}.`; break;
          case 0x0111: case 0x0144: {
            const unit = tag === 0x0111 ? t('strip', 'şerit') : t('tile', 'döşeme');
            what = count === 1 ? t(`: the only ${unit} starts at ${pos(v0)}.`, `: tek ${unit} ${pos(v0)} konumunda başlar.`) : t(`: ${num(count)} ${unit}s, starting at ${list}.`, `: ${num(count)} ${unit}; başlangıçları ${list}.`);
            break;
          }
          case 0x0116: {
            const k = Math.floor((h! + v0 - 1) / v0);
            what = t(`: ${many(v0, 'row')} per strip`, `: şerit başına ${num(v0)} satır`) + (h && v0 ? t(`, so floor((${num(h)} + ${num(v0)} − 1) / ${num(v0)}) = ${many(k, 'strip')}`, `; yani floor((${num(h)} + ${num(v0)} − 1) / ${num(v0)}) = ${num(k)} şerit`) + (planar1 === 2 ? t(' for each sample plane.', ', her örnek düzlemi için.') : '.') : '.');
            break;
          }
          case 0x0117: case 0x0145: what = count === 1 ? t(`: it is ${size(t, v0)} long.`, `: ${size(t, v0)} uzunluğunda.`) : t(`: ${num(count)} byte counts, ${list}.`, `: ${num(count)} byte sayısı: ${list}.`); break;
          case 0x0142: what = t(`: tiles are ${many(v0, 'pixel')} wide`, `: döşemeler ${num(v0)} piksel genişliğinde`) + (w && v0 ? t(`, so ceil(${num(w)} / ${num(v0)}) = ${num(Math.ceil(w / v0))} across.`, `; yani yan yana ceil(${num(w)} / ${num(v0)}) = ${num(Math.ceil(w / v0))} döşeme.`) : '.'); break;
          case 0x0143: what = t(`: tiles are ${many(v0, 'row')} tall`, `: döşemeler ${num(v0)} satır yüksekliğinde`) + (h && v0 ? t(`, so ceil(${num(h)} / ${num(v0)}) = ${num(Math.ceil(h / v0))} down.`, `; yani alt alta ceil(${num(h)} / ${num(v0)}) = ${num(Math.ceil(h / v0))} döşeme.`) : '.'); break;
          case 0x0201: what = t(`: a JPEG stream starts at ${pos(v0)}: this directory’s image, or in Exif’s IFD1 the thumbnail.`, `: bir JPEG akışı ${pos(v0)} konumunda başlar: bu dizinin görüntüsü, Exif’in IFD1’inde ise küçük resim.`); break;
          case 0x0202: what = t(`: the JPEG stream is ${size(t, v0)} long.`, `: JPEG akışı ${size(t, v0)} uzunluğunda.`); break;
          default: {
            const sub = tag === 0x8769 ? 'Exif' : 'GPS';
            const there = v0 >= 8 && s + v0 + 2 <= len;
            const c = there ? R.u16(s + v0) : 0;
            what = t(`: the ${sub} IFD is at ${pos(v0)}`, `: ${sub} IFD’si ${pos(v0)} konumunda`)
              + (there ? t(`, with ${num(c)} entr${c === 1 ? 'y' : 'ies'}`, `, ${num(c)} girdili`) : v0 < 8 ? t(', inside the 8-byte header, so there is no such directory', '; 8 byte’lık başlığın içinde, yani böyle bir dizin yok') : t(', outside the file', ', dosyanın dışında'))
              + t('. It holds metadata, not pixels, so drawing the image does not need it.', '. Piksel değil üst veri tutar; görüntüyü çizmek için gerekmez.');
          }
        }
      }
      const head = t(`Entry ${num(i + 1)} at ${hx(e)}: tag ${hx(tag)} ${TIFF_TAGS[tag]}, type ${type} ${tn}, count ${num(count)}. `, `${hx(e)} konumundaki ${num(i + 1)}. girdi: ${hx(tag)} etiketi ${TIFF_TAGS[tag]}, tür ${type} ${tn}, adet ${num(count)}. `);
      if (!ts) {
        out.push([e, 12, head + t(`This walk does not know type ${type}, so the size of the values, and where they are, is unknown.`, `Bu okuma ${type} türünü tanımaz; değerlerin boyutu ve yeri bilinmez.`)]);
        continue;
      }
      const sum = `${num(count)} × ${ts} = ${size(t, sz)}`;
      if (sz <= 4) {
        out.push([e, 12, head + t(`${sum} fit${sz === 1 ? 's' : ''} in the 4-byte value field, so the value is inline`, `${sum}, 4 byte’lık değer alanına sığar; değer doğrudan alanın içinde`) + (what || '.')]);
        continue;
      }
      const at0 = head + t(`${sum} do not fit in 4, so the field holds an offset: ${pos(raw)}`, `${sum}, 4 byte’a sığmaz; alan bir ofset tutar: ${pos(raw)}`);
      if (x.p + sz > len) out.push([e, 12, at0 + t(`, but the file ends at ${hx(len)}: the values are not all here.`, `, ama dosya ${hx(len)} konumunda bitiyor: değerlerin hepsi burada değil.`)]);
      else if (odd) out.push([e, 12, at0 + (what || '.')]);
      else if (!ARRAY.has(tag)) out.push([e, 12, at0 + (what ? t('; there', '; orada') + what : '.')]);
      else {
        out.push([e, 12, at0 + '.']);
        out.push([x.p, sz, t(`Read the ${num(count)} ${tn} values of ${TIFF_TAGS[tag]} at ${hx(x.p)}`, `${hx(x.p)} konumundaki ${num(count)} ${tn} ${TIFF_TAGS[tag]} değerini oku`) + (what || '.')]);
      }
    }

    // the pixels: strips, else tiles, else a JPEG stream
    const w = get(info[0x0100], 0);
    const h = get(info[0x0101], 0);
    const comp = info[0x0103] ? get(info[0x0103], 0) : 1;
    const planar = get(info[0x011c], 0);
    const spp = info[0x0115] ? get(info[0x0115], 0) : 1;
    const photo = get(info[0x0106], 0);
    const bpsN = info[0x0102]?.count ?? 0;
    const bps = bpsN && bpsN <= 16 ? Array.from({ length: bpsN }, (_, j) => get(info[0x0102], j)) : [];
    // one BitsPerSample value per sample, as the spec asks; otherwise readers disagree on the row size
    const bits = bps.length && bps.length === spp && !bps.includes(undefined) ? bps.reduce((a, c) => a! + c!, 0)! : 0;
    const strips = !!info[0x0111];
    const [oTag, cTag] = strips ? [0x0111, 0x0117] : [0x0144, 0x0145];
    const offs = info[oTag];
    const cnts = info[cTag];
    const oName = TIFF_TAGS[oTag];
    const cName = TIFF_TAGS[cTag];
    if (offs) {
      const m = offs.count;
      const rps = strips ? (info[0x0116] ? get(info[0x0116], 0) : 0xffffffff) : undefined;
      const tw = get(info[0x0142], 0);
      const th = get(info[0x0143], 0);
      /** Which rows strip i holds, when the strips are one plane and the sizes are known. */
      const rows = (i: number) => {
        if (!strips || planar === 2 || !h || !rps) return null;
        const a = i * rps;
        return a < h ? [a, Math.min(h, a + rps) - 1] as const : null;
      };
      const piece = (i: number, first: boolean) => {
        const o = get(offs, i);
        const z = get(cnts, i);
        if (o === undefined) return null;
        const p = s + o;
        const el = offs.p + i * (offs.type === 3 ? 2 : 4);
        if (p >= len) return [el, offs.type === 3 ? 2 : 4, t(`${oName}[${i}] is ${pos(o)}, past the end of the file at ${hx(len)}: those pixels are missing.`, `${oName}[${i}] ${pos(o)}; dosyanın ${hx(len)} konumundaki sonunun ötesinde: o pikseller eksik.`)] as [number, number, string];
        const r = rows(i);
        let say = (first
          ? t(`Follow ${oName}[0] to ${hx(p)} for the first ${strips ? 'strip' : 'tile'}`, `İlk ${strips ? 'şerit' : 'döşeme'} için ${oName}[0] ile ${hx(p)} konumuna git`)
          : t(`Read the other ${strips ? 'strips' : 'tiles'} the same way, up to the last, ${oName}[${i}], at ${hx(p)}`, `Diğer ${strips ? 'şeritleri' : 'döşemeleri'} aynı şekilde oku; sonuncusu, ${oName}[${i}], ${hx(p)} konumunda`))
          + (z === undefined ? t(`; with no ${cName} value its length is unknown`, `; ${cName} değeri olmadığından uzunluğu bilinmiyor`) : t(`: ${size(t, z)} by ${cName}[${i}]`, `: ${cName}[${i}] değerine göre ${size(t, z)}`))
          + (r ? (r[0] === r[1] ? t(`, holding row ${num(r[0])} of the image.`, `; görüntünün ${num(r[0])}. satırını tutar.`) : t(`, holding rows ${num(r[0])} to ${num(r[1])} of the image.`, `; görüntünün ${num(r[0])}. ile ${num(r[1])}. satırlarını tutar.`))
            : first && !strips && tw && th ? t(`, the top-left tile of ${num(tw)} × ${num(th)} pixels.`, `; sol üstteki ${num(tw)} × ${num(th)} piksellik döşeme.`) : '.');
        // YCbCr rows are subsampled (2 × 2 by default), so the plain row size does not apply
        if (r && comp === 1 && w && bits && planar !== 2 && photo !== 6 && z !== undefined) {
          const rb = Math.ceil((w * bits) / 8);
          const want = (r[1] - r[0] + 1) * rb;
          say += t(` Uncompressed, so ${many(r[1] - r[0] + 1, 'row')} × ceil(${num(w)} × ${num(bits)} / 8) = ${size(t, want)}`, ` Sıkıştırmasız olduğundan ${num(r[1] - r[0] + 1)} satır × ceil(${num(w)} × ${num(bits)} / 8) = ${num(want)} byte olmalı`) + (want === z ? t(', which matches.', '; değer tutuyor.') : t(`, but the count is ${num(z)}.`, `, ama değer ${num(z)}.`));
        } else if (first && comp !== undefined && comp !== 1) say += t(` Compression ${comp} (${cname(comp)}): decompress it to get the pixels.`, ` Compression ${comp} (${cname(comp)}): pikselleri almak için bu veriyi aç.`);
        if (z !== undefined && p + z > len) say += t(` The file ends at ${hx(len)}, inside it.`, ` Dosya bunun içinde, ${hx(len)} konumunda bitiyor.`);
        return [p, z || 1, say] as [number, number, string];
      };
      const a = piece(0, true);
      if (a) out.push(a);
      const z = m > 1 ? piece(m - 1, false) : null;
      if (z) out.push(z);
    } else {
      const jo = get(info[0x0201], 0);
      const jl = get(info[0x0202], 0);
      if (jo !== undefined && jl !== undefined && s + jo < len) out.push([s + jo, jl || 1, t(`Follow JPEGInterchangeFormat to ${hx(s + jo)}: a complete JPEG of ${size(t, jl)}, read as one.`, `JPEGInterchangeFormat ile ${hx(s + jo)} konumuna git: ${size(t, jl)} tutan, kendi başına tam bir JPEG.`) + (s + jo + jl > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya bunun içinde, ${hx(len)} konumunda bitiyor.`) : '')]);
      else if (n === cnt) out.push([q, 2, t(`${name} has no StripOffsets, TileOffsets or JPEGInterchangeFormat entry: it points at no image data.`, `${name} içinde StripOffsets, TileOffsets ya da JPEGInterchangeFormat girdisi yok: hiçbir görüntü verisini göstermiyor.`)]);
    }

    // the next-IFD offset ends the directory and links the chain
    if (nx + 4 > len) {
      out.push([Math.min(nx, len - 1), 4, t(`The next-IFD offset should follow the ${num(cnt)} entr${cnt === 1 ? 'y' : 'ies'} at ${hx(nx)}, but the file ends at ${hx(len)}: the chain stops here.`, `Sonraki IFD ofseti ${num(cnt)} girdiden sonra, ${hx(nx)} konumunda olmalı, ama dosya ${hx(len)} konumunda bitiyor: zincir burada kopuyor.`)]);
      return { out, next: null };
    }
    const next = R.u32(nx);
    const lead = t(`After the last entry, the 4 bytes at ${hx(nx)} are the next-IFD offset: `, `Son girdiden sonra ${hx(nx)} konumundaki 4 byte sonraki IFD ofsetidir: `);
    let say: string;
    let go: number | null = null;
    if (!next) say = t(`0, so ${name} ends the chain.`, `0, yani zincir ${name} ile biter.`);
    else if (next < 8) say = t(`${pos(next)}, inside the 8-byte header, so no directory follows.`, `${pos(next)}; 8 byte’lık başlığın içinde, yani ardından dizin gelmez.`);
    else if (s + next + 2 > len) say = t(`${pos(next)}, but the file ends at ${hx(len)}: the next directory is missing.`, `${pos(next)}, ama dosya ${hx(len)} konumunda bitiyor: sonraki dizin eksik.`);
    else if (next === off || seen.has(next)) say = t(`${pos(next)}, a directory already read: following it would loop, so the chain stops here.`, `${pos(next)}; zaten okunmuş bir dizin. Onu izlemek döngüye girer, zincir burada durur.`);
    else {
      say = t(`${pos(next)}, so another directory follows: jump there for IFD${k + 1}, the next page or a thumbnail.`, `${pos(next)}; ardından başka bir dizin geliyor: IFD${k + 1} için oraya atla, bir sonraki sayfa ya da küçük resim.`);
      go = next;
    }
    out.push([nx, 4, lead + say]);
    return { out, next: go };
  }

  /** The rest of the chain from IFDk as one step, ending on the last directory read. */
  function summary(off: number, k: number) {
    const local = new Set(seen);
    let o = off;
    let c = 0;
    for (;;) {
      const q = s + o;
      local.add(o);
      c++;
      const cnt = R.u16(q);
      const nx = q + 2 + cnt * 12;
      const walk = t(`Follow the next-IFD offsets the same way through ${num(c)} more director${c === 1 ? 'y' : 'ies'}, ${c === 1 ? `IFD${k}` : `IFD${k} to IFD${k + c - 1}`}; each is an entry count, its entries and a next-IFD offset. `, `Sonraki IFD ofsetlerini aynı şekilde izleyerek ${num(c)} dizin daha oku, ${c === 1 ? `IFD${k}` : `IFD${k} ile IFD${k + c - 1} arası`}; her biri girdi sayısı, girdileri ve sonraki IFD ofsetinden oluşur. `);
      if (nx + 4 > len) return step(Math.min(q, len - 1), 2, walk + t(`The last, at ${hx(q)}, is cut off by the end of the file at ${hx(len)}.`, `Sonuncusu, ${hx(q)} konumunda, ${hx(len)} konumundaki dosya sonunda kesiliyor.`));
      const next = R.u32(nx);
      const last = t(`The last, at ${hx(q)}, has its next-IFD offset at ${hx(nx)}: `, `Sonuncusu ${hx(q)} konumunda; sonraki IFD ofseti ${hx(nx)} konumunda: `);
      if (!next) return step(nx, 4, walk + last + t('0, the end of the chain.', '0, zincirin sonu.'));
      if (next < 8 || s + next + 2 > len) return step(nx, 4, walk + last + t(`${pos(next)}, which points at no directory inside the file.`, `${pos(next)}; dosyanın içinde bir dizini göstermiyor.`));
      if (local.has(next)) return step(nx, 4, walk + last + t(`${pos(next)}, a directory already read, so the chain loops and stops here.`, `${pos(next)}; zaten okunmuş bir dizin, zincir döngüye girer ve burada durur.`));
      if (c >= MAX_CHAIN) return step(nx, 4, walk + last + t(`${pos(next)}; the walk stops after ${num(MAX_CHAIN)} directories.`, `${pos(next)}; okuma ${num(MAX_CHAIN)} dizinden sonra durur.`));
      o = next;
    }
  }

  let off: number | null = first;
  for (let k = 0; off !== null; k++) {
    const { out, next } = ifd(off, k);
    if (k && used + out.length + (next === null ? 0 : 1) > MAX_STEPS) return summary(off, k);
    for (const [o, n, say] of out) step(o, n, say);
    seen.add(off);
    off = next;
  }
}
