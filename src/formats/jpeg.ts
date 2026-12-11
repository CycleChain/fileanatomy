import { by, H2, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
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
  0x8298: 'Copyright', 0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8769: 'ExifIFDPointer', 0x8825: 'GPSInfoIFDPointer', 0x8827: 'ISOSpeedRatings',
  0x9000: 'ExifVersion', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized', 0x920a: 'FocalLength', 0x927c: 'MakerNote', 0x9286: 'UserComment',
  0xa000: 'FlashpixVersion', 0xa001: 'ColorSpace', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa005: 'InteroperabilityIFDPointer',
};
const POINTERS: Record<number, string> = { 0x8769: 'Exif IFD', 0x8825: 'GPS IFD', 0xa005: 'Interop IFD' };

/** Decodes the first few values of a TIFF entry; o..o+size is already bounds-checked. */
export function tiffValue(b: Uint8Array, R: Reader, type: number, count: number, o: number) {
  if (type === 2) return R.str(o, Math.min(count, 160)).replace(/\0+$/, '');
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
    else if (type === 11) a.push(String(new Float32Array(Uint32Array.of(R.u32(o + i * 4)).buffer)[0]));
    else if (type === 12) a.push(String(new Float64Array(BigUint64Array.of(R.big(o + i * 8)).buffer)[0]));
    else return '';
  }
  return a.join(', ') + (count > n ? ' …' : '');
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
      const v = !ts ? t('unknown type', 'bilinmeyen tür') : ok ? tiffValue(b, R, type, count, at) : t('out of bounds', 'sınır dışı');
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

export function jpeg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  if (len < 2 || b[0] !== 0xff || b[1] !== 0xd8) return;
  let p = 0;
  let eoi = false;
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
    B.group(t(`${mk} segment`, `${mk} segmenti`) + (id ? ' · ' + id : ''));
    marker();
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
        B.add(q, 2, 'hdr', t('Component ', 'Bileşen ') + b[q], `DC ${b[q + 1]! >> 4} · AC ${b[q + 1]! & 15}`, t('Component id and its DC/AC Huffman table numbers.', 'Bileşen no ve DC/AC Huffman tablo numaraları.'));
        B.bits([
          { at: 8, w: 8, name: 'Cs', desc: t('Component identifier, as in the frame header.', 'Çerçeve başlığındaki bileşen tanımlayıcısı.') },
          { at: 4, w: 4, name: 'Td', desc: t('DC Huffman table.', 'DC Huffman tablosu.') },
          { at: 0, w: 4, name: 'Ta', desc: t('AC Huffman table.', 'AC Huffman tablosu.') },
        ], false);
      }
      if (q + 3 <= z) {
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
      for (let i = 0; i < MAX_SCAN_STEPS; i++) {
        q = b.indexOf(0xff, q);
        if (q < 0 || q + 1 >= len) {
          q = len;
          break;
        }
        const n = b[q + 1]!;
        if (n !== 0 && (n < 0xd0 || n > 0xd7)) break;
        if (n) rst++;
        q += 2;
      }
      B.group(t('Scan data', 'Tarama verisi'));
      B.add(p, q - p, 'dat', t('Entropy-coded data', 'Entropi kodlu veri'), by(q - p) + (rst ? ` · ${rst} RST` : ''), t(
        'Huffman-coded DCT coefficients. A literal 0xFF is stuffed as FF 00; RST markers may sit inside.',
        'Huffman kodlu DCT katsayıları. Veri içindeki 0xFF, FF 00 olarak yazılır; arada RST işaretçileri bulunabilir.',
      ));
      p = q;
    }
  }
  // out of bytes before EOI (a segment or the scan reaches the end); stray bytes mid-file are not truncation
  if (!eoi && p + 4 > len) B.short(Math.min(p, len));
  if (eoi && p < len) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, len - p, 'dat', t('Data after EOI', 'EOI sonrası veri'), by(len - p), t('Bytes after the end-of-image marker: often an appended preview (MPF) or a video (motion photo).', 'Görüntü sonu işaretçisinden sonraki byte’lar: çoğu zaman eklenmiş önizleme (MPF) ya da video (hareketli fotoğraf).'));
    B.trailing?.();
  }
}
