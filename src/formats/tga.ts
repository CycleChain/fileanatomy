import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';
import { BGR, BGRA, RGB555 } from '../core/raster';
import type { Masks } from '../core/raster';

/** RLE packets mapped one by one; the rest of the pixel data is one field. */
const MAX_PACKETS = 2_000;
const HDR = 18;
const FOOTER = 26;
const SIG = 'TRUEVISION-XFILE.\0';
const EXT = 495;

const typeName = (t: T, x: number) =>
  ({
    0: t('no image data', 'görüntü verisi yok'),
    1: t('colour-mapped', 'renk paletli'),
    2: t('true-colour', 'gerçek renk'),
    3: t('greyscale', 'gri tonlamalı'),
    9: t('colour-mapped, RLE', 'renk paletli, RLE'),
    10: t('true-colour, RLE', 'gerçek renk, RLE'),
    11: t('greyscale, RLE', 'gri tonlamalı, RLE'),
  })[x] ?? t('unknown', 'bilinmiyor');

const hasFooter = (b: Uint8Array) => b.length >= HDR + FOOTER && at(b, b.length - SIG.length, SIG);

/**
 * TGA has no leading magic, so the header must be self-consistent: a known image type, a colour map
 * that matches it, a usual pixel depth, a non-zero size, and enough bytes for uncompressed pixels.
 * A TGA 2.0 footer is accepted on its own.
 */
export function tgaMatch(b: Uint8Array) {
  if (b.length < HDR) return false;
  const r = reader(b, true);
  const [idLen, cmType, type] = [b[0]!, b[1]!, b[2]!];
  if (![1, 2, 3, 9, 10, 11].includes(type)) return false;
  if (hasFooter(b)) return true;
  const [cmLen, cmBits, w, h, depth, desc] = [r.u16(5), b[7]!, r.u16(12), r.u16(14), b[16]!, b[17]!];
  const mapped = type === 1 || type === 9;
  if (cmType !== (mapped ? 1 : 0)) return false;
  if (mapped ? !cmLen || ![15, 16, 24, 32].includes(cmBits) : cmLen || cmBits) return false;
  if (!w || !h || desc & 0xc0) return false;
  if (!(type === 3 || type === 11 ? [8, 16] : mapped ? [8, 16] : [15, 16, 24, 32]).includes(depth)) return false;
  const start = HDR + idLen + cmLen * Math.ceil(cmBits / 8);
  const pixels = w * h * Math.ceil(depth / 8);
  return type < 9 ? start + pixels <= b.length : start + 2 <= b.length && b.length <= start + pixels * 2 + 4096;
}

export function tga(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const footer = hasFooter(b) ? b.length - FOOTER : b.length;

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['id', 1, 'len', t('Image ID length', 'Görüntü kimliği uzunluğu'), (x) => by(x), t('Bytes of free-form ID text right after the header; often 0.', 'Başlıktan hemen sonra gelen serbest kimlik metninin byte sayısı; çoğu zaman 0.')],
    ['cm', 1, 'hdr', t('Colour map type', 'Palet türü'), (x) => (x === 1 ? t('1 (palette present)', '1 (palet var)') : x === 0 ? t('0 (no palette)', '0 (palet yok)') : String(x)), t('1 when a colour map follows the image ID.', 'Görüntü kimliğinden sonra bir palet geliyorsa 1.')],
    ['type', 1, 'hdr', t('Image type', 'Görüntü türü'), (x) => `${x} (${typeName(t, Number(x))})`, t('1-3 are uncompressed, 9-11 the same kinds with run-length encoding.', '1-3 sıkıştırmasız, 9-11 aynı türlerin run-length kodlamalı hâlidir.')],
    ['cmFirst', 2, 'hdr', t('First palette entry', 'İlk palet girdisi'), undefined, t('Index of the first colour map entry stored.', 'Saklanan ilk palet girdisinin dizini.')],
    ['cmLen', 2, 'len', t('Palette length', 'Palet uzunluğu'), (x) => t(`${x} entries`, `${x} girdi`)],
    ['cmBits', 1, 'hdr', t('Palette entry size', 'Palet girdisi boyutu'), (x) => `${x} bit`, t('Bits per colour map entry: 15, 16, 24 or 32.', 'Palet girdisi başına bit: 15, 16, 24 ya da 32.')],
    ['x', 2, 'hdr', t('X origin', 'X başlangıcı'), undefined, t('Screen position of the lower-left corner; ignored by most readers.', 'Sol alt köşenin ekran konumu; çoğu okuyucu yok sayar.')],
    ['y', 2, 'hdr', t('Y origin', 'Y başlangıcı')],
    ['w', 2, 'len', t('Width', 'Genişlik'), (x) => `${x} px`],
    ['h', 2, 'len', t('Height', 'Yükseklik'), (x) => `${x} px`],
    ['depth', 1, 'hdr', t('Pixel depth', 'Piksel derinliği'), (x) => `${x} bit`, t('Bits per pixel: 8, 15, 16, 24 or 32. Colour values are stored as BGR(A).', 'Piksel başına bit: 8, 15, 16, 24 ya da 32. Renkler BGR(A) olarak saklanır.')],
    ['desc', 1, 'hdr', t('Image descriptor', 'Görüntü tanımlayıcı'), (x) => {
      const d = Number(x);
      return `${hx(d)}: ${t(`${d & 15} alpha bits`, `${d & 15} alfa biti`)}, ${d & 0x20 ? t('top to bottom', 'yukarıdan aşağı') : t('bottom to top', 'aşağıdan yukarı')}${d & 0x10 ? t(', right to left', ', sağdan sola') : ''}`;
    }, t('Bits 0-3: alpha bits per pixel. Bit 5 set: the first row is the top one. Bit 4 set: rows run right to left.', 'Bit 0-3: piksel başına alfa biti. Bit 5 açıksa ilk satır en üsttekidir. Bit 4 açıksa satırlar sağdan sola gider.')],
  ]);
  let p = h._end;
  if (p < HDR) return B.short(b.length);
  // bits 7–6: interleaving in TGA 1.0, reserved (0) in TGA 2.0
  B.bits([
    { at: 0, w: 4, name: t('Alpha bits', 'Alfa bitleri'), desc: t('Attribute (alpha) bits in each pixel: 0, 1 for 16-bit, 8 for 32-bit.', 'Her pikseldeki öznitelik (alfa) biti: 0, 16 bitte 1, 32 bitte 8.') },
    { at: 4, name: t('Right to left', 'Sağdan sola'), desc: t('Pixels in a row run from right to left.', 'Satırdaki pikseller sağdan sola gider.') },
    { at: 5, name: t('Top to bottom', 'Yukarıdan aşağı'), desc: t('The first row stored is the top one; clear means bottom-up.', 'Saklanan ilk satır en üsttekidir; kapalıysa aşağıdan yukarı.') },
  ]);
  const [idLen, type, cmLen, cmBits, w, ht, depth] = [h.id, h.type, h.cmLen, h.cmBits, h.w, h.h, h.depth].map(Number) as number[];

  if (idLen) {
    const n = Math.min(idLen, footer - p);
    if (n > 0) {
      B.group(t('Image ID', 'Görüntü kimliği'));
      p = B.add(p, n, 'str', t('Image ID', 'Görüntü kimliği'), r.str(p, n).replace(/\0+$/, ''), t('Free-form text such as a name or serial number.', 'Ad ya da seri numarası gibi serbest metin.'));
    }
  }
  const cmAt = p;
  if (h.cm === 1 && cmLen) {
    const n = Math.min(cmLen * Math.ceil(cmBits! / 8), footer - p);
    if (n > 0) {
      B.group(t('Colour map', 'Palet'));
      p = B.add(p, n, 'dat', t('Colour map', 'Palet'), t(`${cmLen} entries × ${cmBits} bit`, `${cmLen} girdi × ${cmBits} bit`), t('Palette colours in BGR(A) order; pixels hold indexes into it.', 'BGR(A) sırasında palet renkleri; pikseller bu tabloya dizin tutar.'));
    }
  }

  // pixel data ends where the last pixel is decoded, or at the extension area / footer
  const ext = footer < b.length ? r.u32(footer) : 0;
  const limit = ext >= p && ext + EXT <= footer ? ext : footer;
  if (type && p < limit) {
    B.group(t('Pixel data', 'Piksel verisi'));
    const bpp = Math.ceil(depth! / 8) || 1;
    const total = w! * ht!;
    if (type >= 9) {
      let px = 0;
      let k = 0;
      let rest = -1;
      let over = false;
      while (px < total && p < limit) {
        const c = b[p]!;
        const n = (c & 0x7f) + 1;
        const size = 1 + (c & 0x80 ? bpp : n * bpp);
        if (k++ === MAX_PACKETS) rest = p;
        if (rest < 0) B.add(p, Math.min(size, limit - p), 'dat', t('RLE packet', 'RLE paketi'), c & 0x80 ? t(`run of ${n} × 1 pixel`, `1 pikselin ${n} tekrarı`) : n === 1 ? t('1 raw pixel', '1 ham piksel') : t(`${n} raw pixels`, `${n} ham piksel`), t('Header byte: bit 7 set means the next pixel repeats (low 7 bits + 1) times; clear means that many literal pixels follow.', 'Başlık byte’ı: bit 7 açıksa sonraki piksel (alt 7 bit + 1) kez tekrarlanır; kapalıysa o kadar düz piksel gelir.'));
        px += n;
        over ||= p + size > limit;
        p = Math.min(p + size, limit);
      }
      // pixels still owed, or the last packet cut, with no footer to bound the data: the file was cut
      if ((over || px < total) && limit === b.length) B.short(b.length);
      if (rest >= 0) B.add(rest, p - rest, 'dat', t('More RLE packets', 'Diğer RLE paketleri'), by(p - rest), t(`Only the first ${MAX_PACKETS} packets are mapped one by one.`, `Yalnızca ilk ${MAX_PACKETS} paket tek tek gösterilir.`));
    } else {
      const desc = Number(h.desc);
      // 16-bit pixels keep alpha in the top bit and 32-bit ones in the top byte only when the descriptor counts alpha bits
      const masks = (bits: number): Masks => (bits === 32 ? (desc & 15 ? BGRA : BGR) : bits === 24 ? BGR : bits === 16 && desc & 15 ? [0x7c00, 0x3e0, 0x1f, 0x8000] : RGB555);
      const base = { w: w!, h: ht!, o: p, stride: w! * bpp, bpp: depth!, top: !!(desc & 0x20), ...(desc & 0x10 ? { rtl: true } : {}) };
      if (type === 2) B.raster?.({ ...base, enc: 'masks', m: masks(depth!) });
      else if (type === 3) B.raster?.({ ...base, enc: 'grey' });
      else if (type === 1 && h.cm === 1 && cmLen) B.raster?.({ ...base, enc: 'pal', pal: { o: cmAt, es: Math.ceil(cmBits! / 8), n: cmLen, m: masks(cmBits!), first: Number(h.cmFirst) } });
      if (total * bpp > limit - p && limit === b.length) B.short(b.length);
      p = B.add(p, Math.min(total * bpp, limit - p), 'dat', t('Pixels', 'Pikseller'), t(`${w} × ${ht} × ${bpp} byte`, `${w} × ${ht} × ${bpp} byte`), t('Uncompressed pixels, row by row in the order the descriptor gives.', 'Tanımlayıcının verdiği sırayla satır satır sıkıştırmasız pikseller.'));
    }
  }
  // a TGA 2.0 extension area (size 495) right after the pixels with no footer: the end of the file is missing
  if (footer === b.length && p + 2 <= b.length && r.u16(p) === EXT) B.short(b.length);
  if (p < limit) B.add(p, limit - p, 'dat', t('Developer area', 'Geliştirici alanı'), by(limit - p), t('Bytes between the pixels and the extension area; TGA 2.0 keeps application data here.', 'Pikseller ile uzantı alanı arasındaki byte’lar; TGA 2.0 uygulama verisini burada tutar.'));

  if (limit < footer) {
    B.group(t('Extension area', 'Uzantı alanı'));
    const s = (o: number, n: number) => r.str(o, n).replace(/\0[\s\S]*$/, '').trim();
    let q = limit;
    q = B.add(q, 2, 'len', t('Extension size', 'Uzantı boyutu'), by(r.u16(q)), t('Always 495 in TGA 2.0.', 'TGA 2.0’da her zaman 495.'));
    q = B.add(q, 41, 'str', t('Author name', 'Yazar adı'), s(q, 41));
    q = B.add(q, 324, 'str', t('Author comments', 'Yazar yorumları'), s(q, 324), t('Four lines of 81 bytes, each ending in a zero byte.', 'Her biri sıfır byte ile biten 81 byte’lık dört satır.'));
    const d = [0, 1, 2, 3, 4, 5].map((i) => r.u16(q + i * 2));
    q = B.add(q, 12, 'hdr', t('Date and time', 'Tarih ve saat'), d[2] ? `${d[2]}-${String(d[0]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')} ${d.slice(3).map((x) => String(x).padStart(2, '0')).join(':')}` : t('not set', 'ayarlanmamış'), t('Month, day, year, hour, minute, second as six 16-bit values.', 'Ay, gün, yıl, saat, dakika, saniye: altı adet 16 bitlik değer.'));
    q = B.add(q, 41, 'str', t('Job name', 'İş adı'), s(q, 41));
    q = B.add(q, 6, 'hdr', t('Job time', 'İş süresi'), [0, 1, 2].map((i) => r.u16(q + i * 2)).join(':'), t('Hours, minutes and seconds spent on the image.', 'Görüntüye harcanan saat, dakika ve saniye.'));
    q = B.add(q, 41, 'str', t('Software ID', 'Yazılım kimliği'), s(q, 41));
    q = B.add(q, 3, 'hdr', t('Software version', 'Yazılım sürümü'), (r.u16(q) / 100).toFixed(2) + r.str(q + 2, 1).trim());
    q = B.add(q, 4, 'hdr', t('Key colour', 'Anahtar renk'), hx(r.u32(q)), t('Background colour as A, R, G, B.', 'A, R, G, B olarak arka plan rengi.'));
    q = B.add(q, 4, 'hdr', t('Pixel aspect ratio', 'Piksel en boy oranı'), `${r.u16(q)}:${r.u16(q + 2)}`);
    q = B.add(q, 4, 'hdr', t('Gamma', 'Gama'), `${r.u16(q)}/${r.u16(q + 2)}`);
    q = B.add(q, 4, 'hdr', t('Colour correction offset', 'Renk düzeltme konumu'), hx(r.u32(q)));
    q = B.add(q, 4, 'hdr', t('Postage stamp offset', 'Küçük resim konumu'), hx(r.u32(q)));
    q = B.add(q, 4, 'hdr', t('Scan line table offset', 'Satır tablosu konumu'), hx(r.u32(q)));
    q = B.add(q, 1, 'hdr', t('Attributes type', 'Öznitelik türü'), String(b[q]), t('3 means the alpha channel holds real alpha; 4 means premultiplied alpha.', '3 alfa kanalının gerçek alfa tuttuğunu, 4 önceden çarpılmış alfa olduğunu belirtir.'));
    if (q < footer) B.add(q, footer - q, 'dat', t('Developer area', 'Geliştirici alanı'), by(footer - q));
  }

  if (footer < b.length) {
    B.group(t('Footer', 'Alt bilgi'));
    let q = B.add(footer, 4, 'hdr', t('Extension area offset', 'Uzantı alanı konumu'), hx(r.u32(footer)), t('0 when there is no extension area.', 'Uzantı alanı yoksa 0.'));
    q = B.add(q, 4, 'hdr', t('Developer directory offset', 'Geliştirici dizini konumu'), hx(r.u32(q)), t('0 when there is no developer area.', 'Geliştirici alanı yoksa 0.'));
    B.add(q, SIG.length, 'sig', t('Signature', 'İmza'), 'TRUEVISION-XFILE.', t('Marks a TGA 2.0 file; it is the only fixed text in the format, and it sits at the end.', 'TGA 2.0 dosyasını işaretler; formattaki tek sabit metindir ve sonda durur.'));
  }
}
