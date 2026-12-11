import { at, by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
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
      const f = n === 4 ? dv.getFloat32(o) : n === 8 ? dv.getFloat64(o) : NaN;
      return name === 'Duration' ? `${f} (${((f * scale) / 1e9).toFixed(3)} s)` : String(f);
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
      if (!il || il > 4 || idv === 0) {
        B.add(p, end - p, 'dat', t('Unreadable data', 'Okunamayan veri'), by(end - p), t('Bytes that do not start a valid EBML element.', 'Geçerli bir EBML öğesi başlatmayan byte’lar.'));
        return end;
      }
      // IDs keep their marker bit, so the raw bytes are the ID
      const id = Array.from(b.subarray(p, p + il)).reduce((a, x) => a * 256 + x, 0);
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
      if (name === 'Segment') segment = true;
      if (groupKids) B.group(name);
      B.add(p, il, 'sig', name, hx(id), D[name] ?? '');
      B.add(p + il, sl, 'len', t('Element size', 'Öğe boyutu'), unknown ? t('unknown (until the parent ends)', 'bilinmiyor (üst öğe bitene kadar)') : by(size));
      if (!unknown && d + size > b.length) B.bad(true);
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
}
