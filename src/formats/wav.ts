import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Builder } from '../core/model';

const MAX_CHUNKS = 10_000;
const MAX_INFO = 1000;
/** Text values are cut at 160 chars by the builder; decoding more is wasted work. */
const TEXT_PEEK = 400;

const formatTags = (t: T): Record<number, string> => ({
  1: 'PCM',
  2: 'Microsoft ADPCM',
  3: t('IEEE float', 'IEEE kayan nokta'),
  6: 'A-law',
  7: 'µ-law',
  0x11: 'IMA ADPCM',
  0x55: 'MPEG Layer III',
  0xfffe: 'WAVE_FORMAT_EXTENSIBLE',
});

const chunkDesc = (t: T): Record<string, string> => ({
  'fmt ': t('Format chunk: codec, channels, sample rate and sample size.', 'Biçim bloğu: codec, kanal sayısı, örnekleme hızı ve örnek boyutu.'),
  data: t('The audio samples themselves.', 'Ses örneklerinin kendisi.'),
  LIST: t('List chunk: a type code followed by sub-chunks, usually INFO metadata.', 'Liste bloğu: bir tür kodu ve ardından alt bloklar, genellikle INFO meta verisi.'),
  fact: t('Sample count per channel; required for compressed (non-PCM) data.', 'Kanal başına örnek sayısı; sıkıştırılmış (PCM olmayan) veride zorunludur.'),
  cue: t('Cue points: positions marked inside the audio.', 'İşaret noktaları: ses içinde işaretlenmiş konumlar.'),
  smpl: t('Sampler settings: MIDI note, loop points.', 'Örnekleyici ayarları: MIDI notası, döngü noktaları.'),
  bext: t('Broadcast Wave extension: description, originator, timestamps.', 'Broadcast Wave eki: açıklama, kaynak, zaman damgaları.'),
  iXML: t('iXML production metadata (XML text).', 'iXML yapım meta verisi (XML metin).'),
  'id3 ': t('Embedded ID3 tag.', 'Gömülü ID3 etiketi.'),
  JUNK: t('Filler reserved for alignment or later edits.', 'Hizalama ya da sonraki düzenlemeler için ayrılmış dolgu.'),
  PAD: t('Filler reserved for alignment.', 'Hizalama için ayrılmış dolgu.'),
});

const infoNames = (t: T): Record<string, string> => ({
  INAM: t('Title', 'Başlık'),
  IART: t('Artist', 'Sanatçı'),
  IPRD: t('Album', 'Albüm'),
  ICMT: t('Comment', 'Yorum'),
  ICRD: t('Creation date', 'Oluşturma tarihi'),
  IGNR: t('Genre', 'Tür'),
  ISFT: t('Software', 'Yazılım'),
  ICOP: t('Copyright', 'Telif hakkı'),
  IENG: t('Engineer', 'Mühendis'),
  ITRK: t('Track number', 'Parça numarası'),
});

/** dwChannelMask of WAVEFORMATEXTENSIBLE (ksmedia.h SPEAKER_*): one bit per speaker, in channel order. */
const speakers = (t: T) =>
  [
    ['Front left', 'Ön sol'], ['Front right', 'Ön sağ'], ['Front centre', 'Ön orta'], ['Low frequency (LFE)', 'Düşük frekans (LFE)'],
    ['Back left', 'Arka sol'], ['Back right', 'Arka sağ'], ['Front left of centre', 'Ortanın ön solu'], ['Front right of centre', 'Ortanın ön sağı'],
    ['Back centre', 'Arka orta'], ['Side left', 'Yan sol'], ['Side right', 'Yan sağ'], ['Top centre', 'Üst orta'],
    ['Top front left', 'Üst ön sol'], ['Top front centre', 'Üst ön orta'], ['Top front right', 'Üst ön sağ'], ['Top back left', 'Üst arka sol'],
    ['Top back centre', 'Üst arka orta'], ['Top back right', 'Üst arka sağ'],
  ].map(([en, tr], at) => ({ at, name: t(en!, tr!), desc: t('The channel for this speaker is present; channels are stored in bit order.', 'Bu hoparlörün kanalı var; kanallar bit sırasıyla saklanır.') }));

export function wav(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const CD = chunkDesc(t);
  const INFO = infoNames(t);
  const FT = formatTags(t);
  const text = (o: number, n: number) => r.utf(o, Math.min(n, TEXT_PEEK)).replace(/\0+$/, '');

  B.group(t('RIFF header', 'RIFF başlığı'));
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'RIFF', t('Resource Interchange File Format container, little-endian.', 'Resource Interchange File Format kapsayıcısı, little-endian.'));
  if (b.length >= 8) {
    const sz = r.u32(4);
    const ok = sz + 8 === b.length;
    B.add(4, 4, 'len', t('RIFF size', 'RIFF boyutu'), by(sz) + (ok ? '' : t(` · file has ${b.length - 8}`, ` · dosyada ${b.length - 8} var`)), t('Size of everything after this field: the form type and all chunks.', 'Bu alandan sonraki her şeyin boyutu: form türü ve tüm bloklar.'));
    if (!ok) B.bad(sz + 8 > b.length);
  }
  if (b.length >= 12) B.add(8, 4, 'sig', t('Form type', 'Form türü'), r.str(8, 4), t('WAVE marks a waveform audio file.', 'WAVE, dalga biçimli ses dosyası olduğunu belirtir.'));

  let blockAlign = 0;
  let byteRate = 0;
  let p = 12;
  for (let k = 0; k < MAX_CHUNKS && p + 8 <= b.length; k++) {
    const id = r.str(p, 4);
    const n = r.u32(p + 4);
    const d = p + 8;
    const end = Math.min(b.length, d + n);
    B.group(t(`${id.trim()} chunk`, `${id.trim()} bloğu`));
    B.add(p, 4, 'hdr', t('Chunk ID', 'Blok kimliği'), id, CD[id.trim()] ?? CD[id] ?? t('A chunk type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan blok türü.'));
    B.add(p + 4, 4, 'len', t('Chunk size', 'Blok boyutu'), by(n) + (d + n > b.length ? t(' · past end of file', ' · dosya sonunu aşıyor') : ''), t('Size of the chunk data, excluding this header and the pad byte.', 'Blok verisinin boyutu; bu başlık ve dolgu byte’ı hariç.'));
    if (d + n > b.length) B.bad(true);
    if (id === 'fmt ' && n >= 16) {
      const v = seq(r, B, d, [
        ['tag', 2, 'hdr', t('Format tag', 'Biçim etiketi'), (x) => hx(x) + ' · ' + (FT[Number(x)] ?? t('unknown', 'bilinmiyor')), t('Codec of the data chunk. 1 is plain PCM, 0xFFFE means the real codec is the sub-format GUID below.', 'data bloğunun codec’i. 1 düz PCM’dir, 0xFFFE ise gerçek codec aşağıdaki alt biçim GUID’indedir.')],
        ['ch', 2, 'hdr', t('Channels', 'Kanal sayısı'), String, t('1 mono, 2 stereo; samples of all channels are interleaved.', '1 mono, 2 stereo; tüm kanalların örnekleri iç içe dizilir.')],
        ['sr', 4, 'hdr', t('Sample rate', 'Örnekleme hızı'), (x) => x + ' Hz', t('Samples per second per channel.', 'Kanal başına saniyedeki örnek sayısı.')],
        ['br', 4, 'hdr', t('Byte rate', 'Byte hızı'), (x) => x + ' byte/s', t('Sample rate × block align; lets players compute durations.', 'Örnekleme hızı × blok hizası; oynatıcılar süreyi bununla hesaplar.')],
        ['ba', 2, 'hdr', t('Block align', 'Blok hizası'), by, t('Bytes in one sample frame (all channels).', 'Bir örnek çerçevesindeki byte sayısı (tüm kanallar).')],
        ['bits', 2, 'hdr', t('Bits per sample', 'Örnek başına bit'), (x) => x + ' bit'],
      ]);
      blockAlign = Number(v.ba);
      byteRate = Number(v.br);
      let q = v._end;
      if (n >= 18 && q + 2 <= b.length) {
        const cb = r.u16(q);
        q = B.add(q, 2, 'len', t('Extension size', 'Ek boyutu'), by(cb), t('Bytes of codec-specific data that follow.', 'Ardından gelen codec’e özgü verinin boyutu.'));
        if (Number(v.tag) === 0xfffe && cb >= 22 && n >= 40) {
          const x = seq(r, B, q, [
            ['vb', 2, 'hdr', t('Valid bits per sample', 'Geçerli örnek biti'), (x) => x + ' bit', t('Bits actually used inside each container sample.', 'Her örnek kabında gerçekten kullanılan bit sayısı.')],
            ['mask', 4, 'hdr', t('Channel mask', 'Kanal maskesi'), hx, t('Speaker positions: bit 0 front left, bit 1 front right, bit 2 centre…', 'Hoparlör konumları: bit 0 ön sol, bit 1 ön sağ, bit 2 orta…')],
          ]);
          if (x.mask !== undefined) B.bits(speakers(t));
          q = x._end;
          if (q + 16 <= b.length) q = B.add(q, 16, 'hdr', t('Sub-format GUID', 'Alt biçim GUID’i'), hx(r.u16(q)) + ' · ' + (FT[r.u16(q)] ?? t('unknown', 'bilinmiyor')), t('The first two bytes are the real format tag; the rest is a fixed GUID suffix.', 'İlk iki byte gerçek biçim etiketidir; kalanı sabit GUID sonekidir.'));
        }
      }
      if (q < end) B.add(q, end - q, 'dat', t('Extra format data', 'Ek biçim verisi'), by(end - q));
    } else if (id === 'data') {
      const secs = byteRate ? (end - d) / byteRate : 0;
      const frames = blockAlign ? Math.floor((end - d) / blockAlign) : 0;
      B.add(d, n, 'dat', t('Sample data', 'Örnek verisi'), by(n) + (frames ? ` · ${frames} ${t('frames', 'çerçeve')} · ${secs.toFixed(3)} s` : ''), t('Interleaved samples, one block-align sized frame at a time. PCM above 8 bits is signed little-endian.', 'İç içe dizilmiş örnekler, her seferde blok hizası kadar bir çerçeve. 8 bitin üstündeki PCM işaretli little-endian’dır.'));
    } else if (id === 'fact' && n >= 4 && d + 4 <= b.length) {
      B.add(d, 4, 'hdr', t('Sample length', 'Örnek uzunluğu'), r.u32(d), t('Number of samples per channel.', 'Kanal başına örnek sayısı.'));
      if (n > 4) B.add(d + 4, n - 4, 'dat', t('Extra data', 'Fazla veri'), by(n - 4));
    } else if (id === 'LIST' && n >= 4 && d + 4 <= b.length) {
      const type = r.str(d, 4);
      B.add(d, 4, 'hdr', t('List type', 'Liste türü'), type, type === 'INFO' ? t('INFO: text metadata such as title and artist.', 'INFO: başlık, sanatçı gibi metin meta verisi.') : type === 'adtl' ? t('adtl holds labels and notes for cue points.', 'adtl, işaret noktalarının etiketlerini ve notlarını tutar.') : t('A list type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan liste türü.'));
      let q = d + 4;
      for (let i = 0; i < MAX_INFO && q + 8 <= end; i++) {
        const sid = r.str(q, 4);
        const sn = r.u32(q + 4);
        B.add(q, 4, 'hdr', t('Sub-chunk ID', 'Alt blok kimliği'), sid, INFO[sid] ?? '');
        B.add(q + 4, 4, 'len', t('Sub-chunk size', 'Alt blok boyutu'), by(sn));
        const sd = q + 8;
        const se = Math.min(end, sd + sn);
        if (sn) B.add(sd, se - sd, type === 'INFO' ? 'str' : 'dat', INFO[sid] ?? sid, type === 'INFO' ? text(sd, se - sd) : by(sn), type === 'INFO' ? t('Zero-terminated text.', 'Sıfırla biten metin.') : '');
        q = sd + sn + (sn & 1);
        if (sn & 1 && q <= end) B.add(q - 1, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), '0x' + (b[q - 1] ?? 0).toString(16).padStart(2, '0'), t('Odd-sized chunks get one pad byte to keep 2-byte alignment.', 'Tek boyutlu bloklar 2 byte hizası için bir dolgu byte’ı alır.'));
      }
      if (q < end) B.add(q, end - q, 'dat', t('Remaining list data', 'Kalan liste verisi'), by(end - q), t(`Bytes after the last complete sub-chunk; at most ${MAX_INFO} sub-chunks are mapped.`, `Son tam alt bloktan sonraki byte’lar; en çok ${MAX_INFO} alt blok gösterilir.`));
    } else if (n) B.add(d, n, 'dat', t('Chunk data', 'Blok verisi'), by(n), CD[id.trim()] ?? '');
    const next = d + n + (n & 1);
    if (n & 1 && next <= b.length) B.add(next - 1, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), '0x' + b[next - 1]!.toString(16).padStart(2, '0'), t('Odd-sized chunks get one pad byte to keep 2-byte alignment.', 'Tek boyutlu bloklar 2 byte hizası için bir dolgu byte’ı alır.'));
    p = next;
  }
  // shortcut: RF64/BW64 (ds64 64-bit sizes) are not parsed, upgrade when files over 4 GB matter
}
