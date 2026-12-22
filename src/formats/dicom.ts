import { at, by, hx, reader, typed } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { size } from '../core/model';

/** Elements, items and fragments mapped one by one; the rest of the file is one field. */
const MAX_ELEMENTS = 5_000;
/** Sequences nested deeper than this are one field. */
const MAX_DEPTH = 64;
const UNDEF = 0xffffffff;
/** Flags of a container in skim(): undefined length, a sequence, encapsulated pixel data, implicit VR inside UN; none of SEQ and FRAG is a data set. */
const [OPEN, SEQ, FRAG, IMP] = [1, 2, 4, 8];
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

/** Decoder labels of the sets Specific Character Set names (PS3.3 C.12.1.1.2), by ISO registration number; '' is Latin-1, which is how every other string is read. */
const CHARSETS = new Map([
  ['192', 'utf-8'], ['GB18030', 'gb18030'], ['GBK', 'gbk'], ['100', ''], ['101', 'iso-8859-2'], ['109', 'iso-8859-3'], ['110', 'iso-8859-4'],
  ['144', 'iso-8859-5'], ['127', 'iso-8859-6'], ['126', 'iso-8859-7'], ['138', 'iso-8859-8'], ['148', 'windows-1254'],
  ['203', 'iso-8859-15'], ['166', 'windows-874'], ['13', 'shift_jis'], ['149', 'euc-kr'], ['58', 'gbk'],
]);
/** Escape sequences, without ESC, that set G0: ASCII, JIS X 0201 romaji, JIS X 0208 and JIS X 0212 (tables C.12-3 and C.12-4). */
const TO_G0 = new Set(['(B', '(J', '$B', '$(D']);
/** Escape sequences that set G1, with the set each one names. */
const TO_G1 = new Map([
  ['-A', '100'], ['-B', '101'], ['-C', '109'], ['-D', '110'], ['-L', '144'], ['-G', '127'], ['-F', '126'], ['-H', '138'], ['-M', '148'],
  ['-b', '203'], [')I', '13'], ['-T', '166'], ['$)C', '149'], ['$)A', '58'],
]);
/** The VRs whose text follows it; codes, dates, numbers and UIDs keep the default repertoire. */
const TEXT = new Set(['LO', 'LT', 'PN', 'SH', 'ST', 'UC', 'UT']);
/** The VRs with a single value, where the byte 5C is a character and not the delimiter between values. */
const ONE = new Set(['LT', 'ST', 'UT']);
type Text = (v: Uint8Array, vr: string, cut: boolean) => string;

/** The two characters of JIS X 0201 romaji that differ from ASCII. */
const romaji = (s: string, vr: string) => s.replace(/~/g, '‾').replace(/\\/g, ONE.has(vr) ? '¥' : '\\');
/** Bytes no active set gives a character for, written as PS3.5 6.1.2.3 suggests: G\374nther. */
const octal = (v: ArrayLike<number>) => Array.from(v, (c) => '\\' + c.toString(8).padStart(3, '0')).join('');
const glyph = (label: string, v: number[]) => {
  const s = new TextDecoder(label).decode(new Uint8Array(v));
  return s.includes('\ufffd') ? '' : s;
};
const graphic = (c: number) => c > 0x20 && c < 0x7f;

/** Text with ISO 2022 code extensions (PS3.5 6.1.2.5): escape sequences set G0 (bytes below 80) and G1 (the others), and the first value’s sets come back at each delimiter. */
function iso2022(v: Uint8Array, first: string, vr: string, cut: boolean) {
  const start = [first === '13' ? '(J' : '(B', CHARSETS.get(first)] as const;
  let [g0, g1]: readonly [string, string | undefined] = start;
  let out = '';
  for (let i = 0; i < v.length; ) {
    const c = v[i]!;
    if (c === 0x1b) {
      const s = String.fromCharCode(...v.subarray(i + 1, i + 4));
      const esc = [s.slice(0, 2), s].find((x) => TO_G0.has(x) || TO_G1.has(x));
      if (!esc && cut && i + 4 > v.length) break;
      if (!esc) (out += octal([c])), ([g0, g1] = ['(B', undefined]);
      else if (TO_G0.has(esc)) g0 = esc;
      else g1 = CHARSETS.get(TO_G1.get(esc)!);
      i += 1 + (esc?.length ?? 0);
      continue;
    }
    const high = c & 0x80;
    const two = graphic(c & 0x7f) && (high ? g1 === 'euc-kr' || g1 === 'gbk' : g0[0] === '$');
    // two bytes first: 5C, 5E and 3D inside a character are not delimiters
    if (two) {
      const d = v[i + 1];
      if (d === undefined && cut) break;
      if (d !== undefined && (d & 0x80) === high && graphic(d & 0x7f)) {
        const pair = [c | 0x80, d | 0x80];
        out += glyph(high ? g1! : 'euc-jp', g0 === '$(D' && !high ? [0x8f, ...pair] : pair) || octal([c, d]);
        i += 2;
        continue;
      }
    }
    i++;
    const ch = String.fromCharCode(c);
    if (c < 0x20 || (c === 0x5c && !ONE.has(vr)) || (vr === 'PN' && (c === 0x5e || c === 0x3d))) (out += ch), ([g0, g1] = start);
    else if (two || (high && (c < 0xa0 || g1 === undefined))) out += octal([c]);
    else if (high) out += g1 ? glyph(g1, [c]) || octal([c]) : ch;
    else out += g0 === '(J' ? romaji(ch, vr) : ch;
  }
  return out;
}

/** How text is read under a value of (0008,0005); undefined is the default repertoire. */
function charset(value: string): Text | undefined {
  const all = value.split('\\').map((x) => x.replace(/[\0 ]+$/, '').trim());
  const one = all[0]!;
  const ir = /^ISO(?:_| 2022 )IR (\d+)$/.exec(one)?.[1] ?? one;
  const label = CHARSETS.get(ir);
  // UTF-8, GB18030 and GBK do not allow code extensions
  if ((all.length > 1 || one.startsWith('ISO 2022 ')) && !['192', 'GB18030', 'GBK'].includes(ir)) return (v, vr, cut) => iso2022(v, ir, vr, cut);
  if (!label) return undefined;
  return (v, vr, cut) => {
    const s = new TextDecoder(label).decode(v, { stream: cut });
    return ir === '13' ? romaji(s, vr) : s;
  };
}
const IMPLICIT = '1.2.840.10008.1.2';
const DEFLATED = '1.2.840.10008.1.2.1.99';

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
  // the size and the text decoder of the data set being read; an item has its own size and inherits the decoder
  let img = { rows: 0, cols: 0, bits: 0 };
  let text: Text | undefined;
  /** Said at the next tag: the item or sequence before it was not closed. */
  let open = '';
  const noItemEnd = t('no item delimiter (FFFE,E00D) before it', 'öncesinde öğe sınırlayıcı (FFFE,E00D) yok');
  const noSeqEnd = t('no sequence delimiter (FFFE,E0DD) before it', 'öncesinde dizi sınırlayıcı (FFFE,E0DD) yok');
  const cut = () => B.short(b.length);
  const vrLabel = (vr: string) => (VRS[vr] ? `${vr} · ${t(...VRS[vr])}` : JSON.stringify(vr));
  const label = (tag: number) => {
    const info = TAGS.get(tag);
    return info ? t(info[2], info[3]) : !(tag & 0xffff) ? t('Group Length', 'Grup uzunluğu') : (tag >>> 16) & 1 ? t('Private attribute', 'Özel öznitelik') : t('Unknown attribute', 'Bilinmeyen öznitelik');
  };

  // read-order tour: a reader walks the top level in file order, so steps are taken as dataset() passes each element
  const KEYS = new Set([0x00080060, 0x00100010, 0x00100020, 0x0020000d, 0x00280002, 0x00280008, 0x00280010, 0x00280011, 0x00280100, 0x00280103]);
  const done = new Set<number>();
  let on = true;
  let skip = 0;
  let from = 0;
  let last = 132;
  let lastS = 132;
  let metaEnd = -1;
  let cutNote = '';
  let wasCut = false;
  let sqItems = 0;
  let samples = 0;
  let ybr422 = false;
  let frames = 0;
  // first Rows, Columns, Bits Allocated as US, the values the tour shows (the field view keeps the last ones)
  const px = { rows: 0, cols: 0, bits: 0 };
  let moreAt = -1;
  let shut = -1;
  let glBad = false;
  let tsFirst = -1;
  let tsLast = -1;
  // toLocaleString is slow, and below 1000 it is the plain number in both languages
  const num = (x: number | bigint) => (x < 1000 ? String(x) : t(x.toLocaleString('en'), x.toLocaleString('tr')));
  const over = () => (skip ? t(`Step over ${skip === 1 ? '1 more element' : `${num(skip)} more elements`} from ${hx(from)}. `, `${hx(from)} konumundan başlayan ${num(skip)} öğeyi daha geç. `) : '');
  const step = (o: number, n: number, say: string) => {
    B.step(o, n, over() + say);
    skip = 0;
  };
  const left = (n: number) => (n === 1 ? 'only 1 byte is left' : `only ${size(t, n)} are left`);
  const cutSay = (L: number, n: number) => t(` It declares ${size(t, L)}, but ${left(n)}: the file is cut.`, ` ${size(t, L)} bildiriyor ama yalnızca ${size(t, n)} kaldı: dosya yarıda kesilmiş.`);

  const capSay = (o: number, rest: string, restTr: string) => t(`This page maps only the first ${num(MAX_ELEMENTS)} elements one by one; ${rest}, from ${hx(o)} to the end, is not mapped one by one.`, `Bu sayfa yalnızca ilk ${num(MAX_ELEMENTS)} öğeyi tek tek gösterir; ${restTr}, ${hx(o)} konumundan sona kadar tek tek gösterilmez.`);
  const headCut = (n: number) => t(`At ${hx(b.length - n)}, ${left(n)}: too few for a tag and a length, so the file is cut inside an element header.`, `${hx(b.length - n)} konumunda yalnızca ${size(t, n)} kaldı: etiket ve uzunluk için az; dosya bir öğe başlığının içinde kesilmiş.`);

  function sequenceEnd(s: number, q: number, e: number, rd: Reader, k: number) {
    const its = t(k === 1 ? '1 item' : `${num(k)} items`, `${num(k)} öğe`);
    if (moreAt >= 0) {
      on = false;
      return step(moreAt, b.length - moreAt, capSay(moreAt, 'the rest of the sequence', 'dizinin geri kalanı') + t(' Pixel Data (7FE0,0010) is not among the mapped elements.', ' Piksel verisi (7FE0,0010) gösterilen öğeler arasında yok.'));
    }
    if (e === shut) return step(e - 8, 8, t(`After ${its}, the sequence delimiter (FFFE,E0DD) at ${hx(e - 8)} closes it; the data set goes on at ${hx(e)}.`, `${its}den sonra ${hx(e - 8)} konumundaki dizi sınırlayıcı (FFFE,E0DD) diziyi kapatır; veri kümesi ${hx(e)} konumunda sürer.`));
    wasCut ||= e === b.length;
    if (e === b.length) return step(s, b.length - s, t(`The file ends at ${hx(b.length)} after ${its}, before the sequence delimiter (FFFE,E0DD): the sequence is cut.`, `Dosya ${its}den sonra, dizi sınırlayıcıdan (FFFE,E0DD) önce ${hx(b.length)} konumunda bitiyor: dizi yarıda kesilmiş.`));
    // fewer than 8 bytes left: the closing step names the cut header
    if (e + 8 <= b.length) step(e, 4, t(`After ${its}, the tag at ${hx(e)} is ${tagText(rd.u16(e), rd.u16(e + 2))}, not the sequence delimiter (FFFE,E0DD): the sequence is not closed, and the data set goes on there.`, `${its}den sonra ${hx(e)} konumundaki etiket ${tagText(rd.u16(e), rd.u16(e + 2))}; dizi sınırlayıcı (FFFE,E0DD) değil: dizi kapanmıyor, veri kümesi orada sürer.`));
  }

  function pixel(s: number, q: number, e: number, vr: string, L: number, cut: string) {
    if (L === UNDEF) return encap(s, q, e);
    const have = px.rows && px.cols && px.bits && frames >= 0;
    let sum = '';
    if (have) {
      const f = frames ? [frames] : [];
      // PS3.3 C.7.6.3.1.2: two Y share one CB and one CR, so native YBR_FULL_422 takes 2 samples per pixel, not the 3 it declares
      const half = ybr422 && samples === 3;
      const xs = [px.rows, px.cols, ...f, half ? 2 : samples || 1, px.bits];
      const all = xs.reduce((a, x) => a * BigInt(x), 1n);
      const want = (all + 7n) / 8n;
      const ok = BigInt(L) === want ? t(': it matches.', ': eşleşiyor.') : BigInt(L) === want + 1n && want & 1n ? t(': it matches, plus one pad byte that keeps the length even.', ': eşleşiyor; artı uzunluğu çift tutan bir dolgu byte’ı.') : t(`, but the element declares ${size(t, L)}: they do not match.`, `; ama öğe ${size(t, L)} bildiriyor: eşleşmiyorlar.`);
      sum = t(
        ` Rows × Columns${f.length ? ' × Number of Frames' : ''} × ${half ? '2 (YBR_FULL_422 stores two samples per pixel, although Samples per Pixel is 3)' : 'Samples per Pixel'} × Bits Allocated / 8 = ${xs.map(num).join(' × ')} / 8 = ${num(want)}${all % 8n ? ', rounded up' : ''}`,
        ` Satır × Sütun${f.length ? ' × Kare sayısı' : ''} × ${half ? '2 (piksel başına örnek 3 olsa da YBR_FULL_422 piksel başına iki örnek saklar)' : 'Piksel başına örnek'} × Ayrılan bit / 8 = ${xs.map(num).join(' × ')} / 8 = ${num(want)}${all % 8n ? ', yukarı yuvarlanmış' : ''}`,
      ) + ok + (samples ? '' : t(' Samples per Pixel is missing, 0 or not a US value, so this counts 1.', ' Piksel başına örnek yok, 0 ya da US değeri değil; burada 1 sayıldı.'));
    } else sum = frames < 0
      ? t(' Number of Frames is not a positive whole number, so the expected length cannot be worked out.', ' Kare sayısı pozitif bir tamsayı değil; beklenen uzunluk hesaplanamaz.')
      : t(' Rows, Columns or Bits Allocated is missing before it, 0 or not a US value, so the expected length cannot be worked out.', ' Satır, sütun ya da ayrılan bit ondan önce yok, 0 ya da US değeri değil; beklenen uzunluk hesaplanamaz.');
    const vrs = explicit ? vr + ', ' : '';
    step(s, e - s, t(`Read Pixel Data (7FE0,0010) at ${hx(s)}: ${vrs}${size(t, L)} of native pixels from ${hx(q)}.`, `${hx(s)} konumundaki piksel verisini (7FE0,0010) oku: ${vrs}${hx(q)} konumundan başlayan ${size(t, L)}’lık ham piksel.`)
      + sum + cut + (!cut && e === b.length ? t(' It runs to the end of the file.', ' Dosyanın sonuna kadar sürer.') : ''));
  }

  /** Encapsulated pixel data: walks the items again, each step at least 8 bytes, so it is bounded by the file. */
  function encap(s: number, q: number, e: number) {
    step(s, q - s, t(
      `Read Pixel Data (7FE0,0010) at ${hx(s)}: it has undefined length (FFFFFFFF), so the pixels are encapsulated. Items (FFFE,E000) follow: first the Basic Offset Table, then one per compressed fragment.`,
      `${hx(s)} konumundaki piksel verisini (7FE0,0010) oku: uzunluğu tanımsız (FFFFFFFF); yani pikseller kapsüllenmiş. Ardından (FFFE,E000) öğeleri gelir: önce temel ofset tablosu, sonra sıkıştırılmış her parça için bir öğe.`,
    ));
    let p = q;
    let k = 0;
    let sum = 0;
    let f0 = -1;
    let lost = '';
    let pi = s;
    while (p + 8 <= e && r.u16(p) === 0xfffe && r.u16(p + 2) === 0xe000) {
      const L = r.u32(p + 4);
      const n = Math.min(L, e - p - 8);
      if (L > n) lost = cutSay(L, n);
      pi = p;
      if (p === q) {
        step(p, 8 + n, t(`The first item, at ${hx(p)}, is the Basic Offset Table.`, `${hx(p)} konumundaki ilk öğe temel ofset tablosudur.`) + (!L
          ? t(' Its length is 0, so it gives no frame offsets.', ' Uzunluğu 0; yani kare ofseti vermez.')
          : t(` Its ${size(t, L)} hold ${num(Math.floor(L / 4))} 32-bit offset${L >> 2 === 1 ? '' : 's'}, one per frame, measured from the first fragment’s item tag.`, ` ${size(t, L)}’ı, her kare için bir tane olmak üzere, ilk parçanın öğe etiketinden ölçülen ${num(Math.floor(L / 4))} adet 32 bitlik ofset tutar.`)
            + (L % 4 ? t(' Its length is not a multiple of 4.', ' Uzunluğu 4’ün katı değil.') : '')) + lost);
      } else {
        if (f0 < 0) f0 = p;
        k++;
        sum += n;
      }
      p += 8 + n;
    }
    if (k) step(f0, p - f0, t(`Then ${k === 1 ? '1 fragment' : `${num(k)} fragments`} from ${hx(f0)} to ${hx(p)} ${k === 1 ? 'holds' : 'hold'} ${size(t, sum)} of compressed data.`, `Ardından ${hx(f0)} ile ${hx(p)} arasındaki ${num(k)} parça ${size(t, sum)} sıkıştırılmış veri tutar.`) + lost);
    const none = p === q ? t(' No item follows, not even the Basic Offset Table that PS3.5 requires.', ' Ardından hiç öğe gelmiyor; PS3.5’in istediği temel ofset tablosu bile yok.') : '';
    if (p + 8 <= e && r.u16(p) === 0xfffe && r.u16(p + 2) === 0xe0dd) return step(p, 8, t(`The sequence delimiter (FFFE,E0DD) at ${hx(p)} ends the pixel data.`, `${hx(p)} konumundaki dizi sınırlayıcı (FFFE,E0DD) piksel verisini bitirir.`) + none);
    if (p + 8 <= b.length) return step(p, 4, t(`The tag at ${hx(p)} is ${tagText(r.u16(p), r.u16(p + 2))}, neither an item nor the sequence delimiter (FFFE,E0DD): the pixel data is not closed.`, `${hx(p)} konumundaki etiket ${tagText(r.u16(p), r.u16(p + 2))}; ne öğe ne de dizi sınırlayıcı (FFFE,E0DD): piksel verisi kapanmıyor.`) + none);
    // fewer than 8 bytes left: the closing step names the cut item header
    if (!lost && p === b.length) step(pi, p - pi, t(`The file ends at ${hx(p)} before the sequence delimiter (FFFE,E0DD): the pixel data is cut.`, `Dosya, dizi sınırlayıcıdan (FFFE,E0DD) önce ${hx(p)} konumunda bitiyor: piksel verisi yarıda kesilmiş.`));
  }

  /** Notes one top-level element [s, e): a step if a reader acts on it, otherwise one more element passed over. */
  function seen(s: number, e: number, items: number) {
    last = e;
    lastS = s;
    if (!on) return;
    const len = b.length;
    const g = r.u16(s);
    const tag = g * 0x10000 + r.u16(s + 2);
    const tx = tagText(g, tag & 0xffff);
    const long = explicit && LONG.has(r.str(s + 4, 2));
    const q = s + (long ? 12 : 8);
    if (q > len) {
      wasCut = true;
      cutNote = t(` The last one, at ${hx(s)}, is cut inside its header.`, ` ${hx(s)} konumundaki sonuncusu başlığının içinde kesilmiş.`);
      if (!skip) from = s;
      skip++;
      return;
    }
    const vr = explicit ? r.str(s + 4, 2) : (TAGS.get(tag)?.[1] ?? 'UN');
    const L = long ? r.u32(s + 8) : explicit ? r.u16(s + 6) : r.u32(s + 4);
    const n = e - q;
    const cut = L !== UNDEF && L > n ? cutSay(L, n) : '';
    if (cut) wasCut = true;
    const odd = L !== UNDEF && L & 1 ? t(` Its length, ${num(L)}, is odd, which PS3.5 does not allow.`, ` Uzunluğu (${num(L)}) tek sayı; PS3.5 buna izin vermez.`) : '';
    const name = label(tag);
    const read = (tail = '') => step(s, e - s, t(`Read ${name} ${tx} at ${hx(s)}: ${show(vr, q, n, tag, TAGS.get(tag)?.[4])}.`, `${hx(s)} konumundaki ${tx} ${name} öğesini oku: ${show(vr, q, n, tag, TAGS.get(tag)?.[4])}.`) + tail + odd + cut);
    const us = vr === 'US' && n >= 2 ? r.u16(q) : -1;
    const first = !done.has(tag);
    done.add(tag);

    if (tag === 0x00020010) {
      if (first) tsFirst = s;
      tsLast = s;
    }
    if (g === 2) {
      if (tag === 0x00020000 && s === 132 && first) {
        glBad = true;
        if (vr === 'UL' && n >= 4) {
          glBad = false;
          metaEnd = e + r.u32(q);
          return step(s, e - s, t(
            `Read the first meta element at ${hx(s)}, (0002,0000) File Meta Information Group Length: ${num(r.u32(q))}. It counts the bytes after it, so the meta group ends at ${hx(e)} + ${num(r.u32(q))} = ${hx(metaEnd)}.`,
            `${hx(s)} konumundaki ilk meta öğeyi, (0002,0000) dosya meta bilgisi grup uzunluğunu oku: ${num(r.u32(q))}. Bu sayı kendisinden sonraki byte’ları sayar; meta grubu ${hx(e)} + ${num(r.u32(q))} = ${hx(metaEnd)} konumunda biter.`,
          ) + cut);
        }
        return read(t(' It is not a whole 4-byte UL, so the meta group is read until the group number changes.', ' Tam bir 4 byte’lık UL değil; meta grubu grup numarası değişene dek okunur.'));
      }
      if (tag === 0x00020010 && first) return read(t(' It decides how everything after the meta group is read.', ' Meta grubundan sonraki her şeyin nasıl okunacağını bu belirler.'));
    } else if (tag === PIXEL && first) {
      return pixel(s, q, e, vr, L, cut);
    } else if (KEYS.has(tag) && first) {
      if (tag === 0x00280002) samples = Math.max(us, 0);
      if (tag === 0x00280008) frames = /^ *\d{1,9} *\0?$/.test(r.str(q, Math.min(n, 12))) ? parseInt(r.str(q, Math.min(n, 12))) || -1 : -1;
      if (tag === 0x00280010) px.rows = Math.max(us, 0);
      if (tag === 0x00280011) px.cols = Math.max(us, 0);
      if (tag === 0x00280100) px.bits = Math.max(us, 0);
      return read(
        tag === 0x00280100 && us > 0 ? t(` Each sample takes ${num(us)} bit${us === 1 ? '' : 's'} in Pixel Data.`, ` Piksel verisinde her örnek ${num(us)} bit tutar.`)
        : tag === 0x00280103 && us >= 0 ? (us === 0 ? t(' 0 means unsigned samples.', ' 0, işaretsiz örnekler demektir.') : us === 1 ? t(' 1 means two’s complement (signed) samples.', ' 1, ikiye tümleyen (işaretli) örnekler demektir.') : t(' PS3.3 allows only 0 (unsigned) or 1 (signed).', ' PS3.3 yalnızca 0’a (işaretsiz) ya da 1’e (işaretli) izin verir.'))
        : '',
      );
    } else if (L === UNDEF && !done.has(-1)) {
      done.add(-1);
      step(s, q - s, t(
        `${name} ${tx} at ${hx(s)} has undefined length (FFFFFFFF): read its items, each opened by (FFFE,E000), until the sequence delimiter (FFFE,E0DD).`,
        `${hx(s)} konumundaki ${tx} ${name} öğesinin uzunluğu tanımsız (FFFFFFFF): (FFFE,E000) ile açılan öğelerini (FFFE,E0DD) dizi sınırlayıcısına kadar oku.`,
      ));
      return sequenceEnd(s, q, e, vr === 'UN' ? LE : r, items);
    }
    const sq = L === UNDEF && e === len && e !== shut;
    if (cut) cutNote = t(` The last one, at ${hx(s)}, declares ${size(t, L)}, but ${left(n)}: the file is cut.`, ` Sonuncusu (${hx(s)}) ${size(t, L)} bildiriyor ama yalnızca ${size(t, n)} kaldı: dosya yarıda kesilmiş.`);
    else if (sq) {
      wasCut = true;
      cutNote = t(` The last one, at ${hx(s)}, has undefined length, and the file ends before its delimiter: the file is cut.`, ` Sonuncusu (${hx(s)}) tanımsız uzunlukta ve dosya sınırlayıcısından önce bitiyor: dosya yarıda kesilmiş.`);
    }
    if (tag === 0x00280004) ybr422 ||= r.str(q, Math.min(n, 16)).replace(/[\0 ]+$/, '') === 'YBR_FULL_422';
    if (!skip) from = s;
    skip++;
  }

  /** The value as text: strings trimmed, UIDs named, numbers with units, short binaries as hex. */
  function show(vr: string, o: number, n: number, tag: number, unit?: string) {
    if (!n) return t('(empty)', '(boş)');
    if (STRS.has(vr)) {
      const k = Math.min(n, 200);
      // stream: a character that the 200-byte excerpt cuts in half is left out
      const raw = text && TEXT.has(vr) ? text(b.subarray(o, o + k), vr, n > k) : r.str(o, k);
      const s = raw.replace(/[\0 ]+$/, '');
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
          : vr === 'FL' ? typed(t, dv.getFloat32(q, le), (x) => String(+x.toPrecision(7)))
          : vr === 'FD' ? typed(t, dv.getFloat64(q, le))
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

  const unclosed = () => (open ? ` · ${open}` : '');

  /** Item and delimiter headers: a (FFFE,xxxx) tag and a 32-bit length, never a VR. */
  function marker(p: number, name: string, len: string) {
    B.add(p, 4, 'hdr', t('Item tag', 'Öğe etiketi'), tagText(0xfffe, r.u16(p + 2)) + unclosed(), name);
    if (open) B.bad('warn');
    open = '';
    B.add(p + 4, 4, 'len', t('Item length', 'Öğe uzunluğu'), len);
  }

  /** The elements, items or fragments past the cap, up to `z`, as one field. */
  function more(p: number, z: number) {
    if (moreAt < 0) moreAt = p;
    B.group(t('More elements', 'Diğer öğeler'));
    B.add(p, z - p, 'dat', t('More elements', 'Diğer öğeler'), by(z - p), t(`Only the first ${MAX_ELEMENTS} elements are mapped one by one.`, `Yalnızca ilk ${MAX_ELEMENTS} öğe tek tek gösterilir.`));
    return z;
  }

  /**
   * Walks what is not mapped one by one, so its end and a cut are still found: from p to where the container that p is in
   * ends, before its delimiter. Containers wait on a list, not on the call stack, and every turn moves on or closes one.
   */
  function skim(p: number, end: number, base: number): number {
    // two numbers per container: its end, and its flags
    const st = [end, base];
    while (st.length) {
      const f = st[st.length - 1]!;
      const z = st[st.length - 2]!;
      const inner = st.length > 2;
      /** Leaves the container; one of defined length ends where its length says. */
      const close = (at: number) => {
        st.length -= 2;
        return f & OPEN || !inner ? at : z;
      };
      if (p + 8 > z) {
        if (f & OPEN && z === b.length) return cut(), p;
        p = close(p);
        continue;
      }
      const rd = f & IMP ? LE : r;
      const g = rd.u16(p);
      const e = rd.u16(p + 2);
      if (f & (SEQ | FRAG)) {
        if (g !== 0xfffe || (e !== 0xe000 && (e !== 0xe0dd || !inner))) p = close(p);
        else if (e === 0xe0dd) p = close(p + 8);
        else {
          const L = rd.u32(p + 4);
          p += 8;
          if (L !== UNDEF && L > z - p && z === b.length) return cut(), z;
          if (f & FRAG) p = Math.min(p + L, z);
          else st.push(L === UNDEF ? z : Math.min(p + L, z), (f & IMP) | (L === UNDEF ? OPEN : 0));
        }
      } else if (g === 0xfffe) p = close(inner && f & OPEN && e === 0xe00d ? p + 8 : p);
      else {
        const vr = f & IMP || !explicit ? '' : rd.str(p + 4, 2);
        const long = LONG.has(vr);
        const q = p + (long ? 12 : 8);
        if (q > z) {
          if (z === b.length) return cut(), z;
          p = z;
          continue;
        }
        const L = long ? rd.u32(p + 8) : vr ? rd.u16(p + 6) : rd.u32(p + 4);
        if (L === UNDEF) st.push(z, OPEN | (g === 0x7fe0 && e === 0x10 ? FRAG : SEQ) | (f & IMP) | (vr === 'UN' ? IMP : 0));
        else if (L > z - q && z === b.length) return cut(), z;
        p = L === UNDEF ? q : Math.min(q + L, z);
      }
    }
    return p;
  }

  /** Data elements from p up to end; stops at a group change in the meta group and at any (FFFE,xxxx) marker. */
  function dataset(p: number, end: number, depth: number, meta = false): number {
    while (p + 8 <= end) {
      const g = r.u16(p);
      if ((meta && g !== 2) || g === 0xfffe) return p;
      if (count++ >= MAX_ELEMENTS) {
        if (meta) return more(p, end);
        p = more(p, skim(p, end, 0));
        continue;
      }
      const s = p;
      const k = sqItems;
      p = element(p, end, depth);
      if (!depth) seen(s, p, sqItems - k);
    }
    if (p < end) {
      B.group(t('Truncated element', 'Kesik öğe'));
      B.add(p, end - p, 'hdr', t('Truncated element header', 'Kesik öğe başlığı'), by(end - p), t('Fewer than 8 bytes left: not enough for a tag and a length.', '8 byte’tan az kaldı: etiket ve uzunluk için yetmez.'));
      if (end === b.length) cut();
      p = end;
    }
    return p;
  }

  /** An undefined-length item or sequence ran out at p with no delimiter: the file is cut there, or the next tag closes it wrongly. */
  function ranOut(p: number, end: number, why: string) {
    if (end === b.length && p + 8 > end) cut();
    else open = why;
  }

  /** Items of a sequence; returns after the sequence delimiter or the last item that fits. `undef`: only that delimiter ends it. */
  function items(p: number, end: number, depth: number, undef: boolean): number {
    const pre = '> '.repeat(depth + 1);
    let i = 0;
    while (p + 8 <= end) {
      if (r.u16(p) !== 0xfffe) break;
      const e = r.u16(p + 2);
      if (e === 0xe0dd) {
        B.group('> '.repeat(depth) + t('Sequence delimiter', 'Dizi sınırlayıcı'));
        marker(p, t('Sequence delimitation item: ends a sequence of undefined length.', 'Dizi sınırlama öğesi: uzunluğu tanımsız diziyi bitirir.'), by(r.u32(p + 4)));
        if (!depth) shut = p + 8;
        return p + 8;
      }
      if (e !== 0xe000) break;
      if (count++ >= MAX_ELEMENTS) {
        p = more(p, skim(p, end, SEQ | (undef ? OPEN : 0)));
        continue;
      }
      const len = r.u32(p + 4);
      if (!depth) sqItems++;
      B.group(pre + t(`Item ${++i}`, `Öğe ${i}`));
      marker(p, t('Item: a nested data set inside a sequence.', 'Öğe: dizinin içindeki iç içe veri kümesi.'), len === UNDEF ? t('undefined (until an item delimiter)', 'tanımsız (öğe sınırlayıcıya kadar)') : by(len));
      p += 8;
      if (len === UNDEF) {
        p = nested(p, end, depth + 1);
        if (p + 8 <= end && r.u16(p) === 0xfffe && r.u16(p + 2) === 0xe00d) {
          B.group(pre + t('Item delimiter', 'Öğe sınırlayıcı'));
          marker(p, t('Item delimitation item: ends an item of undefined length.', 'Öğe sınırlama öğesi: uzunluğu tanımsız öğeyi bitirir.'), by(r.u32(p + 4)));
          p += 8;
        } else ranOut(p, end, noItemEnd);
      } else {
        if (len > end - p) {
          B.bad(end === b.length);
          if (end === b.length) cut();
        }
        const z = p + Math.min(len, end - p);
        p = rest(nested(p, z, depth + 1), z);
      }
    }
    if (undef) ranOut(p, end, noSeqEnd);
    return p;
  }

  /** The data set of one item: its image size is its own, its character set the outer one until it names another. */
  function nested(p: number, end: number, depth: number): number {
    const outer = [img, text] as const;
    img = { rows: 0, cols: 0, bits: 0 };
    p = dataset(p, end, depth);
    [img, text] = outer;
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
      if (count++ >= MAX_ELEMENTS) {
        p = more(p, skim(p, end, FRAG | OPEN));
        continue;
      }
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
    ranOut(p, end, noSeqEnd);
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
    const name = label(tag);
    B.group(`${'> '.repeat(depth)}${tagText(g, e)} ${name}`);
    B.add(p, 4, 'hdr', t('Tag', 'Etiket'), tagText(g, e) + unclosed(), t('Group and element number, two 16-bit values; odd groups are private.', 'Grup ve öğe numarası, iki 16 bitlik değer; tek numaralı gruplar özeldir.'));
    if (open) B.bad('warn');
    open = '';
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
    B.add(lo, q - lo, 'len', t('Length', 'Uzunluk'), (len === UNDEF ? t('undefined (until a sequence delimiter)', 'tanımsız (dizi sınırlayıcıya kadar)') : by(len)) + (noTs ? t(' · implicit VR, but no Transfer Syntax UID says so', ' · örtük VR, ama bunu söyleyen bir aktarım sözdizimi UID’si yok') : ''), lenDesc);
    if (noTs) B.bad('warn');
    noTs = false;

    if (len === UNDEF) {
      if (tag === PIXEL) return fragments(q, end, depth);
      // an UN element of undefined length holds an implicit VR little-endian sequence (PS3.5 6.2.2)
      const saved = [r, le, explicit] as const;
      if (vr === 'UN') [r, le, explicit] = [LE, true, false];
      const z = items(depth >= MAX_DEPTH ? deep(q, skim(q, end, SEQ | OPEN)) : q, end, depth, true);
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
      return rest(items(q, q + n, depth, false), q + n);
    }
    if (n) {
      const k = STRS.has(vr) ? 'str' : (tag & 0xffff) === 0 && vr === 'UL' ? 'len' : NUMS[vr] ? 'hdr' : 'dat';
      const odd = mixed && tag === 0x00020010 && ![IMPLICIT, DEFLATED].includes(LE.str(q, Math.min(n, 200)).replace(/[\0 ]+$/, ''));
      B.add(q, n, k, tag === PIXEL ? t('Pixel data', 'Piksel verisi') : t('Value', 'Değer'), show(vr, q, n, tag, info?.[4]) + (odd ? t(' · but the data set is implicit VR', ' · ama veri kümesi örtük VR') : ''), tag === PIXEL ? t('Uncompressed pixels, row by row; Bits Allocated bits per sample.', 'Satır satır sıkıştırmasız pikseller; örnek başına Bits Allocated kadar bit.') : '');
      if (odd) B.bad('warn');
    }
    if (vr === 'US' && n >= 2) {
      const v = dv.getUint16(q, le);
      if (tag === 0x00280010) img.rows = v;
      if (tag === 0x00280011) img.cols = v;
      if (tag === 0x00280100) img.bits = v;
    }
    if (tag === 0x00080005) text = charset(r.str(q, Math.min(n, 200)));
    if (tag === 0x00020010) ts = r.str(q, Math.min(n, 200)).replace(/[\0 ]+$/, '');
    return q + n;
  }

  function deep(p: number, z: number) {
    if (p < z) B.add(p, z - p, 'dat', t('Nested sequence', 'İç içe dizi'), by(z - p), t(`Sequences deeper than ${MAX_DEPTH} levels are one field.`, `${MAX_DEPTH} düzeyden derin diziler tek alandır.`));
    return z;
  }

  /** Where the group number stops being 0002: the start of the data set. */
  function metaStop() {
    let p = 132;
    while (p + 12 <= b.length && LE.u16(p) === 2) p += LONG.has(LE.str(p + 4, 2)) ? 12 + LE.u32(p + 8) : 8 + LE.u16(p + 6);
    return p;
  }

  /** The element at p has no VR letters, its 32-bit length right after the tag fits the file, and what follows it is an item or a higher tag with a length that fits; one damaged VR in explicit data does not pass. */
  function implicitAt(p: number) {
    if (p + 8 > b.length || /^[A-Z]{2}$/.test(LE.str(p + 4, 2))) return false;
    const L = LE.u32(p + 4);
    const tag = (o: number) => LE.u16(o) * 0x10000 + LE.u16(o + 2);
    const q = p + 8 + (L === UNDEF ? 0 : L);
    if (LE.u16(p) === 0xfffe || q > b.length) return false;
    if (q + 8 > b.length) return true;
    if (L === UNDEF) return LE.u16(q) === 0xfffe;
    const next = LE.u32(q + 4);
    return LE.u16(q) !== 0xfffe && tag(q) > tag(p) && (next === UNDEF || next <= b.length - q - 8);
  }

  B.group(t('Preamble', 'Önsöz (preamble)'));
  const pre = Math.min(128, b.length);
  if (pre) B.add(0, pre, 'dat', t('Preamble', 'Önsöz (preamble)'), b.subarray(0, pre).every((x) => !x) ? t(`${pre} zero bytes`, `${pre} sıfır byte`) : by(pre), t('128 bytes for application use, usually zero; a TIFF header here lets one file be both TIFF and DICOM.', 'Uygulamaya ayrılmış 128 byte, çoğu zaman sıfır; buraya yazılan bir TIFF başlığı dosyayı hem TIFF hem DICOM yapar.'));
  if (b.length > 128) B.add(128, Math.min(4, b.length - 128), 'sig', t('DICOM prefix', 'DICOM öneki'), r.str(128, 4), t('The four letters “DICM” mark a DICOM Part 10 file.', '“DICM” dört harfi DICOM Part 10 dosyasını işaretler.'));
  if (b.length < 128) B.step(0, b.length, t(`The file is only ${size(t, b.length)} long: shorter than the 128-byte preamble, so there is no “DICM” prefix to check.`, `Dosya yalnızca ${size(t, b.length)}: 128 byte’lık önsözden kısa; denetlenecek “DICM” öneki yok.`));
  else {
    const z = b.subarray(0, 128).reduce((a, x) => a + (x ? 0 : 1), 0);
    B.step(0, 128, t(`Skip the 128-byte preamble: ${z === 128 ? 'all zero here' : `${num(128 - z)} of its bytes ${z === 127 ? 'is' : 'are'} not zero here`}. PS3.10 leaves its content to the application.`, `128 byte’lık önsözü geç: ${z === 128 ? 'burada hepsi sıfır' : `burada ${num(128 - z)} byte’ı sıfır değil`}. PS3.10 içeriğini uygulamaya bırakır.`));
    if (b.length < 132) B.step(128, b.length - 128, t(`${b.length === 129 ? 'Only 1 byte follows' : `Only ${size(t, b.length - 128)} follow`} the preamble: the 4-byte “DICM” prefix is cut.`, `Önsözden sonra yalnızca ${size(t, b.length - 128)} var: 4 byte’lık “DICM” öneki yarıda kesilmiş.`));
    else if (at(b, 128, 'DICM')) B.step(128, 4, t('Check the four bytes at 0x80: “DICM”, the Part 10 prefix. The File Meta group starts right after, at 0x84.', '0x80 konumundaki dört byte’ı denetle: “DICM”, Part 10 öneki. Dosya meta grubu hemen ardından, 0x84 konumunda başlar.'));
    else {
      B.step(128, 4, t(`Check the four bytes at 0x80: ${JSON.stringify(r.str(128, 4))}, not “DICM”. PS3.10 requires the prefix there, so this is not a Part 10 file.`, `0x80 konumundaki dört byte’ı denetle: ${JSON.stringify(r.str(128, 4))}; “DICM” değil. PS3.10 öneki orada ister; yani bu bir Part 10 dosyası değil.`));
      on = false;
    }
  }
  if (b.length < 132) return cut();

  // some writers store the data set in implicit VR whatever the UID says: see it before the UID is mapped
  const mixed = implicitAt(metaStop());
  let noTs = false;

  // the File Meta Information is always explicit VR little endian
  let p = dataset(132, b.length, 0, true);
  if (p >= b.length && metaEnd > b.length) cut();
  const deflated = ts === DEFLATED;
  const wrongTs = mixed && !deflated && ts !== IMPLICIT;
  noTs = wrongTs && !ts;
  if (ts === IMPLICIT || wrongTs) explicit = false;
  else if (ts === '1.2.840.10008.1.2.2') [r, le] = [reader(b, false), false];
  if (on && moreAt >= 0) {
    step(moreAt, b.length - moreAt, capSay(moreAt, 'the rest of the meta group', 'meta grubunun geri kalanı') + t(' The data set is never reached.', ' Veri kümesine hiç varılmaz.'));
    on = false;
  } else if (on && p >= b.length) {
    if (last < b.length) step(last, b.length - last, headCut(b.length - last));
    else step(lastS, b.length - lastS, wasCut ? t(`The file ends at ${hx(b.length)} inside the meta group: there is no data set.`, `Dosya ${hx(b.length)} konumunda, meta grubunun içinde bitiyor: veri kümesi yok.`) + cutNote : t(`The file ends at ${hx(b.length)} right after the meta group: there is no data set.`, `Dosya ${hx(b.length)} konumunda, meta grubunun hemen ardından bitiyor: veri kümesi yok.`));
    on = false;
  } else if (on) {
    const where = (tsLast !== tsFirst ? t(`A later Transfer Syntax UID at ${hx(tsLast)} says ${ts || '(empty)'}; this page goes by that last one. `, `${hx(tsLast)} konumundaki sonraki bir aktarım sözdizimi UID’si ${ts || '(boş)'} diyor; bu sayfa o sonuncuya göre okur. `) : '') + (glBad
      ? t(`The group length is not a whole UL, so the meta group runs until the group number changes, at ${hx(p)}.`, `Grup uzunluğu tam bir UL değil; meta grubu grup numarasının değiştiği ${hx(p)} konumuna kadar sürer.`)
      : metaEnd < 0
      ? t(`There is no group length first, so the meta group runs until the group number changes, at ${hx(p)}.`, `Başta grup uzunluğu yok; meta grubu grup numarasının değiştiği ${hx(p)} konumuna kadar sürer.`)
      : metaEnd === p
        ? t(`The group number changes at ${hx(p)}, where the group length said the meta group ends.`, `Grup numarası, grup uzunluğunun meta grubunun bittiğini söylediği ${hx(p)} konumunda değişir.`)
        : t(`The group number changes at ${hx(p)}, but the group length said ${hx(metaEnd)}; this page goes by the group change.`, `Grup numarası ${hx(p)} konumunda değişiyor, ama grup uzunluğu ${hx(metaEnd)} demişti; bu sayfa grup değişimine göre okur.`));
    const how = wrongTs
      ? (ts ? t(` The Transfer Syntax UID ${ts} does not say implicit VR`, ` Aktarım sözdizimi UID’si ${ts} örtük VR demiyor`) : t(' There is no Transfer Syntax UID', ' Aktarım sözdizimi UID’si yok'))
        + t(', but the 2 bytes after the first tag are not the two capital letters of a VR, and read as implicit VR its length fits: from here, read implicit VR little endian, a tag and a 32-bit length.', '; ama ilk etiketten sonraki 2 byte bir VR’nin iki büyük harfi değil ve örtük VR olarak okununca uzunluğu sığıyor: buradan sonrasını örtük VR little endian olarak oku, bir etiket ve 32 bitlik bir uzunluk.')
      : !ts
      ? t(' There is no Transfer Syntax UID, so this page reads the data set as explicit VR little endian.', ' Aktarım sözdizimi UID’si yok; bu sayfa veri kümesini açık VR little endian olarak okur.')
      : deflated
        ? t(' The rest is one raw DEFLATE stream of the data set; this page does not inflate it, so the walk ends here.', ' Geri kalan, veri kümesinin tek bir ham DEFLATE akışı; bu sayfa onu açmaz, okuma burada biter.')
        : !explicit
          ? t(' From here, read implicit VR little endian: each element is a tag and a 32-bit length, and the VR comes from the data dictionary.', ' Buradan sonrasını örtük VR little endian olarak oku: her öğe bir etiket ve 32 bitlik bir uzunluktur; VR veri sözlüğünden gelir.')
          : !le
            ? t(' From here, read explicit VR big endian: a tag, two VR letters, then the length, every number high byte first.', ' Buradan sonrasını açık VR big endian olarak oku: etiket, iki VR harfi, ardından uzunluk; her sayının yüksek byte’ı önce gelir.')
            : t(' From here, read explicit VR little endian: a tag, two VR letters, then the length.', ' Buradan sonrasını açık VR little endian olarak oku: etiket, iki VR harfi, ardından uzunluk.');
    step(p, deflated ? b.length - p : Math.min(8, b.length - p), where + how);
    if (deflated) on = false;
  }
  if (deflated && p < b.length) {
    // shortcut: the deflated data set is one field, not inflated and walked; upgrade if such files turn up
    B.group(t('Deflated data set', 'Deflate ile sıkıştırılmış veri kümesi'));
    B.add(p, b.length - p, 'dat', t('Deflated data set', 'Deflate ile sıkıştırılmış veri kümesi'), by(b.length - p), t('Raw DEFLATE stream of the explicit VR little-endian data set.', 'Açık VR little-endian veri kümesinin ham DEFLATE akışı.'));
    return;
  }
  p = dataset(p, b.length, 0);
  if (on) {
    const len = b.length;
    const rem = len - last;
    const nopix = done.has(PIXEL) ? '' : count > MAX_ELEMENTS ? t(' Pixel Data (7FE0,0010) is not among the mapped elements.', ' Piksel verisi (7FE0,0010) gösterilen öğeler arasında yok.') : (rem && rem < 8) || wasCut ? t(' Pixel Data (7FE0,0010) is never reached.', ' Piksel verisine (7FE0,0010) hiç varılmaz.') : t(' The data set has no Pixel Data (7FE0,0010).', ' Veri kümesinde piksel verisi (7FE0,0010) yok.');
    if (rem && count > MAX_ELEMENTS) step(last, rem, t(`This page maps only the first ${num(MAX_ELEMENTS)} elements one by one; the rest, from ${hx(last)} to the end, is one block.`, `Bu sayfa yalnızca ilk ${num(MAX_ELEMENTS)} öğeyi tek tek gösterir; ${hx(last)} konumundan sona kadarki kısım tek bloktur.`) + nopix);
    else if (rem && rem < 8) step(last, rem, headCut(rem) + nopix);
    else if (rem) step(last, rem, t(`The tag at ${hx(last)} is ${tagText(r.u16(last), r.u16(last + 2))}, an item tag outside any sequence: the data set stops there, and the last ${size(t, rem)} are not read as elements.`, `${hx(last)} konumundaki etiket ${tagText(r.u16(last), r.u16(last + 2))}; hiçbir dizinin içinde olmayan bir öğe etiketi: veri kümesi orada durur, son ${size(t, rem)} öğe olarak okunmaz.`) + nopix);
    else if (skip) {
      const k = skip;
      skip = 0;
      step(from, len - from, t(`Step over the last ${k === 1 ? 'element' : `${num(k)} elements`}, from ${hx(from)}; the data set ends with the file at ${hx(len)}.`, `${hx(from)} konumundan başlayan son ${num(k)} öğeyi geç; veri kümesi dosyayla birlikte ${hx(len)} konumunda biter.`) + cutNote + nopix);
    } else if (nopix && !wasCut) step(lastS, len - lastS, t(`The data set ends with the file at ${hx(len)}.`, `Veri kümesi dosyayla birlikte ${hx(len)} konumunda biter.`) + nopix);
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last element that do not start a data element.', 'Son öğeden sonra bir veri öğesi başlatmayan byte’lar.'));
    B.trailing();
  }
}
