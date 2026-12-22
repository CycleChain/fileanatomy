import { at as is, by, float, H2, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Builder } from '../core/model';

const MAX_SEGMENTS = 100_000;
const MAX_SCAN_STEPS = 1 << 26;
const MAX_TABLES = 64;
const MAX_IFDS = 16;
const MAX_IFD_ENTRIES = 1000;

const SOF: Record<number, [string, string]> = {
  0xc0: ['baseline DCT', 'temel (baseline) DCT'],
  0xc1: ['extended sequential DCT', 'genişletilmiş sıralı DCT'],
  0xc2: ['progressive DCT', 'aşamalı (progressive) DCT'],
  0xc3: ['lossless', 'kayıpsız'],
  0xc5: ['differential sequential DCT', 'diferansiyel sıralı DCT'],
  0xc6: ['differential progressive DCT', 'diferansiyel aşamalı DCT'],
  0xc7: ['differential lossless', 'diferansiyel kayıpsız'],
  0xc9: ['extended sequential DCT, arithmetic', 'genişletilmiş sıralı DCT, aritmetik'],
  0xca: ['progressive DCT, arithmetic', 'aşamalı DCT, aritmetik'],
  0xcb: ['lossless, arithmetic', 'kayıpsız, aritmetik'],
  0xcd: ['differential sequential DCT, arithmetic', 'diferansiyel sıralı DCT, aritmetik'],
  0xce: ['differential progressive DCT, arithmetic', 'diferansiyel aşamalı DCT, aritmetik'],
  0xcf: ['differential lossless, arithmetic', 'diferansiyel kayıpsız, aritmetik'],
};

/** Differential lossless frames: they code differences from a reference frame and make no prediction (T.81 table H.1 and annex J). */
const DIFF_LOSSLESS = new Set([0xc7, 0xcf]);

const markerName = (m: number) =>
  SOF[m]
    ? 'SOF' + (m - 0xc0)
    : m >= 0xd0 && m <= 0xd7
      ? 'RST' + (m - 0xd0)
      : m >= 0xe0 && m <= 0xef
        ? 'APP' + (m - 0xe0)
        : m >= 0xf0 && m <= 0xfd
          ? 'JPG' + (m - 0xf0)
          : ({ 0x01: 'TEM', 0xc4: 'DHT', 0xc8: 'JPG', 0xcc: 'DAC', 0xd8: 'SOI', 0xd9: 'EOI', 0xda: 'SOS', 0xdb: 'DQT', 0xdc: 'DNL', 0xdd: 'DRI', 0xde: 'DHP', 0xdf: 'EXP', 0xfe: 'COM' } as Record<number, string>)[m] ?? 'RES';

const markerDesc = (m: number, t: T) => {
  if (SOF[m]) return t(`Start of frame: ${SOF[m][0]}. Gives image size, precision and the colour components.`, `Çerçeve başlangıcı: ${SOF[m][1]}. Görüntü boyutunu, hassasiyeti ve renk bileşenlerini verir.`);
  if (m >= 0xd0 && m <= 0xd7) return t('Restart marker: resets the DC predictors inside a scan.', 'Yeniden başlatma işaretçisi: tarama içinde DC tahmincilerini sıfırlar.');
  if (m >= 0xe0 && m <= 0xef) return t('Application segment: metadata for a given application (JFIF, Exif, ICC, Adobe…).', 'Uygulama segmenti: belirli bir uygulamaya ait meta veri (JFIF, Exif, ICC, Adobe…).');
  return (
    {
      0xd8: t('Start of image. Every JPEG starts with FF D8.', 'Görüntü başlangıcı. Her JPEG FF D8 ile başlar.'),
      0xd9: t('End of image. Decoders stop here.', 'Görüntü sonu. Çözücüler burada durur.'),
      0xc4: t('Define Huffman tables used by the entropy coder.', 'Entropi kodlayıcının kullandığı Huffman tablolarını tanımlar.'),
      0xda: t('Start of scan. Entropy-coded image data follows the header.', 'Tarama başlangıcı. Başlığın ardından entropi kodlu görüntü verisi gelir.'),
      0xdb: t('Define quantization tables used to scale DCT coefficients.', 'DCT katsayılarını ölçekleyen niceleme tablolarını tanımlar.'),
      0xdd: t('Define restart interval: MCUs between RST markers.', 'Yeniden başlatma aralığı: RST işaretçileri arasındaki MCU sayısı.'),
      0xfe: t('Comment: free text.', 'Yorum: serbest metin.'),
    }[m] ?? t('A marker this site does not decode further.', 'Bu sitenin ayrıntılı çözmediği bir işaretçi.')
  );
};

export const TIFF_TYPES: Record<number, [string, number]> = { 1: ['BYTE', 1], 2: ['ASCII', 1], 3: ['SHORT', 2], 4: ['LONG', 4], 5: ['RATIONAL', 8], 6: ['SBYTE', 1], 7: ['UNDEFINED', 1], 8: ['SSHORT', 2], 9: ['SLONG', 4], 10: ['SRATIONAL', 8], 11: ['FLOAT', 4], 12: ['DOUBLE', 8] };
export const TAGS: Record<number, string> = {
  0x010e: 'ImageDescription', 0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x011a: 'XResolution', 0x011b: 'YResolution', 0x0128: 'ResolutionUnit',
  0x0131: 'Software', 0x0132: 'DateTime', 0x013b: 'Artist', 0x0201: 'JPEGInterchangeFormat', 0x0202: 'JPEGInterchangeFormatLength', 0x0213: 'YCbCrPositioning',
  0x8298: 'Copyright', 0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8769: 'ExifIFDPointer', 0x8825: 'GPSInfoIFDPointer', 0x8827: 'ISOSpeedRatings', 0x8830: 'SensitivityType',
  0x9000: 'ExifVersion', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized', 0x9010: 'OffsetTime', 0x9011: 'OffsetTimeOriginal', 0x9012: 'OffsetTimeDigitized',
  0x9203: 'BrightnessValue', 0x9206: 'SubjectDistance', 0x9207: 'MeteringMode', 0x9208: 'LightSource', 0x920a: 'FocalLength', 0x927c: 'MakerNote', 0x9286: 'UserComment',
  0x9290: 'SubSecTime', 0x9291: 'SubSecTimeOriginal', 0x9292: 'SubSecTimeDigitized',
  0x9400: 'Temperature', 0x9401: 'Humidity', 0x9402: 'Pressure', 0x9403: 'WaterDepth', 0x9404: 'Acceleration', 0x9405: 'CameraElevationAngle',
  0xa000: 'FlashpixVersion', 0xa001: 'ColorSpace', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa005: 'InteroperabilityIFDPointer',
  0xa404: 'DigitalZoomRatio', 0xa405: 'FocalLengthIn35mmFilm', 0xa40c: 'SubjectDistanceRange', 0xa432: 'LensSpecification',
};
const POINTERS: Record<number, string> = { 0x8769: 'Exif IFD', 0x8825: 'GPS IFD', 0xa005: 'Interop IFD' };

/** Decodes the first few values of a TIFF entry; o..o+size is already bounds-checked. */
export function tiffValue(t: T, b: Uint8Array, R: Reader, type: number, count: number, o: number) {
  if (type === 2) {
    // Exif says 7-bit ASCII, but common writers put UTF-8 here; other bytes are shown as Latin-1
    let s: string;
    try {
      // stream: a character cut by the 160-byte limit is left out instead of being an error
      s = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(o, o + Math.min(count, 160)), { stream: count > 160 });
    } catch {
      s = R.str(o, Math.min(count, 160));
    }
    return s.replace(/\0+$/, '');
  }
  const n = Math.min(count, 8);
  if (type === 7) {
    const s = R.str(o, n);
    return /^[\x20-\x7e]+$/.test(s) ? s : Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ') + (count > n ? ' …' : '');
  }
  const a: string[] = [];
  for (let i = 0; i < n; i++) {
    if (type === 1) a.push(String(b[o + i]));
    else if (type === 6) a.push(String((b[o + i]! << 24) >> 24));
    else if (type === 3) a.push(String(R.u16(o + i * 2)));
    else if (type === 8) a.push(String((R.u16(o + i * 2) << 16) >> 16));
    else if (type === 4) a.push(String(R.u32(o + i * 4)));
    else if (type === 9) a.push(String(R.u32(o + i * 4) | 0));
    else if (type === 5) a.push(R.u32(o + i * 8) + '/' + R.u32(o + i * 8 + 4));
    else if (type === 10) a.push((R.u32(o + i * 8) | 0) + '/' + (R.u32(o + i * 8 + 4) | 0));
    else if (type === 11) a.push(float(t, new Float32Array(Uint32Array.of(R.u32(o + i * 4)).buffer)[0]!));
    else if (type === 12) a.push(float(t, new Float64Array(BigUint64Array.of(R.big(o + i * 8)).buffer)[0]!));
    else return '';
  }
  return a.join(', ') + (count > n ? ' …' : '');
}

/** Text tags where the Exif standard reads a blank value, or a date of blanks and colons, as unknown. */
const BLANK = new Set([0x010f, 0x0110, 0x0131, 0x0132, 0x013b, 0x8298, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292]);
/** Number tags whose 0 the Exif standard names unknown. */
const ZERO = new Set([0x8830, 0x9207, 0x9208, 0xa405, 0xa40c]);

/** Adds the meaning of a value the Exif standard (CIPA DC-008-2016, section 4.6) sets apart from the measured ones to the shown value `v`; o..o+size is already bounds-checked. */
export function special(t: T, R: Reader, tag: number, type: number, count: number, o: number, v: string) {
  const unknown = t('unknown', 'bilinmiyor');
  if (type === 2) return BLANK.has(tag) && /^[ :]*$/.test(v) ? `"${v}" (${unknown})` : v;
  if (!count) return v;
  let say = '';
  if (type === 3) {
    const n = R.u16(o);
    if (!n && ZERO.has(tag)) say = unknown;
    else if (n === 0xffff && tag === 0x8827) say = t('65535 or more', '65535 ya da üstü');
  } else if (type === 5 || type === 10) {
    const [num, den] = [R.u32(o), R.u32(o + 4)];
    const all = 0xffffffff;
    if (tag === 0x9203 && num === all) say = unknown;
    else if (tag === 0x9206 && num === all) say = t('infinity', 'sonsuz');
    else if (tag === 0x9206 && !num) say = unknown;
    else if (tag >= 0x9400 && tag <= 0x9405 && den === all) say = unknown;
    else if (tag === 0xa404 && !num) say = t('digital zoom not used', 'dijital yakınlaştırma kullanılmadı');
    // values 3 and 4 are the smallest F numbers at the shortest and at the longest focal length
    else if (tag === 0xa432 && count === 4 && [16, 24].some((k) => !R.u32(o + k) && !R.u32(o + k + 4))) say = t('0/0: F number unknown', '0/0: f değeri bilinmiyor');
  }
  return say ? `${v} (${say})` : v;
}

/** Exif: a TIFF structure starting at s, bounded by the end of the APP1 segment z. */
function exif(b: Uint8Array, B: Builder, s: number, z: number) {
  const { t } = B;
  if (s + 8 > z) return;
  const bo = String.fromCharCode(b[s]!, b[s + 1]!);
  if (bo !== 'II' && bo !== 'MM') return;
  const R = reader(b, bo === 'II');
  B.add(s, 2, 'hdr', t('Byte order', 'Byte sırası'), bo === 'II' ? 'II · little-endian' : 'MM · big-endian', t('TIFF byte order for every number below: II is Intel, MM is Motorola.', 'Aşağıdaki tüm sayıların TIFF byte sırası: II Intel, MM Motorola demektir.'));
  B.add(s + 2, 2, 'sig', t('TIFF magic', 'TIFF imzası'), R.u16(s + 2), t('Always 42 in a valid TIFF header.', 'Geçerli bir TIFF başlığında her zaman 42’dir.'));
  B.add(s + 4, 4, 'len', t('IFD0 offset', 'IFD0 ofseti'), hx(R.u32(s + 4)), t('Offset of the first image file directory, from the byte-order field.', 'İlk görüntü dosya dizininin ofseti; byte sırası alanından itibaren.'));
  const queue: [number, string][] = [[R.u32(s + 4), 'IFD0']];
  const seen = new Set<number>();
  let thumbOff = 0;
  let thumbLen = 0;
  for (let k = 0; k < MAX_IFDS && queue.length; k++) {
    const [off, name] = queue.shift()!;
    const o = s + off;
    if (off < 8 || seen.has(off) || o + 2 > z) continue;
    seen.add(off);
    B.group('APP1 · Exif ' + name);
    const cnt = R.u16(o);
    B.add(o, 2, 'len', t('Entry count', 'Girdi sayısı'), cnt, t('Number of 12-byte tag entries in this directory.', 'Bu dizindeki 12 byte’lık etiket girdisi sayısı.'));
    const n = Math.min(cnt, MAX_IFD_ENTRIES, Math.floor((z - o - 2) / 12));
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      const tag = R.u16(e);
      const type = R.u16(e + 2);
      const count = R.u32(e + 4);
      const [tn, ts] = TIFF_TYPES[type] ?? ['?', 0];
      const size = ts * count;
      const inline = size <= 4;
      const at = inline ? e + 8 : s + R.u32(e + 8);
      const ok = ts > 0 && at >= s && at + size <= z;
      const v = !ts ? t('unknown type', 'bilinmeyen tür') : ok ? special(t, R, tag, type, count, at, tiffValue(t, b, R, type, count, at)) : t('out of bounds', 'sınır dışı');
      const tagName = TAGS[tag] ?? t('Tag ', 'Etiket ') + hx(tag);
      B.add(e, 2, 'hdr', tagName, v, t(`Tag ${hx(tag)} in ${name}.`, `${name} içinde ${hx(tag)} etiketi.`));
      B.add(e + 2, 2, 'hdr', t('Type', 'Tür'), type + ' · ' + tn);
      B.add(e + 4, 4, 'len', t('Count', 'Adet'), count, t('Number of values of the given type.', 'Verilen türdeki değer sayısı.'));
      if (inline) B.add(e + 8, 4, 'dat', t('Value', 'Değer'), v, t('Values that fit in 4 bytes are stored inline.', '4 byte’a sığan değerler yerinde saklanır.'));
      else {
        B.add(e + 8, 4, 'len', t('Value offset', 'Değer ofseti'), hx(R.u32(e + 8)), t('Larger values live elsewhere; offset from the TIFF header.', 'Büyük değerler başka yerde durur; ofset TIFF başlığından itibarendir.'));
        if (ok) B.add(at, size, type === 2 ? 'str' : 'dat', tagName + t(' data', ' verisi'), v);
      }
      if (POINTERS[tag] && type === 4) queue.push([R.u32(e + 8), POINTERS[tag]]);
      if (tag === 0x0201) thumbOff = R.u32(e + 8);
      if (tag === 0x0202) thumbLen = R.u32(e + 8);
    }
    const nx = o + 2 + n * 12;
    if (n === cnt && nx + 4 <= z) {
      const next = R.u32(nx);
      B.add(nx, 4, 'len', t('Next IFD offset', 'Sonraki IFD ofseti'), next ? hx(next) : t('0 · none', '0 · yok'), t('Offset of the next directory; 0 ends the chain. After IFD0 it points to IFD1, the thumbnail directory.', 'Sonraki dizinin ofseti; 0 zinciri bitirir. IFD0’dan sonra küçük resim dizini IFD1’i gösterir.'));
      if (next && name === 'IFD0') queue.push([next, 'IFD1']);
    }
  }
  if (thumbLen && s + thumbOff >= s + 8 && s + thumbOff + thumbLen <= z) {
    B.group('APP1 · Exif ' + t('thumbnail', 'küçük resim'));
    B.add(s + thumbOff, thumbLen, 'dat', t('Thumbnail (JPEG)', 'Küçük resim (JPEG)'), by(thumbLen), t('An embedded JPEG preview, a complete file of its own.', 'Gömülü JPEG önizleme; kendi başına tam bir dosyadır.'));
  }
}

/** One marker the walk met: a segment, a lone marker, or (m = -1) the entropy-coded data after an SOS. */
type Seg = { m: number; o: number; n: number; id?: string; rst?: number; stuff?: number };

/** Steps the read-order tour spends on header segments before it sums up the rest. */
const TOUR_SEGMENTS = 24;
/** Scans described one by one; the rest of a progressive file is summed up in one step. */
const TOUR_SCANS = 3;

/** What a reader learns from one APPn segment, by its identifier. */
function appSay(b: Uint8Array, s: Seg, t: T) {
  const d = s.o + 4;
  if (s.id === 'JFIF' && s.o + s.n >= d + 14) {
    const r = reader(b, false);
    const unit = [t('(aspect ratio only)', '(yalnızca en-boy oranı)'), 'dpi', t('dots per cm', 'nokta/cm')][b[d + 7]!] ?? '?';
    const thumb = b[d + 12]! * b[d + 13]!;
    return t(
      `JFIF ${b[d + 5]}.${String(b[d + 6]).padStart(2, '0')}, density ${r.u16(d + 8)} × ${r.u16(d + 10)} ${unit}, ${thumb ? `a ${b[d + 12]} × ${b[d + 13]} thumbnail` : 'no thumbnail'}. It also fixes the colour model: one component is grey (Y), three are YCbCr.`,
      `JFIF ${b[d + 5]}.${String(b[d + 6]).padStart(2, '0')}, yoğunluk ${r.u16(d + 8)} × ${r.u16(d + 10)} ${unit}, ${thumb ? `${b[d + 12]} × ${b[d + 13]} küçük resim` : 'küçük resim yok'}. Renk modelini de belirler: tek bileşen gridir (Y), üç bileşen YCbCr’dir.`,
    );
  }
  if (s.id === 'Exif') return t('Exif metadata in a TIFF structure; a viewer takes the Orientation tag from it to rotate the image.', 'TIFF yapısında Exif meta verisi; görüntüleyici görüntüyü döndürmek için buradan Orientation etiketini alır.');
  if (s.id === 'ICC_PROFILE') return t('an ICC colour profile, which the decoder hands to colour management. A profile over 64 KB is split across consecutive APP2 segments.', 'renk yönetimine verilen bir ICC renk profili. 64 KB’tan büyük profil ardışık APP2 segmentlerine bölünür.');
  if (s.id === 'Adobe') return t('the Adobe segment; its transform byte says whether the components are YCbCr, YCCK or plain RGB/CMYK.', 'Adobe segmenti; dönüşüm byte’ı bileşenlerin YCbCr, YCCK ya da düz RGB/CMYK olduğunu söyler.');
  if (s.id?.startsWith('http://ns.adobe.com/xap')) return t('XMP metadata as XML.', 'XML biçiminde XMP meta verisi.');
  return t('application metadata.', 'uygulama meta verisi.');
}

/** The read-order tour: SOI, each segment in file order (runs of DQT, DHT or same-id APPn merged), every scan, EOI. */
function tour(b: Uint8Array, B: Builder, segs: Seg[]) {
  const { t } = B;
  const r = reader(b, false);
  let steps = 0;
  let scans = 0;
  let prog = false;
  let arith = false;
  let lossless = false;
  let diff = false;
  for (let i = 0; i < segs.length; ) {
    const s = segs[i]!;
    const at = hx(s.o);
    const mk = markerName(s.m);
    // a scan that ends at once (SOS straight before a marker) has no bytes to show
    if (s.m === -1 && !s.n) {
      i++;
      continue;
    }
    if (s.m === 0xd8) {
      B.step(s.o, 2, t(
        'Check the first 2 bytes: FF D8, the start-of-image marker. From here the file is a chain of markers, each an FF and a code byte; all but a few are followed by a 2-byte big-endian length that counts itself.',
        'İlk 2 byte’ı denetle: FF D8, görüntü başlangıcı işaretçisi. Buradan sonra dosya bir işaretçi zinciridir; her biri bir FF ve bir kod byte’ıdır, birkaçı dışında ardından kendini de sayan 2 byte’lık big-endian uzunluk gelir.',
      ));
      i++;
      continue;
    }
    if (s.m === 0xd9) {
      const tail = b.length - s.o - 2;
      B.step(s.o, 2, tail
        ? t(`FF D9 at ${at}, end of image: the decoder stops. What follows (${size(t, tail)}) is not part of the image. It can be another image, such as a preview (MPF), or the video of a motion photo.`, `${at} konumundaki FF D9, görüntü sonu: çözücü durur. Ardındaki ${size(t, tail)} görüntünün parçası değildir. Önizleme gibi başka bir görüntü (MPF) ya da hareketli fotoğrafın videosu olabilir.`)
        : t(`FF D9 at ${at}, end of image: the decoder stops. These are the last 2 bytes of the file.`, `${at} konumundaki FF D9, görüntü sonu: çözücü durur. Bunlar dosyanın son 2 byte’ıdır.`));
      steps++;
      i++;
      continue;
    }
    // scan data is never cut from its SOS, so the summary always starts at a marker
    if ((steps >= TOUR_SEGMENTS && s.m !== -1) || (s.m === 0xda && scans >= TOUR_SCANS)) {
      let j = i;
      while (j < segs.length && segs[j]!.m !== 0xd9) j++;
      const rest = segs.slice(i, j).filter((x) => x.m >= 0);
      const kinds = new Map<string, number>();
      for (const x of rest) kinds.set(markerName(x.m), (kinds.get(markerName(x.m)) ?? 0) + 1);
      const list = [...kinds].map(([k, n]) => `${n} ${k}`).join(', ');
      const last = segs[j - 1]!;
      const sos = kinds.get('SOS') ?? 0;
      B.step(s.o, last.o + last.n - s.o, t(
        `${rest.length === 1 ? 'The last segment' : `The other ${rest.length} segments`} (${list}) ${rest.length === 1 ? 'is' : 'are'} read the same way: marker, length, payload${sos ? ', and after each SOS the entropy-coded data up to the next marker' : ''}.${sos && prog ? ` Each of the ${sos} scans adds coefficients or bits to the same image, so a viewer can redraw it sharper after every scan.` : ''}`,
        `Kalan ${rest.length} segment (${list}) aynı biçimde okunur: işaretçi, uzunluk, yük${sos ? '; her SOS’tan sonra da bir sonraki işaretçiye kadar entropi kodlu veri' : ''}.${sos && prog ? ` ${sos} taramanın her biri aynı görüntüye katsayı ya da bit ekler; görüntüleyici her taramadan sonra resmi daha net çizebilir.` : ''}`,
      ));
      steps++;
      i = j;
      continue;
    }
    // consecutive DQT, DHT or APPn segments with the same identifier are one step
    let j = i + 1;
    if (s.m === 0xdb || s.m === 0xc4 || (s.m >= 0xe0 && s.m <= 0xef)) while (j < segs.length && segs[j]!.m === s.m && segs[j]!.id === s.id) j++;
    const g = segs.slice(i, j);
    const n = g.at(-1)!.o + g.at(-1)!.n - s.o;
    const d = s.o + 4;
    const end = s.o + s.n;
    let say: string;
    if (s.m >= 0xe0 && s.m <= 0xef) {
      const what = appSay(b, s, t);
      const name = s.id ? ` “${s.id}”` : '';
      say = g.length > 1
        ? t(`${g.length} ${mk}${name} segments from ${at}, ${size(t, n)} in all: ${what} A decoder that does not use them skips each by its length.`, `${at} konumundan başlayan ${g.length} ${mk}${name} segmenti, toplam ${size(t, n)}: ${what} Bunları kullanmayan çözücü her birini uzunluğuna bakarak atlar.`)
        : t(`${mk}${name} segment at ${at}, ${size(t, s.n)}: ${what} A decoder that does not use it skips it by its length.`, `${at} konumundaki ${mk}${name} segmenti, ${size(t, s.n)}: ${what} Onu kullanmayan çözücü uzunluğuna bakarak atlar.`);
    } else if (s.m === 0xdb) {
      const tabs: string[] = [];
      for (const x of g) for (let q = x.o + 4, k = 0; k < MAX_TABLES && q < x.o + x.n; k++, q += b[q]! >> 4 ? 129 : 65) tabs.push(`${b[q]! & 15} (${b[q]! >> 4 ? 16 : 8} bit)`);
      say = t(
        `Read ${tabs.length === 1 ? 'the quantization table' : `${tabs.length} quantization tables`} from ${g.length > 1 ? `${g.length} DQT segments` : 'the DQT segment'} at ${at}: ${tabs.join(', ')}. ${tabs.length === 1 ? 'It holds' : 'Each holds'} 64 steps in zig-zag order; dequantizing multiplies every DCT coefficient by its step.`,
        `${g.length > 1 ? `${at} konumundan başlayan ${g.length} DQT segmentinden` : `${at} konumundaki DQT segmentinden`} ${tabs.length} niceleme tablosu oku: ${tabs.join(', ')}. ${tabs.length === 1 ? 'Tablo' : 'Her biri'} zikzak sırasında 64 adım tutar; ters niceleme her DCT katsayısını kendi adımıyla çarpar.`,
      );
    } else if (s.m === 0xc4) {
      const tabs: string[] = [];
      for (const x of g)
        for (let q = x.o + 4, k = 0; k < MAX_TABLES && q + 17 <= x.o + x.n; k++) {
          let sum = 0;
          for (let c = 1; c <= 16; c++) sum += b[q + c]!;
          tabs.push(`${b[q]! >> 4 ? 'AC' : 'DC'} ${b[q]! & 15} (${sum})`);
          q += 17 + sum;
        }
      say = t(
        `Read ${tabs.length === 1 ? 'one Huffman table' : `${tabs.length} Huffman tables`} from ${g.length > 1 ? `${g.length} DHT segments` : 'the DHT segment'} at ${at}: ${tabs.join(', ')}, symbol counts in brackets. ${tabs.length === 1 ? 'It starts' : 'Each starts'} with 16 counts, how many codes are 1 to 16 bits long, then the symbols; the decoder builds the canonical codes from them.`,
        `${g.length > 1 ? `${at} konumundan başlayan ${g.length} DHT segmentinden` : `${at} konumundaki DHT segmentinden`} ${tabs.length} Huffman tablosu oku: ${tabs.join(', ')}; parantez içinde sembol sayısı. ${tabs.length === 1 ? 'Tablo' : 'Her biri'} 1’den 16 bite kadar her uzunlukta kaç kod olduğunu veren 16 sayıyla başlar, ardından semboller gelir; çözücü kanonik kodları bunlardan kurar.`,
      );
    } else if (SOF[s.m] && d + 6 <= end) {
      prog = s.m === 0xc2 || s.m === 0xc6 || s.m === 0xca || s.m === 0xce;
      arith = s.m > 0xc8;
      lossless = (s.m & 3) === 3;
      diff = DIFF_LOSSLESS.has(s.m);
      const h = r.u16(d + 1), w = r.u16(d + 3), nc = b[d + 5]!;
      const comps: string[] = [];
      let hm = 1, vm = 1;
      for (let k = 0, q = d + 6; k < nc && q + 3 <= end; k++, q += 3) {
        hm = Math.max(hm, b[q + 1]! >> 4);
        vm = Math.max(vm, b[q + 1]! & 15);
        comps.push(`${b[q]}: ${b[q + 1]! >> 4}×${b[q + 1]! & 15}, ${t('table', 'tablo')} ${b[q + 2]}`);
      }
      const unit = lossless ? 1 : 8;
      const mw = nc > 1 ? unit * hm : unit, mh = nc > 1 ? unit * vm : unit;
      const grid = h ? `${Math.ceil(w / mw)} × ${Math.ceil(h / mh)}` : '?';
      say = t(
        `Read the frame header ${mk} (${SOF[s.m]![0]}) at ${at}: ${w} × ${h} pixels${h ? '' : ' (height 0: a DNL segment gives it later)'}, ${b[d]}-bit samples, ${nc} component${nc === 1 ? '' : 's'}: ${comps.join('; ')} (id: sampling H×V, quantization table). ${nc > 1 ? 'The largest sampling factors make' : 'A single component makes'} each MCU ${mw} × ${mh} pixels, ${lossless ? 'as a lossless data unit is one sample, ' : ''}so the image is a grid of ${grid} MCUs.`,
        `${at} konumundaki ${mk} çerçeve başlığını oku, ${SOF[s.m]![1]}: ${w} × ${h} piksel${h ? '' : ' (yükseklik 0: sonradan bir DNL segmenti verir)'}, ${b[d]} bit örnek, ${nc} bileşen: ${comps.join('; ')} (no: örnekleme Y×D, niceleme tablosu). ${nc > 1 ? 'En büyük örnekleme katsayıları' : 'Tek bileşen'} her MCU’yu ${mw} × ${mh} piksel yapar${lossless ? ', çünkü kayıpsız kipte veri birimi tek örnektir' : ''}; görüntü ${grid} MCU’dur.`,
      );
    } else if (s.m === 0xdd && d + 2 <= end) {
      const ri = r.u16(d);
      say = ri
        ? t(`Restart interval at ${at}: ${ri} MCU${ri === 1 ? '' : 's'}. The encoder put an RST marker (FF D0 to FF D7, in turn) after every ${ri === 1 ? 'MCU' : `${ri} MCUs`} but the last; at each one the decoder resets the DC predictions and starts on a fresh byte, so damage cannot spread past it.`, `${at} konumundaki yeniden başlatma aralığı: ${ri} MCU. Kodlayıcı ${ri === 1 ? 'her MCU’dan' : `her ${ri} MCU’dan`} sonra, sonuncusu hariç, sırayla bir RST işaretçisi (FF D0–FF D7) koydu; her birinde çözücü DC tahminlerini sıfırlar ve yeni bir byte’tan başlar, böylece bir bozulma onun ötesine yayılmaz.`)
        : t(`Restart interval at ${at}: 0, so restart markers are off.`, `${at} konumundaki yeniden başlatma aralığı: 0; yeniden başlatma işaretçileri kapalı.`);
    } else if (s.m === 0xda && d < end) {
      scans++;
      const ns = b[d]!;
      const cs: string[] = [];
      let q = d + 1;
      for (let k = 0; k < ns && q + 2 <= end; k++, q += 2) cs.push(`${b[q]} (DC ${b[q + 1]! >> 4}${lossless ? '' : `, AC ${b[q + 1]! & 15}`})`);
      const ss = b[q] ?? 0, se = b[q + 1] ?? 63, ah = (b[q + 2] ?? 0) >> 4, al = (b[q + 2] ?? 0) & 15;
      const full = ss === 0 && se === 63 && !ah && !al;
      const band = diff
        ? t(`no prediction, point transform ${al}: the values are differences from the reference frame, coded directly, not as DCT coefficients`, `tahmin yok, nokta dönüşümü ${al}: değerler referans çerçeveden farklardır ve DCT katsayısı olarak değil, doğrudan kodlanır`)
        : lossless
        ? t(`predictor ${ss}, point transform ${al}: each sample is coded as its difference from a prediction, not as DCT coefficients`, `öngörücü ${ss}, nokta dönüşümü ${al}: her örnek DCT katsayısı olarak değil, bir tahminden farkı olarak kodlanır`)
        : full
        ? t('all 64 coefficients of every block in this one pass', 'her bloğun 64 katsayısının hepsi bu tek geçişte')
        : t(`${ss === se ? `coefficient ${ss} only` : `coefficients ${ss} to ${se}`}${ss ? '' : ' (DC)'}, ${ah ? `a refinement pass adding bit ${al}` : al ? `a first pass with the low ${al} bit${al === 1 ? '' : 's'} left for later` : 'a first pass at full precision'}`, `${ss === se ? `yalnızca ${ss}. katsayı` : `${ss}–${se} arası katsayılar`}${ss ? '' : ' (DC)'}, ${ah ? `${al}. biti ekleyen bir iyileştirme geçişi` : al ? `alttaki ${al} biti sonraya bırakan ilk geçiş` : 'tam hassasiyetli ilk geçiş'}`);
      say = t(
        `Start of scan${prog || scans > 1 ? ` ${scans}` : ''} (SOS) at ${at}: ${ns} component${ns === 1 ? '' : 's'}, ${cs.join(', ')} with the ${arith ? 'arithmetic conditioning' : 'Huffman'} tables each uses; ${band}.`,
        `${at} konumunda ${prog || scans > 1 ? `${scans}. ` : ''}tarama başlangıcı (SOS): ${ns} bileşen, ${cs.join(', ')} ve her birinin kullandığı ${arith ? 'aritmetik koşullama' : 'Huffman'} tabloları; ${band}.`,
      );
    } else if (s.m === -1) {
      const e = s.o + s.n;
      const next = e + 1 < b.length ? `FF ${H2[b[e + 1]!]} (${markerName(b[e + 1]!)}) at ${hx(e)}` : '';
      const nextTr = e + 1 < b.length ? `${hx(e)} konumundaki FF ${H2[b[e + 1]!]} (${markerName(b[e + 1]!)})` : '';
      const extra = s.rst ? t(` On the way it steps over ${s.rst} RST marker${s.rst === 1 ? '' : 's'}.`, ` Yol üzerinde ${s.rst} RST işaretçisinin üzerinden geçer.`) : '';
      say = scans <= 1
        ? t(
            `Read the entropy-coded data from ${at}. It has no length field, so the reader scans for an FF followed by a byte that is neither 00 nor D0–D7: ${next ? `${next} is the next marker` : 'none comes before the end of the file'}, so the data is ${size(t, s.n)}. An FF inside the data is written FF 00 (byte stuffing) and the decoder drops the 00: ${s.stuff ? `this scan has ${s.stuff} such pair${s.stuff === 1 ? '' : 's'}` : 'this scan has none'}.${extra}`,
            `${at} konumundan entropi kodlu veriyi oku. Uzunluk alanı yoktur; okuyucu ardından 00 ya da D0–D7 gelmeyen bir FF arar: ${nextTr ? `sonraki işaretçi ${nextTr}` : 'dosya sonuna kadar yoktur'}, yani veri ${size(t, s.n)}. Veri içindeki FF, FF 00 olarak yazılır (byte doldurma) ve çözücü 00’ı atar: ${s.stuff ? `bu taramada böyle ${s.stuff} çift var` : 'bu taramada hiç yok'}.${extra}`,
          )
        : t(`Entropy-coded data of scan ${scans} from ${at}: ${size(t, s.n)}, ${next ? `up to ${next}` : 'to the end of the file'}, found the same way${s.stuff ? `, with ${s.stuff} stuffed FF 00` : ''}.${extra}`, `${at} konumundan ${scans}. taramanın entropi kodlu verisi: ${size(t, s.n)}, ${nextTr ? `${nextTr} işaretçisine kadar` : 'dosya sonuna kadar'}, aynı yolla bulunur${s.stuff ? `; ${s.stuff} doldurulmuş FF 00 içerir` : ''}.${extra}`);
    } else if (s.m === 0xfe) {
      const txt = r.str(d, Math.min(Math.max(end - d, 0), 60));
      say = t(`COM segment at ${at}: a comment of ${size(t, Math.max(end - d, 0))}, “${txt}”. Decoders skip it by its length.`, `${at} konumundaki COM segmenti: ${size(t, Math.max(end - d, 0))} yorum, “${txt}”. Çözücüler uzunluğuna bakarak atlar.`);
    } else say = t(`${mk} at ${at}, ${size(t, s.n)}. ${markerDesc(s.m, t)}`, `${at} konumundaki ${mk}, ${size(t, s.n)}. ${markerDesc(s.m, t)}`);
    B.step(s.o, n, say);
    steps++;
    i = j;
  }
}

export function jpeg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  if (len < 2 || b[0] !== 0xff || b[1] !== 0xd8) return;
  let p = 0;
  let eoi = false;
  // set by the last frame header: they change what the scan header fields mean (T.81 B.2.3)
  let arith = false;
  let lossless = false;
  let diff = false;
  const segs: Seg[] = [];
  // shortcut: stray non-0xFF bytes between segments end the walk and stay unmapped, resync to the next marker like libjpeg if real files need it
  for (let seg = 0; seg < MAX_SEGMENTS && p + 2 <= len && b[p] === 0xff; seg++) {
    let f = p;
    while (f + 1 < len && b[f + 1] === 0xff) f++;
    if (f > p) {
      B.add(p, f - p, 'dat', t('Fill bytes', 'Dolgu byte’ları'), by(f - p), t('Extra 0xFF bytes allowed before any marker.', 'Herhangi bir işaretçiden önce izin verilen fazladan 0xFF byte’ları.'));
      p = f;
      if (p + 2 > len) break;
    }
    const m = b[p + 1]!;
    const mk = markerName(m);
    const marker = () => B.add(p, 2, 'sig', t('Marker', 'İşaretçi'), 'FF ' + H2[m] + ' · ' + mk, markerDesc(m, t));
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) {
      B.group(t(`${mk} marker`, `${mk} işaretçisi`));
      marker();
      segs.push({ m, o: p, n: 2 });
      p += 2;
      if (m === 0xd9) {
        eoi = true;
        break;
      }
      continue;
    }
    if (m === 0x00 || m === 0xff) break;
    const d = p + 4;
    const L = d <= len ? r.u16(p + 2) : 0;
    const z = Math.min(p + 2 + L, len);
    let id = '';
    if (m >= 0xe0 && m <= 0xef) {
      const nul = b.subarray(d, Math.min(z, d + 32)).indexOf(0);
      if (nul > 0) id = String.fromCharCode(...b.subarray(d, d + nul));
      if (!/^[\x20-\x7e]+$/.test(id)) id = '';
    }
    // the name has no terminator: the 0 after it is the high byte of the version
    const adobe = m === 0xee && d + 12 <= z && is(b, d, 'Adobe');
    if (adobe) id = 'Adobe';
    B.group(t(`${mk} segment`, `${mk} segmenti`) + (id ? ' · ' + id : ''));
    marker();
    segs.push({ m, o: p, n: z - p, id });
    if (d > len) break;
    B.add(p + 2, 2, 'len', t('Segment length', 'Segment uzunluğu'), by(L), t('Length of the segment including these 2 bytes, excluding the marker.', 'Bu 2 byte dahil, işaretçi hariç segment uzunluğu.'));
    if (L < 2) break;
    if (id === 'JFIF' && d + 14 <= z) {
      seq(r, B, d, [
        ['id', 5, 'sig', t('Identifier', 'Tanımlayıcı'), () => 'JFIF\\0', t('Marks a JFIF APP0 segment.', 'JFIF APP0 segmentini belirtir.')],
        ['v', 2, 'hdr', t('JFIF version', 'JFIF sürümü'), (x) => (Number(x) >> 8) + '.' + String(Number(x) & 255).padStart(2, '0')],
        ['u', 1, 'hdr', t('Density units', 'Yoğunluk birimi'), (x) => x + ' · ' + ([t('aspect ratio only', 'yalnızca en-boy oranı'), t('dots per inch', 'inç başına nokta'), t('dots per cm', 'cm başına nokta')][Number(x)] ?? t('invalid', 'geçersiz'))],
        ['x', 2, 'hdr', t('X density', 'X yoğunluğu'), String],
        ['y', 2, 'hdr', t('Y density', 'Y yoğunluğu'), String],
        ['tx', 1, 'hdr', t('Thumbnail width', 'Küçük resim genişliği'), (x) => x + ' px'],
        ['ty', 1, 'hdr', t('Thumbnail height', 'Küçük resim yüksekliği'), (x) => x + ' px'],
      ]);
      if (z > d + 14) B.add(d + 14, z - d - 14, 'dat', t('Thumbnail (RGB)', 'Küçük resim (RGB)'), by(z - d - 14), t('Uncompressed 24-bit RGB thumbnail pixels.', 'Sıkıştırılmamış 24 bit RGB küçük resim pikselleri.'));
    } else if (id === 'Exif' && d + 6 <= z) {
      B.add(d, 6, 'sig', t('Identifier', 'Tanımlayıcı'), 'Exif\\0\\0', t('Marks an Exif APP1 segment; a TIFF structure follows.', 'Exif APP1 segmentini belirtir; ardından bir TIFF yapısı gelir.'));
      // shortcut: bytes no IFD entry points at (padding, MakerNote internals) stay as gaps, decode maker notes per vendor if users ask
      exif(b, B, d + 6, z);
    } else if (adobe) {
      seq(r, B, d, [
        ['id', 5, 'sig', t('Identifier', 'Tanımlayıcı'), () => 'Adobe', t('Marks an Adobe APP14 segment; the name has no terminator.', 'Adobe APP14 segmentini belirtir; adın sonunda sonlandırıcı yoktur.')],
        ['v', 2, 'hdr', t('Version', 'Sürüm'), String, t('Version of the segment, usually 100.', 'Segmentin sürümü, genellikle 100.')],
        ['f0', 2, 'hdr', 'Flags 0', hx, t('Flags of the encoder; not needed to decode the image.', 'Kodlayıcının bayrakları; görüntüyü çözmek için gerekmez.')],
        ['f1', 2, 'hdr', 'Flags 1', hx, t('Flags of the encoder; not needed to decode the image.', 'Kodlayıcının bayrakları; görüntüyü çözmek için gerekmez.')],
        ['tr', 1, 'hdr', t('Transform', 'Dönüşüm'), (x) => x + ' · ' + ([t('none (RGB or CMYK)', 'yok (RGB ya da CMYK)'), 'YCbCr', 'YCCK'][Number(x)] ?? t('invalid', 'geçersiz')), t('Colour transform applied before compression.', 'Sıkıştırmadan önce uygulanan renk dönüşümü.')],
      ]);
      if (z > d + 12) B.add(d + 12, z - d - 12, 'dat', t('Extra data', 'Fazla veri'), by(z - d - 12));
    } else if (id) {
      B.add(d, id.length + 1, 'str', t('Identifier', 'Tanımlayıcı'), id, t('Null-terminated name of the application that owns this segment.', 'Bu segmentin sahibi olan uygulamanın sıfırla biten adı.'));
      if (z > d + id.length + 1) B.add(d + id.length + 1, z - d - id.length - 1, 'dat', t('Application data', 'Uygulama verisi'), by(z - d - id.length - 1));
    } else if (m === 0xfe) {
      if (z > d) B.add(d, z - d, 'str', t('Comment', 'Yorum'), r.str(d, Math.min(z - d, 160)));
    } else if (m === 0xdb) {
      let q = d;
      for (let i = 0; i < MAX_TABLES && q < z; i++) {
        const pq = b[q]! >> 4;
        const n = pq ? 128 : 64;
        const head: number[] = [];
        for (let k = q + 1; head.length < 8 && k + (pq ? 2 : 1) <= z; k += pq ? 2 : 1) head.push(pq ? r.u16(k) : b[k]!);
        B.add(q, 1, 'hdr', t('Precision / table id', 'Hassasiyet / tablo no'), `${pq ? 16 : 8} bit · ${t('table', 'tablo')} ${b[q]! & 15}`, t('High nibble: 0 for 8-bit, 1 for 16-bit values. Low nibble: destination 0–3.', 'Üst dörtlü: 8 bit için 0, 16 bit için 1. Alt dörtlü: hedef 0–3.'));
        B.bits([
          { at: 4, w: 4, name: 'Pq', desc: t('Precision of the table values.', 'Tablo değerlerinin hassasiyeti.'), vals: { 0: '8 bit', 1: '16 bit' } },
          { at: 0, w: 4, name: 'Tq', desc: t('Destination the table is stored in (0–3).', 'Tablonun saklandığı hedef (0–3).') },
        ]);
        // clamped to the segment so a short length cannot swallow the next marker
        B.add(q + 1, Math.min(n, z - q - 1), 'dat', t('Quantization table', 'Niceleme tablosu'), head.join(' ') + ' …', t('64 coefficients in zig-zag order.', 'Zikzak sırasında 64 katsayı.'));
        q += 1 + n;
      }
    } else if (m === 0xc4) {
      let q = d;
      for (let i = 0; i < MAX_TABLES && q + 17 <= z; i++) {
        let sum = 0;
        for (let k = 1; k <= 16; k++) sum += b[q + k]!;
        B.add(q, 1, 'hdr', t('Class / table id', 'Sınıf / tablo no'), `${b[q]! >> 4 ? 'AC' : 'DC'} · ${t('table', 'tablo')} ${b[q]! & 15}`, t('High nibble: 0 DC, 1 AC. Low nibble: destination 0–3.', 'Üst dörtlü: 0 DC, 1 AC. Alt dörtlü: hedef 0–3.'));
        B.bits([
          { at: 4, w: 4, name: 'Tc', desc: t('Table class.', 'Tablo sınıfı.'), vals: { 0: 'DC', 1: 'AC' } },
          { at: 0, w: 4, name: 'Th', desc: t('Destination the table is stored in (0–3).', 'Tablonun saklandığı hedef (0–3).') },
        ]);
        B.add(q + 1, 16, 'len', t('Code counts', 'Kod sayıları'), Array.from(b.subarray(q + 1, q + 17)).join(' '), t('Number of codes of each length 1 to 16 bits.', '1’den 16 bite kadar her uzunluktaki kod sayısı.'));
        if (sum) B.add(q + 17, Math.min(sum, z - q - 17), 'dat', t('Symbols', 'Semboller'), sum + t(' symbols', ' sembol'), t('Values assigned to the codes, shortest code first.', 'Kodlara atanan değerler; en kısa kod önce.'));
        q += 17 + sum;
      }
    } else if (SOF[m] && d + 6 <= z) {
      arith = m > 0xc8;
      lossless = (m & 3) === 3;
      diff = DIFF_LOSSLESS.has(m);
      const v = seq(r, B, d, [
        ['p', 1, 'hdr', t('Sample precision', 'Örnek hassasiyeti'), (x) => x + ' bit'],
        ['h', 2, 'hdr', t('Height', 'Yükseklik'), (x) => x + ' px', t('Number of lines; 0 means it is set later by a DNL marker.', 'Satır sayısı; 0 ise sonradan DNL işaretçisiyle verilir.')],
        ['w', 2, 'hdr', t('Width', 'Genişlik'), (x) => x + ' px'],
        ['n', 1, 'len', t('Component count', 'Bileşen sayısı'), String, t('1 for greyscale, 3 for YCbCr, 4 for CMYK.', 'Gri tonlama için 1, YCbCr için 3, CMYK için 4.')],
      ]);
      for (let i = 0, q = d + 6; i < Number(v.n) && q + 3 <= z; i++, q += 3) {
        B.add(q, 3, 'hdr', t('Component ', 'Bileşen ') + b[q], t(`sampling ${b[q + 1]! >> 4}×${b[q + 1]! & 15} · table ${b[q + 2]}`, `örnekleme ${b[q + 1]! >> 4}×${b[q + 1]! & 15} · tablo ${b[q + 2]}`), t('Component id, horizontal×vertical sampling factors, quantization table.', 'Bileşen no, yatay×dikey örnekleme katsayıları, niceleme tablosu.'));
        B.bits([
          { at: 16, w: 8, name: 'C', desc: t('Component identifier.', 'Bileşen tanımlayıcısı.') },
          { at: 12, w: 4, name: 'H', desc: t('Horizontal sampling factor (1–4).', 'Yatay örnekleme katsayısı (1–4).') },
          { at: 8, w: 4, name: 'V', desc: t('Vertical sampling factor (1–4).', 'Dikey örnekleme katsayısı (1–4).') },
          { at: 0, w: 8, name: 'Tq', desc: t('Quantization table used by this component.', 'Bu bileşenin kullandığı niceleme tablosu.') },
        ], false);
      }
    } else if (m === 0xda && d < z) {
      const ns = b[d]!;
      B.add(d, 1, 'len', t('Components in scan', 'Taramadaki bileşen sayısı'), ns);
      let q = d + 1;
      for (let i = 0; i < ns && q + 2 <= z; i++, q += 2) {
        B.add(q, 2, 'hdr', t('Component ', 'Bileşen ') + b[q], `DC ${b[q + 1]! >> 4}${lossless ? '' : ` · AC ${b[q + 1]! & 15}`}`, lossless
          ? arith
            ? t('Component id and the number of its arithmetic conditioning table.', 'Bileşen no ve aritmetik koşullama tablosunun numarası.')
            : t('Component id and the number of its Huffman table.', 'Bileşen no ve Huffman tablosunun numarası.')
          : arith
            ? t('Component id and its DC/AC arithmetic conditioning table numbers.', 'Bileşen no ve DC/AC aritmetik koşullama tablo numaraları.')
            : t('Component id and its DC/AC Huffman table numbers.', 'Bileşen no ve DC/AC Huffman tablo numaraları.'));
        B.bits([
          { at: 8, w: 8, name: 'Cs', desc: t('Component identifier, as in the frame header.', 'Çerçeve başlığındaki bileşen tanımlayıcısı.') },
          { at: 4, w: 4, name: 'Td', desc: arith ? t('DC arithmetic conditioning table.', 'DC aritmetik koşullama tablosu.') : t('DC Huffman table.', 'DC Huffman tablosu.') },
          { at: 0, w: 4, name: 'Ta', desc: lossless ? t('Always 0: a lossless scan has no AC table.', 'Her zaman 0: kayıpsız taramada AC tablosu yoktur.') : arith ? t('AC arithmetic conditioning table.', 'AC aritmetik koşullama tablosu.') : t('AC Huffman table.', 'AC Huffman tablosu.') },
        ], false);
      }
      if (q + 3 <= z && lossless) {
        // T.81 B.2.3: Ss selects the predictor, Se and Ah have no meaning, Al is the point transform
        B.add(q, 1, 'hdr', t('Predictor', 'Öngörücü'), b[q], t('Which of the 7 predictors (1–7) the scan uses; 0 in a differential frame, which has no prediction.', 'Taramanın kullandığı öngörücü (1–7); tahmin yapılmayan diferansiyel çerçevede 0.'));
        B.add(q + 1, 1, 'hdr', t('Spectral end (unused)', 'Spektral bitiş (kullanılmaz)'), b[q + 1], t('Has no meaning in a lossless scan; set to 0.', 'Kayıpsız taramada anlamı yoktur; 0 yazılır.'));
        B.add(q + 2, 1, 'hdr', t('Point transform', 'Nokta dönüşümü'), b[q + 2]! & 15);
        B.bits([
          { at: 4, w: 4, name: 'Ah', desc: t('Has no meaning in a lossless scan; set to 0.', 'Kayıpsız taramada anlamı yoktur; 0 yazılır.') },
          { at: 0, w: 4, name: 'Al', desc: t('Point transform: the values are divided by 2 to this power before coding.', 'Nokta dönüşümü: değerler kodlanmadan önce 2’nin bu kuvvetine bölünür.') },
        ]);
      } else if (q + 3 <= z) {
        B.add(q, 1, 'hdr', t('Spectral start', 'Spektral başlangıç'), b[q]);
        B.add(q + 1, 1, 'hdr', t('Spectral end', 'Spektral bitiş'), b[q + 1], t('63 for a baseline scan; smaller ranges mean a progressive scan.', 'Temel taramada 63; daha dar aralık aşamalı tarama demektir.'));
        B.add(q + 2, 1, 'hdr', t('Successive approximation', 'Ardışık yaklaşım'), `Ah ${b[q + 2]! >> 4} · Al ${b[q + 2]! & 15}`);
        B.bits([
          { at: 4, w: 4, name: 'Ah', desc: t('Bit position of the previous pass; 0 in the first scan of a band.', 'Önceki geçişin bit konumu; bir bandın ilk taramasında 0.') },
          { at: 0, w: 4, name: 'Al', desc: t('Point transform: the coefficients are shifted right by this many bits in this pass.', 'Nokta dönüşümü: bu geçişte katsayılar bu kadar bit sağa kaydırılır.') },
        ]);
      }
    } else if (m === 0xdd && d + 2 <= z) {
      B.add(d, 2, 'hdr', t('Restart interval', 'Yeniden başlatma aralığı'), r.u16(d) + ' MCU');
    } else if (z > d) B.add(d, z - d, 'dat', t('Segment data', 'Segment verisi'), by(z - d));
    p += 2 + L;
    if (m === 0xda && p < len) {
      let q = p;
      let rst = 0;
      let stuff = 0;
      for (let i = 0; i < MAX_SCAN_STEPS; i++) {
        q = b.indexOf(0xff, q);
        if (q < 0 || q + 1 >= len) {
          q = len;
          break;
        }
        const n = b[q + 1]!;
        if (n !== 0 && (n < 0xd0 || n > 0xd7)) break;
        if (n) rst++;
        else stuff++;
        q += 2;
      }
      B.group(t('Scan data', 'Tarama verisi'));
      B.add(p, q - p, 'dat', t('Entropy-coded data', 'Entropi kodlu veri'), by(q - p) + (rst ? ` · ${rst} RST` : ''), (diff
        ? arith ? t('Arithmetic-coded differences from the reference frame, with no prediction.', 'Referans çerçeveden farklar, tahmin yapılmadan, aritmetik kodlu.') : t('Huffman-coded differences from the reference frame, with no prediction.', 'Referans çerçeveden farklar, tahmin yapılmadan, Huffman kodlu.')
        : lossless
        ? arith ? t('Arithmetic-coded differences between the samples and their predictions.', 'Örneklerin tahminlerinden farkları, aritmetik kodlu.') : t('Huffman-coded differences between the samples and their predictions.', 'Örneklerin tahminlerinden farkları, Huffman kodlu.')
        : arith ? t('Arithmetic-coded DCT coefficients.', 'Aritmetik kodlu DCT katsayıları.') : t('Huffman-coded DCT coefficients.', 'Huffman kodlu DCT katsayıları.'))
        + t(' A literal 0xFF is stuffed as FF 00; RST markers may sit inside.', ' Veri içindeki 0xFF, FF 00 olarak yazılır; arada RST işaretçileri bulunabilir.'));
      segs.push({ m: -1, o: p, n: q - p, rst, stuff });
      p = q;
    }
  }
  tour(b, B, segs);
  // out of bytes before EOI (a segment or the scan reaches the end); stray bytes mid-file are not truncation
  if (!eoi && p + 4 > len) B.short(Math.min(p, len));
  if (eoi && p < len) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, len - p, 'dat', t('Data after EOI', 'EOI sonrası veri'), by(len - p), t('Bytes after the end-of-image marker. They can be another image, such as a preview (MPF), or a video (motion photo).', 'Görüntü sonu işaretçisinden sonraki byte’lar. Önizleme gibi başka bir görüntü (MPF) ya da video (hareketli fotoğraf) olabilir.'));
    B.trailing?.();
  }
}
