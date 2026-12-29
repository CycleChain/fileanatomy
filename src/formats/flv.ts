import { at, by, float, reader } from '../core/bytes';
import { size } from '../core/model';
import type { Builder } from '../core/model';
import { FIXED, SOUND, soundBits, soundName, VIDEO } from './flash';

/** Tags mapped one by one; the rest are one field. */
const MAX_TAGS = 5_000;
/** Objects inside objects of the script data. */
const MAX_DEPTH = 8;

/** "FLV" and version 1, the only one there is. */
export const flvMatch = (b: Uint8Array) => at(b, 0, 'FLV\x01');

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

export function flv(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const u24 = (o: number) => (b[o]! << 16) | (b[o + 1]! << 8) | b[o + 2]!;
  const view = new DataView(b.buffer, b.byteOffset, len);
  const f64 = (o: number) => view.getFloat64(o);
  const ms = (x: number) => `${x} ms`;
  const units: Record<string, string> = { duration: ' s', width: ' px', height: ' px', framerate: t(' fps', ' kare/sn'), videodatarate: ' kb/s', audiodatarate: ' kb/s', audiosamplerate: ' Hz', audiosamplesize: ' bit', audiodelay: ' s', filesize: ' byte' };
  /** What the tour has already shown: it follows the first tag of each sort. */
  const seen = new Set<string>();
  const once = (key: string, o: number, n: number, en: string, tr: string) => {
    if (!seen.has(key)) B.step(o, n, t(en, tr));
    seen.add(key);
  };

  B.group(t('Header', 'Başlık'));
  B.add(0, 3, 'sig', t('Signature', 'İmza'), 'FLV', t('The ASCII letters FLV start every Flash Video file.', 'Her Flash Video dosyası FLV harfleriyle (ASCII) başlar.'));
  if (len < 9) {
    if (len > 3) B.add(3, len - 3, 'hdr', t('Truncated header', 'Kesik başlık'), by(len - 3), t('The header is 9 bytes long; the file ends inside it.', 'Başlık 9 byte’tır; dosya onun içinde bitiyor.'));
    return B.short(len);
  }
  B.add(3, 1, 'hdr', t('Version', 'Sürüm'), b[3]!, t('Always 1.', 'Her zaman 1.'));
  if (b[3] !== 1) B.bad();
  const flags = b[4]!;
  const has = [flags & 4 && t('audio', 'ses'), flags & 1 && 'video'].filter(Boolean).join(' + ');
  B.add(4, 1, 'hdr', t('Contents flags', 'İçerik bayrakları'), has || t('nothing announced', 'hiçbir şey bildirilmemiş'), t('Says which kinds of tags to expect. A live stream may set both before it knows.', 'Hangi tür etiketlerin bekleneceğini söyler. Canlı yayın, henüz bilmeden ikisini de işaretleyebilir.'));
  B.bits([{ at: 2, name: t('Audio tags', 'Ses etiketleri') }, { at: 0, name: t('Video tags', 'Video etiketleri') }]);
  const off = r.u32(5);
  B.add(5, 4, 'len', t('Header length', 'Başlık uzunluğu'), by(off), t('Where the body starts. 9 in version 1; the field leaves room for longer headers.', 'Gövdenin başladığı yer. Sürüm 1’de 9’dur; alan daha uzun başlıklara yer bırakır.'));
  if (off > len) B.bad(true);
  else if (off < 9) B.bad();
  B.step(0, 9, t(
    `Read the 9-byte header: the letters FLV, version ${b[3]}, the flags (${has || 'nothing announced'}) and the header length, ${off}, big-endian like every number in this format.`,
    `9 byte’lık başlığı oku: FLV harfleri, sürüm ${b[3]}, bayraklar (${has || 'hiçbir şey bildirilmemiş'}) ve başlık uzunluğu, ${off}. Bu biçimdeki bütün sayılar gibi o da big-endian.`,
  ));
  let p = 9;
  if (off > 9 && off <= len) p = B.add(9, off - 9, 'dat', t('Header extension', 'Başlık eki'), by(off - 9), t('Bytes that version 1 does not define.', 'Sürüm 1’in tanımlamadığı byte’lar.'));

  /** The size word after a tag; false when the file ends before it is whole. */
  const back = (o: number, want: number, desc: string) => {
    if (o + 4 > len) {
      if (o < len) B.add(o, len - o, 'len', t('Previous tag size', 'Önceki etiketin boyutu'), t('cut', 'kesik'), desc);
      // players do not need the last one
      B.short(len, want > 0);
      return false;
    }
    const x = r.u32(o);
    B.add(o, 4, 'len', t('Previous tag size', 'Önceki etiketin boyutu'), by(x) + (x === want ? '' : t(` · expected ${want}`, ` · beklenen ${want}`)), desc);
    if (x !== want) B.bad('warn');
    return true;
  };
  B.group(t('Body', 'Gövde'));
  if (!back(p, 0, t('Size of the tag before this point. There is none before the first tag, so it is 0.', 'Bu noktadan önceki etiketin boyutu. İlk etiketten önce etiket olmadığı için 0’dır.'))) return;
  B.step(p, 4, t('Skip four bytes: every tag is followed by its own size, so a player can also walk backwards. Before the first tag that size is 0.', 'Dört byte atla: her etiketin ardından kendi boyutu gelir, böylece oynatıcı geriye doğru da ilerleyebilir. İlk etiketten önce bu boyut 0’dır.'));
  p += 4;

  // ---- script data: AMF0 values
  const show = (key: string, x: number) => {
    const names = key === 'videocodecid' ? VIDEO(t) : key === 'audiocodecid' ? SOUND(t) : null;
    if (names?.[x]) return `${x} (${names[x]})`;
    // Enhanced RTMP writes the four letters of the codec as one number
    if (names && Number.isInteger(x) && x > 0x20202020 && x < 0x7f7f7f7f) return `${x} (${String.fromCharCode(x >>> 24, (x >> 16) & 255, (x >> 8) & 255, x & 255)})`;
    return float(t, x, Object.hasOwn(units, key) ? units[key] : '');
  };
  const text = (o: number, n: number) => `"${r.utf(o, n)}"`;
  /** Maps the value at `o` and returns where it ends, or ~(where it broke off) when it is not whole or its type is not known. */
  const value = (o: number, z: number, key: string, depth: number): number => {
    const type = b[o]!;
    const name = key || t('Value', 'Değer');
    const need = [9, 2, 3, 1, 0, 1, 1, 3, 5, 0, 5, 11, 5][type] ?? 0;
    if (!need || o + need > z) return ~o;
    if (type === 0) return B.add(o, 9, 'dat', name, show(key, f64(o + 1)), t('Type 0, a number: an 8-byte big-endian float.', 'Tür 0, sayı: 8 byte’lık big-endian kayan nokta.'));
    if (type === 1) return B.add(o, 2, 'dat', name, b[o + 1] ? t('true', 'doğru') : t('false', 'yanlış'), t('Type 1, a boolean.', 'Tür 1, doğru ya da yanlış.'));
    if (type === 2 || type === 12) {
      const h = type === 2 ? 3 : 5;
      const n = type === 2 ? r.u16(o + 1) : r.u32(o + 1);
      if (o + h + n > z) return ~o;
      return B.add(o, h + n, 'str', name, text(o + h, n), type === 2 ? t('Type 2, a string: a 16-bit length, then UTF-8 text.', 'Tür 2, metin: 16 bitlik uzunluk, ardından UTF-8 metin.') : t('Type 12, a long string: a 32-bit length, then UTF-8 text.', 'Tür 12, uzun metin: 32 bitlik uzunluk, ardından UTF-8 metin.'));
    }
    if (type === 5 || type === 6) return B.add(o, 1, 'dat', name, type === 5 ? 'null' : 'undefined', t('A type byte with no value after it.', 'Ardından değer gelmeyen bir tür byte’ı.'));
    if (type === 7) return B.add(o, 3, 'dat', name, t(`reference ${r.u16(o + 1)}`, `${r.u16(o + 1)} numaralı başvuru`), t('Type 7: the number of an object that came earlier.', 'Tür 7: daha önce geçen bir nesnenin numarası.'));
    if (type === 11) {
      const d = f64(o + 1);
      return B.add(o, 11, 'dat', name, Math.abs(d) <= 8.64e15 ? new Date(d).toISOString() : t('not a usable date', 'kullanılabilir bir tarih değil'), t('Type 11, a date: milliseconds since 1970 and a time zone in minutes.', 'Tür 11, tarih: 1970’ten bu yana geçen milisaniye ve dakika olarak saat dilimi.'));
    }
    if (depth >= MAX_DEPTH) return ~o;
    if (type === 10) {
      const n = r.u32(o + 1);
      B.add(o, 5, 'len', name, t(`array of ${n}`, `${n} öğeli dizi`), t('Type 10, a strict array: a count, then the values.', 'Tür 10, sıralı dizi: öğe sayısı, ardından değerler.'));
      o += 5;
      // the seek index of a long file is thousands of numbers: one field
      let k = 0;
      while (k < n && o + 9 * (k + 1) <= z && b[o + 9 * k] === 0) k++;
      if (k) {
        const head = Array.from({ length: Math.min(k, 6) }, (_, i) => float(t, f64(o + 9 * i + 1))).join(', ');
        o = B.add(o, 9 * k, 'dat', t(`${name}: numbers`, `${name}: sayılar`), head + (k > 6 ? ', …' : ''), t('One type byte and an 8-byte float each.', 'Her biri bir tür byte’ı ve 8 byte’lık kayan nokta.'));
      }
      for (; k < n; k++) if (o >= z) return ~o; else if ((o = value(o, z, `${name} ${k}`, depth + 1)) < 0) return o;
      return o;
    }
    // 3, an object, and 8, an ECMA array, which is an object with a count in front
    const n = type === 8 ? r.u32(o + 1) : 0;
    o = B.add(o, type === 8 ? 5 : 1, 'hdr', name, type === 8 ? t(`list of about ${n} properties`, `yaklaşık ${n} özellikli liste`) : t('object', 'nesne'), type === 8 ? t('Type 8, an ECMA array: named values. The count is only a hint; the end marker closes the list.', 'Tür 8, ECMA dizisi: adlı değerler. Sayı yalnızca ipucudur; listeyi bitiş işareti kapatır.') : t('Type 3, an object: named values up to the end marker.', 'Tür 3, nesne: bitiş işaretine kadar adlı değerler.'));
    while (o + 3 <= z) {
      const k = r.u16(o);
      if (!k && b[o + 2] === 9) return B.add(o, 3, 'hdr', t('End of the list', 'Listenin sonu'), '00 00 09', t('An empty name and type 9.', 'Boş bir ad ve tür 9.'));
      if (o + 2 + k >= z) return ~o;
      const prop = r.utf(o + 2, k);
      o = B.add(o, 2 + k, 'str', t('Property name', 'Özellik adı'), prop, t('A 16-bit length and the name.', '16 bitlik uzunluk ve ad.'));
      if ((o = value(o, z, prop, depth + 1)) < 0) return o;
    }
    return o === z ? o : ~o;
  };
  /** Maps the values up to z and returns where the last readable one ends. */
  const script = (o: number, z: number) => {
    for (let k = 0; o < z; k++) {
      const next = value(o, z, k ? '' : t('Event name', 'Olay adı'), 0);
      if (next < 0) return ~next;
      o = next;
    }
    return o;
  };

  // ---- audio and video
  const fourcc = (o: number, z: number) => {
    if (o + 4 > z) return '';
    const cc = r.str(o, 4);
    B.add(o, 4, 'hdr', t('Codec (FourCC)', 'Codec (FourCC)'), /^[ -~]{4}$/.test(cc) ? cc : t('not text', 'metin değil'), t('Enhanced RTMP names the codec with four letters instead of a number.', 'Enhanced RTMP codec’i bir numara yerine dört harfle adlandırır.'));
    return cc;
  };
  const dat = (o: number, z: number, name: string, desc = '') => {
    if (o < z) B.add(o, z - o, 'dat', name, by(z - o), desc);
  };
  const frameData = (o: number, z: number) => dat(o, z, t('Compressed video frame', 'Sıkıştırılmış video karesi'), t('Goes to the video decoder as it is.', 'Olduğu gibi video çözücüsüne gider.'));
  const encrypted = (o: number, z: number) => dat(o, z, t('Filtered data', 'Filtrelenmiş veri'), t('The Filter bit is set: a filter header with an encryption method, then the payload. The header says whether this packet is encrypted.', 'Filter biti açık: şifreleme yöntemini veren bir filtre başlığı, ardından yük. Bu paketin şifreli olup olmadığını başlık söyler.'));

  const audio = (o: number, z: number, enc: boolean) => {
    const x = b[o]!;
    const f = x >> 4;
    if (f === 9) {
      const type = x & 15;
      const types: Record<number, string> = { 0: t('sequence start', 'dizi başlangıcı'), 1: t('coded frames', 'kodlanmış kareler'), 2: t('sequence end', 'dizi sonu'), 4: t('channel layout', 'kanal düzeni'), 5: t('several tracks', 'birden çok iz'), 7: t('modifier', 'değiştirici') };
      B.add(o, 1, 'hdr', t('Audio header', 'Ses başlığı'), `Enhanced RTMP, ${types[type] ?? t(`packet type ${type}`, `paket türü ${type}`)}`, t('Sound format 9 means that the low four bits are a packet type and a FourCC follows.', 'Ses biçimi 9, düşük dört bitin paket türü olduğunu ve bir FourCC geldiğini belirtir.'));
      B.bits([{ at: 4, w: 4, name: t('Sound format', 'Ses biçimi'), vals: SOUND(t) }, { at: 0, w: 4, name: t('Packet type', 'Paket türü'), vals: types }]);
      if (enc) return encrypted(o + 1, z);
      if (type === 5 || type === 7) return dat(o + 1, z, t('Enhanced RTMP data', 'Enhanced RTMP verisi'));
      const cc = fourcc(o + 1, z);
      if (!cc) return dat(o + 1, z, t('Truncated data', 'Kesik veri'));
      return dat(o + 5, z, type === 0 ? t('Decoder configuration', 'Çözücü yapılandırması') : type === 4 ? t('Channel layout', 'Kanal düzeni') : t('Compressed audio', 'Sıkıştırılmış ses'));
    }
    B.add(o, 1, 'hdr', t('Audio header', 'Ses başlığı'), soundName(t, x), f === 10 ? t('For AAC the rate and channel bits are fixed (44 kHz, stereo); the real values are in the sequence header.', 'AAC’de hız ve kanal bitleri sabittir (44 kHz, stereo); gerçek değerler dizi başlığındadır.') : FIXED.includes(f) ? t('The format fixes the rate and the channels, so players ignore the bits for them.', 'Hız ve kanal sayısını biçim belirler; oynatıcılar bu bitleri dikkate almaz.') : t('Codec, sample rate, sample size and channels in one byte.', 'Tek byte’ta codec, örnekleme hızı, örnek boyutu ve kanal sayısı.'));
    B.bits(soundBits(t));
    let q = o + 1;
    if (f === 10 && q < z) {
      const seq = b[q] === 0;
      B.add(q, 1, 'hdr', t('AAC packet type', 'AAC paket türü'), seq ? t('0 (sequence header)', '0 (dizi başlığı)') : b[q] === 1 ? t('1 (raw frame)', '1 (ham kare)') : b[q]!, t('The first AAC tag configures the decoder; the others carry frames.', 'İlk AAC etiketi çözücüyü yapılandırır; diğerleri kare taşır.'));
      q++;
      if (enc) return encrypted(q, z);
      if (seq) {
        if (q + 2 > z) return dat(q, z, t('Truncated data', 'Kesik veri'));
        // object type 31 means that 6 more bits hold the type, counted from 32
        const long = b[q]! >> 3 === 31;
        if (long && q + 3 > z) return dat(q, z, t('Truncated data', 'Kesik veri'));
        const w = long ? u24(q) >> 2 : r.u16(q);
        const [kind, rate, ch] = [long ? 32 + ((w >> 11) & 63) : w >> 11, (w >> 7) & 15, (w >> 3) & 15];
        const say = `${kind === 2 ? 'AAC LC' : t(`object type ${kind}`, `nesne türü ${kind}`)}${AAC_RATES[rate] ? `, ${AAC_RATES[rate]} Hz, ${ch === 1 ? 'mono' : ch === 2 ? 'stereo' : t(`channel layout ${ch}`, `kanal düzeni ${ch}`)}` : ''}`;
        B.add(q, z - q, 'hdr', 'AudioSpecificConfig', say, t('5 bits of object type, 4 of sample rate index and 4 of channel layout (ISO/IEC 14496-3). An ADTS file repeats the same values before every frame.', '5 bit nesne türü, 4 bit örnekleme hızı sırası ve 4 bit kanal düzeni (ISO/IEC 14496-3). ADTS dosyası aynı değerleri her karenin önünde yineler.'));
        return once('asc', q, z - q, `Configure the AAC decoder: ${say}. The audio header says 44 kHz stereo for every AAC file, so only these bytes count.`, `AAC çözücüsünü yapılandır: ${say}. Ses başlığı her AAC dosyasında 44 kHz stereo der; bu yüzden yalnızca bu byte’lar geçerlidir.`);
      }
    }
    if (enc) return encrypted(q, z);
    const codec = SOUND(t)[f] ?? t(`format ${f}`, `biçim ${f}`);
    once('audio', o, z - o, `Hand ${size(t, z - q)} of audio to the decoder: ${codec}.${f === 10 ? ' The AAC frame has no header of its own; the tag gives its length and time.' : ''}`, `Çözücüye ${size(t, z - q)} ses ver: ${codec}.${f === 10 ? ' AAC karesinin kendi başlığı yoktur; uzunluğunu ve zamanını etiket verir.' : ''}`);
    dat(q, z, t('Audio data', 'Ses verisi'), t('Goes to the audio decoder as it is.', 'Olduğu gibi ses çözücüsüne gider.'));
  };

  /** AVCDecoderConfigurationRecord, the same bytes as the avcC box of an MP4 file. */
  const avcc = (o: number, z: number) => {
    if (o + 6 > z) return dat(o, z, t('Truncated data', 'Kesik veri'));
    B.add(o, 1, 'hdr', t('Configuration version', 'Yapılandırma sürümü'), b[o]!);
    B.add(o + 1, 1, 'hdr', t('H.264 profile', 'H.264 profili'), `${b[o + 1]}${{ 66: ' (Baseline)', 77: ' (Main)', 88: ' (Extended)', 100: ' (High)', 110: ' (High 10)', 122: ' (High 4:2:2)', 244: ' (High 4:4:4)' }[b[o + 1]!] ?? ''}`);
    B.add(o + 2, 1, 'hdr', t('Compatible profiles', 'Uyumlu profiller'), '0x' + b[o + 2]!.toString(16).toUpperCase());
    B.add(o + 3, 1, 'hdr', t('H.264 level', 'H.264 seviyesi'), (b[o + 3]! / 10).toFixed(1));
    const w = (b[o + 4]! & 3) + 1;
    B.add(o + 4, 1, 'len', t('NAL length size', 'NAL uzunluk boyutu'), by(w), t('How many bytes give the length in front of each NAL unit of a frame.', 'Bir karedeki her NAL biriminin önündeki uzunluğun kaç byte olduğu.'));
    let q = o + 5;
    for (const [what, mask] of [['SPS', 31], ['PPS', 255]] as const) {
      if (q >= z) break;
      const n = b[q]! & mask;
      B.add(q, 1, 'len', t(`${what} count`, `${what} sayısı`), n, what === 'SPS' ? t('Sequence parameter sets: picture size, frame rate, reference frames.', 'Dizi parametre kümeleri: görüntü boyutu, kare hızı, başvuru kareleri.') : t('Picture parameter sets: how the entropy coder and the slices are set up.', 'Görüntü parametre kümeleri: entropi kodlayıcısının ve dilimlerin ayarı.'));
      q++;
      for (let i = 0; i < n; i++) {
        const k = q + 2 <= z ? r.u16(q) : 0;
        if (q + 2 + k > z) return dat(q, z, t('Truncated data', 'Kesik veri'));
        B.add(q, 2, 'len', t(`${what} length`, `${what} uzunluğu`), by(k));
        dat(q + 2, q + 2 + k, what);
        q += 2 + k;
      }
    }
    dat(q, z, t('Profile extension', 'Profil eki'), t('High profiles add the chroma format and bit depths.', 'High profilleri renk biçimini ve bit derinliklerini ekler.'));
    once('avcc', o, z - o, `Configure the H.264 decoder from ${size(t, z - o)}: profile ${b[o + 1]}, level ${(b[o + 3]! / 10).toFixed(1)}, the SPS and the PPS. An MP4 file keeps the same record in its avcC box.`, `H.264 çözücüsünü ${size(t, z - o)} ile yapılandır: profil ${b[o + 1]}, seviye ${(b[o + 3]! / 10).toFixed(1)}, SPS ve PPS. MP4 dosyası aynı kaydı avcC kutusunda tutar.`);
  };

  const FRAMES: Record<number, string> = { 1: t('key frame', 'anahtar kare'), 2: t('inter frame', 'ara kare'), 3: t('disposable inter frame', 'atılabilir ara kare'), 4: t('generated key frame', 'üretilmiş anahtar kare'), 5: t('command', 'komut') };
  const cts = (o: number) => {
    const d = (u24(o) << 8) >> 8;
    B.add(o, 3, 'hdr', t('Composition time', 'Gösterim farkı'), ms(d), t('Signed: how much later than the tag’s time the frame is shown. Not zero when frames are stored in a different order than shown (B-frames).', 'İşaretli: karenin etiketin zamanından ne kadar sonra gösterildiği. Kareler gösterim sırasından farklı saklandığında (B kareleri) sıfır olmaz.'));
  };
  const video = (o: number, z: number, enc: boolean) => {
    const x = b[o]!;
    let q = o + 1;
    if (x & 0x80) {
      const type = x & 15;
      const frame = (x >> 4) & 7;
      const types: Record<number, string> = { 0: t('sequence start', 'dizi başlangıcı'), 1: t('coded frames', 'kodlanmış kareler'), 2: t('sequence end', 'dizi sonu'), 3: t('coded frames, no composition time', 'kodlanmış kareler, gösterim farkı yok'), 4: t('metadata', 'meta veri'), 5: t('MPEG-2 TS sequence start', 'MPEG-2 TS dizi başlangıcı'), 6: t('several tracks', 'birden çok iz'), 7: t('modifier', 'değiştirici') };
      B.add(o, 1, 'hdr', t('Video header', 'Video başlığı'), `Enhanced RTMP, ${FRAMES[frame] ?? t(`frame type ${frame}`, `kare türü ${frame}`)}, ${types[type] ?? t(`packet type ${type}`, `paket türü ${type}`)}`, t('The top bit is set, so the low four bits are a packet type and a FourCC names the codec.', 'En üst bit açık; bu yüzden düşük dört bit paket türüdür ve codec’i bir FourCC adlandırır.'));
      B.bits([{ at: 7, name: 'Enhanced RTMP' }, { at: 4, w: 3, name: t('Frame type', 'Kare türü'), vals: FRAMES }, { at: 0, w: 4, name: t('Packet type', 'Paket türü'), vals: types }]);
      if (enc) return encrypted(q, z);
      if (type === 6 || type === 7 || (frame === 5 && type !== 4)) return dat(q, z, t('Enhanced RTMP data', 'Enhanced RTMP verisi'));
      const cc = fourcc(q, z);
      if (!cc) return dat(q, z, t('Truncated data', 'Kesik veri'));
      q += 4;
      once('enhanced', o, 5, `The top bit of the video header is set, so this is the newer layout: the codec is the FourCC ${cc} instead of a number from the old list.`, `Video başlığının en üst biti açık; yani bu yeni düzen: codec, eski listeden bir numara yerine ${cc} FourCC’siyle belirtilir.`);
      if (type === 0) return dat(q, z, t('Decoder configuration', 'Çözücü yapılandırması'), t('The same record as in the codec’s MP4 box (vpcC, av1C, hvcC).', 'Codec’in MP4 kutusundaki (vpcC, av1C, hvcC) kaydın aynısı.'));
      if (type === 5) return dat(q, z, t('Decoder configuration', 'Çözücü yapılandırması'), t('The descriptor that an MPEG-2 transport stream carries for this codec.', 'MPEG-2 aktarım akışının bu codec için taşıdığı tanımlayıcı.'));
      if (type === 4) return dat(script(q, z), z, t('Undecoded script data', 'Çözülmemiş betik verisi'));
      if (type === 1 && /^(avc1|hvc1|vvc1)$/.test(cc) && q + 3 <= z) cts(q), (q += 3);
      return frameData(q, z);
    }
    const [frame, codec] = [x >> 4, x & 15];
    const name = VIDEO(t)[codec] ?? `codec ${codec}`;
    B.add(o, 1, 'hdr', t('Video header', 'Video başlığı'), `${name}, ${FRAMES[frame] ?? t(`frame type ${frame}`, `kare türü ${frame}`)}`, t('Frame type in the high four bits, codec in the low four. Players can start only at a key frame.', 'Yüksek dört bitte kare türü, düşük dört bitte codec. Oynatıcı yalnızca bir anahtar kareden başlayabilir.'));
    B.bits([{ at: 4, w: 4, name: t('Frame type', 'Kare türü'), vals: FRAMES }, { at: 0, w: 4, name: 'Codec', vals: VIDEO(t) }]);
    if (codec === 7 && frame !== 5 && q + 4 > z) return dat(q, z, t('Truncated data', 'Kesik veri'));
    if (codec === 7 && q + 4 <= z) {
      const type = b[q]!;
      const types: Record<number, string> = { 0: t('sequence header', 'dizi başlığı'), 1: t('NAL units', 'NAL birimleri'), 2: t('end of sequence', 'dizi sonu') };
      B.add(q, 1, 'hdr', t('AVC packet type', 'AVC paket türü'), `${type}${types[type] ? ` (${types[type]})` : ''}`, t('The first H.264 tag configures the decoder; the others carry frames.', 'İlk H.264 etiketi çözücüyü yapılandırır; diğerleri kare taşır.'));
      cts(q + 1);
      q += 4;
      if (enc) return encrypted(q, z);
      if (type === 0 && frame !== 5) return avcc(q, z);
      if (type === 2) return dat(q, z, t('Data after the end of sequence', 'Dizi sonundan sonraki veri'));
    }
    if (enc) return encrypted(q, z);
    if (frame === 5) {
      if (q < z) B.add(q, 1, 'dat', t('Seek command', 'Arama komutu'), b[q] === 0 ? t('0 (seeking starts)', '0 (arama başlıyor)') : b[q] === 1 ? t('1 (seeking ends)', '1 (arama bitiyor)') : b[q]!);
      return dat(q + 1, z, t('Data after the command', 'Komuttan sonraki veri'));
    }
    once('video', o, z - o, `Read the video header: ${name}, ${FRAMES[frame] ?? `frame type ${frame}`}. The other ${size(t, z - q)} go to the decoder.`, `Video başlığını oku: ${name}, ${FRAMES[frame] ?? `kare türü ${frame}`}. Kalan ${size(t, z - q)} çözücüye gider.`);
    if ((codec === 3 || codec === 6) && q + 4 <= z) {
      const [w, h] = [r.u16(q), r.u16(q + 2)];
      B.add(q, 4, 'hdr', t('Block and picture size', 'Blok ve görüntü boyutu'), t(`${w & 0xfff} × ${h & 0xfff} px in blocks of ${((w >> 12) + 1) * 16} × ${((h >> 12) + 1) * 16}`, `${((w >> 12) + 1) * 16} × ${((h >> 12) + 1) * 16} bloklarla ${w & 0xfff} × ${h & 0xfff} px`), t('4 bits of block width (in steps of 16) and 12 of picture width, then the same for the height.', '4 bit blok genişliği (16’lık adımlarla) ve 12 bit görüntü genişliği, ardından yükseklik için aynısı.'));
      q += 4;
    }
    if (codec === 4 && q < z || codec === 5 && q + 4 <= z) {
      B.add(q, 1, 'hdr', t('Picture crop', 'Görüntü kırpması'), t(`${b[q]! >> 4} px off the width, ${b[q]! & 15} px off the height`, `genişlikten ${b[q]! >> 4} px, yükseklikten ${b[q]! & 15} px`), t('VP6 codes whole blocks of 16 pixels; these are cut off after decoding.', 'VP6, 16 piksellik tam bloklar kodlar; fazlası çözüldükten sonra kesilir.'));
      q++;
      if (codec === 5) {
        const a = q + 3 + u24(q);
        B.add(q, 3, 'len', t('Offset of the alpha data', 'Alfa verisinin ofseti'), by(u24(q)), t('Size of the colour picture; the transparency follows it as a second VP6 picture.', 'Renkli görüntünün boyutu; saydamlık ardından ikinci bir VP6 görüntüsü olarak gelir.'));
        if (a > z) B.bad('error');
        frameData(q + 3, Math.min(a, z));
        return dat(a, z, t('Compressed alpha channel', 'Sıkıştırılmış alfa kanalı'));
      }
    }
    frameData(q, z);
  };

  // ---- tags
  const TYPES: Record<number, string> = { 8: t('audio', 'ses'), 9: 'video', 18: t('script data', 'betik verisi') };
  let last: [o: number, n: number, time: number, k: number] | null = null;
  for (let k = 1; p < len; k++) {
    if (k > MAX_TAGS) {
      B.group(t('More tags', 'Diğer etiketler'));
      B.add(p, len - p, 'dat', t('More tags', 'Diğer etiketler'), by(len - p), t(`Only the first ${MAX_TAGS} tags are mapped one by one.`, `Yalnızca ilk ${MAX_TAGS} etiket tek tek gösterilir.`));
      // the rest is still walked: a recording that breaks off does so at its end
      let q = p;
      while (q + 15 <= len && q + 15 + u24(q + 1) <= len && r.u32(q + 11 + u24(q + 1)) === 11 + u24(q + 1)) q += 15 + u24(q + 1);
      if (q < len) {
        const cut = !!TYPES[b[q]! & 31] && (q + 15 > len || q + 15 + u24(q + 1) > len);
        B.bad(cut ? true : 'warn');
        if (cut) B.short(len);
      }
      return;
    }
    const type = b[p]! & 31;
    const n = p + 4 <= len ? u24(p + 1) : 0;
    const end = p + 11 + n;
    // a type that is not in the list is still a tag when the size after it agrees
    if ((!TYPES[type] || b[p]! & 0xc0) && !(end + 4 <= len && r.u32(end) === 11 + n)) {
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(p, len - p, 'dat', t('Data that is not a tag', 'Etiket olmayan veri'), by(len - p), t('No FLV tag starts here: the type is unknown and no matching size follows. Players stop at this point.', 'Burada FLV etiketi başlamıyor: tür bilinmiyor ve ardından uyuşan bir boyut gelmiyor. Oynatıcılar burada durur.'));
      B.bad('warn');
      B.trailing();
      return;
    }
    B.group(t(`Tag ${k}: ${TYPES[type] ?? `type ${type}`}`, `Etiket ${k}: ${TYPES[type] ?? `tür ${type}`}`));
    if (p + 11 > len) {
      B.add(p, len - p, 'hdr', t('Truncated tag header', 'Kesik etiket başlığı'), by(len - p), t('A tag header is 11 bytes long; the file ends inside it.', 'Etiket başlığı 11 byte’tır; dosya onun içinde bitiyor.'));
      return B.short(len);
    }
    const enc = !!(b[p]! & 32);
    const time = (b[p + 7]! << 24) | u24(p + 4);
    B.add(p, 1, 'hdr', t('Tag type', 'Etiket türü'), `${type}${TYPES[type] ? ` (${TYPES[type]})` : ''}${enc ? t(', filtered', ', filtreli') : ''}`, t('8 is audio, 9 video, 18 script data. Bit 5 says that the data is filtered, in practice encrypted.', '8 ses, 9 video, 18 betik verisidir. 5. bit verinin filtrelendiğini, uygulamada şifrelendiğini söyler.'));
    B.bits([{ at: 0, w: 5, name: t('Type', 'Tür'), vals: TYPES }, { at: 5, name: t('Filtered', 'Filtreli') }, { at: 6, w: 2, name: t('Reserved', 'Ayrılmış') }]);
    B.add(p + 1, 3, 'len', t('Data size', 'Veri boyutu'), by(n), t('Bytes after the 11-byte tag header, as a 24-bit number.', '11 byte’lık etiket başlığından sonraki byte sayısı; 24 bitlik sayı.'));
    if (end > len) B.bad(true);
    B.add(p + 4, 3, 'hdr', t('Timestamp', 'Zaman damgası'), ms(time), t('Low 24 bits of the time in milliseconds; the next byte is the high part.', 'Milisaniye olarak zamanın düşük 24 biti; sonraki byte yüksek kısmıdır.'));
    B.add(p + 7, 1, 'hdr', t('Timestamp, high byte', 'Zaman damgası, yüksek byte'), b[p + 7]!, t('Bits 24 to 31, added when 24 bits (4 hours 39 minutes) proved too few.', '24–31. bitler; 24 bit (4 saat 39 dakika) yetmeyince eklendi.'));
    B.add(p + 8, 3, 'hdr', t('Stream ID', 'Akış numarası'), u24(p + 8), t('Always 0.', 'Her zaman 0.'));
    if (u24(p + 8)) B.bad('warn');
    const [o, z] = [p + 11, Math.min(end, len)];
    if (type === 18) {
      once('script', p, 11, `Read an 11-byte tag header: type 18, script data, ${size(t, n)} long, at ${time} ms. The size and the time are 24-bit numbers.`, `11 byte’lık etiket başlığını oku: tür 18, betik verisi, ${size(t, n)}, zamanı ${time} ms. Boyut ve zaman 24 bitlik sayılardır.`);
      if (enc) encrypted(o, z);
      else {
        const q = script(o, z);
        if (q > o) once('meta', o, q - o, 'Read the script values. The first is the event name, usually onMetaData; the list after it gives the length, the picture size and the codecs before any frame arrives.', 'Betik değerlerini oku. İlki olay adıdır, genellikle onMetaData; ardından gelen liste süreyi, görüntü boyutunu ve codec’leri daha hiçbir kare gelmeden verir.');
        dat(q, z, t('Undecoded script data', 'Çözülmemiş betik verisi'), t(`A value here is cut, has an unknown type or lies more than ${MAX_DEPTH} levels deep.`, `Buradaki bir değer kesik, türü bilinmiyor ya da ${MAX_DEPTH} düzeyden derinde.`));
      }
    } else if (o < z) (type === 8 ? audio : type === 9 ? video : (x: number, y: number) => dat(x, y, t('Tag data', 'Etiket verisi')))(o, z, enc);
    if (end > len) return B.short(len);
    if (!back(end, 11 + n, t('Size of the tag that ends here: its 11-byte header plus the data size.', 'Burada biten etiketin boyutu: 11 byte’lık başlığı artı veri boyutu.'))) return;
    once('back', end, 4, `Check the size after the tag: ${r.u32(end)}, and the tag took 11 + ${n} bytes. The next tag starts right after it.`, `Etiketten sonraki boyutu denetle: ${r.u32(end)}; etiket 11 + ${n} byte tuttu. Sonraki etiket hemen ardından başlar.`);
    last = [p, 11 + n, time, k];
    p = end + 4;
  }
  if (last && last[3] > 1) B.step(last[0], last[1], t(`Go on tag by tag, sending each to its decoder at its time. The last one, number ${last[3]}, is at ${last[2]} ms; the file has no index and no end mark.`, `Etiket etiket ilerle, her birini zamanı gelince çözücüsüne gönder. Sonuncusu, ${last[3]} numaralı etiket, ${last[2]} ms’de; dosyanın dizini ve bitiş işareti yoktur.`));
}
