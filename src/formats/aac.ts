import { at, by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const MAX_FRAMES = 5_000;
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** Bytes taken by a leading ID3v2 tag, or 0. */
function id3Size(b: Uint8Array) {
  if (b.length < 10 || !at(b, 0, 'ID3') || (b[6]! | b[7]! | b[8]! | b[9]!) & 0x80) return 0;
  return 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!) + (b[5]! & 0x10 ? 10 : 0);
}

/** Frame length when an ADTS header starts at p: sync 0xFFF, layer 00, a valid sample rate. */
function frameAt(b: Uint8Array, p: number) {
  if (p + 7 > b.length || b[p] !== 0xff || (b[p + 1]! & 0xf6) !== 0xf0 || (b[p + 2]! >> 2 & 15) > 12) return 0;
  const n = ((b[p + 3]! & 3) << 11) | (b[p + 4]! << 3) | (b[p + 5]! >> 5);
  return n >= 7 + (b[p + 1]! & 1 ? 0 : 2) ? n : 0;
}

/** ADTS: a valid frame header at the start (or after an ID3v2 tag), followed by another one or the end of the file. */
export function aacMatch(b: Uint8Array) {
  const p = id3Size(b);
  const n = frameAt(b, p);
  // a first frame cut by the end of the file still counts, so truncated files are recognised
  return n > 0 && (p + n >= b.length || frameAt(b, p + n) > 0 || (p + n + 7 > b.length && b[p + n] === 0xff));
}

const PROFILE = (t: T) => [t('AAC Main', 'AAC Main'), 'AAC LC', 'AAC SSR', 'AAC LTP'];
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
    { at: 6, w: 2, name: t('Profile', 'Profil'), vals: Object.fromEntries(PROFILE(t).map((x, i) => [i, x])), desc: t('Audio object type minus 1.', 'Ses nesne türü eksi 1.') },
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
  let p = Math.min(id3Size(b), b.length);
  if (p) {
    B.group(t('ID3v2 tag', 'ID3v2 etiketi'));
    B.add(0, Math.min(10, p), 'hdr', t('ID3v2 header', 'ID3v2 başlığı'), `ID3v2.${b[3]}.${b[4]}`, t('Some encoders put an ID3v2 tag before the ADTS frames for title and artist.', 'Bazı kodlayıcılar başlık ve sanatçı için ADTS çerçevelerinden önce bir ID3v2 etiketi koyar.'));
    if (p > 10) B.add(10, p - 10, 'dat', t('ID3v2 frames', 'ID3v2 çerçeveleri'), by(p - 10));
  }
  let i = 0;
  while (p < b.length && i < MAX_FRAMES) {
    const n = frameAt(b, p);
    if (!n) {
      // the file ends inside a frame header
      if (p + 7 > b.length && b[p] === 0xff) B.short(b.length);
      // lost sync: look for the next frame header, or stop
      let q = p + 1;
      while (q < b.length && !(frameAt(b, q) && (q + frameAt(b, q) === b.length || frameAt(b, q + frameAt(b, q))))) q++;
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
    B.add(p + 2, 1, 'hdr', t('Profile and sample rate', 'Profil ve örnekleme hızı'), `${PROFILE(t)[b2 >> 6]}, ${RATES[(b2 >> 2) & 15]} Hz`, t('2 bits of audio object type minus 1, 4 bits of sampling frequency index, the private bit and the top bit of the channel configuration.', 'Ses nesne türü eksi 1 için 2 bit, örnekleme frekansı dizini için 4 bit, özel bit ve kanal yapılandırmasının en üst biti.'));
    B.bits(PROFILE_BITS);
    B.add(p + 3, 4, 'len', t('Channels and frame length', 'Kanallar ve çerçeve uzunluğu'), `${CHANNELS(t, ch)}, ${by(n)}, ${full === 0x7ff ? t('VBR', 'VBR') : t(`fullness ${hx(full)}`, `doluluk ${hx(full)}`)}, ${blocks === 1 ? t('1 block', '1 blok') : t(`${blocks} blocks`, `${blocks} blok`)}`, t('Channel configuration, four copyright bits, the 13-bit frame length including this header, the 11-bit buffer fullness (0x7FF means variable bit rate) and the number of raw data blocks minus 1.', 'Kanal yapılandırması, dört telif biti, bu başlık dahil 13 bitlik çerçeve uzunluğu, 11 bitlik arabellek doluluğu (0x7FF değişken bit hızı demektir) ve ham veri bloğu sayısı eksi 1.'));
    B.bits(LEN_BITS, false);
    if (p + n > b.length) B.bad(true);
    let q = p + 7;
    if (crc && q + 2 <= b.length) q = B.add(q, 2, 'chk', 'CRC', hx((b[q]! << 8) | b[q + 1]!), t('CRC-16 over the header and the protected bits of the raw data.', 'Başlık ve ham verinin korunan bitleri üzerinde CRC-16.'));
    const end = Math.min(p + n, b.length);
    if (q < end) B.add(q, end - q, 'dat', t('Raw data block', 'Ham veri bloğu'), by(end - q), t('Encoded AAC audio: 1024 samples per channel for each block.', 'Kodlanmış AAC sesi: her blok için kanal başına 1024 örnek.'));
    p = end;
    i++;
  }
  if (p < b.length) {
    B.group(t('Remaining frames', 'Kalan çerçeveler'));
    // shortcut: frames past MAX_FRAMES are one field, upgrade with paging in the viewer
    B.add(p, b.length - p, 'dat', t('Remaining frames', 'Kalan çerçeveler'), by(b.length - p), t(`Only the first ${MAX_FRAMES} frames are mapped one by one.`, `Yalnızca ilk ${MAX_FRAMES} çerçeve tek tek gösterilir.`));
  }
}
