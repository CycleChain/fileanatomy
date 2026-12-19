import { by, hx, reader } from '../core/bytes';
import { seq, size } from '../core/model';
import type { Builder } from '../core/model';

const MAX_BLOCKS = 100_000;
const MAX_SUB_BLOCKS = 1 << 27;
/** Images the read-order tour walks block by block before it sums up the rest. */
const TOUR_FRAMES = 6;

/** Walks a chain of data sub-blocks ([size][data]…, ended by a 0 byte) starting at p. */
function subBlocks(b: Uint8Array, p: number) {
  let q = p;
  let count = 0;
  let data = 0;
  for (; count < MAX_SUB_BLOCKS && q < b.length && b[q] !== 0; count++) {
    data += b[q]!;
    q += 1 + b[q]!;
  }
  return { end: Math.min(q, b.length), count, data, term: q < b.length && b[q] === 0 };
}

export function gif(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const colourTable = (p: number, flags: number, local: boolean) => {
    if (!(flags & 0x80)) return p;
    const n = 2 << (flags & 7);
    B.group(local ? t('Local colour table', 'Yerel renk tablosu') : t('Global colour table', 'Genel renk tablosu'));
    B.add(p, n * 3, 'dat', t('Colour table', 'Renk tablosu'), `${n} ${t('colours', 'renk')} · ${by(n * 3)}`, t('RGB triples, one per palette index.', 'Her palet indeksi için bir RGB üçlüsü.'));
    return p + n * 3;
  };
  const tableFlags = (x: number) => (x & 0x80 ? t(`table of ${2 << (x & 7)} colours`, `${2 << (x & 7)} renklik tablo`) : t('no table', 'tablo yok'));
  const terminator = (p: number) => {
    if (p < len && b[p] === 0) B.add(p, 1, 'hdr', t('Block terminator', 'Blok sonlandırıcı'), '0x00', t('A zero-length sub-block ends the chain.', 'Sıfır uzunluklu alt blok zinciri bitirir.'));
    return p + 1;
  };

  B.group(t('Header', 'Başlık'));
  B.add(0, 3, 'sig', t('Signature', 'İmza'), 'GIF', t('Every GIF starts with the ASCII letters GIF.', 'Her GIF, ASCII “GIF” harfleriyle başlar.'));
  B.add(3, 3, 'hdr', t('Version', 'Sürüm'), r.str(3, 3), t('87a or 89a. 89a adds extensions: transparency, delays, comments, looping.', '87a ya da 89a. 89a uzantıları ekler: saydamlık, gecikme, yorum, döngü.'));
  const ver = r.str(3, 3);
  if (len >= 6) B.step(0, 6, ver === '87a'
    ? t('Read the 6-byte header “GIF87a”: the signature GIF and version 87a, the original one, which defines no extensions: no transparency, frame delays or looping.', '6 byte’lık “GIF87a” başlığını oku: GIF imzası ve 87a sürümü; saydamlık, kare gecikmesi ya da döngü uzantısı tanımlamayan ilk sürüm.')
    : t(`Read the 6-byte header “GIF${ver}”: the signature GIF and version ${ver}, which allows extension blocks for transparency, frame delays, comments and looping.`, `6 byte’lık “GIF${ver}” başlığını oku: GIF imzası ve ${ver} sürümü; saydamlık, kare gecikmesi, yorum ve döngü için uzantı bloklarına izin verir.`));
  B.group(t('Logical screen descriptor', 'Mantıksal ekran tanımlayıcısı'));
  const v = seq(r, B, 6, [
    ['w', 2, 'hdr', t('Canvas width', 'Tuval genişliği'), (x) => x + ' px'],
    ['h', 2, 'hdr', t('Canvas height', 'Tuval yüksekliği'), (x) => x + ' px'],
    ['f', 1, 'hdr', t('Packed flags', 'Paketlenmiş bayraklar'), (x) => hx(x) + ' · ' + tableFlags(Number(x)) + ` · ${t('colour resolution', 'renk çözünürlüğü')} ${((Number(x) >> 4) & 7) + 1} bit`, t(
      'Bit 7 global colour table present, bits 6–4 colour resolution − 1, bit 3 sorted, bits 2–0 table size as 2^(n+1).',
      'Bit 7 genel renk tablosu var, bit 6–4 renk çözünürlüğü − 1, bit 3 sıralı, bit 2–0 tablo boyutu 2^(n+1).',
    )],
  ]);
  if (v._end === 11) B.bits([
    { at: 7, name: t('Global colour table', 'Genel renk tablosu'), desc: t('A global colour table follows this descriptor.', 'Bu tanımlayıcının ardından genel renk tablosu gelir.') },
    { at: 4, w: 3, name: t('Colour resolution', 'Renk çözünürlüğü'), desc: t('Bits per primary colour of the source, minus 1.', 'Kaynağın ana renk başına bit sayısı eksi 1.') },
    { at: 3, name: t('Sorted', 'Sıralı'), desc: t('The global table is sorted by decreasing importance.', 'Genel tablo azalan önem sırasına göre dizilmiş.') },
    { at: 0, w: 3, name: t('Table size', 'Tablo boyutu'), desc: t('The table holds 2^(n+1) colours.', 'Tablo 2^(n+1) renk tutar.') },
  ]);
  const v2 = seq(r, B, v._end, [
    ['bg', 1, 'hdr', t('Background colour index', 'Arka plan renk indeksi'), String],
    ['ar', 1, 'hdr', t('Pixel aspect ratio', 'Piksel en-boy oranı'), (x) => (x ? ((Number(x) + 15) / 64).toFixed(3) : t('0 · not given', '0 · belirtilmemiş')), t('If non-zero, aspect = (value + 15) / 64.', 'Sıfır değilse oran = (değer + 15) / 64.')],
  ]);
  if (v2._end < 13) return B.short(len);
  const lf = Number(v.f), gn = 2 << (lf & 7), bg = Number(v2.bg);
  B.step(6, 7, lf & 0x80
    ? t(`Read the logical screen descriptor: a canvas of ${v.w} × ${v.h} pixels. Packed byte ${hx(lf)}: a global colour table follows, 2^(${lf & 7}+1) = ${gn} colours; the background is colour index ${bg}.`, `Mantıksal ekran tanımlayıcısını oku: ${v.w} × ${v.h} piksellik tuval. Paketlenmiş byte ${hx(lf)}: ardından genel renk tablosu gelir, 2^(${lf & 7}+1) = ${gn} renk; arka plan ${bg} numaralı renk.`)
    : t(`Read the logical screen descriptor: a canvas of ${v.w} × ${v.h} pixels. Packed byte ${hx(lf)}: no global colour table, so an image needs its own; for one without, the decoder picks a colour table itself.`, `Mantıksal ekran tanımlayıcısını oku: ${v.w} × ${v.h} piksellik tuval. Paketlenmiş byte ${hx(lf)}: genel renk tablosu yok, bu yüzden görüntünün kendi tablosu gerekir; onu da taşımayan görüntüde renk tablosunu çözücü seçer.`));
  if (lf & 0x80) B.step(13, gn * 3, t(
    `Read the global colour table right after it: ${gn} RGB triples, ${size(t, gn * 3)}. An image without its own table looks its pixel indexes up here.`,
    `Hemen ardından gelen genel renk tablosunu oku: ${gn} RGB üçlüsü, ${size(t, gn * 3)}. Kendi tablosu olmayan görüntü piksel indekslerini burada arar.`,
  ));
  let p = colourTable(13, lf, false);
  let img = 0;
  // where the summed-up part of the tour starts, and how many blocks it holds
  let rest = -1, skipped = 0;
  const sum = (end: number) => {
    if (rest < 0) return;
    const n = img - TOUR_FRAMES;
    B.step(rest, end - rest, n > 0
      ? t(`The other ${n} images and their extension blocks (${skipped} blocks, ${hx(rest)} to ${hx(end - 1)}) are read the same way: the reader follows each block’s length bytes.`, `Kalan ${n} görüntü ve uzantı blokları (${skipped} blok, ${hx(rest)} ile ${hx(end - 1)} arası) aynı biçimde okunur: okuyucu her bloğun uzunluk byte’larını izler.`)
      : t(`The other ${skipped} extension blocks (${hx(rest)} to ${hx(end - 1)}) are read the same way: the reader follows their length bytes.`, `Kalan ${skipped} uzantı bloğu (${hx(rest)} ile ${hx(end - 1)} arası) aynı biçimde okunur: okuyucu uzunluk byte’larını izler.`));
  };
  // a cut file still sums up the blocks it skipped before saying it is short
  const cut = () => { sum(len); B.short(len); };
  for (let k = 0; k < MAX_BLOCKS && p < len; k++) {
    const id = b[p]!;
    if (id === 0x3b) {
      sum(p);
      B.step(p, 1, t(
        `Byte 0x3B at ${hx(p)} is the trailer: the GIF ends here and the reader stops.${p + 1 < len ? ` The ${size(t, len - p - 1)} after it are ignored.` : ''}`,
        `${hx(p)} konumundaki 0x3B byte’ı sonlandırıcıdır: GIF burada biter, okuyucu durur.${p + 1 < len ? ` Ardından gelen ${size(t, len - p - 1)} yok sayılır.` : ''}`,
      ));
      B.group(t('Trailer', 'Sonlandırıcı'));
      B.add(p, 1, 'sig', t('Trailer', 'Sonlandırıcı'), '0x3B · ;', t('Marks the end of the GIF data stream.', 'GIF veri akışının sonunu belirtir.'));
      p++;
      if (p < len) {
        B.group(t('Trailing data', 'Sondaki veri'));
        B.add(p, len - p, 'dat', t('Data after trailer', 'Sonlandırıcı sonrası veri'), by(len - p), t('Bytes after the trailer are ignored by decoders.', 'Sonlandırıcıdan sonraki byte’lar çözücüler tarafından yok sayılır.'));
        B.trailing?.();
      }
      return;
    }
    const on = img < TOUR_FRAMES;
    if (!on) {
      if (rest < 0) rest = p;
      skipped++;
    }
    if (id === 0x2c) {
      img++;
      B.group(t(`Image #${img}`, `Görüntü #${img}`));
      const d = seq(r, B, p, [
        ['s', 1, 'sig', t('Image separator', 'Görüntü ayırıcı'), () => '0x2C · ,', t('Starts an image descriptor.', 'Bir görüntü tanımlayıcısını başlatır.')],
        ['l', 2, 'hdr', t('Left', 'Sol'), (x) => x + ' px', t('Position on the logical screen.', 'Mantıksal ekrandaki konum.')],
        ['tp', 2, 'hdr', t('Top', 'Üst'), (x) => x + ' px'],
        ['w', 2, 'hdr', t('Width', 'Genişlik'), (x) => x + ' px'],
        ['h', 2, 'hdr', t('Height', 'Yükseklik'), (x) => x + ' px'],
        ['f', 1, 'hdr', t('Packed flags', 'Paketlenmiş bayraklar'), (x) => hx(x) + ' · ' + tableFlags(Number(x)) + (Number(x) & 0x40 ? t(' · interlaced', ' · geçmeli') : ''), t(
          'Bit 7 local colour table, bit 6 interlaced, bit 5 sorted, bits 2–0 table size.',
          'Bit 7 yerel renk tablosu, bit 6 geçmeli, bit 5 sıralı, bit 2–0 tablo boyutu.',
        )],
      ]);
      if (d._end < p + 10) return cut();
      const f = Number(d.f), il = f & 0x40, n = 2 << (f & 7);
      if (on) B.step(p, 10, t(
        `Byte 0x2C at ${hx(p)} starts image ${img}: a rectangle of ${d.w} × ${d.h} pixels at (${d.l}, ${d.tp}) on the canvas, ${f & 0x80 ? `with a local table of ${n} colours` : 'no local colour table'}, ${il ? 'interlaced' : 'not interlaced'}.`,
        `${hx(p)} konumundaki 0x2C byte’ı ${img}. görüntüyü başlatır: tuvalde (${d.l}, ${d.tp}) noktasında ${d.w} × ${d.h} piksellik dikdörtgen, ${f & 0x80 ? `${n} renklik yerel tabloyla` : 'yerel renk tablosu yok'}, ${il ? 'geçmeli' : 'geçmeli değil'}.`,
      ));
      if (on && f & 0x80) B.step(p + 10, n * 3, t(
        `Read image ${img}’s local colour table: ${n} RGB triples, ${size(t, n * 3)}. It replaces the global table for this image only.`,
        `${img}. görüntünün yerel renk tablosunu oku: ${n} RGB üçlüsü, ${size(t, n * 3)}. Yalnızca bu görüntü için genel tablonun yerini alır.`,
      ));
      // bits 4–3 are reserved
      B.bits([
        { at: 7, name: t('Local colour table', 'Yerel renk tablosu'), desc: t('A local colour table follows; it replaces the global one for this image.', 'Ardından yerel renk tablosu gelir; bu görüntü için genel tablonun yerini alır.') },
        { at: 6, name: t('Interlaced', 'Geçmeli'), desc: t('Rows are stored in four passes: every 8th row, then the 4th, 2nd and the rest.', 'Satırlar dört geçişte saklanır: her 8. satır, sonra 4., 2. ve kalanlar.') },
        { at: 5, name: t('Sorted', 'Sıralı'), desc: t('The local table is sorted by decreasing importance.', 'Yerel tablo azalan önem sırasına göre dizilmiş.') },
        { at: 0, w: 3, name: t('Table size', 'Tablo boyutu'), desc: t('The local table holds 2^(n+1) colours.', 'Yerel tablo 2^(n+1) renk tutar.') },
      ]);
      p = colourTable(p + 10, Number(d.f), true);
      if (p >= len) return cut();
      B.group(t(`Image #${img} data`, `Görüntü #${img} verisi`));
      B.add(p, 1, 'hdr', t('LZW minimum code size', 'LZW en küçük kod boyu'), b[p]! + ' bit', t('Initial LZW code width minus one; usually the colour depth.', 'Başlangıç LZW kod genişliğinin bir eksiği; çoğunlukla renk derinliği.'));
      const s = subBlocks(b, p + 1);
      if (s.end > p + 1) B.add(p + 1, s.end - p - 1, 'dat', t('LZW data sub-blocks', 'LZW veri alt blokları'), `${by(s.data)} · ${s.count} ${t('sub-blocks', 'alt blok')}`, t(
        'Compressed pixel indexes, split into sub-blocks of up to 255 bytes, each led by its size byte.',
        'Sıkıştırılmış piksel indeksleri; her biri boyut byte’ıyla başlayan en fazla 255 byte’lık alt bloklara bölünür.',
      ));
      const cs = b[p]!;
      if (on) B.step(p, (s.term ? s.end + 1 : s.end) - p, s.term
        ? t(`LZW minimum code size ${cs} at ${hx(p)}, so codes start ${cs + 1} bits wide. Then follow the length bytes: ${s.count} sub-block${s.count === 1 ? '' : 's'}, ${size(t, s.data)} of compressed pixel indexes, up to the 00 terminator at ${hx(s.end)}. Decompress them and fill the ${d.w} × ${d.h} rectangle ${il ? 'in four interlaced passes' : 'row by row, top to bottom'}.`, `${hx(p)} konumunda LZW en küçük kod boyu ${cs}, yani kodlar ${cs + 1} bit genişliğinde başlar. Ardından uzunluk byte’larını izle: ${s.count} alt blok, ${size(t, s.data)} sıkıştırılmış piksel indeksi, ${hx(s.end)} konumundaki 00 sonlandırıcısına kadar. Bunları aç ve ${d.w} × ${d.h} dikdörtgeni ${il ? 'geçmeli düzende dört geçişte' : 'satır satır, yukarıdan aşağıya'} doldur.`)
        : t(`LZW minimum code size ${cs} at ${hx(p)}, then sub-blocks of compressed pixel indexes; the file ends at ${hx(len)}, before the 00 terminator, so the image is cut short.`, `${hx(p)} konumunda LZW en küçük kod boyu ${cs}, ardından sıkıştırılmış piksel indeksli alt bloklar; dosya 00 sonlandırıcısından önce, ${hx(len)} konumunda bitiyor, görüntü yarım kalır.`));
      if (!s.term) return cut();
      p = terminator(s.end);
      continue;
    }
    if (id !== 0x21 || p + 2 > len) break;
    const label = b[p + 1]!;
    const ext = (s: { end: number; term: boolean }, en: string, tr: string) => {
      if (on) B.step(p, (s.term ? s.end + 1 : s.end) - p, t(en, tr) + (s.term ? '' : t(' The file ends before its 00 terminator.', ' Dosya 00 sonlandırıcısından önce bitiyor.')));
    };
    const intro = () => {
      B.add(p, 1, 'sig', t('Extension introducer', 'Uzantı başlatıcı'), '0x21 · !', t('Starts an extension block.', 'Bir uzantı bloğunu başlatır.'));
      B.add(p + 1, 1, 'hdr', t('Label', 'Etiket'), hx(label));
    };
    if (label === 0xf9) {
      B.group(t('Graphic control extension', 'Grafik kontrol uzantısı'));
      intro();
      const s = subBlocks(b, p + 2);
      if (b[p + 2] !== 4) {
        if (s.end > p + 2) B.add(p + 2, s.end - p - 2, 'dat', t('Data sub-blocks', 'Veri alt blokları'), by(s.data), t('Block size is not the required 4.', 'Blok boyu gerekli olan 4 değil.'));
      } else seq(r, B, p + 2, [
        ['n', 1, 'len', t('Block size', 'Blok boyu'), by],
        ['f', 1, 'hdr', t('Packed flags', 'Paketlenmiş bayraklar'), (x) => hx(x) + ' · ' + t('disposal ', 'atma yöntemi ') + ((Number(x) >> 2) & 7) + (Number(x) & 1 ? t(' · transparent', ' · saydam') : ''), t(
          'Bits 4–2 disposal method (1 keep, 2 restore background, 3 restore previous), bit 1 wait for input, bit 0 transparent colour set.',
          'Bit 4–2 atma yöntemi (1 bırak, 2 arka planı geri yükle, 3 öncekini geri yükle), bit 1 kullanıcı girdisi bekle, bit 0 saydam renk var.',
        )],
      ]);
      // bits 7–5 are reserved
      if (b[p + 2] === 4 && p + 4 <= len) B.bits([
        { at: 2, w: 3, name: t('Disposal method', 'Atma yöntemi'), desc: t('What happens to the frame before the next one is drawn.', 'Sonraki kare çizilmeden önce bu kareye ne olacağı.'), vals: { 0: t('not specified', 'belirtilmemiş'), 1: t('keep', 'bırak'), 2: t('restore background', 'arka planı geri yükle'), 3: t('restore previous', 'öncekini geri yükle') } },
        { at: 1, name: t('User input', 'Kullanıcı girdisi'), desc: t('Wait for user input before going on.', 'Devam etmeden önce kullanıcı girdisi bekle.') },
        { at: 0, name: t('Transparent colour', 'Saydam renk'), desc: t('The transparent colour index field is in use.', 'Saydam renk indeksi alanı kullanılıyor.') },
      ]);
      if (b[p + 2] === 4) seq(r, B, p + 4, [
        ['dl', 2, 'hdr', t('Delay', 'Gecikme'), (x) => Number(x) * 10 + ' ms', t('Time to wait before the next frame, in 1/100 s.', 'Sonraki kareden önce beklenecek süre; 1/100 s biriminde.')],
        ['ti', 1, 'hdr', t('Transparent colour index', 'Saydam renk indeksi'), String],
      ]);
      if (b[p + 2] === 4 && p + 7 <= len) {
        const gf = b[p + 3]!, dl = r.u16(p + 4) * 10, tr = gf & 1, ti = b[p + 6]!, dm = (gf >> 2) & 7;
        ext(s, `Bytes 0x21 0xF9 at ${hx(p)}: a graphic control extension for the next image. Delay ${dl} ms, disposal method ${dm} (${['not specified', 'keep', 'restore background', 'restore previous'][dm] ?? 'reserved'}), ${tr ? `transparent colour index ${ti}` : 'no transparent colour'}.`,
          `${hx(p)} konumundaki 0x21 0xF9 byte’ları: sonraki görüntü için grafik kontrol uzantısı. Gecikme ${dl} ms, atma yöntemi ${dm} (${['belirtilmemiş', 'yerinde bırak', 'arka planı geri yükle', 'öncekini geri yükle'][dm] ?? 'ayrılmış'}), ${tr ? `saydam renk indeksi ${ti}` : 'saydam renk yok'}.`);
      } else ext(s, `Bytes 0x21 0xF9 at ${hx(p)}: a graphic control extension whose block size is ${b[p + 2] ?? 0}, not 4; the reader skips it by its sub-blocks.`, `${hx(p)} konumundaki 0x21 0xF9 byte’ları: blok boyu 4 değil ${b[p + 2] ?? 0} olan grafik kontrol uzantısı; okuyucu alt bloklarına bakarak atlar.`);
      if (b[p + 2] === 4 && s.end > p + 7) B.add(p + 7, s.end - p - 7, 'dat', t('Extra sub-blocks', 'Fazla alt bloklar'), by(s.end - p - 7));
      if (!s.term) return cut();
      p = terminator(s.end);
    } else if (label === 0xff && p + 14 <= len && b[p + 2] === 11) {
      const app = r.str(p + 3, 11);
      B.group(t('Application extension', 'Uygulama uzantısı') + ' · ' + app);
      intro();
      B.add(p + 2, 1, 'len', t('Block size', 'Blok boyu'), by(11));
      B.add(p + 3, 8, 'str', t('Application identifier', 'Uygulama tanımlayıcısı'), app.slice(0, 8));
      B.add(p + 11, 3, 'str', t('Authentication code', 'Doğrulama kodu'), app.slice(8));
      let q = p + 14;
      if ((app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0') && q + 4 <= len && b[q] === 3 && b[q + 1] === 1) {
        B.add(q, 1, 'len', t('Sub-block size', 'Alt blok boyu'), by(3));
        B.add(q + 1, 1, 'hdr', t('Sub-block id', 'Alt blok no'), t('1 · loop', '1 · döngü'));
        const n = r.u16(q + 2);
        B.add(q + 2, 2, 'hdr', t('Loop count', 'Döngü sayısı'), n ? String(n) : t('0 · forever', '0 · sonsuz'), t('How many times the animation repeats; 0 means forever.', 'Animasyonun kaç kez tekrarlanacağı; 0 sonsuz demektir.'));
        q += 4;
      }
      const s = subBlocks(b, q);
      const loop = q > p + 14 ? r.u16(p + 16) : -1;
      ext(s, `Bytes 0x21 0xFF at ${hx(p)}: an application extension, “${app}”.${loop < 0 ? ' A reader that does not know it skips its sub-blocks.' : loop ? ` Its sub-block sets the loop count: play ${loop} more times.` : ' Its sub-block sets the loop count: 0, play forever.'}`,
        `${hx(p)} konumundaki 0x21 0xFF byte’ları: uygulama uzantısı, “${app}”.${loop < 0 ? ' Onu tanımayan okuyucu alt bloklarını atlar.' : loop ? ` Alt bloğu döngü sayısını belirler: ${loop} kez daha oynat.` : ' Alt bloğu döngü sayısını belirler: 0, sonsuza dek oynat.'}`);
      if (s.end > q) B.add(q, s.end - q, 'dat', t('Application data', 'Uygulama verisi'), `${by(s.data)} · ${s.count} ${t('sub-blocks', 'alt blok')}`, app.startsWith('XMP') ? t('XMP metadata packet.', 'XMP meta veri paketi.') : '');
      if (!s.term) return cut();
      p = terminator(s.end);
    } else {
      const name = label === 0xfe ? t('Comment extension', 'Yorum uzantısı') : label === 0x01 ? t('Plain text extension', 'Düz metin uzantısı') : t('Extension ', 'Uzantı ') + hx(label);
      B.group(name);
      intro();
      const s = subBlocks(b, p + 2);
      if (label === 0xfe) ext(s, `Bytes 0x21 0xFE at ${hx(p)}: a comment extension, “${r.str(p + 3, Math.min(b[p + 2] ?? 0, 60))}”. The reader skips its ${s.count === 1 ? 'sub-block' : s.count + ' sub-blocks'}; the text does not change the image.`, `${hx(p)} konumundaki 0x21 0xFE byte’ları: yorum uzantısı, “${r.str(p + 3, Math.min(b[p + 2] ?? 0, 60))}”. Okuyucu ${s.count === 1 ? 'alt bloğunu' : s.count + ' alt bloğunu'} atlar; metin görüntüyü değiştirmez.`);
      else ext(s, `Bytes 0x21 ${hx(label)} at ${hx(p)}: ${label === 1 ? 'a plain text extension' : 'an extension of unknown label'}, ${size(t, s.data)} in ${s.count} sub-block${s.count === 1 ? '' : 's'}. The reader skips it by following its length bytes.`, `${hx(p)} konumundaki 0x21 ${hx(label)} byte’ları: ${label === 1 ? 'düz metin uzantısı' : 'bilinmeyen etiketli uzantı'}, ${s.count} alt blokta ${size(t, s.data)}. Okuyucu uzunluk byte’larını izleyerek atlar.`);
      if (s.end > p + 2) {
        // shortcut: the value shows only the first sub-block's text (up to 255 bytes), join sub-blocks if long comments matter
        if (label === 0xfe) B.add(p + 2, s.end - p - 2, 'str', t('Comment', 'Yorum'), r.str(p + 3, Math.min(b[p + 2]!, 160)), t('Free text in sub-blocks; ignored by decoders.', 'Alt bloklardaki serbest metin; çözücüler yok sayar.'));
        else B.add(p + 2, s.end - p - 2, 'dat', t('Data sub-blocks', 'Veri alt blokları'), `${by(s.data)} · ${s.count} ${t('sub-blocks', 'alt blok')}`);
      }
      if (!s.term) return cut();
      p = terminator(s.end);
    }
  }
  // the blocks ran to the end of the file without the 0x3B trailer
  sum(Math.min(p, len));
  if (p >= len) B.short(len);
}
