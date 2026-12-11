import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Builder } from '../core/model';

const MAX_BLOCKS = 1000;
const MAX_SEEKPOINTS = 1000;
const MAX_COMMENTS = 1000;
/** Frames mapped one by one; the rest of the stream becomes one field. */
const MAX_FRAMES = 5000;
/** Longest search for the next frame when STREAMINFO gives no maximum frame size. */
const MAX_FRAME_SCAN = 1 << 21;
const TEXT_PEEK = 400;

const CRC8 = new Uint8Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 0x80 ? (n << 1) ^ 0x07 : n << 1;
  return n;
});
const CRC16 = new Uint16Array(256).map((_, n) => {
  let c = n << 8;
  for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x8005 : c << 1;
  return c;
});

const blockTypes = (t: T): Record<number, [string, string]> => ({
  0: ['STREAMINFO', t('Stream properties: block sizes, sample rate, channels, length and MD5 of the decoded audio. Always first.', 'Akış özellikleri: blok boyutları, örnekleme hızı, kanallar, uzunluk ve çözülmüş sesin MD5’i. Her zaman ilk sıradadır.')],
  1: ['PADDING', t('Zero bytes reserved so tags can grow without rewriting the file.', 'Etiketler dosyayı yeniden yazmadan büyüyebilsin diye ayrılmış sıfır byte’lar.')],
  2: ['APPLICATION', t('Data for a specific application, identified by a registered 4-byte ID.', 'Kayıtlı 4 byte’lık kimlikle belirtilen bir uygulamaya özel veri.')],
  3: ['SEEKTABLE', t('Seek points: sample numbers and their byte offsets for fast seeking.', 'Arama noktaları: hızlı atlama için örnek numaraları ve byte ofsetleri.')],
  4: ['VORBIS_COMMENT', t('Tags as NAME=value pairs (Vorbis comment, little-endian lengths).', 'NAME=değer çiftleri hâlinde etiketler (Vorbis comment, little-endian uzunluklar).')],
  5: ['CUESHEET', t('CD cue sheet: tracks and index points.', 'CD işaret sayfası: parçalar ve indeks noktaları.')],
  6: ['PICTURE', t('Embedded picture such as cover art.', 'Kapak resmi gibi gömülü görsel.')],
});

const pictureTypes = (t: T) => [
  t('other', 'diğer'),
  t('32×32 file icon', '32×32 dosya simgesi'),
  t('other file icon', 'diğer dosya simgesi'),
  t('front cover', 'ön kapak'),
  t('back cover', 'arka kapak'),
  t('leaflet page', 'broşür sayfası'),
  t('media', 'medya'),
  t('lead artist', 'baş sanatçı'),
  t('artist', 'sanatçı'),
  t('conductor', 'şef'),
  t('band', 'grup'),
  t('composer', 'besteci'),
  t('lyricist', 'söz yazarı'),
  t('recording location', 'kayıt yeri'),
  t('during recording', 'kayıt sırasında'),
  t('during performance', 'performans sırasında'),
  t('video screen capture', 'video ekran görüntüsü'),
  t('a bright coloured fish', 'parlak renkli bir balık'),
  t('illustration', 'çizim'),
  t('band logo', 'grup logosu'),
  t('publisher logo', 'yayıncı logosu'),
];

const BS = [0, 192, 576, 1152, 2304, 4608, -8, -16, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768];
const SR = [0, 88200, 176400, 192000, 8000, 16000, 22050, 24000, 32000, 44100, 48000, 96000, -1, -2, -3, 0];
const BITS = [0, 8, 12, 0, 16, 20, 24, 32];

interface Head {
  /** Header length including the CRC-8 byte. */
  n: number;
  num: number;
  numLen: number;
  bs: number;
  sr: number;
}

/** Parses and CRC-checks a frame header at p; null when it is not one. */
function head(b: Uint8Array, p: number): Head | null {
  if (p + 6 > b.length || b[p] !== 0xff || (b[p + 1]! & 0xfe) !== 0xf8) return null;
  const bsc = b[p + 2]! >> 4;
  const src = b[p + 2]! & 15;
  const ch = b[p + 3]! >> 4;
  if (bsc === 0 || src === 15 || ch > 10 || ((b[p + 3]! >> 1) & 7) === 3 || b[p + 3]! & 1) return null;
  // coded number: UTF-8 style, up to 7 bytes (36 bits)
  const c0 = b[p + 4]!;
  let extra = 0;
  if (c0 < 0x80) extra = 0;
  else if (c0 >= 0xc0 && c0 < 0xe0) extra = 1;
  else if (c0 >= 0xe0 && c0 < 0xf0) extra = 2;
  else if (c0 >= 0xf0 && c0 < 0xf8) extra = 3;
  else if (c0 >= 0xf8 && c0 < 0xfc) extra = 4;
  else if (c0 >= 0xfc && c0 < 0xfe) extra = 5;
  else if (c0 === 0xfe) extra = 6;
  else return null;
  let num = extra ? c0 & (0x7f >> (extra + 1)) : c0;
  let q = p + 5;
  if (q + extra > b.length) return null;
  for (let i = 0; i < extra; i++, q++) {
    if ((b[q]! & 0xc0) !== 0x80) return null;
    num = num * 64 + (b[q]! & 0x3f);
  }
  let bs = BS[bsc]!;
  const bsLen = bs === -8 ? 1 : bs === -16 ? 2 : 0;
  let sr = SR[src]!;
  const srLen = sr === -1 ? 1 : sr < -1 ? 2 : 0;
  if (q + bsLen + srLen + 1 > b.length) return null;
  if (bsLen) bs = (bsLen === 1 ? b[q]! : (b[q]! << 8) | b[q + 1]!) + 1;
  q += bsLen;
  if (srLen) {
    const v = srLen === 1 ? b[q]! : (b[q]! << 8) | b[q + 1]!;
    sr = sr === -1 ? v * 1000 : sr === -2 ? v : v * 10;
  }
  q += srLen;
  let c = 0;
  for (let i = p; i < q; i++) c = CRC8[c ^ b[i]!]!;
  if (c !== b[q]) return null;
  return { n: q + 1 - p, num, numLen: extra + 1, bs, sr };
}

export function flac(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const le = reader(b, true);
  const BT = blockTypes(t);
  const ok = (v: boolean) => (v ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR'));
  const BLOCK_BITS = [
    { at: 7, name: t('Last block', 'Son blok'), desc: t('Set on the last metadata block; audio frames follow it.', 'Son meta veri bloğunda 1; ardından ses çerçeveleri gelir.') },
    { at: 0, w: 7, name: t('Block type', 'Blok türü'), vals: Object.fromEntries(Object.entries(BT).map(([k, v]) => [k, v[0]])) },
  ];
  // frame header, RFC 9639 §9.1
  const SYNC_BITS = [
    { at: 2, w: 14, name: t('Sync code', 'Eşleme kodu'), desc: t('Always 0b11111111111110.', 'Her zaman 0b11111111111110.') },
    { at: 1, name: t('Reserved', 'Ayrılmış'), desc: t('Must be 0.', '0 olmalı.') },
    { at: 0, name: t('Blocking strategy', 'Blok stratejisi'), vals: { 0: t('fixed block size', 'sabit blok boyutu'), 1: t('variable block size', 'değişken blok boyutu') } },
  ];
  const code = (a: number[], tail: Record<number, string>) => ({ ...Object.fromEntries(a.flatMap((v, i) => (v > 0 ? [[i, String(v)]] : []))), ...tail });
  const SIZE_BITS = [
    { at: 4, w: 4, name: t('Block size code', 'Blok boyutu kodu'), vals: code(BS, { 6: t('8-bit value − 1 follows', '8 bit değer − 1 izliyor'), 7: t('16-bit value − 1 follows', '16 bit değer − 1 izliyor') }) },
    { at: 0, w: 4, name: t('Sample rate code', 'Örnekleme hızı kodu'), vals: code(SR, { 0: t('from STREAMINFO', 'STREAMINFO’dan'), 12: t('8-bit kHz follows', '8 bit kHz izliyor'), 13: t('16-bit Hz follows', '16 bit Hz izliyor'), 14: t('16-bit tens of Hz follow', '16 bit onlarca Hz izliyor'), 15: t('forbidden', 'yasak') }) },
  ];
  const CH_BITS = [
    { at: 4, w: 4, name: t('Channel assignment', 'Kanal ataması'), vals: { ...Object.fromEntries([...Array(8)].map((_, i) => [i, t(`${i + 1} independent`, `${i + 1} bağımsız`)])), 8: t('left/side', 'sol/fark'), 9: t('side/right', 'fark/sağ'), 10: t('mid/side', 'orta/fark') } },
    { at: 1, w: 3, name: t('Sample size code', 'Örnek boyutu kodu'), vals: { ...code(BITS, {}), 0: t('from STREAMINFO', 'STREAMINFO’dan'), 3: t('reserved', 'ayrılmış') } },
    { at: 0, name: t('Reserved', 'Ayrılmış'), desc: t('Must be 0.', '0 olmalı.') },
  ];

  B.group(t('FLAC signature', 'FLAC imzası'));
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'fLaC', t('Every native FLAC stream starts with these 4 ASCII bytes.', 'Her yerel FLAC akışı bu 4 ASCII byte ile başlar.'));

  let streamRate = 0;
  let streamBits = 0;
  let maxFrame = 0;
  let minFrame = 0;
  let total = 0;
  let p = 4;
  for (let k = 0; k < MAX_BLOCKS && p + 4 <= b.length; k++) {
    const h = b[p]!;
    const type = h & 0x7f;
    const last = h >> 7;
    const n = (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!;
    const d = p + 4;
    const end = Math.min(b.length, d + n);
    const [name, desc] = BT[type] ?? [t(`Block type ${type}`, `Blok türü ${type}`), type === 127 ? t('Type 127 is invalid; it would clash with a frame sync code.', 'Tür 127 geçersizdir; çerçeve eşleme koduyla karışırdı.') : t('Reserved block type.', 'Ayrılmış blok türü.')];
    B.group(t(`${name} block`, `${name} bloğu`));
    B.add(p, 1, 'hdr', t('Last-block flag / type', 'Son blok bayrağı / tür'), `${last ? t('last', 'son') : t('more follow', 'devamı var')} · ${type} ${name}`, t('Bit 7 is set on the last metadata block; the low 7 bits give the block type. ', 'Bit 7 son meta veri bloğunda 1 olur; alt 7 bit blok türünü verir. ') + desc);
    B.bits(BLOCK_BITS);
    B.add(p + 1, 3, 'len', t('Block length', 'Blok uzunluğu'), by(n), t('24-bit big-endian size of the block data.', 'Blok verisinin 24 bit big-endian boyutu.'));

    if (type === 0 && n >= 34 && d + 34 <= b.length) {
      seq(r, B, d, [
        ['minb', 2, 'hdr', t('Minimum block size', 'En küçük blok boyutu'), (x) => x + t(' samples', ' örnek')],
        ['maxb', 2, 'hdr', t('Maximum block size', 'En büyük blok boyutu'), (x) => x + t(' samples', ' örnek'), t('Equal minimum and maximum means a fixed block size.', 'En küçük ve en büyük eşitse blok boyutu sabittir.')],
      ]);
      const f24 = (o: number) => (b[o]! << 16) | (b[o + 1]! << 8) | b[o + 2]!;
      maxFrame = f24(d + 7);
      minFrame = f24(d + 4);
      B.add(d + 4, 3, 'len', t('Minimum frame size', 'En küçük çerçeve boyutu'), by(f24(d + 4)), t('0 means unknown.', '0 bilinmiyor demektir.'));
      B.add(d + 7, 3, 'len', t('Maximum frame size', 'En büyük çerçeve boyutu'), by(maxFrame), t('0 means unknown.', '0 bilinmiyor demektir.'));
      const x = d + 10;
      streamRate = (b[x]! << 12) | (b[x + 1]! << 4) | (b[x + 2]! >> 4);
      const ch = ((b[x + 2]! >> 1) & 7) + 1;
      streamBits = (((b[x + 2]! & 1) << 4) | (b[x + 3]! >> 4)) + 1;
      total = (b[x + 3]! & 15) * 2 ** 32 + r.u32(x + 4);
      const secs = streamRate ? ` · ${(total / streamRate).toFixed(3)} s` : '';
      B.add(x, 8, 'hdr', t('Stream properties', 'Akış özellikleri'), `${streamRate} Hz · ${ch} ${t('ch', 'kanal')} · ${streamBits} bit · ${total} ${t('samples', 'örnek')}${secs}`, t('Bit-packed: 20 bits sample rate, 3 bits channels − 1, 5 bits bits per sample − 1, 36 bits total samples per channel (0 = unknown).', 'Bit düzeyinde paketli: 20 bit örnekleme hızı, 3 bit kanal − 1, 5 bit örnek başına bit − 1, 36 bit kanal başına toplam örnek (0 = bilinmiyor).'));
      B.bits([
        { at: 44, w: 20, name: t('Sample rate', 'Örnekleme hızı'), desc: t('In Hz.', 'Hz cinsinden.') },
        { at: 41, w: 3, name: t('Channels − 1', 'Kanal − 1') },
        { at: 36, w: 5, name: t('Bits per sample − 1', 'Örnek başına bit − 1') },
        { at: 0, w: 36, name: t('Total samples', 'Toplam örnek'), desc: t('Per channel; 0 means unknown.', 'Kanal başına; 0 bilinmiyor demektir.') },
      ], false);
      const md5 = Array.from(b.subarray(d + 18, d + 34), (c) => c.toString(16).padStart(2, '0')).join('');
      B.add(d + 18, 16, 'chk', 'MD5', md5, t('MD5 of the decoded samples; lets a decoder verify the whole stream. All zeros means not set.', 'Çözülmüş örneklerin MD5’i; çözücü tüm akışı bununla doğrular. Tamamı sıfırsa ayarlanmamıştır.'));
      if (n > 34) B.add(d + 34, n - 34, 'dat', t('Extra data', 'Fazla veri'), by(n - 34));
    } else if (type === 3) {
      let q = d;
      for (let i = 0; i < MAX_SEEKPOINTS && q + 18 <= end; i++, q += 18) {
        const ph = r.u32(q) === 0xffffffff && r.u32(q + 4) === 0xffffffff;
        B.add(q, 8, 'hdr', t(`Seek point ${i + 1} · sample`, `Arama noktası ${i + 1} · örnek`), ph ? t('placeholder', 'yer tutucu') : r.big(q), t('First sample of the target frame. 0xFFFFFFFFFFFFFFFF marks an unused placeholder.', 'Hedef çerçevenin ilk örneği. 0xFFFFFFFFFFFFFFFF kullanılmayan yer tutucudur.'));
        B.add(q + 8, 8, 'len', t(`Seek point ${i + 1} · offset`, `Arama noktası ${i + 1} · ofset`), hx(r.big(q + 8)), t('Byte offset of the target frame from the first frame header.', 'Hedef çerçevenin ilk çerçeve başlığına göre byte ofseti.'));
        B.add(q + 16, 2, 'hdr', t(`Seek point ${i + 1} · samples`, `Arama noktası ${i + 1} · örnek sayısı`), r.u16(q + 16), t('Samples in the target frame.', 'Hedef çerçevedeki örnek sayısı.'));
      }
      if (q < end) B.add(q, end - q, 'dat', t('More seek points', 'Diğer arama noktaları'), by(end - q));
    } else if (type === 4 && n >= 8) {
      let q = d;
      const str = (name: string, desc: string) => {
        if (q + 4 > end) return false;
        const L = le.u32(q);
        B.add(q, 4, 'len', t('Length', 'Uzunluk'), by(L), t('32-bit little-endian, unlike the rest of FLAC.', 'FLAC’ın geri kalanının aksine 32 bit little-endian.'));
        q += 4;
        const z = Math.min(end, q + L);
        if (z > q) B.add(q, z - q, 'str', name, r.utf(q, Math.min(z - q, TEXT_PEEK)), desc);
        q = z;
        return true;
      };
      str(t('Vendor string', 'Üretici dizgesi'), t('Name and version of the encoder library.', 'Kodlayıcı kütüphanenin adı ve sürümü.'));
      if (q + 4 <= end) {
        const count = le.u32(q);
        B.add(q, 4, 'len', t('Comment count', 'Yorum sayısı'), count, t('Number of NAME=value comments that follow.', 'Ardından gelen NAME=değer yorumlarının sayısı.'));
        q += 4;
        for (let i = 0; i < count && i < MAX_COMMENTS && q < end; i++) if (!str(t('Comment', 'Yorum'), t('Field name, “=”, UTF-8 value. Names are case-insensitive ASCII.', 'Alan adı, “=”, UTF-8 değer. Adlar büyük/küçük harf duyarsız ASCII’dir.'))) break;
      }
      if (q < end) B.add(q, end - q, 'dat', t('Remaining data', 'Kalan veri'), by(end - q));
    } else if (type === 6 && n >= 32) {
      let q = d;
      const PT = pictureTypes(t);
      const u32 = (name: string, fmt: (x: number) => string, desc = '', kind: 'hdr' | 'len' = 'len') => {
        if (q + 4 > end) return -1;
        const x = r.u32(q);
        B.add(q, 4, kind, name, fmt(x), desc);
        q += 4;
        return x;
      };
      const txt = (name: string) => {
        const L = u32(t(name + ' length', name + ' uzunluğu'), by);
        if (L < 0) return;
        const z = Math.min(end, q + L);
        if (z > q) B.add(q, z - q, 'str', name, r.utf(q, Math.min(z - q, TEXT_PEEK)));
        q = z;
      };
      u32(t('Picture type', 'Resim türü'), (x) => x + ' · ' + (PT[x] ?? t('reserved', 'ayrılmış')), t('ID3v2 APIC picture type; 3 is the front cover.', 'ID3v2 APIC resim türü; 3 ön kapaktır.'), 'hdr');
      txt('MIME');
      txt(t('Description', 'Açıklama'));
      u32(t('Width', 'Genişlik'), (x) => x + ' px');
      u32(t('Height', 'Yükseklik'), (x) => x + ' px');
      u32(t('Colour depth', 'Renk derinliği'), (x) => x + ' bit');
      u32(t('Palette colours', 'Palet renkleri'), String, t('0 for non-indexed pictures.', 'Paletsiz görsellerde 0.'));
      const L = u32(t('Picture data length', 'Resim verisi uzunluğu'), by);
      if (L > 0) q = B.add(q, Math.min(L, end - q), 'dat', t('Picture data', 'Resim verisi'), by(L), t('The image file itself (JPEG, PNG…).', 'Görsel dosyanın kendisi (JPEG, PNG…).'));
      if (q < end) B.add(q, end - q, 'dat', t('Remaining data', 'Kalan veri'), by(end - q));
    } else if (type === 2 && n >= 4 && d + 4 <= b.length) {
      B.add(d, 4, 'hdr', t('Application ID', 'Uygulama kimliği'), r.str(d, 4), t('Registered with xiph.org.', 'xiph.org’da kayıtlıdır.'));
      if (n > 4) B.add(d + 4, n - 4, 'dat', t('Application data', 'Uygulama verisi'), by(n - 4));
    } else if (n) B.add(d, n, 'dat', type === 1 ? t('Padding', 'Dolgu') : t('Block data', 'Blok verisi'), by(n), desc);
    // shortcut: CUESHEET contents are one field, upgrade when cue sheets need a per-track view
    p = d + n;
    if (last) break;
    // the file ends before the block marked last
    if (p + 4 > b.length) B.short(Math.min(p, b.length));
  }
  if (p > b.length) B.short(b.length);

  // Frames: the next frame starts where a valid header (CRC-8) follows bytes whose CRC-16 matches.
  const scan = maxFrame ? maxFrame + 64 : MAX_FRAME_SCAN;
  const chName = (c: number) => (c < 8 ? `${c + 1} ${c ? t('channels', 'kanal') : t('channel', 'kanal')}${t(', independent', ', bağımsız')}` : [t('left/side', 'sol/fark'), t('side/right', 'fark/sağ'), t('mid/side', 'orta/fark')][c - 8]!);
  let s = p;
  let h = head(b, s);
  if (!h && s < b.length) {
    let j = s + 1;
    while (j < b.length && !(b[j] === 0xff && head(b, j))) j++;
    B.group(t('Unparsed data', 'Ayrıştırılmamış veri'));
    B.add(s, j - s, 'dat', t('Unparsed data', 'Ayrıştırılmamış veri'), by(j - s), t('Bytes after the metadata that do not start with a valid frame header: junk or a damaged frame.', 'Meta veriden sonra geçerli bir çerçeve başlığıyla başlamayan byte’lar: çöp ya da bozuk çerçeve.'));
    s = j;
    h = head(b, s);
  }
  let i = 0;
  let seen = 0;
  // CRC-16 search can rescan bytes after false syncs; once this budget is spent, the first valid header wins
  let budget = 4 * b.length + MAX_FRAME_SCAN;
  for (; h && i < MAX_FRAMES; i++) {
    let crc = 0;
    for (let k = s; k < s + h.n; k++) crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >> 8) ^ b[k]!]!;
    let k = s + h.n;
    let first = -1;
    let next = -1;
    let nh: Head | null = null;
    const lim = Math.min(b.length - 1, s + scan);
    for (let j = s + h.n + 2; j < lim; j++) {
      for (; k < j - 2; k++) crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >> 8) ^ b[k]!]!;
      if (first >= 0 && budget <= 0) break;
      if (b[j] !== 0xff || (b[j + 1]! & 0xfe) !== 0xf8) continue;
      const c = head(b, j);
      if (!c) continue;
      if (((b[j - 2]! << 8) | b[j - 1]!) === crc) {
        next = j;
        nh = c;
        break;
      }
      if (first < 0) first = j;
    }
    budget -= k - s;
    let end = next;
    if (end < 0) {
      if (first >= 0 && budget <= 0) end = first;
      else if (s + scan >= b.length - 1) {
        // last frame: runs to the end of the file
        budget -= b.length - 2 - k;
        for (; k < b.length - 2; k++) crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >> 8) ^ b[k]!]!;
        end = first >= 0 && b.length >= 2 && ((b[b.length - 2]! << 8) | b[b.length - 1]!) !== crc ? first : b.length;
      } else end = first;
      if (end > 0 && end < b.length) nh = head(b, end);
    }
    if (end < 0) {
      B.group(t('Unparsed data', 'Ayrıştırılmamış veri'));
      B.add(s, b.length - s, 'dat', t('Unparsed data', 'Ayrıştırılmamış veri'), by(b.length - s), t('No valid frame boundary was found within the maximum frame size.', 'En büyük çerçeve boyutu içinde geçerli bir çerçeve sınırı bulunamadı.'));
      s = b.length;
      break;
    }
    const mid = s + h.n;
    const fe = end;
    let fcrc = 0;
    if (fe - 2 >= mid) for (let q = s; q < fe - 2; q++) fcrc = ((fcrc << 8) & 0xffff) ^ CRC16[(fcrc >> 8) ^ b[q]!]!;

    B.group(t(`Frame ${i + 1}`, `Çerçeve ${i + 1}`));
    const fixed = (b[s + 1]! & 1) === 0;
    B.add(s, 2, 'sig', t('Sync code', 'Eşleme kodu'), hx(r.u16(s)) + ' · ' + (fixed ? t('fixed block size', 'sabit blok boyutu') : t('variable block size', 'değişken blok boyutu')), t('14-bit sync 0b11111111111110, a reserved 0 bit, then the blocking strategy bit.', '14 bit eşleme 0b11111111111110, ayrılmış bir 0 biti, ardından blok stratejisi biti.'));
    B.bits(SYNC_BITS, false);
    B.add(s + 2, 1, 'hdr', t('Block size / sample rate', 'Blok boyutu / örnekleme hızı'), `${h.bs} ${t('samples', 'örnek')} · ${h.sr || streamRate} Hz`, t('High nibble codes the block size, low nibble the sample rate (0 = take it from STREAMINFO). Codes 6, 7, 12–14 store the value after the coded number.', 'Üst dörtlü blok boyutunu, alt dörtlü örnekleme hızını kodlar (0 = STREAMINFO’dan al). 6, 7, 12–14 kodlarında değer kodlu numaradan sonra gelir.'));
    B.bits(SIZE_BITS);
    const bits = BITS[(b[s + 3]! >> 1) & 7] || streamBits;
    B.add(s + 3, 1, 'hdr', t('Channels / sample size', 'Kanallar / örnek boyutu'), `${chName(b[s + 3]! >> 4)} · ${bits} bit`, t('High nibble: channel assignment (8–10 are stereo decorrelation modes). Next 3 bits: sample size code. Last bit reserved.', 'Üst dörtlü: kanal ataması (8–10 stereo ilinti giderme kipleri). Sonraki 3 bit: örnek boyutu kodu. Son bit ayrılmıştır.'));
    B.bits(CH_BITS);
    B.add(s + 4, h.numLen, 'hdr', fixed ? t('Frame number', 'Çerçeve numarası') : t('Sample number', 'Örnek numarası'), h.num, t('UTF-8 style variable-length number, 1 to 7 bytes.', 'UTF-8 benzeri değişken uzunluklu sayı, 1–7 byte.'));
    const extra = h.n - 5 - h.numLen;
    if (extra > 0) B.add(s + 4 + h.numLen, extra, 'hdr', t('Explicit block size / rate', 'Açık blok boyutu / hız'), extra + ' byte', t('Block size − 1 and/or sample rate stored outside the code table.', 'Kod tablosunun dışında saklanan blok boyutu − 1 ve/veya örnekleme hızı.'));
    B.add(s + h.n - 1, 1, 'chk', 'CRC-8', hx(b[s + h.n - 1]!) + t(' · valid', ' · doğru'), t('CRC-8 (polynomial 0x07) of the frame header. This site recomputes it to find frames.', 'Çerçeve başlığının CRC-8’i (polinom 0x07). Bu site çerçeveleri bulmak için yeniden hesaplar.'));
    if (fe - 2 > mid) B.add(mid, fe - 2 - mid, 'dat', t('Subframes', 'Alt çerçeveler'), by(fe - 2 - mid), t('One subframe per channel: constant, verbatim, fixed or LPC prediction plus Rice-coded residual.', 'Kanal başına bir alt çerçeve: sabit, olduğu gibi, sabit ya da LPC tahmini ile Rice kodlu artık.'));
    seen += h.bs;
    // the last frame is cut when STREAMINFO promises more samples or it is smaller than any frame
    const cut = fe >= b.length && (seen < total || fe - s < minFrame);
    const c = fe - 2 >= mid ? r.u16(fe - 2) : fcrc;
    if (fe - 2 >= mid) B.add(fe - 2, 2, 'chk', 'CRC-16', hx(c) + ok(c === fcrc), t('CRC-16 (polynomial 0x8005) of the whole frame before it. This site recomputes and compares it.', 'Kendinden önceki tüm çerçevenin CRC-16’sı (polinom 0x8005). Bu site yeniden hesaplayıp karşılaştırır.'));
    if (c !== fcrc) B.bad(cut);
    else if (cut) B.short(b.length);
    if (fe >= b.length) {
      s = fe;
      break;
    }
    s = fe;
    h = nh;
  }
  // STREAMINFO promises samples but the file ends right after the metadata
  if (!i && total && p >= b.length) B.short(b.length);
  if (i >= MAX_FRAMES && s < b.length) {
    B.group(t('Remaining frames', 'Kalan çerçeveler'));
    // shortcut: frames past MAX_FRAMES are one field, upgrade with paging in the viewer
    B.add(s, b.length - s, 'dat', t('Remaining frames', 'Kalan çerçeveler'), by(b.length - s), t(`Only the first ${MAX_FRAMES} frames are mapped one by one.`, `Yalnızca ilk ${MAX_FRAMES} çerçeve tek tek gösterilir.`));
  }
}
