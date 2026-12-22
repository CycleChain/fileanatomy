import { at, by, H2, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';
import { id3End, id3Size, id3Tag } from './id3';

const MAX_FRAMES = 5_000;
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** Frame length when an ADTS header starts at p: sync 0xFFF, layer 00, a valid sample rate. */
function frameAt(b: Uint8Array, p: number) {
  if (p + 7 > b.length || b[p] !== 0xff || (b[p + 1]! & 0xf6) !== 0xf0 || (b[p + 2]! >> 2 & 15) > 12) return 0;
  const n = ((b[p + 3]! & 3) << 11) | (b[p + 4]! << 3) | (b[p + 5]! >> 5);
  return n >= 7 + (b[p + 1]! & 1 ? 0 : 2) ? n : 0;
}

/** ADTS: a valid frame header at the start (or after ID3v2 tags), followed by another one, with or without a tag between them, or the end of the file. */
export function aacMatch(b: Uint8Array) {
  const p = id3End(b);
  const n = frameAt(b, p);
  const q = p + n + id3Size(b, p + n);
  // a first frame cut by the end of the file still counts, so truncated files are recognised
  return n > 0 && (q >= b.length || frameAt(b, q) > 0 || (q + 7 > b.length && b[q] === 0xff));
}

/** The next offset at or after q with a frame header that another one, a tag or the end of the file follows, or the end of the file. */
function sync(b: Uint8Array, q: number) {
  for (; q < b.length; q++) {
    const n = frameAt(b, q);
    if (id3Size(b, q) || (n && (q + n === b.length || frameAt(b, q + n) || id3Size(b, q + n)))) return q;
  }
  return b.length;
}

const PROFILE = (t: T) => [t('AAC Main', 'AAC Main'), 'AAC LC', 'AAC SSR', 'AAC LTP'];
/** Profile 3 is LTP in MPEG-4 and reserved when the ID bit says MPEG-2. */
const profile = (t: T, b1: number, b2: number) => (b1 & 8 && b2 >> 6 === 3 ? t('reserved in MPEG-2', 'MPEG-2’de ayrılmış') : PROFILE(t)[b2 >> 6]!);
const CHANNELS = (t: T, c: number) => (c === 0 ? t('set in the stream', 'akışta tanımlı') : c === 7 ? t('8 channels (7.1)', '8 kanal (7.1)') : c === 1 ? t('1 channel (mono)', '1 kanal (mono)') : c === 2 ? t('2 channels (stereo)', '2 kanal (stereo)') : t(`${c} channels`, `${c} kanal`));

export function aac(b: Uint8Array, B: Builder) {
  const { t } = B;
  // ISO/IEC 13818-7 / 14496-3 adts_fixed_header and adts_variable_header, as big-endian integers
  const SYNC_BITS = [
    { at: 4, w: 12, name: 'syncword', desc: t('Always 0xFFF.', 'Her zaman 0xFFF.') },
    { at: 3, name: 'ID', vals: { 0: 'MPEG-4', 1: 'MPEG-2' }, desc: t('MPEG version of the stream.', 'Akışın MPEG sürümü.') },
    { at: 1, w: 2, name: t('Layer', 'Katman'), desc: t('Always 00.', 'Her zaman 00.') },
    { at: 0, name: 'protection_absent', desc: t('1: no CRC follows the header; 0: a 16-bit CRC follows.', '1: başlıktan sonra CRC yok; 0: 16 bitlik CRC izler.') },
  ];
  const PROFILE_BITS = [
    { at: 6, w: 2, name: t('Profile', 'Profil'), vals: Object.fromEntries(PROFILE(t).map((x, i) => [i, x])), desc: t('Audio object type minus 1. In MPEG-2, 3 is reserved.', 'Ses nesne türü eksi 1. MPEG-2’de 3 ayrılmıştır.') },
    { at: 2, w: 4, name: t('Sampling frequency index', 'Örnekleme frekansı dizini'), vals: Object.fromEntries(RATES.map((x, i) => [i, x + ' Hz'])) },
    { at: 1, name: t('Private bit', 'Özel bit'), desc: t('Free for the application; decoders ignore it.', 'Uygulamaya bırakılmış; çözücüler yok sayar.') },
    { at: 0, name: t('Channel configuration bit 2', 'Kanal yapılandırması bit 2'), desc: t('Top bit of the 3-bit channel configuration, which continues in the next byte.', '3 bitlik kanal yapılandırmasının üst biti; sonraki byte’ta sürer.') },
  ];
  const LEN_BITS = [
    { at: 30, w: 2, name: t('Channel configuration bits 1–0', 'Kanal yapılandırması bit 1–0') },
    { at: 29, name: 'original_copy', desc: t('Set on an original, clear on a copy.', 'Asılda 1, kopyada 0.') },
    { at: 28, name: 'home' },
    { at: 27, name: 'copyright_identification_bit', desc: t('One bit of a 72-bit copyright ID, sent a bit per frame.', '72 bitlik telif kimliğinin bir biti; her çerçevede bir bit gönderilir.') },
    { at: 26, name: 'copyright_identification_start', desc: t('Set on the frame that carries the first bit of the copyright ID.', 'Telif kimliğinin ilk bitini taşıyan çerçevede 1.') },
    { at: 13, w: 13, name: 'aac_frame_length', desc: t('Frame length in bytes, header included.', 'Başlık dahil byte cinsinden çerçeve uzunluğu.') },
    { at: 2, w: 11, name: 'adts_buffer_fullness', desc: t('0x7FF means variable bit rate.', '0x7FF değişken bit hızı demektir.') },
    { at: 0, w: 2, name: 'number_of_raw_data_blocks_in_frame', desc: t('Raw data blocks minus 1.', 'Ham veri bloğu sayısı eksi 1.') },
  ];
  let p = 0;
  let i = 0;
  let tags = 0;
  while (p < b.length && i < MAX_FRAMES && tags < MAX_FRAMES) {
    if (id3Size(b, p)) {
      p = id3Tag(b, B, p, t('A tag before or between the ADTS frames, for a title or, in streams, for timed data. Players step over it by its size.', 'ADTS çerçevelerinden önce ya da aralarında duran bir etiket; başlık bilgisi ya da akışlarda zamanlanmış veri taşır. Oynatıcılar boyutuna bakarak atlar.'));
      tags++;
      continue;
    }
    const n = frameAt(b, p);
    if (!n) {
      // the file ends inside a frame header
      if (p + 7 > b.length && b[p] === 0xff) B.short(b.length);
      // lost sync: look for the next frame header, or stop
      const q = sync(b, p + 1);
      B.group(t('Non-audio data', 'Ses dışı veri'));
      B.add(p, q - p, 'dat', t('Non-audio data', 'Ses dışı veri'), by(q - p), t('Bytes that do not start with an ADTS sync word.', 'ADTS eşzamanlama sözcüğüyle başlamayan byte’lar.'));
      p = q;
      continue;
    }
    const [b1, b2, b3, b5, b6] = [b[p + 1]!, b[p + 2]!, b[p + 3]!, b[p + 5]!, b[p + 6]!];
    const crc = !(b1 & 1);
    const ch = ((b2 & 1) << 2) | (b3 >> 6);
    const full = ((b5 & 0x1f) << 6) | (b6 >> 2);
    const blocks = (b6 & 3) + 1;
    B.group(t(`Frame ${i}`, `Çerçeve ${i}`));
    B.add(p, 2, 'sig', t('Sync word', 'Eşzamanlama sözcüğü'), `FFF, ${b1 & 8 ? 'MPEG-2' : 'MPEG-4'}, ${crc ? t('with CRC', 'CRC’li') : t('no CRC', 'CRC’siz')}`, t('12 bits of 1, then the MPEG version bit, layer (always 00) and protection_absent (1 means no CRC).', '12 adet 1 biti, ardından MPEG sürüm biti, katman (her zaman 00) ve protection_absent (1 ise CRC yok).'));
    B.bits(SYNC_BITS, false);
    B.add(p + 2, 1, 'hdr', t('Profile and sample rate', 'Profil ve örnekleme hızı'), `${profile(t, b1, b2)}, ${RATES[(b2 >> 2) & 15]} Hz`, t('2 bits of audio object type minus 1, 4 bits of sampling frequency index, the private bit and the top bit of the channel configuration.', 'Ses nesne türü eksi 1 için 2 bit, örnekleme frekansı dizini için 4 bit, özel bit ve kanal yapılandırmasının en üst biti.'));
    B.bits(b1 & 8 ? [{ ...PROFILE_BITS[0]!, vals: Object.fromEntries([0, 1, 2, 3].map((x) => [x, profile(t, b1, x << 6)])) }, ...PROFILE_BITS.slice(1)] : PROFILE_BITS);
    B.add(p + 3, 4, 'len', t('Channels and frame length', 'Kanallar ve çerçeve uzunluğu'), `${CHANNELS(t, ch)}, ${by(n)}, ${full === 0x7ff ? t('VBR', 'VBR') : t(`fullness ${hx(full)}`, `doluluk ${hx(full)}`)}, ${blocks === 1 ? t('1 block', '1 blok') : t(`${blocks} blocks`, `${blocks} blok`)}`, t('Channel configuration, four copyright bits, the 13-bit frame length including this header, the 11-bit buffer fullness (0x7FF means variable bit rate) and the number of raw data blocks minus 1.', 'Kanal yapılandırması, dört telif biti, bu başlık dahil 13 bitlik çerçeve uzunluğu, 11 bitlik arabellek doluluğu (0x7FF değişken bit hızı demektir) ve ham veri bloğu sayısı eksi 1.'));
    B.bits(LEN_BITS, false);
    if (p + n > b.length) B.bad(true);
    // a damaged frame can be shorter than its own header, so its fields stop at its end
    const end = Math.min(p + n, b.length);
    let q = p + 7;
    const pos = 2 * (blocks - 1);
    if (crc && pos && q + pos <= end) q = B.add(q, pos, 'len', t('Block positions', 'Blok konumları'), Array.from({ length: blocks - 1 }, (_, k) => hx((b[p + 7 + 2 * k]! << 8) | b[p + 8 + 2 * k]!)).join(', '), t('raw_data_block_position: where each raw data block after the first starts, 2 bytes each.', 'raw_data_block_position: ilkinden sonraki her ham veri bloğunun başladığı yer, her biri 2 byte.'));
    if (crc && q === p + 7 + pos && q + 2 <= end) q = B.add(q, 2, 'chk', 'CRC', hx((b[q]! << 8) | b[q + 1]!), pos
      ? t('CRC-16 over the header and the block positions; each block ends with its own CRC.', 'Başlık ve blok konumları üzerinde CRC-16; her blok kendi CRC’siyle biter.')
      : t('CRC-16 over the header and the protected bits of the raw data.', 'Başlık ve ham verinin korunan bitleri üzerinde CRC-16.'));
    if (q < end) B.add(q, end - q, 'dat', t('Raw data block', 'Ham veri bloğu'), by(end - q), t('Encoded AAC audio: 1024 samples per channel for each block.', 'Kodlanmış AAC sesi: her blok için kanal başına 1024 örnek.'));
    p = end;
    i++;
  }
  if (p < b.length) {
    B.group(t('Remaining frames', 'Kalan çerçeveler'));
    // shortcut: frames past MAX_FRAMES are one field, upgrade with paging in the viewer
    B.add(p, b.length - p, 'dat', t('Remaining frames', 'Kalan çerçeveler'), by(b.length - p), t(`Only the first ${MAX_FRAMES} frames are mapped one by one.`, `Yalnızca ilk ${MAX_FRAMES} çerçeve tek tek gösterilir.`));
  }
  // the tour walks every frame, also those past MAX_FRAMES
  if (tour(b, B) && i >= MAX_FRAMES) B.short(b.length);
}

/** The read-order tour: skip a leading ID3v2 tag, read the first ADTS header bit by bit, then go frame to frame by aac_frame_length. Returns true when the file ends inside a frame. */
function tour(b: Uint8Array, B: Builder): boolean {
  const { t } = B;
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const hb = (o: number) => '0x' + H2[b[o]!];
  const bytes = (o: number, n: number) => Array.from(b.subarray(o, o + n), (v) => H2[v]).join(' ');
  const st: [number, number, string][] = [];
  const tag = id3Size(b);
  const lead = id3End(b);
  if (tag) {
    const n = tag - 10 - (b[5]! & 0x10 ? 10 : 0);
    const foot = b[5]! & 0x10;
    st.push([0, 10, t(
      `Check for “ID3” at 0x0: an ID3v2.${b[3]}.${b[4]} tag comes before the audio. Its size at 0x6, ${bytes(6, 4)}, is synchsafe, 7 bits per byte: ${num(n)}. Skip it: 10 + ${num(n)}${foot ? ' + 10 for the footer' : ''} = ${num(tag)}, so the first frame should be at ${hx(tag)}.`,
      `0x0 konumunda “ID3”ü denetle: sesten önce bir ID3v2.${b[3]}.${b[4]} etiketi geliyor. 0x6 konumundaki boyutu ${bytes(6, 4)} synchsafe, byte başına 7 bit: ${num(n)}. Etiketi atla: 10 + ${num(n)}${foot ? ' + alt bilgi için 10' : ''} = ${num(tag)}; ilk çerçeve ${hx(tag)} konumunda olmalı.`,
    ) + (tag > len ? t(` That is past the end of the file at ${hx(len)}: no audio follows.`, ` Bu, ${hx(len)} konumundaki dosya sonunu aşıyor: ardından ses gelmiyor.`)
      : tag === len ? t(' That is the end of the file: no audio follows.', ' Bu, dosyanın sonu: ardından ses gelmiyor.')
      : lead > tag ? t(` But another ID3v2 tag starts there. Skip it the same way: the tags end at ${hx(lead)}.`, ` Ama orada bir ID3v2 etiketi daha başlıyor. Onu da aynı biçimde atla: etiketler ${hx(lead)} konumunda biter.`) : '')]);
  }
  /** The file ends inside what starts like a frame header. */
  const cutHead = (o: number) => o + 7 > len && b[o] === 0xff && (o + 1 >= len || (b[o + 1]! & 0xf6) === 0xf0);
  const p = Math.min(lead, len);
  /** The next frame header after lost sync, past any tags in the way. */
  const resync = (q: number) => {
    for (q = sync(b, q); id3Size(b, q); ) q = frameAt(b, q + id3Size(b, q)) ? q + id3Size(b, q) : sync(b, q + id3Size(b, q));
    return Math.min(q, len);
  };
  const f = frameAt(b, p) ? p : resync(p + 1);
  if (p < len && f >= len) st.push([p, len - p, cutHead(p)
    ? t(`The file ends ${size(t, len - p)} into the first frame header, which takes 7: there is no audio.`, `Dosya, 7 byte’lık ilk çerçeve başlığının yalnızca ${size(t, len - p)}’ını içeriyor: ses yok.`)
    : t(`No sync word 0xFFF starts a valid header at ${hx(p)}, and scanning to the end finds none followed by another: there is no audio.`, `${hx(p)} konumunda geçerli bir başlık başlatan 0xFFF eşzamanlama sözcüğü yok; sona kadar taramak da ardından bir başkası gelen bir başlık bulmuyor: ses yok.`)]);
  else if (f > p) st.push([p, f - p, t(
    `No valid frame header at ${hx(p)}. This site then scans ahead for 0xFFF starting a valid header with another one, or the end of the file, right after its frame: the first is at ${hx(f)}, ${size(t, f - p)} on.`,
    `${hx(p)} konumunda geçerli bir çerçeve başlığı yok. Bu site o zaman ileride, geçerli bir başlık başlatan ve çerçevesinin hemen ardından bir başkası ya da dosyanın sonu gelen 0xFFF’yi arar: ilki ${size(t, f - p)} ileride, ${hx(f)} konumunda.`,
  )]);
  if (f >= len) {
    for (const [o, n, say] of st) B.step(o, n, say);
    return cutHead(p);
  }

  const n = frameAt(b, f);
  const [b1, b2, b3, b6] = [b[f + 1]!, b[f + 2]!, b[f + 3]!, b[f + 6]!];
  const crc = !(b1 & 1);
  const mpeg2 = b1 & 8;
  const prof = b2 >> 6;
  const sfi = (b2 >> 2) & 15;
  const rate = RATES[sfi]!;
  const ch = ((b2 & 1) << 2) | (b3 >> 6);
  const full = ((b[f + 5]! & 0x1f) << 6) | (b6 >> 2);
  const nb = b6 & 3;
  // with a CRC, a frame of several blocks also stores the position of each block after the first (ISO/IEC 14496-3 adts_header_error_check)
  const head = 7 + (crc ? 2 * nb + 2 : 0);
  st.push([f, 2, t(
    `Read the sync word at ${hx(f)}: ${bytes(f, 2)} starts with the 12 bits 0xFFF. The next 4 bits: ID ${mpeg2 ? '1, MPEG-2' : '0, MPEG-4'}; layer 00; protection_absent ${crc ? 0 : 1}, so ${crc ? 'a CRC-16 follows' : 'no CRC follows'} the 7-byte header.`,
    `${hx(f)} konumundaki eşzamanlama sözcüğünü oku: ${bytes(f, 2)}, 12 bitlik 0xFFF ile başlıyor. Sonraki 4 bit: ID ${mpeg2 ? '1, MPEG-2' : '0, MPEG-4'}; katman 00; protection_absent ${crc ? 0 : 1}, yani 7 byte’lık başlığın ardından ${crc ? 'CRC-16 gelir' : 'CRC gelmez'}.`,
  )]);
  const name = profile(t, b1, b2);
  st.push([f + 2, 1, t(
    `Next byte, ${hb(f + 2)}: profile ${prof}, so the audio object type is ${prof} + 1 = ${prof + 1}, ${name}; sampling frequency index ${sfi}, ${num(rate)} Hz; private bit ${(b2 >> 1) & 1}; the top bit of the channel configuration, ${b2 & 1}.`,
    `Sonraki byte ${hb(f + 2)}: profil ${prof}, yani ses nesne türü ${prof} + 1 = ${prof + 1}, ${name}; örnekleme frekansı dizini ${sfi}, ${num(rate)} Hz; özel bit ${(b2 >> 1) & 1}; kanal yapılandırmasının üst biti ${b2 & 1}.`,
  )]);
  st.push([f + 3, 4, t(
    `Next 4 bytes, ${bytes(f + 3, 4)}: channel configuration ${ch}, ${CHANNELS(t, ch)}; four copyright bits; aac_frame_length ${num(n)}, header included, so ${id3Size(b, f + n) ? 'the frame ends' : 'the next frame is'} at ${hx(f)} + ${num(n)} = ${hx(f + n)}; buffer fullness ${hx(full)}${full === 0x7ff ? ', variable bit rate' : ''}; number_of_raw_data_blocks_in_frame ${nb}, so ${nb} + 1 = ${nb + 1} block${nb ? 's' : ''} of 1,024 samples per channel.`,
    `Sonraki 4 byte ${bytes(f + 3, 4)}: kanal yapılandırması ${ch}, ${CHANNELS(t, ch)}; dört telif biti; aac_frame_length ${num(n)}, başlık dahil, yani ${id3Size(b, f + n) ? 'çerçevenin sonu' : 'sonraki çerçeve'} ${hx(f)} + ${num(n)} = ${hx(f + n)} konumunda; arabellek doluluğu ${hx(full)}${full === 0x7ff ? ', değişken bit hızı' : ''}; number_of_raw_data_blocks_in_frame ${nb}, yani kanal başına 1.024 örneklik ${nb} + 1 = ${nb + 1} blok.`,
  ) + (f + n > len ? t(` The file ends at ${hx(len)}, ${size(t, f + n - len)} short of that: this frame is cut.`, ` Dosya ${hx(len)} konumunda, bunun ${size(t, f + n - len)} gerisinde bitiyor: bu çerçeve kesik.`) : '')
    + (n < head ? t(` That is shorter than the ${head}-byte header: the frame is damaged.`, ` Bu, ${head} byte’lık başlıktan kısa: çerçeve bozuk.`)
      : n === head ? t(` That leaves no raw data after the ${head}-byte header.`, ` Bu, ${head} byte’lık başlıktan sonra ham veriye yer bırakmıyor.`) : '')]);
  if (crc && f + 7 < len) {
    const c = f + head <= Math.min(f + n, len) ? `0x${H2[b[f + head - 2]!]}${H2[b[f + head - 1]!]}` : '';
    const tail = !c ? (n < head ? t(`, but the frame ends at ${hx(f + n)} before it.`, `, ama çerçeve ondan önce ${hx(f + n)} konumunda bitiyor.`) : t(`, but the file ends at ${hx(len)} before it.`, `, ama dosya ondan önce ${hx(len)} konumunda bitiyor.`))
      : nb ? t(`: ${c}. This site does not check it.`, `: ${c}. Bu site onu denetlemez.`)
      : t(`: ${c}. A decoder that checks it runs CRC-16 over the header and the protected bits of the raw data; this site does not check it.`, `: ${c}. Onu denetleyen bir çözücü başlık ve ham verinin korunan bitleri üzerinde CRC-16 hesaplar; bu site denetlemez.`);
    st.push([f + 7, Math.min(head, n) - 7, nb
      ? t(`Read ${nb} raw_data_block_position value${nb > 1 ? 's' : ''}, 2 bytes each, then the header CRC-16`, `2’şer byte’lık ${nb} raw_data_block_position değerini, ardından başlığın CRC-16’sını oku`) + tail + t(` Each of the ${nb + 1} blocks also ends with its own CRC-16.`, ` ${nb + 1} bloğun her biri de kendi CRC-16’sıyla biter.`)
      : t(`Read the CRC-16 at ${hx(f + 7)}`, `${hx(f + 7)} konumundaki CRC-16’yı oku`) + tail]);
  }
  const end = Math.min(f + n, len);
  if (f + head < end) st.push([f + head, end - f - head, t(
    `The raw data starts at ${hx(f)} + ${head} = ${hx(f + head)}: ${size(t, n - head)} of encoded AAC${f + n > len ? `, of which the file holds ${num(end - f - head)}` : ''}, ${nb ? `${nb + 1} blocks` : 'one block'} of 1,024 samples per channel. This site does not decode it.`,
    `Ham veri ${hx(f)} + ${head} = ${hx(f + head)} konumunda başlar: ${size(t, n - head)} kodlanmış AAC${f + n > len ? `; dosyada bunun ${num(end - f - head)} byte’ı var` : ''}, kanal başına 1.024 örneklik ${nb ? `${nb + 1} blok` : 'tek blok'}. Bu site onu çözmez.`,
  )]);

  // walk every frame: each header is O(1), so the walk is linear in the file
  let q = f, count = 0, blocks = 0, tags = 0, mid = -1, mixed = false, gaps = 0, gapBytes = 0, gap = -1, gapEnd = 0, last = f, cut = false, rest = -1;
  while (q < len) {
    const m = frameAt(b, q);
    const skip = id3Size(b, q);
    if (skip) {
      if (!tags++) mid = q;
      q += skip;
      continue;
    }
    if (!m) {
      const r = sync(b, q + 1);
      if (r >= len) {
        rest = q;
        break;
      }
      gaps++;
      gapBytes += r - q;
      if (gap < 0) [gap, gapEnd] = [q, r];
      q = r;
      continue;
    }
    last = q;
    if (q + m > len) {
      cut = true;
      break;
    }
    count++;
    blocks += (b[q + 6]! & 3) + 1;
    if (((b[q + 2]! >> 2) & 15) !== sfi) mixed = true;
    q += m;
  }

  const f2 = f + n;
  const two = f2 < len && frameAt(b, f2) > 0;
  if (two) {
    const same = b[f2 + 1] === b1 && b[f2 + 2] === b2 && b[f2 + 3]! >> 4 === b3 >> 4;
    st.push([f2, 7, t(
      `Go to ${hx(f2)}: ${bytes(f2, 2)} is the next sync word. Read its header the same way; ${same ? 'its fixed part repeats the first frame’s: same version, profile, rate and channels' : 'its fixed part differs from the first frame’s'}.`,
      `${hx(f2)} konumuna git: ${bytes(f2, 2)} sonraki eşzamanlama sözcüğü. Başlığını aynı biçimde oku; ${same ? 'sabit kısmı ilk çerçeveninkini tekrarlıyor: sürüm, profil, hız ve kanallar aynı' : 'sabit kısmı ilk çerçeveninkinden farklı'}.`,
    )]);
  }
  if (mid >= 0) st.push([mid, id3Size(b, mid), t(
    `“ID3” at ${hx(mid)} starts an ID3v2 tag between frames, ${size(t, id3Size(b, mid))} long. Skip it by its size; the audio goes on after it.${tags > 1 ? ` The file holds ${num(tags)} such tags after its first frame.` : ''}`,
    `${hx(mid)} konumundaki “ID3”, çerçevelerin arasında ${size(t, id3Size(b, mid))} uzunluğunda bir ID3v2 etiketini başlatır. Boyutuna bakarak atla; ses ondan sonra sürer.${tags > 1 ? ` Dosyada ilk çerçeveden sonra böyle ${num(tags)} etiket var.` : ''}`,
  )]);
  if (gap >= 0) st.push([gap, gapEnd - gap, t(
    `${hx(gap)} holds ${bytes(gap, 2)}, not a valid frame header: sync is lost. This site then scans ahead for 0xFFF starting a valid header with another one, or the end of the file, right after its frame: the next is at ${hx(gapEnd)}, ${size(t, gapEnd - gap)} on.`,
    `${hx(gap)} konumunda ${bytes(gap, 2)} var, geçerli bir çerçeve başlığı değil: eşzaman kayboldu. Bu site o zaman ileride, geçerli bir başlık başlatan ve çerçevesinin hemen ardından bir başkası ya da dosyanın sonu gelen 0xFFF’yi arar: sonraki ${size(t, gapEnd - gap)} ileride, ${hx(gapEnd)} konumunda.`,
  )]);

  const L = frameAt(b, last);
  const samples = blocks * 1024;
  const secs = (x: number) => {
    const v = String(Number(x.toPrecision(4)));
    return `${Number(v) === x ? '=' : '≈'} ${t(v, v.replace('.', ','))} ${t('s', 'saniye')}`;
  };
  const tally = (count
    ? t(` Whole frames: ${num(count)}, with ${num(blocks)} block${blocks === 1 ? '' : 's'} × 1,024 = ${num(samples)} samples per channel.`, ` Tam çerçeve sayısı ${num(count)}; ${num(blocks)} blok × 1.024 = kanal başına ${num(samples)} örnek.`)
      + (mixed ? t(' The sampling frequency index changes between frames, so no single duration follows.', ' Örnekleme frekansı dizini çerçeveden çerçeveye değişiyor; tek bir süre çıkmaz.')
        : t(` Duration: ${num(samples)} / ${num(rate)} ${secs(samples / rate)}.`, ` Süre: ${num(samples)} / ${num(rate)} ${secs(samples / rate)}.`))
    : t(' No frame is whole, so no duration follows.', ' Hiçbir çerçeve tam değil; süre çıkmaz.'))
    + (gaps ? t(` On the way, ${num(gaps)} stretch${gaps === 1 ? '' : 'es'} of non-audio data, ${size(t, gapBytes)} in all, ${gaps === 1 ? 'was' : 'were'} skipped.`, ` Yol üzerinde toplam ${size(t, gapBytes)} tutan ${num(gaps)} ses dışı veri parçası atlandı.`) : '');
  const ends = cut
    ? (last === f ? '' : t(` It claims ${size(t, L)}, but only ${size(t, len - last)} are left: it is cut and not counted.`, ` ${size(t, L)} olduğunu söylüyor, ama yalnızca ${size(t, len - last)} kaldı: kesik, sayılmaz.`))
    : last + L === len ? t(` It ends at ${hx(len)}, the end of the file.`, ` ${hx(len)} konumunda, dosyanın sonunda biter.`) : t(` It ends at ${hx(last + L)}.`, ` ${hx(last + L)} konumunda biter.`);
  if (last !== f && !(two && last === f2 && !gaps)) st.push([last, 7, t(
    `Walk the other frames the same way, each at the one before plus its aac_frame_length. The last is at ${hx(last)}.`,
    `Diğer çerçeveleri de aynı biçimde oku; her birinin yeri, öncekinin konumuna onun aac_frame_length değeri eklenerek bulunur. Sonuncusu ${hx(last)} konumunda.`,
  ) + ends + tally]);
  else st.at(-1)![2] += (last === f && rest < 0 ? t(' This is the only frame.', ' Tek çerçeve bu.') : '') + ends + tally;

  if (rest >= 0) {
    const r = len - rest;
    let title = '';
    for (let i = rest + 3; i < rest + 33 && b[i]; i++) title += String.fromCharCode(b[i]!);
    title = title.trim();
    st.push([rest, r, r === 128 && at(b, rest, 'TAG')
      ? t(`The last 128 bytes start with “TAG”: an ID3v1 tag${title ? `, title “${title}”` : ''}. It is read from the end of the file and is not audio.`, `Son 128 byte “TAG” ile başlıyor: bir ID3v1 etiketi${title ? `, başlık “${title}”` : ''}. Dosyanın sonundan okunur, ses değildir.`)
      : cutHead(rest)
        ? t(`The file ends ${size(t, r)} into another frame header, which takes 7: that frame is cut off.`, `Dosya, 7 byte’lık bir sonraki çerçeve başlığının yalnızca ${size(t, r)}’ını içeriyor: o çerçeve kesik.`)
        : t(`No valid frame header starts at ${hx(rest)}, and scanning to the end finds none followed by another: the last ${size(t, r)} are not audio.`, `${hx(rest)} konumunda geçerli bir çerçeve başlığı yok; sona kadar taramak da ardından bir başkası gelen bir başlık bulmuyor: son ${size(t, r)} ses değil.`)]);
  }
  for (const [o, n, say] of st) B.step(o, n, say);
  return cut || (rest >= 0 && cutHead(rest));
}
