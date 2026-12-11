import { at, by, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

/** Elements, items and fragments mapped one by one; the rest of the file is one field. */
const MAX_ELEMENTS = 5_000;
/** Sequences nested deeper than this are one field. */
const MAX_DEPTH = 64;
const UNDEF = 0xffffffff;
const PIXEL = 0x7fe00010;

/** VRs with 2 reserved bytes and a 32-bit length in explicit VR encoding. */
const LONG = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'SV', 'UC', 'UN', 'UR', 'UT', 'UV']);
const STRS = new Set(['AE', 'AS', 'CS', 'DA', 'DS', 'DT', 'IS', 'LO', 'LT', 'PN', 'SH', 'ST', 'TM', 'UC', 'UI', 'UR', 'UT']);
/** Bytes per value of the binary number VRs. */
const NUMS: Record<string, number> = { US: 2, SS: 2, UL: 4, SL: 4, FL: 4, FD: 8, AT: 4, SV: 8, UV: 8 };

const VRS: Record<string, [string, string]> = {
  AE: ['application entity', 'uygulama varlığı'], AS: ['age string', 'yaş dizesi'], AT: ['attribute tag', 'öznitelik etiketi'],
  CS: ['code string', 'kod dizesi'], DA: ['date', 'tarih'], DS: ['decimal string', 'ondalık dize'], DT: ['date time', 'tarih ve saat'],
  FL: ['32-bit float', '32 bit kayan nokta'], FD: ['64-bit float', '64 bit kayan nokta'], IS: ['integer string', 'tamsayı dizesi'],
  LO: ['long string', 'uzun dize'], LT: ['long text', 'uzun metin'], OB: ['other byte', 'diğer byte'], OD: ['other double', 'diğer double'],
  OF: ['other float', 'diğer float'], OL: ['other long', 'diğer long'], OV: ['other 64-bit', 'diğer 64 bit'], OW: ['other word', 'diğer word'],
  PN: ['person name', 'kişi adı'], SH: ['short string', 'kısa dize'], SL: ['signed 32-bit', 'işaretli 32 bit'], SQ: ['sequence of items', 'öğe dizisi'],
  SS: ['signed 16-bit', 'işaretli 16 bit'], ST: ['short text', 'kısa metin'], SV: ['signed 64-bit', 'işaretli 64 bit'], TM: ['time', 'saat'],
  UC: ['unlimited characters', 'sınırsız karakter'], UI: ['unique identifier', 'benzersiz tanımlayıcı'], UL: ['unsigned 32-bit', 'işaretsiz 32 bit'],
  UN: ['unknown', 'bilinmiyor'], UR: ['URI or URL', 'URI ya da URL'], US: ['unsigned 16-bit', 'işaretsiz 16 bit'], UT: ['unlimited text', 'sınırsız metin'],
  UV: ['unsigned 64-bit', 'işaretsiz 64 bit'],
};

/** Curated data dictionary (PS3.6): tag, VR (used when the encoding is implicit), name, Turkish name, unit. */
const DICT: [number, string, string, string, string?][] = [
  [0x00020000, 'UL', 'File Meta Information Group Length', 'Dosya meta bilgisi grup uzunluğu'],
  [0x00020001, 'OB', 'File Meta Information Version', 'Dosya meta bilgisi sürümü'],
  [0x00020002, 'UI', 'Media Storage SOP Class UID', 'Ortam depolama SOP sınıfı UID’si'],
  [0x00020003, 'UI', 'Media Storage SOP Instance UID', 'Ortam depolama SOP örneği UID’si'],
  [0x00020010, 'UI', 'Transfer Syntax UID', 'Aktarım sözdizimi UID’si'],
  [0x00020012, 'UI', 'Implementation Class UID', 'Uygulama sınıfı UID’si'],
  [0x00020013, 'SH', 'Implementation Version Name', 'Uygulama sürüm adı'],
  [0x00020016, 'AE', 'Source Application Entity Title', 'Kaynak uygulama varlığı başlığı'],
  [0x00080005, 'CS', 'Specific Character Set', 'Karakter kümesi'],
  [0x00080008, 'CS', 'Image Type', 'Görüntü türü'],
  [0x00080012, 'DA', 'Instance Creation Date', 'Örnek oluşturma tarihi'],
  [0x00080013, 'TM', 'Instance Creation Time', 'Örnek oluşturma saati'],
  [0x00080016, 'UI', 'SOP Class UID', 'SOP sınıfı UID’si'],
  [0x00080018, 'UI', 'SOP Instance UID', 'SOP örneği UID’si'],
  [0x00080020, 'DA', 'Study Date', 'Çalışma tarihi'],
  [0x00080021, 'DA', 'Series Date', 'Seri tarihi'],
  [0x00080023, 'DA', 'Content Date', 'İçerik tarihi'],
  [0x00080030, 'TM', 'Study Time', 'Çalışma saati'],
  [0x00080033, 'TM', 'Content Time', 'İçerik saati'],
  [0x00080050, 'SH', 'Accession Number', 'Kabul numarası'],
  [0x00080060, 'CS', 'Modality', 'Modalite'],
  [0x00080064, 'CS', 'Conversion Type', 'Dönüştürme türü'],
  [0x00080070, 'LO', 'Manufacturer', 'Üretici'],
  [0x00080080, 'LO', 'Institution Name', 'Kurum adı'],
  [0x00080090, 'PN', 'Referring Physician’s Name', 'Sevk eden hekimin adı'],
  [0x00081030, 'LO', 'Study Description', 'Çalışma açıklaması'],
  [0x0008103e, 'LO', 'Series Description', 'Seri açıklaması'],
  [0x00081090, 'LO', 'Manufacturer’s Model Name', 'Üretici model adı'],
  [0x00081140, 'SQ', 'Referenced Image Sequence', 'Başvurulan görüntü dizisi'],
  [0x00081150, 'UI', 'Referenced SOP Class UID', 'Başvurulan SOP sınıfı UID’si'],
  [0x00081155, 'UI', 'Referenced SOP Instance UID', 'Başvurulan SOP örneği UID’si'],
  [0x00100010, 'PN', 'Patient’s Name', 'Hasta adı'],
  [0x00100020, 'LO', 'Patient ID', 'Hasta kimliği'],
  [0x00100030, 'DA', 'Patient’s Birth Date', 'Hasta doğum tarihi'],
  [0x00100040, 'CS', 'Patient’s Sex', 'Hasta cinsiyeti'],
  [0x00101010, 'AS', 'Patient’s Age', 'Hasta yaşı'],
  [0x00180015, 'CS', 'Body Part Examined', 'İncelenen vücut bölgesi'],
  [0x00180050, 'DS', 'Slice Thickness', 'Kesit kalınlığı', 'mm'],
  [0x00181020, 'LO', 'Software Versions', 'Yazılım sürümleri'],
  [0x0020000d, 'UI', 'Study Instance UID', 'Çalışma örneği UID’si'],
  [0x0020000e, 'UI', 'Series Instance UID', 'Seri örneği UID’si'],
  [0x00200010, 'SH', 'Study ID', 'Çalışma kimliği'],
  [0x00200011, 'IS', 'Series Number', 'Seri numarası'],
  [0x00200013, 'IS', 'Instance Number', 'Örnek numarası'],
  [0x00200020, 'CS', 'Patient Orientation', 'Hasta yönelimi'],
  [0x00200032, 'DS', 'Image Position (Patient)', 'Görüntü konumu (hasta)', 'mm'],
  [0x00200037, 'DS', 'Image Orientation (Patient)', 'Görüntü yönelimi (hasta)'],
  [0x00200052, 'UI', 'Frame of Reference UID', 'Referans çerçevesi UID’si'],
  [0x00280002, 'US', 'Samples per Pixel', 'Piksel başına örnek'],
  [0x00280004, 'CS', 'Photometric Interpretation', 'Fotometrik yorum'],
  [0x00280006, 'US', 'Planar Configuration', 'Düzlem yapılandırması'],
  [0x00280008, 'IS', 'Number of Frames', 'Kare sayısı'],
  [0x00280010, 'US', 'Rows', 'Satırlar', 'px'],
  [0x00280011, 'US', 'Columns', 'Sütunlar', 'px'],
  [0x00280030, 'DS', 'Pixel Spacing', 'Piksel aralığı', 'mm'],
  [0x00280100, 'US', 'Bits Allocated', 'Ayrılan bit', 'bit'],
  [0x00280101, 'US', 'Bits Stored', 'Saklanan bit', 'bit'],
  [0x00280102, 'US', 'High Bit', 'En yüksek bit'],
  [0x00280103, 'US', 'Pixel Representation', 'Piksel gösterimi'],
  [0x00281050, 'DS', 'Window Center', 'Pencere merkezi'],
  [0x00281051, 'DS', 'Window Width', 'Pencere genişliği'],
  [0x00281052, 'DS', 'Rescale Intercept', 'Yeniden ölçekleme kesişimi'],
  [0x00281053, 'DS', 'Rescale Slope', 'Yeniden ölçekleme eğimi'],
  [0x7fe00010, 'OW', 'Pixel Data', 'Piksel verisi'],
];
const TAGS = new Map(DICT.map((x) => [x[0], x]));

const UIDS: Record<string, string> = {
  '1.2.840.10008.1.2': 'Implicit VR Little Endian',
  '1.2.840.10008.1.2.1': 'Explicit VR Little Endian',
  '1.2.840.10008.1.2.1.99': 'Deflated Explicit VR Little Endian',
  '1.2.840.10008.1.2.2': 'Explicit VR Big Endian',
  '1.2.840.10008.1.2.4.50': 'JPEG Baseline',
  '1.2.840.10008.1.2.4.51': 'JPEG Extended',
  '1.2.840.10008.1.2.4.57': 'JPEG Lossless',
  '1.2.840.10008.1.2.4.70': 'JPEG Lossless, first-order prediction',
  '1.2.840.10008.1.2.4.80': 'JPEG-LS Lossless',
  '1.2.840.10008.1.2.4.81': 'JPEG-LS Near-Lossless',
  '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless',
  '1.2.840.10008.1.2.4.91': 'JPEG 2000',
  '1.2.840.10008.1.2.5': 'RLE Lossless',
  '1.2.840.10008.5.1.4.1.1.1': 'Computed Radiography Image Storage',
  '1.2.840.10008.5.1.4.1.1.1.2': 'Digital Mammography X-Ray Image Storage',
  '1.2.840.10008.5.1.4.1.1.2': 'CT Image Storage',
  '1.2.840.10008.5.1.4.1.1.4': 'MR Image Storage',
  '1.2.840.10008.5.1.4.1.1.6.1': 'Ultrasound Image Storage',
  '1.2.840.10008.5.1.4.1.1.7': 'Secondary Capture Image Storage',
  '1.2.840.10008.5.1.4.1.1.128': 'PET Image Storage',
};

const h4 = (x: number) => x.toString(16).toUpperCase().padStart(4, '0');
const tagText = (g: number, e: number) => `(${h4(g)},${h4(e)})`;

/** A Part 10 file: 'DICM' after the 128-byte preamble, then the first File Meta element (group 0002). */
export function dicomMatch(b: Uint8Array) {
  return b.length >= 136 && at(b, 128, 'DICM') && b[132] === 2 && b[133] === 0 && b[135] === 0;
}

export function dicom(b: Uint8Array, B: Builder) {
  const { t } = B;
  const LE = reader(b, true);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let r: Reader = LE;
  let le = true;
  let explicit = true;
  let count = 0;
  let ts = '';
  const img = { rows: 0, cols: 0, bits: 0 };
  const cut = () => B.short(b.length);
  const vrLabel = (vr: string) => (VRS[vr] ? `${vr} · ${t(...VRS[vr])}` : JSON.stringify(vr));

  /** The value as text: strings trimmed, UIDs named, numbers with units, short binaries as hex. */
  function show(vr: string, o: number, n: number, tag: number, unit?: string) {
    if (!n) return t('(empty)', '(boş)');
    if (STRS.has(vr)) {
      const s = r.str(o, Math.min(n, 200)).replace(/[\0 ]+$/, '');
      if (vr === 'UI' && UIDS[s]) return `${s} (${UIDS[s]})`;
      if (vr === 'DA' && /^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
      return s + (unit && s ? ' ' + unit : '');
    }
    const w = NUMS[vr];
    if (w) {
      const k = Math.floor(n / w);
      const out: string[] = [];
      for (let i = 0; i < Math.min(k, 16); i++) {
        const q = o + i * w;
        out.push(
          vr === 'US' ? String(dv.getUint16(q, le))
          : vr === 'SS' ? String(dv.getInt16(q, le))
          : vr === 'UL' ? String(dv.getUint32(q, le))
          : vr === 'SL' ? String(dv.getInt32(q, le))
          : vr === 'FL' ? String(+dv.getFloat32(q, le).toPrecision(7))
          : vr === 'FD' ? String(dv.getFloat64(q, le))
          : vr === 'SV' ? String(dv.getBigInt64(q, le))
          : vr === 'UV' ? String(dv.getBigUint64(q, le))
          : tagText(dv.getUint16(q, le), dv.getUint16(q + 2, le)),
        );
      }
      const s = out.join('\\') + (k > 16 ? '\\…' : '');
      if ((tag & 0xffff) === 0 && vr === 'UL' && k === 1) return by(dv.getUint32(o, le));
      return unit ? `${s} ${unit}` : s;
    }
    if (tag === PIXEL && img.rows && img.cols && img.bits) return `${img.cols} × ${img.rows} px × ${img.bits} bit · ${by(n)}`;
    if (n <= 16) return Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    return by(n);
  }

  /** Item and delimiter headers: a (FFFE,xxxx) tag and a 32-bit length, never a VR. */
  function marker(p: number, name: string, len: string) {
    B.add(p, 4, 'hdr', t('Item tag', 'Öğe etiketi'), tagText(0xfffe, r.u16(p + 2)), name);
    B.add(p + 4, 4, 'len', t('Item length', 'Öğe uzunluğu'), len);
  }

  function more(p: number, end: number) {
    B.group(t('More elements', 'Diğer öğeler'));
    B.add(p, end - p, 'dat', t('More elements', 'Diğer öğeler'), by(end - p), t(`Only the first ${MAX_ELEMENTS} elements are mapped one by one.`, `Yalnızca ilk ${MAX_ELEMENTS} öğe tek tek gösterilir.`));
    return end;
  }

  /** Data elements from p up to end; stops at a group change in the meta group and at any (FFFE,xxxx) marker. */
  function dataset(p: number, end: number, depth: number, meta = false): number {
    while (p + 8 <= end) {
      const g = r.u16(p);
      if ((meta && g !== 2) || g === 0xfffe) return p;
      if (count++ >= MAX_ELEMENTS) return more(p, end);
      p = element(p, end, depth);
    }
    if (p < end) {
      B.group(t('Truncated element', 'Kesik öğe'));
      B.add(p, end - p, 'hdr', t('Truncated element header', 'Kesik öğe başlığı'), by(end - p), t('Fewer than 8 bytes left: not enough for a tag and a length.', '8 byte’tan az kaldı: etiket ve uzunluk için yetmez.'));
      if (end === b.length) cut();
      p = end;
    }
    return p;
  }

  /** Items of a sequence; returns after the sequence delimiter or the last item that fits. */
  function items(p: number, end: number, depth: number): number {
    const pre = '> '.repeat(depth + 1);
    let i = 0;
    while (p + 8 <= end) {
      if (r.u16(p) !== 0xfffe) break;
      const e = r.u16(p + 2);
      if (e === 0xe0dd) {
        B.group('> '.repeat(depth) + t('Sequence delimiter', 'Dizi sınırlayıcı'));
        marker(p, t('Sequence delimitation item: ends a sequence of undefined length.', 'Dizi sınırlama öğesi: uzunluğu tanımsız diziyi bitirir.'), by(r.u32(p + 4)));
        return p + 8;
      }
      if (e !== 0xe000) break;
      if (count++ >= MAX_ELEMENTS) return more(p, end);
      const len = r.u32(p + 4);
      B.group(pre + t(`Item ${++i}`, `Öğe ${i}`));
      marker(p, t('Item: a nested data set inside a sequence.', 'Öğe: dizinin içindeki iç içe veri kümesi.'), len === UNDEF ? t('undefined (until an item delimiter)', 'tanımsız (öğe sınırlayıcıya kadar)') : by(len));
      p += 8;
      if (len === UNDEF) {
        p = dataset(p, end, depth + 1);
        if (p + 8 <= end && r.u16(p) === 0xfffe && r.u16(p + 2) === 0xe00d) {
          B.group(pre + t('Item delimiter', 'Öğe sınırlayıcı'));
          marker(p, t('Item delimitation item: ends an item of undefined length.', 'Öğe sınırlama öğesi: uzunluğu tanımsız öğeyi bitirir.'), by(r.u32(p + 4)));
          p += 8;
        }
      } else {
        if (len > end - p) {
          B.bad(end === b.length);
          if (end === b.length) cut();
        }
        const z = p + Math.min(len, end - p);
        p = rest(dataset(p, z, depth + 1), z);
      }
    }
    return p;
  }

  /** Encapsulated pixel data: a Basic Offset Table item, then one item per compressed fragment. */
  function fragments(p: number, end: number, depth: number): number {
    const pre = '> '.repeat(depth + 1);
    let i = 0;
    while (p + 8 <= end) {
      if (r.u16(p) !== 0xfffe) break;
      const e = r.u16(p + 2);
      if (e === 0xe0dd) {
        B.group('> '.repeat(depth) + t('Sequence delimiter', 'Dizi sınırlayıcı'));
        marker(p, t('Ends the encapsulated pixel data.', 'Kapsüllenmiş piksel verisini bitirir.'), by(r.u32(p + 4)));
        return p + 8;
      }
      if (e !== 0xe000) break;
      if (count++ >= MAX_ELEMENTS) return more(p, end);
      const len = r.u32(p + 4);
      const first = i++ === 0;
      B.group(pre + (first ? t('Basic Offset Table', 'Temel ofset tablosu') : t(`Fragment ${i - 1}`, `Parça ${i - 1}`)));
      marker(p, first ? t('First item of encapsulated pixel data: offsets of each frame, often empty.', 'Kapsüllenmiş piksel verisinin ilk öğesi: her karenin ofseti; çoğu zaman boş.') : t('One fragment of a compressed frame.', 'Sıkıştırılmış bir karenin bir parçası.'), by(len));
      p += 8;
      const n = Math.min(len, end - p);
      if (len > n && end === b.length) cut();
      if (n) B.add(p, n, 'dat', first ? t('Frame offsets', 'Kare ofsetleri') : t('Compressed frame data', 'Sıkıştırılmış kare verisi'), by(n));
      p += n;
    }
    return p;
  }

  /** Bytes a container declared but its items did not use. */
  function rest(p: number, z: number) {
    if (p < z) B.add(p, z - p, 'dat', t('Unparsed bytes', 'Ayrıştırılmamış byte’lar'), by(z - p), t('Bytes inside the declared length that do not form elements.', 'Bildirilen uzunluğun içinde öğe oluşturmayan byte’lar.'));
    return z;
  }

  function element(p: number, end: number, depth: number): number {
    const g = r.u16(p);
    const e = r.u16(p + 2);
    const tag = g * 0x10000 + e;
    const info = TAGS.get(tag);
    const name = info ? t(info[2], info[3]) : e === 0 ? t('Group Length', 'Grup uzunluğu') : g & 1 ? t('Private attribute', 'Özel öznitelik') : t('Unknown attribute', 'Bilinmeyen öznitelik');
    B.group(`${'> '.repeat(depth)}${tagText(g, e)} ${name}`);
    B.add(p, 4, 'hdr', t('Tag', 'Etiket'), tagText(g, e), t('Group and element number, two 16-bit values; odd groups are private.', 'Grup ve öğe numarası, iki 16 bitlik değer; tek numaralı gruplar özeldir.'));
    let vr: string;
    let len: number;
    let q = p + 4;
    let lo = q;
    if (explicit) {
      vr = r.str(q, 2);
      B.add(q, 2, 'hdr', 'VR', vrLabel(vr), t('Value representation: the data type of the value, as two letters.', 'Değer gösterimi (VR): değerin veri türü, iki harfle.'));
      q += 2;
      if (LONG.has(vr)) {
        if (p + 12 > end) {
          B.add(q, end - q, 'hdr', t('Truncated element header', 'Kesik öğe başlığı'), by(end - q));
          if (end === b.length) cut();
          return end;
        }
        B.add(q, 2, 'hdr', t('Reserved', 'Ayrılmış'), r.u16(q), t('Two zero bytes before the 32-bit length of OB, OW, SQ, UN, UT and similar VRs.', 'OB, OW, SQ, UN, UT ve benzeri VR’lerde 32 bitlik uzunluktan önceki iki sıfır byte.'));
        lo = q + 2;
        len = r.u32(lo);
        q += 6;
      } else {
        lo = q;
        len = r.u16(q);
        q += 2;
      }
    } else {
      len = r.u32(q);
      // group lengths are UL and private creators LO (PS3.5 7.2, 7.8.1); other unknown tags are UN
      vr = info ? info[1] : e === 0 ? 'UL' : g & 1 && e >= 0x10 && e <= 0xff ? 'LO' : len === UNDEF ? 'SQ' : 'UN';
      q += 4;
    }
    const lenDesc = explicit ? t('Value length in bytes; always even.', 'Değerin byte cinsinden uzunluğu; her zaman çifttir.') : t('Value length in bytes. Implicit VR files carry no VR: the reader takes it from the data dictionary.', 'Değerin byte cinsinden uzunluğu. Örtük VR dosyalarında VR yoktur: okuyucu onu veri sözlüğünden alır.');
    B.add(lo, q - lo, 'len', t('Length', 'Uzunluk'), len === UNDEF ? t('undefined (until a sequence delimiter)', 'tanımsız (dizi sınırlayıcıya kadar)') : by(len), lenDesc);

    if (len === UNDEF) {
      if (tag === PIXEL) return fragments(q, end, depth);
      if (depth >= MAX_DEPTH) return deep(q, end);
      // an UN element of undefined length holds an implicit VR little-endian sequence (PS3.5 6.2.2)
      const saved = [r, le, explicit] as const;
      if (vr === 'UN') [r, le, explicit] = [LE, true, false];
      const z = items(q, end, depth);
      [r, le, explicit] = saved;
      return z;
    }
    if (len > end - q) {
      B.bad(end === b.length);
      if (end === b.length) cut();
    }
    const n = Math.min(len, end - q);
    if (vr === 'SQ') {
      if (depth >= MAX_DEPTH) return deep(q, q + n);
      return rest(items(q, q + n, depth), q + n);
    }
    if (n) {
      const k = STRS.has(vr) ? 'str' : (tag & 0xffff) === 0 && vr === 'UL' ? 'len' : NUMS[vr] ? 'hdr' : 'dat';
      B.add(q, n, k, tag === PIXEL ? t('Pixel data', 'Piksel verisi') : t('Value', 'Değer'), show(vr, q, n, tag, info?.[4]), tag === PIXEL ? t('Uncompressed pixels, row by row; Bits Allocated bits per sample.', 'Satır satır sıkıştırmasız pikseller; örnek başına Bits Allocated kadar bit.') : '');
    }
    if (depth === 0 && vr === 'US' && n >= 2) {
      const v = dv.getUint16(q, le);
      if (tag === 0x00280010) img.rows = v;
      if (tag === 0x00280011) img.cols = v;
      if (tag === 0x00280100) img.bits = v;
    }
    if (tag === 0x00020010) ts = r.str(q, n).replace(/[\0 ]+$/, '');
    return q + n;
  }

  function deep(p: number, z: number) {
    if (p < z) B.add(p, z - p, 'dat', t('Nested sequence', 'İç içe dizi'), by(z - p), t(`Sequences deeper than ${MAX_DEPTH} levels are one field.`, `${MAX_DEPTH} düzeyden derin diziler tek alandır.`));
    return z;
  }

  B.group(t('Preamble', 'Önsöz (preamble)'));
  const pre = Math.min(128, b.length);
  if (pre) B.add(0, pre, 'dat', t('Preamble', 'Önsöz (preamble)'), b.subarray(0, pre).every((x) => !x) ? t(`${pre} zero bytes`, `${pre} sıfır byte`) : by(pre), t('128 bytes for application use, usually zero; a TIFF header here lets one file be both TIFF and DICOM.', 'Uygulamaya ayrılmış 128 byte, çoğu zaman sıfır; buraya yazılan bir TIFF başlığı dosyayı hem TIFF hem DICOM yapar.'));
  if (b.length > 128) B.add(128, Math.min(4, b.length - 128), 'sig', t('DICOM prefix', 'DICOM öneki'), r.str(128, 4), t('The four letters “DICM” mark a DICOM Part 10 file.', '“DICM” dört harfi DICOM Part 10 dosyasını işaretler.'));
  if (b.length < 132) return cut();

  // the File Meta Information is always explicit VR little endian
  let p = dataset(132, b.length, 0, true);
  if (ts === '1.2.840.10008.1.2') explicit = false;
  if (ts === '1.2.840.10008.1.2.2') [r, le] = [reader(b, false), false];
  if (ts === '1.2.840.10008.1.2.1.99' && p < b.length) {
    // shortcut: the deflated data set is one field, not inflated and walked; upgrade if such files turn up
    B.group(t('Deflated data set', 'Deflate ile sıkıştırılmış veri kümesi'));
    B.add(p, b.length - p, 'dat', t('Deflated data set', 'Deflate ile sıkıştırılmış veri kümesi'), by(b.length - p), t('Raw DEFLATE stream of the explicit VR little-endian data set.', 'Açık VR little-endian veri kümesinin ham DEFLATE akışı.'));
    return;
  }
  p = dataset(p, b.length, 0);
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last element that do not start a data element.', 'Son öğeden sonra bir veri öğesi başlatmayan byte’lar.'));
    B.trailing();
  }
}
