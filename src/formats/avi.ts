import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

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

/** What a movi chunk id like 00dc or 01wb holds. */
function dataKind(t: T, id: string) {
  const tw = id.slice(2);
  const what = { dc: t('compressed video frame', 'sıkıştırılmış video karesi'), db: t('uncompressed video frame', 'sıkıştırılmamış video karesi'), wb: t('audio data', 'ses verisi'), pc: t('palette change', 'palet değişikliği'), tx: t('subtitle text', 'altyazı metni') }[tw];
  return what ? t(`Stream ${parseInt(id.slice(0, 2), 10)} ${what}`, `${parseInt(id.slice(0, 2), 10)}. akış ${what}`) : '';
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
      seq(rc, B, d, [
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
    } else if (id === 'strf' && streamType === 'auds') {
      head(o, end, t('the WAVEFORMATEX', 'WAVEFORMATEX’in'), t('Audio format: a WAVEFORMATEX.', 'Ses biçimi: bir WAVEFORMATEX.'));
      seq(rc, B, d, [
        ['tag', 2, 'hdr', t('Format tag', 'Biçim etiketi'), (x) => `${hx(x)} (${{ 1: 'PCM', 3: 'IEEE float', 0x55: 'MP3', 0xff: 'AAC', 0x2000: 'AC-3', 0xfffe: 'extensible' }[Number(x)] ?? '?'})`],
        ['ch', 2, 'hdr', t('Channels', 'Kanallar')],
        ['rate', 4, 'hdr', t('Sample rate', 'Örnekleme hızı'), (x) => `${x} Hz`],
        ['bps', 4, 'hdr', t('Bytes per second', 'Saniyede byte')],
        ['align', 2, 'hdr', t('Block align', 'Blok hizası'), (x) => by(x)],
        ['bits', 2, 'hdr', t('Bits per sample', 'Örnek başına bit')],
        ['cb', 2, 'len', t('Extra size', 'Ek boyut'), (x) => by(x), t('Only in WAVEFORMATEX; the older 16-byte WAVEFORMAT stops before it.', 'Yalnızca WAVEFORMATEX’te bulunur; eski 16 byte’lık WAVEFORMAT bundan önce biter.')],
      ]);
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
}
