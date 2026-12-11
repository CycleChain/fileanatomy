import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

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
    if (flags & 0x40) fl.push(t('extended header', 'genişletilmiş başlık'));
    if (flags & 0x20) fl.push(t('experimental', 'deneysel'));
    if (footer) fl.push(t('footer', 'alt bilgi'));
    B.add(5, 1, 'hdr', t('Flags', 'Bayraklar'), hx(flags) + (fl.length ? ' · ' + fl.join(', ') : ''), t('Bit 7 unsynchronisation, bit 6 extended header, bit 5 experimental, bit 4 footer (2.4).', 'Bit 7 eşzamansızlaştırma, bit 6 genişletilmiş başlık, bit 5 deneysel, bit 4 alt bilgi (2.4).'));
    B.add(6, 4, 'len', t('Tag size', 'Etiket boyutu'), by(size), t('Syncsafe integer: 7 bits per byte, so the size never contains a false MPEG sync. Excludes the 10-byte header.', 'Syncsafe tamsayı: byte başına 7 bit, böylece boyut sahte bir MPEG eşlemesi içermez. 10 byte’lık başlık hariçtir.'));
    // shortcut: unsynchronised tags are mapped as stored, without undoing the 0xFF 0x00 escaping
    let q = 10;
    if (flags & 0x40 && q + 4 <= bodyEnd) {
      const xs = major >= 4 ? syncsafe(b, q) : r.u32(q) + 4;
      B.group(t('Extended header', 'Genişletilmiş başlık'));
      q = B.add(q, Math.max(4, Math.min(xs, bodyEnd - q)), 'hdr', t('Extended header', 'Genişletilmiş başlık'), by(xs), t('Optional CRC and tag restrictions.', 'İsteğe bağlı CRC ve etiket kısıtlamaları.'));
    }
    const v2 = major <= 2;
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

  const MODES = ['stereo', t('joint stereo', 'birleşik stereo'), t('dual channel', 'çift kanal'), 'mono'];
  let i = 0;
  while (p + 4 <= audioEnd && i < MAX_FRAMES) {
    const f = frameAt(b, p);
    if (!f) {
      let q = p + 1;
      while (q + 4 <= audioEnd && !(b[q] === 0xff && frameAt(b, q))) q++;
      if (q + 4 > audioEnd) q = audioEnd;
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
    B.add(p + 2, 1, 'hdr', t('Bitrate / sample rate', 'Bit hızı / örnekleme hızı'), `${f.kbps} kbps · ${f.hz} Hz${f.pad ? t(' · padded', ' · dolgulu') : ''}`, t('4 bits bitrate index, 2 bits sample rate index, padding bit (one extra slot), private bit.', '4 bit bit hızı indeksi, 2 bit örnekleme hızı indeksi, dolgu biti (bir ek yuva), özel bit.'));
    B.add(p + 3, 1, 'hdr', t('Channel mode', 'Kanal kipi'), MODES[f.mode], t('2 bits channel mode, 2 bits mode extension, copyright, original, 2 bits emphasis.', '2 bit kanal kipi, 2 bit kip uzantısı, telif, orijinal, 2 bit vurgu.'));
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
      let o = q + 8;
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
  } else if (p < audioEnd) {
    let n = 0;
    let q = p;
    for (let f = frameAt(b, q); f && q + f.len <= audioEnd; f = frameAt(b, q)) (q += f.len), n++;
    B.group(t('Remaining frames', 'Kalan çerçeveler'));
    // shortcut: frames past MAX_FRAMES are one field, upgrade with paging in the viewer
    B.add(p, audioEnd - p, 'dat', t('Remaining frames', 'Kalan çerçeveler'), `${by(audioEnd - p)} · ${n}+ ${t('frames', 'çerçeve')}`, t(`Only the first ${MAX_FRAMES} frames are mapped one by one.`, `Yalnızca ilk ${MAX_FRAMES} çerçeve tek tek gösterilir.`));
  }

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
    B.add(o + 127, 1, 'hdr', t('Genre', 'Tür'), b[o + 127] === 255 ? t('255 · none', '255 · yok') : b[o + 127], t('Index into the fixed ID3v1 genre list; 255 means none.', 'Sabit ID3v1 tür listesinde indeks; 255 yok demektir.'));
  }
}
