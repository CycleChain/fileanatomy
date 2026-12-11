import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder, Kind } from '../core/model';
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
    const q = den ? Math.round((R.u32(o) / den) * 1e6) / 1e6 : NaN;
    if (tag === 0x829a) return `${v} (${q} s)`;
    if (tag === 0x829d) return `${v} (f/${q})`;
    if (tag === 0x920a) return `${v} (${q} mm)`;
    if (tag === 0x011a || tag === 0x011b) return `${v} (${q})`;
    return v;
  }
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
      const raw = !ts ? t('unknown type', 'bilinmeyen tür') : ok ? tiffValue(b, R, type === 13 ? 4 : type, count, p) : t('out of bounds', 'sınır dışı');
      const v = ok ? meaning(t, tag, kind === 'gps', raw, R, type, count, p) : raw;
      const tagName = names[tag] ?? t('Tag ', 'Etiket ') + hx(tag);
      add(e, 2, 'hdr', tagName, v, t(`Tag ${hx(tag)} in ${name}.`, `${name} içinde ${hx(tag)} etiketi.`));
      add(e + 2, 2, 'hdr', t('Type', 'Tür'), `${type} · ${tn}`, t('1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL, 7 UNDEFINED, 13 IFD; the size of one value follows from it.', '1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL, 7 UNDEFINED, 13 IFD; tek bir değerin boyutu buradan çıkar.'));
      add(e + 4, 4, 'len', t('Count', 'Adet'), count, t('Number of values of that type, not bytes.', 'Byte değil, o türdeki değer sayısı.'));
      if (inline) add(e + 8, 4, 'dat', t('Value', 'Değer'), v, t('Values that fit in 4 bytes sit here, left-aligned.', '4 byte’a sığan değerler burada, sola yaslı durur.'));
      if (inline && kind === 'tiff' && SUB[tag] && s + R.u32(e + 8) + 2 > len) past();
      else {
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
    // an IFD1 thumbnail in old-style JPEG form
    const jo = arrays[0x0201];
    const jl = arrays[0x0202];
    if (jo && jl && [3, 4].includes(jo[0]) && [3, 4].includes(jl[0])) {
      const q = s + (jo[0] === 3 ? R.u16(jo[2]) : R.u32(jo[2]));
      const z = jl[0] === 3 ? R.u16(jl[2]) : R.u32(jl[2]);
      if (z && q >= s + 8 && q < len) {
        B.group(t(`${name} · thumbnail`, `${name} · küçük resim`));
        add(q, z, 'dat', t('Thumbnail (JPEG)', 'Küçük resim (JPEG)'), by(z), t('An embedded JPEG preview, a complete file of its own.', 'Gömülü JPEG önizleme; kendi başına tam bir dosyadır.'));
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
}
