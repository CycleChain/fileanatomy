import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Builder } from '../core/model';
import { id3End, id3Size, id3Tag } from './id3';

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

/** How many of the `count` comments listed from q on lie whole before `end`. */
function comments(b: Uint8Array, q: number, end: number, count: number) {
  const le = reader(b, true);
  let i = 0;
  for (; i < count && q + 4 <= end && q + 4 + le.u32(q) <= end; i++) q += 4 + le.u32(q);
  return i;
}

interface Blk { p: number; type: number; last: boolean; n: number }
interface Frame { s: number; h: Head; fe: number; ok: boolean }
/** What the parse found, for the read-order tour. */
interface Walk {
  /** Where “fLaC” stands: 0, or the end of the ID3v2 tags in front of it. */
  base: number;
  /** The first frame larger than the STREAMINFO maximum allows. */
  big?: number;
  blocks: Blk[];
  /** Where the metadata walk ended. */
  metaEnd: number;
  /** How far ahead the next frame is searched for. */
  scan: number;
  /** Where the first valid frame header was found after bytes that are not one. */
  junk?: number;
  head?: { s: number; h: Head };
  first?: Frame;
  second?: Frame;
  last?: Frame;
  count: number;
  seen: number;
  /** A frame header with no frame end found after it. */
  lost?: number;
  /** Where the frame walk stopped at MAX_FRAMES. */
  cap?: number;
}

/** Metadata blocks the tour names one by one before it sums up the rest. */
const TOUR_BLOCKS = 8;
/** Characters of a tag the tour quotes. */
const TOUR_TEXT = 60;

/** Records how a decoder walks the file: metadata blocks by their lengths, then frame by frame. */
function tour(b: Uint8Array, B: Builder, w: Walk) {
  const { t } = B;
  const len = b.length;
  const r = reader(b, false);
  const le = reader(b, true);
  const BT = blockTypes(t);
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const secs = (n: number, rate: number) => {
    const x = n / rate;
    const v = String(Number(x.toPrecision(4)));
    return `${num(n)} / ${num(rate)} ${Number(v) === x ? '=' : '≈'} ${t(v, v.replace('.', ','))} ${t('s', 'saniye')}`;
  };
  /** A byte value as two hex digits. */
  const hb = (v: number) => '0x' + v.toString(16).toUpperCase().padStart(2, '0');
  const quote = (o: number, n: number) => `“${r.utf(o, Math.max(0, Math.min(n, TOUR_TEXT, len - o)))}${n > TOUR_TEXT ? '…' : ''}”`;
  const { blocks } = w;

  const { base } = w;
  const si = blocks[0]?.type === 0 && blocks[0].n >= 34 && base + 42 <= len;
  // the packed rate, channels, bits and total of STREAMINFO, 10 bytes into its data
  const x = base + 18;
  const rate = si ? (b[x]! << 12) | (b[x + 1]! << 4) | (b[x + 2]! >> 4) : 0;
  const bits = si ? (((b[x + 2]! & 1) << 4) | (b[x + 3]! >> 4)) + 1 : 0;
  const total = si ? (b[x + 3]! & 15) * 2 ** 32 + r.u32(x + 4) : 0;
  const late = blocks.some((x, k) => k && x.type === 0);
  const lacks = late ? t('which is not the first block here, so a strict reader rejects the file', 'ama STREAMINFO burada ilk blok değil; katı bir okuyucu dosyayı reddeder')
    : blocks[0]?.type === 0 ? t('which is too short here to give it', 'ama STREAMINFO burada bunu veremeyecek kadar kısa') : t('which this file lacks', 'bu dosyada yok');

  if (base) B.step(0, base, t(
    `The file starts with “ID3”, not with “fLaC”: an ID3v2 tag that a tagging program put there. FLAC does not define it, but common players step over it by its size. ${id3Size(b) < base ? 'Another tag follows; the tags end' : 'It ends'} at ${hx(base)}, and the FLAC stream starts there.`,
    `Dosya “fLaC” ile değil “ID3” ile başlıyor: bir etiketleme programının koyduğu ID3v2 etiketi. FLAC onu tanımlamaz, ama yaygın oynatıcılar boyutuna bakarak atlar. ${id3Size(b) < base ? 'Ardından bir etiket daha geliyor; etiketler' : 'Etiket'} ${hx(base)} konumunda biter ve FLAC akışı orada başlar.`,
  ));
  B.step(base, 4, t(
    'Check the first 4 bytes of the stream for “fLaC”. Metadata blocks follow, each with a 4-byte header: bit 7 of its first byte marks the last block, the low 7 bits give the type, and the next 3 bytes give the length of its data, big-endian.',
    'Akışın ilk 4 byte’ının “fLaC” olduğunu denetle. Ardından meta veri blokları gelir; her birinin 4 byte’lık başlığında ilk byte’ın 7. biti son bloğu işaretler, alt 7 bit türü, sonraki 3 byte da verinin uzunluğunu big-endian olarak verir.',
  ) + (blocks.length ? '' : t(' The file ends before the first block header: there is no metadata and no audio.', ' Dosya ilk blok başlığından önce bitiyor: ne meta veri ne de ses var.')));

  const next = ({ p, n, last }: Blk) => {
    const z = p + 4 + n;
    const sum = `${hx(p)} + 4 + ${num(n)} = ${hx(z)}`;
    if (z > len) return t(
      `It ends at ${sum}, past the end of the file at ${hx(len)}: the length is wrong or the file was cut short, and the walk cannot go on.`,
      `Bitişi: ${sum}; dosya ise ${hx(len)} konumunda bitiyor: ya uzunluk yanlış ya da dosya yarıda kesilmiş; okuma sürdürülemez.`,
    );
    if (last) return z < len
      ? t(`It is marked last, so the audio frames start where it ends: ${sum}.`, `Son blok olarak işaretli; ses çerçeveleri onun bittiği yerde başlar: ${sum}.`)
      : t(`It is marked last and ends at ${sum}, the end of the file: there are no audio frames`, `Son blok olarak işaretli ve ${sum} konumunda, dosyanın sonunda bitiyor: ses çerçevesi yok`)
        + (total ? t(`, though STREAMINFO promises ${num(total)} samples per channel. The file was cut short.`, `; oysa STREAMINFO kanal başına ${num(total)} örnek bildiriyor. Dosya yarıda kesilmiş.`) : '.');
    if (z + 4 > len) return t(
      `The next block header would be at ${sum}, but ${z === len ? 'the file ends there' : `only ${size(t, len - z)} ${len - z === 1 ? 'remains' : 'remain'} there`}. No block was marked last, so the file has no audio frames.`,
      `Sonraki blok başlığı ${sum} konumunda olmalıydı, ama ${z === len ? 'dosya orada bitiyor' : `orada yalnızca ${size(t, len - z)} kalıyor`}. Hiçbir blok son olarak işaretlenmemiş; dosyada ses çerçevesi yok.`,
    );
    return t(`The next block header is at ${sum}.`, `Sonraki blok başlığı: ${sum}.`);
  };
  const label = (type: number) => BT[type] ? t(`${BT[type]![0]} block`, `${BT[type]![0]} bloğu`) : t(`Block of type ${type}`, `${type} türünde blok`);
  const what = (k: number, { type, n }: Blk) => {
    if (type === 0) return k ? (blocks[0]!.type === 0 ? t('A second STREAMINFO is not allowed; a reader steps over it.', 'İkinci bir STREAMINFO’ya izin yoktur; okuyucu onu atlar.')
      : t('STREAMINFO must be the first block, and here it comes later: a strict reader rejects the file.', 'STREAMINFO ilk blok olmalıdır, burada ise sonra geliyor: katı bir okuyucu dosyayı reddeder.'))
      : si ? t('A decoder reads it first: it holds what frame headers may leave out.', 'Çözücü onu ilk okur: çerçeve başlıklarının dışarıda bırakabildiği bilgiler buradadır.')
      : t('STREAMINFO needs 34 bytes, and they are not all here: the sample rate, channels and sample size of the stream stay unknown.', 'STREAMINFO için 34 byte gerekir; burada hepsi yok: akışın örnekleme hızı, kanal sayısı ve örnek boyutu bilinmiyor.');
    const first = k ? '' : t(`The first block must be STREAMINFO, but this one is type ${type}: the sample rate, channels and sample size of the stream stay unknown. `, `İlk blok STREAMINFO olmalıydı, ama bu ${type} türünde: akışın örnekleme hızı, kanal sayısı ve örnek boyutu bilinmiyor. `);
    const rest = n % 18;
    return first + ({
      1: t('Zero bytes kept free so tags can grow; step over them.', 'Etiketler büyüyebilsin diye boş bırakılmış sıfır byte’lar; üzerinden atla.'),
      2: t('Data for one application, named by a 4-byte ID; other readers step over it.', '4 byte’lık bir kimlikle anılan tek bir uygulamanın verisi; diğer okuyucular onu atlar.'),
      3: t(
        `${num(Math.floor(n / 18))} seek point${Math.floor(n / 18) === 1 ? '' : 's'} of 18 bytes${rest ? `, and ${size(t, rest)} left over` : ''}: a sample number, a byte offset from the first frame and a sample count each. A player that seeks keeps them; one that plays from the start steps over.`,
        `18’er byte’lık ${num(Math.floor(n / 18))} arama noktası${rest ? `, artan ${size(t, rest)}` : ''}: her biri bir örnek numarası, ilk çerçeveden byte ofseti ve örnek sayısıdır. Atlama yapan oynatıcı bunları saklar; baştan çalan atlar.`,
      ),
      4: t('Tags, with little-endian lengths unlike the rest of FLAC. A player that shows no tags steps over them.', 'Etiketler; FLAC’ın geri kalanının aksine uzunlukları little-endian. Etiket göstermeyen oynatıcı onları atlar.'),
      5: t('A cue sheet: the tracks and index points of a CD, or other marked places in the audio; a player steps over it.', 'Bir işaret sayfası: bir CD’nin parçaları ve indeks noktaları ya da seste işaretlenmiş başka yerler; oynatıcı onu atlar.'),
      6: t('An embedded picture such as cover art; a player that shows none steps over it.', 'Kapak resmi gibi gömülü bir görsel; görsel göstermeyen oynatıcı onu atlar.'),
      127: t('Type 127 is forbidden, as it could pass for a frame sync code: a strict reader rejects the file.', '127 türü yasaktır, çünkü çerçeve eşleme koduyla karışabilir: katı bir okuyucu dosyayı reddeder.'),
    }[type] ?? t('A reserved type: a reader steps over it by its length.', 'Ayrılmış bir tür: okuyucu uzunluğuna bakarak atlar.'));
  };

  const cap = blocks.length > TOUR_BLOCKS + 1 ? TOUR_BLOCKS : blocks.length;
  let tags = false;
  for (const [k, blk] of blocks.slice(0, cap).entries()) {
    const { p, type, n } = blk;
    const d = p + 4;
    B.step(p, 4, t(`${label(type)} at ${hx(p)}, ${size(t, n)} of data. `, `${hx(p)} konumunda ${label(type)}, ${size(t, n)} veri. `) + what(k, blk) + ' ' + next(blk));
    if (!k && si) {
      const minb = r.u16(d), maxb = r.u16(d + 2);
      B.step(d, 4, t(
        `Minimum block size ${num(minb)}, maximum ${num(maxb)} samples. ${minb === maxb ? `They are equal: every frame but the last holds ${num(minb)} samples.` : 'They differ, so frames may hold different numbers of samples.'}`,
        `En küçük blok boyutu ${num(minb)}, en büyüğü ${num(maxb)} örnek. ${minb === maxb ? `İkisi eşit: sonuncusu dışındaki her çerçeve ${num(minb)} örnek tutar.` : 'Farklılar; çerçevelerdeki örnek sayısı değişebilir.'}`,
      ));
      const f24 = (o: number) => (b[o]! << 16) | (b[o + 1]! << 8) | b[o + 2]!;
      const minf = f24(d + 4), maxf = f24(d + 7);
      const fs = (v: number) => (v ? size(t, v) : t('0 (unknown)', '0 (bilinmiyor)'));
      B.step(d + 4, 6, t(
        `Minimum frame size ${fs(minf)}, maximum ${fs(maxf)}. ${w.big !== undefined ? `But the frame at ${hx(w.big)} goes on past it, so the maximum is wrong and this site searches further for the next frame.` : maxf ? 'It tells a reader how much memory one packed frame can take, and how far to look for the next one.' : 'With no maximum, a reader cannot bound its search for the next frame.'}`,
        `En küçük çerçeve boyutu ${fs(minf)}, en büyüğü ${fs(maxf)}. ${w.big !== undefined ? `Ama ${hx(w.big)} konumundaki çerçeve bunu aşıyor; yani en büyük boyut yanlış ve bu site sonraki çerçeveyi daha ileride arar.` : maxf ? 'Okuyucuya paketli bir çerçevenin en çok ne kadar bellek tutacağını ve sonrakini ne kadar ileride arayacağını söyler.' : 'En büyük boyut bilinmeyince okuyucu sonraki çerçeve aramasını sınırlayamaz.'}`,
      ));
      const chm = (b[x + 2]! >> 1) & 7;
      B.step(x, 8, t(
        `Unpack the next 8 bytes bit by bit: sample rate (20 bits) ${num(rate)} Hz, channels (3 bits) ${chm} + 1 = ${chm + 1}, bits per sample (5 bits) ${bits - 1} + 1 = ${bits}, samples per channel (36 bits) ${num(total)}. ${!rate ? 'A sample rate of 0 is allowed only for non-audio data, and it gives no duration.' : total ? `Duration: ${secs(total, rate)}.` : 'A count of 0 means the length is unknown.'}`,
        `Sonraki 8 byte’ı bit bit aç: örnekleme hızı (20 bit) ${num(rate)} Hz, kanal (3 bit) ${chm} + 1 = ${chm + 1}, örnek başına bit (5 bit) ${bits - 1} + 1 = ${bits}, kanal başına örnek (36 bit) ${num(total)}. ${!rate ? 'Örnekleme hızı 0 yalnızca ses olmayan veride kullanılabilir; süre hesaplanamaz.' : total ? `Süre: ${secs(total, rate)}.` : 'Sayının 0 olması uzunluğun bilinmediği demektir.'}`,
      ));
      const md5 = b.subarray(d + 18, d + 34);
      const hex = Array.from(md5.subarray(0, 4), (c) => c.toString(16).padStart(2, '0')).join('');
      B.step(d + 18, 16, md5.every((c) => !c)
        ? t('MD5 of the decoded audio: all zeros, so the encoder did not set it and there is nothing to check.', 'Çözülmüş sesin MD5’i: tamamı sıfır; kodlayıcı onu ayarlamamış, denetlenecek bir şey yok.')
        : t(`MD5 of the decoded audio, ${hex}…: a decoder compares it after it has decoded every sample. This site does not decode the audio, so it does not check it.`, `Çözülmüş sesin MD5’i (${hex}…): çözücü her örneği çözdükten sonra onunla karşılaştırır. Bu site sesi çözmediği için onu denetlemez.`));
    }
    if (type === 4 && n >= 8 && !tags) {
      tags = true;
      const end = d + n;
      const L = d + 4 <= len ? le.u32(d) : -1;
      if (L < 0) continue;
      const v = d + 4 + L;
      B.step(d, 4, t(`Read the vendor length, 32-bit little-endian: ${num(L)}. `, `Üretici uzunluğunu oku, 32 bit little-endian: ${num(L)}. `) + (v > end
        ? t(`${hx(d + 4)} + ${num(L)} = ${hx(v)} runs past the end of the block at ${hx(end)}: the tags are damaged.`, `${hx(d + 4)} + ${num(L)} = ${hx(v)}, bloğun ${hx(end)} konumundaki sonunu aşıyor: etiketler bozuk.`)
        : t(`The vendor string ${quote(d + 4, L)} runs to ${hx(d + 4)} + ${num(L)} = ${hx(v)}.`, `Üretici dizgesi ${quote(d + 4, L)}, ${hx(d + 4)} + ${num(L)} = ${hx(v)} konumuna kadar sürer.`)
          + (v > len ? t(` The file ends before that, at ${hx(len)}.`, ` Dosya ondan önce, ${hx(len)} konumunda bitiyor.`) : '')));
      if (v + 4 > end || v + 4 > len) continue;
      const count = le.u32(v);
      B.step(v, 4, t(`The comment count at ${hx(v)}, also little-endian: ${num(count)}.${count ? '' : ' No comments follow.'}`, `${hx(v)} konumundaki yorum sayısı, o da little-endian: ${num(count)}.${count ? '' : ' Ardından yorum gelmiyor.'}`));
      const held = comments(b, v + 4, Math.min(end, len), Math.min(count, MAX_COMMENTS));
      if (end <= len && held < Math.min(count, MAX_COMMENTS)) B.step(v, 4, t(`But the block holds only ${num(held)} whole comment${held === 1 ? '' : 's'} before its end at ${hx(end)}: the count or a length is wrong. Strict readers reject the block; others keep the comments that are there.`, `Ama blok, ${hx(end)} konumundaki sonuna kadar yalnızca ${num(held)} tam yorum tutuyor: sayı ya da bir uzunluk yanlış. Katı okuyucular bloğu reddeder; diğerleri var olan yorumları kullanır.`));
      const c = v + 4;
      if (!count || c + 4 > end || c + 4 > len) continue;
      const L2 = le.u32(c);
      const z = c + 4 + L2;
      const more = count > 1 ? (count === 2 ? t(' The other one follows the same way.', ' Diğeri de aynı biçimde gelir.') : t(` The other ${num(count - 1)} follow the same way.`, ` Kalan ${num(count - 1)} yorum da aynı biçimde gelir.`)) : '';
      B.step(c, 4, t(`Each comment is a little-endian length and a NAME=value text. The first is ${size(t, L2)}: `, `Her yorum little-endian bir uzunluk ve NAME=değer metnidir. İlki ${size(t, L2)}: `) + (z > end
        ? t(`it would run to ${hx(z)}, past the end of the block at ${hx(end)}, so the tags are damaged.`, `${hx(z)} konumuna kadar sürmesi gerekir; bu, bloğun ${hx(end)} konumundaki sonunu aşıyor, yani etiketler bozuk.`)
        : `${quote(c + 4, L2)}.${more}`));
    }
  }
  if (cap < blocks.length) {
    const rest = blocks.slice(cap);
    const z = rest.at(-1)!;
    const ids = [...new Set(rest.map((x) => BT[x.type]?.[0] ?? String(x.type)))];
    const list = ids.slice(0, 6).join(', ') + (ids.length > 6 ? ', …' : '');
    B.step(rest[0]!.p, z.p + 4 + z.n - rest[0]!.p, t(
      `The next ${num(rest.length)} blocks (${list}) are stepped over the same way, each by its length. The last of them is at ${hx(z.p)}. `,
      `Sonraki ${num(rest.length)} blok (${list}) da aynı biçimde, her biri uzunluğuna bakılarak atlanır. Sonuncusu ${hx(z.p)} konumunda. `,
    ) + next(z));
  }
  const lb = blocks.at(-1);
  if (!lb) return;
  const end = lb.p + 4 + lb.n;
  if (!lb.last) {
    if (blocks.length >= MAX_BLOCKS && end + 4 <= len) B.step(end, 4, t(`This site reads at most ${num(MAX_BLOCKS)} metadata blocks; the walk stops at ${hx(end)}.`, `Bu site en çok ${num(MAX_BLOCKS)} meta veri bloğu okur; okuma ${hx(end)} konumunda durur.`));
    return;
  }
  if (end >= len) return;

  const p = w.metaEnd;
  if (w.junk !== undefined) B.step(p, w.junk - p, t(
    `No frame header at ${hx(p)}: a frame starts with the sync code 0xFFF8 or 0xFFF9 and a header whose CRC-8 matches. ${w.junk < len ? `Scan forward for the next one: it is at ${hx(w.junk)}, ${size(t, w.junk - p)} later.` : 'Scanning on to the end of the file finds none: there are no audio frames.'}`,
    `${hx(p)} konumunda çerçeve başlığı yok: bir çerçeve 0xFFF8 ya da 0xFFF9 eşleme koduyla ve CRC-8’i tutan bir başlıkla başlar. ${w.junk < len ? `Sonrakini bulmak için ileri tara: ${size(t, w.junk - p)} ileride, ${hx(w.junk)} konumunda.` : 'Dosyanın sonuna kadar taramak da bir tane bulmuyor: ses çerçevesi yok.'}`,
  ));
  if (!w.head) return;

  const { s, h } = w.head;
  const fixed = !(b[s + 1]! & 1);
  const st: [number, number, string][] = [];
  st.push([s, 2, t(
    `Read the first frame at ${hx(s)}. Sync ${hx(r.u16(s))}: the 15-bit sync code 111111111111100, then blocking strategy ${fixed ? 0 : 1}, ${fixed ? 'a fixed block size: the coded number below counts frames' : 'a variable block size: the coded number below counts samples'}.`,
    `${hx(s)} konumundaki ilk çerçeveyi oku. Eşleme ${hx(r.u16(s))}: 15 bitlik eşleme kodu 111111111111100, ardından blok stratejisi ${fixed ? 0 : 1}, ${fixed ? 'sabit blok boyutu: aşağıdaki kodlu numara çerçeveleri sayar' : 'değişken blok boyutu: aşağıdaki kodlu numara örnekleri sayar'}.`,
  )]);
  const v2 = b[s + 2]!, bsc = v2 >> 4, src = v2 & 15;
  const later = t('stored after the coded number', 'kodlu numaradan sonra saklanır');
  const bsText = bsc === 6 || bsc === 7 ? later : t(`${num(h.bs)} samples`, `${num(h.bs)} örnek`);
  const srText = !src ? t(`taken from STREAMINFO, ${rate ? `${num(rate)} Hz` : lacks}`, `STREAMINFO’dan alınır: ${rate ? `${num(rate)} Hz` : lacks}`) : src >= 12 ? later : `${num(h.sr)} Hz`;
  st.push([s + 2, 1, t(`Next byte, ${hb(v2)}: block size code ${bsc}, ${bsText}; sample rate code ${src}, ${srText}.`, `Sonraki byte ${hb(v2)}: blok boyutu kodu ${bsc}, ${bsText}; örnekleme hızı kodu ${src}, ${srText}.`)]);
  const v3 = b[s + 3]!, ch = v3 >> 4, ssc = (v3 >> 1) & 7;
  const chText = ch < 8 ? t(`${ch + 1} independent channel${ch ? 's' : ''}`, `${ch + 1} bağımsız kanal`) : [
    t('left/side: channel 1 is left, channel 2 is left − right', 'sol/fark: 1. kanal sol, 2. kanal sol − sağ'),
    t('side/right: channel 1 is left − right, channel 2 is right', 'fark/sağ: 1. kanal sol − sağ, 2. kanal sağ'),
    t('mid/side: channel 1 is (left + right) / 2, channel 2 is left − right', 'orta/fark: 1. kanal (sol + sağ) / 2, 2. kanal sol − sağ'),
  ][ch - 8]!;
  const bitText = ssc ? t(`${BITS[ssc]} bits`, `${BITS[ssc]} bit`) : t(`taken from STREAMINFO, ${bits ? `${bits} bits` : lacks}`, `STREAMINFO’dan alınır: ${bits ? `${bits} bit` : lacks}`);
  st.push([s + 3, 1, t(`Next byte, ${hb(v3)}: channel assignment ${ch}, ${chText}; sample size code ${ssc}, ${bitText}.`, `Sonraki byte ${hb(v3)}: kanal ataması ${ch}, ${chText}; örnek boyutu kodu ${ssc}, ${bitText}.`)]);
  const c0 = b[s + 4]!, extra = h.numLen - 1;
  st.push([s + 4, h.numLen, t(
    `Coded number, UTF-8 style: ${extra ? `the first byte ${hb(c0)} starts with ${extra + 1} one bits, so ${extra} continuation byte${extra > 1 ? 's of 6 bits follow' : ' of 6 bits follows'}` : `the first byte ${hb(c0)} is below 0x80, so it stands alone`}. ${fixed ? 'Frame' : 'Sample'} number: ${num(h.num)}.`,
    `UTF-8 benzeri kodlu numara: ${extra ? `ilk byte ${hb(c0)} ${extra + 1} tane 1 bitiyle başlıyor; ardından 6’şar bitlik ${extra} devam byte’ı gelir` : `ilk byte ${hb(c0)}, 0x80’den küçük; tek başına durur`}. ${fixed ? 'Çerçeve' : 'Örnek'} numarası: ${num(h.num)}.`,
  )]);
  const q = s + 4 + h.numLen;
  const bsLen = bsc === 6 ? 1 : bsc === 7 ? 2 : 0;
  const srLen = src === 12 ? 1 : src > 12 ? 2 : 0;
  if (bsLen + srLen) {
    const raw = (o: number, n: number) => (n === 1 ? b[o]! : (b[o]! << 8) | b[o + 1]!);
    const parts: string[] = [];
    if (bsLen) parts.push(t(`block size ${num(raw(q, bsLen))} + 1 = ${num(h.bs)} samples`, `blok boyutu ${num(raw(q, bsLen))} + 1 = ${num(h.bs)} örnek`));
    if (srLen) {
      const v = raw(q + bsLen, srLen);
      parts.push(src === 12 ? t(`sample rate ${num(v)} kHz = ${num(h.sr)} Hz`, `örnekleme hızı ${num(v)} kHz = ${num(h.sr)} Hz`)
        : src === 13 ? t(`sample rate ${num(h.sr)} Hz`, `örnekleme hızı ${num(h.sr)} Hz`)
        : t(`sample rate ${num(v)} × 10 = ${num(h.sr)} Hz`, `örnekleme hızı ${num(v)} × 10 = ${num(h.sr)} Hz`));
    }
    st.push([q, bsLen + srLen, t(`Read what the codes above left for here: ${parts.join(', ')}.`, `Yukarıdaki kodların buraya bıraktığını oku: ${parts.join(', ')}.`)]);
  }
  st.push([s + h.n - 1, 1, t(
    `CRC-8 (polynomial 0x07) over the ${num(h.n - 1)} header bytes from ${hx(s)} gives ${hb(b[s + h.n - 1]!)}, the byte stored here: the header is sound.`,
    `${hx(s)} konumundan başlayan ${num(h.n - 1)} başlık byte’ının CRC-8’i (polinom 0x07) ${hb(b[s + h.n - 1]!)} çıkıyor; burada saklanan byte da bu: başlık sağlam.`,
  )]);
  const f1 = w.first;
  const mid = s + h.n;
  if (mid < (f1 ? f1.fe - 2 : len)) {
    const v = b[mid]!, tp = (v >> 1) & 63;
    const nch = ch < 8 ? ch + 1 : 2;
    const k = tp >= 32 ? tp - 31 : tp - 8;
    const kind = tp === 0 ? t('CONSTANT, one value for the whole block', 'CONSTANT, bloğun tamamı için tek değer')
      : tp === 1 ? t('VERBATIM, the samples stored as they are', 'VERBATIM, örnekler olduğu gibi saklanır')
      : tp >= 8 && tp <= 12 ? t(`FIXED of order ${k}: ${k} warm-up sample${k === 1 ? '' : 's'}, then the residual of a fixed predictor`, `${k}. dereceden FIXED: ${k} başlangıç örneği, ardından sabit bir öngörücünün artığı`)
      : tp >= 32 ? t(`LPC of order ${k}: ${k} warm-up sample${k === 1 ? '' : 's'}, the predictor’s coefficients, then the residual`, `${k}. dereceden LPC: ${k} başlangıç örneği, öngörücünün katsayıları, ardından artık`)
      : t('a reserved type: a decoder must stop', 'ayrılmış bir tür: çözücü durmak zorundadır');
    st.push([mid, 1, t(
      `One subframe per channel follows, ${nch} here. The first subframe header, ${hb(v)}: ${v & 0x80 ? 'the first bit should be 0 but is 1; ' : ''}type ${tp}, ${kind}${v & 1 ? '; the last bit is set, so a count of wasted low bits follows' : ''}. This site reads no further: the rest is bit-packed${tp >= 8 ? ' and Rice-coded' : ''}, and it does not decode it.`,
      `Ardından kanal başına bir alt çerçeve gelir; burada ${nch} tane. İlk alt çerçeve başlığı ${hb(v)}: ${v & 0x80 ? 'ilk bit 0 olmalıyken 1; ' : ''}tür ${tp}, ${kind}${v & 1 ? '; son bit 1, yani ardından kullanılmayan alt bitlerin sayısı gelir' : ''}. Bu site daha ileri okumaz: gerisi bit düzeyinde paketli${tp >= 8 ? ' ve Rice kodlu' : ''}; site onu çözmez.`,
    )]);
  }
  const crc = (f: Frame) => f.fe - 2 >= f.s + f.h.n
    ? t(`the CRC-16 at ${hx(f.fe - 2)}, ${hx(r.u16(f.fe - 2))}, ${f.ok ? 'matches' : 'does not match, so the frame is damaged or cut short'}`, `${hx(f.fe - 2)} konumundaki CRC-16 ${hx(r.u16(f.fe - 2))} ${f.ok ? 'tutuyor' : 'tutmuyor; çerçeve bozuk ya da yarıda kesilmiş'}`)
    : t(`the file ends at ${hx(len)} before its CRC-16`, `dosya CRC-16’dan önce ${hx(len)} konumunda bitiyor`);
  if (f1 && f1.fe - 2 >= mid) st.push([f1.fe - 2, 2, t(
    `The header gives no frame length: a decoder reads the subframes bit by bit to their end, pads to a whole byte, then reads the CRC-16 (polynomial 0x8005) of the whole frame. Here ${crc(f1)}.`,
    `Başlık çerçeve uzunluğunu vermez: çözücü alt çerçeveleri bit bit sonuna kadar okur, tam byte’a tamamlar, ardından tüm çerçevenin CRC-16’sını (polinom 0x8005) okur. Burada ${crc(f1)}.`,
  )]);
  const seek = blocks.some((x) => x.type === 3 && x.n >= 18);
  const f2 = w.second;
  if (f2) st.push([f2.s, 2, (f1!.ok ? t(
    `The next frame starts right after it, at ${hx(f2.s)}. A reader that does not decode finds it by scanning for the next sync code whose header passes CRC-8 and whose 2 bytes before it are the CRC-16 of the frame so far; this site walks that way, at most ${size(t, w.scan)} ahead.`,
    `Sonraki çerçeve hemen ardından, ${hx(f2.s)} konumunda başlar. Çözmeyen bir okuyucu onu, başlığı CRC-8’i geçen ve kendinden önceki 2 byte’ı o ana kadarki çerçevenin CRC-16’sı olan sonraki eşleme kodunu tarayarak bulur; bu site de en çok ${size(t, w.scan)} ileriye bakarak böyle ilerler.`,
  ) : t(
    `With the CRC-16 not matching, this site takes the first sync code after the header whose own header passes CRC-8 as the next frame: ${hx(f2.s)}.`,
    `CRC-16 tutmadığı için bu site, başlıktan sonra kendi başlığı CRC-8’i geçen ilk eşleme kodunu sonraki çerçeve sayar: ${hx(f2.s)}.`,
  )) + (seek ? t(` A player that seeks instead adds a seek point’s offset to ${hx(s)}, the first frame.`, ` Atlama yapan oynatıcı ise bir arama noktasının ofsetini ilk çerçevenin konumuna, ${hx(s)} değerine ekler.`) : '')]);
  const fl = w.last;
  if (fl) {
    const tally = t(
      `The headers of ${num(w.count)} frame${w.count === 1 ? '' : 's'} add up to ${num(w.seen)} samples per channel${total ? (w.seen === total ? `, the ${num(total)} STREAMINFO promises` : `, but STREAMINFO promises ${num(total)}`) : ''}.`,
      `${num(w.count)} çerçevenin başlıkları kanal başına toplam ${num(w.seen)} örnek ediyor${total ? (w.seen === total ? `; STREAMINFO da ${num(total)} bildiriyor` : `; ama STREAMINFO ${num(total)} bildiriyor`) : ''}.`,
    );
    const which = (fl.s + 1 < len && b[fl.s + 1]! & 1) ? t(`sample number ${num(fl.h.num)}`, `örnek numarası ${num(fl.h.num)}`) : t(`frame number ${num(fl.h.num)}`, `çerçeve numarası ${num(fl.h.num)}`);
    if (w.count >= 3) st.push([fl.s, fl.h.n, t(
      `Walk the other frames the same way. ${tally} The last ${w.cap === undefined ? '' : 'this site walks '}is at ${hx(fl.s)}, ${which}, with ${num(fl.h.bs)} samples; ${crc(fl)}.`,
      `Diğer çerçeveleri de aynı biçimde oku. ${tally} ${w.cap === undefined ? 'Sonuncusu' : 'Bu sitenin okuduğu sonuncusu'} ${hx(fl.s)} konumunda: ${which}, ${num(fl.h.bs)} örnek; ${crc(fl)}.`,
    )]);
    else st.at(-1)![2] += ' ' + tally;
    const whole = fl.fe - 2 >= fl.s + fl.h.n;
    if (fl.fe >= len) st.at(-1)![2] += whole ? t(` The file ends with it, at ${hx(len)}.`, ` Dosya onunla, ${hx(len)} konumunda biter.`)
      : w.count < 3 ? t(` The file ends at ${hx(len)} inside this frame, before its CRC-16.`, ` Dosya bu çerçevenin içinde, CRC-16’dan önce ${hx(len)} konumunda bitiyor.`) : '';
  }
  if (w.lost !== undefined) st.push([w.lost, len - w.lost, t(
    `A frame header stands at ${hx(w.lost)}, but no next frame turns up ${w.lost + w.scan < len ? `within ${size(t, w.scan)} of it` : 'in the rest of the file'}: the ${size(t, len - w.lost)} from there to the end are not read as frames.`,
    `${hx(w.lost)} konumunda bir çerçeve başlığı var, ama ${w.lost + w.scan < len ? `ondan sonraki ${size(t, w.scan)} içinde` : 'dosyanın kalanında'} yeni bir çerçeve çıkmıyor: oradan sona kadarki ${size(t, len - w.lost)} çerçeve olarak okunmaz.`,
  )]);
  if (w.cap !== undefined) st.push([w.cap, len - w.cap, t(
    `This site walks at most ${num(MAX_FRAMES)} frames; the ${size(t, len - w.cap)} from ${hx(w.cap)} on are left as one piece.`,
    `Bu site en çok ${num(MAX_FRAMES)} çerçeve okur; ${hx(w.cap)} konumundan sonraki ${size(t, len - w.cap)} tek parça bırakılır.`,
  )]);
  for (const [o, n, say] of st) B.step(o, n, say);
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
    { at: 1, w: 15, name: t('Sync code', 'Eşleme kodu'), desc: t('Always 0b111111111111100.', 'Her zaman 0b111111111111100.') },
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

  const base = Math.min(id3End(b), b.length);
  for (let o = 0; o < base; ) o = id3Tag(b, B, o, t('A tag some programs put in front of FLAC. The format does not define it; players step over it by its size.', 'Bazı programların FLAC’ın önüne koyduğu etiket. Biçim onu tanımlamaz; oynatıcılar boyutuna bakarak atlar.'));
  B.group(t('FLAC signature', 'FLAC imzası'));
  B.add(base, 4, 'sig', t('Signature', 'İmza'), 'fLaC', t('Every native FLAC stream starts with these 4 ASCII bytes.', 'Her yerel FLAC akışı bu 4 ASCII byte ile başlar.'));

  let streamRate = 0;
  let streamBits = 0;
  let maxFrame = 0;
  let minFrame = 0;
  let total = 0;
  let p = base + 4;
  const blocks: Blk[] = [];
  for (let k = 0; k < MAX_BLOCKS && p + 4 <= b.length; k++) {
    const h = b[p]!;
    const type = h & 0x7f;
    const last = h >> 7;
    const n = (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!;
    const d = p + 4;
    blocks.push({ p, type, last: !!last, n });
    const end = Math.min(b.length, d + n);
    const [name, desc] = BT[type] ?? [t(`Block type ${type}`, `Blok türü ${type}`), type === 127 ? t('Type 127 is invalid; it would clash with a frame sync code.', 'Tür 127 geçersizdir; çerçeve eşleme koduyla karışırdı.') : t('Reserved block type.', 'Ayrılmış blok türü.')];
    B.group(t(`${name} block`, `${name} bloğu`));
    B.add(p, 1, 'hdr', t('Last-block flag / type', 'Son blok bayrağı / tür'), `${last ? t('last', 'son') : t('more follow', 'devamı var')} · ${type} ${name}`, t('Bit 7 is set on the last metadata block; the low 7 bits give the block type. ', 'Bit 7 son meta veri bloğunda 1 olur; alt 7 bit blok türünü verir. ') + desc);
    // STREAMINFO must be the first block; readers such as metaflac and FFmpeg reject the file otherwise
    if (!k && type !== 0) B.bad();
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
      const length = total ? `${total} ${t('samples', 'örnek')}${secs}` : t('length unknown', 'uzunluk bilinmiyor');
      B.add(x, 8, 'hdr', t('Stream properties', 'Akış özellikleri'), `${streamRate} Hz · ${ch} ${t('ch', 'kanal')} · ${streamBits} bit · ${length}`, t('Bit-packed: 20 bits sample rate, 3 bits channels − 1, 5 bits bits per sample − 1, 36 bits total samples per channel (0 = unknown).', 'Bit düzeyinde paketli: 20 bit örnekleme hızı, 3 bit kanal − 1, 5 bit örnek başına bit − 1, 36 bit kanal başına toplam örnek (0 = bilinmiyor).'));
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
        const want = Math.min(count, MAX_COMMENTS);
        // the block ends before the comments it counts; most readers keep the ones that are there
        if (d + n <= b.length && comments(b, q, end, want) < want) B.bad('warn');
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

  // some programs append an ID3v1 tag, which is no part of the last frame
  const stop = b.length - 128 >= p && at(b, b.length - 128, 'TAG') ? b.length - 128 : b.length;
  // Frames: the next frame starts where a valid header (CRC-8) follows bytes whose CRC-16 matches.
  let scan = maxFrame ? maxFrame + 64 : MAX_FRAME_SCAN;
  const chName = (c: number) => (c < 8 ? `${c + 1} ${c ? t('channels', 'kanal') : t('channel', 'kanal')}${t(', independent', ', bağımsız')}` : [t('left/side', 'sol/fark'), t('side/right', 'fark/sağ'), t('mid/side', 'orta/fark')][c - 8]!);
  let s = p;
  let h = head(b, s);
  const walk: Walk = { base, blocks, metaEnd: p, scan, count: 0, seen: 0 };
  if (!h && s < stop) {
    let j = s + 1;
    while (j < stop && !(b[j] === 0xff && head(b, j))) j++;
    walk.junk = j;
    B.group(t('Unparsed data', 'Ayrıştırılmamış veri'));
    B.add(s, j - s, 'dat', t('Unparsed data', 'Ayrıştırılmamış veri'), by(j - s), t('Bytes after the metadata that do not start with a valid frame header: junk or a damaged frame.', 'Meta veriden sonra geçerli bir çerçeve başlığıyla başlamayan byte’lar: çöp ya da bozuk çerçeve.'));
    s = j;
    h = head(b, s);
  }
  if (h) walk.head = { s, h };
  let i = 0;
  let seen = 0;
  // CRC-16 search can rescan bytes after false syncs; once this budget is spent, the first valid header wins
  let budget = 4 * stop + MAX_FRAME_SCAN;
  let lost = false;
  /** Damaged frames past MAX_FRAMES. */
  let wrong = 0;
  while (h) {
    let crc = 0;
    for (let k = s; k < s + h.n; k++) crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >> 8) ^ b[k]!]!;
    let k = s + h.n;
    let first = -1;
    let next = -1;
    let nh: Head | null = null;
    const lim = Math.min(stop - 1, s + scan);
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
      else if (s + scan >= stop - 1) {
        // last frame: runs to the end of the file
        budget -= stop - 2 - k;
        for (; k < stop - 2; k++) crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >> 8) ^ b[k]!]!;
        const ok = stop >= 2 && ((b[stop - 2]! << 8) | b[stop - 1]!) === crc;
        // no end found, and more bytes left than STREAMINFO allows for one frame: not one damaged frame
        end = ok ? stop : first >= 0 ? first : walk.big === s ? -1 : stop;
      } else end = first;
      if (end > 0 && end < stop) nh = head(b, end);
    }
    if (end < 0) {
      // some streams hold frames larger than STREAMINFO says: search once more without that limit
      if (scan < MAX_FRAME_SCAN) {
        scan = MAX_FRAME_SCAN;
        walk.big = s;
        continue;
      }
      if (walk.big === s) walk.big = undefined;
      lost = true;
      break;
    }
    const mid = s + h.n;
    const fe = end;
    let fcrc = 0;
    if (fe - 2 >= mid) for (let q = s; q < fe - 2; q++) fcrc = ((fcrc << 8) & 0xffff) ^ CRC16[(fcrc >> 8) ^ b[q]!]!;

    // the last frame is cut when STREAMINFO promises more samples or it is smaller than any frame
    seen += h.bs;
    const cut = fe >= stop && (seen < total || fe - s < minFrame);
    const c = fe - 2 >= mid ? r.u16(fe - 2) : fcrc;
    // no matching CRC-16: the frame or the next header is damaged, which says nothing about the maximum
    if (c !== fcrc && walk.big === s) walk.big = undefined;
    // a matching CRC-16 proves the frame whole, even when it is smaller than STREAMINFO allows
    if (c === fcrc && cut && (seen < total || fe - 2 < mid)) B.short(b.length);
    if (i >= MAX_FRAMES) {
      walk.cap ??= s;
      if (c !== fcrc) {
        wrong++;
        if (cut) B.short(b.length);
      }
      s = fe;
      if (fe >= stop) break;
      h = nh;
      continue;
    }

    B.group(t(`Frame ${i + 1}`, `Çerçeve ${i + 1}`));
    const fixed = (b[s + 1]! & 1) === 0;
    B.add(s, 2, 'sig', t('Sync code', 'Eşleme kodu'), hx(r.u16(s)) + ' · ' + (fixed ? t('fixed block size', 'sabit blok boyutu') : t('variable block size', 'değişken blok boyutu')), t('15-bit sync code 0b111111111111100, then the blocking strategy bit.', '15 bitlik eşleme kodu 0b111111111111100, ardından blok stratejisi biti.'));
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
    if (fe - 2 >= mid) B.add(fe - 2, 2, 'chk', 'CRC-16', hx(c) + ok(c === fcrc), t('CRC-16 (polynomial 0x8005) of the whole frame before it. This site recomputes and compares it.', 'Kendinden önceki tüm çerçevenin CRC-16’sı (polinom 0x8005). Bu site yeniden hesaplayıp karşılaştırır.'));
    if (c !== fcrc) B.bad(cut);
    const fr = { s, h, fe, ok: fe - 2 >= mid && c === fcrc };
    if (!i) walk.first = fr;
    else if (i === 1) walk.second = fr;
    walk.last = fr;
    walk.count = i + 1;
    walk.seen = seen;
    i++;
    s = fe;
    if (fe >= stop) break;
    h = nh;
  }
  walk.scan = scan;
  if (walk.cap !== undefined) {
    B.group(t('Remaining frames', 'Kalan çerçeveler'));
    // shortcut: frames past MAX_FRAMES are one field, upgrade with paging in the viewer
    B.add(walk.cap, s - walk.cap, 'dat', t('Remaining frames', 'Kalan çerçeveler'), by(s - walk.cap) + (wrong ? t(` · CRC-16 MISMATCH in ${wrong} of them`, ` · ${wrong} tanesinde CRC-16 UYUŞMUYOR`) : ''), t(`Only the first ${MAX_FRAMES} frames are mapped one by one; the CRC-16 of the others is checked too.`, `Yalnızca ilk ${MAX_FRAMES} çerçeve tek tek gösterilir; diğerlerinin CRC-16’sı da denetlenir.`));
    if (wrong) B.bad();
  }
  if (lost) {
    // STREAMINFO promises more than this frame: the stream itself is damaged or cut, not followed by other data
    if (seen + h!.bs < total) B.short(b.length);
    B.group(t('Unparsed data', 'Ayrıştırılmamış veri'));
    B.add(s, stop - s, 'gap', t('Unparsed data', 'Ayrıştırılmamış veri'), by(stop - s), t('A frame starts here, but no end was found for it: no later frame header follows a matching CRC-16. Other data may follow the audio.', 'Burada bir çerçeve başlıyor ama sonu bulunamadı: CRC-16’sı tutan bir çerçeve sonundan sonra yeni bir çerçeve başlığı gelmiyor. Sesin ardından başka veri geliyor olabilir.'));
    walk.lost = s;
    s = stop;
  }
  // STREAMINFO promises samples but the file ends right after the metadata
  if (!i && total && p >= stop) B.short(b.length);
  if (stop < b.length) {
    B.group(t('ID3v1 tag', 'ID3v1 etiketi'));
    B.add(stop, 128, 'dat', t('ID3v1 tag', 'ID3v1 etiketi'), by(128), t('128 bytes that start with “TAG”, put after the audio by a tagging program. FLAC does not define this tag; its own tags are in the VORBIS_COMMENT block.', '“TAG” ile başlayan 128 byte; bir etiketleme programı sesin ardına koymuş. FLAC bu etiketi tanımlamaz; kendi etiketleri VORBIS_COMMENT bloğundadır.'));
  }
  tour(b, B, walk);
}
