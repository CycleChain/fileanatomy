import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';
import { id3Size, id3Tag } from './id3';

const MAX_CHUNKS = 10_000;
/** Text values are cut at 160 chars by the builder; decoding more is wasted work. */
const TEXT_PEEK = 400;
/** Seconds between the Mac epoch, 1904, and the Unix one. */
const MAC_EPOCH = 2082844800;
/** The one version timestamp the AIFF-C draft defines. */
const AIFC_V1 = 0xa2805140;
/** Chunks in a row the read-order tour steps over one by one before it sums up the rest. */
const TOUR_RUN = 5;
/** Channels of the first frame the tour spells out. */
const TOUR_CH = 6;

export const aiffMatch = (b: Uint8Array) => at(b, 0, 'FORM') && (at(b, 8, 'AIFF') || at(b, 8, 'AIFC'));

const chunkDesc = (t: T): Record<string, string> => ({
  FVER: t('Format version: which edition of the AIFF-C rules the file follows.', 'Format sürümü: dosyanın AIFF-C kurallarının hangi sürümüne uyduğu.'),
  COMM: t('Common chunk: channels, frame count, sample size and sample rate; in AIFF-C the compression type too.', 'Ortak blok: kanal sayısı, çerçeve sayısı, örnek boyutu ve örnekleme hızı; AIFF-C’de sıkıştırma türü de buradadır.'),
  SSND: t('Sound data chunk: the audio itself.', 'Ses verisi bloğu: sesin kendisi.'),
  MARK: t('Marker chunk: named positions in the sound.', 'İşaret bloğu: ses içinde adlandırılmış konumlar.'),
  INST: t('Instrument chunk: how a sampler plays the sound, with its note and loops.', 'Enstrüman bloğu: bir örnekleyicinin sesi nasıl çalacağı; notası ve döngüleri.'),
  COMT: t('Comments chunk: comments with a time, each of which may belong to a marker.', 'Yorum bloğu: tarihli yorumlar; her biri bir işarete bağlı olabilir.'),
  NAME: t('Name of the sound.', 'Sesin adı.'),
  AUTH: t('Author of the sound.', 'Sesin yaratıcısı.'),
  '(c) ': t('Copyright notice; the chunk ID stands for the © sign.', 'Telif hakkı bildirimi; blok kimliği © işaretinin yerine geçer.'),
  ANNO: t('Annotation: a free comment.', 'Açıklama: serbest bir yorum.'),
  MIDI: t('MIDI data, meant above all for System Exclusive messages.', 'MIDI verisi; öncelikle System Exclusive iletileri için düşünülmüştür.'),
  AESD: t('Audio recording chunk: the 24 channel status bytes of a digital audio (AES) link.', 'Ses kayıt bloğu: dijital ses (AES) bağlantısının 24 kanal durumu byte’ı.'),
  APPL: t('Data of one application, told by the signature it starts with.', 'Tek bir uygulamanın verisi; hangisi olduğunu baştaki imza söyler.'),
  SAXL: t('Sound accelerator chunk: data that lets a decoder start at a marker inside compressed sound.', 'Ses hızlandırıcı bloğu: çözücünün sıkıştırılmış sesin içindeki bir işaretten başlamasını sağlayan veri.'),
  'ID3 ': t('An ID3v2 tag, the kind MP3 files carry.', 'MP3 dosyalarında da bulunan türden bir ID3v2 etiketi.'),
  CHAN: t('Channel layout: which speaker each channel is for, as a Core Audio layout.', 'Kanal düzeni: her kanalın hangi hoparlöre ait olduğu; Core Audio düzeniyle yazılır.'),
  PEAK: t('Peak values: the loudest sample of each channel and where it is.', 'Tepe değerleri: her kanalın en yüksek örneği ve konumu.'),
  FLLR: t('Filler that moves the next chunk to a later offset. Apple’s specification does not define this chunk.', 'Sonraki bloğu daha ileri bir ofsete taşıyan dolgu. Apple’ın belirtimi bu bloğu tanımlamaz.'),
  JUNK: t('Filler; a reader steps over it.', 'Dolgu; okuyucu üzerinden atlar.'),
  basc: t('Tempo, key and beat data of an Apple Loop.', 'Bir Apple Loop’un tempo, ton ve vuruş verisi.'),
});

interface Codec {
  name: string;
  /** Bytes per channel in what COMM counts as a frame; absent when the size cannot be worked out. */
  w?: number;
  /** Samples per channel in such a frame; 1 when absent. */
  per?: number;
}

/** AIFF-C compression types; `bits` is the sample size in COMM. */
function codecOf(type: string, bits: number, t: T): Codec {
  const pcm = bits >= 1 && bits <= 32 ? Math.ceil(bits / 8) : undefined;
  const table: Record<string, Codec> = {
    NONE: { name: t('PCM, big-endian', 'PCM, big-endian'), w: pcm },
    twos: { name: t('PCM, big-endian', 'PCM, big-endian'), w: pcm },
    sowt: { name: t('PCM, little-endian', 'PCM, little-endian'), w: pcm },
    'raw ': { name: t('unsigned 8-bit PCM', 'işaretsiz 8 bit PCM'), w: bits <= 8 ? pcm : undefined },
    in24: { name: t('24-bit PCM, big-endian', '24 bit PCM, big-endian'), w: 3 },
    '42ni': { name: t('24-bit PCM, little-endian', '24 bit PCM, little-endian'), w: 3 },
    in32: { name: t('32-bit PCM, big-endian', '32 bit PCM, big-endian'), w: 4 },
    '23ni': { name: t('32-bit PCM, little-endian', '32 bit PCM, little-endian'), w: 4 },
    fl32: { name: t('32-bit float, big-endian', '32 bit kayan nokta, big-endian'), w: 4 },
    fl64: { name: t('64-bit float, big-endian', '64 bit kayan nokta, big-endian'), w: 8 },
    ulaw: { name: 'µ-law', w: 1 },
    alaw: { name: 'A-law', w: 1 },
    ima4: { name: 'IMA ADPCM 4:1', w: 34, per: 64 },
    MAC3: { name: 'MACE 3:1', w: 2, per: 6 },
    MAC6: { name: 'MACE 6:1', w: 1, per: 6 },
    ACE2: { name: 'ACE 2:1', w: 1, per: 2 },
    ACE8: { name: 'ACE 8:3', w: 3, per: 8 },
    'GSM ': { name: 'GSM 6.10' },
    G722: { name: 'G.722' },
    G726: { name: 'G.726' },
    G728: { name: 'G.728' },
    DWVW: { name: 'DWVW' },
    QDMC: { name: 'QDesign Music' },
    QDM2: { name: 'QDesign Music 2' },
    Qclp: { name: 'Qualcomm PureVoice' },
    SDX2: { name: 'SDX2 DPCM' },
    CBD2: { name: 'CBD2 DPCM' },
    ADP4: { name: 'IMA ADPCM (ADP4)' },
    VAPC: { name: 'N64 ADPCM' },
  };
  // writers use both spellings of these
  const alias: Record<string, string> = { FL32: 'fl32', FL64: 'fl64', ULAW: 'ulaw', ALAW: 'alaw', '42n1': '42ni' };
  return table[alias[type] ?? type] ?? { name: t('not known to this site', 'bu sitenin tanımadığı bir tür') };
}

const LAYOUT: Record<number, [string, string]> = {
  0x0: ['channel descriptions', 'kanal açıklamaları'], 0x10000: ['channel bitmap', 'kanal bit haritası'], 0x640001: ['mono', 'mono'], 0x650002: ['stereo', 'stereo'],
  0x660002: ['stereo headphones', 'stereo kulaklık'], 0x6c0004: ['quadraphonic', 'kuadrofonik'], 0x790006: ['5.1 (L R C LFE Ls Rs)', '5.1 (L R C LFE Ls Rs)'],
  0x7c0006: ['5.1 (C L R Ls Rs LFE)', '5.1 (C L R Ls Rs LFE)'], 0x7e0008: ['7.1 (L R C LFE Ls Rs Lc Rc)', '7.1 (L R C LFE Ls Rs Lc Rc)'],
};

/** `n` is the data size in use, `pad` 1 when a pad byte follows; `stream` marks sound whose size was never filled in. */
interface Chunk { id: string; p: number; n: number; pad: number; stream?: true }
interface Comm { ch: number; frames: number; bits: number; rate: number; type: string; codec: Codec; /** Bytes per frame, 0 when not known. */ fb: number }
interface Mark { o: number; id: number; pos: number; n: number }

const HZ = (x: number) => (Number(x.toFixed(6)) === x ? '' : '≈ ') + Number(x.toFixed(6));

/** An 80-bit extended number: sign, 15-bit exponent with bias 16383, and a 64-bit mantissa whose top bit is the integer part. */
export function ext80(b: Uint8Array, o: number) {
  const r = reader(b, false);
  const se = r.u16(o);
  const e = se & 0x7fff;
  if (e === 0x7fff) return NaN;
  const x = (se & 0x8000 ? -1 : 1) * Number(r.big(o + 2)) * 2 ** (e - 16383 - 63);
  // the format reaches further than a JS number
  return Number.isFinite(x) ? x : NaN;
}

/** Text in UTF-8, of which ASCII is a part, else in the Mac’s own encoding. */
function text(b: Uint8Array, o: number, n: number) {
  if (n <= 0) return '';
  const s = b.subarray(o, o + Math.min(n, TEXT_PEEK));
  let v: string;
  try {
    v = new TextDecoder('utf-8', { fatal: true }).decode(s, { stream: n > TEXT_PEEK });
  } catch {
    v = new TextDecoder('macintosh').decode(s);
  }
  return v.replace(/\0+$/, '');
}

const date = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 19).replace('T', ' ');

/** Walks the chunk chain once; the fields and the tour are both made from it. */
function walk(b: Uint8Array) {
  const r = reader(b, false);
  const CD = chunkDesc((en) => en);
  const len = b.length;
  const form = r.u32(4);
  /** Where the FORM chunk ends, when its size was written. */
  const end = form ? form + 8 : Infinity;
  /** Whether a chunk of a known type that fits the file starts at `o`. */
  const known = (o: number) => o + 8 <= len && !!CD[r.str(o, 4)] && o + 8 + r.u32(o + 4) <= len;
  const chunks: Chunk[] = [];
  let p = 12;
  while (chunks.length < MAX_CHUNKS && p + 8 <= len) {
    const id = r.str(p, 4);
    const d = p + 8;
    // sound past the end is a cut file, whatever the FORM size says
    if (p >= end && !known(p) && id !== 'SSND') break;
    let n = r.u32(p + 4);
    // a program that writes a stream leaves both sizes at 0
    const stream = id === 'SSND' && !n && !form && len - d >= 8 && !known(d);
    if (stream) n = len - d;
    const z = d + n;
    // some writers leave the pad byte out; a real one is 00, which starts no known ID
    const pad = n & 1 && !stream && !known(z) && !(z >= end && z < len && b[z]) ? 1 : 0;
    chunks.push({ id, p, n, pad, ...(stream ? { stream } : {}) });
    p = z + pad;
  }
  return { chunks, stop: p, form, end };
}
type Walk = ReturnType<typeof walk>;

function commOf(b: Uint8Array, c: Chunk | undefined, t: T): Comm | undefined {
  if (!c || c.n < 18 || c.p + 26 > b.length) return;
  const r = reader(b, false);
  const d = c.p + 8;
  const ch = r.u16(d);
  const bits = r.u16(d + 6);
  const type = r.str(8, 4) === 'AIFC' && c.n >= 22 && d + 22 <= b.length ? r.str(d + 18, 4) : 'NONE';
  const codec = codecOf(type, bits, t);
  return { ch, frames: r.u32(d + 2), bits, rate: ext80(b, d + 8), type, codec, fb: (codec.w ?? 0) * ch };
}

/** The markers that fit their chunk. */
function marksOf(b: Uint8Array, c: Chunk | undefined): Mark[] {
  if (!c || c.n < 2 || c.p + 10 > b.length) return [];
  const r = reader(b, false);
  const end = Math.min(b.length, c.p + 8 + c.n);
  const out: Mark[] = [];
  let q = c.p + 10;
  for (let i = r.u16(c.p + 8); i > 0 && q + 7 <= end; i--) {
    const l = b[q + 6]!;
    if (q + 7 + l > end) break;
    // the name counts its length byte and is padded to an even size
    const n = Math.min(end, q + 7 + l + (l & 1 ? 0 : 1)) - q;
    out.push({ o: q, id: r.u16(q), pos: r.u32(q + 2), n });
    q += n;
  }
  return out;
}

const PLAY = (t: T) => [t('no loop', 'döngü yok'), t('forward', 'ileri'), t('forward and backward', 'ileri ve geri')];
const s8 = (x: number) => (x << 24) >> 24;
const s16 = (x: number) => (x << 16) >> 16;

/** Records how a player walks the file. */
function tour(b: Uint8Array, B: Builder, { chunks, stop, form, end }: Walk, comm: Comm | undefined, marks: Mark[]) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const CD = chunkDesc(t);
  const aifc = r.str(8, 4) === 'AIFC';
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr')).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(4))).replace(/^-/, '−'); return t(s, s.replace('.', ',')); };
  /** “= x”, or “≈ x” when four digits do not hold it. */
  const eq = (x: number) => `${Number(x.toPrecision(4)) === x || !Number.isFinite(x) ? '=' : '≈'} ${Number.isFinite(x) ? real(x) : t('not a usable number', 'kullanılabilir bir sayı değil')}`;
  const bytes = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const chs = (n: number) => t(`${num(n)} channel${n === 1 ? '' : 's'}`, `${num(n)} kanal`);
  const label = (p: number) => { const id = r.str(p, 4); return /^[ -~]{4}$/.test(id) && id.trim() ? id.trim() : bytes(p, 4); };
  const plain = (x: number) => { const o = { maximumFractionDigits: 6 }; return t(x.toLocaleString('en', o), x.toLocaleString('tr', o)); };
  const hz = (x: number) => (Number(x.toFixed(6)) === x ? '' : '≈ ') + plain(x) + ' Hz';
  const next = ({ p, n, pad, stream }: Chunk) => {
    const d = p + 8;
    if (stream) return t(`the end of the file, ${hx(len)}`, `dosyanın sonu, ${hx(len)}`);
    if (d + n > len) return t(`${hx(d)} + ${num(n)} = ${hx(d + n)}, past the end of the file at ${hx(len)}: the size is wrong or the file was cut short`, `${hx(d)} + ${num(n)} = ${hx(d + n)}; dosya ise ${hx(len)} konumunda bitiyor: ya boyut yanlış ya da dosya yarıda kesilmiş`);
    const z = d + n + pad;
    return `${hx(d)} + ${num(n)}${pad ? t(' + 1 pad byte', ' + 1 dolgu byte’ı') : ''} = ${hx(z)}` + (z === len ? t(', the end of the file', ', dosyanın sonu') : z > len ? t(', but the file ends before that pad byte', '; ama dosya bu dolgu byte’ından önce bitiyor') : '');
  };

  B.step(0, 12, t(
    `Check the first 12 bytes: “FORM”, a 4-byte size, then “${aifc ? 'AIFC” (AIFF-C, which can name a compression type)' : 'AIFF”'}. After them the file is a chain of chunks, each a 4-byte ID, a 4-byte big-endian size and that many bytes of data; an odd size is followed by one pad byte.`,
    `İlk 12 byte’ı denetle: “FORM”, 4 byte’lık boyut, ardından “${aifc ? 'AIFC” (AIFF-C; bir sıkıştırma türü belirtebilir)' : 'AIFF”'}. Bunlardan sonra dosya bir blok zinciridir; her blok 4 byte’lık kimlik, 4 byte’lık big-endian boyut ve o kadar byte veriden oluşur, boyut tekse ardından bir dolgu byte’ı gelir.`,
  ));
  B.step(4, 4, end === len
    ? t(`The FORM size counts everything after itself: ${num(form)} + 8 = ${num(len)} bytes, exactly the length of the file.`, `FORM boyutu kendinden sonraki her şeyi sayar: ${num(form)} + 8 = ${num(len)} byte, dosyanın tam uzunluğu.`)
    : t(`The FORM size should be the file length minus 8, ${num(len - 8)}, but it is ${num(form)}. ${form ? 'This walk goes by the chunks.' : 'A program that writes a stream leaves such a 0; go by the chunks instead.'}`, `FORM boyutu dosya uzunluğunun 8 eksiği, yani ${num(len - 8)} olmalıydı, ama değeri ${num(form)}. ${form ? 'Bu okuma bloklara göre ilerler.' : 'Akışa yazan bir program böyle bir 0 bırakır; onun yerine bloklara bak.'}`));

  const readComm = (c: Chunk) => {
    const d = c.p + 8;
    if (!comm) {
      B.step(c.p, 8, t(`COMM chunk at ${hx(c.p)}, but its 18 bytes are not all here: the sound cannot be read.`, `${hx(c.p)} konumunda COMM bloğu; ama 18 byte’ının tamamı burada yok: ses okunamaz.`));
      return;
    }
    const { ch, frames, bits, rate, type, codec } = comm;
    B.step(c.p, 16, t(
      `COMM chunk at ${hx(c.p)}: ${chs(ch)}, ${num(frames)} sample frames, ${bits} bits per sample. The next chunk is at ${next(c)}.`,
      `${hx(c.p)} konumunda COMM bloğu: ${chs(ch)}, ${num(frames)} örnek çerçevesi, örnek başına ${bits} bit. Sonraki blok: ${next(c)}.`,
    ));
    const e = r.u16(d + 8) & 0x7fff;
    B.step(d + 8, 10, Number.isFinite(rate) && rate > 0 ? t(
      `The sample rate is an 80-bit extended number, ${bytes(d + 8, 10)}: exponent ${num(e)} − 16,383 = ${num(e - 16383)}, then a 64-bit mantissa ${eq(rate / 2 ** (e - 16383))}. Mantissa × 2^${num(e - 16383)} gives ${hz(rate)}.`,
      `Örnekleme hızı 80 bitlik genişletilmiş bir sayıdır, ${bytes(d + 8, 10)}: üs ${num(e)} − 16.383 = ${num(e - 16383)}, ardından 64 bitlik mantis ${eq(rate / 2 ** (e - 16383))}. Mantis × 2^${num(e - 16383)} işleminin sonucu: ${hz(rate)}.`,
    ) : t(`The 80-bit sample rate ${bytes(d + 8, 10)} is not a positive number, so the sound has no speed.`, `80 bitlik örnekleme hızı ${bytes(d + 8, 10)} pozitif bir sayı değil; sesin hızı bilinemez.`));
    if (aifc && c.n >= 22 && d + 22 <= len) B.step(d + 18, 4, t(
      `The compression type is “${label(d + 18)}”: ${codec.name}.${codec.per ? ` COMM counts packets here: each holds ${codec.per} samples per channel in ${size(t, codec.w!)}.` : ''}${type === 'NONE' ? ' Nothing is compressed.' : ''}`,
      `Sıkıştırma türü “${label(d + 18)}”: ${codec.name}.${codec.per ? ` COMM burada paketleri sayar: her paket kanal başına ${codec.per} örneği ${codec.w} byte’ta tutar.` : ''}${type === 'NONE' ? ' Sıkıştırma yoktur.' : ''}`,
    ));
  };

  const readSound = (c: Chunk) => {
    const d = c.p + 8;
    if (c.n < 8 || d + 8 > len) {
      B.step(c.p, 8, t(`SSND chunk at ${hx(c.p)}, too short for its offset and block size.`, `${hx(c.p)} konumunda SSND bloğu; ofset ve blok boyutu alanları için çok kısa.`));
      return;
    }
    const off = r.u32(d);
    const start = d + 8 + off;
    const have = Math.max(0, Math.min(c.n - 8 - off, len - start));
    B.step(c.p, 16, t(
      `SSND chunk at ${hx(c.p)}. Offset ${num(off)}, so the first frame is at ${hx(d + 8)}${off ? ` + ${num(off)} = ${hx(start)}` : ''}${r.u32(d + 4) ? `, aligned to blocks of ${size(t, r.u32(d + 4))}` : ''}. The chunk ends at ${next(c)}.`,
      `${hx(c.p)} konumunda SSND bloğu. Ofset ${num(off)}; ilk çerçeve ${hx(d + 8)}${off ? ` + ${num(off)} = ${hx(start)}` : ''} konumunda${r.u32(d + 4) ? `, ${size(t, r.u32(d + 4))} boyutlu bloklara hizalı` : ''}. Bloğun bitişi: ${next(c)}.`,
    ));
    if (!comm || !have) return;
    const { ch, frames, bits, rate, type, codec, fb } = comm;
    if (!fb) {
      B.step(start, Math.min(16, have), t(`${codec.name}: this site does not work out frames for this type, so the ${size(t, have)} from ${hx(start)} on are left to its decoder.`, `${codec.name}: bu site bu tür için çerçeve hesabı yapmaz; ${hx(start)} konumundan sonraki ${size(t, have)} kendi çözücüsüne bırakılır.`));
      return;
    }
    const need = frames * fb;
    const per = codec.per ?? 1;
    B.step(start, Math.max(1, Math.min(need, have)), t(
      `Check the length: ${num(frames)} ${per > 1 ? 'packets' : 'frames'} × ${num(ch)} × ${size(t, codec.w!)} = ${num(need)}, and the chunk holds ${num(have)}.${need > have ? ' Part of the sound is missing or the count is wrong.' : need < have ? ' What is left after the last frame is not played.' : ' They match.'}${rate > 0 ? ` Duration: ${num(frames * per)} / ${plain(rate)} ${eq((frames * per) / rate)} s.` : ''}`,
      `Uzunluğu denetle: ${num(frames)} ${per > 1 ? 'paket' : 'çerçeve'} × ${num(ch)} × ${size(t, codec.w!)} = ${num(need)}; blokta ${num(have)} byte var.${need > have ? ' Sesin bir kısmı eksik ya da sayı yanlış.' : need < have ? ' Son çerçeveden sonra kalan kısım çalınmaz.' : ' İkisi tutuyor.'}${rate > 0 ? ` Süre: ${num(frames * per)} / ${plain(rate)} ${eq((frames * per) / rate)} saniye.` : ''}`,
    ));
    const units = Math.min(frames, Math.floor(have / fb));
    if (!units) return;
    const w = codec.w!;
    const v = new DataView(b.buffer, b.byteOffset, len);
    const le = ['sowt', '42ni', '42n1', '23ni'].includes(type);
    const float = /^fl(32|64)$/i.test(type);
    const law = /^[au]law$/i.test(type);
    const value = (o: number) => {
      if (float) return eq(w === 4 ? v.getFloat32(o) : v.getFloat64(o));
      if (type === 'raw ') return `= ${b[o]}`;
      let x = 0;
      for (let i = 0; i < w; i++) x = x * 256 + b[le ? o + w - 1 - i : o + i]!;
      return `= ${num(x >= 2 ** (w * 8 - 1) ? x - 2 ** (w * 8) : x)}`;
    };
    const list = Array.from({ length: Math.min(ch, TOUR_CH) }, (_, i) => {
      const o = start + i * w;
      const head = ch > 1 ? t(`channel ${i + 1} `, `${i + 1}. kanal `) : '';
      if (type === 'ima4') return head + t(`starts at sample value ${num(s16(r.u16(o) & 0xff80))} with step index ${r.u16(o) & 0x7f}`, `${num(s16(r.u16(o) & 0xff80))} örnek değeri ve ${r.u16(o) & 0x7f} adım indisiyle başlar`);
      return head + bytes(o, w) + (per > 1 || law ? '' : ' ' + value(o));
    }).join(', ') + (ch > TOUR_CH ? ', …' : '');
    const top = 2 ** (w * 8 - 1);
    const say = type === 'ima4' ? t('Two header bytes per channel, then 64 codes of 4 bits, each of which changes the previous value.', 'Kanal başına iki başlık byte’ı, ardından her biri önceki değeri değiştiren 4 bitlik 64 kod gelir.')
      : per > 1 ? t('The bytes are codes for the decoder, not samples.', 'Bu byte’lar örnek değil, çözücü için kodlardır.')
      : law ? t('Each code stands for a sample on a logarithmic scale, which a table turns back into PCM.', 'Her kod, logaritmik ölçekte bir örneği gösterir; bir tablo onu yeniden PCM’e çevirir.')
      : float ? t('These are big-endian floats; full scale is −1 to 1.', 'Bunlar big-endian kayan noktalı sayılardır; tam ölçek −1 ile 1 arasıdır.')
      : type === 'raw ' ? t('These are unsigned: 128 is silence.', 'Bunlar işaretsizdir: 128 sessizliktir.')
      : t(`These are signed ${w === 1 ? '' : le ? 'little-endian ' : 'big-endian '}integers from −${num(top)} to ${num(top - 1)}.`, `Bunlar −${num(top)} ile ${num(top - 1)} arasında, işaretli ${w === 1 ? '' : le ? 'little-endian ' : 'big-endian '}tam sayılardır.`)
        + (bits < w * 8 ? t(` Only the top ${bits} bits carry sound.`, ` Yalnızca üstteki ${bits} bit ses taşır.`) : '');
    B.step(start, fb, t(`Read the first ${per > 1 ? 'packet' : 'frame'} at ${hx(start)}: ${list}. ${say}`, `${hx(start)} konumundaki ilk ${per > 1 ? 'paketi' : 'çerçeveyi'} oku: ${list}. ${say}`));
    const last = start + (units - 1) * fb;
    if (units > 1) B.step(last, fb, t(
      `Do the same for every ${size(t, fb)}; the last one is at ${hx(start)} + ${num(units - 1)} × ${num(fb)} = ${hx(last)}.`,
      `Aynısını her ${size(t, fb)} için yap; sonuncusu: ${hx(start)} + ${num(units - 1)} × ${num(fb)} = ${hx(last)}.`,
    ));
  };

  const theMarks = chunks.find((c) => c.id === 'MARK');
  const loops = (c: Chunk) => {
    const d = c.p + 8;
    const mode = r.u16(d + 8);
    const [from, to] = [d + 10, d + 12].map((o) => marks.find((m) => m.id === r.u16(o)));
    return t(`It asks for base note ${b[d]}`, `Temel nota ${b[d]}`) + (mode && from && to
      ? t(` and a sustain loop from marker ${from.id} to marker ${to.id}: frames ${num(from.pos)} to ${num(to.pos)}.`, `; sürdürme döngüsü ${from.id} numaralı işaretten ${to.id} numaralı işarete: ${num(from.pos)}–${num(to.pos)} arası çerçeveler.`)
      : t(' and names no usable sustain loop.', '; kullanılabilir bir sürdürme döngüsü belirtmiyor.'));
  };
  const skip = (run: Chunk[]) => {
    // a single leftover chunk is told in full rather than as "the other 1"
    const cap = run.length > TOUR_RUN + 1 ? TOUR_RUN : run.length;
    for (const c of run.slice(0, cap)) {
      const d = c.p + 8;
      const what = c.id === 'FVER' && c.n >= 4 && d + 4 <= len
        ? r.u32(d) === AIFC_V1 ? t(`The version is ${hx(AIFC_V1)}, the one the AIFF-C draft defines. Compare it for equality, not as a date.`, `Sürüm ${hx(AIFC_V1)}: AIFF-C taslağının tanımladığı değer. Tarih gibi değil, eşitlikle karşılaştır.`) : t(`The version ${hx(r.u32(d))} is not the one the AIFF-C draft defines.`, `${hx(r.u32(d))} sürümü, AIFF-C taslağının tanımladığı değer değil.`)
        : c === theMarks && marks.length ? t(`It holds ${num(marks.length)} marker${marks.length === 1 ? '' : 's'}, counted in sample frames; the first is at frame ${num(marks[0]!.pos)}.`, `${num(marks.length)} işaret taşıyor; konumları örnek çerçevesi olarak sayılır, ilki ${num(marks[0]!.pos)}. çerçevede.`)
        : c.id === 'INST' && c.n >= 20 && d + 20 <= len ? loops(c)
        : c.id === 'COMM' || c.id === 'SSND' ? t('A file has one of these; this walk keeps the first.', 'Bir dosyada bundan tek tane olur; bu okuma ilkini alır.')
        : (CD[c.id] ?? t('An ID the reader does not know is no error.', 'Okuyucunun tanımadığı bir kimlik hata değildir.'));
      B.step(c.p, 8, t(`${label(c.p)} chunk at ${hx(c.p)}, ${size(t, c.n)}. ${what} Step over it by its size: ${next(c)}.`, `${hx(c.p)} konumunda ${label(c.p)} bloğu, ${size(t, c.n)}. ${what} Boyutuna bakarak üzerinden atla: ${next(c)}.`));
    }
    const rest = run.slice(cap);
    if (!rest.length) return;
    const z = rest.at(-1)!;
    const ids = [...new Set(rest.map((c) => label(c.p)))];
    const list = ids.slice(0, 6).join(', ') + (ids.length > 6 ? ', …' : '');
    B.step(rest[0]!.p, z.p + 8 + z.n - rest[0]!.p, t(`The next ${num(rest.length)} chunks (${list}) are stepped over the same way. After the last one: ${next(z)}.`, `Sonraki ${num(rest.length)} blok (${list}) da aynı biçimde atlanır. Sonuncusunun ardından: ${next(z)}.`));
  };

  const theComm = chunks.find((c) => c.id === 'COMM');
  const sound = chunks.find((c) => c.id === 'SSND');
  let run: Chunk[] = [];
  const flush = () => { skip(run); run = []; };
  let early = false;
  for (const c of chunks) {
    if (c === theComm) {
      flush();
      readComm(c);
      if (early) readSound(sound!);
    } else if (c === sound) {
      flush();
      // the chunks may come in any order
      if (theComm && theComm.p > c.p) {
        early = true;
        B.step(c.p, 8, t(`SSND chunk at ${hx(c.p)}, before COMM has told how to read it. Remember where it is and walk on: ${next(c)}.`, `${hx(c.p)} konumunda SSND bloğu; nasıl okunacağını söyleyen COMM henüz gelmedi. Yerini aklında tut ve ilerle: ${next(c)}.`));
      } else readSound(c);
    } else run.push(c);
  }
  flush();
  if (stop < len) B.step(stop, len - stop, chunks.length >= MAX_CHUNKS
    ? t(`The walk stops at ${hx(stop)}: this site reads at most ${num(MAX_CHUNKS)} chunks.`, `Okuma ${hx(stop)} konumunda durur: bu site en çok ${num(MAX_CHUNKS)} blok okur.`)
    : t(`The ${size(t, len - stop)} from ${hx(stop)} on are not a chunk: the walk ends here.`, `${hx(stop)} konumundan sonraki ${size(t, len - stop)} bir blok değil: okuma burada biter.`));
  if (!theComm) B.step(0, 12, t('No COMM chunk was found, so channels, sample size and rate are unknown: nothing can be played.', 'COMM bloğu bulunamadı; kanal sayısı, örnek boyutu ve hız bilinmiyor: hiçbir şey çalınamaz.'));
  else if (!sound) B.step(theComm.p, 8, t('No SSND chunk was found. That is allowed only when COMM counts no frames.', 'SSND bloğu bulunamadı. Buna yalnızca COMM hiç çerçeve saymıyorsa izin verilir.'));
}

export function aiff(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const CD = chunkDesc(t);
  B.group(t('FORM header', 'FORM başlığı'));
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'FORM', t('An EA IFF 85 container, big-endian.', 'EA IFF 85 kapsayıcısı, big-endian.'));
  if (len < 12) {
    if (len > 4) B.add(4, len - 4, 'dat', t('Cut header', 'Kesik başlık'), by(len - 4));
    B.short(len);
    return;
  }
  const w = walk(b);
  const { chunks, stop, form, end } = w;
  const theComm = chunks.find((c) => c.id === 'COMM');
  const comm = commOf(b, theComm, t);
  const marks = marksOf(b, chunks.find((c) => c.id === 'MARK'));
  const places = new Map(marks.map((m) => [m.id, m.pos]));
  const sound = chunks.find((c) => c.id === 'SSND');
  const z = chunks.at(-1);
  const over = z ? z.p + 8 + z.n : 12;

  B.add(4, 4, 'len', t('FORM size', 'FORM boyutu'), (form ? by(form) : t('0 · not filled in', '0 · doldurulmamış')) + (end === len || !form ? '' : t(` · file has ${len - 8}`, ` · dosyada ${len - 8} var`)), t('Size of everything after this field: the form type and all chunks.', 'Bu alandan sonraki her şeyin boyutu: form türü ve tüm bloklar.'));
  // when every chunk is whole up to the end of the file, a larger FORM size alone does not prove a cut
  if (end > len) B.bad(form && !(over <= len && stop >= len) ? true : 'warn');
  else if (over > end) B.bad('warn');
  B.add(8, 4, 'sig', t('Form type', 'Form türü'), r.str(8, 4), t('AIFF is the original format with plain PCM; AIFC is AIFF-C, which adds a compression type.', 'AIFF düz PCM taşıyan özgün formattır; AIFC ise sıkıştırma türü ekleyen AIFF-C’dir.'));

  /** A Pascal string: a length byte, the text and a pad byte that makes the whole even. */
  const pstr = (o: number, z: number, name: string) => {
    const l = b[o]!;
    const n = Math.min(z, o + 1 + l + (l & 1 ? 0 : 1)) - o;
    B.add(o, n, 'str', name, text(b, o + 1, Math.min(l, z - o - 1)) || t('empty', 'boş'), t('Pascal string: a length byte, the text and a pad byte when the total would be odd.', 'Pascal dizgisi: uzunluk byte’ı, metin ve toplam tek sayıysa bir dolgu byte’ı.'));
    if (o + 1 + l > z) B.bad();
    return o + n;
  };
  const rest = (q: number, z: number) => { if (q < z) B.add(q, z - q, 'dat', t('Extra data', 'Fazla veri'), by(z - q), t('Bytes after the last value this chunk describes.', 'Bu bloğun tanımladığı son değerden sonraki byte’lar.')); };
  const macTime = (x: number) => (x ? date(x - MAC_EPOCH) : t('0 · not set', '0 · yazılmamış'));
  const timeDesc = t('Seconds since 1904-01-01 00:00, the classic Mac epoch.', '1904-01-01 00:00’dan (klasik Mac başlangıcı) bu yana geçen saniye.');

  /** Maps the inside of a chunk, data b[d, z); false when it is not decoded. */
  const body = (c: Chunk, d: number, z: number): boolean => {
    const n = z - d;
    switch (c.id) {
      case 'FVER':
        if (n < 4) return false;
        B.add(d, 4, 'hdr', t('Version timestamp', 'Sürüm zaman damgası'), `${hx(r.u32(d))} · ${macTime(r.u32(d))}`, t('Names the edition of the AIFF-C rules, not the age of the file. The draft defines one value, 0xA2805140.', 'Dosyanın tarihini değil, AIFF-C kurallarının sürümünü belirtir. Taslak tek bir değer tanımlar: 0xA2805140.'));
        if (r.u32(d) !== AIFC_V1) B.bad('warn');
        rest(d + 4, z);
        return true;
      case 'COMM': {
        if (n < 18) return false;
        const m = commOf(b, c, t)!;
        const { fb } = m;
        B.add(d, 2, 'hdr', t('Channels', 'Kanal sayısı'), m.ch, t('1 mono, 2 stereo; samples of all channels are interleaved.', '1 mono, 2 stereo; tüm kanalların örnekleri iç içe dizilir.'));
        if (!m.ch) B.bad();
        const off = sound && sound.n >= 8 && sound.p + 16 <= len ? r.u32(sound.p + 8) : 0;
        const have = sound ? Math.max(0, sound.n - 8 - off) : 0;
        const lacks = m.frames * fb > have;
        const zero = !m.frames && have > 0;
        B.add(d + 2, 4, 'hdr', t('Sample frames', 'Örnek çerçevesi sayısı'), m.frames + (zero ? t(' · but there is sound data', ' · ama ses verisi var') : lacks ? t(` · ${by(m.frames * fb)}, SSND holds ${have}`, ` · ${by(m.frames * fb)}, SSND’de ${have} var`) : ''), m.codec.per
          ? t(`Packets in the sound data. This codec packs ${m.codec.per} samples per channel into each.`, `Ses verisindeki paket sayısı. Bu codec her pakete kanal başına ${m.codec.per} örnek sığdırır.`)
          : t('Sample frames in the sound data. A frame holds one sample of every channel.', 'Ses verisindeki örnek çerçevesi sayısı. Bir çerçeve her kanaldan bir örnek tutar.'));
        if (zero || lacks) B.bad('warn');
        B.add(d + 6, 2, 'hdr', t('Sample size', 'Örnek boyutu'), m.bits + ' bit', t('Bits per sample, 1 to 32 for PCM, stored in whole bytes. For compressed sound, the size before compression.', 'Örnek başına bit; PCM’de 1–32 arasıdır ve tam byte’larda saklanır. Sıkıştırılmış seste sıkıştırmadan önceki boyuttur.'));
        // for compressed sound the field only remembers the original, and writers leave 0 there
        if (['NONE', 'twos', 'sowt'].includes(m.type) && !m.codec.w) B.bad();
        const fine = Number.isFinite(m.rate) && m.rate > 0;
        B.add(d + 8, 10, 'hdr', t('Sample rate', 'Örnekleme hızı'), Number.isFinite(m.rate) ? HZ(m.rate) + ' Hz' : t('not a usable number', 'kullanılabilir bir sayı değil'), t('Sample frames per second, as an 80-bit extended float: a sign bit, a 15-bit exponent and a 64-bit mantissa.', 'Saniyedeki örnek çerçevesi; 80 bitlik genişletilmiş kayan noktalı sayı: bir işaret biti, 15 bitlik üs ve 64 bitlik mantis.'));
        if (!fine) B.bad();
        let q = d + 18;
        if (r.str(8, 4) === 'AIFC' && q + 4 <= z) {
          q = B.add(q, 4, 'hdr', t('Compression type', 'Sıkıştırma türü'), `${m.type} · ${m.codec.name}`, t('Four characters that name the codec and its byte order. NONE is big-endian PCM; sowt, “twos” spelled backwards, is little-endian PCM.', 'Codec’i ve byte sırasını belirten dört karakter. NONE big-endian PCM’dir; “twos” sözcüğünün tersi olan sowt ise little-endian PCM’dir.'));
          if (q < z) q = pstr(q, z, t('Compression name', 'Sıkıştırma adı'));
        }
        rest(q, z);
        return true;
      }
      case 'SSND': {
        if (n < 8) return false;
        const off = r.u32(d);
        B.add(d, 4, 'len', t('Offset', 'Ofset'), by(off), t('Bytes to skip before the first frame; zero unless the sound is aligned to disk blocks.', 'İlk çerçeveden önce atlanacak byte sayısı; ses disk bloklarına hizalanmamışsa sıfırdır.'));
        const have = c.n - 8 - off;
        if (have < 0) B.bad();
        B.add(d + 4, 4, 'len', t('Block size', 'Hizalama boyutu'), by(r.u32(d + 4)), t('Size of the blocks the sound is aligned to; zero when it is not aligned.', 'Sesin hizalandığı blokların boyutu; hizalama yoksa sıfırdır.'));
        const start = have < 0 ? d + 8 : d + 8 + off;
        if (start > d + 8) B.add(d + 8, off, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(off), t('Alignment before the first frame.', 'İlk çerçeveden önceki hizalama.'));
        const room = Math.max(0, d + c.n - start);
        const { fb = 0, frames = 0, rate = 0, codec } = c === sound && comm ? comm : {};
        const use = fb && frames && frames * fb < room ? frames * fb : room;
        const units = fb ? Math.floor(Math.min(use, len - start) / fb) : 0;
        const per = codec?.per ?? 1;
        B.add(start, use, 'dat', t('Sound data', 'Ses verisi'), by(use) + (units ? ` · ${units} ${per > 1 ? t('packets', 'paket') : t('frames', 'çerçeve')}` : '') + (units && rate > 0 && Number.isFinite(rate) ? ` · ${((units * per) / rate).toFixed(3)} s` : ''), codec
          ? t(`${codec.name}. Channels are interleaved, one ${per > 1 ? 'packet' : 'sample'} of each at a time.`, `${codec.name}. Kanallar iç içe dizilir; her seferde her kanaldan bir ${per > 1 ? 'paket' : 'örnek'} gelir.`)
          : t('The sound samples.', 'Ses örnekleri.'));
        if (use < room) B.add(start + use, room - use, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(room - use), t('Bytes after the last frame that COMM counts; they are not played.', 'COMM’un saydığı son çerçeveden sonraki byte’lar; çalınmazlar.'));
        return true;
      }
      case 'MARK': {
        if (n < 2) return false;
        const list = marksOf(b, c);
        const count = r.u16(d);
        B.add(d, 2, 'len', t('Marker count', 'İşaret sayısı'), count + (list.length < count ? t(` · ${list.length} fit`, ` · ${list.length} tanesi sığıyor`) : ''));
        if (list.length < count) B.bad();
        let q = d + 2;
        for (const m of list) {
          B.add(m.o, 2, 'hdr', t('Marker ID', 'İşaret kimliği'), m.id, t('A positive number; loops and comments refer to it.', 'Pozitif bir sayı; döngüler ve yorumlar ona başvurur.'));
          B.add(m.o + 2, 4, 'hdr', t('Position', 'Konum'), m.pos, t('In sample frames from the start; the marker lies just before that frame.', 'Baştan itibaren örnek çerçevesi olarak; işaret o çerçevenin hemen önündedir.'));
          q = pstr(m.o + 6, m.o + m.n, t('Marker name', 'İşaret adı'));
        }
        rest(q, z);
        return true;
      }
      case 'INST': {
        if (n < 20) return false;
        const one = (o: number, name: string, v: string | number, desc: string) => B.add(o, 1, 'hdr', name, v, desc);
        const midi = t('MIDI note number, 0 to 127; middle C is 60.', 'MIDI nota numarası, 0–127; orta do 60’tır.');
        const vel = t('MIDI velocity, 1 to 127.', 'MIDI vuruş hızı, 1–127.');
        one(d, t('Base note', 'Temel nota'), b[d]!, t('Note at which the sound plays unchanged. ', 'Sesin değişmeden çaldığı nota. ') + midi);
        one(d + 1, t('Detune', 'İnce akort'), s8(b[d + 1]!) + ' cent', t('Pitch change, −50 to 50 hundredths of a semitone.', 'Perde değişikliği; yarım sesin yüzde biri olarak −50 ile 50 arası.'));
        one(d + 2, t('Low note', 'En pes nota'), b[d + 2]!, midi);
        one(d + 3, t('High note', 'En tiz nota'), b[d + 3]!, midi);
        one(d + 4, t('Low velocity', 'En düşük vuruş hızı'), b[d + 4]!, vel);
        one(d + 5, t('High velocity', 'En yüksek vuruş hızı'), b[d + 5]!, vel);
        B.add(d + 6, 2, 'hdr', t('Gain', 'Kazanç'), s16(r.u16(d + 6)) + ' dB', t('Change in loudness; 6 dB doubles each sample.', 'Ses düzeyi değişikliği; 6 dB her örneği ikiye katlar.'));
        for (const [i, name] of [t('Sustain loop', 'Sürdürme döngüsü'), t('Release loop', 'Bırakma döngüsü')].entries()) {
          const o = d + 8 + 6 * i;
          const mode = r.u16(o);
          B.add(o, 2, 'hdr', name, `${mode} · ${PLAY(t)[mode] ?? t('unknown', 'bilinmiyor')}`, i ? t('Loop played after the key is released.', 'Tuş bırakıldıktan sonra çalınan döngü.') : t('Loop played while the key is held.', 'Tuş basılı tutulurken çalınan döngü.'));
          if (mode > 2) B.bad('warn');
          for (const [k, what] of [t('Loop begin', 'Döngü başı'), t('Loop end', 'Döngü sonu')].entries()) {
            const id = r.u16(o + 2 + 2 * k);
            const at = places.get(id);
            B.add(o + 2 + 2 * k, 2, 'hdr', what, id + (at !== undefined ? t(` · frame ${at}`, ` · çerçeve ${at}`) : mode ? t(' · no such marker', ' · böyle bir işaret yok') : ''), t('ID of a marker in the MARK chunk.', 'MARK bloğundaki bir işaretin kimliği.'));
            if (mode && at === undefined) B.bad('warn');
          }
        }
        rest(d + 20, z);
        return true;
      }
      case 'COMT': {
        if (n < 2) return false;
        const count = r.u16(d);
        let q = d + 2;
        let i = 0;
        for (; i < count && q + 8 <= z && q + 8 + r.u16(q + 6) <= z; i++) {
          const l = r.u16(q + 6);
          B.add(q, 4, 'hdr', t('Time', 'Zaman'), macTime(r.u32(q)), timeDesc);
          B.add(q + 4, 2, 'hdr', t('Marker', 'İşaret'), r.u16(q + 4) || t('0 · none', '0 · yok'), t('ID of the marker the comment is about, or 0.', 'Yorumun ait olduğu işaretin kimliği ya da 0.'));
          B.add(q + 6, 2, 'len', t('Text length', 'Metin uzunluğu'), by(l));
          B.add(q + 8, l, 'str', t('Comment', 'Yorum'), text(b, q + 8, l));
          q += 8 + l;
          if (l & 1 && q < z) q = B.add(q, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), hx(b[q]!), t('Odd-sized text gets one pad byte.', 'Tek boyutlu metin bir dolgu byte’ı alır.'));
        }
        B.add(d, 2, 'len', t('Comment count', 'Yorum sayısı'), count + (i < count ? t(` · ${i} fit`, ` · ${i} tanesi sığıyor`) : ''));
        if (i < count) B.bad();
        rest(q, z);
        return true;
      }
      case 'SAXL': {
        if (n < 2) return false;
        const count = r.u16(d);
        let q = d + 2;
        let i = 0;
        for (; i < count && q + 4 <= z && q + 4 + r.u16(q + 2) <= z; i++) {
          const l = r.u16(q + 2);
          B.add(q, 2, 'hdr', t('Marker', 'İşaret'), r.u16(q), t('ID of the marker playback can start at.', 'Çalmanın başlayabileceği işaretin kimliği.'));
          B.add(q + 2, 2, 'len', t('Accelerator size', 'Hızlandırıcı boyutu'), by(l));
          const e = Math.min(z, q + 4 + l + (l & 1));
          B.add(q + 4, e - q - 4, 'dat', t('Accelerator data', 'Hızlandırıcı verisi'), by(l), t('What the decoder needs before the marker; its layout depends on the codec.', 'Çözücünün işaretten önce ihtiyaç duyduğu veri; düzeni codec’e bağlıdır.'));
          q = e;
        }
        B.add(d, 2, 'len', t('Accelerator count', 'Hızlandırıcı sayısı'), count + (i < count ? t(` · ${i} fit`, ` · ${i} tanesi sığıyor`) : ''));
        if (i < count) B.bad();
        rest(q, z);
        return true;
      }
      case 'APPL': {
        if (n < 4) return false;
        const sig = r.str(d, 4);
        B.add(d, 4, 'hdr', t('Application signature', 'Uygulama imzası'), sig, t('Four characters that name the application. With pdos and stoc, the application’s name follows as a Pascal string.', 'Uygulamayı belirten dört karakter. pdos ve stoc değerlerinde ardından uygulamanın adı Pascal dizgisi olarak gelir.'));
        let q = d + 4;
        if ((sig === 'pdos' || sig === 'stoc') && q < z) q = pstr(q, z, t('Application name', 'Uygulama adı'));
        if (q < z) {
          if (sig === 'XMP ') B.add(q, z - q, 'str', t('XMP packet', 'XMP paketi'), text(b, q, z - q));
          else B.add(q, z - q, 'dat', t('Application data', 'Uygulama verisi'), by(z - q), t('Only the application that wrote it defines its layout.', 'Düzenini yalnızca onu yazan uygulama tanımlar.'));
        }
        return true;
      }
      case 'CHAN': {
        if (n < 12) return false;
        const tag = r.u32(d);
        const name = LAYOUT[tag];
        B.add(d, 4, 'hdr', t('Layout tag', 'Düzen etiketi'), hx(tag) + (name ? ' · ' + t(...name) : ''), t('Core Audio layout; the low 16 bits give the number of channels.', 'Core Audio düzeni; alt 16 bit kanal sayısını verir.'));
        B.add(d + 4, 4, 'hdr', t('Channel bitmap', 'Kanal bit haritası'), hx(r.u32(d + 4)), t('Used only when the tag says so.', 'Yalnızca etiket öyle diyorsa kullanılır.'));
        B.add(d + 8, 4, 'len', t('Description count', 'Açıklama sayısı'), r.u32(d + 8));
        if (z > d + 12) B.add(d + 12, z - d - 12, 'dat', t('Channel descriptions', 'Kanal açıklamaları'), by(z - d - 12), t('20 bytes each: label, flags and three coordinates.', 'Her biri 20 byte: etiket, bayraklar ve üç koordinat.'));
        return true;
      }
      case 'PEAK': {
        if (!comm?.ch || n !== 8 + 8 * comm.ch) return false;
        B.add(d, 4, 'hdr', t('Version', 'Sürüm'), r.u32(d));
        B.add(d + 4, 4, 'hdr', t('Time', 'Zaman'), date(r.u32(d + 4)), t('Seconds since 1970-01-01 00:00 UTC.', '1970-01-01 00:00 UTC’den bu yana geçen saniye.'));
        const v = new DataView(b.buffer, b.byteOffset, len);
        for (let q = d + 8; q < z; q += 8) {
          B.add(q, 4, 'hdr', t('Peak', 'Tepe değeri'), Number(v.getFloat32(q).toPrecision(6)), t('Loudest sample of the channel; 1 is full scale.', 'Kanalın en yüksek örneği; 1 tam ölçektir.'));
          B.add(q + 4, 4, 'hdr', t('Peak position', 'Tepe konumu'), r.u32(q + 4), t('Sample frame where the peak is.', 'Tepe değerinin bulunduğu örnek çerçevesi.'));
        }
        return true;
      }
      case 'NAME':
      case 'AUTH':
      case '(c) ':
      case 'ANNO':
        if (!n) return true;
        B.add(d, n, 'str', { NAME: t('Name', 'Ad'), AUTH: t('Author', 'Yaratıcı'), ANNO: t('Annotation', 'Açıklama'), '(c) ': t('Copyright', 'Telif hakkı') }[c.id], text(b, d, n), t('Plain text; the chunk size gives its length.', 'Düz metin; uzunluğunu blok boyutu verir.'));
        return true;
      case 'ID3 ': {
        const tag = id3Size(b, d);
        if (!tag || tag > n) return false;
        rest(id3Tag(b, B, d, CD[c.id]!), z);
        return true;
      }
    }
    return false;
  };

  for (const c of chunks) {
    const { id, p, n, pad } = c;
    const d = p + 8;
    const z = Math.min(len, d + n);
    B.group(t(`${id.trim()} chunk`, `${id.trim()} bloğu`));
    // readers differ on which COMM or SSND they take when there are two
    const again = (id === 'COMM' && c !== theComm) || (id === 'SSND' && c !== sound);
    B.add(p, 4, 'hdr', t('Chunk ID', 'Blok kimliği'), id + (again ? t(' · a file has only one', ' · bir dosyada tek tane olur') : ''), CD[id] ?? t('A chunk type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan blok türü.'));
    if (again || !/^[ -~]{4}$/.test(id)) B.bad('warn');
    B.add(p + 4, 4, 'len', t('Chunk size', 'Blok boyutu'), c.stream ? t('0 · not filled in', '0 · doldurulmamış') : by(n) + (d + n > len ? t(' · past end of file', ' · dosya sonunu aşıyor') : n & 1 && !pad ? t(' · no pad byte', ' · dolgu byte’ı yok') : ''), t('Size of the chunk data, excluding this header and the pad byte.', 'Blok verisinin boyutu; bu başlık ve dolgu byte’ı hariç.'));
    if (d + n > len) B.bad(true);
    // this site finds the next chunk without the pad byte, other readers do not
    else if (c.stream || (n & 1 && !pad) || (id === 'COMM' && n < (r.str(8, 4) === 'AIFC' ? 22 : 18)) || (id === 'SSND' && n < 8)) B.bad('warn');
    if (!body(c, d, z) && n) B.add(d, n, 'dat', t('Chunk data', 'Blok verisi'), by(n), CD[id] ?? '');
    if (pad && d + n < len) B.add(d + n, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), hx(b[d + n]!), t('Odd-sized chunks get one pad byte to keep 2-byte alignment.', 'Tek boyutlu bloklar 2 byte hizası için bir dolgu byte’ı alır.'));
    else if (pad && d + n === len) B.short(len, true);
  }
  if (stop < len) {
    if (chunks.length >= MAX_CHUNKS) B.partial(t(`Only the first ${MAX_CHUNKS} chunks are shown.`, `Yalnızca ilk ${MAX_CHUNKS} blok gösteriliyor.`));
    else if (end > len && form) {
      B.group(t('Cut chunk', 'Kesik blok'));
      B.add(stop, len - stop, 'dat', t('Cut chunk header', 'Kesik blok başlığı'), by(len - stop), t('The file ends inside this chunk header.', 'Dosya bu blok başlığının içinde bitiyor.'));
      B.short(len);
    } else {
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(stop, len - stop, 'dat', t('Trailing data', 'Sondaki veri'), by(len - stop), t('Bytes after the last chunk; they are not part of the sound.', 'Son bloktan sonraki byte’lar; sesin parçası değildir.'));
      B.trailing();
    }
  }
  if (chunks.length < MAX_CHUNKS && (!theComm || (!sound && comm?.frames))) B.short(len);
  tour(b, B, w, comm, marks);
}
