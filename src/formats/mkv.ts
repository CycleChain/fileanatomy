import { at, by, float, H2, hx, typed } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

/** Elements mapped one by one; past this, the rest of each master element is one field. */
const MAX_ELEMENTS = 20_000;
const MAX_DEPTH = 16;
const EBML_ID = '\x1a\x45\xdf\xa3';

type Ty = 'm' | 'u' | 'i' | 'f' | 's' | '8' | 'd' | 'b';
/** Element ID (marker bits kept) to [name, type]. */
const EL: Record<number, [string, Ty]> = {
  0x1a45dfa3: ['EBML', 'm'], 0x4286: ['EBMLVersion', 'u'], 0x42f7: ['EBMLReadVersion', 'u'], 0x42f2: ['EBMLMaxIDLength', 'u'], 0x42f3: ['EBMLMaxSizeLength', 'u'],
  0x4282: ['DocType', 's'], 0x4287: ['DocTypeVersion', 'u'], 0x4285: ['DocTypeReadVersion', 'u'], 0xec: ['Void', 'b'], 0xbf: ['CRC-32', 'b'],
  0x18538067: ['Segment', 'm'], 0x114d9b74: ['SeekHead', 'm'], 0x4dbb: ['Seek', 'm'], 0x53ab: ['SeekID', 'b'], 0x53ac: ['SeekPosition', 'u'],
  0x1549a966: ['Info', 'm'], 0x73a4: ['SegmentUUID', 'b'], 0x2ad7b1: ['TimestampScale', 'u'], 0x4489: ['Duration', 'f'], 0x4461: ['DateUTC', 'd'],
  0x7ba9: ['Title', '8'], 0x4d80: ['MuxingApp', '8'], 0x5741: ['WritingApp', '8'],
  0x1654ae6b: ['Tracks', 'm'], 0xae: ['TrackEntry', 'm'], 0xd7: ['TrackNumber', 'u'], 0x73c5: ['TrackUID', 'u'], 0x83: ['TrackType', 'u'], 0xb9: ['FlagEnabled', 'u'],
  0x88: ['FlagDefault', 'u'], 0x55aa: ['FlagForced', 'u'], 0x9c: ['FlagLacing', 'u'], 0x23e383: ['DefaultDuration', 'u'], 0x536e: ['Name', '8'],
  0x22b59c: ['Language', 's'], 0x22b59d: ['LanguageBCP47', 's'], 0x86: ['CodecID', 's'], 0x63a2: ['CodecPrivate', 'b'], 0x258688: ['CodecName', '8'],
  0x56aa: ['CodecDelay', 'u'], 0x56bb: ['SeekPreRoll', 'u'], 0xe0: ['Video', 'm'], 0xb0: ['PixelWidth', 'u'], 0xba: ['PixelHeight', 'u'],
  0x54b0: ['DisplayWidth', 'u'], 0x54ba: ['DisplayHeight', 'u'], 0x54b2: ['DisplayUnit', 'u'], 0x9a: ['FlagInterlaced', 'u'], 0x55b0: ['Colour', 'm'],
  0xe1: ['Audio', 'm'], 0xb5: ['SamplingFrequency', 'f'], 0x78b5: ['OutputSamplingFrequency', 'f'], 0x9f: ['Channels', 'u'], 0x6264: ['BitDepth', 'u'],
  0x6d80: ['ContentEncodings', 'm'], 0x55b1: ['MatrixCoefficients', 'u'], 0x55b9: ['Range', 'u'], 0x55ba: ['TransferCharacteristics', 'u'],
  0x55bb: ['Primaries', 'u'], 0x55ee: ['MaxBlockAdditionID', 'u'], 0x9d: ['FieldOrder', 'u'], 0x53c0: ['AlphaMode', 'u'],
  0x1f43b675: ['Cluster', 'm'], 0xe7: ['Timestamp', 'u'], 0xa7: ['Position', 'u'], 0xab: ['PrevSize', 'u'], 0xa3: ['SimpleBlock', 'b'],
  0xa0: ['BlockGroup', 'm'], 0xa1: ['Block', 'b'], 0x9b: ['BlockDuration', 'u'], 0xfb: ['ReferenceBlock', 'i'],
  0x1c53bb6b: ['Cues', 'm'], 0xbb: ['CuePoint', 'm'], 0xb3: ['CueTime', 'u'], 0xb7: ['CueTrackPositions', 'm'], 0xf7: ['CueTrack', 'u'],
  0xf1: ['CueClusterPosition', 'u'], 0xf0: ['CueRelativePosition', 'u'], 0xb2: ['CueDuration', 'u'], 0x5378: ['CueBlockNumber', 'u'],
  0x1254c367: ['Tags', 'm'], 0x7373: ['Tag', 'm'], 0x63c0: ['Targets', 'm'], 0x68ca: ['TargetTypeValue', 'u'], 0x63ca: ['TargetType', 's'],
  0x63c5: ['TagTrackUID', 'u'], 0x67c8: ['SimpleTag', 'm'], 0x45a3: ['TagName', '8'], 0x447a: ['TagLanguage', 's'], 0x4484: ['TagDefault', 'u'],
  0x4487: ['TagString', '8'], 0x4485: ['TagBinary', 'b'],
  0x1043a770: ['Chapters', 'm'], 0x45b9: ['EditionEntry', 'm'], 0xb6: ['ChapterAtom', 'm'], 0x73c4: ['ChapterUID', 'u'], 0x91: ['ChapterTimeStart', 'u'],
  0x80: ['ChapterDisplay', 'm'], 0x85: ['ChapString', '8'],
  0x1941a469: ['Attachments', 'm'], 0x61a7: ['AttachedFile', 'm'], 0x466e: ['FileName', '8'], 0x4660: ['FileMediaType', 's'], 0x465c: ['FileData', 'b'], 0x46ae: ['FileUID', 'u'],
};
/** Top-level children of Segment: an unknown-size Cluster ends where the next one starts. */
const LEVEL1 = new Set([0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1f43b675, 0x1c53bb6b, 0x1254c367, 0x1043a770, 0x1941a469, 0x1a45dfa3, 0x18538067]);

const desc = (t: T): Record<string, string> => ({
  EBML: t('EBML header: says how to read the rest and which document type it is.', 'EBML başlığı: geri kalanın nasıl okunacağını ve belge türünü söyler.'),
  DocType: t('"matroska" or "webm". WebM is the Matroska subset that browsers play.', '"matroska" ya da "webm". WebM, tarayıcıların oynattığı Matroska alt kümesidir.'),
  Segment: t('The single top-level element that holds everything else.', 'Diğer her şeyi taşıyan tek üst düzey öğe.'),
  SeekHead: t('Byte positions of the other top-level elements, relative to the Segment data.', 'Diğer üst düzey öğelerin Segment verisine göre byte konumları.'),
  Info: t('Segment information: timestamp scale, duration, title, writing apps.', 'Segment bilgisi: zaman damgası ölçeği, süre, başlık, yazan uygulamalar.'),
  TimestampScale: t('Nanoseconds per timestamp unit; 1 000 000 means milliseconds.', 'Zaman damgası birimi başına nanosaniye; 1 000 000 milisaniye demektir.'),
  Tracks: t('One TrackEntry per audio, video or subtitle track.', 'Her ses, video ya da altyazı izi için bir TrackEntry.'),
  TrackType: t('1 video, 2 audio, 17 subtitle.', '1 video, 2 ses, 17 altyazı.'),
  CodecID: t('Codec, such as V_VP8, V_MJPEG, A_OPUS or S_TEXT/UTF8.', 'Codec; örneğin V_VP8, V_MJPEG, A_OPUS ya da S_TEXT/UTF8.'),
  CodecPrivate: t('Codec setup data, such as the Opus header or H.264 parameter sets.', 'Opus başlığı ya da H.264 parametre kümeleri gibi codec kurulum verisi.'),
  Cluster: t('A run of blocks sharing one base timestamp.', 'Tek bir temel zaman damgasını paylaşan blok dizisi.'),
  SimpleBlock: t('One frame: track number, timestamp relative to the cluster, flags, then the codec data.', 'Bir kare: iz numarası, kümeye göre zaman damgası, bayraklar, ardından codec verisi.'),
  Cues: t('Seek index: for each cue time, the cluster that contains it.', 'Atlama dizini: her işaret zamanı için onu içeren küme.'),
  Void: t('Padding reserved so a writer can grow elements in place.', 'Yazıcının öğeleri yerinde büyütebilmesi için ayrılmış dolgu.'),
  'CRC-32': t('CRC-32 of the parent element’s other children.', 'Üst öğenin diğer alt öğelerinin CRC-32’si.'),
});

/** A variable-length integer at o: [length, value with the marker bit removed, all bits set]. */
function vint(b: Uint8Array, o: number): [number, number, boolean] {
  const first = b[o] ?? 0;
  if (!first) return [0, 0, false];
  const len = Math.clz32(first) - 23;
  if (o + len > b.length) return [0, 0, false];
  let v = first & (0xff >> len);
  let ones = v === 0xff >> len;
  for (let i = 1; i < len; i++) {
    v = v * 256 + b[o + i]!;
    ones &&= b[o + i] === 0xff;
  }
  return [len, v, ones];
}

function docType(b: Uint8Array) {
  if (!at(b, 0, EBML_ID)) return '';
  for (let i = 4; i < Math.min(b.length - 3, 64); i++) {
    if (b[i] === 0x42 && b[i + 1] === 0x82) {
      const [l, n] = vint(b, i + 2);
      if (l) return new TextDecoder().decode(b.subarray(i + 2 + l, i + 2 + l + Math.min(n, 32))).replace(/\0+$/, '');
    }
  }
  return '';
}
export const webmMatch = (b: Uint8Array) => docType(b) === 'webm';
export const mkvMatch = (b: Uint8Array) => at(b, 0, EBML_ID) && docType(b) !== 'webm';

export function mkv(b: Uint8Array, B: Builder) {
  const { t } = B;
  const D = desc(t);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let count = 0;
  let segment = false;
  let scale = 1_000_000;

  const value = (ty: Ty, o: number, n: number, name: string): string => {
    if (n === 0) return ty === 's' || ty === '8' ? '' : '0';
    if (ty === 'u' || ty === 'i') {
      if (n > 8) return by(n);
      let v = 0n;
      for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(b[o + i]!);
      if (ty === 'i' && b[o]! & 0x80) v -= 1n << BigInt(n * 8);
      if (name === 'TimestampScale') scale = Number(v) || scale;
      if (name === 'TrackType') return `${v} (${{ 1: t('video', 'video'), 2: t('audio', 'ses'), 3: t('complex', 'karma'), 16: 'logo', 17: t('subtitle', 'altyazı'), 18: 'buttons', 32: t('control', 'denetim') }[Number(v)] ?? '?'})`;
      if (name === 'DefaultDuration') return `${v} ns`;
      return v.toString();
    }
    if (ty === 'f') {
      // a float element of any other size holds no value
      if (n !== 4 && n !== 8) return float(t, NaN);
      const f = n === 4 ? dv.getFloat32(o) : dv.getFloat64(o);
      const s = (f * scale) / 1e9;
      return typed(t, f) + (name === 'Duration' && Number.isFinite(s) ? ` (${s.toFixed(3)} s)` : '');
    }
    if (ty === 'd' && n === 8) return new Date(Date.UTC(2001, 0, 1) + Number(dv.getBigInt64(o) / 1_000_000n)).toISOString();
    if (ty === 's' || ty === '8') return new TextDecoder().decode(b.subarray(o, o + Math.min(n, 400))).replace(/\0+$/, '');
    if (name === 'SeekID') {
      const id = Array.from(b.subarray(o, o + Math.min(n, 4))).reduce((a, x) => a * 256 + x, 0);
      return hx(id) + (EL[id] ? ` (${EL[id]![0]})` : '');
    }
    return by(n);
  };

  // Matroska (RFC 9559) §10.1 Block and §10.2 SimpleBlock header flags
  const lacing = { at: 1, w: 2, name: t('Lacing', 'Lacing'), desc: t('How several frames are packed into one block.', 'Birden çok karenin tek bloğa nasıl paketlendiği.'), vals: { 0: t('none', 'yok'), 1: 'Xiph', 2: t('fixed-size', 'sabit boyutlu'), 3: 'EBML' } };
  const invisible = { at: 3, name: t('Invisible', 'Görünmez'), desc: t('Decode the frame but do not show it.', 'Kareyi çöz ama gösterme.') };
  const BLOCK_BITS = [invisible, lacing];
  const SIMPLE_BITS = [
    { at: 7, name: t('Keyframe', 'Anahtar kare'), desc: t('The frame can be decoded without earlier frames.', 'Kare önceki kareler olmadan çözülebilir.') },
    invisible,
    lacing,
    { at: 0, name: t('Discardable', 'Atılabilir'), desc: t('The frame may be dropped during playback, e.g. a non-reference B-frame.', 'Kare oynatma sırasında atılabilir, ör. başvurulmayan bir B karesi.') },
  ];

  /** A SimpleBlock or Block body: track vint, 16-bit relative timestamp, flags, frame data. */
  const block = (o: number, end: number, simple: boolean) => {
    const [l, track] = vint(b, o);
    if (!l || o + l + 3 > end) return void B.add(o, end - o, 'dat', t('Block data', 'Blok verisi'), by(end - o));
    B.add(o, l, 'hdr', t('Track number', 'İz numarası'), String(track));
    B.add(o + l, 2, 'hdr', t('Relative timestamp', 'Göreli zaman damgası'), String(dv.getInt16(o + l)), t('Added to the cluster’s Timestamp.', 'Kümenin Timestamp değerine eklenir.'));
    const f = b[o + l + 2]!;
    const lace = ['', ' Xiph', ' fixed', ' EBML'][(f >> 1) & 3];
    B.add(o + l + 2, 1, 'hdr', t('Block flags', 'Blok bayrakları'), `${hx(f)}${simple && f & 0x80 ? t(' keyframe', ' anahtar kare') : ''}${f & 0x08 ? t(' invisible', ' görünmez') : ''}${lace ? t(` lacing:${lace}`, ` lacing:${lace}`) : ''}${simple && f & 1 ? t(' discardable', ' atılabilir') : ''}`);
    B.bits(simple ? SIMPLE_BITS : BLOCK_BITS);
    if (o + l + 3 < end) B.add(o + l + 3, end - o - l - 3, 'dat', t('Frame data', 'Kare verisi'), by(end - o - l - 3), t('Codec data of the frame (or of several laced frames).', 'Karenin (ya da birden çok bitişik karenin) codec verisi.'));
  };

  /**
   * Elements from p to end; returns where it stopped. Inside an unknown-size element a level-1 ID
   * (another Cluster, Cues...) ends it. Segment's children each get their own region.
   */
  const walk = (p: number, end: number, depth: number, unknownParent: boolean, groupKids: boolean): number => {
    while (p < end) {
      if (count >= MAX_ELEMENTS) {
        B.add(p, end - p, 'dat', t('More elements', 'Diğer öğeler'), by(end - p), t(`Only the first ${MAX_ELEMENTS} elements are mapped one by one.`, `Yalnızca ilk ${MAX_ELEMENTS} öğe tek tek gösterilir.`));
        return end;
      }
      const [il, idv] = vint(b, p);
      const bad = !il || il > 4 || idv === 0;
      // IDs keep their marker bit, so the raw bytes are the ID
      const id = bad ? 0 : Array.from(b.subarray(p, p + il)).reduce((a, x) => a * 256 + x, 0);
      // past the Segment only the format's own top elements (Void and CRC-32 among them) are read on
      if (depth === 0 && segment && !LEVEL1.has(id) && id !== 0xec && id !== 0xbf) {
        B.group(t('Trailing data', 'Sondaki veri'));
        B.add(p, end - p, 'dat', t('Trailing data', 'Sondaki veri'), by(end - p), t('Bytes after the end of the Segment; they are not part of the file’s media.', 'Segment’in bitişinden sonraki byte’lar; dosyanın medyasına ait değildir.'));
        B.trailing();
        return end;
      }
      if (bad) {
        B.add(p, end - p, 'dat', t('Unreadable data', 'Okunamayan veri'), by(end - p), t('Bytes that do not start a valid EBML element.', 'Geçerli bir EBML öğesi başlatmayan byte’lar.'));
        return end;
      }
      if (unknownParent && depth >= 2 && LEVEL1.has(id)) return p;
      const [sl, size, unknown] = vint(b, p + il);
      if (!sl) {
        B.add(p, end - p, 'dat', t('Truncated element', 'Kesik öğe'), by(end - p));
        return end;
      }
      const [name, ty] = EL[id] ?? [hx(id), 'b' as Ty];
      const d = p + il + sl;
      const dEnd = unknown ? end : Math.min(d + size, end);
      count++;
      if (name === 'Segment' && depth === 0) segment = true;
      if (groupKids) B.group(name);
      B.add(p, il, 'sig', name, hx(id), D[name] ?? '');
      B.add(p + il, sl, 'len', t('Element size', 'Öğe boyutu'), unknown ? t('unknown (until the parent ends)', 'bilinmiyor (üst öğe bitene kadar)') : by(size));
      if (!unknown && d + size > end) B.bad(d + size > b.length);
      if (ty === 'm' && depth < MAX_DEPTH) {
        const stop = walk(d, dEnd, depth + 1, unknown, name === 'Segment');
        if (!unknown && stop < dEnd) B.add(stop, dEnd - stop, 'dat', t('Unparsed', 'Çözülmemiş'), by(dEnd - stop));
        p = unknown ? stop : dEnd;
      } else {
        if (d < dEnd) {
          if (name === 'SimpleBlock' || name === 'Block') block(d, dEnd, name === 'SimpleBlock');
          else B.add(d, dEnd - d, ty === 's' || ty === '8' ? 'str' : ty === 'b' ? 'dat' : 'hdr', name + t(' value', ' değeri'), value(ty, d, dEnd - d, name));
        }
        p = dEnd;
      }
    }
    return p;
  };
  walk(0, b.length, 0, false, true);
  // an EBML header alone is not a document: the Segment was cut off
  if (!segment) B.short(b.length);
  tour(b, B);
}


/** Level-1 elements before the first Cluster the tour may describe; past this step count it sums up the rest. */
const TOUR_PRE = 20;
/** TrackEntries the tour reads one by one. */
const TOUR_TRACKS = 3;
/** Element headers the tour reads in all, so a long file stays cheap. */
const TOUR_BUDGET = 50_000;
const SEEK_HEAD = 0x114d9b74, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CLUSTER = 0x1f43b675, CUES = 0x1c53bb6b, SEGMENT = 0x18538067;
const SIMPLE_BLOCK = 0xa3, BLOCK_GROUP = 0xa0;

// toLocaleString builds a formatter on every call
const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');

/** An element header: data runs from d to z, which stops at the parent's end (or, for an unknown size, where its children stop). */
interface El { p: number; id: number; il: number; sl: number; size: number; unknown: boolean; d: number; z: number }

/** Records how a player reads the file: EBML header, Segment, the level-1 elements up to the first Cluster, what the SeekHead lets it read early, then the clusters. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const S: [number, number, string][] = [];
  const step = (o: number, n: number, say: string) => void S.push([o, n, say]);
  let budget = TOUR_BUDGET;
  const num = (x: number) => t(EN.format(x), TR.format(x)).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(12))).replace('-', '−'); return t(s, s.replace('.', ',')); };
  const nm = (id: number) => EL[id]?.[0] ?? hx(id);
  const read = (p: number, end: number): El | undefined => {
    if (budget-- <= 0) return;
    const [il] = vint(b, p);
    if (!il || il > 4 || p + il >= end) return;
    const id = Array.from(b.subarray(p, p + il)).reduce((a, x) => a * 256 + x, 0);
    const [sl, size, unknown] = vint(b, p + il);
    if (!sl || p + il + sl > end || id === 0) return;
    const d = p + il + sl;
    return { p, id, il, sl, size, unknown, d, z: unknown ? end : Math.min(d + size, end) };
  };
  /** The file ends inside an element header that starts at p. */
  const cutAt = (p: number) => {
    const f = b[p] ?? 0, il = Math.clz32(f) - 23;
    if (!f || il > 4 || p >= len) return false;
    const g = b[p + il] ?? 0;
    return p + il >= len || (!!g && p + il + Math.clz32(g) - 23 > len);
  };
  const cutHere = t(', where the file ends inside an element header: it was cut short.', '; dosya orada bir öğe başlığının ortasında bitiyor: yarıda kesilmiş.');
  /** Elements from p to end; inside an unknown-size element a level-1 ID ends the list. `z` is where it stopped. */
  const list = (p: number, end: number, stopL1: boolean, cap: number, deep = 0) => {
    const out: El[] = [];
    while (p < end && out.length < cap) {
      const x = read(p, end);
      if (!x || (stopL1 && LEVEL1.has(x.id))) break;
      if (x.unknown && EL[x.id]?.[1] === 'm' && deep < 2) x.z = list(x.d, end, true, cap, deep + 1).z;
      out.push(x);
      p = x.z;
    }
    return { out, z: p };
  };
  const kids = (x: El, cap = 256) => list(x.d, x.z, x.unknown, cap).out;
  /** The element's whole value lies inside the file. */
  const whole = (x?: El) => !!x && !x.unknown && x.d + x.size <= len;
  const uint = (x?: El) => (whole(x) && x!.size <= 8 ? Array.from(b.subarray(x!.d, x!.z)).reduce((a, v) => a * 256 + v, 0) : undefined);
  const str = (x?: El) => (whole(x) ? new TextDecoder().decode(b.subarray(x!.d, Math.min(x!.z, x!.d + 64))).replace(/\0+$/, '') : undefined);
  const plural = (n: number, en: string, tr: string, ens = en + 's') => t(`${num(n)} ${n === 1 ? en : ens}`, `${num(n)} ${tr}`);
  /** How many children of a kind; when the file ends inside the parent, only a lower bound. */
  const count = (part: boolean, n: number, en: string, tr: string, ens = en + 's') => (part && !n ? t(`no complete ${en} before the end of the file`, `dosya sonundan önce eksiksiz ${tr} yok`)
    : t(`${part ? 'at least ' : ''}${num(n)} ${n === 1 ? en : ens}`, `${part ? 'en az ' : ''}${num(n)} ${tr}`));
  const at = (x: El) => t(`At ${hx(x.p)}: ${nm(x.id)}, ${x.unknown ? 'size unknown' : size(t, x.size)}`, `${hx(x.p)} konumunda ${nm(x.id)}, ${x.unknown ? 'boyutu bilinmiyor' : size(t, x.size)}`);
  const cut = (x: El) => (!x.unknown && x.d + x.size > len ? t(` It runs past the end of the file at ${hx(len)}: the file was cut short or the size is wrong.`, ` Öğe, ${hx(len)} konumundaki dosya sonunu aşıyor: ya dosya yarıda kesilmiş ya da boyut yanlış.`) : '');
  const skip = (x: El) => (x.unknown ? '' : `${hx(x.p)} + ${x.il + x.sl} + ${num(x.size)} = ${hx(x.d + x.size)}`);
  /** How a reader decodes the VINT at o: leading zero bits give its length, the rest is the value. */
  const vsay = (o: number, l: number, v: number, unk: boolean) => {
    const bits = b[o]!.toString(2).padStart(8, '0');
    const tail = unk ? t('every value bit is 1, which means the size is unknown', 'tüm değer bitleri 1; bu, boyutun bilinmediği anlamına gelir') : t(`without that marker bit the value is ${num(v)}`, `bu işaret biti atılınca değer ${num(v)}`);
    return t(`Its size starts with byte 0x${H2[b[o]!]} (binary ${bits}): ${l - 1} zero bit${l === 2 ? '' : 's'} before the first 1, so the size is ${l} byte${l === 1 ? '' : 's'} long; ${tail}.`,
      `Boyutun ilk byte’ı 0x${H2[b[o]!]} (ikilik ${bits}): ilk 1’den önce ${l - 1} sıfır bit var, yani boyut ${l} byte uzunluğunda; ${tail}.`);
  };
  const flush = () => { for (const [o, n, say] of S) B.step(o, n, say); };

  const head = read(0, len);
  if (!head || head.id !== 0x1a45dfa3) {
    if (len) step(0, Math.min(len, 4), t('The file does not start with a complete EBML header element: a reader cannot go on.', 'Dosya eksiksiz bir EBML başlık öğesiyle başlamıyor: okuyucu ilerleyemez.'));
    return flush();
  }
  step(0, head.d, t(`Read the first element ID: byte 0x1A has 3 zero bits before the first 1, so the ID is 4 bytes, 0x1A45DFA3, the EBML header. `, `İlk öğe kimliğini oku: 0x1A byte’ında ilk 1’den önce 3 sıfır bit var; kimlik 4 byte: 0x1A45DFA3, yani EBML başlığı. `)
    + vsay(head.il, head.sl, head.size, head.unknown) + (head.unknown ? '' : t(` Its children run from ${hx(head.d)} to ${hx(head.d + head.size)}.`, ` Alt öğeleri ${hx(head.d)} ile ${hx(head.d + head.size)} arasında.`)) + cut(head));
  const hk = kids(head, 32);
  const hf = (id: number) => hk.find((x) => x.id === id);
  const dt = hf(0x4282), doc = str(dt), dtv = uint(hf(0x4287)), dtr = uint(hf(0x4285)), mid = uint(hf(0x42f2)), msz = uint(hf(0x42f3));
  step(dt ? dt.p : head.d, dt ? dt.z - dt.p : head.z - head.d, (doc === undefined
    ? t('The header has no complete DocType, so it does not say which document type follows.', 'Başlıkta eksiksiz bir DocType yok; ardından hangi belge türünün geldiğini söylemiyor.')
    : t(`DocType "${doc}"${dtv === undefined ? '' : `, written to version ${dtv}`}${dtr === undefined ? '' : `; a reader needs version ${dtr} or later to read it`}.`, `Belge türü (DocType) "${doc}"${dtv === undefined ? '' : `, ${dtv}. sürüme göre yazılmış`}${dtr === undefined ? '' : `; okuyucunun onu okuyabilmesi için ${dtr}. ya da sonraki bir sürümü desteklemesi gerekir`}.`))
    + (mid !== undefined && msz !== undefined ? t(` IDs here are at most ${mid} bytes and sizes at most ${msz}.`, ` Burada kimlikler en çok ${mid}, boyutlar en çok ${msz} byte.`) : ''));

  if (head.unknown) {
    step(head.p, head.d - head.p, t('The EBML header must have a known size: with this one a reader cannot tell where the Segment starts.', 'EBML başlığının boyutu bilinmeli: bu boyutla okuyucu Segment’in nerede başladığını bulamaz.'));
    return flush();
  }
  if (head.z >= len) {
    step(head.p, head.d - head.p, t(`The file ends at ${hx(len)}, before any Segment: there is no media to read.`, `Dosya ${hx(len)} konumunda, hiçbir Segment gelmeden bitiyor: okunacak medya yok.`));
    return flush();
  }
  const seg = read(head.z, len);
  if (!seg || seg.id !== SEGMENT) {
    step(head.z, len - head.z, seg ? t(`${at(seg)}, not a Segment: a reader finds no Segment and stops.`, `${at(seg)}; bu bir Segment değil: okuyucu Segment bulamaz ve durur.`) : cutAt(head.z) ? t(`The file ends inside the element header at ${hx(head.z)}, where the Segment should start: a reader finds no Segment and stops.`, `Dosya, Segment’in başlaması gereken ${hx(head.z)} konumundaki öğe başlığının ortasında bitiyor: okuyucu Segment bulamaz ve durur.`)
      : t(`The bytes at ${hx(head.z)} do not start a valid element: a reader finds no Segment and stops.`, `${hx(head.z)} konumundaki byte’lar geçerli bir öğe başlatmıyor: okuyucu Segment bulamaz ve durur.`));
    return flush();
  }
  const base = seg.d;
  const segEnd = seg.d + seg.size;
  step(seg.p, seg.d - seg.p, t(`At ${hx(seg.p)}: Segment, ID 0x18538067. `, `${hx(seg.p)} konumunda Segment, kimlik 0x18538067. `) + vsay(seg.p + seg.il, seg.sl, seg.size, seg.unknown)
    + (seg.unknown ? t(` The Segment runs to the end of the file at ${hx(len)}.`, ` Segment, ${hx(len)} konumundaki dosya sonuna kadar sürer.`)
      : t(` Its data runs from ${hx(base)} to ${hx(base)} + ${num(seg.size)} = ${hx(segEnd)}${segEnd === len ? ', the end of the file' : ''}.`, ` Verisi ${hx(base)} konumundan ${hx(base)} + ${num(seg.size)} = ${hx(segEnd)} konumuna${segEnd === len ? ', yani dosyanın sonuna' : ''} kadar sürer.`))
    + t(` Positions inside it count from ${hx(base)}.`, ` İçindeki konumlar ${hx(base)} konumundan sayılır.`));

  const L = list(seg.d, seg.z, false, TOUR_BUDGET);
  const spent = budget <= 0;
  const seen = new Set<number>();
  // blocks name tracks and count in TimestampScale units wherever Tracks and Info sit in the file
  const tracks = new Map<number, string>();
  let tracksWhole = true;
  let scale = 1_000_000;
  for (const x of L.out) {
    if (x.id === TRACKS) {
      tracksWhole &&= whole(x);
      for (const e of kids(x, 1024).filter((k) => k.id === 0xae)) {
        const kk = kids(e, 64);
        const n = uint(kk.find((k) => k.id === 0xd7));
        if (n !== undefined && !tracks.has(n)) tracks.set(n, str(kk.find((k) => k.id === 0x86)) ?? '');
      }
    }
  }
  const info = L.out.find((x) => x.id === INFO);
  scale = (info && uint(kids(info).find((k) => k.id === 0x2ad7b1))) || scale;
  const secs = (u: number) => { const v = (u * scale) / 1e9; return Number.isFinite(v) ? t(`${real(v)} s`, `${real(v)} saniye`) : t('too long to count in seconds', 'saniyeyle sayılamayacak kadar uzun'); };
  const seeks: [number, number][] = [];
  const cluster = (p: number) => L.out.find((x) => x.p === p);

  /** The steps for one level-1 element; `jump` names the SeekHead entry that led there. */
  const describe = (x: El, jump = '') => {
    seen.add(x.p);
    const head = jump + at(x);
    if (x.id === SEEK_HEAD) {
      const es = kids(x).filter((k) => k.id === 0x4dbb).map((s) => {
        const kk = kids(s, 8);
        const i = kk.find((k) => k.id === 0x53ab);
        return { s, id: uint(i && i.size <= 4 ? i : undefined), pos: uint(kk.find((k) => k.id === 0x53ac)) };
      });
      const ok = es.filter((e) => e.id !== undefined && e.pos !== undefined);
      for (const e of ok) seeks.push([e.id!, e.pos!]);
      const where = ok.slice(0, 6).map((e) => `${nm(e.id!)} → ${hx(base + e.pos!)}`).join(', ') + (ok.length > 6 ? ', …' : '');
      step(x.p, x.d - x.p, `${head}: ` + t(`${count(!!cut(x), es.length, 'Seek entry', 'Seek kaydı', 'Seek entries')}${where ? `: ${where}` : ''}. A reader uses them to find elements without walking the whole file.`, `${count(!!cut(x), es.length, 'Seek entry', 'Seek kaydı')}${where ? `: ${where}` : ''}. Okuyucu bunlarla öğeleri tüm dosyayı dolaşmadan bulur.`) + cut(x));
      const e = ok[0];
      if (e) {
        const to = base + e.pos!;
        const there = to < len ? read(to, len) : undefined;
        step(e.s.p, e.s.z - e.s.p, t(`First Seek: SeekID ${hx(e.id!)} (${nm(e.id!)}), SeekPosition ${num(e.pos!)}. Add it to the Segment data start: ${hx(base)} + ${num(e.pos!)} = ${hx(to)}`, `İlk Seek: SeekID ${hx(e.id!)} (${nm(e.id!)}), SeekPosition ${num(e.pos!)}. Bunu Segment verisinin başına ekle: ${hx(base)} + ${num(e.pos!)} = ${hx(to)}`)
          + (to >= len ? t(`, past the end of the file at ${hx(len)}: that element is missing.`, `; bu, ${hx(len)} konumundaki dosya sonunun ötesinde: o öğe eksik.`)
            : there?.id === e.id ? t(`, where the ${nm(e.id!)} element starts.`, `; ${nm(e.id!)} öğesi tam orada başlıyor.`)
            : !there && cutAt(to) ? cutHere
            : t(`, but no ${nm(e.id!)} element starts there: the entry is wrong.`, `; ama orada bir ${nm(e.id!)} öğesi başlamıyor: kayıt yanlış.`)));
      }
    } else if (x.id === INFO) {
      const ik = kids(x);
      const ts = ik.find((k) => k.id === 0x2ad7b1), du = ik.find((k) => k.id === 0x4489);
      const sv = uint(ts);
      if (sv) scale = sv;
      const tsay = sv ? t(`TimestampScale ${num(sv)}: one timestamp unit is ${num(sv)} ns${sv === 1e6 ? ', a millisecond' : ''}.`, `TimestampScale ${num(sv)}: bir zaman damgası birimi ${num(sv)} ns${sv === 1e6 ? ', yani bir milisaniye' : ''}.`)
        : !ts && cut(x) ? t('No TimestampScale comes before the end of the file, so the default of 1,000,000 ns (a millisecond) per unit applies.', 'Dosya sonundan önce TimestampScale gelmiyor; birim başına varsayılan 1.000.000 ns (bir milisaniye) geçerli.')
        : t(`It has no usable TimestampScale, so the default of 1,000,000 ns (a millisecond) per unit applies.`, `Kullanılabilir bir TimestampScale yok; birim başına varsayılan 1.000.000 ns (bir milisaniye) geçerli.`);
      step(x.p, (ts ? ts.z : x.d) - x.p, `${head}. ${tsay}` + (du || cut(x) ? '' : t(' It has no Duration: the length is not given here.', ' Duration yok: süre burada verilmiyor.')) + cut(x));
      if (du) {
        const f = whole(du) ? du.size === 4 ? dv.getFloat32(du.d) : du.size === 8 ? dv.getFloat64(du.d) : undefined : undefined;
        step(du.p, du.z - du.p, f !== undefined && !Number.isFinite(f)
          ? t(`Duration, a ${du.size * 8}-bit float: ${typed(t, f)}. That gives no length.`, `Duration, ${du.size * 8} bitlik kayan nokta sayısı: ${typed(t, f)}. Bu, bir süre vermez.`)
          : f === undefined
          ? t(`Duration is ${size(t, du.size)}${whole(du) ? '' : ', cut off'}: not a readable 4- or 8-byte float.`, `Duration ${size(t, du.size)}${whole(du) ? '' : ' ve kesik'}: okunabilir 4 ya da 8 byte’lık bir kayan nokta sayısı değil.`)
          : t(`Duration, a ${du.size * 8}-bit float: ${Number.isInteger(f) ? num(f) : real(f)} units × ${num(scale)} ns = ${secs(f)}.`, `Duration, ${du.size * 8} bitlik kayan nokta sayısı: ${Number.isInteger(f) ? num(f) : real(f)} birim × ${num(scale)} ns = ${secs(f)}.`));
      }
    } else if (x.id === TRACKS) {
      const te = kids(x, 1024).filter((k) => k.id === 0xae);
      step(x.p, x.d - x.p, `${head}: ` + t(`${count(!!cut(x), te.length, 'TrackEntry', 'TrackEntry', 'TrackEntries')}. A reader needs them before any block: each block names its track by number.`, `${count(!!cut(x), te.length, 'TrackEntry', 'TrackEntry')}. Okuyucunun bunlara her bloktan önce ihtiyacı var: her blok izini numarasıyla belirtir.`) + cut(x));
      for (const [i, e] of te.entries()) {
        const kk = kids(e, 64);
        const f = (id: number) => kk.find((k) => k.id === id);
        const n = uint(f(0xd7)), ty = uint(f(0x83)), codec = str(f(0x86)), cp = f(0x63a2);
        if (i >= TOUR_TRACKS) continue;
        const kind = ty === undefined ? '' : ({ 1: t(' (video)', ' (video)'), 2: t(' (audio)', ' (ses)'), 17: t(' (subtitle)', ' (altyazı)') } as Record<number, string>)[ty] ?? '';
        const w = whole(e);
        const parts = [n === undefined ? w && t('no TrackNumber', 'TrackNumber yok') : `TrackNumber ${n}`, ty === undefined ? w && t('no TrackType', 'TrackType yok') : `TrackType ${ty}${kind}`, codec === undefined ? w && t('no CodecID', 'CodecID yok') : `CodecID ${codec}`, !cp && w && t('no CodecPrivate', 'CodecPrivate yok')].filter(Boolean);
        const of = cut(x) ? '' : t(` of ${num(te.length)}`, `/${num(te.length)}`);
        step(e.p, e.z - e.p, t(`Track ${i + 1}${of}, at ${hx(e.p)}${parts.length ? ': ' : ''}${parts.join(', ')}.`, `İz ${i + 1}${of}, ${hx(e.p)} konumunda${parts.length ? ': ' : ''}${parts.join(', ')}.`) + cut(e));
        if (cp && cp.d < cp.z) {
          let k = 0;
          while (k < 8 && cp.d + k < cp.z && b[cp.d + k]! >= 0x20 && b[cp.d + k]! < 0x7f) k++;
          const sig = k >= 4 ? new TextDecoder().decode(b.subarray(cp.d, cp.d + k)) : '';
          step(cp.d, cp.z - cp.d, t(`CodecPrivate, ${size(t, cp.size)}: setup data the ${codec ?? 'track’s'} decoder gets before the first frame${sig ? `; it starts with "${sig}"` : ''}.`, `CodecPrivate, ${size(t, cp.size)}: ${codec ?? 'izin'} çözücüsünün ilk kareden önce aldığı kurulum verisi${sig ? `; "${sig}" ile başlıyor` : ''}.`) + cut(cp));
        }
      }
      if (te.length > TOUR_TRACKS) {
        const p = te[TOUR_TRACKS]!.p;
        step(p, te.at(-1)!.z - p, t(`${plural(te.length - TOUR_TRACKS, 'more TrackEntry', 'TrackEntry daha', 'more TrackEntries')}, read the same way.`, `${num(te.length - TOUR_TRACKS)} TrackEntry daha; aynı şekilde okunur.`));
      }
    } else if (x.id === CUES) {
      const ck = list(x.d, x.z, x.unknown, 10_000);
      const cps = ck.out.filter((k) => k.id === 0xbb);
      const n = count(ck.z < x.z || !!cut(x), cps.length, 'CuePoint', 'CuePoint');
      step(x.p, x.d - x.p, `${head}: ` + t(`the seek index, ${n}. Each CuePoint gives a time and the cluster to start reading from.`, `atlama dizini, ${n}. Her CuePoint bir zaman ve okumaya başlanacak kümeyi verir.`) + cut(x));
      const c = cps[0];
      if (c) {
        const kk = kids(c, 16);
        const ct = uint(kk.find((k) => k.id === 0xb3));
        const tp = kk.find((k) => k.id === 0xb7);
        const pk = tp ? kids(tp, 16) : [];
        const tr = uint(pk.find((k) => k.id === 0xf7)), cpos = uint(pk.find((k) => k.id === 0xf1)), rel = uint(pk.find((k) => k.id === 0xf0));
        const to = cpos === undefined ? 0 : base + cpos;
        const cl = cpos === undefined || to >= len ? undefined : read(to, len);
        const hit = cl?.id === CLUSTER;
        const blk = hit && rel !== undefined ? read(cl!.d + rel, cl!.z) : undefined;
        step(c.p, c.z - c.p, t(`First CuePoint: ${ct === undefined ? 'no complete CueTime' : `CueTime ${num(ct)} (${secs(ct)})`}${tr === undefined ? '' : `, track ${tr}`}`, `İlk CuePoint: ${ct === undefined ? 'eksiksiz CueTime yok' : `CueTime ${num(ct)} (${secs(ct)})`}${tr === undefined ? '' : `, iz ${tr}`}`)
          + (cpos === undefined ? t(', but no CueClusterPosition: it points nowhere.', ', ama CueClusterPosition yok: hiçbir yeri göstermiyor.')
            : t(`, CueClusterPosition ${num(cpos)}: ${hx(base)} + ${num(cpos)} = ${hx(to)}`, `, CueClusterPosition ${num(cpos)}: ${hx(base)} + ${num(cpos)} = ${hx(to)}`)
              + (to >= len ? t(`, past the end of the file at ${hx(len)}.`, `; bu, ${hx(len)} konumundaki dosya sonunun ötesinde.`)
                : hit ? t(', a Cluster.', '; orada bir Cluster var.') : !cl && cutAt(to) ? cutHere : t(', where no Cluster starts: the cue is wrong.', '; orada bir Cluster başlamıyor: işaret yanlış.'))
              + (hit && rel !== undefined ? t(` CueRelativePosition ${num(rel)} counts from its data at ${hx(cl!.d)}: ${hx(cl!.d)} + ${num(rel)} = ${hx(cl!.d + rel)}${blk && (blk.id === SIMPLE_BLOCK || blk.id === BLOCK_GROUP) ? `, the ${nm(blk.id)}` : ', where no block starts'}.`, ` CueRelativePosition ${num(rel)}, kümenin ${hx(cl!.d)} konumundaki verisinden sayılır: ${hx(cl!.d)} + ${num(rel)} = ${hx(cl!.d + rel)}${blk && (blk.id === SIMPLE_BLOCK || blk.id === BLOCK_GROUP) ? `; orada ${nm(blk.id)} var` : '; orada blok başlamıyor'}.`) : '')));
      }
    } else if (x.id === 0x1254c367 || x.id === 0x1043a770 || x.id === 0x1941a469) {
      const kk = kids(x, 1024);
      const n = (id: number, en: string, ens = en + 's') => count(!!cut(x), kk.filter((k) => k.id === id).length, en, en, ens);
      const what = x.id === 0x1254c367 ? t(`${n(0x7373, 'Tag')}. Tags are name and value pairs about the file or its tracks; no frame depends on them.`, `${n(0x7373, 'Tag')}. Tag’ler dosya ya da izleri hakkında ad ve değer çiftleridir; hiçbir kare bunlara bağlı değil.`)
        : x.id === 0x1043a770 ? t(`${n(0x45b9, 'EditionEntry', 'EditionEntries')}. EditionEntries hold the chapter marks.`, `${n(0x45b9, 'EditionEntry')}. EditionEntry’ler bölüm işaretlerini taşır.`)
        : t(`${n(0x61a7, 'AttachedFile')}. AttachedFiles carry files with the media, such as fonts.`, `${n(0x61a7, 'AttachedFile')}. AttachedFile’lar medyayla birlikte yazı tipi gibi dosyalar taşır.`);
      step(x.p, x.d - x.p, `${head}: ${what}` + cut(x));
    } else {
      const why = x.id === 0xec ? t(': padding a writer keeps so it can grow an element in place.', ': yazıcının bir öğeyi yerinde büyütebilmek için ayırdığı dolgu.') : t('. A reader that does not need it', '. Ona ihtiyacı olmayan okuyucu');
      step(x.p, x.d - x.p, head + (x.id === 0xec ? why + t(' A reader skips it by its size', ' Okuyucu onu boyutuna bakarak atlar') : why + t(' skips it by its size', ' onu boyutuna bakarak atlar'))
        + (x.unknown ? '.' : `: ${skip(x)}.`) + cut(x));
    }
  };

  const fc = L.out.findIndex((x) => x.id === CLUSTER);
  const pre = fc < 0 ? L.out : L.out.slice(0, fc);
  for (const [i, x] of pre.entries()) {
    if (S.length >= TOUR_PRE) {
      const p = x.p;
      step(p, pre.at(-1)!.z - p, t(`${plural(pre.length - i, 'more element', 'öğe daha')} up to ${hx(pre.at(-1)!.z)}: ${[...new Set(pre.slice(i).map((k) => nm(k.id)))].slice(0, 5).join(', ')}. A reader reads or skips each by its size.`, `${hx(pre.at(-1)!.z)} konumuna kadar ${num(pre.length - i)} öğe daha: ${[...new Set(pre.slice(i).map((k) => nm(k.id)))].slice(0, 5).join(', ')}. Okuyucu her birini okur ya da boyutuna bakarak atlar.`));
      break;
    }
    describe(x);
  }

  const first = L.out[fc];
  if (first) {
    // what the SeekHead places past the first Cluster can be read before the media
    for (const [id, pos] of seeks) {
      const x = cluster(base + pos);
      if (S.length >= 26 || !x || x.id !== id || x.id === CLUSTER || x.p < first.p || seen.has(x.p)) continue;
      describe(x, t(`The SeekHead entry for ${nm(id)} gives ${hx(base)} + ${num(pos)} = ${hx(x.p)}, past the first Cluster: a reader can read it now, before any frame. `, `SeekHead’deki ${nm(id)} kaydı ${hx(base)} + ${num(pos)} = ${hx(x.p)} veriyor; ilk Cluster’ın ötesinde: okuyucu onu şimdi, hiçbir kareden önce okuyabilir. `));
    }
    const all = L.out.filter((x) => x.id === CLUSTER);
    const C = list(first.d, first.z, first.unknown, 10_000);
    const ck = C.out;
    // the list stopped at bytes it could not read, or the file ends inside the cluster: later blocks may be missing
    const partial = C.z < first.z || cut(first) !== '';
    const most = L.z < seg.z ? t('at least ', 'en az ') : '';
    step(first.p, first.d - first.p, `${at(first)}: ` + (all.length === 1 && !most ? t('the only Cluster, where the frames begin.', 'tek Cluster; kareler burada başlar.') : t(`the first of ${most}${plural(all.length, 'Cluster', '')}, where the frames begin.`, `${most}${num(all.length)} Cluster’ın ilki; kareler burada başlar.`))
      + (!first.unknown ? '' : first.z < len ? t(` With no size, it ends where the next level-1 element starts, at ${hx(first.z)}.`, ` Boyutu olmadığı için bir sonraki 1. düzey öğenin başladığı ${hx(first.z)} konumunda biter.`)
        : t(` With no size, it runs to the end of the file at ${hx(len)}.`, ` Boyutu olmadığı için ${hx(len)} konumundaki dosya sonuna kadar sürer.`)) + cut(first));
    const tsEl = ck.find((k) => k.id === 0xe7);
    const cts = uint(tsEl);
    if (tsEl) step(tsEl.p, tsEl.z - tsEl.p, cts === undefined ? t('Its Timestamp is cut off: block times cannot be worked out.', 'Timestamp kesik: blok zamanları hesaplanamaz.') : t(`Timestamp ${num(cts)} (${secs(cts)}): every block in this cluster adds its own relative timestamp to it.`, `Timestamp ${num(cts)} (${secs(cts)}): bu kümedeki her blok kendi göreli zaman damgasını buna ekler.`));
    else step(first.p, first.d - first.p, partial ? t(`The readable part of this Cluster, up to ${hx(C.z)}, has no Timestamp: block times cannot be worked out.`, `Bu kümenin ${hx(C.z)} konumuna kadar okunabilen kısmında Timestamp yok: blok zamanları hesaplanamaz.`)
      : t('This Cluster has no Timestamp, which every Cluster must have: block times cannot be worked out.', 'Bu kümede, her Cluster’da bulunması gereken Timestamp yok: blok zamanları hesaplanamaz.'));
    const blocks = ck.filter((k) => k.id === SIMPLE_BLOCK || k.id === BLOCK_GROUP);
    /** The block header at d: [track VINT length, track, relative timestamp, flags], or undefined when cut off. */
    const bh = (d: number, end: number) => {
      const [l, tr] = vint(b, d);
      return l && d + l + 3 <= end ? [l, tr, dv.getInt16(d + l), b[d + l + 2]!] as const : undefined;
    };
    const when = (rel: number) => (cts === undefined ? '' : t(`, so ${num(cts)} + ${num(rel)} = ${num(cts + rel)} units = ${secs(cts + rel)}`, `; yani ${num(cts)} + ${num(rel)} = ${num(cts + rel)} birim = ${secs(cts + rel)}`));
    const trk = (tr: number) => (tracks.get(tr) ? ` (${tracks.get(tr)})` : tracks.has(tr) || !tracksWhole ? '' : t(', which no TrackEntry has', '; hiçbir TrackEntry bu numarayı taşımıyor'));
    const block = (k: El) => {
      const simple = k.id === SIMPLE_BLOCK;
      const g = simple ? undefined : kids(k, 32);
      const blk = simple ? k : g!.find((x) => x.id === 0xa1);
      const h = blk && bh(blk.d, blk.z);
      const intro = simple ? t(`At ${hx(k.p)}: SimpleBlock, ${size(t, k.size)}.`, `${hx(k.p)} konumunda SimpleBlock, ${size(t, k.size)}.`) : t(`At ${hx(k.p)}: BlockGroup, ${size(t, k.size)}, holding a Block.`, `${hx(k.p)} konumunda BlockGroup, ${size(t, k.size)}; içinde bir Block var.`);
      if (!h) return step(k.p, k.z - k.p, intro + (!blk ? t(' Its block header is missing', ' Blok başlığı yok') : blk.d < blk.z && !b[blk.d] ? t(' Its track number is not a valid VINT', ' İz numarası geçerli bir VINT değil') : whole(blk) ? t(' It is too short to hold a block header', ' Bir blok başlığını taşıyamayacak kadar kısa') : t(' Its block header is cut off', ' Blok başlığı kesik')) + t(': the frame cannot be placed.', ': kare yerleştirilemez.'));
      const [l, tr, rel, f] = h;
      const lace = ['', 'Xiph', t('fixed-size', 'sabit boyutlu'), 'EBML'][(f >> 1) & 3];
      const data = blk!.d + l + 3;
      const say = intro + t(` Track number: VINT 0x${H2[b[blk!.d]!]}, ${l} byte${l === 1 ? '' : 's'}, value ${tr}${trk(tr)}. Relative timestamp, a signed 16-bit number: ${num(rel)}${when(rel)}. Flags 0x${H2[f]}`, ` İz numarası: VINT 0x${H2[b[blk!.d]!]}, ${l} byte, değer ${tr}${trk(tr)}. Göreli zaman damgası, işaretli 16 bitlik sayı: ${num(rel)}${when(rel)}. Bayraklar 0x${H2[f]}`)
        + (simple ? t(`: ${f & 0x80 ? 'keyframe' : 'not a keyframe'}`, `: ${f & 0x80 ? 'anahtar kare' : 'anahtar kare değil'}`) : '')
        + (lace ? t(`, ${lace} lacing packs several frames into it`, `; ${lace} lacing birden çok kareyi içine paketler`) : t(', no lacing', ', lacing yok')) + '.';
      if (simple) return step(k.p, data - k.p, say + t(` The frame data follows: ${size(t, Math.max(blk!.z - data, 0))} from ${hx(data)}.`, ` Ardından kare verisi gelir: ${hx(data)} konumundan ${size(t, Math.max(blk!.z - data, 0))}.`) + cut(k));
      const ref = g!.some((x) => x.id === 0xfb);
      const du = uint(g!.find((x) => x.id === 0x9b));
      step(k.p, k.z - k.p, say + (ref ? t(' It has a ReferenceBlock, so it needs another frame to be decoded; the value points to that frame by relative time, or is 0 when it is not known.', ' ReferenceBlock var; yani çözülmesi için başka bir kare gerekir. Değer o kareyi göreli zamanla gösterir, bilinmiyorsa 0’dır.') : t(' It has no ReferenceBlock, so it names no frame it depends on.', ' ReferenceBlock yok; bağlı olduğu bir kare belirtmiyor.'))
        + (du === undefined ? '' : t(` BlockDuration ${num(du)} units = ${secs(du)}.`, ` BlockDuration ${num(du)} birim = ${secs(du)}.`)) + cut(k));
    };
    const shown = new Set<number>([0, blocks[0]?.id === SIMPLE_BLOCK ? blocks.findIndex((k) => k.id === BLOCK_GROUP) : -1].filter((i) => i >= 0 && i < blocks.length));
    const run = (a: number, z: number) => {
      if (a >= z) return;
      const last = blocks[z - 1]!;
      const lb = last.id === SIMPLE_BLOCK ? bh(last.d, last.z) : (() => { const x = kids(last, 32).find((k) => k.id === 0xa1); return x && bh(x.d, x.z); })();
      const readable = partial && z === blocks.length;
      step(blocks[a]!.p, last.z - blocks[a]!.p, t(`${plural(z - a, 'more block', 'blok daha')}, read the same way`, `${num(z - a)} blok daha; aynı şekilde okunur`)
        + (lb ? t(`; the last${readable ? ' readable one' : ''}, at ${hx(last.p)}, has relative timestamp ${num(lb[2])}${when(lb[2])}.`, `; ${readable ? 'okunabilen ' : ''}sonuncusu ${hx(last.p)} konumunda, göreli zaman damgası ${num(lb[2])}${when(lb[2])}.`) : '.'));
    };
    if (!blocks.length) step(first.p, first.d - first.p, partial ? t(`The readable part of this Cluster, up to ${hx(C.z)}, holds no block.`, `Bu kümenin ${hx(C.z)} konumuna kadar okunabilen kısmında hiç blok yok.`) : t('This Cluster holds no block.', 'Bu kümede hiç blok yok.'));
    let from = 0;
    for (const i of [...shown].sort((a, z) => a - z)) {
      run(from, i);
      block(blocks[i]!);
      from = i + 1;
    }
    run(from, blocks.length);
    if (all.length > 1) {
      const p = all[1]!.p, last = all.at(-1)!;
      const lt = uint(list(last.d, last.z, last.unknown, 8).out.find((k) => k.id === 0xe7));
      step(p, last.z - p, t(`${plural(all.length - 1, 'more Cluster', 'Cluster daha')} from ${hx(p)} to ${hx(last.z)}, ${all.length > 2 ? 'each ' : ''}read the same way: its Timestamp, then its blocks.${lt === undefined ? '' : ` The last starts at timestamp ${num(lt)} (${secs(lt)}).`}`, `${hx(p)} ile ${hx(last.z)} arasında ${num(all.length - 1)} Cluster daha; ${all.length > 2 ? 'her biri ' : ''}aynı şekilde okunur: önce Timestamp, sonra bloklar.${lt === undefined ? '' : ` Sonuncusu ${num(lt)} zaman damgasında (${secs(lt)}) başlar.`}`));
    }
    const lastC = L.out.lastIndexOf(all.at(-1)!);
    for (const [i, x] of L.out.slice(lastC + 1).entries()) {
      if (S.length >= 36) {
        const rest = L.out.slice(lastC + 1 + i);
        step(x.p, rest.at(-1)!.z - x.p, t(`${plural(rest.length, 'more element', 'öğe daha')} up to ${hx(rest.at(-1)!.z)}, read or skipped by size.`, `${hx(rest.at(-1)!.z)} konumuna kadar ${num(rest.length)} öğe daha; okunur ya da boyutuna bakarak atlanır.`));
        break;
      }
      if (seen.has(x.p)) step(x.p, x.d - x.p, t(`At ${hx(x.p)}: ${nm(x.id)}, already read through the SeekHead; skip it${x.unknown ? '' : `: ${skip(x)}`}.`, `${hx(x.p)} konumunda ${nm(x.id)}; SeekHead sayesinde zaten okundu, atla${x.unknown ? '' : `: ${skip(x)}`}.`));
      else describe(x);
    }
  } else if (L.out.length && L.z >= seg.z) step(L.out.at(-1)!.p, L.out.at(-1)!.d - L.out.at(-1)!.p, segEnd > len && !seg.unknown ? t('No Cluster comes before the end of the file: there are no frames to play.', 'Dosya sonundan önce hiçbir Cluster gelmiyor: oynatılacak kare yok.') : t('The Segment holds no Cluster: there are no frames to play.', 'Segment hiç Cluster taşımıyor: oynatılacak kare yok.'));

  if (L.z < seg.z) step(L.z, seg.z - L.z, spent
    ? t(`This tour stops reading after ${num(TOUR_BUDGET)} element headers; a reader goes on the same way to ${hx(seg.z)}.`, `Bu tur ${num(TOUR_BUDGET)} öğe başlığından sonra okumayı bırakır; okuyucu aynı şekilde ${hx(seg.z)} konumuna kadar ilerler.`)
    : seg.z === len && cutAt(L.z) ? t(`The file ends inside the element header at ${hx(L.z)}: it was cut short.`, `Dosya, ${hx(L.z)} konumundaki öğe başlığının ortasında bitiyor: yarıda kesilmiş.`)
    : t(`The bytes at ${hx(L.z)} do not start a valid element: a reader cannot go on.`, `${hx(L.z)} konumundaki byte’lar geçerli bir öğe başlatmıyor: okuyucu ilerleyemez.`));
  else if (S.length) {
    const end = seg.unknown ? t(` The Segment has no size, so it ends with the file at ${hx(len)}.`, ` Segment’in boyutu yok; dosyayla birlikte ${hx(len)} konumunda biter.`)
      : segEnd > len ? t(` The file ends at ${hx(len)}, before the Segment’s end at ${hx(segEnd)}: it was cut short.`, ` Dosya, Segment’in ${hx(segEnd)} konumundaki sonundan önce, ${hx(len)} konumunda bitiyor: yarıda kesilmiş.`)
      : segEnd < len ? t(` The Segment ends at ${hx(segEnd)}; the ${size(t, len - segEnd)} after it are not part of it.`, ` Segment ${hx(segEnd)} konumunda biter; ondan sonraki ${size(t, len - segEnd)} ona ait değil.`)
      : t(` The Segment and the file end at ${hx(len)}.`, ` Segment ve dosya ${hx(len)} konumunda biter.`);
    S[S.length - 1]![2] += end;
  }
  flush();
}
