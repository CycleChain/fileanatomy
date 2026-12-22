import { by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Builder } from '../core/model';

const MAX_CHUNKS = 10_000;
/** Strings, markers, regions, channels or comments mapped one by one in a chunk; the rest of the chunk is one field. */
const MAX_ITEMS = 500;
/** Packet table entries shown one by one; the rest are one field. */
const MAX_PACKETS = 64;
/** Text values are cut at 160 chars by the builder; decoding more is wasted work. */
const TEXT_PEEK = 400;
/** Chunks in a row the read-order tour steps over one by one before it sums up the rest. */
const TOUR_RUN = 5;
/** Channels of the first frame the tour spells out. */
const TOUR_CH = 6;

const scratch = new DataView(new ArrayBuffer(8));
const f32 = (x: Int) => (scratch.setUint32(0, Number(x)), scratch.getFloat32(0));
const f64 = (x: Int) => (scratch.setBigUint64(0, BigInt(x)), scratch.getFloat64(0));
/** A stored float for showing; one that is infinite or not a number is said in words. */
const float = (t: T, x: number, unit = '', show: (x: number) => string = String) => (Number.isFinite(x) ? show(x) + unit : t('not a usable number', 'kullanılabilir bir sayı değil'));
const i64 = (x: Int) => Number(BigInt.asIntN(64, BigInt(x)));
const i32 = (x: Int) => Number(x) | 0;
/** The same number in full, for showing: a JS number rounds from 2^53 on. */
const s64 = (x: Int) => BigInt.asIntN(64, BigInt(x));

/** Chunk types of the specification, and those only Apple's CAFFile.h lists. */
const chunkDesc = (t: T): Record<string, string> => ({
  desc: t('Audio Description chunk: sample rate, format, packet size and channels. It must come first.', 'Ses tanımı bloğu: örnekleme hızı, biçim, paket boyutu ve kanallar. İlk sırada olmalıdır.'),
  data: t('Audio Data chunk: an edit count and then the audio itself.', 'Ses verisi bloğu: bir düzenleme sayacı, ardından sesin kendisi.'),
  pakt: t('Packet Table chunk: the length of the audio and, when packets vary, the size of each one.', 'Paket tablosu bloğu: sesin uzunluğu ve, paketler değişkense, her birinin boyutu.'),
  chan: t('Channel Layout chunk: which speaker each channel belongs to.', 'Kanal düzeni bloğu: her kanalın hangi hoparlöre ait olduğu.'),
  kuki: t('Magic Cookie chunk: setup data the codec needs before the first packet.', 'Sihirli çerez (magic cookie) bloğu: codec’in ilk paketten önce istediği kurulum verisi.'),
  info: t('Information chunk: pairs of text, a key and its value.', 'Bilgi bloğu: anahtar ve değerden oluşan metin çiftleri.'),
  strg: t('Strings chunk: numbered texts that markers and instruments refer to.', 'Metinler bloğu: işaretlerin ve çalgıların başvurduğu numaralı metinler.'),
  mark: t('Marker chunk: named points in the audio.', 'İşaret bloğu: ses içindeki adlandırılmış noktalar.'),
  regn: t('Region chunk: spans of the audio, each held by its markers.', 'Bölge bloğu: sesin, işaretlerle sınırlanan parçaları.'),
  inst: t('Instrument chunk: the notes a sampler plays this sound for.', 'Çalgı bloğu: örnekleyicinin bu sesi hangi notalarda çalacağı.'),
  midi: t('MIDI chunk: a standard MIDI file inside this one.', 'MIDI bloğu: bu dosyanın içindeki standart bir MIDI dosyası.'),
  ovvw: t('Overview chunk: lowest and highest values, for drawing the waveform.', 'Genel görünüm bloğu: dalga biçimini çizmek için en düşük ve en yüksek değerler.'),
  peak: t('Peak chunk: the loudest point of every channel.', 'Tepe bloğu: her kanalın en yüksek noktası.'),
  edct: t('Edit Comments chunk: dated notes about edits.', 'Düzenleme notları bloğu: düzenlemelere ait tarihli notlar.'),
  umid: t('Unique Material Identifier chunk: a 64-byte SMPTE 330M identifier.', 'Benzersiz malzeme kimliği bloğu: 64 byte’lık SMPTE 330M kimliği.'),
  uuid: t('User-defined chunk: a UUID names the program’s own type. Readers skip the ones they do not know.', 'Kullanıcı tanımlı blok: programa özgü türü bir UUID adlandırır. Okuyucular tanımadıklarını atlar.'),
  free: t('Free chunk: reserved space; its content means nothing.', 'Boş alan bloğu: ayrılmış yer; içeriğinin anlamı yoktur.'),
  ldsc: t('Format list: other formats the same data can be decoded to, best first.', 'Biçim listesi: aynı verinin çözülebileceği başka biçimler, en iyisi başta.'),
  iXML: t('iXML production metadata (XML text).', 'iXML yapım meta verisi (XML metin).'),
});

/** mFormatID values of CoreAudioBaseTypes.h. */
const CODECS: Record<string, string> = {
  lpcm: 'Linear PCM', ima4: 'Apple IMA 4:1 ADPCM', 'aac ': 'MPEG-4 AAC', aach: 'MPEG-4 HE-AAC', aacp: 'MPEG-4 HE-AAC v2', aacl: 'MPEG-4 AAC-LD', aace: 'MPEG-4 AAC-ELD', aacf: 'MPEG-4 AAC-ELD SBR',
  aacg: 'MPEG-4 AAC-ELD v2', aacs: 'MPEG-4 Spatial AAC', usac: 'MPEG-D USAC', MAC3: 'MACE 3:1', MAC6: 'MACE 6:1', ulaw: 'µ-law', alaw: 'A-law', '.mp1': 'MPEG Layer 1', '.mp2': 'MPEG Layer 2', '.mp3': 'MPEG Layer 3',
  alac: 'Apple Lossless', 'ac-3': 'AC-3', 'ec-3': 'Enhanced AC-3', opus: 'Opus', flac: 'FLAC', samr: 'AMR', sawb: 'AMR-WB', ilbc: 'iLBC', apac: 'Apple Positional Audio Codec',
};
/** MPEG-4 audio object types (kMPEG4Object_* in CoreAudioBaseTypes.h). */
const AOT: Record<number, string> = { 1: 'AAC Main', 2: 'AAC LC', 3: 'AAC SSR', 4: 'AAC LTP', 5: 'SBR', 6: 'AAC Scalable' };
/** samplingFrequencyIndex of ISO/IEC 14496-3. */
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** Channel labels 1 to 18; bit n of the channel bitmap is label n + 1. */
const speakers = (t: T) =>
  [
    ['Left', 'Sol'], ['Right', 'Sağ'], ['Centre', 'Orta'], ['LFE screen', 'LFE (alçak frekans)'], ['Left surround', 'Sol surround'], ['Right surround', 'Sağ surround'],
    ['Left centre', 'Sol orta'], ['Right centre', 'Sağ orta'], ['Centre surround', 'Orta surround'], ['Left surround direct', 'Doğrudan sol surround'], ['Right surround direct', 'Doğrudan sağ surround'],
    ['Top centre surround', 'Üst orta surround'], ['Vertical height left', 'Yüksek sol'], ['Vertical height centre', 'Yüksek orta'], ['Vertical height right', 'Yüksek sağ'],
    ['Top back left', 'Üst arka sol'], ['Top back centre', 'Üst arka orta'], ['Top back right', 'Üst arka sağ'],
  ].map(([en, tr]) => t(en!, tr!));
const label = (t: T, x: number): string =>
  speakers(t)[x - 1]
  ?? ({
    0: t('Unused', 'Kullanılmıyor'), 33: t('Rear surround left', 'Geri surround sol'), 34: t('Rear surround right', 'Geri surround sağ'), 35: t('Left wide', 'Geniş sol'), 36: t('Right wide', 'Geniş sağ'), 37: 'LFE 2',
    38: t('Left total', 'Toplam sol'), 39: t('Right total', 'Toplam sağ'), 40: t('Hearing impaired', 'İşitme engelliler için'), 41: t('Narration', 'Anlatım'), 42: 'Mono', 43: t('Dialog centric mix', 'Diyalog ağırlıklı miks'), 44: t('Centre surround direct', 'Doğrudan orta surround'),
    100: t('Given by the coordinates', 'Koordinatlarla verilir'), 200: 'Ambisonic W', 201: 'Ambisonic X', 202: 'Ambisonic Y', 203: 'Ambisonic Z', 204: t('Mid', 'Orta (mid)'), 205: t('Side', 'Yan (side)'), 206: 'X', 207: 'Y',
    301: t('Headphones left', 'Kulaklık sol'), 302: t('Headphones right', 'Kulaklık sağ'), 304: t('Click track', 'Metronom kanalı'), 305: t('Foreign language', 'Yabancı dil'), 0xffffffff: t('Unknown', 'Bilinmiyor'),
  } as Record<number, string>)[x]
  ?? t('not known to this site', 'bu sitenin tanımadığı bir değer');

/** Channel order of the layout tags whose high 16 bits are 100 to 146, as the specification lists them. */
const LAYOUTS = [
  'Mono', 'L R', 'L R', 'Lt Rt', 'Mid Side', 'X Y', 'L R', 'W X Y Z', 'L R Ls Rs', 'L R Ls Rs C', 'L R Ls Rs C Cs', 'L R Ls Rs C Cs Lw Rw', '', 'L R C', 'C L R', 'L R C Cs', 'C L R Cs', 'L R C Ls Rs', 'L R Ls Rs C', 'L C R Ls Rs', 'C L R Ls Rs',
  'L R C LFE Ls Rs', 'L R Ls Rs C LFE', 'L C R Ls Rs LFE', 'C L R Ls Rs LFE', 'L R C LFE Ls Rs Cs', 'L R C LFE Ls Rs Lc Rc', 'C Lc Rc L R Ls Rs LFE', 'L R C LFE Ls Rs Rls Rrs', 'L R Ls Rs C LFE Lc Rc', 'L R C LFE Ls Rs Lt Rt',
  'L R Cs', 'L R Ls Rs', 'L R LFE', 'L R LFE Cs', 'L R LFE Ls Rs', 'L R C LFE', 'L R C LFE Cs', 'L R Ls Rs LFE', 'L R Ls Rs C Cs', 'L R Ls Rs C Rls Rrs', 'C L R Ls Rs Cs', 'C L R Ls Rs Cs LFE', 'C L R Ls Rs Rls Rrs', 'C L R Ls Rs Rls Rrs Cs',
];
const layout = (t: T, tag: number) => {
  const hi = tag >>> 16;
  const n = tag & 0xffff;
  if (tag === 0) return t('given by the descriptions below', 'aşağıdaki tanımlarla verilir');
  if (tag === 0x10000) return t('given by the bitmap', 'bit haritasıyla verilir');
  const kind = ({ 101: 'Stereo', 102: t('Stereo headphones', 'Stereo kulaklık'), 103: t('Matrix stereo', 'Matris stereo'), 106: 'Binaural', 107: 'Ambisonic B-format', 112: t('Cube', 'Küp') } as Record<number, string>)[hi];
  const order = LAYOUTS[hi - 100];
  const name = [kind, order && kind ? `(${order})` : order].filter(Boolean).join(' ');
  return (name || t(`layout ${hi}`, `düzen ${hi}`)) + t(`, ${n} channel${n === 1 ? '' : 's'}`, `, ${n} kanal`);
};

const infoNames = (t: T): Record<string, string> => ({
  title: t('Title', 'Başlık'), artist: t('Artist', 'Sanatçı'), album: t('Album', 'Albüm'), composer: t('Composer', 'Besteci'), lyricist: t('Lyricist', 'Söz yazarı'), genre: t('Genre', 'Tür'), year: t('Year', 'Yıl'),
  'track number': t('Track number', 'Parça numarası'), comments: t('Comments', 'Yorumlar'), copyright: t('Copyright', 'Telif hakkı'), tempo: 'Tempo', 'key signature': t('Key signature', 'Ton'), 'time signature': t('Time signature', 'Ölçü'),
  'recorded date': t('Recorded date', 'Kayıt tarihi'), 'source encoder': t('Source encoder', 'Kaynak kodlayıcı'), 'encoding application': t('Encoding application', 'Kodlayan uygulama'),
  'nominal bit rate': t('Nominal bit rate', 'Anma bit hızı'), 'channel layout': t('Channel layout', 'Kanal düzeni'), 'approximate duration in seconds': t('Approximate duration in seconds', 'Saniye olarak yaklaşık süre'), 'source bit depth': t('Source bit depth', 'Kaynak bit derinliği'),
});

const markerTypes = (t: T): Record<string, string> => ({
  '\0\0\0\0': t('generic', 'genel'), pbeg: t('program start', 'program başı'), pend: t('program end', 'program sonu'), tbeg: t('track start', 'parça başı'), tend: t('track end', 'parça sonu'), indx: t('index', 'dizin'),
  rbeg: t('region start', 'bölge başı'), rend: t('region end', 'bölge sonu'), rsyc: t('region sync point', 'bölge eşzamanlama noktası'), sbeg: t('selection start', 'seçim başı'), send: t('selection end', 'seçim sonu'),
  cbeg: t('edit source start', 'düzenleme kaynağının başı'), cend: t('edit source end', 'düzenleme kaynağının sonu'), dbeg: t('edit destination start', 'düzenleme hedefinin başı'), dend: t('edit destination end', 'düzenleme hedefinin sonu'),
  slbg: t('sustain loop start', 'sürdürme döngüsünün başı'), slen: t('sustain loop end', 'sürdürme döngüsünün sonu'), rlbg: t('release loop start', 'bırakma döngüsünün başı'), rlen: t('release loop end', 'bırakma döngüsünün sonu'),
  sply: t('saved play position', 'kayıtlı çalma konumu'), tmpo: 'tempo', tsig: t('time signature', 'ölçü'), ksig: t('key signature', 'ton'),
});
/** Video frames per second, by timecode type. */
const SMPTE = ['', '24', '25', '30 drop', '30', '29.97', '29.97 drop', '60', '59.94', '60 drop', '59.94 drop', '50', '23.98'];

/** `n` is the stored size, `z` where the data ends by it (the end of the file for a size of −1) and `pad` 1 when a zero byte follows an odd chunk. */
interface Chunk { id: string; p: number; d: number; n: number; z: number; pad: number }
interface Desc { rate: number; id: string; flags: number; bpp: number; fpp: number; ch: number; bits: number }

const readDesc = (r: Reader, c: Chunk | undefined): Desc | undefined =>
  c && c.z >= c.d + 32 && c.d + 32 <= r.len
    ? { rate: f64(r.big(c.d)), id: r.str(c.d + 8, 4), flags: r.u32(c.d + 12), bpp: r.u32(c.d + 16), fpp: r.u32(c.d + 20), ch: r.u32(c.d + 24), bits: r.u32(c.d + 28) }
    : undefined;

/** Bytes one PCM frame needs; samples may stand in wider, high-aligned slots. */
const pcmMin = (f: Desc) => f.ch * Math.ceil(f.bits / 8);
/** Whether a duration can be worked out from the sample rate, even for the largest frame count. */
const timed = (f: Desc | undefined): f is Desc => !!f && f.rate > 0 && f.rate < Infinity && 2 ** 64 / f.rate < Infinity;

/** One variable-length integer at `q`: 7 bits a byte, high bits first, the top bit set on all but the last. None when it is larger than any file. */
function varint(b: Uint8Array, q: number, end: number) {
  let v = 0;
  while (q < end) {
    const x = b[q++]!;
    v = v * 128 + (x & 127);
    if (v > Number.MAX_SAFE_INTEGER) return undefined;
    if (x < 128) return { v, q };
  }
  return undefined;
}

interface Table {
  packets: number; valid: number; priming: number; rest: number;
  /** Entries read, where they end, and what they add up to; a sum is 0 when the entries do not hold it. */
  read: number; q: number; bytes: number; frames: number;
  first: { o: number; n: number; bytes: number; frames: number }[];
  /** Bytes and frames of the last entry read. */
  last: { bytes: number; frames: number };
}
/** The packet table: each entry holds the bytes, the frames, or both, whichever the desc chunk leaves at 0. */
function readTable(b: Uint8Array, r: Reader, c: Chunk | undefined, f: Desc | undefined): Table | undefined {
  if (!c || c.z < c.d + 24 || c.d + 24 > b.length) return undefined;
  const T: Table = { packets: i64(r.big(c.d)), valid: i64(r.big(c.d + 8)), priming: i32(r.u32(c.d + 16)), rest: i32(r.u32(c.d + 20)), read: 0, q: c.d + 24, bytes: 0, frames: 0, first: [], last: { bytes: 0, frames: 0 } };
  if (!f || (f.bpp && f.fpp)) return T;
  const end = Math.min(c.z, b.length);
  while (T.read < T.packets) {
    const o = T.q;
    let q = o;
    const last = { bytes: f.bpp, frames: f.fpp };
    if (!f.bpp) {
      const x = varint(b, q, end);
      if (!x) break;
      last.bytes = x.v;
      q = x.q;
    }
    if (!f.fpp) {
      const x = varint(b, q, end);
      if (!x) break;
      last.frames = x.v;
      q = x.q;
    }
    T.last = last;
    T.bytes += last.bytes;
    T.frames += last.frames;
    T.q = q;
    if (T.read++ < MAX_PACKETS) T.first.push({ o, n: q - o, ...last });
  }
  return T;
}

/** Entries of a strg chunk: ID, offset of its text and where the texts start. */
function readStrings(r: Reader, c: Chunk | undefined) {
  const map = new Map<number, number>();
  if (!c || c.d + 4 > Math.min(c.z, r.len)) return map;
  const n = r.u32(c.d);
  const base = c.d + 4 + n * 12;
  for (let i = 0, q = c.d + 4; i < Math.min(n, MAX_ITEMS) && q + 12 <= Math.min(c.z, r.len); i++, q += 12) {
    const o = base + i64(r.big(q + 4));
    if (o >= base && o < Math.min(c.z, r.len) && !map.has(r.u32(q))) map.set(r.u32(q), o);
  }
  return map;
}

/** Walks the chunk headers; `stop` is where it ended and `cut` tells that the last chunk runs past the file or has no usable size. */
function walk(b: Uint8Array, r: Reader, known: Record<string, string>) {
  const len = b.length;
  const named = (p: number) => (p + 4 <= len && known[r.str(p, 4)] !== undefined);
  const printable = (p: number) => /^[ -~]{4}$/.test(r.str(p, 4));
  const fits = (p: number) => p + 12 <= len && (named(p) || printable(p)) && i64(r.big(p + 4)) >= (r.str(p, 4) === 'data' ? -1 : 0) && p + 12 + Math.max(0, i64(r.big(p + 4))) <= len;
  const chunks: Chunk[] = [];
  let p = 8;
  let cut = false;
  let audio = false;
  while (p + 12 <= len && chunks.length < MAX_CHUNKS && !cut) {
    // once the audio is read, bytes that start no chunk are appended data
    if (!named(p) && !(fits(p) || (!audio && printable(p)))) break;
    const id = r.str(p, 4);
    const n = i64(r.big(p + 4));
    const d = p + 12;
    const open = id === 'data' && n < 0;
    const z = n < 0 ? len : d + n;
    audio ||= id === 'data';
    cut = open || n < 0 || z > len;
    // the format has no padding, but some writers put a zero byte after an odd chunk
    const pad = !cut && n & 1 && b[z] === 0 && !fits(z) && (z + 1 === len || fits(z + 1)) ? 1 : 0;
    chunks.push({ id, p, d, n, z, pad });
    p = z + pad;
  }
  return { chunks, stop: Math.min(p, len), cut };
}

/** Records how a player walks the file. */
function tour(b: Uint8Array, B: Builder, r: Reader, w: ReturnType<typeof walk>, f: Desc | undefined, T: Table | undefined) {
  const { t } = B;
  const { chunks, stop } = w;
  const len = b.length;
  const CD = chunkDesc(t);
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr')).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(4))).replace(/^-/, '−'); return t(s, s.replace('.', ',')); };
  const eq = (x: number) => `${Number(x.toPrecision(4)) === x || !Number.isFinite(x) ? '=' : '≈'} ${float(t, x, '', real)}`;
  const secs = (n: number, rate: number) => `${num(n)} / ${num(rate)} ${eq(n / rate)} ${t('s', 'saniye')}`;
  const bytes = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const plural = (n: number, w: string) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
  const codec = (x: Desc) => `“${x.id.replace(/[^ -~]/g, '?')}” (${CODECS[x.id] ?? t('not known to this site', 'bu sitenin tanımadığı bir değer')})`;
  const open = (c: Chunk) => c.id === 'data' && c.n < 0;
  /** Where the walk goes after a chunk. */
  const next = (c: Chunk) => {
    if (open(c)) return t(`the end of the file, ${hx(len)}`, `dosyanın sonu, ${hx(len)}`);
    if (c.n < 0) return t(`nowhere: the size ${num(c.n)} is negative, which only the data chunk may have`, `hiçbir yer: boyut (${num(c.n)}) negatif; bu yalnızca data bloğunda olabilir`);
    const sum = `${hx(c.d)} + ${num(c.n)}${c.pad ? t(' + 1 zero byte', ' + 1 sıfır byte’ı') : ''} = ${hx(c.z + c.pad)}`;
    if (c.z > len) return sum + t(`, past the end of the file at ${hx(len)}: the size is wrong or the file was cut short`, `; dosya ise ${hx(len)} konumunda bitiyor: ya boyut yanlış ya da dosya yarıda kesilmiş`);
    return sum + (c.z + c.pad === len ? t(', the end of the file', ', dosyanın sonu') : '');
  };
  const at = (c: Chunk) => t(`${c.id} chunk at ${hx(c.p)}`, `${hx(c.p)} konumunda ${c.id} bloğu`);

  const v = r.u16(4);
  B.step(0, 8, t(
    `Check the header: “caff”, version ${v}${v === 1 ? '' : ', though this format has only version 1'}, then 2 bytes of flags. After it the file is a chain of chunks, each a 4-byte type, an 8-byte signed size and that many bytes of data. All numbers are big-endian; only the audio may differ.`,
    `Başlığı denetle: “caff”, sürüm ${v}${v === 1 ? '' : ' (oysa bu biçimin yalnızca 1. sürümü var)'}, ardından 2 byte’lık bayraklar. Bundan sonra dosya bir blok zinciridir; her blok 4 byte’lık tür, 8 byte’lık işaretli boyut ve o kadar byte veriden oluşur. Bütün sayılar big-endian’dır; yalnızca ses farklı olabilir.`,
  ));

  let done = false;
  let table = false;
  const descStep = (c: Chunk) => {
    const first = c === chunks[0];
    if (!f) {
      B.step(c.p, 12, t(`${at(c)}. Its 32 bytes of fields are not all here, so the format stays unknown. Next: ${next(c)}.`, `${at(c)}. 32 byte’lık alanlarının tamamı burada yok; bu yüzden biçim bilinmiyor. Devamı: ${next(c)}.`));
      return;
    }
    B.step(c.p, 44, t(
      `${at(c)}${first ? '' : ', though it must be the first chunk'}: ${codec(f)}, ${float(t, f.rate, ' Hz', num)}, ${plural(f.ch, 'channel')}${f.bits ? `, ${plural(f.bits, 'bit')} per sample` : ''}. Next: ${next(c)}.`,
      `${at(c)}${first ? '' : '; oysa ilk blok olmalıydı'}: ${codec(f)}, ${float(t, f.rate, ' Hz', num)}, ${num(f.ch)} kanal${f.bits ? `, örnek başına ${f.bits} bit` : ''}. Devamı: ${next(c)}.`,
    ));
    const o = c.d + 16;
    if (f.id === 'lpcm') {
      const min = pcmMin(f);
      const wide = f.bpp > min && f.ch > 0 && f.bpp % f.ch === 0;
      B.step(o, 16, t(
        `Check the sums: in PCM a packet is one frame, and a frame needs channels × bytes per sample, ${f.ch} × ${Math.ceil(f.bits / 8)} = ${num(min)} (stored: ${num(f.bpp)}, with ${plural(f.fpp, 'frame')} per packet). ${f.fpp === 1 && f.bpp === min && min ? 'They match.' : f.fpp === 1 && wide && min ? `Each sample stands in a slot of ${f.bpp / f.ch} bytes, at its high end.` : 'They do not agree.'} The flags say ${f.flags & 1 ? 'floating point' : 'signed integers'}, ${f.flags & 2 ? 'little' : 'big'}-endian.`,
        `Hesabı denetle: PCM’de bir paket tek çerçevedir ve çerçeve için kanal sayısı × örnek başına byte gerekir, ${f.ch} × ${Math.ceil(f.bits / 8)} = ${num(min)} (kayıtlı: ${num(f.bpp)}, paket başına ${num(f.fpp)} çerçeve). ${f.fpp === 1 && f.bpp === min && min ? 'Değerler tutuyor.' : f.fpp === 1 && wide && min ? `Her örnek ${f.bpp / f.ch} byte’lık bir yuvada, yuvanın üst ucunda durur.` : 'Değerler tutmuyor.'} Bayraklara göre örnekler ${f.flags & 1 ? 'kayan noktalı' : 'işaretli tam sayı'}, ${f.flags & 2 ? 'little' : 'big'}-endian.`,
      ));
    } else B.step(o, 8, f.bpp && f.fpp ? t(
      `Every packet takes ${size(t, f.bpp)} and decodes to ${plural(f.fpp, 'frame')}, so packet k starts at k × ${num(f.bpp)} and no table is needed to find it.`,
      `Her paket ${size(t, f.bpp)} tutar ve ${num(f.fpp)} çerçeveye çözülür; bu yüzden k. paket k × ${num(f.bpp)} konumunda başlar, bulmak için tablo gerekmez.`,
    ) : t(
      `${!f.bpp && !f.fpp ? 'Bytes and frames per packet are both 0' : !f.bpp ? `A packet decodes to ${plural(f.fpp, 'frame')}, but its size in bytes is 0` : 'Frames per packet is 0'}: that means it varies, and only the packet table in a pakt chunk can tell one packet from the next.`,
      `${!f.bpp && !f.fpp ? 'Paket başına byte ve çerçeve sayısının ikisi de 0' : !f.bpp ? `Bir paket ${num(f.fpp)} çerçeveye çözülür, ama byte olarak boyutu 0` : 'Paket başına çerçeve sayısı 0'}: bu, değerin değiştiği anlamına gelir; bir paketi sonrakinden yalnızca pakt bloğundaki paket tablosu ayırır.`,
    ));
  };

  const pakt = (c: Chunk) => {
    if (!T) {
      B.step(c.p, 12, t(`${at(c)}, but its 24-byte header is not all here. Next: ${next(c)}.`, `${at(c)}; ama 24 byte’lık başlığının tamamı burada yok. Devamı: ${next(c)}.`));
      return;
    }
    table = true;
    const sum = T.valid + T.priming + T.rest;
    const rate = timed(f) && T.valid > 0 ? t(` Duration: ${secs(T.valid, f.rate)}.`, ` Süre: ${secs(T.valid, f.rate)}.`) : '';
    B.step(c.p, 36, t(
      `${at(c)}: ${num(T.valid)} valid frames, ${num(T.priming)} priming frames to drop at the start and ${num(T.rest)} to drop at the end, ${num(sum)} in all.${rate} Next: ${next(c)}.`,
      `${at(c)}: ${num(T.valid)} geçerli çerçeve, başta atılacak ${num(T.priming)} hazırlık çerçevesi ve sonda atılacak ${num(T.rest)} çerçeve; toplam ${num(sum)}.${rate} Devamı: ${next(c)}.`,
    ));
    const e = T.first[0];
    if (!e || !f) return;
    const val = (x: { bytes: number; frames: number }) => (!f.bpp ? size(t, x.bytes) : '') + (!f.bpp && !f.fpp ? t(' and ', ' ve ') : '') + (!f.fpp ? t(plural(x.frames, 'frame'), `${num(x.frames)} çerçeve`) : '');
    const total = { bytes: T.bytes, frames: T.frames };
    B.step(e.o, T.q - e.o, t(
      `Decode the table: 7 bits of a number per byte, and a set top bit means another byte follows. The first entry, ${bytes(e.o, Math.min(e.n, 8))}, is ${val(e)}. The ${plural(T.read, 'entr').replace(/entrs?$/, T.read === 1 ? 'entry' : 'entries')} add up to ${val(total)}.${T.read < T.packets ? ` The header counts ${num(T.packets)}, so the table is not whole.` : ''}`,
      `Tabloyu çöz: her byte bir sayının 7 bitini taşır; en üst bit 1 ise bir byte daha vardır. İlk kayıt, ${bytes(e.o, Math.min(e.n, 8))}, ${val(e)} eder. ${num(T.read)} kaydın toplamı ${val(total)}.${T.read < T.packets ? ` Başlık ${num(T.packets)} paket sayıyor; tablo eksik.` : ''}`,
    ));
  };

  const play = (c: Chunk) => {
    done = true;
    const a = c.d + 4;
    const n = Math.max(0, Math.min(c.z, len) - a);
    const head = (open(c) ? t(
      `${at(c)}: its size is ${num(c.n)}, which means not known, so the chunk runs to the end of the file. After a 4-byte edit count, ${size(t, n)} of audio from ${hx(a)}.`,
      `${at(c)}: boyutu ${num(c.n)}, yani bilinmiyor; blok dosyanın sonuna kadar sürüyor. 4 byte’lık düzenleme sayacından sonra ${hx(a)} konumundan başlayan ${size(t, n)} ses.`,
    ) : t(
      `${at(c)}: a 4-byte edit count, then ${size(t, Math.max(0, c.n - 4))} of audio from ${hx(a)}${c.z > len ? `, of which the file holds only ${num(n)}` : ''}.`,
      `${at(c)}: 4 byte’lık düzenleme sayacı, ardından ${hx(a)} konumundan başlayan ${size(t, Math.max(0, c.n - 4))} ses${c.z > len ? `; dosyada bunun yalnızca ${num(n)} byte’ı var` : ''}.`,
    ));
    const ends = t(` The chunk ends at ${next(c)}.`, ` Bloğun bitişi: ${next(c)}.`);
    if (!n || !f) {
      B.step(c.p, 12, head + (n ? t(' Without a desc chunk its format is unknown.', ' desc bloğu olmadan biçimi bilinmiyor.') : t(' There is nothing to play.', ' Çalınacak bir şey yok.')) + ends);
      return;
    }
    if (!f.bpp || !f.fpp) {
      const e = T?.first[0];
      const missing = !chunks.some((x) => x.id === 'pakt');
      B.step(c.p, 16, head + (e && !f.bpp ? T!.read < T!.packets ? '' : T!.bytes === n
        ? t(' The packet table adds up to exactly that.', ' Paket tablosunun toplamı tam olarak budur.')
        : t(` The packet table adds up to ${num(T!.bytes)}, which does not agree.`, ` Paket tablosunun toplamı ise ${num(T!.bytes)}; ikisi uyuşmuyor.`) : ''));
      if (!e || f.bpp) {
        B.step(a, Math.min(n, 16), (missing
          ? t('There is no pakt chunk, so nothing tells where one packet ends and the next begins.', 'pakt bloğu yok; bu yüzden bir paketin nerede bitip sonrakinin nerede başladığını gösteren bir şey yok.')
          : t('The packets go to the codec’s own decoder; they are not plain samples.', 'Paketler codec’in kendi çözücüsüne gider; bunlar düz örnek değildir.')) + ends);
        return;
      }
      B.step(a, Math.max(1, Math.min(e.bytes, n)), t(
        `Hand the first packet, ${size(t, e.bytes)}, to the ${CODECS[f.id] ?? 'codec’s'} decoder; it gives back ${plural(e.frames, 'frame')}. The next packet starts right after it.`,
        `İlk paketi (${size(t, e.bytes)}) ${CODECS[f.id] ?? 'codec'} çözücüsüne ver; karşılığında ${num(e.frames)} çerçeve alırsın. Sonraki paket hemen ardından başlar.`,
      ) + (T!.read > 1 ? '' : ends));
      if (T!.read > 1 && T!.last.bytes && T!.bytes <= n) B.step(a + T!.bytes - T!.last.bytes, T!.last.bytes, t(
        `Go on packet by packet. The last of the ${num(T!.read)} takes ${size(t, T!.last.bytes)} and starts at ${hx(a)} + ${num(T!.bytes - T!.last.bytes)} = ${hx(a + T!.bytes - T!.last.bytes)}.`,
        `Paket paket ilerle. ${num(T!.read)} paketin sonuncusu ${size(t, T!.last.bytes)} tutar ve ${hx(a)} + ${num(T!.bytes - T!.last.bytes)} = ${hx(a + T!.bytes - T!.last.bytes)} konumunda başlar.`,
      ) + ends);
      return;
    }
    const units = Math.floor(n / f.bpp);
    const left = n % f.bpp ? t(`, and ${size(t, n % f.bpp)} left over`, `, ${size(t, n % f.bpp)} artıyor`) : '';
    const frames = units * f.fpp;
    const pcm = f.id === 'lpcm' && f.fpp === 1;
    B.step(c.p, 16, head + (pcm
      ? t(` ${num(n)} / ${num(f.bpp)} = ${plural(units, 'frame')}${left}.`, ` ${num(n)} / ${num(f.bpp)} = ${num(units)} çerçeve${left}.`)
      : t(` ${num(n)} / ${num(f.bpp)} = ${plural(units, 'packet')}${left}; × ${num(f.fpp)} = ${plural(frames, 'frame')}.`, ` ${num(n)} / ${num(f.bpp)} = ${num(units)} paket${left}; × ${num(f.fpp)} = ${num(frames)} çerçeve.`))
      + (timed(f) && frames && !T ? t(` Duration: ${secs(frames, f.rate)}.`, ` Süre: ${secs(frames, f.rate)}.`) : ''));
    const last = a + (units - 1) * f.bpp;
    if (!units) {
      B.step(a, n, t(`That is less than one packet of ${size(t, f.bpp)}: there is nothing whole to play.`, `Bu, ${size(t, f.bpp)} tutan tek bir paketten az: çalınacak tam bir şey yok.`) + ends);
      return;
    }
    const wide = f.ch && f.bpp % f.ch === 0 ? f.bpp / f.ch : 0;
    const dv = new DataView(b.buffer, b.byteOffset, len);
    const le = !!(f.flags & 2);
    const value = !pcm || pcmMin(f) > f.bpp ? undefined
      : f.flags & 1 ? (wide === 4 ? (o: number) => eq(dv.getFloat32(o, le)) : wide === 8 ? (o: number) => eq(dv.getFloat64(o, le)) : undefined)
      : wide === 1 ? (o: number) => `= ${num(dv.getInt8(o))}`
      : wide === 2 ? (o: number) => `= ${num(dv.getInt16(o, le))}`
      : wide === 3 ? (o: number) => `= ${num(dv.getInt8(le ? o + 2 : o) * 65536 + b[o + 1]! * 256 + b[le ? o : o + 2]!)}`
      : wide === 4 ? (o: number) => `= ${num(dv.getInt32(o, le))}`
      : undefined;
    let say: string;
    if (value) {
      const list = Array.from({ length: Math.min(f.ch, TOUR_CH) }, (_, i) => (f.ch > 1 ? t(`channel ${i + 1} `, `${i + 1}. kanal `) : '') + `${bytes(a + i * wide, wide)} ${value(a + i * wide)}`).join(', ') + (f.ch > TOUR_CH ? ', …' : '');
      say = t(`Read the first frame at ${hx(a)}: ${list}. `, `${hx(a)} konumundaki ilk çerçeveyi oku: ${list}. `) + (f.flags & 1
        ? t('Full scale is −1 to 1.', 'Tam ölçek −1 ile 1 arasıdır.')
        : t(`Full scale is −${num(2 ** (wide * 8 - 1))} to ${num(2 ** (wide * 8 - 1) - 1)}.`, `Tam ölçek −${num(2 ** (wide * 8 - 1))} ile ${num(2 ** (wide * 8 - 1) - 1)} arasıdır.`));
    } else say = t(`Hand the first packet, ${size(t, f.bpp)} at ${hx(a)}, to the decoder of the format; these are not samples this site reads.`, `${hx(a)} konumundaki ${size(t, f.bpp)} tutan ilk paketi biçimin çözücüsüne ver; bunlar bu sitenin okuduğu türden örnekler değildir.`);
    B.step(a, f.bpp, say + (units > 1 ? '' : ends));
    if (units > 1) B.step(last, f.bpp, t(
      `Do the same for every ${size(t, f.bpp)}; the last whole one is at ${hx(a)} + ${num(units - 1)} × ${num(f.bpp)} = ${hx(last)}.`,
      `Aynısını her ${size(t, f.bpp)} için yap; son tam parça ${hx(a)} + ${num(units - 1)} × ${num(f.bpp)} = ${hx(last)} konumunda.`,
    ) + ends);
  };

  let run: Chunk[] = [];
  const flush = () => {
    const cap = run.length > TOUR_RUN + 1 ? TOUR_RUN : run.length;
    for (const c of run.slice(0, cap)) {
      const cookie = c.id === 'kuki' && c.n > 0 ? t(' Give these bytes to the decoder before any packet.', ' Bu byte’ları her paketten önce çözücüye ver.') : '';
      const speak = c.id === 'chan' && c.n >= 12 && c.d + 4 <= len ? t(` Layout: ${layout(t, r.u32(c.d))}.`, ` Düzen: ${layout(t, r.u32(c.d))}.`) : '';
      const again = c.id === 'desc' || c.id === 'data' || c.id === 'pakt' ? t(' A file has only one of these; this walk keeps the first.', ' Dosyada bundan tek tane olur; bu okuma ilkini alır.') : '';
      B.step(c.p, 12, t(
        `${at(c)}, ${c.n < 0 ? 'size unknown' : size(t, c.n)}. ${again ? '' : CD[c.id] ?? 'A type the reader does not know is no error: it is skipped.'}${again.trim()}${cookie}${speak} Next: ${next(c)}.`,
        `${at(c)}, ${c.n < 0 ? 'boyutu bilinmiyor' : size(t, c.n)}. ${again ? '' : CD[c.id] ?? 'Okuyucunun tanımadığı bir tür hata değildir: atlanır.'}${again.trim()}${cookie}${speak} Devamı: ${next(c)}.`,
      ));
    }
    const rest = run.slice(cap);
    run = [];
    if (!rest.length) return;
    const z = rest.at(-1)!;
    const ids = [...new Set(rest.map((c) => c.id))];
    const list = ids.slice(0, 6).join(', ') + (ids.length > 6 ? ', …' : '');
    B.step(rest[0]!.p, Math.min(z.z, len) - rest[0]!.p, t(
      `The next ${num(rest.length)} chunks (${list}) are stepped over by their sizes in the same way. After the last one: ${next(z)}.`,
      `Sonraki ${num(rest.length)} blok (${list}) da boyutlarına bakılarak aynı biçimde atlanır. Sonuncusunun ardından: ${next(z)}.`,
    ));
  };
  /** The audio stands before the table that splits it: a reader remembers it and comes back. */
  let waiting: Chunk | undefined;
  for (const c of chunks) {
    if (c.id === 'desc' && c === chunks.find((x) => x.id === 'desc')) {
      flush();
      descStep(c);
    } else if (c.id === 'pakt' && !table) {
      flush();
      pakt(c);
    } else if (c.id === 'data' && !done && !waiting) {
      flush();
      const later = chunks.some((x) => x.p > c.p && (x.id === 'desc' && !f?.ch ? false : x.id === 'desc' || (x.id === 'pakt' && !!f && !(f.bpp && f.fpp))));
      if (later) {
        waiting = c;
        B.step(c.p, 12, t(
          `${at(c)}. What is needed to split it into packets comes later in the file: remember where it starts, ${hx(c.d)}, and walk on to ${next(c)}.`,
          `${at(c)}. Onu paketlere bölmek için gereken bilgi dosyada daha ileride: başladığı yeri, ${hx(c.d)}, aklında tut ve ilerle: ${next(c)}.`,
        ));
      } else play(c);
    } else run.push(c);
  }
  flush();
  if (waiting) play(waiting);
  if (stop < len) B.step(stop, len - stop, chunks.length >= MAX_CHUNKS
    ? t(`The walk stops at ${hx(stop)}: this site reads at most ${num(MAX_CHUNKS)} chunks.`, `Okuma ${hx(stop)} konumunda durur: bu site en çok ${num(MAX_CHUNKS)} blok okur.`)
    : t(`The ${size(t, len - stop)} from ${hx(stop)} on do not start a chunk: the walk ends here.`, `${hx(stop)} konumundan sonraki ${size(t, len - stop)} bir blok başlatmıyor: okuma burada biter.`));
  if (!done) B.step(chunks.at(-1)?.p ?? 0, chunks.length ? 12 : 8, t('No data chunk was found: there is no audio to play.', 'data bloğu bulunamadı: çalınacak ses yok.'));
}

export function caf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const CD = chunkDesc(t);
  const INFO = infoNames(t);
  const MARK = markerTypes(t);
  const text = (o: number, n: number) => r.utf(o, Math.min(n, TEXT_PEEK));
  const unknown = t('not known to this site', 'bu sitenin tanımadığı bir değer');

  B.group(t('CAF header', 'CAF başlığı'));
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'caff', t('File type of a Core Audio Format file. All fields are big-endian; the audio may be either.', 'Core Audio Format dosyasının dosya türü. Bütün alanlar big-endian’dır; ses ikisinden biri olabilir.'));
  if (len < 8) {
    B.short(len);
    return;
  }
  const version = r.u16(4);
  B.add(4, 2, 'hdr', t('File version', 'Dosya sürümü'), version, t('1 for files that follow the CAF 1.0 specification.', 'CAF 1.0 belirtimine uyan dosyalarda 1.'));
  if (version !== 1) B.bad('error');
  B.add(6, 2, 'hdr', t('File flags', 'Dosya bayrakları'), hx(r.u16(6)), t('Reserved by Apple; 0 in version 1. Readers ignore other values.', 'Apple tarafından ayrılmıştır; 1. sürümde 0’dır. Okuyucular başka değerleri dikkate almaz.'));

  const w = walk(b, r, CD);
  const { chunks, stop, cut } = w;
  const firsts = new Map<string, Chunk>();
  for (const c of chunks) if (!firsts.has(c.id)) firsts.set(c.id, c);
  const pick = (id: string) => firsts.get(id);
  const data = pick('data');
  const f = readDesc(r, pick('desc'));
  const table = readTable(b, r, pick('pakt'), f);
  const strings = readStrings(r, pick('strg'));
  /** Bytes of audio by the stored size, and those the file holds. */
  const audio = data ? Math.max(0, data.z - data.d - 4) : 0;
  const held = data ? Math.max(0, Math.min(data.z, len) - data.d - 4) : 0;
  const edits = data && data.d + 4 <= Math.min(data.z, len) ? r.u32(data.d) : undefined;
  /** An edit count with what it means next to the one of the audio. */
  const edit = (x: Int) => x + (edits === undefined || edits === Number(x) ? '' : t(` · the audio has ${edits}, so this is out of date`, ` · seste ${edits}; bu veri güncel değil`));
  const named = (id: Int) => {
    const o = strings.get(Number(id));
    if (o === undefined) return String(id);
    const z = b.indexOf(0, o);
    return `${id} · ${text(o, (z < 0 ? len : z) - o)}`;
  };

  /** Zero-terminated text at `q`; returns where the next one starts, or undefined when no zero ends it before `end`. */
  const zero = (q: number, end: number, name: string, desc: string, k: 'str' | 'hdr' = 'str') => {
    const z = b.subarray(q, end).indexOf(0);
    if (z < 0) return undefined;
    B.add(q, z + 1, k, name, text(q, z), desc);
    return q + z + 1;
  };

  const markers = (q: number, end: number, n: number) => {
    for (let i = 0; i < n && q + 28 <= end; i++, q += 28) {
      const type = r.str(q, 4);
      B.add(q, 4, 'hdr', t(`Marker ${i + 1} type`, `İşaret ${i + 1} türü`), type === '\0\0\0\0' ? `0 · ${MARK[type]}` : `${type} · ${MARK[type] ?? unknown}`);
      B.add(q + 4, 8, 'hdr', t('Frame position', 'Çerçeve konumu'), float(t, f64(r.big(q + 4))), t('Frame of the audio, counted from 0; a 64-bit float, so it can point between two frames.', 'Sesin 0’dan sayılan çerçevesi; 64 bitlik kayan noktalı olduğu için iki çerçevenin arasını da gösterebilir.'));
      B.add(q + 12, 4, 'hdr', t('Marker ID', 'İşaret kimliği'), named(r.u32(q + 12)), t('ID of a string in the strg chunk that describes the marker.', 'strg bloğunda işareti anlatan metnin kimliği.'));
      const none = r.u32(q + 16) === 0xffffffff;
      B.add(q + 16, 8, 'hdr', t('SMPTE time', 'SMPTE zamanı'), none ? t('not set', 'verilmemiş') : Array.from(b.subarray(q + 16, q + 20), (x) => String(x).padStart(2, '0')).join(':') + ` + ${r.u32(q + 20)}`, t('Hours, minutes, seconds and video frames, then an offset in audio samples. All FF means not set.', 'Saat, dakika, saniye ve video karesi, ardından ses örneği olarak bir ek. Hepsi FF ise zaman verilmemiştir.'));
      const ch = r.u32(q + 24);
      B.add(q + 24, 4, 'hdr', t('Channel', 'Kanal'), ch ? ch : t('0 · all', '0 · hepsi'));
    }
    return q;
  };

  /** Fields of one chunk's data, from `d` to at most `e`; returns how far they reach. */
  const body: Record<string, (d: number, e: number, c: Chunk) => number> = {
    desc(d, e, c) {
      if (c.n < 32) return d;
      const own = c === pick('desc');
      const id = (x: Int) => { const s = String.fromCharCode(...[24, 16, 8, 0].map((k) => (Number(x) >>> k) & 255)); return `${/^[ -~]{4}$/.test(s) ? s : hx(x)} · ${CODECS[s] ?? unknown}`; };
      const lpcm = f?.id === 'lpcm';
      const table = pick('pakt');
      let q = d;
      const one = (n: number, name: string, val: (x: Int) => unknown, desc: string, bad?: (x: number) => boolean | 'warn' | 'error' | undefined) => {
        if (q + n > e) return;
        const x = n === 8 ? r.big(q) : r.u32(q);
        B.add(q, n, 'hdr', name, val(x), desc);
        const how = own && f && bad?.(Number(x));
        if (how) B.bad(how);
        q += n;
      };
      one(8, t('Sample rate', 'Örnekleme hızı'), (x) => float(t, f64(x), ' Hz'), t('Frames per second, as a 64-bit float.', 'Saniyedeki çerçeve sayısı, 64 bitlik kayan noktalı.'), () => !timed(f) && 'warn');
      one(4, t('Format ID', 'Biçim kimliği'), id, t('Codec of the data chunk, as a four-character code.', 'data bloğunun codec’i, dört karakterlik kod olarak.'), (x) => !x && 'error');
      one(4, t('Format flags', 'Biçim bayrakları'), (x) => {
        const n = Number(x);
        if (lpcm) return `${hx(n)} · ${n & 1 ? t('float', 'kayan nokta') : t('signed integer', 'işaretli tam sayı')}, ${n & 2 ? 'little-endian' : 'big-endian'}`;
        if (f?.id === 'aac ') return `${n} · ${AOT[n] ?? (n ? unknown : t('not given', 'verilmemiş'))}`;
        if (f?.id === 'alac' && n >= 1 && n <= 4) return `${n} · ${t(`${[16, 20, 24, 32][n - 1]}-bit source`, `${[16, 20, 24, 32][n - 1]} bit kaynak`)}`;
        return hx(n);
      }, t('Its meaning depends on the format: two bits for PCM, the MPEG-4 audio object type for AAC, the source bit depth for Apple Lossless.', 'Anlamı biçime göre değişir: PCM’de iki bit, AAC’de MPEG-4 ses nesne türü, Apple Lossless’ta kaynağın bit derinliği.'));
      if (lpcm && q === d + 16) B.bits([
        { at: 0, name: t('Float', 'Kayan nokta'), desc: t('1 for floating point samples, 0 for signed integers.', 'Kayan noktalı örneklerde 1, işaretli tam sayılarda 0.') },
        { at: 1, name: 'Little-endian', desc: t('1 for little-endian samples, 0 for big-endian.', 'Little-endian örneklerde 1, big-endian örneklerde 0.') },
      ], false);
      const varies = (x: Int, v: string) => (x ? v : `0 · ${t('varies', 'değişken')}${table || !own ? '' : t(', but there is no pakt chunk', ', ama pakt bloğu yok')}`);
      one(4, t('Bytes per packet', 'Paket başına byte'), (x) => varies(x, by(x)), t('0 when packets differ in size; the pakt chunk then lists them.', 'Paket boyutları farklıysa 0’dır; o zaman boyutlar pakt bloğunda sıralanır.'), (x) => (!x ? (!table || lpcm) && 'error' : lpcm && x < pcmMin(f!) && 'error'));
      one(4, t('Frames per packet', 'Paket başına çerçeve'), (x) => varies(x, String(x)), t('1 for PCM; 0 when it differs from packet to packet.', 'PCM’de 1; paketten pakete değişiyorsa 0.'), (x) => (lpcm ? x !== 1 : !x && !table) && 'error');
      one(4, t('Channels per frame', 'Çerçeve başına kanal'), String, t('A frame holds one sample of every channel.', 'Bir çerçeve her kanaldan bir örnek taşır.'), (x) => !x && 'error');
      one(4, t('Bits per channel', 'Kanal başına bit'), (x) => x + ' bit', t('Bits of one sample; the specification sets 0 for compressed formats.', 'Bir örneğin bit sayısı; belirtime göre sıkıştırılmış biçimlerde 0’dır.'), (x) => lpcm && !x && 'error');
      return q;
    },

    data(d, e, c) {
      if (d + 4 > e) return d;
      B.add(d, 4, 'hdr', t('Edit count', 'Düzenleme sayacı'), r.u32(d), t('Goes up each time the audio changes; the ovvw and peak chunks keep the count they were made from.', 'Ses her değiştiğinde artar; ovvw ve peak blokları hangi sayaçtan üretildiklerini saklar.'));
      const all = c.z - d - 4;
      const here = Math.min(c.z, len) - d - 4;
      if (all <= 0) return d + 4;
      const own = c === data;
      const units = own && f?.bpp ? Math.floor(here / f.bpp) : 0;
      const frames = own && table && table.valid > 0 && here === all ? table.valid : f ? units * f.fpp : 0;
      const what = !units ? '' : f!.id === 'lpcm' ? ` · ${units} ${t('frames', 'çerçeve')}` : ` · ${units} ${t('packets', 'paket')}`;
      B.add(d + 4, all, 'dat', t('Audio data', 'Ses verisi'), by(all) + what + (frames && timed(f) ? ` · ${(frames / f.rate).toFixed(3)} s` : ''), t('Packets one after another, in the format the desc chunk gives. In PCM a packet is one frame, the samples of all channels interleaved.', 'Birbirini izleyen paketler; biçimleri desc bloğundadır. PCM’de bir paket tek çerçevedir ve bütün kanalların örnekleri iç içe dizilir.'));
      return c.z;
    },

    pakt(d, e, c) {
      if (c !== pick('pakt') || !table) return d;
      const varied = !!f && !(f.bpp && f.fpp);
      const missing = varied && table.read < table.packets;
      B.add(d, 8, 'len', t('Number of packets', 'Paket sayısı'), s64(r.big(d)) + (missing ? t(` · the table holds ${table.read}`, ` · tabloda ${table.read} var`) : varied && !f!.bpp && data ? t(` · ${table.bytes} of ${audio} bytes of audio`, ` · ${audio} byte sesin ${table.bytes} byte’ı`) : ''), t('Entries in the table below; 0 when every packet has the same size. Their sizes must add up to the audio in the data chunk.', 'Aşağıdaki tablodaki kayıt sayısı; bütün paketler aynı boyuttaysa 0. Boyutların toplamı data bloğundaki sesi vermelidir.'));
      if (missing || table.packets < 0) B.bad(c.z > len ? true : 'error');
      // the specification asks for 0 when there is no table, and Apple’s reader refuses such a file
      else if (f && !varied && table.packets) B.bad('warn');
      else if (varied && !f!.bpp && data && table.bytes !== audio) B.bad(table.bytes > audio ? 'error' : 'warn');
      const total = varied ? table.frames : f?.bpp ? Math.floor(audio / f.bpp) * f.fpp : 0;
      const sum = table.valid + table.priming + table.rest;
      const off = !!f && !!data && !missing && !cut && held === audio && sum !== total;
      B.add(d + 8, 8, 'hdr', t('Valid frames', 'Geçerli çerçeve'), s64(r.big(d + 8)) + (timed(f) ? ` · ${(table.valid / f.rate).toFixed(3)} s` : '') + (off ? t(` · with the two below ${sum}, but the packets hold ${total}`, ` · alttaki ikisiyle ${sum}, ama paketlerde ${total} var`) : ''), t('Length of the audio once the frames below are dropped.', 'Aşağıdaki çerçeveler atıldıktan sonra sesin uzunluğu.'));
      if (off) B.bad('warn');
      B.add(d + 16, 4, 'hdr', t('Priming frames', 'Hazırlık çerçeveleri'), table.priming, t('Frames the codec needs to start up; a player drops them from the beginning.', 'Codec’in çalışmaya başlamak için kullandığı çerçeveler; oynatıcı bunları baştan atar.'));
      B.add(d + 20, 4, 'hdr', t('Remainder frames', 'Artık çerçeveler'), table.rest, t('Unused frames of the last packet; a player drops them from the end.', 'Son paketin kullanılmayan çerçeveleri; oynatıcı bunları sondan atar.'));
      const val = (x: { bytes: number; frames: number }) => [!f!.bpp && by(x.bytes), !f!.fpp && `${x.frames} ${t('frames', 'çerçeve')}`].filter(Boolean).join(' · ');
      table.first.forEach((x, i) => B.add(x.o, x.n, 'len', t(`Packet ${i + 1}`, `Paket ${i + 1}`), val(x), i ? '' : t('A variable-length integer: 7 bits a byte, high bits first; the top bit is set on every byte but the last.', 'Değişken uzunluklu tam sayı: her byte 7 bit taşır, üst bitler önce gelir; son byte dışında hepsinde en üst bit 1’dir.')));
      const q = table.first.length ? table.first.at(-1)!.o + table.first.at(-1)!.n : table.q;
      if (table.q > q) B.add(q, table.q - q, 'len', t(`Packets ${MAX_PACKETS + 1}–${table.read}`, `Paket ${MAX_PACKETS + 1}–${table.read}`), by(table.q - q), t('More entries of the same kind.', 'Aynı türden başka kayıtlar.'));
      return Math.max(q, table.q);
    },

    chan(d, e) {
      if (d + 12 > e) return d;
      const tag = r.u32(d);
      const map = r.u32(d + 4);
      const n = r.u32(d + 8);
      let q = d + 12;
      const given = tag === 0 ? n : tag === 0x10000 ? map.toString(2).replace(/0/g, '').length : tag & 0xffff;
      B.add(d, 4, 'hdr', t('Layout tag', 'Düzen etiketi'), `${hx(tag)} · ${layout(t, tag)}`, t('High 16 bits: the layout; low 16 bits: its channel count. L left, R right, C centre, LFE low frequency, s surround, rs rear surround.', 'Üst 16 bit düzeni, alt 16 bit kanal sayısını verir. L sol, R sağ, C orta, LFE alçak frekans, s surround, rs geri surround.'));
      if (f && given && given !== f.ch) B.bad('warn');
      B.add(d + 4, 4, 'hdr', t('Channel bitmap', 'Kanal bit haritası'), hx(map), t('Channels present, one bit each, lowest bit first; used when the tag is 0x10000.', 'Bulunan kanallar, her biri bir bit, en düşük bit önce; etiket 0x10000 olduğunda kullanılır.'));
      B.bits(speakers(t).map((name, at) => ({ at, name })), false);
      B.add(d + 8, 4, 'len', t('Channel descriptions', 'Kanal tanımı sayısı'), n, t('Number of 20-byte descriptions that follow; used when the tag is 0.', 'Ardından gelen 20 byte’lık tanımların sayısı; etiket 0 olduğunda kullanılır.'));
      if (n * 20 > e - q) B.bad(e === len);
      for (let i = 0; i < Math.min(n, MAX_ITEMS) && q + 20 <= e; i++) {
        q = seq(r, B, q, [
          ['l', 4, 'hdr', t(`Channel ${i + 1} label`, `Kanal ${i + 1} etiketi`), (x) => `${x} · ${label(t, Number(x))}`],
          ['f', 4, 'hdr', t('Channel flags', 'Kanal bayrakları'), hx, t('How to read the coordinates: bit 0 rectangular, bit 1 spherical, bit 2 in metres. 0 when there are none.', 'Koordinatların nasıl okunacağı: bit 0 dik, bit 1 küresel, bit 2 metre cinsinden. Koordinat yoksa 0.')],
          ['x', 4, 'hdr', t('Coordinate 1', 'Koordinat 1'), (x) => float(t, f32(x))],
          ['y', 4, 'hdr', t('Coordinate 2', 'Koordinat 2'), (x) => float(t, f32(x))],
          ['z', 4, 'hdr', t('Coordinate 3', 'Koordinat 3'), (x) => float(t, f32(x))],
        ])._end;
      }
      return q;
    },

    kuki(d, e) {
      const alac = (q: number) => seq(r, B, q, [
        ['fl', 4, 'hdr', t('Frames per packet', 'Paket başına çerçeve'), String, t('ALACSpecificConfig, the setup of the Apple Lossless decoder; 4096 by default.', 'ALACSpecificConfig, Apple Lossless çözücüsünün kurulumu; varsayılan 4096.')],
        ['cv', 1, 'hdr', t('Compatible version', 'Uyumlu sürüm')],
        ['bd', 1, 'hdr', t('Bit depth', 'Bit derinliği'), (x) => x + ' bit', t('Bit depth of the PCM source.', 'PCM kaynağın bit derinliği.')],
        ['pb', 1, 'hdr', t('Tuning parameter pb', 'Ayar parametresi pb')], ['mb', 1, 'hdr', t('Tuning parameter mb', 'Ayar parametresi mb')], ['kb', 1, 'hdr', t('Tuning parameter kb', 'Ayar parametresi kb')],
        ['ch', 1, 'hdr', t('Channels', 'Kanal sayısı')],
        ['mr', 2, 'hdr', t('Maximum run', 'En uzun dizi'), String, t('Not used at present.', 'Şu anda kullanılmıyor.')],
        ['mf', 4, 'len', t('Largest packet', 'En büyük paket'), (x) => by(x), t('0 when not known.', 'Bilinmiyorsa 0.')],
        ['br', 4, 'hdr', t('Average bit rate', 'Ortalama bit hızı'), (x) => x + ' bit/s', t('0 when not known.', 'Bilinmiyorsa 0.')],
        ['sr', 4, 'hdr', t('Sample rate', 'Örnekleme hızı'), (x) => x + ' Hz'],
      ])._end;
      if (f?.id === 'alac') {
        // encoders of the past wrapped the same 24 bytes in a frma and an alac atom
        if (d + 48 <= e && r.str(d + 4, 4) === 'frma' && r.str(d + 16, 4) === 'alac') {
          B.add(d, 12, 'hdr', t('frma atom', 'frma atomu'), r.str(d + 8, 4), t('Older form of the cookie: a 12-byte atom that names the format.', 'Çerezin eski biçimi: biçimi adlandıran 12 byte’lık atom.'));
          B.add(d + 12, 12, 'hdr', t('alac atom header', 'alac atomu başlığı'), by(r.u32(d + 12)), t('Size, type and version of the atom that holds the setup.', 'Kurulumu taşıyan atomun boyutu, türü ve sürümü.'));
          return alac(d + 24);
        }
        return d + 24 <= e ? alac(d) : d;
      }
      if (b[d] !== 3 || !f?.id.startsWith('aac')) return d;
      // ISO/IEC 14496-1 descriptors: a tag, a length in 7-bit groups, then the content; 3 holds 4, and 4 holds 5
      const names: Record<number, string> = { 3: 'ES_Descriptor', 4: 'DecoderConfigDescriptor', 5: 'DecoderSpecificInfo', 6: 'SLConfigDescriptor' };
      let q = d;
      for (let i = 0; i < 8 && q < e; i++) {
        const tag = b[q]!;
        const l = varint(b, q + 1, Math.min(e, q + 5));
        if (!names[tag] || !l || l.q + l.v > e) break;
        q = B.add(q, l.q - q, 'hdr', names[tag], `${hx(tag)} · ${by(l.v)}`, t('Descriptor tag and the size of its content (MPEG-4 Systems).', 'Tanımlayıcı etiketi ve içeriğinin boyutu (MPEG-4 Systems).'));
        const end = q + l.v;
        if (tag === 3) {
          if (l.v < 3 || b[q + 2]! & 0xe0) break;
          B.add(q, 2, 'hdr', 'ES_ID', r.u16(q));
          q = B.add(q + 2, 1, 'hdr', t('ES flags', 'ES bayrakları'), hx(b[q + 2]!));
        } else if (tag === 4) {
          if (l.v < 13) break;
          B.add(q, 1, 'hdr', t('Object type', 'Nesne türü'), hx(b[q]!) + (b[q] === 0x40 ? ' · MPEG-4 Audio' : ''));
          B.add(q + 1, 1, 'hdr', t('Stream type', 'Akış türü'), hx(b[q + 1]!) + (b[q + 1]! >> 2 === 5 ? t(' · audio', ' · ses') : ''));
          B.add(q + 2, 3, 'len', t('Decoder buffer size', 'Çözücü tampon boyutu'), by(r.u32(q + 1) & 0xffffff));
          B.add(q + 5, 4, 'hdr', t('Maximum bit rate', 'En yüksek bit hızı'), r.u32(q + 5) + ' bit/s');
          q = B.add(q + 9, 4, 'hdr', t('Average bit rate', 'Ortalama bit hızı'), r.u32(q + 9) + ' bit/s');
        } else if (tag === 5 && l.v >= 2) {
          const x = r.u16(q);
          const [type, rate, ch] = [x >> 11, (x >> 7) & 15, (x >> 3) & 15];
          q = B.add(q, l.v, 'hdr', 'AudioSpecificConfig', type === 31 || rate === 15 ? by(l.v) : `${AOT[type] ?? t(`object type ${type}`, `nesne türü ${type}`)} · ${AAC_RATES[rate] ?? '?'} Hz · ${t(`channel configuration ${ch}`, `kanal yapılandırması ${ch}`)}`, t('What the AAC decoder is set up with: object type, sample rate and channels, packed in bits.', 'AAC çözücüsünün kurulduğu değerler: nesne türü, örnekleme hızı ve kanallar, bitlere paketlenmiş.'));
        } else if (l.v) q = B.add(q, end - q, 'hdr', t('Descriptor content', 'Tanımlayıcı içeriği'), by(l.v));
      }
      return q;
    },

    info(d, e, c) {
      return pairs(d, e, c, t('Number of entries', 'Kayıt sayısı'), t('Key', 'Anahtar'), t('Zero-terminated UTF-8. Lowercase keys are Apple’s; a key that starts with a dot is not meant to be shown.', 'Sıfırla biten UTF-8 metin. Tümü küçük harfli anahtarlar Apple’ındır; noktayla başlayan anahtarın gösterilmemesi istenir.'), (k) => INFO[k] ?? t('Value', 'Değer'));
    },
    edct(d, e, c) {
      return pairs(d, e, c, t('Number of comments', 'Not sayısı'), t('Comment time', 'Not zamanı'), t('Zero-terminated ISO 8601 time, in UTC.', 'Sıfırla biten ISO 8601 zamanı, UTC.'), () => t('Comment', 'Not'));
    },

    strg(d, e, c) {
      if (d + 4 > e) return d;
      const n = r.u32(d);
      B.add(d, 4, 'len', t('Number of strings', 'Metin sayısı'), n);
      if (n * 12 > e - d - 4) B.bad(c.z > len);
      let q = d + 4;
      for (let i = 0; i < Math.min(n, MAX_ITEMS) && q + 12 <= e; i++) {
        B.add(q, 4, 'hdr', t(`String ${i + 1} ID`, `Metin ${i + 1} kimliği`), r.u32(q));
        const o = i64(r.big(q + 4));
        B.add(q + 4, 8, 'len', t('String offset', 'Metin ofseti'), s64(r.big(q + 4)), t('Counted from the end of this table.', 'Bu tablonun sonundan sayılır.'));
        if (o < 0 || d + 4 + n * 12 + o >= c.z) B.bad();
        q += 12;
      }
      if (q < d + 4 + n * 12) return q;
      for (let i = 0; i < Math.min(n, MAX_ITEMS); i++) {
        const z = zero(q, e, t('String', 'Metin'), t('Zero-terminated UTF-8.', 'Sıfırla biten UTF-8 metin.'));
        if (!z) break;
        q = z;
      }
      return q;
    },

    mark(d, e, c) {
      if (d + 8 > e) return d;
      timecode(d);
      const n = r.u32(d + 4);
      B.add(d + 4, 4, 'len', t('Number of markers', 'İşaret sayısı'), n);
      if (n * 28 > e - d - 8) B.bad(c.z > len);
      return markers(d + 8, e, Math.min(n, MAX_ITEMS));
    },
    regn(d, e, c) {
      if (d + 8 > e) return d;
      timecode(d);
      const n = r.u32(d + 4);
      B.add(d + 4, 4, 'len', t('Number of regions', 'Bölge sayısı'), n);
      if (n * 12 > e - d - 8) B.bad(c.z > len);
      let q = d + 8;
      for (let i = 0, left = MAX_ITEMS; i < n && left > 0 && q + 12 <= e; i++, left--) {
        B.add(q, 4, 'hdr', t(`Region ${i + 1} ID`, `Bölge ${i + 1} kimliği`), r.u32(q), t('The inst chunk refers to the region by it.', 'inst bloğu bölgeye bununla başvurur.'));
        B.add(q + 4, 4, 'hdr', t('Region flags', 'Bölge bayrakları'), hx(r.u32(q + 4)), t('Whether the region loops and in which direction.', 'Bölgenin döngüye girip girmediği ve yönü.'));
        B.bits([{ at: 0, name: t('Loop', 'Döngü') }, { at: 1, name: t('Play forward', 'İleri çal') }, { at: 2, name: t('Play backward', 'Geri çal') }], false);
        const m = r.u32(q + 8);
        B.add(q + 8, 4, 'len', t('Number of markers', 'İşaret sayısı'), m);
        q += 12;
        const whole = m * 28 <= e - q;
        if (!whole) B.bad(c.z > len);
        q = markers(q, e, Math.min(m, left));
        if (!whole || m > left) break;
        left -= m;
      }
      return q;
    },

    inst(d, e, c) {
      if (c.n < 28) return d;
      const note = (x: Int) => String(x);
      const region = t('ID of a region in the regn chunk; 0 usually means none.', 'regn bloğundaki bir bölgenin kimliği; 0 çoğu zaman yok demektir.');
      return seq(r, B, d, [
        ['bn', 4, 'hdr', t('Base note', 'Temel nota'), (x) => float(t, f32(x)), t('MIDI note of the recorded pitch, 60 is middle C; the fraction is part of a semitone.', 'Kaydedilen sesin MIDI notası, 60 orta do’dur; kesir kısmı yarım tonun parçasıdır.')],
        ['ln', 1, 'hdr', t('Lowest note', 'En düşük nota'), note], ['hn', 1, 'hdr', t('Highest note', 'En yüksek nota'), note],
        ['lv', 1, 'hdr', t('Lowest velocity', 'En düşük vuruş hızı'), note], ['hv', 1, 'hdr', t('Highest velocity', 'En yüksek vuruş hızı'), note],
        ['db', 4, 'hdr', t('Gain', 'Kazanç'), (x) => float(t, f32(x), ' dB')],
        ['sr', 4, 'hdr', t('Start region', 'Başlangıç bölgesi'), note, region], ['su', 4, 'hdr', t('Sustain region', 'Sürdürme bölgesi'), note, region], ['re', 4, 'hdr', t('Release region', 'Bırakma bölgesi'), note, region],
        ['id', 4, 'hdr', t('Instrument name', 'Çalgı adı'), named, t('ID of a string in the strg chunk.', 'strg bloğundaki bir metnin kimliği.')],
      ])._end;
    },

    midi(d, e, c) {
      const smf = d + 14 <= e && r.str(d, 4) === 'MThd';
      B.add(d, c.z - d, 'dat', t('MIDI file', 'MIDI dosyası'), by(c.z - d) + (smf ? ` · MThd · ${t(`tracks: ${r.u16(d + 10)}`, `iz sayısı: ${r.u16(d + 10)}`)}` : ''), t('A standard MIDI file: notes, tempo, key or time signature of this audio.', 'Standart bir MIDI dosyası: bu sesin notaları, temposu, tonu ya da ölçüsü.'));
      return c.z;
    },

    ovvw(d, e, c) {
      if (d + 8 > e) return d;
      B.add(d, 4, 'hdr', t('Edit count', 'Düzenleme sayacı'), edit(r.u32(d)), t('Edit count of the audio this overview was made from.', 'Bu görünümün üretildiği sesin düzenleme sayacı.'));
      const per = r.u32(d + 4);
      B.add(d + 4, 4, 'hdr', t('Frames per overview sample', 'Görünüm örneği başına çerçeve'), per);
      if (c.z > d + 8) B.add(d + 8, c.z - d - 8, 'dat', t('Overview samples', 'Görünüm örnekleri'), by(c.z - d - 8), t('Pairs of signed 16-bit big-endian numbers, the lowest and highest value, one pair per channel.', 'İşaretli, 16 bitlik big-endian sayı çiftleri: en düşük ve en yüksek değer, kanal başına bir çift.'));
      return c.z;
    },
    peak(d, e) {
      if (d + 4 > e) return d;
      B.add(d, 4, 'hdr', t('Edit count', 'Düzenleme sayacı'), edit(r.u32(d)), t('Edit count of the audio these peaks were measured in.', 'Bu tepelerin ölçüldüğü sesin düzenleme sayacı.'));
      let q = d + 4;
      for (let i = 0; i < MAX_ITEMS && q + 12 <= e; i++, q += 12) {
        B.add(q, 4, 'hdr', t(`Peak of channel ${i + 1}`, `Kanal ${i + 1} tepesi`), float(t, f32(r.u32(q))), t('Largest amplitude, where 1 is full scale.', 'En büyük genlik; 1 tam ölçektir.'));
        B.add(q + 4, 8, 'hdr', t('Peak frame', 'Tepe çerçevesi'), r.big(q + 4), t('Frame it occurs at, counted from 0.', 'Tepenin bulunduğu, 0’dan sayılan çerçeve.'));
      }
      return q;
    },

    umid(d, e) {
      if (d + 64 > e) return d;
      const none = b.subarray(d + 32, d + 64).every((x) => !x);
      B.add(d, 32, 'hdr', t('Basic UMID', 'Temel UMID'), by(32), t('Identifies the material: its number, the copy and the device that recorded it (SMPTE 330M).', 'Malzemeyi tanımlar: numarası, kopyası ve onu kaydeden aygıt (SMPTE 330M).'));
      B.add(d + 32, 32, 'hdr', t('Source pack', 'Kaynak paketi'), none ? t('not set', 'verilmemiş') : by(32), t('Time, place and owner of the recording; all zero when only the basic part is used.', 'Kaydın zamanı, yeri ve sahibi; yalnızca temel bölüm kullanılıyorsa tümü sıfırdır.'));
      return d + 64;
    },
    uuid(d, e, c) {
      if (d + 16 > e) return d;
      const h = Array.from(b.subarray(d, d + 16), (x) => x.toString(16).padStart(2, '0')).join('');
      B.add(d, 16, 'hdr', 'UUID', h.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'), t('Names the type of this chunk; the program that wrote it defines the data.', 'Bu bloğun türünü adlandırır; veriyi yazan program tanımlar.'));
      if (c.z > d + 16) B.add(d + 16, c.z - d - 16, 'dat', t('Program’s own data', 'Programa özgü veri'), by(c.z - d - 16));
      return c.z;
    },
    ldsc(d, e) {
      let q = d;
      for (let i = 0; i < MAX_ITEMS && q + 36 <= e; i++) {
        const id = r.str(q + 8, 4);
        q = B.add(q, 36, 'hdr', t(`Format ${i + 1}`, `Biçim ${i + 1}`), `${id} · ${CODECS[id] ?? unknown} · ${float(t, f64(r.big(q)), ' Hz')} · ${t(`${r.u32(q + 24)} channels`, `${r.u32(q + 24)} kanal`)}`, t('The same fields as the desc chunk, then a channel layout tag.', 'desc bloğuyla aynı alanlar, ardından bir kanal düzeni etiketi.'));
      }
      return q;
    },
    iXML(d, e, c) {
      if (c.z > d) B.add(d, c.z - d, 'str', 'iXML', text(d, e - d), CD.iXML);
      return c.z;
    },
    free(d, _e, c) {
      if (c.z > d) B.add(d, c.z - d, 'dat', t('Free space', 'Boş alan'), by(c.z - d), CD.free);
      return c.z;
    },
  };

  function timecode(d: number) {
    const x = r.u32(d);
    B.add(d, 4, 'hdr', t('SMPTE timecode type', 'SMPTE zaman kodu türü'), x ? `${x} · ${SMPTE[x] ? t(`${SMPTE[x]} frames/s`, `${SMPTE[x]!.replace('.', ',').replace('drop', '(kare atlamalı)')} kare/sn`) : unknown}` : t('0 · none', '0 · yok'), t('Video frame rate the SMPTE times are counted in.', 'SMPTE zamanlarının sayıldığı video kare hızı.'));
  }
  function pairs(d: number, e: number, c: Chunk, count: string, key: string, desc: string, name: (k: string) => string) {
    if (d + 4 > e) return d;
    const n = r.u32(d);
    let have = 0;
    // each entry takes two zero bytes
    for (let q = d + 4; have < Math.min(n, MAX_ITEMS); have++) {
      const k = b.subarray(q, e).indexOf(0);
      const v = k < 0 ? -1 : b.subarray(q + k + 1, e).indexOf(0);
      if (v < 0) break;
      q += k + v + 2;
    }
    const lost = have < Math.min(n, MAX_ITEMS);
    B.add(d, 4, 'len', count, n + (lost ? t(` · only ${have} are whole`, ` · yalnızca ${have} tanesi tam`) : ''));
    if (lost) B.bad(c.z > len ? true : 'warn');
    let q = d + 4;
    for (let i = 0; i < have; i++) {
      const k = b.subarray(q, e).indexOf(0);
      const s = text(q, k);
      q = zero(q, e, key, desc)!;
      q = zero(q, e, name(s), t('Zero-terminated UTF-8.', 'Sıfırla biten UTF-8 metin.'))!;
    }
    return q;
  }

  for (const [i, c] of chunks.entries()) {
    const { id, p, d, n, z } = c;
    const past = z > len;
    B.group(t(`${id.trim()} chunk`, `${id.trim()} bloğu`));
    B.add(p, 4, 'hdr', t('Chunk type', 'Blok türü'), id, CD[id] ?? t('A chunk type this site does not know. Readers skip it by its size.', 'Bu sitenin tanımadığı bir blok türü. Okuyucular boyutuna bakıp atlar.'));
    if ((!i && id !== 'desc') || (i && (id === 'desc' || id === 'data') && c !== pick(id))) B.bad('warn');
    const open = id === 'data' && n === -1;
    B.add(p + 4, 8, 'len', t('Chunk size', 'Blok boyutu'), open ? t('-1 · not known, runs to the end of the file', '-1 · bilinmiyor, dosyanın sonuna kadar') : by(s64(r.big(p + 4))) + (past ? t(' · past end of file', ' · dosya sonunu aşıyor') : n < 0 ? t(' · negative', ' · negatif') : ''), t('Size of the data after this 12-byte header, a signed 64-bit number. Only the data chunk may say -1, and then it is the last one.', 'Bu 12 byte’lık başlıktan sonraki verinin boyutu, işaretli 64 bitlik sayı. Yalnızca data bloğu -1 diyebilir; o zaman son bloktur.'));
    if (past) B.bad(true);
    else if (n < 0 && !open) B.bad(id === 'data' ? 'warn' : 'error');
    const fixed = id === 'desc' ? 32 : id === 'inst' ? 28 : id === 'pakt' ? 24 : id === 'umid' ? 64 : id === 'chan' ? 12 : id === 'uuid' ? 16 : id === 'data' ? 4 : 0;
    if (n >= 0 && n < fixed) B.bad(id === 'desc' || id === 'pakt' ? 'error' : 'warn');
    if (d >= len) continue;
    // a cut inside the fields leaves the rest as one field that states the declared size
    const q = n < 0 && id !== 'data' ? d : body[id] ? body[id](d, Math.min(z, len), c) : d;
    if (q < z) B.add(q, z - q, 'dat', q > d ? t('Rest of the chunk', 'Bloğun kalanı') : t('Chunk data', 'Blok verisi'), by(z - q), q > d ? t(`Bytes after the fields above. Several chunk types may be larger than their content, to keep room for more entries; past ${MAX_ITEMS} entries this site also stops here.`, `Yukarıdaki alanlardan sonraki byte’lar. Bazı blok türleri yeni kayıtlara yer ayırmak için içeriğinden büyük olabilir; bu site ${MAX_ITEMS} kayıttan sonrasını da burada bırakır.`) : CD[id] ? t(`Layout set by the format named in the desc chunk or by the writer.`, `Düzeni desc bloğundaki biçim ya da yazan program belirler.`) : '');
    if (c.pad) B.add(z, 1, 'dat', t('Zero byte after an odd chunk', 'Tek boyutlu bloktan sonraki sıfır byte'), '0x00', t('Not part of the specification, which has no padding; some programs write it all the same.', 'Dolgu tanımayan belirtimde yeri yoktur; bazı programlar yine de yazar.'));
  }

  if (chunks.length >= MAX_CHUNKS && stop < len) B.partial(t(`Only the first ${MAX_CHUNKS} chunks are mapped.`, `Yalnızca ilk ${MAX_CHUNKS} blok eşlendi.`));
  else if (stop < len) {
    const rest = len - stop;
    if (data && !(rest >= 4 && rest < 12 && CD[r.str(stop, 4)])) {
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(stop, rest, 'dat', t('Trailing data', 'Sondaki veri'), by(rest), t('Bytes after the last chunk that start no other chunk.', 'Son bloktan sonra gelen ve yeni bir blok başlatmayan byte’lar.'));
      B.trailing();
    } else {
      B.group(t('Chunk header', 'Blok başlığı'));
      B.add(stop, rest, 'hdr', t('Unreadable chunk header', 'Okunamayan blok başlığı'), by(rest), t('A chunk needs a 4-byte type and an 8-byte size here.', 'Burada 4 byte’lık bir tür ve 8 byte’lık bir boyut olmalıydı.'));
      if (rest < 12) B.short(len);
      else B.bad('error');
    }
  } else if (!cut && (!data || !pick('desc'))) B.short(len);
  tour(b, B, r, w, f, table);
}
