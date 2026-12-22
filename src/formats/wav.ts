import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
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

/** `pad` is 1 when a pad byte follows the data. */
interface Chunk { id: string; p: number; n: number; pad: number }

/** Size a program leaves when it writes to a stream and cannot go back to fill it in. */
const STREAM = 0xffffffff;

/** Chunks in a row the read-order tour steps over one by one before it sums up the rest. */
const TOUR_RUN = 5;
/** Channels of the first frame the tour spells out. */
const TOUR_CH = 6;
/** Bytes 2 to 15 of every sub-format GUID that stands for a format tag (KSDATAFORMAT_SUBTYPE_*). */
const GUID_TAIL = '\0\0\0\0\x10\0\x80\0\0\xaa\0\x38\x9b\x71';

/** Records how a player walks the file; `stop` is where the chunk walk ended. */
function tour(b: Uint8Array, B: Builder, chunks: Chunk[], stop: number) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const CD = chunkDesc(t);
  const FT = formatTags(t);
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr')).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(4))).replace(/^-/, '−'); return t(s, s.replace('.', ',')); };
  /** “= x”, or “≈ x” when four digits do not hold it. */
  const eq = (x: number) => `${Number(x.toPrecision(4)) === x || Number.isNaN(x) ? '=' : '≈'} ${real(x)}`;
  const secs = (n: number, rate: number) => `${num(n)} / ${num(rate)} ${eq(n / rate)} ${t('s', 'saniye')}`;
  const bytes = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const chs = (n: number) => t(`${num(n)} channel${n === 1 ? '' : 's'}`, `${num(n)} kanal`);
  const per = (n: number) => `${num(n)} sample${n === 1 ? '' : 's'} per channel`;
  /** A chunk ID as text, or its bytes in hex when it has no readable form. */
  const label = (p: number) => { const id = r.str(p, 4); return /^[ -~]{4}$/.test(id) && id.trim() ? id.trim() : bytes(p, 4); };
  const riff = r.u32(4);
  const open = riff === 0 || riff === STREAM;
  /** The RIFF chunk ended before this offset, so what stands there need not be a chunk. */
  const outside = (p: number) => !open && p >= 8 + riff;
  /** Audio of unknown length: it runs to the end of the file. */
  const stream = (c: Chunk) => c.id === 'data' && c.n === STREAM;
  const sized = (c: Chunk) => (stream(c) ? t('size not known (stream)', 'boyutu bilinmiyor (akış)') : size(t, c.n));
  /** Where the walk goes after a chunk: past its data and, when the size is odd, its pad byte. */
  const next = (c: Chunk) => {
    const { p, n } = c;
    const d = p + 8;
    if (stream(c)) return t(`the end of the file, ${hx(len)}`, `dosyanın sonu, ${hx(len)}`);
    if (d + n > len) {
      const why = n === STREAM ? t('the size is the kind of placeholder a program that writes a stream leaves', 'boyut, akışa yazan programların bıraktığı türden bir yer tutucu') : t('the size is wrong or the file was cut short', 'ya boyut yanlış ya da dosya yarıda kesilmiş');
      return t(`${hx(d)} + ${num(n)} = ${hx(d + n)}, past the end of the file at ${hx(len)}: ${why}, and the walk cannot go on`, `${hx(d)} + ${num(n)} = ${hx(d + n)}; dosya ise ${hx(len)} konumunda bitiyor: ${why}; okuma süremez`);
    }
    const z = d + n + c.pad;
    const sum = `${hx(d)} + ${num(n)}${c.pad ? t(' + 1 pad byte', ' + 1 dolgu byte’ı') : ''} = ${hx(z)}${n & 1 && !c.pad ? t(', with no pad byte although the size is odd', '; boyut tek olduğu hâlde dolgu byte’ı yok') : ''}`;
    if (z > len) return sum + t(', but the file ends before that pad byte', '; ama dosya bu dolgu byte’ından önce bitiyor');
    return sum + (z === len ? t(', the end of the file', ', dosyanın sonu') : '');
  };

  B.step(0, 12, t(
    'Check the first 12 bytes: “RIFF”, a 4-byte size, then “WAVE”. After them the file is a chain of chunks, each a 4-byte ID, a 4-byte little-endian size and that many bytes of data.',
    'İlk 12 byte’ı denetle: “RIFF”, 4 byte’lık boyut, ardından “WAVE”. Bunlardan sonra dosya bir blok zinciridir; her blok 4 byte’lık kimlik, 4 byte’lık little-endian boyut ve o kadar byte veriden oluşur.',
  ));
  const off = riff + 8 - len;
  B.step(4, 4, !off
    ? t(`The RIFF size counts everything after itself: ${num(riff)} + 8 = ${num(len)} bytes, exactly the length of the file.`, `RIFF boyutu kendinden sonraki her şeyi sayar: ${num(riff)} + 8 = ${num(len)} byte, dosyanın tam uzunluğu.`)
    : t(
      `The RIFF size should be the file length minus 8, ${num(len - 8)}, but it is ${num(riff)}. ${open ? 'Programs that write a stream often leave such a placeholder; go by the chunks instead.' : off > 0 ? `The file is ${size(t, off)} shorter than the header says: it was cut short or the size is wrong.` : `The last ${size(t, -off)} of the file lie outside the RIFF chunk; this walk reads on to the end of the file.`}`,
      `RIFF boyutu dosya uzunluğunun 8 eksiği, yani ${num(len - 8)} olmalıydı, ama değeri ${num(riff)}. ${open ? 'Akışa yazan programlar çoğu zaman böyle bir yer tutucu bırakır; onun yerine bloklara bak.' : off > 0 ? `Dosya, başlığın söylediğinden ${size(t, off)} kısa: ya yarıda kesilmiş ya da boyut yanlış.` : `Dosyanın son ${num(-off)} byte’ı RIFF bloğunun dışında kalıyor; bu okuma yine de dosya sonuna kadar okur.`}`,
    ));

  let fmt: { codec: number; ch: number; sr: number; br: number; ba: number; bits: number; spb: number } | undefined;
  let fact: number | undefined;
  let data: Chunk | undefined;
  let played = false;
  let walkOn = false;
  const on = () => {
    const s = walkOn ? t('A player can stop at data; an editor or tag reader walks on. ', 'Oynatıcı data’da durabilir; düzenleyici ya da etiket okuyucu ilerlemeyi sürdürür. ') : '';
    walkOn = false;
    return s;
  };
  /** The bytes of a chunk the walk depends on are all here. */
  const usable = ({ id, p, n }: Chunk) => {
    const need = id === 'fmt ' ? 16 : id === 'fact' ? 4 : 0;
    return n >= need && p + 8 + need <= len;
  };

  const readFmt = (c: Chunk) => {
    const d = c.p + 8;
    const whole = usable(c);
    B.step(c.p, 8, t(`fmt chunk at ${hx(c.p)}, ${size(t, c.n)} of data from ${hx(d)}. It ends at ${next(c)}.`, `${hx(c.p)} konumunda fmt bloğu: ${hx(d)} konumundan başlayan ${size(t, c.n)} veri. Bitişi: ${next(c)}.`)
      + (whole ? '' : t(' A fmt chunk needs at least 16 bytes, and they are not all here.', ' Bir fmt bloğu için en az 16 byte gerekir; burada hepsi yok.')));
    if (!whole) return;
    const tag = r.u16(d), ch = r.u16(d + 2), sr = r.u32(d + 4), br = r.u32(d + 8), ba = r.u16(d + 12), bits = r.u16(d + 14);
    const cb = c.n >= 18 && d + 18 <= len ? r.u16(d + 16) : 0;
    const name = (x: number) => `${x < 10 ? x : hx(x)} (${FT[x] ?? t('not known to this site', 'bu sitenin tanımadığı bir değer')})`;
    const zero = !ch || !sr || !ba;
    B.step(d, 16, t(
      `Read the format: tag ${name(tag)}, ${chs(ch)}, ${num(sr)} Hz, ${bits} bits per sample.${zero ? ' A zero channel count, sample rate or block align cannot be played.' : ''}`,
      `Biçimi oku: etiket ${name(tag)}, ${chs(ch)}, ${num(sr)} Hz, örnek başına ${bits} bit.${zero ? ' Kanal sayısı, örnekleme hızı ya da blok hizası sıfır olan ses çalınamaz.' : ''}`,
    ));
    let codec = tag;
    if (tag === 0xfffe) {
      if (cb >= 22 && c.n >= 40 && d + 40 <= len) {
        const sub = r.u16(d + 24);
        codec = r.str(d + 26, 14) === GUID_TAIL && sub !== 0xfffe ? sub : 0;
        const vb = r.u16(d + 18);
        const mask = r.u32(d + 20);
        const spk = speakers(t).filter((x) => mask & (1 << x.at)).map((x) => x.name);
        const list = spk.slice(0, 8).join(', ') + (spk.length > 8 ? ', …' : '');
        const pcm = codec === 1 || codec === 3;
        B.step(d + 16, 24, t(
          `The tag only says “look in the extension”: the sub-format GUID there ${codec ? `starts with ${name(sub)}, the real codec` : 'is not one that stands for a format tag, so the codec is unknown'}. ${pcm ? `${vb > bits ? `It claims ${vb} valid bits in a ${bits}-bit sample, which cannot be` : `${vb} of the ${bits} bits are valid`}; c` : 'C'}hannel mask ${hx(mask)} ${spk.length ? `names ${spk.length === 1 ? '1 speaker' : `${spk.length} speakers`} (${list})${spk.length === ch ? ', in the order of the channels' : `, which does not match ${chs(ch)}`}` : 'assigns no speakers'}.`,
          `Etiket yalnızca “eke bak” der: oradaki alt biçim GUID’i ${codec ? `${name(sub)} ile başlıyor; gerçek codec budur` : 'bir biçim etiketine karşılık gelmiyor, yani codec bilinmiyor'}. ${pcm ? `${vb > bits ? `${bits} bitlik örnekte ${vb} geçerli bit olduğunu söylüyor, bu olamaz` : `${bits} bitin ${vb} biti geçerli`}; k` : 'K'}anal maskesi (${hx(mask)}) ${spk.length ? `${spk.length} hoparlör adı veriyor (${list})${spk.length === ch ? '; sıraları kanalların sırasıdır' : `; bu, ${chs(ch)} ile uyuşmuyor`}` : 'hiçbir hoparlör atamıyor'}.`,
        ));
      } else {
        codec = 0;
        B.step(d, 2, t('This tag puts the real codec in a 22-byte extension, and the extension is missing or too short: the codec stays unknown.', 'Bu etiket gerçek codec’i 22 byte’lık bir eke bırakır; ek ise yok ya da çok kısa: codec bilinmiyor.'));
      }
    }
    let spb = 0;
    if (codec === 1 || codec === 3) {
      const w = Math.ceil(bits / 8);
      const ok = ba > 0 && ba === ch * w && br === sr * ba;
      B.step(d + 8, 8, t(
        `Check the sums: block align is channels × bytes per sample, ${ch} × ${w} = ${num(ch * w)} (stored: ${num(ba)}); byte rate is sample rate × block align, ${num(sr)} × ${num(ba)} = ${num(sr * ba)} (stored: ${num(br)}). ${ok ? 'Both match.' : 'They do not agree, and a strict reader may reject the file.'}`,
        `Hesabı denetle: blok hizası kanal sayısı × örnek başına byte, ${ch} × ${w} = ${num(ch * w)} (kayıtlı: ${num(ba)}); byte hızı örnekleme hızı × blok hizası, ${num(sr)} × ${num(ba)} = ${num(sr * ba)} (kayıtlı: ${num(br)}). ${ok ? 'İkisi de tutuyor.' : 'Değerler tutmuyor; katı bir okuyucu dosyayı reddedebilir.'}`,
      ));
    } else if (codec === 2 || codec === 0x11) {
      // block header bytes per channel, and the samples that header already holds
      const [hdr, init] = codec === 2 ? [7, 2] : [4, 1];
      const room = ba - hdr! * ch;
      const full = ch && bits && room >= 0 ? Math.floor((room * 8) / (bits * ch)) + init! : 0;
      const has = cb >= 2 && c.n >= 20 && d + 20 <= len;
      const told = has ? r.u16(d + 18) : 0;
      const clash = has && full > 0 && told !== full;
      // a count the block size contradicts is shown, but no length is worked out from it
      spb = clash ? 0 : told;
      const sum = `(${num(ba)} − ${hdr} × ${ch}) × 8 / (${bits} × ${ch}) + ${init} = ${num(full)}${(room * 8) % (bits * ch) ? t(' (rounded down)', ' (aşağı yuvarlanmış)') : ''}`;
      B.step(d + 12, has ? 8 : 4, t(
        `Block align ${num(ba)} is the size of one compressed block here, not of a sample frame. ${has ? `The extension says a block decodes to ${per(told)}` : 'The extension that gives the samples per block is missing'}${full ? `; the block size gives ${sum}` : ''}.${clash ? ' The two do not agree.' : ''}`,
        `Blok hizası ${num(ba)} burada bir örnek çerçevesinin değil, sıkıştırılmış bir bloğun boyutudur. ${has ? `Eke göre bir bloktan kanal başına ${num(told)} örnek çıkar` : 'Blok başına örnek sayısını veren ek yok'}${full ? `; blok boyutundan hesaplanan: ${sum}` : ''}.${clash ? ' İkisi tutmuyor.' : ''}`,
      ));
    } else B.step(d + 8, 6, !codec ? t(
      `Byte rate ${num(br)} and block align ${num(ba)} cannot be checked while the codec is unknown.`,
      `Codec bilinmediği için byte hızı ${num(br)} ve blok hizası ${num(ba)} denetlenemez.`,
    ) : t(
      `Byte rate ${num(br)} and block align ${num(ba)} follow the codec’s own rules; the PCM sums are not a check here.`,
      `Byte hızı ${num(br)} ve blok hizası ${num(ba)} codec’in kendi kurallarına uyar; PCM hesabı burada bir denetim değildir.`,
    ));
    fmt = { codec, ch, sr, br, ba, bits, spb };
  };

  const readFact = (c: Chunk) => {
    const d = c.p + 8;
    if (usable(c)) fact = r.u32(d);
    B.step(c.p, 8 + Math.min(c.n, 4), on() + (fact === undefined
      ? t(`fact chunk at ${hx(c.p)}, but its 4-byte sample count is not all here.`, `${hx(c.p)} konumunda fact bloğu; ama 4 byte’lık örnek sayısının tamamı burada yok.`)
      : t(`fact chunk at ${hx(c.p)}: ${per(fact)}. Formats other than PCM need it; when audio is packed in blocks, the data size alone does not give the exact length.`, `${hx(c.p)} konumunda fact bloğu: kanal başına ${num(fact)} örnek. PCM dışındaki biçimlerde gereklidir; ses bloklar hâlinde sıkıştırılmışsa tam uzunluk yalnızca veri boyutundan çıkmaz.`))
      + t(` Next: ${next(c)}.`, ` Devamı: ${next(c)}.`));
  };

  const play = (c: Chunk) => {
    if (!fmt) return;
    played = true;
    const { codec, ch, sr, br, ba, bits, spb } = fmt;
    const d = c.p + 8;
    const n = Math.min(c.n, len - d);
    const head = stream(c) ? t(
      `data chunk at ${hx(c.p)}: size not known (stream), so the audio is the ${size(t, n)} from ${hx(d)} to the end of the file.`,
      `${hx(c.p)} konumunda data bloğu: boyutu bilinmiyor (akış); bu yüzden ses, ${hx(d)} konumundan dosyanın sonuna kadar olan ${size(t, n)}.`,
    ) : t(
      `data chunk at ${hx(c.p)}: ${size(t, c.n)} of audio from ${hx(d)}${n < c.n ? `, of which the file holds only ${num(n)}` : ''}.`,
      `${hx(c.p)} konumunda data bloğu: ${hx(d)} konumundan başlayan ${size(t, c.n)} ses${n < c.n ? `; dosyada bunun yalnızca ${num(n)} byte’ı var` : ''}.`,
    );
    const ends = t(` The chunk ends at ${next(c)}.`, ` Bloğun bitişi: ${next(c)}.`);
    if (!n) {
      const lost = !c.n && d < len && (open || off < 0);
      B.step(c.p, 8, head + (lost
        ? t(` By that size there is nothing to play; if a recorder stopped before it wrote the real size, the audio is in the ${size(t, len - d)} after it.`, ` Bu boyuta göre çalınacak bir şey yok; kaydedici gerçek boyutu yazamadan durduysa ses, sonraki ${size(t, len - d)} içindedir.`)
        : t(' There is nothing to play.', ' Çalınacak bir şey yok.')) + ends);
      return;
    }
    const adpcm = codec === 2 || codec === 0x11;
    const framed = codec === 1 || codec === 3 || codec === 6 || codec === 7;
    if (!ba || !(adpcm || framed)) {
      B.step(c.p, 8, head + (br ? t(` At ${num(br)} bytes per second that is ${secs(n, br)}, as far as the byte rate can be trusted.`, ` Saniyede ${num(br)} byte ile ${secs(n, br)}; byte hızı ne kadar doğruysa.`) : ''));
      B.step(d, Math.min(n, 16), (!FT[codec]
        ? t(`This site does not know the codec, so it cannot say how to read the bytes from ${hx(d)} on.`, `Bu site codec’i tanımıyor; ${hx(d)} konumundan sonraki byte’ların nasıl okunacağını söyleyemez.`)
        : ba ? t(`From ${hx(d)} on, the bytes go to the codec’s own decoder; they are not plain samples.`, `${hx(d)} konumundan sonraki byte’lar codec’in kendi çözücüsüne gider; bunlar düz örnek değildir.`)
        : t('With a block align of 0 the reader cannot tell where one frame or block ends and the next begins.', 'Blok hizası 0 olunca okuyucu bir çerçevenin ya da bloğun nerede bitip sonrakinin nerede başladığını bilemez.')) + ends);
      return;
    }
    const units = Math.floor(n / ba);
    const rem = n % ba;
    const left = rem ? t(`, and ${size(t, rem)} left over`, `, ${size(t, rem)} artıyor`) : '';
    const last = d + (units - 1) * ba;
    const at = `${hx(d)} + ${num(units - 1)} × ${num(ba)} = ${hx(last)}`;
    if (adpcm) {
      const total = units * spb;
      // padding can only fill up the last block
      const fits = fact !== undefined && n === c.n && (!spb || (fact <= total + (rem && spb) && fact > total - spb));
      const padded = fits && !rem && fact! < total;
      B.step(c.p, 8, head
        + t(` ${num(n)} / ${num(ba)} = ${num(units)} full block${units === 1 ? '' : 's'}${left}.`, ` ${num(n)} / ${num(ba)} = ${num(units)} tam blok${left}.`)
        + (padded ? t(` That decodes to ${per(total)}, but fact counts ${num(fact!)}; the rest is padding.`, ` Bundan kanal başına ${num(total)} örnek çıkar, ama fact ${num(fact!)} sayıyor; gerisi dolgudur.`)
          : fact !== undefined && n === c.n && !fits ? t(` That decodes to ${per(total)}, which does not agree with the ${num(fact)} in fact.`, ` Bundan kanal başına ${num(total)} örnek çıkar; bu, fact içindeki ${num(fact)} değeriyle uyuşmuyor.`) : '')
        + (sr && ch && fact !== undefined && fits ? t(` Duration: ${secs(fact, sr)}.`, ` Süre: ${secs(fact, sr)}.`) : sr && ch && total && !rem ? t(` Duration: ${secs(total, sr)}.`, ` Süre: ${secs(total, sr)}.`) : ''));
      const hn = (codec === 2 ? 7 : 4) * ch;
      const s16 = (o: number) => (r.u16(o) << 16) >> 16;
      if (!ch) {
        B.step(d, Math.min(n, ba), t('With 0 channels there is no block header to read: the block cannot be decoded.', 'Kanal sayısı 0 olunca okunacak bir blok başlığı da yoktur: blok çözülemez.') + ends);
        return;
      }
      if (hn > Math.min(n, ba)) {
        B.step(d, Math.min(n, ba), t(`A block starts with a header of ${num(hn)} bytes for ${chs(ch)}, which does not fit here: the block cannot be decoded.`, `Blok, ${chs(ch)} için ${num(hn)} byte’lık bir başlıkla başlar; o da buraya sığmıyor: blok çözülemez.`) + ends);
        return;
      }
      const say = Array.from({ length: Math.min(ch, 2) }, (_, i) => {
        if (codec === 0x11) {
          const o = d + 4 * i;
          const step = b[o + 2]!;
          return t(`channel ${i + 1} starts at sample value ${num(s16(o))} with step index ${step}`, `${i + 1}. kanal ${num(s16(o))} örnek değeri ve ${step} adım indisiyle başlar`) + (step > 88 ? t(' (damaged: the step table ends at 88)', ' (bozuk: adım tablosu 88’de biter)') : '');
        }
        // each field holds all channels before the next field begins
        const s = (k: number) => num(s16(d + ch + (k * ch + i) * 2));
        return t(`channel ${i + 1} uses predictor ${b[d + i]}, step ${s(0)}, and its first two samples are ${s(2)} and ${s(1)} (the later one is stored first)`, `${i + 1}. kanal ${b[d + i]} numaralı öngörücüyü ve ${s(0)} adımını kullanır; ilk iki örneği ${s(2)} ve ${s(1)} (sonraki örnek önce saklanır)`);
      }).join('; ') + (ch > 2 ? '; …' : '');
      B.step(d, hn, t(
        `Read the header of the first block, ${size(t, hn)}: ${say}. ${codec === 2 ? 'Each code after it corrects a value predicted from the two samples before it, by a step that adapts as it goes.' : 'Each code after it changes the previous value by a step that adapts as it goes.'}`,
        `İlk bloğun ${num(hn)} byte’lık başlığını oku: ${say}. ${codec === 2 ? 'Ardındaki her kod, önceki iki örnekten öngörülen değeri giderek uyarlanan bir adımla düzeltir.' : 'Ardındaki her kod, önceki değeri giderek uyarlanan bir adımla değiştirir.'}`,
      ) + (units > 1 ? '' : ends));
      if (units > 1) B.step(last, hn, t(`Every block has its own header, so a player can seek to any of them. The last full one is at ${at}.`, `Her bloğun kendi başlığı vardır; oynatıcı bu sayede istediği bloğa atlayabilir. Son tam blok: ${at}.`) + ends);
      return;
    }
    B.step(c.p, 8, head
      + t(` ${num(n)} / ${num(ba)} = ${num(units)} frame${units === 1 ? '' : 's'}${left}.`, ` ${num(n)} / ${num(ba)} = ${num(units)} çerçeve${left}.`)
      + (sr && ch ? t(` Duration: ${secs(units, sr)}.`, ` Süre: ${secs(units, sr)}.`) : ''));
    if (!units) {
      B.step(d, n, t(`A frame takes ${size(t, ba)}, but only ${size(t, n)} are here: there is no whole frame to play.`, `Bir çerçeve ${size(t, ba)} tutar, burada ise ${size(t, n)} var: çalınacak tam bir çerçeve yok.`) + ends);
      return;
    }
    const w = Math.ceil(bits / 8);
    const v = new DataView(b.buffer, b.byteOffset, len);
    const value =
      codec === 3 ? (w === 4 ? (o: number) => eq(v.getFloat32(o, true)) : w === 8 ? (o: number) => eq(v.getFloat64(o, true)) : undefined)
      : codec !== 1 ? undefined
      : w === 1 ? (o: number) => `= ${b[o]}`
      : w === 2 ? (o: number) => `= ${num(v.getInt16(o, true))}`
      : w === 3 ? (o: number) => `= ${num(v.getInt16(o + 1, true) * 256 + b[o]!)}`
      : w === 4 ? (o: number) => `= ${num(v.getInt32(o, true))}`
      : undefined;
    const top = 2 ** (w * 8 - 1);
    let say: string;
    if (!ch || !w || ba !== ch * w) say = t(`. It takes ${size(t, ba)}, which is not channels × bytes per sample, so the samples in it cannot be told apart.`, `. ${size(t, ba)} tutuyor; bu, kanal sayısı × örnek başına byte etmediği için içindeki örnekler ayırt edilemez.`);
    else {
      const list = Array.from({ length: Math.min(ch, TOUR_CH) }, (_, i) => {
        const o = d + i * w;
        return (ch > 1 ? t(`channel ${i + 1} `, `${i + 1}. kanal `) : '') + (w === 1 ? '0x' : '') + bytes(o, Math.min(w, 8)) + (w > 8 ? ' …' : '') + (value ? ` ${value(o)}` : '');
      }).join(', ') + (ch > TOUR_CH ? ', …' : '');
      say = ': ' + list + '. ' + (!value
        ? (codec === 6 || codec === 7) && w === 1
          ? t('Each code stands for a sample on a logarithmic scale, which a table turns back into PCM.', 'Her kod, logaritmik ölçekte bir örneği gösterir; bir tablo onu yeniden PCM’e çevirir.')
          : t(`This site does not decode samples of ${bits} bits.`, `Bu site ${bits} bitlik örnekleri çözmez.`)
        : codec === 3 ? t('These are little-endian floats; full scale is −1 to 1.', 'Bunlar little-endian kayan noktalı sayılardır; tam ölçek −1 ile 1 arasıdır.')
        : w === 1 ? t('8-bit PCM is unsigned: 128 is silence.', '8 bit PCM işaretsizdir: 128 sessizliktir.')
        : t(`These are signed little-endian integers from −${num(top)} to ${num(top - 1)}.`, `Bunlar −${num(top)} ile ${num(top - 1)} arasında, işaretli little-endian tam sayılardır.`));
    }
    B.step(d, ba, t(`Read the first frame at ${hx(d)}${say}`, `${hx(d)} konumundaki ilk çerçeveyi oku${say}`) + (units > 1 ? '' : ends));
    if (units > 1) B.step(last, ba, t(`Do the same for every ${num(ba)}-byte frame; the last whole one is at ${at}.`, `Aynısını ${num(ba)} byte’lık her çerçeve için yap; son tam çerçeve: ${at}.`) + ends);
  };

  const skip = (run: Chunk[]) => {
    // a single leftover chunk is told in full rather than as "the other 1"
    const cap = run.length > TOUR_RUN + 1 ? TOUR_RUN : run.length;
    for (const c of run.slice(0, cap)) {
      const type = c.id === 'LIST' && c.n >= 4 && c.p + 12 <= len ? r.str(c.p + 8, 4) : '';
      const again = c.id === 'fmt ' || c.id === 'data' || c.id === 'fact';
      const what = !usable(c) ? t('It is too short to be used.', 'Kullanılamayacak kadar kısa.')
        : again ? t('A WAVE file should have only one; this walk keeps the first usable one.', 'Bir WAVE dosyasında bundan tek tane olmalıdır; bu okuma kullanılabilir ilkini alır.')
        : outside(c.p) ? t('It lies outside the RIFF chunk: a reader that goes by the RIFF size never gets here.', 'RIFF bloğunun dışında kalıyor: RIFF boyutuna göre ilerleyen okuyucu buraya hiç gelmez.')
        : type === 'INFO' ? t('INFO holds text metadata such as title and artist.', 'INFO, başlık ve sanatçı gibi metin meta verisini tutar.')
        : type === 'adtl' ? t('adtl holds labels and notes for cue points.', 'adtl, işaret noktalarının etiketlerini ve notlarını tutar.')
        : type ? t(`Its list type is ${label(c.p + 8)}.`, `Liste türü: ${label(c.p + 8)}.`)
        : (CD[c.id.trim()] ?? CD[c.id] ?? t('An ID the reader does not know is no error.', 'Okuyucunun tanımadığı bir kimlik hata değildir.'));
      B.step(c.p, type ? 12 : 8, on() + t(
        `${label(c.p)} chunk at ${hx(c.p)}, ${sized(c)}. ${what} Step over it by its size: ${next(c)}.`,
        `${hx(c.p)} konumunda ${label(c.p)} bloğu, ${sized(c)}. ${what} Boyutuna bakarak üzerinden atla: ${next(c)}.`,
      ));
    }
    const rest = run.slice(cap);
    if (!rest.length) return;
    const z = rest.at(-1)!;
    const ids = [...new Set(rest.map((c) => label(c.p)))];
    const list = ids.slice(0, 6).join(', ') + (ids.length > 6 ? ', …' : '');
    B.step(rest[0]!.p, z.p + 8 + z.n - rest[0]!.p, t(
      `The next ${num(rest.length)} chunks (${list}) are stepped over the same way. After the last one: ${next(z)}.`,
      `Sonraki ${num(rest.length)} blok (${list}) da aynı biçimde atlanır. Sonuncusunun ardından: ${next(z)}.`,
    ));
  };

  const pick = (id: string) => chunks.find((c) => c.id === id && usable(c)) ?? chunks.find((c) => c.id === id);
  const theFmt = pick('fmt ');
  const theFact = pick('fact');
  let run: Chunk[] = [];
  const flush = () => { skip(run); run = []; };
  for (const c of chunks) {
    if (c === theFmt) {
      flush();
      readFmt(c);
      if (data) play(data);
    } else if (c === theFact) {
      flush();
      readFact(c);
    } else if (c.id === 'data' && !data) {
      flush();
      data = c;
      if (fmt) {
        play(c);
        walkOn = true;
      } else B.step(c.p, 8, t(
        `data chunk at ${hx(c.p)}, ${sized(c)}, but no usable fmt chunk came before it. Remember where the audio starts, ${hx(c.p + 8)}, and walk on: ${next(c)}.`,
        `${hx(c.p)} konumunda data bloğu, ${sized(c)}; ama öncesinde kullanılabilir bir fmt bloğu yok. Sesin başladığı ${hx(c.p + 8)} konumunu aklında tut ve ilerle: ${next(c)}.`,
      ));
    } else run.push(c);
  }
  flush();

  if (stop < len) {
    if (len - stop < 8) B.step(stop, len - stop, t(`${size(t, len - stop)} left at ${hx(stop)}, fewer than the 8 of a chunk header: the walk ends here.`, `${hx(stop)} konumunda ${size(t, len - stop)} kaldı; blok başlığı için gereken 8 byte yok: okuma burada biter.`));
    else if (outside(stop) && chunks.length < MAX_CHUNKS) B.step(stop, len - stop, t(
      `The ${size(t, len - stop)} from ${hx(stop)} on lie outside the RIFF chunk and do not start a chunk that fits the file: they are probably appended data, and the walk ends here.`,
      `${hx(stop)} konumundan sonraki ${size(t, len - stop)} RIFF bloğunun dışında kalıyor ve dosyaya sığan bir blok başlatmıyor: büyük olasılıkla sona eklenmiş veri; okuma burada biter.`,
    ));
    else B.step(stop, 8, t(`The walk stops at ${hx(stop)}: this site reads at most ${num(MAX_CHUNKS)} chunks.`, `Okuma ${hx(stop)} konumunda durur: bu site en çok ${num(MAX_CHUNKS)} blok okur.`));
  }
  if (data && !played) B.step(data.p, 8, t(
    'No usable fmt chunk was found, so the codec, channels and sample rate are unknown: the audio in data cannot be played.',
    'Kullanılabilir bir fmt bloğu bulunamadı; codec, kanal sayısı ve örnekleme hızı bilinmiyor: data içindeki ses çalınamaz.',
  ));
  if (!data) B.step(chunks.at(-1)?.p ?? 8, chunks.length ? 8 : 4, chunks.length
    ? t(`${hx(chunks.at(-1)!.p)} is the last chunk header the walk reached, and none of them was data: this walk finds no audio to play.`, `Okumanın ulaştığı son blok başlığı ${hx(chunks.at(-1)!.p)} konumunda ve hiçbiri data değildi: bu okuma çalınacak ses bulamadı.`)
    : t('No whole chunk header follows WAVE: there is no format and no audio to read.', 'WAVE’den sonra tam bir blok başlığı yok: okunacak ne biçim ne de ses var.'));
}

export function wav(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const CD = chunkDesc(t);
  const INFO = infoNames(t);
  const FT = formatTags(t);
  const text = (o: number, n: number) => r.utf(o, Math.min(n, TEXT_PEEK)).replace(/\0+$/, '');

  const placeholder = hx(STREAM) + t(' · not known (stream)', ' · bilinmiyor (akış)');
  /** Whether a chunk of a known type that fits the file starts at `o`. */
  const known = (o: number) => o + 8 <= b.length && !!(CD[r.str(o, 4).trim()] ?? CD[r.str(o, 4)]) && o + 8 + r.u32(o + 4) <= b.length;

  B.group(t('RIFF header', 'RIFF başlığı'));
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'RIFF', t('Resource Interchange File Format container, little-endian.', 'Resource Interchange File Format kapsayıcısı, little-endian.'));
  /** Where the RIFF chunk ends, when its size was written. */
  let riffEnd = Infinity;
  if (b.length >= 8) {
    const sz = r.u32(4);
    const ok = sz + 8 === b.length || sz === STREAM;
    if (sz && sz !== STREAM) riffEnd = sz + 8;
    B.add(4, 4, 'len', t('RIFF size', 'RIFF boyutu'), sz === STREAM ? placeholder : by(sz) + (ok ? '' : t(` · file has ${b.length - 8}`, ` · dosyada ${b.length - 8} var`)), t('Size of everything after this field: the form type and all chunks.', 'Bu alandan sonraki her şeyin boyutu: form türü ve tüm bloklar.'));
    if (!ok) B.bad(sz + 8 > b.length);
  }
  if (b.length >= 12) B.add(8, 4, 'sig', t('Form type', 'Form türü'), r.str(8, 4), t('WAVE marks a waveform audio file.', 'WAVE, dalga biçimli ses dosyası olduğunu belirtir.'));

  let blockAlign = 0;
  let byteRate = 0;
  let codec = 0;
  let p = 12;
  const chunks: Chunk[] = [];
  for (let k = 0; k < MAX_CHUNKS && p + 8 <= b.length; k++) {
    const id = r.str(p, 4);
    const n = r.u32(p + 4);
    const d = p + 8;
    const past = d + n > b.length;
    // audio past the end is a cut file, whatever the RIFF size says
    if (past && p >= riffEnd && id !== 'data') break;
    const end = Math.min(b.length, d + n);
    const stream = id === 'data' && n === STREAM;
    // some writers leave the pad byte out; a real one is 00, which starts no known ID
    const pad = n & 1 && !known(d + n) ? 1 : 0;
    chunks.push({ id, p, n, pad });
    B.group(t(`${id.trim()} chunk`, `${id.trim()} bloğu`));
    B.add(p, 4, 'hdr', t('Chunk ID', 'Blok kimliği'), id, CD[id.trim()] ?? CD[id] ?? t('A chunk type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan blok türü.'));
    B.add(p + 4, 4, 'len', t('Chunk size', 'Blok boyutu'), stream ? placeholder : by(n) + (past ? t(' · past end of file', ' · dosya sonunu aşıyor') : n & 1 && !pad ? t(' · no pad byte', ' · dolgu byte’ı yok') : ''), t('Size of the chunk data, excluding this header and the pad byte.', 'Blok verisinin boyutu; bu başlık ve dolgu byte’ı hariç.'));
    if (past && !stream) B.bad(true);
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
      codec = Number(v.tag);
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
          if (q + 16 <= b.length) codec = r.str(q + 2, 14) === GUID_TAIL ? r.u16(q) : 0;
          if (q + 16 <= b.length) q = B.add(q, 16, 'hdr', t('Sub-format GUID', 'Alt biçim GUID’i'), hx(r.u16(q)) + ' · ' + (FT[r.u16(q)] ?? t('unknown', 'bilinmiyor')), t('The first two bytes are the real format tag; the rest is a fixed GUID suffix.', 'İlk iki byte gerçek biçim etiketidir; kalanı sabit GUID sonekidir.'));
        }
      }
      if (q < end) B.add(q, end - q, 'dat', t('Extra format data', 'Ek biçim verisi'), by(end - q));
    } else if (id === 'data') {
      const len = stream ? end - d : n;
      const units = blockAlign ? Math.floor((end - d) / blockAlign) : 0;
      const unit = [1, 3, 6, 7].includes(codec) ? t('frames', 'çerçeve') : codec === 2 || codec === 0x11 ? t('blocks', 'blok') : '';
      B.add(d, len, 'dat', t('Sample data', 'Örnek verisi'), by(len) + (units && unit ? ` · ${units} ${unit}` : '') + (byteRate && end > d ? ` · ${((end - d) / byteRate).toFixed(3)} s` : ''), t('Interleaved samples, one block-align sized frame at a time. PCM above 8 bits is signed little-endian.', 'İç içe dizilmiş örnekler, her seferde blok hizası kadar bir çerçeve. 8 bitin üstündeki PCM işaretli little-endian’dır.'));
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
    const next = d + n + pad;
    if (pad && next <= b.length) B.add(next - 1, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), '0x' + b[next - 1]!.toString(16).padStart(2, '0'), t('Odd-sized chunks get one pad byte to keep 2-byte alignment.', 'Tek boyutlu bloklar 2 byte hizası için bir dolgu byte’ı alır.'));
    p = next;
  }
  if (p < b.length && p >= riffEnd && chunks.length < MAX_CHUNKS) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the end of the RIFF chunk; they are not part of the audio file.', 'RIFF bloğunun bitişinden sonraki byte’lar; ses dosyasının parçası değildir.'));
    B.trailing();
  }
  if (b.length >= 12) tour(b, B, chunks, p);
  // shortcut: RF64/BW64 (ds64 64-bit sizes) are not parsed, upgrade when files over 4 GB matter
}
