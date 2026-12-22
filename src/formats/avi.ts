import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { nums, stride } from './bmp';

/** Chunks mapped one by one inside movi and index entries; the rest are one field each. */
const MAX_CHUNKS = 5_000;
const MAX_DEPTH = 8;

/** RIFF form "AVI " (or an OpenDML "AVIX" extension). */
export const aviMatch = (b: Uint8Array) => at(b, 0, 'RIFF') && (at(b, 8, 'AVI ') || at(b, 8, 'AVIX'));

const fcc = (r: ReturnType<typeof reader>, o: number) => r.str(o, 4);
const LISTS = (t: T): Record<string, string> => ({
  hdrl: t('Header list: the main AVI header and one stream list per track.', 'Başlık listesi: ana AVI başlığı ve her iz için bir akış listesi.'),
  strl: t('Stream list: header, format and name of one track.', 'Akış listesi: bir izin başlığı, biçimi ve adı.'),
  movi: t('The audio and video data, interleaved chunk by chunk.', 'Ses ve video verisi, parça parça iç içe.'),
  INFO: t('Metadata such as the encoder (ISFT) and title (INAM).', 'Kodlayıcı (ISFT) ve başlık (INAM) gibi meta veriler.'),
  odml: t('OpenDML header with the total frame count of files over 1 GB.', '1 GB’ı aşan dosyaların toplam kare sayısını taşıyan OpenDML başlığı.'),
  rec: t('A group of chunks meant to be read together.', 'Birlikte okunması amaçlanan parça grubu.'),
});

/** The stream number a chunk id starts with, “?” when it has no digits. */
const streamNo = (id: string) => {
  const k = parseInt(id.slice(0, 2), 10);
  return Number.isNaN(k) ? '?' : k;
};

/** What a movi chunk id like 00dc or 01wb holds. */
function dataKind(t: T, id: string) {
  const tw = id.slice(2);
  const k = streamNo(id);
  const what = { dc: t('compressed video frame', 'sıkıştırılmış video karesi'), db: t('uncompressed video frame', 'sıkıştırılmamış video karesi'), wb: t('audio data', 'ses verisi'), pc: t('palette change', 'palet değişikliği'), tx: t('subtitle text', 'altyazı metni') }[tw];
  return what ? t(`Stream ${k} ${what}`, `${k}. akış ${what}`) : '';
}

export function avi(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const LD = LISTS(t);
  let streamType = '';
  let chunks = 0;

  /** One chunk header (id + size); returns where its data ends, cut at the parent's end. */
  const head = (o: number, end: number, name: string, desc = '') => {
    B.add(o, 4, 'sig', t('Chunk ID', 'Parça kimliği'), fcc(r, o), desc);
    const n = r.u32(o + 4);
    B.add(o + 4, 4, 'len', t('Chunk size', 'Parça boyutu'), by(n), t(`Bytes of ${name} after this field; odd sizes get a pad byte.`, `Bu alandan sonraki ${name} byte sayısı; tek boyutlara bir dolgu byte’ı eklenir.`));
    if (o + 8 + n > b.length) B.bad(true);
    return Math.min(o + 8 + n, end);
  };

  const chunk = (o: number, end: number, depth: number): number => {
    const id = fcc(r, o);
    const n = r.u32(o + 4);
    const dEnd = Math.min(o + 8 + n, end);
    if ((id === 'RIFF' || id === 'LIST') && o + 12 <= end && depth < MAX_DEPTH) {
      const type = fcc(r, o + 8);
      if (depth <= 2) B.group(id === 'RIFF' ? `RIFF ${type.trim()}` : `LIST ${type}`);
      head(o, end, id === 'RIFF' ? t('the RIFF form', 'RIFF formu') : t('the list', 'listenin'), id === 'RIFF' ? t('Every AVI file is one RIFF form; files over 1 GB add AVIX forms after it.', 'Her AVI dosyası bir RIFF formudur; 1 GB’ı aşan dosyalar ardına AVIX formları ekler.') : '');
      B.add(o + 8, 4, 'hdr', id === 'RIFF' ? t('Form type', 'Form türü') : t('List type', 'Liste türü'), type, LD[type.trim()] ?? '');
      let p = o + 12;
      const capped = type === 'movi';
      while (p + 8 <= dEnd) {
        if (capped && chunks >= MAX_CHUNKS) {
          B.add(p, dEnd - p, 'dat', t('More chunks', 'Diğer parçalar'), by(dEnd - p), t(`Only the first ${MAX_CHUNKS} data chunks are mapped one by one.`, `Yalnızca ilk ${MAX_CHUNKS} veri parçası tek tek gösterilir.`));
          p = dEnd;
          break;
        }
        p = chunk(p, dEnd, depth + 1);
      }
      if (p < dEnd) B.add(p, dEnd - p, 'dat', t('Truncated chunk', 'Kesik parça'), by(dEnd - p));
      return pad(o, dEnd, end, n);
    }
    if (depth <= 1) B.group(id === 'idx1' ? t('Index', 'Dizin') : id.trim() || t('Chunk', 'Parça'));
    const d = o + 8;
    const rc = { ...r, len: dEnd }; // fields stop at the chunk's end
    if (id === 'avih') {
      head(o, end, t('the main header', 'ana başlığın'), t('Main AVI header: timing and size for the whole file.', 'Ana AVI başlığı: tüm dosya için zamanlama ve boyut.'));
      const a = seq(rc, B, d, [
        ['usPerFrame', 4, 'hdr', t('Microseconds per frame', 'Kare başına mikrosaniye'), (x) => `${x} µs (${x ? (1e6 / Number(x)).toFixed(3) : 0} fps)`],
        ['maxBps', 4, 'hdr', t('Max bytes per second', 'Saniyede en çok byte')],
        ['gran', 4, 'hdr', t('Padding granularity', 'Dolgu birimi'), undefined, t('Data is padded to multiples of this.', 'Veri bunun katlarına doldurulur.')],
        ['flags', 4, 'hdr', t('Flags', 'Bayraklar'), (x) => `${hx(x)}${Number(x) & 0x10 ? ' HASINDEX' : ''}${Number(x) & 0x100 ? ' ISINTERLEAVED' : ''}`, t('0x10: an idx1 index exists; 0x100: audio and video are interleaved.', '0x10: idx1 dizini var; 0x100: ses ve video iç içe.')],
      ]);
      if (a.flags !== undefined)
        B.bits([
          { at: 4, name: 'AVIF_HASINDEX', desc: t('The file has an idx1 index.', 'Dosyada idx1 dizini var.') },
          { at: 5, name: 'AVIF_MUSTUSEINDEX', desc: t('Play chunks in index order, not file order.', 'Parçaları dosya sırasıyla değil dizin sırasıyla oynat.') },
          { at: 8, name: 'AVIF_ISINTERLEAVED', desc: t('Audio and video chunks are interleaved.', 'Ses ve video parçaları iç içe.') },
          { at: 11, name: 'AVIF_TRUSTCKTYPE', desc: t('Keyframe flags in the index can be trusted.', 'Dizindeki anahtar kare bayraklarına güvenilebilir.') },
          { at: 16, name: 'AVIF_WASCAPTUREFILE', desc: t('A file allocated for real-time capture.', 'Gerçek zamanlı yakalama için ayrılmış dosya.') },
          { at: 17, name: 'AVIF_COPYRIGHTED', desc: t('Contains copyrighted material.', 'Telifli içerik taşır.') },
        ]);
      seq(rc, B, a._end, [
        ['frames', 4, 'len', t('Total frames', 'Toplam kare'), undefined, t('Frames in the first RIFF form only; OpenDML keeps the real total in dmlh.', 'Yalnızca ilk RIFF formundaki kareler; OpenDML gerçek toplamı dmlh’de tutar.')],
        ['init', 4, 'hdr', t('Initial frames', 'Başlangıç kareleri')],
        ['streams', 4, 'len', t('Streams', 'Akışlar')],
        ['buf', 4, 'len', t('Suggested buffer size', 'Önerilen arabellek'), (x) => by(x)],
        ['w', 4, 'len', t('Width', 'Genişlik'), (x) => `${x} px`],
        ['h', 4, 'len', t('Height', 'Yükseklik'), (x) => `${x} px`],
        ['res', 16, 'dat', t('Reserved', 'Ayrılmış'), () => '0'],
      ]);
    } else if (id === 'strh') {
      head(o, end, t('the stream header', 'akış başlığının'));
      if (d + 4 <= dEnd) streamType = fcc(r, d);
      const h = seq(rc, B, d, [
        ['type', 4, 'sig', t('Stream type', 'Akış türü'), () => `${streamType} (${{ vids: t('video', 'video'), auds: t('audio', 'ses'), txts: t('text', 'metin'), mids: 'MIDI' }[streamType] ?? '?'})`],
        ['handler', 4, 'hdr', t('Handler', 'İşleyici'), (x) => (/^[\x20-\x7e]{4}$/.test(r.str(d + 4, 4)) ? r.str(d + 4, 4) : hx(x)), t('FourCC of the codec, such as MJPG, H264 or XVID; often 0 for audio.', 'MJPG, H264 ya da XVID gibi codec FourCC’si; ses için çoğu zaman 0.')],
        ['flags', 4, 'hdr', t('Flags', 'Bayraklar'), (x) => hx(x)],
      ]);
      if (h.flags !== undefined)
        B.bits([
          { at: 0, name: 'AVISF_DISABLED', desc: t('The stream should not be played by default.', 'Akış varsayılan olarak oynatılmamalı.') },
          { at: 16, name: 'AVISF_VIDEO_PALCHANGES', desc: t('The video palette changes during playback (xxpc chunks).', 'Video paleti oynatma sırasında değişir (xxpc parçaları).') },
        ]);
      seq(rc, B, h._end, [
        ['prio', 2, 'hdr', t('Priority', 'Öncelik')],
        ['lang', 2, 'hdr', t('Language', 'Dil')],
        ['init', 4, 'hdr', t('Initial frames', 'Başlangıç kareleri')],
        ['scale', 4, 'hdr', t('Scale', 'Ölçek'), undefined, t('Rate / scale is the stream’s units per second (frames per second for video).', 'Rate / scale akışın saniyedeki birim sayısıdır (video için saniyedeki kare).')],
        ['rate', 4, 'hdr', t('Rate', 'Oran')],
        ['start', 4, 'hdr', t('Start', 'Başlangıç')],
        ['length', 4, 'len', t('Length', 'Uzunluk'), undefined, t('In units of rate / scale.', 'rate / scale birimi cinsinden.')],
        ['buf', 4, 'len', t('Suggested buffer size', 'Önerilen arabellek'), (x) => by(x)],
        ['quality', 4, 'hdr', t('Quality', 'Kalite')],
        ['ss', 4, 'len', t('Sample size', 'Örnek boyutu'), undefined, t('0 when samples vary in size, as with video frames.', 'Video karelerindeki gibi örnek boyutu değişiyorsa 0.')],
        ['frame', 8, 'hdr', t('Frame rectangle', 'Kare dikdörtgeni'), () => [0, 2, 4, 6].map((i) => r.u16(d + 48 + i)).join(', ')],
      ]);
    } else if (id === 'strf' && streamType === 'vids') {
      head(o, end, t('the BITMAPINFOHEADER', 'BITMAPINFOHEADER’ın'), t('Video format: a BITMAPINFOHEADER.', 'Video biçimi: bir BITMAPINFOHEADER.'));
      const h = seq(rc, B, d, [
        ['size', 4, 'len', t('Header size', 'Başlık boyutu'), (x) => by(x)],
        ['w', 4, 'len', t('Width', 'Genişlik'), (x) => `${Number(x) | 0} px`],
        ['h', 4, 'len', t('Height', 'Yükseklik'), (x) => `${Number(x) | 0} px`, t('Negative means top-down rows.', 'Negatifse satırlar yukarıdan aşağıdır.')],
        ['planes', 2, 'hdr', t('Planes', 'Düzlemler')],
        ['bpp', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit')],
        ['comp', 4, 'sig', t('Compression', 'Sıkıştırma'), (x) => (Number(x) > 0xffff ? r.str(d + 16, 4) : String(x)), t('FourCC of the codec, or 0 for uncompressed RGB.', 'Codec FourCC’si; sıkıştırmasız RGB için 0.')],
        ['img', 4, 'len', t('Image size', 'Görüntü boyutu'), (x) => by(x)],
        ['xpm', 4, 'hdr', t('X pixels per metre', 'Metre başına X piksel')],
        ['ypm', 4, 'hdr', t('Y pixels per metre', 'Metre başına Y piksel')],
        ['used', 4, 'hdr', t('Colours used', 'Kullanılan renk')],
        ['imp', 4, 'hdr', t('Important colours', 'Önemli renk')],
      ]);
      if (h.imp !== undefined && h._end < dEnd) {
        const pal = !!h.bpp && h.bpp <= 8;
        B.add(h._end, dEnd - h._end, 'dat', pal ? t('Palette', 'Palet') : t('Codec data', 'Codec verisi'), by(dEnd - h._end), pal ? t('4 bytes per colour: blue, green, red, 0.', 'Renk başına 4 byte: mavi, yeşil, kırmızı, 0.') : t('Setup data for the codec, after the fixed header.', 'Sabit başlıktan sonra gelen, codec’e ait kurulum verisi.'));
      }
    } else if (id === 'strf' && streamType === 'auds') {
      head(o, end, t('the WAVEFORMATEX', 'WAVEFORMATEX’in'), t('Audio format: a WAVEFORMATEX.', 'Ses biçimi: bir WAVEFORMATEX.'));
      const h = seq(rc, B, d, [
        ['tag', 2, 'hdr', t('Format tag', 'Biçim etiketi'), (x) => `${hx(x)} (${{ 1: 'PCM', 3: 'IEEE float', 0x55: 'MP3', 0xff: 'AAC', 0x2000: 'AC-3', 0xfffe: 'extensible' }[Number(x)] ?? '?'})`],
        ['ch', 2, 'hdr', t('Channels', 'Kanallar')],
        ['rate', 4, 'hdr', t('Sample rate', 'Örnekleme hızı'), (x) => `${x} Hz`],
        ['bps', 4, 'hdr', t('Bytes per second', 'Saniyede byte')],
        ['align', 2, 'hdr', t('Block align', 'Blok hizası'), (x) => by(x)],
        ['bits', 2, 'hdr', t('Bits per sample', 'Örnek başına bit')],
        ['cb', 2, 'len', t('Extra size', 'Ek boyut'), (x) => by(x), t('Only in WAVEFORMATEX; the older 16-byte WAVEFORMAT stops before it.', 'Yalnızca WAVEFORMATEX’te bulunur; eski 16 byte’lık WAVEFORMAT bundan önce biter.')],
      ]);
      if (h.bits !== undefined && h._end < dEnd) B.add(h._end, dEnd - h._end, 'dat', t('Codec data', 'Codec verisi'), by(dEnd - h._end), t('Setup data for the codec; Extra size counts it.', 'Codec’e ait kurulum verisi; boyutunu Ek boyut alanı verir.'));
    } else if (id === 'idx1') {
      head(o, end, t('the index', 'dizinin'), t('Legacy index: 16 bytes per chunk in movi, used for seeking.', 'Eski dizin: movi’deki her parça için 16 byte; atlamak için kullanılır.'));
      let p = d;
      let k = 0;
      for (; p + 16 <= dEnd && k < MAX_CHUNKS; p += 16, k++) {
        const fl = r.u32(p + 4);
        B.add(p, 16, 'hdr', t('Index entry', 'Dizin girdisi'), `${fcc(r, p)} @ ${hx(r.u32(p + 8))}, ${by(r.u32(p + 12))}${fl & 0x10 ? ' KEYFRAME' : ''}`, k ? '' : t('Chunk id, flags (0x10 keyframe), offset from the movi list type, and size.', 'Parça kimliği, bayraklar (0x10 anahtar kare), movi liste türüne göre konum ve boyut.'));
      }
      if (p < dEnd) B.add(p, dEnd - p, 'dat', t('More index entries', 'Diğer dizin girdileri'), by(dEnd - p));
    } else if (id === 'JUNK') {
      head(o, end, t('padding', 'dolgunun'), t('Padding; writers reserve space here for OpenDML indexes or alignment.', 'Dolgu; yazıcılar burada OpenDML dizinleri ya da hizalama için yer ayırır.'));
      if (d < dEnd) B.add(d, dEnd - d, 'dat', t('Padding', 'Dolgu'), by(dEnd - d));
    } else {
      const kind = dataKind(t, id);
      const known: Record<string, string> = {
        strn: t('Stream name', 'Akış adı'), vprp: t('Video properties (OpenDML)', 'Video özellikleri (OpenDML)'), indx: t('OpenDML super index', 'OpenDML üst dizini'), dmlh: t('OpenDML header', 'OpenDML başlığı'), strd: t('Codec data', 'Codec verisi'),
        ISFT: t('Software', 'Yazılım'), INAM: t('Title', 'Başlık'), IART: t('Artist', 'Sanatçı'), ICMT: t('Comment', 'Yorum'), ICRD: t('Date', 'Tarih'),
      };
      if (kind) chunks++;
      head(o, end, kind ? t('frame data', 'kare verisinin') : t('the chunk', 'parçanın'), kind || known[id] || '');
      if (d < dEnd) {
        const text = id === 'strn' || id.startsWith('I');
        B.add(d, dEnd - d, text ? 'str' : 'dat', kind || known[id] || t('Chunk data', 'Parça verisi'), text ? r.str(d, dEnd - d).replace(/\0[\s\S]*$/, '') : by(dEnd - d));
      }
    }
    return pad(o, dEnd, end, n);
  };

  /** Skips the pad byte after an odd-sized chunk. */
  const pad = (o: number, dEnd: number, end: number, n: number) => {
    if (n & 1 && dEnd === o + 8 + n && dEnd < end) {
      B.add(dEnd, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), '0', t('Chunks are aligned to 2 bytes.', 'Parçalar 2 byte’a hizalanır.'));
      return dEnd + 1;
    }
    return dEnd;
  };

  let p = b.length >= 8 ? chunk(0, b.length, 0) : 0;
  // past the first form only AVIX forms follow (files over 1 GB); anything else is appended data
  while (p + 12 <= b.length && fcc(r, p) === 'RIFF' && fcc(r, p + 8) === 'AVIX') p = chunk(p, b.length, 0);
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p));
    B.trailing?.();
  }
  tour(b, B);
}

/** Chunks in a row the read-order tour names one by one before it sums up the rest. */
const TOUR_RUN = 2;
/** Streams the tour reads header by header and follows to their first chunk; the rest are summed up. */
const TOUR_STREAMS = 3;
/** Chunks of movi and entries of idx1 the tour counts before it stops. */
const TOUR_SCAN = 100_000;

/** A chunk header: `n` is the size it declares, `type` the list type of a LIST or RIFF. */
interface Ck { p: number; id: string; n: number; type: string }
/** The chunks of a list; `cut` when the walk stopped at TOUR_SCAN before the list's end. */
type Kids = Ck[] & { cut?: boolean };
/** What the tour keeps of a stream header for the movi chunks. */
interface Stream { type: string; length?: number; frame?: number; mjpg?: boolean }

/** Records how a player walks the file: hdrl and each stream list, past the padding to movi, idx1 when the header says there is one, then the chunks of movi. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  if (len < 12) return;
  const num = nums(t);
  /** “= x”, or “≈ x” when four digits do not hold it. */
  const eq = (x: number) => {
    const v = Number(x.toPrecision(4));
    const s = Number.isInteger(v) ? num(v) : t(String(v), String(v).replace('.', ','));
    return `${v === x ? '=' : '≈'} ${s}`;
  };
  const pl = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;
  const text = (s: string) => (/^[ -~]{4}$/.test(s) && s.trim() ? s : Array.from(s, (c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join(' '));
  const name = (c: Ck) => (c.id === 'LIST' && c.type.length === 4 ? `LIST ${text(c.type)}` : text(c.id));
  const end = (c: Ck) => Math.min(c.p + 8 + c.n, len);
  const kids = (p: number, z: number) => {
    const out: Kids = [];
    while (p + 8 <= z) {
      if (out.length >= TOUR_SCAN) { out.cut = true; break; }
      const id = r.str(p, 4);
      const n = r.u32(p + 4);
      out.push({ p, id, n, type: id === 'LIST' || id === 'RIFF' ? r.str(p + 8, 4) : '' });
      p += 8 + n + (n & 1);
    }
    return out;
  };
  /** Where a chunk ends: past its data and, when the size is odd, its pad byte. */
  const next = (c: Ck) => {
    const d = c.p + 8, e = d + c.n;
    if (e > len) return t(`${hx(d)} + ${num(c.n)} = ${hx(e)}, past the end of the file at ${hx(len)}`, `${hx(d)} + ${num(c.n)} = ${hx(e)}; dosya ise ${hx(len)} konumunda bitiyor`);
    return `${hx(d)} + ${num(c.n)}${c.n & 1 ? t(' + 1 pad byte', ' + 1 dolgu byte’ı') : ''} = ${hx(e + (c.n & 1))}`;
  };
  const what = (c: Ck) => (c.id === 'JUNK' ? t(' (padding)', ' (dolgu)') : c.id === 'LIST' && c.type === 'INFO' ? t(' (metadata)', ' (meta veri)') : '');
  /** Steps over chunks a player has no use for: the first `named` one by one, the rest in one step. */
  const skip = (cs: Ck[], named: number) => {
    for (const c of cs.slice(0, named)) B.step(c.p, 8, t(`Skip ${name(c)} at ${hx(c.p)}${what(c)}: it ends at ${next(c)}.`, `${hx(c.p)} konumundaki ${name(c)} parçasını${what(c)} atla; bitişi: ${next(c)}.`));
    const rest = cs.slice(named);
    if (!rest.length) return;
    const ids = [...new Set(rest.map(name))];
    const list = ids.slice(0, 3).join(', ') + (ids.length > 3 ? ', …' : '');
    const to = Math.min(end(rest.at(-1)!) + (rest.at(-1)!.n & 1), len);
    B.step(rest[0]!.p, 8, t(`Skip ${pl(rest.length, 'chunk', 'chunks')} (${list}) up to ${hx(to)}.`, `${hx(to)} konumuna kadar ${num(rest.length)} parçayı (${list}) atla.`));
  };

  const form = r.str(8, 4);
  B.step(0, 12, t(
    `Check the first 12 bytes: “RIFF”, a 4-byte size, then “${form}”. After them come chunks, each a 4-byte ID, a 4-byte little-endian size and that many bytes of data, plus a pad byte when the size is odd; a LIST chunk starts its data with a 4-byte list type and holds more chunks.`,
    `İlk 12 byte’ı denetle: “RIFF”, 4 byte’lık boyut, ardından “${form}”. Bunlardan sonra parçalar gelir; her parça 4 byte’lık kimlik, 4 byte’lık little-endian boyut, o kadar byte veri ve boyut tekse bir dolgu byte’ından oluşur. LIST parçasının verisi 4 byte’lık liste türüyle başlar ve içinde başka parçalar taşır.`,
  ) + (form === 'AVIX' ? t(' “AVIX” is an OpenDML extension form, which carries no header of its own: this file is a piece cut from a larger AVI.', ' “AVIX” kendi başlığı olmayan bir OpenDML uzantı formudur: bu dosya daha büyük bir AVI’den kesilmiş bir parça.') : ''));
  const riff = r.u32(4);
  const open = riff === 0 || riff === 0xffffffff;
  const off = riff + 8 - len;
  B.step(4, 4, !off
    ? t(`The RIFF size counts everything after itself: ${num(riff)} + 8 = ${num(len)} bytes, exactly the length of the file.`, `RIFF boyutu kendinden sonraki her şeyi sayar: ${num(riff)} + 8 = ${num(len)} byte, dosyanın tam uzunluğu.`)
    : t(
      `The RIFF size should be the file length minus 8, ${num(len - 8)}, but it is ${num(riff)}. ${open ? 'Programs that write a stream often leave such a placeholder; go by the chunks instead.' : off > 0 ? `The file is ${size(t, off)} shorter than the header says: it was cut short or the size is wrong.` : `The last ${size(t, -off)} of the file lie outside this RIFF form; the walk reads on past it.`}`,
      `RIFF boyutu dosya uzunluğunun 8 eksiği, yani ${num(len - 8)} olmalıydı, ama değeri ${num(riff)}. ${open ? 'Akışa yazan programlar çoğu zaman böyle bir yer tutucu bırakır; onun yerine parçalara bak.' : off > 0 ? `Dosya, başlığın söylediğinden ${size(t, off)} kısa: ya yarıda kesilmiş ya da boyut yanlış.` : `Dosyanın son ${num(-off)} byte’ı bu RIFF formunun dışında kalıyor; okuma onu da geçip sürer.`}`,
    ));

  const z = open || off > 0 ? len : 8 + riff;
  const top = kids(12, z);
  const scanned = num(TOUR_SCAN);
  const hdrl = top.find((c) => c.id === 'LIST' && c.type === 'hdrl');
  const movi = top.find((c) => c.id === 'LIST' && c.type === 'movi');
  const idx1 = top.find((c) => c.id === 'idx1');
  const streams: Stream[] = [];
  let hasIndex: boolean | undefined;

  if (hdrl) {
    const hz = end(hdrl);
    B.step(hdrl.p, 12, t(`LIST hdrl at ${hx(hdrl.p)}: the header list. It ends at ${next(hdrl)}.`, `${hx(hdrl.p)} konumunda LIST hdrl: başlık listesi. Bitişi: ${next(hdrl)}.`));
    const hk = kids(hdrl.p + 12, hz);
    const avih = hk.find((c) => c.id === 'avih');
    const strls = hk.filter((c) => c.id === 'LIST' && c.type === 'strl');
    const odml = hk.find((c) => c.id === 'LIST' && c.type === 'odml');
    if (avih && avih.n >= 56 && avih.p + 64 <= len) {
      const d = avih.p + 8;
      const us = r.u32(d), fl = r.u32(d + 12), frames = r.u32(d + 16), init = r.u32(d + 20), ns = r.u32(d + 24), w = r.u32(d + 32), h = r.u32(d + 36);
      hasIndex = !!(fl & 0x10);
      B.step(d, 4, t(`avih at ${hx(avih.p)}, ${size(t, avih.n)} of main header. It starts with ${num(us)} microseconds per frame, `, `${hx(avih.p)} konumunda avih: ${size(t, avih.n)} ana başlık. İlk alan kare başına ${num(us)} mikrosaniye: `)
        + (us ? t(`so ${num(1e6)} / ${num(us)} ${eq(1e6 / us)} frames per second.`, `saniyede ${num(1e6)} / ${num(us)} ${eq(1e6 / us)} kare.`) : t('so the frame rate is not here; each stream’s scale and rate give it.', 'kare hızı burada yok, onu her akışın ölçeği ve oranı verir.')));
      B.step(d + 12, 4, t(`Flags ${hx(fl)}: ${hasIndex ? 'HASINDEX is set, so an idx1 index should follow movi' : 'HASINDEX is not set, so expect no idx1 and read movi in order'}${fl & 0x20 ? '; MUSTUSEINDEX is set: play the chunks in index order, not file order' : ''}${fl & 0x100 ? '; ISINTERLEAVED: the streams’ chunks alternate' : ''}.`,
        `Bayraklar ${hx(fl)}: ${hasIndex ? 'HASINDEX ayarlı, yani movi’den sonra bir idx1 dizini gelmeli' : 'HASINDEX ayarlı değil; idx1 bekleme, movi’yi sırayla oku'}${fl & 0x20 ? '; MUSTUSEINDEX ayarlı: parçaları dosya sırasıyla değil dizin sırasıyla oynat' : ''}${fl & 0x100 ? '; ISINTERLEAVED: akışların parçaları iç içe dizilir' : ''}.`));
      B.step(d + 16, 12, t(`Total frames ${num(frames)}, initial frames ${num(init)}, streams ${num(ns)}: expect ${pl(ns, 'strl list', 'strl lists')} after avih${hk.cut ? `; the first ${scanned} chunks of hdrl hold ${num(strls.length)}` : strls.length !== ns ? `, but hdrl holds ${num(strls.length)}` : ''}.`,
        `Toplam kare ${num(frames)}, başlangıç kareleri ${num(init)}, akış ${num(ns)}: avih’ten sonra ${num(ns)} strl listesi beklenir${hk.cut ? `; hdrl’nin ilk ${scanned} parçasında ${num(strls.length)} tane var` : strls.length !== ns ? `, ama hdrl’de ${num(strls.length)} tane var` : ''}.`));
      B.step(d + 32, 8, t(`Frame size: ${num(w)} × ${num(h)} pixels.`, `Kare boyutu: ${num(w)} × ${num(h)} piksel.`));
    } else B.step(avih?.p ?? hdrl.p, avih ? 8 : 12, !avih && hk.cut
      ? t(`The first ${scanned} chunks of hdrl hold no avih: there is no frame rate, flag or stream count from the main header.`, `hdrl’nin ilk ${scanned} parçasında avih yok: ana başlıktan kare hızı, bayrak ya da akış sayısı alınamaz.`)
      : t('hdrl has no complete avih, which needs 56 bytes: there is no frame rate, flag or stream count from the main header.', 'hdrl’de tam bir avih yok (56 byte gerekir): ana başlıktan kare hızı, bayrak ya da akış sayısı alınamaz.'));

    for (const [k, s] of strls.slice(0, TOUR_STREAMS).entries()) streams.push(stream(k, s));
    if (strls.length > TOUR_STREAMS) {
      const o = strls[TOUR_STREAMS]!;
      B.step(o.p, 12, t(`Read ${pl(strls.length - TOUR_STREAMS, 'more stream list', 'more stream lists')} the same way, from ${hx(o.p)}.`, `Diğer ${num(strls.length - TOUR_STREAMS)} akış listesini ${hx(o.p)} konumundan itibaren aynı biçimde oku.`));
    }
    if (odml) {
      const dm = kids(odml.p + 12, end(odml)).find((c) => c.id === 'dmlh');
      if (dm && dm.n >= 4 && dm.p + 12 <= len) B.step(dm.p + 8, 4, t(`LIST odml at ${hx(odml.p)}: its dmlh gives the total frame count over all RIFF forms, ${num(r.u32(dm.p + 8))}; avih counts only the first form.`, `${hx(odml.p)} konumunda LIST odml: içindeki dmlh tüm RIFF formlarındaki toplam kare sayısını verir: ${num(r.u32(dm.p + 8))}; avih yalnızca ilk formu sayar.`));
      else B.step(odml.p, 12, t(`LIST odml at ${hx(odml.p)} has no complete dmlh: the OpenDML frame count is missing.`, `${hx(odml.p)} konumundaki LIST odml’de tam bir dmlh yok: OpenDML kare sayısı eksik.`));
    }
    const rest = hk.filter((c) => c !== avih && c !== odml && !strls.includes(c));
    skip(rest, rest.length === 1 ? 1 : 0);
  } else B.step(0, 12, t(`There is no LIST hdrl${top.cut ? ` among the first ${scanned} chunks` : ''}: without the header there is no stream type or format to decode with.`, `${top.cut ? `İlk ${scanned} parça arasında ` : ''}LIST hdrl yok: başlık olmadan çözmek için ne akış türü ne de biçim var.`));

  /** One stream list: strh for the type and timing, strf for the format. */
  function stream(k: number, s: Ck): Stream {
    const sk = kids(s.p + 12, end(s));
    const strh = sk.find((c) => c.id === 'strh');
    const strf = sk.find((c) => c.id === 'strf');
    const ids = sk.slice(0, 8).map(name).join(', ') + (sk.length > 8 ? ', …' : '');
    const head = t(`LIST strl at ${hx(s.p)}: stream ${k}. ${ids ? `It holds ${ids}.` : 'It holds no chunks.'}`, `${hx(s.p)} konumunda LIST strl: ${k}. akış. ${ids ? `İçinde ${ids} var.` : 'İçinde hiç parça yok.'}`);
    const d = (strh?.p ?? 0) + 8;
    if (!strh || strh.n < 8 || d + 8 > len) {
      B.step(s.p, 12, head + (!strh && sk.cut ? t(` Its first ${scanned} chunks hold no strh, so the stream type is unknown.`, ` İlk ${scanned} parçasında strh yok; akış türü bilinmiyor.`) : t(' It has no complete strh, so the stream type is unknown.', ' Tam bir strh yok; akış türü bilinmiyor.')));
      return { type: '' };
    }
    B.step(s.p, 12, head + (strf ? '' : sk.cut ? t(` Its first ${scanned} chunks hold no strf, so the stream format is unknown.`, ` İlk ${scanned} parçasında strf yok; akış biçimi bilinmiyor.`) : t(' There is no strf, so the stream format is unknown.', ' strf yok; akış biçimi bilinmiyor.')));
    const type = r.str(d, 4);
    const hand = /^[ -~]{4}$/.test(r.str(d + 4, 4)) ? r.str(d + 4, 4) : hx(r.u32(d + 4));
    const kind = { vids: t('video', 'video'), auds: t('audio', 'ses'), txts: t('text', 'metin'), mids: 'MIDI' }[type] ?? '?';
    const st: Stream = { type, mjpg: hand === 'MJPG' };
    B.step(d, 8, t(`strh: type ${text(type)} (${kind}), handler ${hand}.`, `strh: tür ${text(type)} (${kind}), işleyici ${hand}.`));
    if (strh.n >= 36 && d + 36 <= len) {
      const scale = r.u32(d + 20), rate = r.u32(d + 24), start = r.u32(d + 28), length = r.u32(d + 32);
      st.length = length;
      const unit = type === 'vids' ? t('frames', 'kare') : t('units', 'birim');
      B.step(d + 20, 16, scale && rate
        ? t(`Scale ${num(scale)}, rate ${num(rate)}: ${num(rate)} / ${num(scale)} ${eq(rate / scale)} ${unit} per second. Length ${num(length)} ${unit}: ${num(length)} × ${num(scale)} / ${num(rate)} ${eq((length * scale) / rate)} s.`,
          `Ölçek ${num(scale)}, oran ${num(rate)}: saniyede ${num(rate)} / ${num(scale)} ${eq(rate / scale)} ${unit}. Uzunluk ${num(length)} ${unit}: ${num(length)} × ${num(scale)} / ${num(rate)} ${eq((length * scale) / rate)} saniye.`)
          + (start ? t(` Start ${num(start)}: the stream begins that many ${unit} late.`, ` Başlangıç ${num(start)}: akış o kadar ${unit} geç başlar.`) : '')
        : t(`Scale ${num(scale)}, rate ${num(rate)}: with a 0 there is no rate, so the stream has no timing. Length ${num(length)}.`, `Ölçek ${num(scale)}, oran ${num(rate)}: biri 0 olduğundan oran yok, akışın zamanlaması da yok. Uzunluk ${num(length)}.`));
    } else B.step(strh.p, 8, t('strh is cut short before scale, rate and length.', 'strh ölçek, oran ve uzunluktan önce kesiliyor.'));
    if (!strf) return st;
    const f = strf.p + 8;
    const have = Math.max(0, Math.min(strf.n, len - f));
    if (type === 'vids' && have >= 20) {
      const w = r.u32(f + 4) | 0, h = r.u32(f + 8) | 0, planes = r.u16(f + 12), bpp = r.u16(f + 14), comp = r.u32(f + 16);
      const cs = comp > 0xffff ? text(r.str(f + 16, 4)) : ({ 0: t('0 (uncompressed RGB)', '0 (sıkıştırmasız RGB)'), 1: '1 (RLE8)', 2: '2 (RLE4)', 3: '3 (BITFIELDS)' }[comp] ?? num(comp));
      if (cs === 'MJPG') st.mjpg = true;
      let raw = '';
      if (comp === 0 && w > 0 && bpp) {
        const row = stride(w, bpp), H = Math.abs(h);
        st.frame = row * H;
        raw = t(` An uncompressed row takes ⌊(${num(w)} × ${num(bpp)} + 31) / 32⌋ × 4 = ${num(row)} bytes, so a frame is ${num(row)} × ${num(H)} = ${num(st.frame)} bytes.`, ` Sıkıştırmasız bir satır ⌊(${num(w)} × ${num(bpp)} + 31) / 32⌋ × 4 = ${num(row)} byte tutar; bir kare ${num(row)} × ${num(H)} = ${num(st.frame)} byte’tır.`);
      }
      B.step(f + 4, 16, t(`strf is a BITMAPINFOHEADER: ${num(w)} × ${num(h)} pixels, ${num(planes)} plane${planes === 1 ? '' : 's'}, ${num(bpp)} bits per pixel, compression ${cs}.`, `strf bir BITMAPINFOHEADER: ${num(w)} × ${num(h)} piksel, ${num(planes)} düzlem, piksel başına ${num(bpp)} bit, sıkıştırma ${cs}.`)
        + (h < 0 ? t(' The negative height means rows run top down.', ' Negatif yükseklik satırların yukarıdan aşağı dizildiği anlamına gelir.') : '') + raw);
    } else if (type === 'auds' && have >= 16) {
      const tag = r.u16(f), ch = r.u16(f + 2), sr = r.u32(f + 4), bps = r.u32(f + 8), al = r.u16(f + 12), bits = r.u16(f + 14);
      const tn = { 1: 'PCM', 3: 'IEEE float', 0x55: 'MP3', 0xff: 'AAC', 0x2000: 'AC-3', 0xfffe: 'extensible' }[tag] ?? '?';
      const wf = strf.n >= 18 ? 'WAVEFORMATEX' : t('16-byte WAVEFORMAT', '16 byte’lık WAVEFORMAT');
      B.step(f, 16, t(`strf is a ${wf}: format tag ${hx(tag)} (${tn}), ${num(ch)} channel${ch === 1 ? '' : 's'}, ${num(sr)} Hz, ${num(bits)} bits per sample, ${size(t, al)} per block, ${num(bps)} bytes per second.`,
        `strf bir ${wf}: biçim etiketi ${hx(tag)} (${tn}), ${num(ch)} kanal, ${num(sr)} Hz, örnek başına ${num(bits)} bit, blok başına ${size(t, al)}, saniyede ${num(bps)} byte.`));
    } else if (type === 'vids' || type === 'auds') B.step(strf.p, 8, t(`strf at ${hx(strf.p)} holds only ${size(t, have)} of the ${type === 'vids' ? 20 : 16} this tour reads.`, `${hx(strf.p)} konumundaki strf, bu okumanın baktığı ${type === 'vids' ? 20 : 16} byte’ın yalnızca ${num(have)} tanesini taşıyor.`));
    else B.step(strf.p, 8, t(`strf at ${hx(strf.p)}, ${size(t, strf.n)}: the format of a ${text(type)} stream, which this tour does not read.`, `${hx(strf.p)} konumunda strf, ${size(t, strf.n)}: bir ${text(type)} akışının biçimi; bu okuma onu çözmez.`));
    return st;
  }

  const pre = top.filter((c) => c !== hdrl && c !== idx1 && (!movi || c.p < movi.p));
  skip(pre, pre.length <= TOUR_RUN + 1 ? pre.length : TOUR_RUN);

  // past the first form only AVIX forms follow (files over 1 GB)
  let p = Math.min(8 + riff, len) + (riff & 1);
  const avix: Ck[] = [];
  while (!open && off < 0 && p + 12 <= len && avix.length < 64 && r.str(p, 4) === 'RIFF' && r.str(p + 8, 4) === 'AVIX') {
    const n = r.u32(p + 4);
    avix.push({ p, id: 'RIFF', n, type: 'AVIX' });
    p += 8 + n + (n & 1);
  }

  // walk movi once: the first chunk of each stream, the last chunk, and a count per chunk ID
  const firsts: Ck[] = [];
  const per = new Map<string, number>();
  let last: Ck | undefined;
  let count = 0;
  let recs = 0;
  let stopped = false;
  const base = (movi?.p ?? 0) + 8;
  if (movi) {
    const mz = end(movi);
    let p = movi.p + 12;
    for (; p + 8 <= mz; ) {
      if (count + recs >= TOUR_SCAN) { stopped = true; break; }
      const id = r.str(p, 4);
      const n = r.u32(p + 4);
      // a LIST rec groups chunks: read on inside it
      if (id === 'LIST') { recs++; p += 12; continue; }
      last = { p, id, n, type: '' };
      count++;
      if (per.has(id) || per.size < 16) per.set(id, (per.get(id) ?? 0) + 1);
      if (/^\d\d/.test(id) && firsts.length < TOUR_STREAMS && !firsts.some((c) => c.id.slice(0, 2) === id.slice(0, 2))) firsts.push(last);
      p += 8 + n + (n & 1);
    }
    B.step(movi.p, 12, t(`LIST movi at ${hx(movi.p)}: the data. It ends at ${next(movi)}. A chunk ID inside is a 2-digit stream number and a type: dc compressed video, db uncompressed video, wb audio.`, `${hx(movi.p)} konumunda LIST movi: veri. Bitişi: ${next(movi)}. İçindeki parça kimliği 2 basamaklı akış numarası ve türden oluşur: dc sıkıştırılmış video, db sıkıştırılmamış video, wb ses.`)
      + (hasIndex && idx1 ? t(` HASINDEX is set: read idx1 at ${hx(idx1.p)} first; it lists every chunk with its offset and keyframe flag.`, ` HASINDEX ayarlı: önce ${hx(idx1.p)} konumundaki idx1’i oku; her parçayı konumu ve anahtar kare bayrağıyla listeler.`)
        : hasIndex ? (top.cut ? t(` HASINDEX is set, but the first ${scanned} chunks hold no idx1: read the chunks in order.`, ` HASINDEX ayarlı, ama ilk ${scanned} parça arasında idx1 yok: parçaları sırayla oku.`) : t(' HASINDEX is set, but the file has no idx1: read the chunks in order.', ' HASINDEX ayarlı, ama dosyada idx1 yok: parçaları sırayla oku.')) : ''));
  } else B.step(0, 12, top.cut
    ? t(`There is no LIST movi among the first ${scanned} chunks, and this tour reads no further.`, `İlk ${scanned} parça arasında LIST movi yok; bu okuma daha ileri gitmez.`)
    : t('There is no LIST movi: the file holds no audio or video data.', 'LIST movi yok: dosyada ses ya da video verisi yok.'));

  const index = () => {
    if (!idx1) return;
    const d = idx1.p + 8;
    const have = Math.max(0, Math.min(idx1.n, len - d));
    const e = Math.floor(have / 16);
    const rem = idx1.n % 16;
    B.step(idx1.p, 8, t(`idx1 at ${hx(idx1.p)}: ${num(idx1.n)} / 16 = ${pl(Math.floor(idx1.n / 16), 'entry', 'entries')}${rem ? ` and ${size(t, rem)} left over` : ''}.`, `${hx(idx1.p)} konumunda idx1: ${num(idx1.n)} / 16 = ${num(Math.floor(idx1.n / 16))} girdi${rem ? `, artan ${size(t, rem)}` : ''}.`)
      + (have < idx1.n ? t(` The file ends after ${pl(e, 'complete entry', 'complete entries')}.`, ` Dosya ${num(e)} tam girdiden sonra bitiyor.`) : '')
      + (hasIndex === false ? t(' HASINDEX is not set, but the index is here.', ' HASINDEX ayarlı değil, ama dizin burada.') : ''));
    if (!e) return;
    const ent = (q: number) => ({ id: r.str(q, 4), fl: r.u32(q + 4), off: r.u32(q + 8), n: r.u32(q + 12) });
    const x = ent(d);
    const holds = (o: number) => o + 4 <= len && r.str(o, 4) === x.id;
    const rel = movi && holds(base + x.off);
    const abs = !rel && holds(x.off);
    const from = rel ? base : abs ? 0 : undefined;
    B.step(d, 16, t(`First entry: ${text(x.id)}, flags ${hx(x.fl)}${x.fl & 0x10 ? ' (KEYFRAME)' : ''}, offset ${hx(x.off)}, size ${num(x.n)}. Check where it points: `, `İlk girdi: ${text(x.id)}, bayraklar ${hx(x.fl)}${x.fl & 0x10 ? ' (KEYFRAME)' : ''}, konum ${hx(x.off)}, boyut ${num(x.n)}. Nereyi gösterdiğine bak: `)
      + (rel ? t(`counted from movi’s list type at ${hx(base)}, ${hx(base)} + ${hx(x.off)} = ${hx(base + x.off)} holds ${text(x.id)}, so every offset here is relative to movi.`, `movi’nin ${hx(base)} konumundaki liste türünden sayınca ${hx(base)} + ${hx(x.off)} = ${hx(base + x.off)} konumunda ${text(x.id)} var; buradaki her konum movi’ye göredir.`)
        : abs ? t(`${hx(x.off)} from the start of the file holds ${text(x.id)}, so every offset here counts from the file start.`, `dosyanın başından ${hx(x.off)} konumunda ${text(x.id)} var; buradaki her konum dosya başından sayılır.`)
        : movi ? t(`neither ${hx(base)} + ${hx(x.off)} nor ${hx(x.off)} holds ${text(x.id)}, so the index does not match the data; read movi in order.`, `ne ${hx(base)} + ${hx(x.off)} ne de ${hx(x.off)} konumunda ${text(x.id)} var; dizin veriyle uyuşmuyor, movi’yi sırayla oku.`)
        : t(`${hx(x.off)} does not hold ${text(x.id)}, and there is no movi to count from.`, `${hx(x.off)} konumunda ${text(x.id)} yok, sayılacak bir movi de yok.`)));
    if (e < 2) return;
    let keys = 0;
    const seen = Math.min(e, TOUR_SCAN);
    for (let i = 0; i < seen; i++) if (r.u32(d + i * 16 + 4) & 0x10) keys++;
    const y = ent(d + (e - 1) * 16);
    const at = from === undefined ? t(`offset ${hx(y.off)}`, `${hx(y.off)} konumunu gösteren`) : t(hx(from + y.off), `${hx(from + y.off)} konumunda`);
    const lastOne = last && !stopped && from !== undefined && from + y.off === last.p;
    const cut = have < idx1.n;
    const of = seen < e ? t(`the first ${num(seen)}`, `İlk ${num(seen)}`) : num(e);
    B.step(d + (e - 1) * 16, 16, t(`Entry ${num(e)}, the last${cut ? ' complete one' : ''}: ${text(y.id)} at ${at}, size ${num(y.n)}${lastOne ? ', the last chunk in movi' : ''}. `, `${num(e)}. ve son${cut ? ' tam' : ''} girdi: ${at} ${text(y.id)}, boyut ${num(y.n)}${lastOne ? '; movi’nin son parçası' : ''}. `)
      + (keys ? t(`${num(keys)} of ${of} entries carry the KEYFRAME flag 0x10; a seek must start at one of those.`, `${of} girdinin ${num(keys)} tanesi KEYFRAME bayrağını (0x10) taşıyor; atlama bunlardan birinden başlamalı.`)
        : t(`None of ${of} entries carries the KEYFRAME flag 0x10, so the index marks no point to seek to.`, `${of} girdinin hiçbiri KEYFRAME bayrağını (0x10) taşımıyor; dizin atlanacak bir nokta göstermiyor.`)));
  };
  if (hasIndex) index();

  /** What a stream's first chunk shows against its header: the raw frame size, or the JPEG start of an MJPG frame. */
  const note = (c: Ck) => {
    const s = streams[+streamNo(c.id)];
    const d = c.p + 8;
    if (s?.frame !== undefined && /d[bc]$/.test(c.id)) return c.n === s.frame ? t(' That is the frame size the BITMAPINFOHEADER gives.', ' BITMAPINFOHEADER’ın verdiği kare boyutu da bu.') : t(` The BITMAPINFOHEADER gives ${num(s.frame)}.`, ` BITMAPINFOHEADER ${num(s.frame)} veriyor.`);
    if (s?.mjpg && c.n >= 2 && d + 2 <= len) return b[d] === 0xff && b[d + 1] === 0xd8 ? t(' It starts with FF D8, the start of a JPEG image.', ' FF D8 ile, yani bir JPEG görüntüsünün başlangıcıyla başlıyor.') : t(' It does not start with FF D8, the start of a JPEG image.', ' Bir JPEG görüntüsünün başlangıcı olan FF D8 ile başlamıyor.');
    return '';
  };
  for (const c of count > 1 ? firsts : []) {
    const k = streamNo(c.id);
    // dc means compressed, but writers also store raw frames as dc
    const kind = (/dc$/.test(c.id) && streams[+k]?.frame !== undefined ? t(`Stream ${k} video frame`, `${k}. akış video karesi`) : dataKind(t, c.id)) || t(`Stream ${k} chunk`, `${k}. akış parçası`);
    B.step(c.p, 8, t(`The first ${text(c.id)} is at ${hx(c.p)}. ${kind}, ${size(t, c.n)} of data; it ends at ${next(c)}.`, `İlk ${text(c.id)} ${hx(c.p)} konumunda. ${kind}, ${size(t, c.n)} veri; bitişi: ${next(c)}.`) + note(c));
  }

  if (movi && last) {
    const counted = [...per].map(([id, k]) => `${num(k)} × ${text(id)}`).join(', ') + (recs ? t(`, plus ${num(recs)} × LIST`, `; ayrıca ${num(recs)} × LIST`) : '');
    const other = count - [...per.values()].reduce((a, x) => a + x, 0);
    const done = last.p + 8 + last.n + (last.n & 1) === end(movi);
    // strh length may count the frames of the AVIX forms too, which this walk does not reach
    const frames = stopped || other || avix.length ? [] : streams.flatMap((s, k) => {
      if (s.type !== 'vids' || s.length === undefined) return [];
      const n = [...per].filter(([id]) => id.startsWith(String(k).padStart(2, '0')) && /d[bc]$/.test(id)).reduce((a, [, x]) => a + x, 0);
      return [n === s.length ? t(` Stream ${k} has ${pl(n, 'frame', 'frames')}, as its strh length says.`, ` ${k}. akışta strh uzunluğunun dediği gibi ${num(n)} kare var.`) : t(` Stream ${k} has ${pl(n, 'frame', 'frames')}, but its strh length says ${num(s.length)}.`, ` ${k}. akışta ${num(n)} kare var, ama strh uzunluğu ${num(s.length)} diyor.`)];
    }).join('');
    const part = movi.p + 8 + movi.n <= len;
    B.step(last.p, 8, stopped
      ? t(`Chunk ${num(count)} in movi: ${text(last.id)} at ${hx(last.p)}, ${size(t, last.n)}. This tour stops counting here, with ${counted}${other ? `, and ${num(other)} more` : ''}; the rest of movi runs on to ${hx(end(movi))}.`,
        `movi’nin ${num(count)}. parçası: ${hx(last.p)} konumunda ${text(last.id)}, ${size(t, last.n)}. Bu okuma saymayı burada bırakır; o ana kadar ${counted}${other ? ` ve ${num(other)} tane daha` : ''} var. movi’nin geri kalanı ${hx(end(movi))} konumuna kadar sürer.`)
      : t(`${count + recs > 1 ? 'The last' : 'The only'} chunk in movi: ${text(last.id)} at ${hx(last.p)}, ${size(t, last.n)}; it ends at ${next(last)}${done ? ', the end of movi' : ''}. ${part ? 'movi' : 'The part of movi in the file'} holds ${pl(count, 'chunk', 'chunks')}: ${counted}${other ? `, and ${num(other)} more` : ''}.`,
        `movi’nin ${count + recs > 1 ? 'son' : 'tek'} parçası: ${hx(last.p)} konumunda ${text(last.id)}, ${size(t, last.n)}; bitişi: ${next(last)}${done ? ', movi’nin sonu' : ''}. ${part ? 'movi’de' : 'movi’nin dosyadaki kısmında'} ${num(count)} parça var: ${counted}${other ? ` ve ${num(other)} tane daha` : ''}.`)
        + (count === 1 ? note(last) : '') + frames);
  } else if (movi) B.step(movi.p, 12, recs
    ? t(`${stopped ? `The first ${num(recs)} chunks of movi are` : `movi holds only ${num(recs)} ×`} LIST headers with no data chunk: there is nothing to play${stopped ? ' so far, and this tour stops counting there' : ''}.`, stopped ? `movi’nin ilk ${num(recs)} parçası veri parçası içermeyen LIST başlıkları: buraya kadar oynatılacak bir şey yok ve bu okuma saymayı orada bırakır.` : `movi’de yalnızca ${num(recs)} × LIST başlığı var, veri parçası yok: oynatılacak bir şey yok.`)
    : t('movi holds no chunks: there is nothing to play.', 'movi’de hiç parça yok: oynatılacak bir şey yok.'));

  if (!hasIndex) index();
  const post = top.filter((c) => movi && c.p > movi.p && c !== idx1);
  skip(post, post.length === 1 ? 1 : 0);

  for (const c of avix.slice(0, TOUR_RUN)) {
    const has = kids(c.p + 12, end(c)).some((k) => k.id === 'LIST' && k.type === 'movi');
    B.step(c.p, 12, t(`RIFF AVIX at ${hx(c.p)}: an OpenDML extension form. It ends at ${next(c)}. `, `${hx(c.p)} konumunda RIFF AVIX: bir OpenDML uzantı formu. Bitişi: ${next(c)}. `)
      + (has ? t('Its movi carries more chunks of the same streams; idx1 does not list them, the OpenDML indx index does.', 'İçindeki movi aynı akışların başka parçalarını taşır; bunları idx1 değil, OpenDML indx dizini listeler.') : t('It holds no LIST movi.', 'İçinde LIST movi yok.')));
  }
  if (avix.length > TOUR_RUN) B.step(avix[TOUR_RUN]!.p, 12, t(`Read ${pl(avix.length - TOUR_RUN, 'more AVIX form', 'more AVIX forms')} the same way.`, `Diğer ${num(avix.length - TOUR_RUN)} AVIX formunu aynı biçimde oku.`));
  if (!open && off < 0 && p < len) B.step(p, len - p, t(`The last ${size(t, len - p)}, from ${hx(p)}, are outside every RIFF form: not part of the AVI.`, `${hx(p)} konumundan başlayan son ${size(t, len - p)} hiçbir RIFF formunun içinde değil: AVI’nin parçası değil.`));
}
