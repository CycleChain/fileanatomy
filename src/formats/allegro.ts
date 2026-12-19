import { H2, at, by, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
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
  tour(b, B);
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
  p = B.add(p, 4, 'len', t('Object count', 'Nesne sayısı'), String(count), t('Number of objects that follow, big-endian like every count and size in the datafile.', 'Ardından gelen nesne sayısı; veri dosyasındaki her sayı ve boyut alanı gibi big-endian.'));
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

/** Objects the read-order tour walks one by one before it sums up the rest; the last one is walked too. */
const TOUR_OBJECTS = 4;

/** One object as the read-order tour walks it; `d` is 0 until its 12-byte type and size header is whole. */
interface Obj {
  id: string;
  p: number;
  end: number;
  props: string[];
  nprops: number;
  h: number;
  type: string;
  size: number;
  raw: number;
  d: number;
  k: number;
  count?: number;
}
/** A nested FILE whose count names more objects than its bytes hold. */
interface Miss {
  miss: true;
  id: string;
  p: number;
  count: number;
  got: number;
  end: number;
}

/** The read-order tour: the pack magic, the datafile magic and count, then each object depth-first as Allegro loads it. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const S: [number, number, string][] = [];
  /** Without `tr`, `en` is already translated. */
  const step = (o: number, n: number, en: string, tr?: string) => S.push([o, n, tr === undefined ? en : t(en, tr)]);
  const flush = (tail = '') => {
    if (S.length) S[S.length - 1]![2] += tail;
    for (const [o, n, say] of S) B.step(o, n, say);
  };

  if (len < 4) return step(0, len, `The file is only ${size(t, len)} long; the pack magic needs 4, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}; paket sihirli sayısı 4 byte gerektirir, okunacak bir şey yok.`), flush();
  if (at(b, 0, 'slh!')) {
    step(0, 4, 'Read the pack magic, “slh!”: Allegro’s packfile layer unpacks everything after it with LZSS before the datafile code sees a byte.', 'Paket sihirli sayısını oku, “slh!”: Allegro’nun packfile katmanı ardından gelen her şeyi, veri dosyası kodu tek byte görmeden önce LZSS ile açar.');
    if (len > 4) step(4, len - 4, `The ${size(t, len - 4)} from 0x4 to the end are one LZSS stream; the “ALL.” magic, the object count and the objects are inside it. This walk does not unpack it, so it stops here.`, `0x4 konumundan sona kadar olan ${size(t, len - 4)} tek bir LZSS akışıdır; “ALL.” sihirli sayısı, nesne sayısı ve nesneler bunun içindedir. Bu okuma akışı açmaz, burada durur.`);
    return flush();
  }
  if (!at(b, 0, 'slh.')) return step(0, 4, `The first 4 bytes, “${r.str(0, 4)}”, are neither “slh!” (LZSS-packed) nor “slh.” (stored as is): this is not an Allegro packfile.`, `İlk 4 byte, “${r.str(0, 4)}”, ne “slh!” (LZSS ile paketli) ne de “slh.” (olduğu gibi saklı): bu bir Allegro packfile’ı değil.`), flush();
  step(0, 4, 'Read the pack magic, “slh.”: the file as a whole is not packed, so the datafile is read straight from the next byte.', 'Paket sihirli sayısını oku, “slh.”: dosya bütünüyle paketli değil, veri dosyası bir sonraki byte’tan doğrudan okunur.');
  if (len < 8) return flush(t(` The file ends at ${hx(len)}, before the 4-byte datafile magic.`, ` Dosya ${hx(len)} konumunda, 4 byte’lık veri dosyası sihirli sayısından önce bitiyor.`));
  if (!at(b, 4, 'ALL.')) return step(4, 4, `The next 4 bytes, “${r.str(4, 4)}”, should be “ALL.”, the datafile magic (DAT_MAGIC): without it there is no object list to read.`, `Sonraki 4 byte, “${r.str(4, 4)}”, veri dosyası sihirli sayısı (DAT_MAGIC) “ALL.” olmalıydı: o olmadan okunacak nesne listesi yok.`), flush();
  step(4, 4, 'Read the datafile magic, “ALL.” (DAT_MAGIC): the object list starts after it.', 'Veri dosyası sihirli sayısını oku, “ALL.” (DAT_MAGIC): nesne listesi ardından başlar.');
  if (len < 12) return flush(t(` The file ends at ${hx(len)}, before the 4-byte object count.`, ` Dosya ${hx(len)} konumunda, 4 byte’lık nesne sayısından önce bitiyor.`));
  const count = r.u32(8);
  const hex4 = (o: number) => [0, 1, 2, 3].map((i) => H2[b[o + i]!]).join(' ');
  step(8, 4, `Read the object count at 0x8: ${hex4(8)}, big-endian like every count and size in a datafile, so ${num(count)} object${count === 1 ? '' : 's'} follow${count === 1 ? 's' : ''}.`, `0x8 konumundaki nesne sayısını oku: ${hex4(8)}; veri dosyasındaki her sayı ve boyut alanı gibi big-endian, yani ardından ${num(count)} nesne gelir.`);

  // walk first, depth-first like Allegro’s loader, so the last object is known before anything is said
  const evs: (Obj | Miss)[] = [];
  let objs = 0;
  let halt = '' as '' | 'cap' | 'cut';
  let lost: [string, number, number] | undefined;
  const text = (o: number, n: number) => r.str(o, Math.min(n, 40)).replace(/[\0-\x1f\x7f]/g, '·') + (n > 40 ? '…' : '');
  const list = (p: number, end: number, path: string, depth: number, n: number, at4: number): number => {
    for (let i = 0; i < n; i++) {
      if (objs === MAX_OBJECTS) return (halt = 'cap'), p;
      if (p >= end) {
        if (end === len) (halt = 'cut'), (lost = [path.slice(0, -1), n, i]);
        else evs.push({ miss: true, id: path.slice(0, -1), p: at4, count: n, got: i, end });
        return p;
      }
      p = one(p, end, `${path}${i + 1}`, depth);
      if (halt) return p;
    }
    return p;
  };
  const one = (p: number, end: number, id: string, depth: number): number => {
    objs++;
    const o: Obj = { id, p, end, props: [], nprops: 0, h: -1, type: '', size: 0, raw: 0, d: 0, k: 0 };
    evs.push(o);
    const stop = () => (end === len && (halt = 'cut'), end);
    while (p + 4 <= end && at(b, p, 'prop')) {
      if (p + 12 > end) return stop();
      const n = r.u32(p + 8);
      if (n > end - p - 12) return stop();
      if (o.nprops++ < 3) o.props.push(`${r.str(p + 4, 4)} “${text(p + 12, n)}”`);
      p += 12 + n;
    }
    o.h = p;
    if (p + 12 > end) return stop();
    o.type = r.str(p, 4);
    o.size = r.u32(p + 4);
    o.raw = r.u32(p + 8) | 0;
    o.d = p + 12;
    o.k = Math.min(o.size, end - o.d);
    if (o.type === 'FILE' && o.raw >= 0 && depth < MAX_DEPTH && o.k >= 4) {
      o.count = r.u32(o.d);
      list(o.d + 4, o.d + o.k, `${id}.`, depth + 1, o.count, o.d);
      if (halt) return end;
    }
    return o.k < o.size ? stop() : o.d + o.k;
  };
  const top = list(12, len, '', 0, count, 8);

  let explained = false;
  const render = (e: Obj | Miss) => {
    if ('miss' in e) return step(e.p, 4, `FILE object ${e.id}’s count says ${num(e.count)}, but its bytes end at ${hx(e.end)} after ${num(e.got)}: the other objects are missing.`, `${e.id}. nesnenin (FILE) sayısı ${num(e.count)} diyor, ama byte’ları ${hx(e.end)} konumunda ${num(e.got)} nesneden sonra bitiyor: diğer nesneler eksik.`);
    const { id, p, end, h, d, k, size: n, raw, type } = e;
    const bound = end === len ? t(`the file ends at ${hx(end)}`, `dosya ${hx(end)} konumunda bitiyor`) : t(`its FILE object ends at ${hx(end)}`, `içinde bulunduğu FILE nesnesi ${hx(end)} konumunda bitiyor`);
    const more = e.nprops > 3 ? t(`, and ${num(e.nprops - 3)} more`, ` ve ${num(e.nprops - 3)} tane daha`) : '';
    const props = e.props.join(', ') + more;
    if (!d) return step(p, end - p, `Object ${id} starts at ${hx(p)}${e.nprops ? ` with ${props}` : ''}, but ${bound} ${h < 0 ? 'inside a property' : 'before its 12-byte type and size header is whole'}: the object is cut.`, `${id}. nesne ${hx(p)} konumunda başlıyor${e.nprops ? `, özellikleri: ${props}` : ''}; ama ${bound}, ${h < 0 ? 'bir özelliğin içinde' : '12 byte’lık tür ve boyut başlığı tamamlanmadan'}: nesne yarıda kesilmiş.`);
    if (e.nprops) {
      step(p, h - p, `Object ${id} starts at ${hx(p)} with ${e.nprops === 1 ? 'a property' : `${num(e.nprops)} properties`}: ${props}.` + (explained ? '' : ' Each is “prop”, a 4-character ID, a big-endian size and that many bytes of text; Allegro keeps them for the object they precede.'), `${id}. nesne ${hx(p)} konumunda ${e.nprops === 1 ? 'bir' : num(e.nprops)} özellikle başlar: ${props}.` + (explained ? '' : ' Her biri “prop”, 4 karakterlik bir kimlik, big-endian bir boyut ve o kadar byte metindir; Allegro bunları önünde durdukları nesne için saklar.'));
      explained = true;
    }
    const lz = raw < 0;
    const nm = typeName(t, type);
    const ty = `“${type}”${nm ? ` (${nm})` : ''}`;
    const lead = e.nprops ? t(`Then read its type and sizes at ${hx(h)}: `, `Ardından ${hx(h)} konumunda türünü ve boyutlarını oku: `) : t(`Object ${id} starts at ${hx(h)} with no properties. Read its type and sizes: `, `${id}. nesne ${hx(h)} konumunda özelliksiz başlar. Türünü ve boyutlarını oku: `);
    // pack_fopen_chunk reads the second size for an unpacked object; the first is only the stored size
    const differ = !lz && raw !== n ? t(` The two sizes differ: Allegro reads ${num(raw)} bytes of an object that is not packed, while this walk follows the stored size.`, ` İki boyut farklı: Allegro paketsiz bir nesneden ${num(raw)} byte okur, bu okuma ise saklı boyutu izler.`) : '';
    const missing = !k && n ? t(` Its data needs ${hx(d)} + ${num(n)} = ${hx(d + n)}, but ${bound}.`, ` Verisi için ${hx(d)} + ${num(n)} = ${hx(d + n)} gerekir, ama ${bound}.`) : !n ? t(' It has no data.', ' Verisi yok.') : '';
    step(h, 12, lead + `${ty}, ${size(t, n)} ` + t(`stored, ${num(raw)} after loading`, `saklı, yüklenince ${num(raw)}`) + (lz ? t(`. The second is negative, so this object alone is LZSS-packed and unpacks to ${size(t, -raw)}.`, `. İkincisi negatif, yani bu nesne tek başına LZSS ile paketli ve açılınca ${size(t, -raw)} olur.`) : '.') + differ + missing);
    if (!k) return;
    const ends = k < n ? t(` It needs ${hx(d)} + ${num(n)} = ${hx(d + n)}, but ${bound}: only ${size(t, k)} ${k === 1 ? 'is' : 'are'} here.`, ` ${hx(d)} + ${num(n)} = ${hx(d + n)} konumuna kadar sürmesi gerekir, ama ${bound}: yalnızca ${size(t, k)} var.`) : t(` It ends at ${hx(d)} + ${num(k)} = ${hx(d + k)}.`, ` ${hx(d)} + ${num(k)} = ${hx(d + k)} konumunda biter.`);
    if (lz) return step(d, k, `Allegro unpacks the ${size(t, k)} at ${hx(d)} with LZSS; this walk does not.` + ends, `Allegro ${hx(d)} konumundaki ${num(k)} byte’ı LZSS ile açar; bu okuma açmaz.` + ends);
    if (e.count !== undefined) return step(d, 4, `Its data is a nested datafile with no magic of its own: the count at ${hx(d)} says ${num(e.count)} object${e.count === 1 ? '' : 's'}, read now, before anything after this FILE.` + ends, `Verisi kendi sihirli sayısı olmayan iç içe bir veri dosyasıdır: ${hx(d)} konumundaki sayı ${num(e.count)} nesne diyor; bunlar bu FILE’dan sonraki her şeyden önce, şimdi okunur.` + ends);
    if (type === 'BMP ' && k >= 6) {
      const bits = (r.u16(d) << 16) >> 16;
      const deep = bits < 0 ? t(` (${-bits} bits with alpha)`, ` (alfalı ${-bits} bit)`) : '';
      return step(d, 6, `Read the bitmap header at ${hx(d)}: depth ${bits}${deep}, width ${num(r.u16(d + 2))}, height ${num(r.u16(d + 4))}. The other ${num(k)} − 6 = ${num(k - 6)} bytes are pixels.` + ends, `${hx(d)} konumundaki bitmap başlığını oku: derinlik ${bits}${deep}, genişlik ${num(r.u16(d + 2))}, yükseklik ${num(r.u16(d + 4))}. Kalan ${num(k)} − 6 = ${num(k - 6)} byte pikseldir.` + ends);
    }
    step(d, k, `Read the ${size(t, k)} of data at ${hx(d)} as ${k === 1 ? 'it is' : 'they are'}.` + ends, `${hx(d)} konumundaki ${size(t, k)} veriyi olduğu gibi oku.` + ends);
  };

  // the last object, not a nested FILE’s shortfall reported after it, is the one walked in full
  let li = evs.length - 1;
  while (li > 0 && 'miss' in evs[li]!) li--;
  const mid = evs.slice(TOUR_OBJECTS, li);
  const skip = mid.filter((e): e is Obj => !('miss' in e));
  if (skip.length > 1) {
    for (const e of evs.slice(0, TOUR_OBJECTS)) render(e);
    const o = skip[0]!.p;
    const z = evs[li]!.p;
    const nest = skip.some((e) => e.id.includes('.'));
    const short = mid.length - skip.length;
    step(o, z - o, `Objects ${skip[0]!.id} to ${skip.at(-1)!.id} (${num(skip.length)} in all${nest ? ', nested ones included' : ''}) are read the same way: properties, type, the two sizes, then the data, from ${hx(o)} to ${hx(z)}.` + (short ? ` On the way, the bytes of ${num(short)} FILE object${short === 1 ? '' : 's'} run out before ${short === 1 ? 'its' : 'their'} count is reached.` : ''), `${skip[0]!.id} ile ${skip.at(-1)!.id} arasındaki nesneler (${nest ? 'iç içe olanlar dahil ' : ''}toplam ${num(skip.length)}) aynı biçimde okunur: özellikler, tür, iki boyut, sonra veri; ${hx(o)} konumundan ${hx(z)} konumuna kadar.` + (short ? ` Bu arada ${num(short)} FILE nesnesinin byte’ları, sayısının belirttiği nesnelere yetmeden bitiyor.` : ''));
    evs.slice(li).forEach(render);
  } else evs.forEach(render);

  if (halt === 'cap') return flush(t(` This walk stops after ${num(MAX_OBJECTS)} objects and does not follow the rest.`, ` Bu okuma ${num(MAX_OBJECTS)} nesneden sonra durur, kalanını izlemez.`));
  if (lost) {
    const [id, n, got] = lost;
    return flush(id
      ? t(` FILE object ${id}’s count says ${num(n)}, but the file ends at ${hx(len)} after ${num(got)}: the other objects are missing.`, ` ${id}. nesnenin (FILE) sayısı ${num(n)} diyor, ama dosya ${num(got)} nesneden sonra ${hx(len)} konumunda bitiyor: diğer nesneler eksik.`)
      : t(` The count says ${num(n)}, but the file ends at ${hx(len)} after ${num(got)}: the other objects are missing.`, ` Sayı ${num(n)} diyor, ama dosya ${num(got)} nesneden sonra ${hx(len)} konumunda bitiyor: diğer nesneler eksik.`));
  }
  if (halt) return flush();
  if (top < len) step(top, len - top, `${size(t, len - top)} remain from ${hx(top)} to the end: ` + (count ? `Allegro stops after the ${num(count)} object${count === 1 ? '' : 's'} the count names and does not read them.` : 'the count names no objects, so Allegro stops at once and does not read them.'), `${hx(top)} konumundan sona kadar ${size(t, len - top)} kalıyor: ` + (count ? `Allegro sayının belirttiği ${num(count)} nesneden sonra durur ve bunları okumaz.` : 'sayı hiç nesne belirtmiyor, Allegro hemen durur ve bunları okumaz.'));
  else return flush(t(` The datafile ends here, at ${hx(len)}, the end of the file.`, ` Veri dosyası burada, dosyanın sonu olan ${hx(len)} konumunda biter.`));
  flush();
}
