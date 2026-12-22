import { H2, at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { BGR, BGRA, RGB555, colourAt } from '../core/raster';
import type { Masks, Raster } from '../core/raster';
import { nums } from './bmp';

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

// 16-bit pixels keep alpha in the top bit and 32-bit ones in the top byte
const masks = (bits: number, alpha: boolean): Masks => (bits === 32 ? (alpha ? BGRA : BGR) : bits === 24 ? BGR : bits === 16 && alpha ? [0x7c00, 0x3e0, 0x1f, 0x8000] : RGB555);
/** Alpha of a pixel and of a colour map entry. The descriptor counts the alpha bits of pixels, not of 32-bit map entries; an attributes type below 3 says there is no usable alpha at all. */
const alphaOf = (desc: number, attr: number, cmBits: number) => {
  const none = attr >= 0 && attr !== 3 && attr !== 4;
  return { none, px: !none && (desc & 15) > 0, map: !none && (cmBits === 32 || (desc & 15) > 0) };
};
/** Grey in the low byte of 16 bits, without the high byte as alpha. */
const GREY: Masks = [0xff, 0xff, 0xff, 0];

/** The attributes type, the last byte of a whole extension area before the footer; -1 without one. */
const attrOf = (b: Uint8Array) => {
  if (!hasFooter(b)) return -1;
  const r = reader(b, true);
  const ext = r.u32(b.length - FOOTER);
  return ext >= HDR && ext + EXT <= b.length - FOOTER && r.u16(ext) >= EXT ? b[ext + EXT - 1]! : -1;
};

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
  tour(b, B);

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
      // pixels still owed, or the last packet runs into what follows: the image is not complete
      if (over || px < total) B.short(limit);
      if (rest >= 0) B.add(rest, p - rest, 'dat', t('More RLE packets', 'Diğer RLE paketleri'), by(p - rest), t(`Only the first ${MAX_PACKETS} packets are mapped one by one.`, `Yalnızca ilk ${MAX_PACKETS} paket tek tek gösterilir.`));
    } else {
      const desc = Number(h.desc);
      const alpha = alphaOf(desc, attrOf(b), cmBits!);
      const base = { w: w!, h: ht!, o: p, stride: w! * bpp, bpp: depth!, top: !!(desc & 0x20), ...(desc & 0x10 ? { rtl: true } : {}) };
      if (type === 2) B.raster?.({ ...base, enc: 'masks', m: masks(depth!, alpha.px) });
      else if (type === 3) B.raster?.(alpha.none && depth === 16 ? { ...base, enc: 'masks', m: GREY } : { ...base, enc: 'grey' });
      else if (type === 1 && h.cm === 1 && cmLen) B.raster?.({ ...base, enc: 'pal', pal: { o: cmAt, es: Math.ceil(cmBits! / 8), n: cmLen, m: masks(cmBits!, alpha.map), first: Number(h.cmFirst) } });
      if (total * bpp > limit - p) B.short(limit);
      p = B.add(p, Math.min(total * bpp, limit - p), 'dat', t('Pixels', 'Pikseller'), t(`${w} × ${ht} × ${bpp} byte`, `${w} × ${ht} × ${bpp} byte`), t('Uncompressed pixels, row by row in the order the descriptor gives.', 'Tanımlayıcının verdiği sırayla satır satır sıkıştırmasız pikseller.'));
    }
  }
  else if (type && w && ht) B.short(limit);
  // a TGA 2.0 extension area (size 495) right after the pixels with no footer: the end of the file is missing
  if (footer === b.length && p + 2 <= b.length && r.u16(p) === EXT) B.short(b.length);
  const stamp = limit < footer ? r.u32(limit + 486) : 0;
  const dev = footer < b.length ? r.u32(footer + 4) : 0;
  /** Bytes [o, z) that are neither pixels nor the extension area: the postage stamp its offset names, and what lies around it. */
  const loose = (o: number, z: number) => {
    const rest = (q: number, e: number) => {
      if (q >= e) return;
      if (dev) B.add(q, e - q, 'dat', t('Developer area', 'Geliştirici alanı'), by(e - q), t('TGA 2.0 keeps application data here; the footer gives the offset of its directory.', 'TGA 2.0 uygulama verisini burada tutar; dizininin konumunu alt bilgi verir.'));
      else B.add(q, e - q, 'dat', t('Other data', 'Diğer veri'), by(e - q), t('Bytes outside the pixels, the extension area and the footer, such as a scan line or colour correction table. There is no developer directory.', 'Piksellerin, uzantı alanının ve alt bilginin dışındaki byte’lar; örneğin satır ya da renk düzeltme tablosu. Geliştirici dizini yok.'));
    };
    if (stamp < o || stamp + 2 > z) return rest(o, z);
    const [sw, sh] = [b[stamp]!, b[stamp + 1]!];
    const e = Math.min(z, stamp + 2 + sw * sh * Math.ceil(depth! / 8));
    rest(o, stamp);
    B.add(stamp, e - stamp, 'dat', t('Postage stamp', 'Küçük resim'), `${sw} × ${sh} px`, t('A small copy of the image: one byte each for its width and height, then uncompressed pixels in the format of the image.', 'Görüntünün küçük bir kopyası: genişlik ve yükseklik için birer byte, ardından görüntüyle aynı biçimde sıkıştırmasız pikseller.'));
    rest(e, z);
  };
  loose(p, limit);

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
    q = B.add(q, 3, 'hdr', t('Software version', 'Yazılım sürümü'), (r.u16(q) / 100).toFixed(2) + s(q + 2, 1), t('Version number times 100, then a letter; a zero byte or a space means no letter.', 'Sürüm numarasının 100 katı, ardından bir harf; sıfır byte’ı ya da boşluk harf olmadığını belirtir.'));
    q = B.add(q, 4, 'hdr', t('Key colour', 'Anahtar renk'), hx(r.u32(q)), t('Background colour as A, R, G, B.', 'A, R, G, B olarak arka plan rengi.'));
    q = B.add(q, 4, 'hdr', t('Pixel aspect ratio', 'Piksel en boy oranı'), `${r.u16(q)}:${r.u16(q + 2)}`);
    q = B.add(q, 4, 'hdr', t('Gamma', 'Gama'), `${r.u16(q)}/${r.u16(q + 2)}`);
    q = B.add(q, 4, 'hdr', t('Colour correction offset', 'Renk düzeltme konumu'), hx(r.u32(q)));
    q = B.add(q, 4, 'hdr', t('Postage stamp offset', 'Küçük resim konumu'), hx(r.u32(q)));
    q = B.add(q, 4, 'hdr', t('Scan line table offset', 'Satır tablosu konumu'), hx(r.u32(q)));
    q = B.add(q, 1, 'hdr', t('Attributes type', 'Öznitelik türü'), String(b[q]), t('3 means the alpha channel holds real alpha; 4 means premultiplied alpha. With 0, 1 or 2 there is no usable alpha, so the image is opaque.', '3 alfa kanalının gerçek alfa tuttuğunu, 4 önceden çarpılmış alfa olduğunu belirtir. 0, 1 ya da 2 ise kullanılabilir alfa yoktur; görüntü opaktır.'));
    loose(q, footer);
  }

  if (footer < b.length) {
    B.group(t('Footer', 'Alt bilgi'));
    let q = B.add(footer, 4, 'hdr', t('Extension area offset', 'Uzantı alanı konumu'), hx(r.u32(footer)), t('0 when there is no extension area.', 'Uzantı alanı yoksa 0.'));
    q = B.add(q, 4, 'hdr', t('Developer directory offset', 'Geliştirici dizini konumu'), hx(r.u32(q)), t('0 when there is no developer area.', 'Geliştirici alanı yoksa 0.'));
    B.add(q, SIG.length, 'sig', t('Signature', 'İmza'), 'TRUEVISION-XFILE.', t('Marks a TGA 2.0 file; it is the only fixed text in the format, and it sits at the end.', 'TGA 2.0 dosyasını işaretler; formattaki tek sabit metindir ve sonda durur.'));
  }
}

/** The read-order tour: the footer first, as TGA 2.0 asks, then the header, image ID, colour map and pixels. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = nums(t);
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  const rgb = (c: number[]) => '#' + c.slice(0, 3).map((x) => H2[Math.max(0, x)]).join('');
  const foot = hasFooter(b);
  const ftr = foot ? len - FOOTER : len;
  if (!foot) B.step(Math.max(0, len - FOOTER), Math.min(FOOTER, len), t(
    'Check the last 26 bytes first: they do not end in “TRUEVISION-XFILE.” and a zero byte, so the file has no TGA 2.0 footer and is read as TGA 1.0, from the header on.',
    'Önce son 26 byte’a bak: “TRUEVISION-XFILE.” ve bir sıfır byte’la bitmiyorlar; dosyada TGA 2.0 alt bilgisi yok, TGA 1.0 olarak başlıktan itibaren okunur.',
  ));
  const ext = foot ? r.u32(ftr) : 0;
  if (foot) {
    const dev = r.u32(ftr + 4);
    B.step(len - SIG.length, SIG.length, t(`Check the last 26 bytes first: they end in “TRUEVISION-XFILE.” and a zero byte, so this is a TGA 2.0 file with a footer at ${hx(ftr)}.`, `Önce son 26 byte’a bak: “TRUEVISION-XFILE.” ve bir sıfır byte’la bitiyorlar; bu, alt bilgisi ${hx(ftr)} konumunda olan bir TGA 2.0 dosyası.`));
    B.step(ftr, 8, t(`The footer’s first 8 bytes give the extension area offset, ${hx(ext)}, and the developer directory offset, ${hx(dev)}; 0 means there is none.`, `Alt bilginin ilk 8 byte’ı uzantı alanı ofsetini (${hx(ext)}) ve geliştirici dizini ofsetini (${hx(dev)}) verir; 0 o bölümün olmadığı anlamına gelir.`));
    if (ext >= ftr) B.step(ftr, 4, t(`The extension area offset ${hx(ext)} does not point before the footer at ${hx(ftr)}: there is no extension area to read.`, `${hx(ext)} uzantı alanı ofseti ${hx(ftr)} konumundaki alt bilgiden önceyi göstermiyor: okunacak uzantı alanı yok.`));
    else if (ext) {
      const n = r.u16(ext);
      const a = b[ext + EXT - 1]!;
      const kinds: Record<number, [string, string]> = {
        0: ['no alpha data', 'alfa verisi yok'],
        1: ['the alpha bits hold data with no set meaning, which a reader can ignore', 'alfa bitleri anlamı belirlenmemiş veri taşır; okuyucu bunu yok sayabilir'],
        2: ['the alpha bits hold data with no set meaning, which a reader should keep', 'alfa bitleri anlamı belirlenmemiş veri taşır; okuyucu bunu korumalı'],
        3: ['the alpha bits hold real alpha', 'alfa bitleri gerçek alfa taşır'],
        4: ['the alpha bits hold premultiplied alpha', 'alfa bitleri önceden çarpılmış alfa taşır'],
      };
      B.step(ext, EXT, t(`Follow the extension area offset to ${hx(ext)}: the area starts with its size, ${num(n)}`, `Uzantı alanı ofsetini izleyerek ${hx(ext)} konumuna git: alan kendi boyutuyla başlar, ${num(n)}`)
        + (n === EXT ? t(', as TGA 2.0 requires.', '; TGA 2.0 bunu ister.') : t(', but TGA 2.0 requires 495.', ', ama TGA 2.0 495 ister.'))
        + (ext + EXT <= ftr
          ? t(` Its last byte, the attributes type at ${hx(ext + EXT - 1)}, is ${a}: `, ` Son byte’ı, ${hx(ext + EXT - 1)} konumundaki öznitelik türü, ${a}: `) + (kinds[a] ? t(kinds[a]![0], kinds[a]![1]) : t('not a value TGA 2.0 defines (0 to 4)', 'TGA 2.0’ın tanımladığı bir değer değil (0-4)')) + '.'
          : t(` It would end at ${hx(ext + EXT)}, past the footer at ${hx(ftr)}, so it is cut.`, ` ${hx(ext + EXT)} konumunda bitmesi gerekirdi; bu ${hx(ftr)} konumundaki alt bilgiyi aşıyor, yani alan kesik.`)));
    }
    if (dev >= ftr) B.step(ftr + 4, 4, t(`The developer directory offset ${hx(dev)} does not point before the footer at ${hx(ftr)}: there is no directory to read.`, `${hx(dev)} geliştirici dizini ofseti ${hx(ftr)} konumundaki alt bilgiden önceyi göstermiyor: okunacak dizin yok.`));
    else if (dev) {
      const n = r.u16(dev);
      B.step(dev, 2 + n * 10, t(`Follow the developer directory offset to ${hx(dev)}: it counts ${num(n)} tag${n === 1 ? '' : 's'} of 10 bytes each (tag number, offset, size).`, `Geliştirici dizini ofsetini izleyerek ${hx(dev)} konumuna git: her biri 10 byte’lık (etiket numarası, ofset, boyut) ${num(n)} etiket sayar.`)
        + (dev + 2 + n * 10 > ftr ? t(` They would run to ${hx(dev + 2 + n * 10)}, past the footer at ${hx(ftr)}.`, ` Etiketler ${hx(dev + 2 + n * 10)} konumuna kadar sürerdi; bu ${hx(ftr)} konumundaki alt bilgiyi aşıyor.`) : ''));
    }
  }

  if (len < HDR) return B.step(0, len, t(`The file is only ${size(t, len)} long; the header needs 18, so there is nothing more to read.`, `Dosya yalnızca ${size(t, len)}; başlık 18 byte gerektirir, okunacak başka bir şey yok.`));
  const [idLen, cmType, type, cmBits, depth, desc] = [b[0]!, b[1]!, b[2]!, b[7]!, b[16]!, b[17]!];
  const [first, cmLen, w, h] = [r.u16(3), r.u16(5), r.u16(12), r.u16(14)];
  B.step(0, 1, t('Read the 18-byte header from the start. The first byte, the ID length, is ', '18 byte’lık başlığı baştan oku. İlk byte, kimlik uzunluğu, ') + (idLen
    ? t(`${idLen}: an image ID of ${size(t, idLen)} follows the header.`, `${idLen}: başlıktan sonra ${size(t, idLen)} tutan bir görüntü kimliği gelir.`)
    : t('0: no image ID follows the header.', '0: başlıktan sonra görüntü kimliği gelmez.')));
  B.step(1, 1, t(`The colour map type is ${cmType}`, `Palet türü ${cmType}`) + (cmType === 1 ? t(': a colour map follows the image ID.', ': görüntü kimliğinden sonra bir palet gelir.')
    : cmType === 0 ? t(': there is no colour map.', ': palet yok.') : t(', which TGA does not define (0 or 1).', '; TGA bunu tanımlamaz (0 ya da 1).')));
  const mapped = type === 1 || type === 9;
  const grey = type === 3 || type === 11;
  const rle = type >= 9;
  const known = [1, 2, 3, 9, 10, 11].includes(type);
  B.step(2, 1, t(`Image type ${type}, ${typeName(t, type)}`, `Görüntü türü ${type}, ${typeName(t, type)}`) + (!known
    ? (type ? t(': this walk does not decode its pixels.', ': bu okuma pikselleri çözmez.') : t(': there are no pixels to read.', ': okunacak piksel yok.'))
    : (rle ? t(': the pixels come as run-length packets.', ': pikseller run-length paketleri olarak gelir.') : t(': the pixels are stored uncompressed.', ': pikseller sıkıştırmasız saklanır.'))
      + (mapped && cmType !== 1 ? t(' A colour-mapped image needs colour map type 1.', ' Paletli bir görüntü palet türü 1 ister.') : '')));
  const es = Math.ceil(cmBits / 8);
  const spec = t(`first entry ${first}, ${num(cmLen)} entries of ${cmBits} bits`, `ilk girdi ${first}, ${cmBits} bitlik ${num(cmLen)} girdi`);
  B.step(3, 5, cmType === 1 ? t(`The colour map spec: ${spec}.`, `Palet tanımı: ${spec}.`)
    : first || cmLen || cmBits ? t(`The 5 colour map spec bytes should be 0 without a colour map, but give ${spec}; no colour map is read.`, `Palet yokken 5 byte’lık palet tanımı 0 olmalı, ama ${spec} diyor; palet okunmaz.`)
    : t('The 5 colour map spec bytes are 0, as they should be without a colour map.', '5 byte’lık palet tanımı 0; palet yokken olması gerektiği gibi.'));
  const total = w * h;
  B.step(12, 4, t(`Width ${num(w)}, height ${num(h)}: `, `Genişlik ${num(w)}, yükseklik ${num(h)}: `) + (total ? t(`${num(total)} pixels.`, `${num(total)} piksel.`) : t('the image has no pixels to read.', 'görüntüde okunacak piksel yok.')));
  const bpp = Math.ceil(depth / 8);
  const depthOk = known && (mapped || grey ? [8, 16] : [15, 16, 24, 32]).includes(depth);
  B.step(16, 1, t(`Pixel depth ${depth} bits, so ${size(t, bpp)} per pixel`, `Piksel derinliği ${depth} bit; piksel başına ${size(t, bpp)}`) + (!known ? '.'
    : !depthOk ? t(`, not one of the depths this walk decodes for this image type (${mapped || grey ? '8 or 16' : '15, 16, 24 or 32'}).`, `; bu, bu okumanın bu görüntü türü için çözdüğü derinliklerden (${mapped || grey ? '8 ya da 16' : '15, 16, 24 ya da 32'}) biri değil.`)
    : mapped ? t(': each pixel is an index into the colour map.', ': her piksel palette bir indekstir.')
    : grey ? (depth === 8 ? t(': each pixel is a grey level.', ': her piksel bir gri düzeyidir.') : t(': a grey level and an alpha byte.', ': bir gri düzeyi ve bir alfa byte’ı.'))
    : depth === 24 ? t(': blue, green, red.', ': mavi, yeşil, kırmızı.') : depth === 32 ? t(': blue, green, red and a fourth byte.', ': mavi, yeşil, kırmızı ve dördüncü bir byte.')
    : t(': 5 bits each of red, green and blue.', ': kırmızı, yeşil ve mavi için 5’er bit.')));
  const top = !!(desc & 0x20);
  const rtl = !!(desc & 0x10);
  const corner = t(`${top ? 'top' : 'bottom'}-${rtl ? 'right' : 'left'}`, `${rtl ? 'sağ' : 'sol'} ${top ? 'üst' : 'alt'}`);
  B.step(17, 1, t(`Image descriptor ${hx(desc)}: ${desc & 15} alpha bits. Bit 5 is ${top ? 'set' : 'clear'}, so the first stored row is the ${top ? 'top' : 'bottom'} row of the image`, `Görüntü tanımlayıcı ${hx(desc)}: ${desc & 15} alfa biti. Bit 5 ${top ? 'açık' : 'kapalı'}; saklanan ilk satır görüntünün en ${top ? 'üst' : 'alt'} satırıdır`)
    + (rtl ? t(', and bit 4 is set, so each row runs right to left.', '; bit 4 de açık, yani her satır sağdan sola gider.') : '.'));

  if (idLen) {
    const n = Math.max(0, Math.min(idLen, len - HDR));
    const s = r.str(HDR, n).replace(/[\0-\x1f\x7f]/g, '');
    B.step(HDR, idLen, t(`Skip the ${size(t, idLen)} of image ID at 0x12`, `0x12 konumundaki ${size(t, idLen)} tutan görüntü kimliğini atla`) + (s ? `: “${s.length > 40 ? s.slice(0, 40) + '…' : s}”.` : '.')
      + (HDR + idLen > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya onun içinde, ${hx(len)} konumunda bitiyor.`) : ''));
  }
  const cmAt = HDR + idLen;
  const attr = attrOf(b);
  const alpha = alphaOf(desc, attr, cmBits);
  const why = alpha.none ? t(`the attributes type is ${attr}`, `öznitelik türü ${attr}`) : t('the descriptor counts 0 alpha bits', 'tanımlayıcı 0 alfa biti sayar');
  const hasMap = cmType === 1 && cmLen > 0;
  const mapLen = hasMap ? cmLen * es : 0;
  if (hasMap) {
    const layout = cmBits === 24 ? t(' (blue, green, red)', ' (mavi, yeşil, kırmızı)') : cmBits === 32 ? (alpha.map ? t(' (blue, green, red, alpha)', ' (mavi, yeşil, kırmızı, alfa)') : t(' (blue, green, red and a byte that is not alpha)', ' (mavi, yeşil, kırmızı ve alfa olmayan bir byte)')) : cmBits === 15 || cmBits === 16 ? t(' (5 bits each of red, green, blue)', ' (kırmızı, yeşil, mavi için 5’er bit)') : '';
    B.step(cmAt, mapLen, t(`The colour map at ${hx(cmAt)} holds ${num(cmLen)} entries of ceil(${cmBits} / 8) = ${size(t, es)}${layout} and ends at ${hx(cmAt)} + ${num(cmLen)} × ${es} = ${hx(cmAt + mapLen)}.`, `${hx(cmAt)} konumundaki palet ceil(${cmBits} / 8) = ${es} byte’lık ${num(cmLen)} girdi tutar${layout} ve ${hx(cmAt)} + ${num(cmLen)} × ${es} = ${hx(cmAt + mapLen)} konumunda biter.`)
      + (![15, 16, 24, 32].includes(cmBits) ? t(` Entries of ${cmBits} bits are not one of the usual sizes (15, 16, 24 or 32).`, ` ${cmBits} bitlik girdiler alışılmış boyutlardan (15, 16, 24 ya da 32) biri değil.`) : '')
      + (cmAt >= len ? t(` The file ends at ${hx(len)}, before it.`, ` Dosya ondan önce, ${hx(len)} konumunda bitiyor.`)
        : cmAt + mapLen > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya onun içinde, ${hx(len)} konumunda bitiyor.`)
        : known && !mapped ? t(' This image type does not use it, so a reader skips it.', ' Bu görüntü türü paleti kullanmaz; okuyucu onu atlar.') : ''));
  }
  if (!known || !total) return;

  const start = cmAt + mapLen;
  const arith = t(`The pixels start at 18 + ${idLen}${hasMap ? ` + ${num(cmLen)} × ${es}` : ''} = ${hx(start)}.`, `Pikseller 18 + ${idLen}${hasMap ? ` + ${num(cmLen)} × ${es}` : ''} = ${hx(start)} konumunda başlar.`);
  // pixel data ends at the extension area when it follows the pixels, else at the footer or the end of the file
  const extOk = ext >= start && ext + EXT <= ftr;
  const limit = extOk ? ext : ftr;
  const bound = limit === len ? t(`the file ends at ${hx(len)}`, `dosya ${hx(len)} konumunda bitiyor`) : extOk ? t(`the extension area starts at ${hx(limit)}`, `uzantı alanı ${hx(limit)} konumunda başlıyor`) : t(`the footer starts at ${hx(limit)}`, `alt bilgi ${hx(limit)} konumunda başlıyor`);
  const after = (e: number) => e === len ? t(', the end of the file.', '; dosyanın sonu da orası.')
    : e === limit ? (extOk ? t(', where the extension area starts.', '; uzantı alanı orada başlar.') : t(', where the footer starts.', '; alt bilgi orada başlar.'))
    : t(`; the ${size(t, limit - e)} after it, up to ${limit === len ? 'the end of the file' : extOk ? 'the extension area' : 'the footer'} at ${hx(limit)}, are not pixels.`, `; ardından ${hx(limit)} konumundaki ${limit === len ? 'dosya sonuna' : extOk ? 'uzantı alanına' : 'alt bilgiye'} kadar gelen ${size(t, limit - e)} piksel değil.`);
  if (start >= limit) return B.step(0, HDR, arith + t(` But ${bound}: there are none to read.`, ` Ama ${bound}: okunacak piksel yok.`));
  if (!depthOk) return B.step(start, bpp || 1, arith + t(` This walk does not decode ${depth}-bit pixels of this type.`, ` Bu okuma bu türün ${depth} bitlik piksellerini çözmez.`));

  const pal = hasMap ? { o: cmAt, es, n: cmLen, m: masks(cmBits, alpha.map), first } : undefined;
  /** What the pixel at `o` holds; for a colour-mapped one, also the map entry it names. */
  const pixel = (o: number): [string, [number, number] | null] => {
    if (o + bpp > limit) return [t(`${bound}, before its ${size(t, bpp)} are complete.`, `${bound}, pikselin ${size(t, bpp)} tamamlanmadan.`), null];
    const px = hex(o, bpp);
    let v = 0;
    for (let k = bpp - 1; k >= 0; k--) v = v * 256 + b[o + k]!;
    if (mapped) {
      const k = v - first;
      const shift = first ? t(`, minus first entry ${first}: entry ${k}`, `; ilk girdi ${first} çıkarılınca ${k}. girdi`) : '';
      if (!pal || k < 0 || k >= cmLen) return [t(`${px}, index ${v}${shift}. The colour map has ${pal ? `only ${num(cmLen)} entries` : 'no entries'}, so it has no colour.`, `${px}, indeks ${v}${shift}. Palette ${pal ? `yalnızca ${num(cmLen)} girdi var` : 'girdi yok'}; bu pikselin rengi yok.`), null];
      return [t(`${px}, index ${v}${shift}.`, `${px}, indeks ${v}${shift}.`), [cmAt + k * es, k]];
    }
    const ras: Raster = { w: 1, h: 1, o, stride: bpp, bpp: depth, top: true, enc: grey ? 'grey' : 'masks', m: masks(depth, alpha.px) };
    const c = colourAt(b, ras, 0, 0)!;
    if (grey) return [depth === 8 ? t(`${px}, grey level ${v}: ${rgb(c)}.`, `${px}, gri düzeyi ${v}: ${rgb(c)}.`) : t(`${px}: grey ${v & 255} in the low byte, alpha ${v >>> 8} in the high byte. The TGA 2.0 text does not lay out 16-bit grey; this is how GIMP, Pillow and stb_image read it.`, `${px}: alt byte’ta gri ${v & 255}, üst byte’ta alfa ${v >>> 8}. TGA 2.0 metni 16 bitlik gri pikselin düzenini vermez; GIMP, Pillow ve stb_image böyle okur.`) + (alpha.none ? t(` The high byte is not alpha, as ${why}.`, ` Üst byte alfa değil, çünkü ${why}.`) : ''), null];
    if (depth === 24) return [t(`${px}: blue, green, red, so ${rgb(c)}.`, `${px}: mavi, yeşil, kırmızı; yani ${rgb(c)}.`), null];
    if (depth === 32) return [alpha.px ? t(`${px}: blue, green, red, alpha, so ${rgb(c)}, alpha ${c[3]}.`, `${px}: mavi, yeşil, kırmızı, alfa; yani ${rgb(c)}, alfa ${c[3]}.`)
      : t(`${px}: blue, green, red and a byte that is not alpha, as ${why}; so ${rgb(c)}.`, `${px}: mavi, yeşil, kırmızı ve alfa olmayan bir byte, çünkü ${why}; yani ${rgb(c)}.`), null];
    const top5 = depth === 16 ? (alpha.px ? t(`, and the top bit, ${v >> 15}, is alpha`, `; en üst bit (${v >> 15}) alfadır`) : t(`, and a top bit that is not alpha, as ${why}`, `; en üst bit alfa değil, çünkü ${why}`)) : '';
    return [t(`${px}, ${hx(v)} read little-endian: red ${(v >> 10) & 31}, green ${(v >> 5) & 31}, blue ${v & 31} of 31${top5}; so ${rgb(c)}.`, `${px}, little-endian okunursa ${hx(v)}: 31 üzerinden kırmızı ${(v >> 10) & 31}, yeşil ${(v >> 5) & 31}, mavi ${v & 31}${top5}; yani ${rgb(c)}.`), null];
  };
  const entry = (e: [number, number] | null) => {
    if (!e || !pal) return;
    const [o, k] = e;
    const c = o + es <= len ? colourAt(b, { w: 1, h: 1, o, stride: es, bpp: cmBits, top: true, enc: 'masks', m: pal.m }, 0, 0) : null;
    B.step(o, es, t(`Look up entry ${k} at ${hx(cmAt)} + ${k} × ${es} = ${hx(o)}: `, `${hx(cmAt)} + ${k} × ${es} = ${hx(o)} konumundaki ${k}. girdiye bak: `)
      + (!c ? t(`the file ends at ${hx(len)}, before it.`, `dosya ondan önce, ${hx(len)} konumunda bitiyor.`)
        : ![15, 16, 24, 32].includes(cmBits) ? t(`${hex(o, es)}; this walk does not decode entries of ${cmBits} bits.`, `${hex(o, es)}; bu okuma ${cmBits} bitlik girdileri çözmez.`)
        : `${hex(o, es)}, ${rgb(c)}${pal.m[3] ? t(`, alpha ${c[3]}`, `, alfa ${c[3]}`) : ''}.`));
  };

  if (!rle) {
    const row = w * bpp;
    B.step(start, row, arith + t(` Each row is ${num(w)} × ${bpp} = ${size(t, row)} with no padding; this first stored row is the ${top ? 'top' : 'bottom'} row of the image.`, ` Her satır ${num(w)} × ${bpp} = ${num(row)} byte tutar, dolgu yoktur; saklanan bu ilk satır görüntünün en ${top ? 'üst' : 'alt'} satırıdır.`)
      + (start + row > limit ? t(` But ${bound}, ${size(t, limit - start)} into it.`, ` Ama ${bound}; satırın ${size(t, limit - start)} içinde.`) : ''));
    const [say, e] = pixel(start);
    B.step(start, bpp, t(`The first stored pixel is the ${corner} one: `, `Saklanan ilk piksel ${corner} pikseldir: `) + say);
    entry(e);
    const ends = start + h * row;
    const lastO = start + (h - 1) * row;
    if (ends <= limit) B.step(lastO, row, t(`The last stored row, at ${hx(start)} + ${num(h - 1)} × ${num(row)} = ${hx(lastO)}, is the ${top ? 'bottom' : 'top'} row of the image. The pixel data ends at ${hx(ends)}`, `Saklanan son satır, ${hx(start)} + ${num(h - 1)} × ${num(row)} = ${hx(lastO)} konumunda, görüntünün en ${top ? 'alt' : 'üst'} satırıdır. Piksel verisi ${hx(ends)} konumunda biter`) + after(ends));
    else {
      const whole = Math.floor((limit - start) / row);
      B.step(Math.min(start + whole * row, limit - 1), row, t(`The ${num(h)} rows need ${hx(start)} + ${num(h)} × ${num(row)} = ${hx(ends)}, but ${bound}: only ${num(whole)} whole row${whole === 1 ? ' is' : 's are'} here, so the ${top ? 'bottom' : 'top'} of the image is missing.`, `${num(h)} satır için ${hx(start)} + ${num(h)} × ${num(row)} = ${hx(ends)} gerekir, ama ${bound}: yalnızca ${num(whole)} tam satır var; görüntünün ${top ? 'alt' : 'üst'} kısmı eksik.`));
    }
    return;
  }

  const c0 = b[start]!;
  const n0 = (c0 & 0x7f) + 1;
  const run0 = !!(c0 & 0x80);
  B.step(start, 1, arith + t(` Read the first packet header there, ${H2[c0]}: bit 7 is ${run0 ? 'set, so it is a run packet: the next pixel repeats' : 'clear, so it is a raw packet: the next'} (${hx(c0)} & 0x7F) + 1 = ${n0} ${run0 ? `time${n0 === 1 ? '' : 's'}` : `pixel${n0 === 1 ? '' : 's'} follow as they are`}.`, ` Oradaki ilk paket başlığını oku, ${H2[c0]}: bit 7 ${run0 ? 'açık, yani bu bir tekrar paketi: sonraki piksel' : 'kapalı, yani bu bir ham paket: sonraki'} (${hx(c0)} & 0x7F) + 1 = ${n0} ${run0 ? 'kez tekrarlanır' : 'piksel olduğu gibi gelir'}.`));
  const [say, e] = pixel(start + 1);
  B.step(start + 1, run0 ? bpp : n0 * bpp, (run0 ? t(`Read the pixel to repeat at ${hx(start + 1)}; it fills ${n0} pixel${n0 === 1 ? '' : 's'} in stored order from the ${corner} one: `, `${hx(start + 1)} konumunda tekrarlanacak pikseli oku; saklama sırasıyla ${corner} pikselden başlayarak ${n0} pikseli doldurur: `)
    : t(`Read the ${n0} raw pixel${n0 === 1 ? '' : 's'} at ${hx(start + 1)}; the first is the ${corner} one: `, `${hx(start + 1)} konumundaki ${n0} ham pikseli oku; ilki ${corner} pikseldir: `)) + say);
  entry(e);
  // the same walk as the parser's: one header byte per packet, so it ends within the file
  let p = start;
  let px = 0;
  let k = 0;
  let runs = 0;
  let last = start;
  let lastN = 1;
  let lastPx = 0;
  while (px < total && p < limit) {
    const c = b[p]!;
    const n = (c & 0x7f) + 1;
    last = p;
    lastN = 1 + (c & 0x80 ? bpp : n * bpp);
    lastPx = n;
    if (c & 0x80) runs++;
    k++;
    px += n;
    p += lastN;
  }
  const counts = t(`${num(k)} packet${k === 1 ? '' : 's'} (${num(runs)} run, ${num(k - runs)} raw)`, `${num(k)} paket (${num(runs)} tekrar, ${num(k - runs)} ham)`);
  // a cut last packet still yields the raw pixels whose bytes are all there
  const got = p > limit ? px - lastPx + (b[last]! & 0x80 ? 0 : Math.floor((limit - last - 1) / bpp)) : px;
  if (px >= total && p <= limit) B.step(last, lastN, t(`Walk the packets the same way: after ${counts} the ${num(w)} × ${num(h)} = ${num(total)} pixels are complete. The last packet is at ${hx(last)}, and the pixel data ends at ${hx(p)}`, `Paketleri aynı şekilde izle: ${counts} sonunda ${num(w)} × ${num(h)} = ${num(total)} piksel tamamlanır. Son paket ${hx(last)} konumunda, piksel verisi ${hx(p)} konumunda biter`)
    + after(p) + (px > total ? t(` That packet carries ${num(px - total)} pixel${px - total === 1 ? '' : 's'} more than the image needs.`, ` O paket görüntünün gerektirdiğinden ${num(px - total)} piksel fazla taşır.`) : ''));
  else B.step(last, lastN, t(`Walk the packets the same way: after ${counts} and ${num(Math.min(got, total))} of ${num(total)} pixels, ${bound}${p > limit ? ', inside the last packet' : ''}: the rest of the image is missing.`, `Paketleri aynı şekilde izle: ${counts} ve ${num(total)} pikselin ${num(Math.min(got, total))} tanesinden sonra ${bound}${p > limit ? ', son paketin içinde' : ''}: görüntünün kalanı eksik.`));
}
