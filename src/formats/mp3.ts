import { H2, at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { size } from '../core/model';
import { nums } from './bmp';

const MAX_TAG_FRAMES = 2000;
/** MPEG frames mapped one by one; later frames are counted and shown as one field. */
const MAX_FRAMES = 5000;
const TEXT_PEEK = 400;

const KBPS = [
  [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], // MPEG-1 Layer I
  [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], // MPEG-1 Layer II
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // MPEG-1 Layer III
  [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], // MPEG-2/2.5 Layer I
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], // MPEG-2/2.5 Layer II and III
];
const RATES = [44100, 48000, 32000];

interface Frame {
  /** 1, 2 or 2.5 */
  ver: number;
  layer: number;
  crc: boolean;
  kbps: number;
  hz: number;
  pad: number;
  mode: number;
  len: number;
  side: number;
}

/** Decodes the 4-byte header at p; null when it is not a valid MPEG audio frame header. */
function frameAt(b: Uint8Array, p: number): Frame | null {
  if (p + 4 > b.length || b[p] !== 0xff || (b[p + 1]! & 0xe0) !== 0xe0) return null;
  const v = (b[p + 1]! >> 3) & 3;
  const l = (b[p + 1]! >> 1) & 3;
  const bi = b[p + 2]! >> 4;
  const si = (b[p + 2]! >> 2) & 3;
  // shortcut: free-format bitrate (index 0) is rejected, upgrade if such files show up
  if (v === 1 || l === 0 || bi === 0 || bi === 15 || si === 3) return null;
  const ver = v === 3 ? 1 : v === 2 ? 2 : 2.5;
  const layer = 4 - l;
  const kbps = KBPS[ver === 1 ? layer - 1 : layer === 1 ? 3 : 4]![bi]!;
  const hz = RATES[si]! / (ver === 1 ? 1 : ver === 2 ? 2 : 4);
  const pad = (b[p + 2]! >> 1) & 1;
  const mode = b[p + 3]! >> 6;
  const len = layer === 1 ? (Math.floor((12000 * kbps) / hz) + pad) * 4 : Math.floor(((layer === 3 && ver !== 1 ? 72000 : 144000) * kbps) / hz) + pad;
  const side = layer !== 3 ? 0 : ver === 1 ? (mode === 3 ? 17 : 32) : mode === 3 ? 9 : 17;
  return { ver, layer, crc: !(b[p + 1]! & 1), kbps, hz, pad, mode, len, side };
}

const syncsafe = (b: Uint8Array, o: number) => (b[o]! << 21) | (b[o + 1]! << 14) | (b[o + 2]! << 7) | b[o + 3]!;

/** CRC-16 (0x8005, init 0xFFFF) of header bytes 2–3 and the Layer III side information. */
function mpegCrc(b: Uint8Array, p: number, side: number) {
  let c = 0xffff;
  const step = (x: number) => {
    for (let k = 7; k >= 0; k--) {
      const bit = ((c >> 15) ^ (x >> k)) & 1;
      c = (c << 1) & 0xffff;
      if (bit) c ^= 0x8005;
    }
  };
  step(b[p + 2]!);
  step(b[p + 3]!);
  for (let i = p + 6; i < p + 6 + side; i++) step(b[i]!);
  return c;
}

const frameDesc = (t: T): Record<string, string> => ({
  TIT2: t('Title', 'Başlık'),
  TPE1: t('Artist', 'Sanatçı'),
  TPE2: t('Album artist', 'Albüm sanatçısı'),
  TALB: t('Album', 'Albüm'),
  TYER: t('Year', 'Yıl'),
  TDRC: t('Recording time', 'Kayıt zamanı'),
  TRCK: t('Track number', 'Parça numarası'),
  TPOS: t('Disc number', 'Disk numarası'),
  TCON: t('Genre', 'Tür'),
  TCOM: t('Composer', 'Besteci'),
  TENC: t('Encoded by', 'Kodlayan'),
  TSSE: t('Encoder settings', 'Kodlayıcı ayarları'),
  TLEN: t('Length (ms)', 'Uzunluk (ms)'),
  TXXX: t('User-defined text', 'Kullanıcı tanımlı metin'),
  COMM: t('Comment', 'Yorum'),
  USLT: t('Lyrics', 'Şarkı sözü'),
  APIC: t('Attached picture', 'Ekli resim'),
  PRIV: t('Private data', 'Özel veri'),
  GEOB: t('Encapsulated object', 'Gömülü nesne'),
  TT2: t('Title', 'Başlık'),
  TP1: t('Artist', 'Sanatçı'),
  TAL: t('Album', 'Albüm'),
  PIC: t('Attached picture', 'Ekli resim'),
  COM: t('Comment', 'Yorum'),
});

export function mp3(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const FD = frameDesc(t);
  const ok = (v: boolean) => (v ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR'));
  const encName = (e: number) => ['0 · Latin-1', t('1 · UTF-16 with BOM', '1 · BOM’lu UTF-16'), '2 · UTF-16BE', '3 · UTF-8'][e] ?? t(`${e} · invalid`, `${e} · geçersiz`);
  const decode = (o: number, n: number, enc: number) => {
    n = Math.max(0, Math.min(n, TEXT_PEEK, b.length - o));
    let s = '';
    if (enc === 1 || enc === 2) {
      let be = enc === 2;
      if (enc === 1 && n >= 2 && b[o] === 0xff && b[o + 1] === 0xfe) (be = false), (o += 2), (n -= 2);
      else if (enc === 1 && n >= 2 && b[o] === 0xfe && b[o + 1] === 0xff) (be = true), (o += 2), (n -= 2);
      for (let i = o; i + 1 < o + n; i += 2) s += String.fromCharCode(be ? (b[i]! << 8) | b[i + 1]! : b[i]! | (b[i + 1]! << 8));
    } else s = enc === 3 ? r.utf(o, n) : r.str(o, n);
    return s.replace(/^\0+|\0+$/g, '').replace(/\0/g, ' · ');
  };
  /** End of a terminated string (index of its terminator) in [o, z), or z. */
  const term = (o: number, z: number, enc: number) => {
    if (enc === 1 || enc === 2) {
      for (let i = o; i + 1 < z; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i;
      return z;
    }
    const i = b.indexOf(0, o);
    return i < 0 || i >= z ? z : i;
  };

  // ISO/IEC 11172-3 §2.4.1.3 frame header, read as big-endian integers
  const SYNC_BITS = [
    { at: 5, w: 11, name: t('Frame sync', 'Çerçeve eşlemesi'), desc: t('All 11 bits set.', '11 bitin hepsi 1.') },
    { at: 3, w: 2, name: t('Version', 'Sürüm'), vals: { 0: 'MPEG-2.5', 1: t('reserved', 'ayrılmış'), 2: 'MPEG-2', 3: 'MPEG-1' } },
    { at: 1, w: 2, name: t('Layer', 'Katman'), vals: { 0: t('reserved', 'ayrılmış'), 1: 'III', 2: 'II', 3: 'I' } },
    { at: 0, name: t('Protection bit', 'Koruma biti'), desc: t('0: a 16-bit CRC follows the header; 1: no CRC.', '0: başlıktan sonra 16 bitlik CRC gelir; 1: CRC yok.') },
  ];
  const RATE_BITS = [
    { at: 4, w: 4, name: t('Bitrate index', 'Bit hızı indeksi'), desc: t('Row of the bitrate table for this version and layer; 0 free format, 15 invalid.', 'Bu sürüm ve katman için bit hızı tablosundaki satır; 0 serbest biçim, 15 geçersiz.') },
    { at: 2, w: 2, name: t('Sample rate index', 'Örnekleme hızı indeksi'), vals: { 0: '44100 / 22050 / 11025 Hz', 1: '48000 / 24000 / 12000 Hz', 2: '32000 / 16000 / 8000 Hz', 3: t('reserved', 'ayrılmış') } },
    { at: 1, name: t('Padding', 'Dolgu'), desc: t('The frame has one extra slot (1 byte, 4 in Layer I).', 'Çerçevede bir ek yuva var (1 byte, Layer I’de 4).') },
    { at: 0, name: t('Private bit', 'Özel bit'), desc: t('Free for the application.', 'Uygulamaya bırakılmış.') },
  ];
  const MODE_BITS = [
    { at: 6, w: 2, name: t('Channel mode', 'Kanal kipi'), vals: { 0: 'stereo', 1: t('joint stereo', 'birleşik stereo'), 2: t('dual channel', 'çift kanal'), 3: 'mono' } },
    { at: 4, w: 2, name: t('Mode extension', 'Kip uzantısı'), desc: t('Joint stereo only: Layer III intensity (bit 4) and M/S stereo (bit 5); Layer I/II bound band.', 'Yalnızca birleşik stereo: Layer III yoğunluk (bit 4) ve M/S stereo (bit 5); Layer I/II sınır bandı.') },
    { at: 3, name: t('Copyright', 'Telif') },
    { at: 2, name: t('Original', 'Orijinal'), desc: t('Set on the original, clear on a copy.', 'Asılda 1, kopyada 0.') },
    { at: 0, w: 2, name: t('Emphasis', 'Vurgu'), vals: { 0: t('none', 'yok'), 1: '50/15 µs', 2: t('reserved', 'ayrılmış'), 3: 'CCITT J.17' } },
  ];
  // ID3v2.3 §3.3.1 and ID3v2.4 §4.1 frame flags (status byte, then format byte)
  const FLAGS_V3 = [
    { at: 15, name: t('Tag alter preservation', 'Etiket değişince koru'), desc: t('1: discard this frame when the tag is altered by an unknowing program.', '1: etiketi tanımayan bir program değiştirirse bu çerçeveyi at.') },
    { at: 14, name: t('File alter preservation', 'Dosya değişince koru'), desc: t('1: discard this frame when the audio is altered.', '1: ses değişirse bu çerçeveyi at.') },
    { at: 13, name: t('Read only', 'Salt okunur') },
    { at: 7, name: t('Compression', 'Sıkıştırma'), desc: t('zlib-compressed; a 4-byte decompressed size precedes the data.', 'zlib ile sıkıştırılmış; verinin önünde 4 byte’lık açık boyut var.') },
    { at: 6, name: t('Encryption', 'Şifreleme'), desc: t('A method byte (see ENCR) precedes the data.', 'Verinin önünde bir yöntem byte’ı (bkz. ENCR) var.') },
    { at: 5, name: t('Grouping identity', 'Gruplama kimliği'), desc: t('A group byte precedes the data.', 'Verinin önünde bir grup byte’ı var.') },
  ];
  const FLAGS_V4 = [
    { at: 14, name: t('Tag alter preservation', 'Etiket değişince koru'), desc: t('1: discard this frame when the tag is altered by an unknowing program.', '1: etiketi tanımayan bir program değiştirirse bu çerçeveyi at.') },
    { at: 13, name: t('File alter preservation', 'Dosya değişince koru'), desc: t('1: discard this frame when the audio is altered.', '1: ses değişirse bu çerçeveyi at.') },
    { at: 12, name: t('Read only', 'Salt okunur') },
    { at: 6, name: t('Grouping identity', 'Gruplama kimliği'), desc: t('A group byte precedes the data.', 'Verinin önünde bir grup byte’ı var.') },
    { at: 3, name: t('Compression', 'Sıkıştırma'), desc: t('zlib-compressed.', 'zlib ile sıkıştırılmış.') },
    { at: 2, name: t('Encryption', 'Şifreleme') },
    { at: 1, name: t('Unsynchronisation', 'Eşzamansızlaştırma') },
    { at: 0, name: t('Data length indicator', 'Veri uzunluğu göstergesi'), desc: t('A 4-byte syncsafe data length precedes the data.', 'Verinin önünde 4 byte’lık syncsafe veri uzunluğu var.') },
  ];

  let p = 0;
  if (at(b, 0, 'ID3') && b.length >= 10) {
    const major = b[3]!;
    const flags = b[5]!;
    const size = syncsafe(b, 6);
    const footer = major >= 4 && flags & 0x10 ? 10 : 0;
    const bodyEnd = Math.min(b.length, 10 + size);
    B.group(t('ID3v2 tag header', 'ID3v2 etiket başlığı'));
    B.add(0, 3, 'sig', t('Signature', 'İmza'), 'ID3', t('Marks an ID3v2 metadata tag in front of the audio.', 'Sesin önündeki ID3v2 meta veri etiketini işaretler.'));
    B.add(3, 2, 'hdr', t('Version', 'Sürüm'), `2.${major}.${b[4]}`, t('Major and revision number; 2.3 and 2.4 are the common ones.', 'Ana sürüm ve revizyon numarası; yaygın olanlar 2.3 ve 2.4.'));
    const fl: string[] = [];
    if (flags & 0x80) fl.push(t('unsynchronised', 'eşzamansızlaştırılmış'));
    // ID3v2.2 (id3v2-00 §3.1) has no extended header: bit 6 there means the whole tag is compressed
    const v2 = major <= 2;
    if (flags & 0x40) fl.push(v2 ? t('compression', 'sıkıştırma') : t('extended header', 'genişletilmiş başlık'));
    if (!v2 && flags & 0x20) fl.push(t('experimental', 'deneysel'));
    if (footer) fl.push(t('footer', 'alt bilgi'));
    B.add(5, 1, 'hdr', t('Flags', 'Bayraklar'), hx(flags) + (fl.length ? ' · ' + fl.join(', ') : ''), v2 ? t('Bit 7 unsynchronisation, bit 6 compression (2.2 has no extended header).', 'Bit 7 eşzamansızlaştırma, bit 6 sıkıştırma (2.2’de genişletilmiş başlık yok).') : t('Bit 7 unsynchronisation, bit 6 extended header, bit 5 experimental, bit 4 footer (2.4).', 'Bit 7 eşzamansızlaştırma, bit 6 genişletilmiş başlık, bit 5 deneysel, bit 4 alt bilgi (2.4).'));
    B.bits([
      { at: 7, name: t('Unsynchronisation', 'Eşzamansızlaştırma'), desc: t('0xFF bytes in the tag are followed by 0x00 so no false sync appears.', 'Etiketteki 0xFF byte’larından sonra 0x00 gelir; sahte eşleme oluşmaz.') },
      v2 ? { at: 6, name: t('Compression', 'Sıkıştırma'), desc: t('The tag is compressed; ID3v2.2 defines no compression scheme, so readers skip it.', 'Etiket sıkıştırılmış; ID3v2.2 bir sıkıştırma yöntemi tanımlamaz, okuyucular etiketi atlar.') } : { at: 6, name: t('Extended header', 'Genişletilmiş başlık') },
      ...(v2 ? [] : [{ at: 5, name: t('Experimental', 'Deneysel') }]),
      ...(major >= 4 ? [{ at: 4, name: t('Footer present', 'Alt bilgi var'), desc: t('A 10-byte footer (3DI) ends the tag.', 'Etiket 10 byte’lık bir alt bilgiyle (3DI) biter.') }] : []),
    ]);
    B.add(6, 4, 'len', t('Tag size', 'Etiket boyutu'), by(size), t('Syncsafe integer: 7 bits per byte, so the size never contains a false MPEG sync. Excludes the 10-byte header.', 'Syncsafe tamsayı: byte başına 7 bit, böylece boyut sahte bir MPEG eşlemesi içermez. 10 byte’lık başlık hariçtir.'));
    if (10 + size > b.length) B.bad(true);
    // shortcut: unsynchronised tags are mapped as stored, without undoing the 0xFF 0x00 escaping
    let q = 10;
    if (!v2 && flags & 0x40 && q + 4 <= bodyEnd) {
      const xs = major >= 4 ? syncsafe(b, q) : r.u32(q) + 4;
      B.group(t('Extended header', 'Genişletilmiş başlık'));
      q = B.add(q, Math.max(4, Math.min(xs, bodyEnd - q)), 'hdr', t('Extended header', 'Genişletilmiş başlık'), by(xs), t('Optional CRC and tag restrictions.', 'İsteğe bağlı CRC ve etiket kısıtlamaları.'));
    }
    const hl = v2 ? 6 : 10;
    for (let k = 0; k < MAX_TAG_FRAMES && q + hl <= bodyEnd; k++) {
      const id = r.str(q, v2 ? 3 : 4);
      if (!/^[A-Z0-9]+$/.test(id)) break;
      const n = v2 ? (b[q + 3]! << 16) | (b[q + 4]! << 8) | b[q + 5]! : major >= 4 ? syncsafe(b, q + 4) : r.u32(q + 4);
      const d = q + hl;
      const z = Math.min(bodyEnd, d + n);
      const label = FD[id] ?? (id[0] === 'T' ? t('Text', 'Metin') : id[0] === 'W' ? 'URL' : '');
      B.group(t(`${id} frame`, `${id} çerçevesi`) + (label ? ' · ' + label : ''));
      B.add(q, v2 ? 3 : 4, 'hdr', t('Frame ID', 'Çerçeve kimliği'), id, label || t('A frame type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan çerçeve türü.'));
      B.add(q + (v2 ? 3 : 4), v2 ? 3 : 4, 'len', t('Frame size', 'Çerçeve boyutu'), by(n), major >= 4 ? t('Syncsafe in ID3v2.4; excludes the frame header.', 'ID3v2.4’te syncsafe; çerçeve başlığı hariç.') : t('Excludes the frame header.', 'Çerçeve başlığı hariç.'));
      let packed = false;
      if (!v2) {
        const f2 = b[q + 9]!;
        packed = major >= 4 ? (f2 & 0x4f) !== 0 : (f2 & 0xe0) !== 0;
        B.add(q + 8, 2, 'hdr', t('Frame flags', 'Çerçeve bayrakları'), hx(r.u16(q + 8)), t('First byte: status (discard on tag/file change, read-only). Second byte: format (grouping, compression, encryption…).', 'İlk byte: durum (etiket/dosya değişince at, salt okunur). İkinci byte: biçim (gruplama, sıkıştırma, şifreleme…).'));
        B.bits(major >= 4 ? FLAGS_V4 : FLAGS_V3, false);
      }
      if (z > d) {
        const enc = b[d]!;
        if (packed) B.add(d, z - d, 'dat', t('Frame data', 'Çerçeve verisi'), by(z - d), t('Compressed, encrypted or grouped content.', 'Sıkıştırılmış, şifrelenmiş ya da gruplanmış içerik.'));
        else if (id[0] === 'T' || id === 'WXXX' || id === 'WXX') {
          B.add(d, 1, 'hdr', t('Text encoding', 'Metin kodlaması'), encName(enc));
          if (z > d + 1) B.add(d + 1, z - d - 1, 'str', label, decode(d + 1, z - d - 1, enc));
        } else if (id[0] === 'W') B.add(d, z - d, 'str', 'URL', decode(d, z - d, 0));
        else if ((id === 'COMM' || id === 'USLT' || id === 'COM') && z - d >= 4) {
          B.add(d, 1, 'hdr', t('Text encoding', 'Metin kodlaması'), encName(enc));
          B.add(d + 1, 3, 'str', t('Language', 'Dil'), r.str(d + 1, 3), t('ISO 639-2 language code.', 'ISO 639-2 dil kodu.'));
          if (z > d + 4) B.add(d + 4, z - d - 4, 'str', label, decode(d + 4, z - d - 4, enc), t('Short description, terminator, then the full text.', 'Kısa açıklama, sonlandırıcı, ardından tam metin.'));
        } else if ((id === 'APIC' || id === 'PIC') && z - d >= 4) {
          B.add(d, 1, 'hdr', t('Text encoding', 'Metin kodlaması'), encName(enc));
          let o = d + 1;
          const me = id === 'PIC' ? o + 3 : term(o, z, 0);
          o = B.add(o, me - o, 'str', t('MIME type', 'MIME türü'), r.str(o, me - o));
          if (id === 'APIC' && o < z) o = B.add(o, 1, 'hdr', t('Terminator', 'Sonlandırıcı'), '0x00');
          if (o < z) o = B.add(o, 1, 'hdr', t('Picture type', 'Resim türü'), b[o], t('3 is the front cover, 4 the back cover.', '3 ön kapak, 4 arka kapaktır.'));
          if (o < z) {
            const de = term(o, z, enc);
            const tl = enc === 1 || enc === 2 ? 2 : 1;
            if (de > o) B.add(o, de - o, 'str', t('Description', 'Açıklama'), decode(o, de - o, enc));
            o = Math.min(z, de + tl);
            if (de < z) B.add(de, o - de, 'hdr', t('Terminator', 'Sonlandırıcı'), tl === 2 ? '0x0000' : '0x00');
          }
          if (o < z) B.add(o, z - o, 'dat', t('Picture data', 'Resim verisi'), by(z - o), t('The image file itself (JPEG, PNG…).', 'Görsel dosyanın kendisi (JPEG, PNG…).'));
        } else B.add(d, z - d, 'dat', t('Frame data', 'Çerçeve verisi'), by(z - d));
      }
      q = d + n;
    }
    if (q < bodyEnd) {
      B.group(t('ID3v2 padding', 'ID3v2 dolgusu'));
      B.add(q, bodyEnd - q, 'dat', t('Padding', 'Dolgu'), by(bodyEnd - q), t('Zero bytes reserved so the tag can grow without rewriting the audio.', 'Etiket sesi yeniden yazmadan büyüyebilsin diye ayrılmış sıfır byte’lar.'));
    }
    p = bodyEnd;
    if (footer && p + 10 <= b.length) {
      B.group(t('ID3v2 footer', 'ID3v2 alt bilgisi'));
      B.add(p, 10, 'sig', t('Footer', 'Alt bilgi'), '3DI', t('Copy of the header with the signature reversed; lets readers find the tag from the end.', 'İmzası ters çevrilmiş başlık kopyası; okuyucuların etiketi sondan bulmasını sağlar.'));
      p += 10;
    }
  }

  // shortcut: APEv2 tags and ID3v2 tags at the end of the file stay unmapped, upgrade when they are common in uploads
  const audioEnd = b.length >= 128 && at(b, b.length - 128, 'TAG') && b.length - 128 >= p ? b.length - 128 : b.length;

  /** Non-audio bytes [o, z) that are the start of an ID3v1 tag cut by the end of the file. */
  const cutTag = (o: number, z: number) => z === b.length && z - o < 128 && at(b, o, 'TAG') && B.short(b.length);
  const MODES = ['stereo', t('joint stereo', 'birleşik stereo'), t('dual channel', 'çift kanal'), 'mono'];
  let i = 0;
  let xingFrames = 0;
  while (p + 4 <= audioEnd && i < MAX_FRAMES) {
    const f = frameAt(b, p);
    if (!f) {
      let q = p + 1;
      while (q + 4 <= audioEnd && !(b[q] === 0xff && frameAt(b, q))) q++;
      if (q + 4 > audioEnd) q = audioEnd;
      cutTag(p, q);
      B.group(t('Non-audio data', 'Ses dışı veri'));
      B.add(p, q - p, 'dat', t('Non-audio data', 'Ses dışı veri'), by(q - p), t('Bytes between frames that do not start with a valid frame header: junk, a broken frame or an unsupported tag.', 'Geçerli çerçeve başlığıyla başlamayan, çerçeveler arasındaki byte’lar: çöp, bozuk çerçeve ya da desteklenmeyen etiket.'));
      p = q;
      continue;
    }
    i++;
    const fe = Math.min(audioEnd, p + f.len);
    const vName = 'MPEG-' + f.ver;
    const lName = ['I', 'II', 'III'][f.layer - 1];
    B.group(t(`Frame ${i}`, `Çerçeve ${i}`));
    B.add(p, 2, 'sig', t('Sync / version / layer', 'Eşleme / sürüm / katman'), `${hx(r.u16(p))} · ${vName} Layer ${lName}${f.crc ? t(' · CRC', ' · CRC var') : ''}`, t('11 sync bits (all 1), 2 bits version, 2 bits layer, 1 bit “no CRC”.', '11 eşleme biti (hepsi 1), 2 bit sürüm, 2 bit katman, 1 bit “CRC yok”.'));
    B.bits(SYNC_BITS, false);
    B.add(p + 2, 1, 'hdr', t('Bitrate / sample rate', 'Bit hızı / örnekleme hızı'), `${f.kbps} kbps · ${f.hz} Hz${f.pad ? t(' · padded', ' · dolgulu') : ''}`, t('4 bits bitrate index, 2 bits sample rate index, padding bit (one extra slot), private bit.', '4 bit bit hızı indeksi, 2 bit örnekleme hızı indeksi, dolgu biti (bir ek yuva), özel bit.'));
    B.bits(RATE_BITS);
    B.add(p + 3, 1, 'hdr', t('Channel mode', 'Kanal kipi'), MODES[f.mode], t('2 bits channel mode, 2 bits mode extension, copyright, original, 2 bits emphasis.', '2 bit kanal kipi, 2 bit kip uzantısı, telif, orijinal, 2 bit vurgu.'));
    B.bits(MODE_BITS);
    // the file ends inside this frame
    if (p + f.len > audioEnd) B.short(audioEnd);
    let q = p + 4;
    if (f.crc && q + 2 <= fe) {
      const c = r.u16(q);
      const good = f.layer === 3 && q + 2 + f.side <= fe ? mpegCrc(b, p, f.side) === c : null;
      const check = good === null ? '' : ok(good);
      // shortcut: Layer I/II CRCs cover a variable bit-allocation part and are not checked
      q = B.add(q, 2, 'chk', 'CRC-16', hx(c) + check, t('CRC-16 (polynomial 0x8005) of header bytes 3–4 and the side information.', 'Başlığın 3–4. byte’ları ile yan bilginin CRC-16’sı (polinom 0x8005).'));
      if (good === false) B.bad();
    }
    if (f.side && q + f.side <= fe) q = B.add(q, f.side, 'hdr', t('Side information', 'Yan bilgi'), by(f.side), t('Layer III: where the main data starts (bit reservoir), granule sizes, Huffman tables, scale factor setup.', 'Layer III: ana verinin başladığı yer (bit rezervuarı), granül boyutları, Huffman tabloları, ölçek çarpanı ayarları.'));
    if (i === 1 && (at(b, q, 'Xing') || at(b, q, 'Info')) && q + 8 <= fe) {
      const tag = r.str(q, 4);
      B.add(q, 4, 'sig', t('VBR header', 'VBR başlığı'), tag, t('Xing marks a VBR file, Info a CBR one. This frame carries no audio, only stream totals for players.', 'Xing VBR, Info CBR dosyayı işaretler. Bu çerçeve ses taşımaz, yalnızca oynatıcılar için akış toplamlarını taşır.'));
      const xf = r.u32(q + 4);
      B.add(q + 4, 4, 'hdr', t('VBR flags', 'VBR bayrakları'), hx(xf), t('Bit 0 frame count, bit 1 byte count, bit 2 seek TOC, bit 3 quality.', 'Bit 0 çerçeve sayısı, bit 1 byte sayısı, bit 2 arama tablosu, bit 3 kalite.'));
      B.bits([
        { at: 0, name: t('Frame count', 'Çerçeve sayısı'), desc: t('A 4-byte frame count follows.', '4 byte’lık çerçeve sayısı izler.') },
        { at: 1, name: t('Byte count', 'Byte sayısı'), desc: t('A 4-byte stream size follows.', '4 byte’lık akış boyutu izler.') },
        { at: 2, name: t('Seek TOC', 'Arama tablosu'), desc: t('A 100-byte seek table follows.', '100 byte’lık arama tablosu izler.') },
        { at: 3, name: t('Quality', 'Kalite'), desc: t('A 4-byte quality indicator follows.', '4 byte’lık kalite göstergesi izler.') },
      ], false);
      let o = q + 8;
      if (xf & 1 && o + 4 <= fe) xingFrames = r.u32(o);
      if (xf & 1 && o + 4 <= fe) o = B.add(o, 4, 'len', t('Frame count', 'Çerçeve sayısı'), r.u32(o), t('Audio frames in the stream, excluding this one.', 'Bu çerçeve hariç akıştaki ses çerçevesi sayısı.'));
      if (xf & 2 && o + 4 <= fe) o = B.add(o, 4, 'len', t('Byte count', 'Byte sayısı'), by(r.u32(o)), t('Size of the audio stream.', 'Ses akışının boyutu.'));
      if (xf & 4 && o + 100 <= fe) o = B.add(o, 100, 'dat', t('Seek TOC', 'Arama tablosu'), '100 byte', t('100 entries: byte position (÷256 of the size) at each percent of the duration.', '100 kayıt: sürenin her yüzdesindeki byte konumu (boyutun 256’da biri cinsinden).'));
      if (xf & 8 && o + 4 <= fe) o = B.add(o, 4, 'hdr', t('Quality', 'Kalite'), r.u32(o), t('Encoder quality indicator, 0 best to 100 worst.', 'Kodlayıcı kalite göstergesi, 0 en iyi, 100 en kötü.'));
      if (o + 36 <= fe && /^[\x20-\x7e]{4}/.test(r.str(o, 4))) {
        o = B.add(o, 9, 'str', t('Encoder', 'Kodlayıcı'), r.str(o, 9).replace(/\0+$/, ''), t('Start of the LAME extension: encoder name and version.', 'LAME ekinin başı: kodlayıcı adı ve sürümü.'));
        // shortcut: LAME tag fields (gain, delays, CRCs) are one field, upgrade for gapless-playback details
        o = B.add(o, 27, 'hdr', t('LAME tag', 'LAME etiketi'), '27 byte', t('Revision, VBR method, replay gain, encoder delay and padding, music length and CRCs.', 'Revizyon, VBR yöntemi, replay gain, kodlayıcı gecikmesi ve dolgusu, müzik uzunluğu ve CRC’ler.'));
      }
      q = o;
    }
    if (fe > q) B.add(q, fe - q, 'dat', t('Audio data', 'Ses verisi'), by(fe - q), t('Huffman-coded spectral data (Layer III) or quantised subband samples (Layer I/II).', 'Huffman kodlu spektral veri (Layer III) ya da nicemlenmiş alt bant örnekleri (Layer I/II).'));
    p = p + f.len;
  }
  if (p < audioEnd && i < MAX_FRAMES) {
    B.group(t('Non-audio data', 'Ses dışı veri'));
    B.add(p, audioEnd - p, 'dat', t('Non-audio data', 'Ses dışı veri'), by(audioEnd - p), t('Trailing bytes too short for a frame header.', 'Çerçeve başlığı için fazla kısa olan son byte’lar.'));
    cutTag(p, audioEnd);
  } else if (p < audioEnd) {
    let n = 0;
    let q = p;
    for (let f = frameAt(b, q); f && q + f.len <= audioEnd; f = frameAt(b, q)) (q += f.len), n++;
    B.group(t('Remaining frames', 'Kalan çerçeveler'));
    // shortcut: frames past MAX_FRAMES are one field, upgrade with paging in the viewer
    B.add(p, audioEnd - p, 'dat', t('Remaining frames', 'Kalan çerçeveler'), `${by(audioEnd - p)} · ${n}+ ${t('frames', 'çerçeve')}`, t(`Only the first ${MAX_FRAMES} frames are mapped one by one.`, `Yalnızca ilk ${MAX_FRAMES} çerçeve tek tek gösterilir.`));
  }

  // the Xing/Info header promises more frames than the file holds (it does not count itself)
  if (i < MAX_FRAMES && i - 1 < xingFrames) B.short(audioEnd);
  if (audioEnd < b.length) {
    const o = audioEnd;
    const s = (x: number, n: number) => r.str(x, n).replace(/[\0 ]+$/, '');
    B.group(t('ID3v1 tag', 'ID3v1 etiketi'));
    B.add(o, 3, 'sig', t('Signature', 'İmza'), 'TAG', t('Fixed 128-byte ID3v1 tag at the very end of the file.', 'Dosyanın en sonundaki sabit 128 byte’lık ID3v1 etiketi.'));
    B.add(o + 3, 30, 'str', t('Title', 'Başlık'), s(o + 3, 30));
    B.add(o + 33, 30, 'str', t('Artist', 'Sanatçı'), s(o + 33, 30));
    B.add(o + 63, 30, 'str', t('Album', 'Albüm'), s(o + 63, 30));
    B.add(o + 93, 4, 'str', t('Year', 'Yıl'), s(o + 93, 4));
    if (b[o + 125] === 0 && b[o + 126] !== 0) {
      B.add(o + 97, 28, 'str', t('Comment', 'Yorum'), s(o + 97, 28));
      B.add(o + 125, 1, 'hdr', t('Zero byte', 'Sıfır byte'), '0x00', t('ID3v1.1: a zero here means the next byte is a track number.', 'ID3v1.1: buradaki sıfır, sonraki byte’ın parça numarası olduğunu gösterir.'));
      B.add(o + 126, 1, 'hdr', t('Track number', 'Parça numarası'), b[o + 126]);
    } else B.add(o + 97, 30, 'str', t('Comment', 'Yorum'), s(o + 97, 30));
    B.add(o + 127, 1, 'hdr', t('Genre', 'Tür'), b[o + 127] === 255 ? t('255 · none', '255 · yok') : b[o + 127], t('Index into the fixed ID3v1 genre list. Programs such as FFmpeg write 255 when the genre is unknown.', 'Sabit ID3v1 tür listesinde indeks. FFmpeg gibi programlar tür bilinmediğinde 255 yazar.'));
  }
  tour(b, B);
}

/** The read-order tour: skip ID3v2, find where the audio stops at the end, read the first header bit by bit and its Xing/Info header, then walk frame to frame by length. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const num = nums(t);
  const bytes = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  const secs = (x: number) => {
    const v = Number(x.toPrecision(4));
    const f = (l: string) => v.toLocaleString(l, { maximumFractionDigits: 20 });
    return `${v === x ? '=' : '≈'} ${t(f('en'), f('tr'))} ${t('s', 'saniye')}`;
  };
  const spf = (f: Frame) => (f.layer === 1 ? 384 : f.layer === 3 && f.ver !== 1 ? 576 : 1152);
  const st: [number, number, string][] = [];
  const done = () => { for (const [o, n, say] of st) B.step(o, n, say); };

  // the same ID3v2 skip as the field map: the body, then a 2.4 footer when it fits
  let p = 0;
  if (at(b, 0, 'ID3')) {
    if (len < 10) {
      st.push([0, len, t(`The file starts with “ID3” but ends after ${size(t, len)}, inside the 10-byte ID3v2 header: there is no audio.`, `Dosya “ID3” ile başlıyor ama ${size(t, len)} sonra, 10 byte’lık ID3v2 başlığının içinde bitiyor: ses yok.`)]);
      return done();
    }
    const n = syncsafe(b, 6);
    const foot = b[3]! >= 4 && b[5]! & 0x10 ? 10 : 0;
    const tag = 10 + n + foot;
    p = Math.min(len, tag);
    const bad = (b[6]! | b[7]! | b[8]! | b[9]!) & 0x80;
    st.push([0, 10, t(
      `Check for “ID3” at 0x0: an ID3v2.${b[3]}.${b[4]} tag comes before the audio. Its size at 0x6, ${bytes(6, 4)}, is synchsafe, 7 bits per byte: ${num(n)}.${bad ? ' One of those bytes has its top bit set, which synchsafe forbids.' : ''} Skip it: 10 + ${num(n)}${foot ? ' + 10 for the footer' : ''} = ${num(tag)}, so the first frame should be at ${hx(tag)}.`,
      `0x0 konumunda “ID3” var mı diye bak: sesten önce bir ID3v2.${b[3]}.${b[4]} etiketi geliyor. 0x6 konumundaki boyutu ${bytes(6, 4)} synchsafe, byte başına 7 bit: ${num(n)}.${bad ? ' Bu byte’lardan birinin üst biti 1; synchsafe buna izin vermez.' : ''} Etiketi atla: 10 + ${num(n)}${foot ? ' + alt bilgi için 10' : ''} = ${num(tag)}; ilk çerçeve ${hx(tag)} konumunda olmalı.`,
    ) + (tag > len ? t(` That is past the end of the file at ${hx(len)}: no audio follows.`, ` Bu, ${hx(len)} konumundaki dosya sonunu aşıyor: ardından ses gelmiyor.`)
      : tag === len ? t(' That is the end of the file: no audio follows.', ' Bu, dosyanın sonu: ardından ses gelmiyor.') : '')]);
    if (p >= len) return done();
  }

  // the audio stops before an ID3v1 tag, and before an APEv2 tag in front of it
  const v1 = len >= 128 && at(b, len - 128, 'TAG') && len - 128 >= p;
  let end = v1 ? len - 128 : len;
  let endName = v1 ? t('where the ID3v1 tag starts', 'ID3v1 etiketinin başladığı yerde') : t('the end of the file', 'dosyanın sonunda');
  if (v1) {
    const title = r.str(len - 125, 30).replace(/[\0-\x1f\x7f]/g, '').trim();
    st.push([len - 128, 128, t(`Before the frames, check the last 128 bytes: they start with “TAG”, an ID3v1 tag${title ? `, title “${title}”` : ''}. It is not audio, so the frames stop at ${hx(end)}.`, `Çerçevelere geçmeden önce son 128 byte’a bak: “TAG” ile başlıyorlar, bu bir ID3v1 etiketi${title ? `, başlık “${title}”` : ''}. Ses değil; çerçeveler ${hx(end)} konumunda biter.`)]);
  } else st.push([Math.max(0, len - 128), Math.min(128, len), len < 128
    ? t(`Before the frames, check the end: the file is ${size(t, len)} long, too short for a 128-byte ID3v1 tag after the audio.`, `Çerçevelere geçmeden önce sona bak: dosya ${size(t, len)}; sesten sonra 128 byte’lık bir ID3v1 etiketine yer yok.`)
    : at(b, len - 128, 'TAG')
      ? t(`Before the frames, check the last 128 bytes: they start with “TAG”, but inside the ID3v2 tag, so they are not an ID3v1 tag after the audio.`, `Çerçevelere geçmeden önce son 128 byte’a bak: “TAG” ile başlıyorlar ama ID3v2 etiketinin içinde; sesten sonra gelen bir ID3v1 etiketi değiller.`)
      : t('Before the frames, check the last 128 bytes: they do not start with “TAG”, so there is no ID3v1 tag and the frames run to the end of the file.', 'Çerçevelere geçmeden önce son 128 byte’a bak: “TAG” ile başlamıyorlar; ID3v1 etiketi yok, çerçeveler dosyanın sonuna kadar sürer.')]);
  if (end - 32 >= p && at(b, end - 32, 'APETAGEX')) {
    // APEv2 footer: size at +12 counts the items and the footer; flags bit 31 adds a 32-byte header in front
    const le = reader(b, true);
    const n = le.u32(end - 20);
    const head = le.u32(end - 12) >>> 31 ? 32 : 0;
    const start = end - n - head;
    const sum = `${hx(end)} − ${num(n)}${head ? ' − 32' : ''} = ${start < 0 ? '−' + hx(-start) : hx(start)}`;
    const ok = n >= 32 && start >= p;
    st.push([end - 32, 32, t(
      `Just before that, “APETAGEX” at ${hx(end - 32)} is the footer of an APEv2 tag. Its size field at ${hx(end - 20)}, ${num(n)}, counts the items and this 32-byte footer${head ? ', and its flags say a 32-byte header comes first' : ''}: ${sum}.`,
      `Hemen önünde, ${hx(end - 32)} konumundaki “APETAGEX” bir APEv2 etiketinin alt bilgisi. ${hx(end - 20)} konumundaki boyut alanı ${num(n)}; öğeleri ve bu 32 byte’lık alt bilgiyi sayar${head ? ', bayrakları da önde 32 byte’lık bir başlık olduğunu söylüyor' : ''}: ${sum}.`,
    ) + (ok ? t(` The frames stop there. This site does not map the tag’s items.`, ` Çerçeveler orada biter. Bu site etiketin öğelerini göstermez.`)
      : n < 32 ? t(` The size is smaller than the 32-byte footer itself, so it is wrong and the frames are read on to ${hx(end)}.`, ` Boyut, 32 byte’lık alt bilginin kendisinden küçük; yanlış, çerçeveler ${hx(end)} konumuna kadar okunur.`)
      : t(` That is before ${hx(p)}, where the audio starts, so the size is wrong and the frames are read on to ${hx(end)}.`, ` Bu, sesin başladığı ${hx(p)} konumundan önce; boyut yanlış, çerçeveler ${hx(end)} konumuna kadar okunur.`))]);
    if (ok) [end, endName] = [start, t('where the APEv2 tag starts', 'APEv2 etiketinin başladığı yerde')];
  }

  /** The next offset at or after q where 11 sync bits start a valid header, or `end`. */
  const sync = (q: number) => {
    while (q + 4 <= end && !(b[q] === 0xff && frameAt(b, q))) q++;
    return q + 4 <= end ? q : end;
  };
  /** n < 4 bytes at o that begin like a frame header. */
  const part = (o: number, n: number) => n < 4 && b[o] === 0xff && (n < 2 || (b[o + 1]! & 0xe0) === 0xe0);
  const free = p + 4 <= end && !frameAt(b, p) && b[p] === 0xff && (b[p + 1]! & 0xe0) === 0xe0 && ((b[p + 1]! >> 3) & 3) !== 1 && ((b[p + 1]! >> 1) & 3) !== 0 && b[p + 2]! >> 4 === 0 && ((b[p + 2]! >> 2) & 3) !== 3;
  if (free) {
    st.push([p, 4, t(`The frame header at ${hx(p)}, ${bytes(p, 4)}, has bitrate index 0: free format. The header then gives no bitrate, so the frame length follows only from the distance to the next header. This site does not work that out, so the tour stops here.`, `${hx(p)} konumundaki çerçeve başlığı ${bytes(p, 4)}, bit hızı indeksi 0: serbest biçim. Başlık bu durumda bit hızı vermez; çerçeve uzunluğu ancak sonraki başlığa olan uzaklıktan çıkar. Bu site onu hesaplamaz; tur burada biter.`)]);
    return done();
  }
  const f0 = p + 4 <= end && frameAt(b, p) ? p : sync(p + 1);
  if (f0 >= end) {
    if (p < end) st.push([p, end - p, part(p, end - p)
      ? t(`The audio ends ${size(t, end - p)} into the first frame header, which takes 4: there is no audio.`, `Ses, 4 byte’lık ilk çerçeve başlığının yalnızca ${size(t, end - p)}’ını içeriyor: ses yok.`)
      : t(`No 11 sync bits start a valid frame header at ${hx(p)}, and scanning on to ${hx(end)} finds none: there is no audio.`, `${hx(p)} konumunda geçerli bir çerçeve başlığı başlatan 11 eşleme biti yok; ${hx(end)} konumuna kadar taramak da bulmuyor: ses yok.`)]);
    return done();
  }
  if (f0 > p) st.push([p, f0 - p, t(
    `No valid frame header at ${hx(p)}. This site then scans ahead for 11 sync bits, all set, that start a valid header: the first is at ${hx(f0)}, ${size(t, f0 - p)} on.`,
    `${hx(p)} konumunda geçerli bir çerçeve başlığı yok. Bu site o zaman ileride, geçerli bir başlık başlatan 11 eşleme bitini (hepsi 1) arar: ilki ${size(t, f0 - p)} ileride, ${hx(f0)} konumunda.`,
  )]);

  const f = frameAt(b, f0)!;
  const L = ['I', 'II', 'III'][f.layer - 1];
  const ver = `MPEG-${f.ver}`;
  /** “k × bitrate / rate + padding = length bytes”, the length formula for this frame. */
  const formula = (g: Frame) => {
    const k = g.layer === 1 ? 12 : g.layer === 3 && g.ver !== 1 ? 72 : 144;
    const exact = (k * g.kbps * 1000) % g.hz === 0;
    const core = `${k} × ${num(g.kbps * 1000)} / ${num(g.hz)}`;
    return (g.layer === 1 ? `(${core} + ${g.pad}) × 4` : `${core} + ${g.pad}`) + ` = ${size(t, g.len)}` + (exact ? '' : t(' (the division rounded down)', ' (bölme aşağı yuvarlanır)'));
  };
  const cutBy = (o: number, n: number) => (o + n > end ? t(` But the audio stops at ${hx(end)}, ${size(t, o + n - end)} short of that: this frame is cut.`, ` Ama ses ${hx(end)} konumunda, bunun ${size(t, o + n - end)} gerisinde bitiyor: bu çerçeve kesik.`) : '');
  /** main_data_begin of the Layer III frame at o: the first 9 (MPEG-1) or 8 bits of its side information. */
  const mdb = (o: number, g: Frame, first: boolean) => {
    const s = o + 4 + (g.crc ? 2 : 0);
    if (g.layer !== 3 || s + 2 > end) return '';
    const v = g.ver === 1 ? r.u16(s) >> 7 : b[s]!;
    return t(` Its main_data_begin, the first ${g.ver === 1 ? 9 : 8} bits of the side information, is ${num(v)}: `, ` main_data_begin değeri, yan bilginin ilk ${g.ver === 1 ? 9 : 8} biti, ${num(v)}: `) + (!v
      ? t('its main data starts right after the side information.', 'ana verisi yan bilginin hemen ardından başlar.')
      : first ? t(`its main data would start ${size(t, v)} back, but no frame comes before this one to hold it.`, `ana verisi ${size(t, v)} geride başlamalı, ama bundan önce onu taşıyacak bir çerçeve yok.`)
      : t(`its main data starts ${size(t, v)} back, in bytes the frames before it left free (headers and side information not counted).`, `ana verisi ${size(t, v)} geride, önceki çerçevelerin boş bıraktığı byte’larda başlar (başlıklar ve yan bilgi sayılmaz).`));
  };

  const [b1, b2, b3] = [b[f0 + 1]!, b[f0 + 2]!, b[f0 + 3]!];
  const bin = (x: number) => x.toString(2).padStart(2, '0');
  st.push([f0, 2, t(
    `Read the frame header at ${hx(f0)}: ${bytes(f0, 2)} starts with 11 sync bits, all set. Then version ${bin((b1 >> 3) & 3)}, ${ver}; layer ${bin((b1 >> 1) & 3)}, Layer ${L}; protection bit ${b1 & 1}, so ${f.crc ? 'a CRC-16 follows' : 'no CRC follows'} the 4-byte header.`,
    `${hx(f0)} konumundaki çerçeve başlığını oku: ${bytes(f0, 2)}, hepsi 1 olan 11 eşleme bitiyle başlıyor. Ardından sürüm ${bin((b1 >> 3) & 3)}, ${ver}; katman ${bin((b1 >> 1) & 3)}, Layer ${L}; koruma biti ${b1 & 1}, yani 4 byte’lık başlığın ardından ${f.crc ? 'CRC-16 gelir' : 'CRC gelmez'}.`,
  )]);
  const table = f.ver === 1 ? `MPEG-1 Layer ${L}` : f.layer === 1 ? 'MPEG-2/2.5 Layer I' : 'MPEG-2/2.5 Layer II/III';
  const si = (b2 >> 2) & 3;
  const hz = f.ver === 1 ? num(f.hz) : `${num(RATES[si]!)} / ${f.ver === 2 ? 2 : 4} = ${num(f.hz)}`;
  st.push([f0 + 2, 1, t(
    `Next byte, 0x${H2[b2]}: bitrate index ${b2 >> 4}, ${f.kbps} kbps in the ${table} table; sample rate index ${si}, ${hz} Hz; padding ${f.pad}; private bit ${b2 & 1}. The frame length, header included, is ${formula(f)}, so the next frame is at ${hx(f0)} + ${num(f.len)} = ${hx(f0 + f.len)}.`,
    `Sonraki byte 0x${H2[b2]}: bit hızı indeksi ${b2 >> 4}, ${table} tablosunda ${f.kbps} kbps; örnekleme hızı indeksi ${si}, ${hz} Hz; dolgu ${f.pad}; özel bit ${b2 & 1}. Başlık dahil çerçeve uzunluğu ${formula(f)}; sonraki çerçeve ${hx(f0)} + ${num(f.len)} = ${hx(f0 + f.len)} konumunda.`,
  ) + cutBy(f0, f.len)]);
  const MODES = ['stereo', t('joint stereo', 'birleşik stereo'), t('dual channel', 'çift kanal'), 'mono'];
  st.push([f0 + 3, 1, t(
    `Next byte, 0x${H2[b3]}: channel mode ${f.mode}, ${MODES[f.mode]}; mode extension ${(b3 >> 4) & 3}; copyright ${(b3 >> 3) & 1}; original ${(b3 >> 2) & 1}; emphasis ${b3 & 3}${b3 & 3 ? '' : ', none'}.`,
    `Sonraki byte 0x${H2[b3]}: kanal kipi ${f.mode}, ${MODES[f.mode]}; kip uzantısı ${(b3 >> 4) & 3}; telif ${(b3 >> 3) & 1}; orijinal ${(b3 >> 2) & 1}; vurgu ${b3 & 3}${b3 & 3 ? '' : ', yok'}.`,
  )]);

  const fe = Math.min(end, f0 + f.len);
  let q = f0 + 4;
  if (f.crc) {
    if (q + 2 > fe) {
      // q >= fe only when the end of the audio cuts the header itself, which the length step says
      if (q < fe) st.push([q, fe - q, t(`The CRC-16 at ${hx(q)} is cut: the frame’s bytes stop at ${hx(fe)}.`, `${hx(q)} konumundaki CRC-16 kesik: çerçevenin byte’ları ${hx(fe)} konumunda bitiyor.`)]);
    } else {
      const c = r.u16(q);
      const calc = f.layer === 3 && q + 2 + f.side <= fe ? mpegCrc(b, f0, f.side) : -1;
      st.push([q, 2, t(`Read the CRC-16 at ${hx(q)}: ${hx(c)}. `, `${hx(q)} konumundaki CRC-16’yı oku: ${hx(c)}. `) + (calc < 0
        ? (f.layer === 3 ? t(`It covers header bytes 3 and 4 and the ${f.side}-byte side information, which the frame’s bytes do not hold in full.`, `Başlığın 3. ve 4. byte’larını ve ${f.side} byte’lık yan bilgiyi kapsar; çerçevenin byte’ları yan bilgiyi tam içermiyor.`)
          : t('This site checks it only for Layer III.', 'Bu site onu yalnızca Layer III için denetler.'))
        : t(`It covers header bytes 3 and 4 and the ${f.side}-byte side information; computed over them it is ${hx(calc)}`, `Başlığın 3. ve 4. byte’larını ve ${f.side} byte’lık yan bilgiyi kapsar; bunlar üzerinden hesaplanınca ${hx(calc)} çıkar`)
          + (calc === c ? t(', a match.', '; eşleşiyor.') : t(', so the frame is damaged.', '; çerçeve bozuk.')))]);
    }
    q += 2;
  }
  // Xing/Info sits right after the side information; VBRI 32 bytes after the header
  const xing = (at(b, q + f.side, 'Xing') || at(b, q + f.side, 'Info')) && q + f.side + 8 <= fe;
  const vbri = !xing && f.layer === 3 && f0 + 40 <= fe && at(b, f0 + 36, 'VBRI');
  if (f.side) {
    const mono = f.ver === 1 ? 17 : 9;
    const sideSay = t(
      `Skip the side information at ${hx(q)}: in ${f.ver === 1 ? 'MPEG-1' : 'MPEG-2 and 2.5'} Layer III it takes ${mono} bytes for mono and ${f.ver === 1 ? 32 : 17} for the other modes, here ${f.side}. It ends at ${hx(q)} + ${f.side} = ${hx(q + f.side)}, where a Xing or Info header would start.`,
      `${hx(q)} konumundaki yan bilgiyi atla: ${f.ver === 1 ? 'MPEG-1' : 'MPEG-2 ve 2.5'} Layer III’te yan bilgi mono için ${mono}, diğer kiplerde ${f.ver === 1 ? 32 : 17} byte tutar; burada ${f.side}. ${hx(q)} + ${f.side} = ${hx(q + f.side)} konumunda biter; Xing ya da Info başlığı varsa orada başlar.`,
    );
    if (q + f.side > fe) {
      if (q < fe) st.push([q, fe - q, sideSay + t(` But the frame’s bytes stop at ${hx(fe)}.`, ` Ama çerçevenin byte’ları ${hx(fe)} konumunda bitiyor.`)]);
    } else st.push([q, f.side, sideSay + (xing ? '' : vbri
      ? t(` None is there, so check ${hx(f0)} + 36 = ${hx(f0 + 36)}, 32 bytes after the header, for VBRI.`, ` Orada yok; VBRI için başlıktan 32 byte sonrasına, ${hx(f0)} + 36 = ${hx(f0 + 36)} konumuna bak.`)
      : t(` None is there, and no “VBRI” at ${hx(f0)} + 36 = ${hx(f0 + 36)} either: this first frame is audio.`, ` Orada yok, ${hx(f0)} + 36 = ${hx(f0 + 36)} konumunda “VBRI” de yok: bu ilk çerçeve ses taşır.`) + mdb(f0, f, true))]);
  }

  // walk every frame: each header is O(1), so the walk is linear in the file
  let w = f0, count = 0, samples = 0, mixed = false, gaps = 0, gapBytes = 0, gap = -1, gapEnd = 0, last = f0, cut = false, rest = -1;
  while (w < end) {
    const m = w + 4 <= end ? frameAt(b, w) : null;
    if (!m) {
      const s = sync(w + 1);
      if (s >= end) {
        rest = w;
        break;
      }
      gaps++;
      gapBytes += s - w;
      if (gap < 0) [gap, gapEnd] = [w, s];
      w = s;
      continue;
    }
    last = w;
    if (w + m.len > end) {
      cut = true;
      break;
    }
    count++;
    samples += spf(m);
    if (m.hz !== f.hz) mixed = true;
    w += m.len;
  }
  // the Xing, Info or VBRI frame decodes to no audio
  const head = (xing || vbri) && count > 0;
  const audio = count - (head ? 1 : 0);
  if (head) samples -= spf(f);

  let xFrames = -1;
  if (xing) {
    const tag = r.str(q + f.side, 4);
    let o = q + f.side;
    const xf = r.u32(o + 4);
    const names = [t('frame count', 'çerçeve sayısı'), t('byte count', 'byte sayısı'), t('seek TOC', 'arama tablosu'), t('quality', 'kalite')].filter((_, k) => xf & (1 << k));
    st.push([o, 8, t(
      `There is “${tag}” at ${hx(o)}: this frame holds no audio, only stream totals for players. Xing marks a VBR stream, Info a CBR one. Its flags, ${hx(xf)}, say ${names.length ? names.join(', ') + (names.length > 1 ? ' follow' : ' follows') : 'no fields follow'}.`,
      `${hx(o)} konumunda “${tag}” var: bu çerçeve ses taşımaz, yalnızca oynatıcılar için akış toplamlarını taşır. Xing VBR, Info CBR akışı işaretler. Bayrakları ${hx(xf)}: ${names.length ? 'ardından ' + names.join(', ') + ' gelir' : 'ardından alan gelmez'}.`,
    )]);
    o += 8;
    const room = (n: number) => {
      if (o + n <= fe) return true;
      st.push([Math.min(o, fe - 1), Math.max(1, fe - o), t(`The flags promise more fields, but the frame’s bytes stop at ${hx(fe)}.`, `Bayraklar başka alanlar da vaat ediyor, ama çerçevenin byte’ları ${hx(fe)} konumunda bitiyor.`)]);
      return false;
    };
    const fields = () => {
      if (xf & 1) {
        if (!room(4)) return;
        xFrames = r.u32(o);
        const s = xFrames * spf(f);
        st.push([o, 4, t(`Frame count ${num(xFrames)}`, `Çerçeve sayısı ${num(xFrames)}`) + (xFrames
          ? t(`: at ${num(spf(f))} samples per frame and ${num(f.hz)} Hz, the duration is ${num(xFrames)} × ${num(spf(f))} / ${num(f.hz)} ${secs(s / f.hz)}, known without walking the frames.`, `: çerçeve başına ${num(spf(f))} örnek ve ${num(f.hz)} Hz ile süre ${num(xFrames)} × ${num(spf(f))} / ${num(f.hz)} ${secs(s / f.hz)}; çerçeveleri gezmeden bilinir.`)
          : t(': no duration follows from it.', ': ondan bir süre çıkmaz.'))]);
        o += 4;
      }
      if (xf & 2) {
        if (!room(4)) return;
        const bc = r.u32(o);
        // the walk stops at the end of the last whole frame
        st.push([o, 4, t(`Byte count ${num(bc)}: ${hx(f0)} + ${num(bc)} = ${hx(f0 + bc)}, `, `Byte sayısı ${num(bc)}: ${hx(f0)} + ${num(bc)} = ${hx(f0 + bc)}; `) + (f0 + bc === w
          ? t('where the whole frames stop.', 'tam çerçeveler orada biter.')
          : t(`but the whole frames stop at ${hx(w)}.`, `ama tam çerçeveler ${hx(w)} konumunda bitiyor.`))]);
        o += 4;
      }
      if (xf & 4) {
        if (!room(100)) return;
        const v = b[o + 50]!;
        st.push([o, 100, t(`Seek TOC: 100 entries, one per percent of the duration, each the byte position there in 256ths of the byte count. The entry for 50 % is ${v}: halfway through the duration lies ${v}/256 of the byte count after ${hx(f0)}.`, `Arama tablosu: sürenin her yüzdesi için bir tane olmak üzere 100 kayıt; her biri oradaki byte konumunu byte sayısının 256’da biri cinsinden verir. %50 kaydı ${v}: sürenin yarısı, ${hx(f0)} konumundan itibaren byte sayısının ${v}/256’sı kadar ileride.`)]);
        o += 100;
      }
      if (xf & 8) {
        if (!room(4)) return;
        st.push([o, 4, t(`Quality indicator ${num(r.u32(o))}, as the encoder set it.`, `Kalite göstergesi ${num(r.u32(o))}, kodlayıcının koyduğu gibi.`)]);
        o += 4;
      }
      if (o + 36 <= fe && /^[\x20-\x7e]{4}/.test(r.str(o, 4))) {
        const enc = r.str(o, 9).replace(/[\0-\x1f\x7f-\xff]+/g, ' ').trim();
        st.push([o, 36, t(`“${enc}” at ${hx(o)} starts a LAME extension: 9 bytes of encoder name, then 27 bytes of tag fields (VBR method, replay gain, encoder delay and padding, music length, CRCs). This site does not decode them.`, `${hx(o)} konumundaki “${enc}” bir LAME ekini başlatır: 9 byte kodlayıcı adı, ardından 27 byte etiket alanı (VBR yöntemi, replay gain, kodlayıcı gecikmesi ve dolgusu, müzik uzunluğu, CRC’ler). Bu site onları çözmez.`)]);
      }
    };
    fields();
  }
  if (vbri) st.push([f0 + 36, 4, t(`There is “VBRI” at ${hx(f0 + 36)}: this frame holds no audio, only a VBRI header with stream totals. This site does not read its fields.`, `${hx(f0 + 36)} konumunda “VBRI” var: bu çerçeve ses taşımaz, yalnızca akış toplamlarını taşıyan bir VBRI başlığı içerir. Bu site alanlarını okumaz.`)]);
  else if (!xing && q + f.side < fe) st.push([q + f.side, fe - q - f.side, t(
    `The other ${size(t, fe - q - f.side)} up to ${hx(fe)} are ${f.layer === 3 ? 'main data: scale factors and Huffman-coded spectral values' : 'quantised subband samples'}. This site does not decode them.`,
    `${hx(fe)} konumuna kadar kalan ${size(t, fe - q - f.side)} ${f.layer === 3 ? 'ana veri: ölçek çarpanları ve Huffman kodlu spektral değerler' : 'nicemlenmiş alt bant örnekleri'}. Bu site onları çözmez.`,
  )]);

  const f2 = f0 + f.len;
  const g = f2 + 4 <= end ? frameAt(b, f2) : null;
  if (g) {
    const diff = ([[g.ver !== f.ver, t('version', 'sürüm')], [g.layer !== f.layer, t('layer', 'katman')], [g.hz !== f.hz, t('sample rate', 'örnekleme hızı')], [g.mode !== f.mode, t('channel mode', 'kanal kipi')]] as const).filter((x) => x[0]).map((x) => x[1]);
    st.push([f2, 4, t(
      `Go to ${hx(f2)}: ${bytes(f2, 4)} is the next header. Read it the same way: ${diff.length ? `its ${diff.join(', ')} ${diff.length > 1 ? 'differ' : 'differs'} from the first frame’s` : 'version, layer, sample rate and channel mode repeat the first frame’s'}; bitrate ${g.kbps} kbps, padding ${g.pad}, so it is ${formula(g)} and the next is at ${hx(f2 + g.len)}.`,
      `${hx(f2)} konumuna git: ${bytes(f2, 4)} sonraki başlık. Onu da aynı biçimde oku: ${diff.length ? `${diff.join(', ')} ilk çerçeveninkinden farklı` : 'sürüm, katman, örnekleme hızı ve kanal kipi ilk çerçeveninkiyle aynı'}; bit hızı ${g.kbps} kbps, dolgu ${g.pad}; uzunluğu ${formula(g)}, sonraki ${hx(f2 + g.len)} konumunda.`,
    ) + cutBy(f2, g.len) + (xing || vbri ? mdb(f2, g, false) : '')]);
  }
  if (gap >= 0) st.push([gap, gapEnd - gap, t(
    `${hx(gap)} holds ${bytes(gap, 2)}, not a valid frame header: sync is lost. This site then scans ahead for 11 sync bits, all set, that start a valid header: the next is at ${hx(gapEnd)}, ${size(t, gapEnd - gap)} on.`,
    `${hx(gap)} konumunda ${bytes(gap, 2)} var, geçerli bir çerçeve başlığı değil: eşzaman kayboldu. Bu site o zaman ileride, geçerli bir başlık başlatan 11 eşleme bitini (hepsi 1) arar: sonraki ${size(t, gapEnd - gap)} ileride, ${hx(gapEnd)} konumunda.`,
  )]);

  const lf = frameAt(b, last)!;
  const tally = (audio > 0
    ? t(` Whole audio frames${head ? ` after the ${xing ? r.str(q + f.side, 4) : 'VBRI'} frame` : ''}: ${num(audio)}`, ` ${head ? `${xing ? r.str(q + f.side, 4) : 'VBRI'} çerçevesinden sonraki tam` : 'Tam'} ses çerçevesi sayısı: ${num(audio)}`)
      + (xFrames >= 0 ? (xFrames === audio ? t(', as its frame count says', '; başlıktaki çerçeve sayısıyla aynı') : t(`, but its frame count says ${num(xFrames)}`, `; ama başlıktaki çerçeve sayısı ${num(xFrames)} diyor`)) : '')
      + t(`; ${num(samples)} samples per channel.`, `; kanal başına ${num(samples)} örnek.`)
      + (mixed ? t(' The sample rate changes between frames, so no single duration follows.', ' Örnekleme hızı çerçeveden çerçeveye değişiyor; tek bir süre çıkmaz.')
        : t(` Duration: ${num(samples)} / ${num(f.hz)} ${secs(samples / f.hz)}.`, ` Süre: ${num(samples)} / ${num(f.hz)} ${secs(samples / f.hz)}.`))
    : t(' There is no whole audio frame, so no duration follows.', ' Tam ses çerçevesi yok; süre çıkmaz.'))
    + (gaps ? t(` On the way, ${num(gaps)} stretch${gaps === 1 ? '' : 'es'} of non-audio data, ${size(t, gapBytes)} in all, ${gaps === 1 ? 'was' : 'were'} skipped.`, ` Yol üzerinde toplam ${size(t, gapBytes)} tutan ${num(gaps)} ses dışı veri parçası atlandı.`) : '');
  const ends = cut
    ? (last === f0 ? '' : t(` It needs ${size(t, lf.len)}, but only ${size(t, end - last)} are left: it is cut and not counted.`, ` ${size(t, lf.len)} gerekiyor, ama yalnızca ${size(t, end - last)} kaldı: kesik, sayılmaz.`))
    : last + lf.len === end ? t(` This frame ends at ${hx(end)}, ${endName}.`, ` Bu çerçeve ${hx(end)} konumunda, ${endName} biter.`) : t(` This frame ends at ${hx(last + lf.len)}.`, ` Bu çerçeve ${hx(last + lf.len)} konumunda biter.`);
  if (last !== f0 && !(g && last === f2 && !gaps)) st.push([last, 4, t(
    'Walk the other frames the same way, each at the one before plus its length. ',
    'Diğer çerçeveleri de aynı biçimde oku; her birinin yeri, öncekinin konumuna onun uzunluğu eklenerek bulunur. ',
  ) + t(`The last is at ${hx(last)}.`, `Sonuncusu ${hx(last)} konumunda.`) + ends + tally]);
  else st.at(-1)![2] += (last === f0 && rest < 0 && !cut ? t(' This is the only frame.', ' Tek çerçeve bu.') : '') + ends + tally;

  if (rest >= 0) {
    const n = end - rest;
    st.push([rest, n, at(b, rest, 'TAG') && end === len && n < 128
      ? t(`“TAG” at ${hx(rest)} with only ${size(t, n)} left: an ID3v1 tag cut short, not audio.`, `${hx(rest)} konumunda “TAG” var ve yalnızca ${size(t, n)} kalmış: yarıda kesilmiş bir ID3v1 etiketi, ses değil.`)
      : part(rest, n)
        ? t(`The audio ends ${size(t, n)} into another frame header, which takes 4: that frame is cut off.`, `Ses, 4 byte’lık bir sonraki çerçeve başlığının yalnızca ${size(t, n)}’ını içeriyor: o çerçeve kesik.`)
        : t(`No valid frame header starts at ${hx(rest)}, and scanning on finds none: the last ${size(t, n)} before ${hx(end)} are not audio.`, `${hx(rest)} konumunda geçerli bir çerçeve başlığı yok; ileriye taramak da bulmuyor: ${hx(end)} öncesindeki son ${size(t, n)} ses değil.`)]);
  }
  done();
}
