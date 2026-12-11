import { at, by, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

/** Objects mapped one by one per datafile; the rest is one field. */
const MAX_OBJECTS = 5_000;
/** Nested FILE objects followed this deep. */
const MAX_DEPTH = 8;

const typeName = (t: T, s: string) =>
  ({
    DATA: t('binary data', 'ikili veri'),
    FILE: t('nested datafile', 'iç içe veri dosyası'),
    FONT: t('font', 'yazı tipi'),
    'BMP ': t('bitmap', 'bitmap'),
    'RLE ': t('RLE sprite', 'RLE sprite'),
    'CMP ': t('compiled sprite', 'derlenmiş sprite'),
    XCMP: t('mode-X compiled sprite', 'mode-X derlenmiş sprite'),
    'PAL ': t('palette', 'palet'),
    SAMP: t('sound sample', 'ses örneği'),
    MIDI: t('MIDI music', 'MIDI müzik'),
    'PAT ': t('GUS patch', 'GUS patch'),
    FLIC: t('FLI/FLC animation', 'FLI/FLC animasyonu'),
    info: t('grabber settings', 'grabber ayarları'),
  })[s];

const propName = (t: T, s: string) =>
  ({
    NAME: t('object name', 'nesne adı'),
    ORIG: t('original file', 'özgün dosya'),
    DATE: t('modification date', 'değişiklik tarihi'),
    XPOS: t('grab x position', 'kesim x konumu'),
    YPOS: t('grab y position', 'kesim y konumu'),
    XSIZ: t('grab width', 'kesim genişliği'),
    YSIZ: t('grab height', 'kesim yüksekliği'),
    XCRP: t('left autocrop', 'soldan otomatik kırpma'),
    YCRP: t('top autocrop', 'üstten otomatik kırpma'),
    HNAM: t('header file name', 'başlık dosyası adı'),
    HPRE: t('header prefix', 'başlık öneki'),
    PACK: t('compression setting', 'sıkıştırma ayarı'),
  })[s];

const named = (s: string, n: string | undefined) => (n ? `${s} (${n})` : s);

/** 'slh.' + 'ALL.' is an unpacked Allegro 4 datafile; 'slh!' is the whole file packed with LZSS. */
export function allegroMatch(b: Uint8Array) {
  return (at(b, 0, 'slh.') && at(b, 4, 'ALL.')) || (at(b, 0, 'slh!') && b.length >= 8);
}

export function allegro(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  B.group(t('Header', 'Başlık'));
  if (b.length < 4) return B.short(b.length);
  const packed = at(b, 0, 'slh!');
  B.add(0, 4, 'sig', t('Pack magic', 'Paket sihirli sayısı'), packed ? t('slh! (LZSS-packed)', 'slh! (LZSS ile paketli)') : t('slh. (not packed)', 'slh. (paketsiz)'), t('Allegro packfile magic: "slh!" means everything after it is LZSS-compressed, "slh." means it is stored as is.', 'Allegro packfile sihirli sayısı: "slh!" ardındaki her şeyin LZSS ile sıkıştırıldığını, "slh." olduğu gibi saklandığını belirtir.'));
  if (packed) {
    if (b.length > 4) B.add(4, b.length - 4, 'dat', t('Packed datafile', 'Paketli veri dosyası'), t(`${by(b.length - 4)} of LZSS stream`, `${by(b.length - 4)} LZSS akışı`), t('The "ALL." datafile compressed with Allegro’s LZSS: a flag byte whose bits (low first) say literal byte (1) or a 12-bit offset and 4-bit length back-reference (0).', 'Allegro’nun LZSS’i ile sıkıştırılmış "ALL." veri dosyası: bitleri (düşükten başlayarak) düz byte (1) ya da 12 bit konum ve 4 bit uzunluklu geri başvuru (0) diyen bir bayrak byte’ı.'));
    return;
  }
  const p = datafile(b, r, B, 4, b.length, '', 0, true);
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last object; Allegro does not read them.', 'Son nesneden sonraki byte’lar; Allegro bunları okumaz.'));
    B.trailing();
  }
}

/** Maps 'ALL.' (top level only; a FILE object's data starts at the count), the object count and the objects in [p, end); returns where the last object ends. */
function datafile(b: Uint8Array, r: Reader, B: Builder, p: number, end: number, path: string, depth: number, magic: boolean): number {
  const { t } = B;
  if (magic) {
    if (p + 4 > end) return cut(b, B, end);
    p = B.add(p, 4, 'sig', t('Datafile magic', 'Veri dosyası sihirli sayısı'), 'ALL.', t('DAT_MAGIC: starts the root object list. Nested FILE objects have no magic of their own; their data starts with the object count.', 'DAT_MAGIC: kök nesne listesini başlatır. İç içe FILE nesnelerinin kendi sihirli sayısı yoktur; verileri nesne sayısıyla başlar.'));
    if (!at(b, p - 4, 'ALL.')) B.bad();
  }
  if (p + 4 > end) return cut(b, B, end);
  const count = r.u32(p);
  p = B.add(p, 4, 'len', t('Object count', 'Nesne sayısı'), String(count), t('Number of objects that follow, big-endian like every number in the datafile.', 'Ardından gelen nesne sayısı; veri dosyasındaki her sayı gibi big-endian.'));
  for (let i = 0; i < count; i++) {
    if (p >= end) return cut(b, B, end);
    if (i === MAX_OBJECTS) {
      B.add(p, end - p, 'dat', t('More objects', 'Diğer nesneler'), t(`${count - i} objects`, `${count - i} nesne`), t(`Only the first ${MAX_OBJECTS} objects are mapped one by one.`, `Yalnızca ilk ${MAX_OBJECTS} nesne tek tek gösterilir.`));
      return end;
    }
    p = object(b, r, B, p, end, `${path}${i + 1}`, depth);
  }
  return p;
}

function object(b: Uint8Array, r: Reader, B: Builder, p: number, end: number, id: string, depth: number): number {
  const { t } = B;
  // look ahead for the NAME property and the type so the group can carry them
  let q = p;
  let name = '';
  while (q + 12 <= end && at(b, q, 'prop')) {
    const n = r.u32(q + 8);
    if (at(b, q + 4, 'NAME')) name = r.str(q + 12, Math.min(n, end - q - 12, 64));
    q += 12 + n;
  }
  const type = q + 4 <= end ? r.str(q, 4) : '';
  B.group(`${t('Object', 'Nesne')} ${id}${name ? ': ' + name : ''}${type ? ` (${type})` : ''}`);

  while (p + 4 <= end && at(b, p, 'prop')) {
    p = B.add(p, 4, 'sig', t('Property magic', 'Özellik sihirli sayısı'), 'prop', t('Starts a property chunk attached to the object that follows.', 'Ardından gelen nesneye bağlı bir özellik parçasını başlatır.'));
    if (p + 4 > end) return cut(b, B, end);
    const pt = r.str(p, 4);
    p = B.add(p, 4, 'hdr', t('Property type', 'Özellik türü'), named(pt, propName(t, pt)), t('Four-character property ID; NAME, ORIG and DATE are the common ones the grabber writes.', 'Dört karakterlik özellik kimliği; grabber’ın yazdığı yaygın olanlar NAME, ORIG ve DATE’tir.'));
    if (p + 4 > end) return cut(b, B, end);
    const n = r.u32(p);
    p = B.add(p, 4, 'len', t('Property size', 'Özellik boyutu'), by(n));
    if (n) {
      const k = Math.min(n, end - p);
      B.add(p, k, 'str', t('Property value', 'Özellik değeri'), r.str(p, k), t('Property text, not zero-terminated.', 'Sıfırla bitmeyen özellik metni.'));
      if (k < n) return (B.bad(true), cut(b, B, end));
      p += n;
    }
  }
  if (p + 4 > end) return cut(b, B, end);
  p = B.add(p, 4, 'hdr', t('Object type', 'Nesne türü'), named(type, typeName(t, type)), t('Four-character type ID (DAT_ID): DATA, FILE, FONT, BMP, RLE, PAL, SAMP, MIDI and others.', 'Dört karakterlik tür kimliği (DAT_ID): DATA, FILE, FONT, BMP, RLE, PAL, SAMP, MIDI ve diğerleri.'));
  if (p + 4 > end) return cut(b, B, end);
  const size = r.u32(p);
  p = B.add(p, 4, 'len', t('Compressed size', 'Sıkıştırılmış boyut'), by(size), t('Bytes of object data stored in the file.', 'Dosyada saklanan nesne verisi byte sayısı.'));
  if (p + 4 > end) return cut(b, B, end);
  const raw = r.u32(p) | 0;
  const lz = raw < 0;
  p = B.add(p, 4, 'len', t('Uncompressed size', 'Sıkıştırılmamış boyut'), lz ? t(`${by(-raw)} (LZSS-packed object)`, `${by(-raw)} (LZSS ile paketli nesne)`) : by(raw), t('Size after loading; negative when this object alone is LZSS-compressed.', 'Yüklendikten sonraki boyut; yalnızca bu nesne LZSS ile sıkıştırılmışsa negatif.'));
  const k = Math.min(size, end - p);
  const z = p + k;
  if (k < size) cut(b, B, end);
  if (!k) return z;
  if (lz) {
    B.add(p, k, 'dat', t('Packed object data', 'Paketli nesne verisi'), by(k), t('Object data compressed on its own with Allegro’s LZSS.', 'Allegro’nun LZSS’i ile tek başına sıkıştırılmış nesne verisi.'));
  } else if (type === 'FILE' && depth < MAX_DEPTH && k >= 4) {
    const e = datafile(b, r, B, p, z, `${id}.`, depth + 1, false);
    if (e < z) {
      B.group(`${t('Object', 'Nesne')} ${id}`);
      B.add(e, z - e, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(z - e), t('Bytes inside the FILE object after its last nested object.', 'FILE nesnesinde son iç nesneden sonraki byte’lar.'));
    }
  } else if (type === 'BMP ' && k >= 6) {
    const bits = (r.u16(p) << 16) >> 16;
    B.add(p, 2, 'hdr', t('Bit depth', 'Bit derinliği'), bits < 0 ? t(`${-bits} bit with alpha (${bits})`, `${-bits} bit alfalı (${bits})`) : `${bits} bit`, t('Colour depth: 8, 15, 16, 24 or 32; -32 marks a 32-bit bitmap with an alpha channel.', 'Renk derinliği: 8, 15, 16, 24 ya da 32; -32 alfa kanallı 32 bit bitmap demektir.'));
    B.add(p + 2, 2, 'len', t('Width', 'Genişlik'), `${r.u16(p + 2)} px`);
    B.add(p + 4, 2, 'len', t('Height', 'Yükseklik'), `${r.u16(p + 4)} px`);
    if (k > 6) B.add(p + 6, k - 6, 'dat', t('Pixels', 'Pikseller'), by(k - 6), t('Rows top to bottom; 8-bit pixels are palette indexes, deeper ones RGB values.', 'Yukarıdan aşağı satırlar; 8 bit pikseller palet dizinidir, daha derin olanlar RGB değerleri.'));
  } else {
    B.add(p, k, 'dat', t('Object data', 'Nesne verisi'), by(k), t('The object’s contents in the layout its type defines.', 'Türünün belirlediği düzende nesnenin içeriği.'));
  }
  return z;
}

/** The bytes run out at `end`: the file is short only when that is the file end, not a nested FILE bound. */
function cut(b: Uint8Array, B: Builder, end: number) {
  if (end === b.length) B.short(end);
  return end;
}
