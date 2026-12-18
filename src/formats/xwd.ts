import { by, H2, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { nums } from './bmp';

const HDR = 100;
const VERSION = 7;
/** Scan lines or bit planes mapped one by one; the rest of the pixel data is one field. */
const MAX_ROWS = 2_000;
/** Colour map entries mapped one by one. */
const MAX_COLORS = 1_024;

const FORMATS = ['XYBitmap', 'XYPixmap', 'ZPixmap'];
const ORDERS = ['LSBFirst', 'MSBFirst'];
const VISUALS = ['StaticGray', 'GrayScale', 'StaticColor', 'PseudoColor', 'TrueColor', 'DirectColor'];
const name = (list: string[], x: number) => `${x} (${list[x] ?? '?'})`;

/** The header is written big-endian; a dump from a tool that skipped the swap reads as version 7 little-endian. */
const littleEndian = (b: Uint8Array) => b.length >= 8 && reader(b, false).u32(4) !== VERSION && reader(b, true).u32(4) === VERSION;

/** XWD has no magic: the 100-byte header must be version 7 with every enumerated field in range. */
export function xwdMatch(b: Uint8Array) {
  if (b.length < HDR) return false;
  const r = reader(b, littleEndian(b));
  const f = Array.from({ length: 25 }, (_, i) => r.u32(i * 4));
  const [size, version, format, depth, w, h, , order, unit, bitOrder, pad, bpp, bpl, visual] = f as number[];
  return (
    version === VERSION &&
    size! >= HDR && size! <= HDR + 4096 &&
    format! <= 2 && depth! >= 1 && depth! <= 32 && w! > 0 && h! > 0 &&
    order! <= 1 && bitOrder! <= 1 && [8, 16, 32].includes(unit!) && [8, 16, 32].includes(pad!) &&
    [1, 2, 4, 8, 16, 24, 32].includes(bpp!) && bpl! > 0 && visual! <= 5 && f[19]! <= 65536
  );
}

export function xwd(b: Uint8Array, B: Builder) {
  const { t } = B;
  tour(b, B);
  const r = reader(b, littleEndian(b));
  const px = (x: number | bigint) => `${x} px`;
  const sign = (x: number | bigint) => String(Number(x) | 0);

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['size', 4, 'len', t('Header size', 'Başlık boyutu'), by, t('The 100-byte header plus the window name that follows it, so pixel data never sits at a fixed offset.', '100 byte’lık başlık ile ardından gelen pencere adının toplamı; bu yüzden piksel verisi sabit bir konumda durmaz.')],
    ['version', 4, 'sig', t('File version', 'Dosya sürümü'), String, t('Always 7 (X11). X10 dumps used version 6 and a different header.', 'Her zaman 7 (X11). X10 dökümleri 6. sürümü ve farklı bir başlığı kullanırdı.')],
    ['format', 4, 'hdr', t('Pixmap format', 'Pixmap biçimi'), (x) => name(FORMATS, Number(x)), t('0 XYBitmap (one bit plane), 1 XYPixmap (one bit plane per depth bit, plane after plane), 2 ZPixmap (whole pixels, row by row).', '0 XYBitmap (tek bit düzlemi), 1 XYPixmap (her derinlik biti için bir düzlem, art arda), 2 ZPixmap (satır satır tam pikseller).')],
    ['depth', 4, 'hdr', t('Depth', 'Derinlik'), (x) => `${x} bit`, t('Significant bits per pixel.', 'Piksel başına anlamlı bit sayısı.')],
    ['w', 4, 'len', t('Width', 'Genişlik'), px],
    ['h', 4, 'len', t('Height', 'Yükseklik'), px],
    ['xoff', 4, 'hdr', t('X offset', 'X kayması'), px, t('Pixels to skip at the start of each line; usually 0.', 'Her satırın başında atlanacak piksel; genellikle 0.')],
    ['order', 4, 'hdr', t('Byte order', 'Byte sırası'), (x) => name(ORDERS, Number(x)), t('Byte order of the pixel data. The header and colour map are always big-endian.', 'Piksel verisinin byte sırası. Başlık ve palet her zaman big-endian’dır.')],
    ['unit', 4, 'hdr', t('Bitmap unit', 'Bitmap birimi'), (x) => `${x} bit`, t('Size of the unit that bit order applies to in XY formats: 8, 16 or 32.', 'XY biçimlerinde bit sırasının uygulandığı birim: 8, 16 ya da 32.')],
    ['bitOrder', 4, 'hdr', t('Bitmap bit order', 'Bitmap bit sırası'), (x) => name(ORDERS, Number(x)), t('Whether the leftmost pixel is the lowest or highest bit of a unit.', 'En soldaki pikselin birimin en düşük mü en yüksek biti mi olduğu.')],
    ['pad', 4, 'hdr', t('Bitmap pad', 'Bitmap dolgusu'), (x) => `${x} bit`, t('Each line is padded to a multiple of this many bits.', 'Her satır bu kadar bitin katına doldurulur.')],
    ['bpp', 4, 'hdr', t('Bits per pixel', 'Piksel başına bit'), (x) => `${x} bit`, t('Storage size of a ZPixmap pixel; can exceed the depth (24-bit colour in 32-bit pixels).', 'Bir ZPixmap pikselinin saklama boyutu; derinlikten büyük olabilir (32 bitlik pikselde 24 bit renk).')],
    ['bpl', 4, 'len', t('Bytes per line', 'Satır başına byte'), by, t('Length of one padded scan line.', 'Dolgulu bir tarama satırının uzunluğu.')],
    ['visual', 4, 'hdr', t('Visual class', 'Görsel sınıfı'), (x) => name(VISUALS, Number(x)), t('How pixel values become colours: through the colour map (Gray/Color classes) or through the masks (TrueColor, DirectColor).', 'Piksel değerlerinin renge nasıl dönüştüğü: palet üzerinden (Gray/Color sınıfları) ya da maskelerle (TrueColor, DirectColor).')],
    ['red', 4, 'hdr', t('Red mask', 'Kırmızı maskesi'), hx, t('Bits of a pixel that hold red, for TrueColor and DirectColor.', 'TrueColor ve DirectColor için pikselin kırmızıyı tutan bitleri.')],
    ['green', 4, 'hdr', t('Green mask', 'Yeşil maskesi'), hx],
    ['blue', 4, 'hdr', t('Blue mask', 'Mavi maskesi'), hx],
    ['rgb', 4, 'hdr', t('Bits per RGB', 'RGB başına bit'), (x) => `${x} bit`, t('Significant bits in each colour channel of the visual, copied from the X server: usually 8. Colour map intensities are 16-bit whatever this says.', 'Görselin her renk kanalındaki anlamlı bit sayısı, X sunucusundan kopyalanır: genellikle 8. Bu değer ne olursa olsun palet yoğunlukları 16 bittir.')],
    ['entries', 4, 'hdr', t('Colour map entries', 'Palet girdileri'), String, t('Size of the window’s colour map; the entries actually stored are given by the number of colours.', 'Pencerenin paletinin boyutu; dosyada saklanan girdileri renk sayısı verir.')],
    ['ncolors', 4, 'len', t('Number of colours', 'Renk sayısı'), String, t('12-byte colour entries stored after the window name.', 'Pencere adından sonra saklanan 12 byte’lık renk girdileri.')],
    ['ww', 4, 'hdr', t('Window width', 'Pencere genişliği'), px],
    ['wh', 4, 'hdr', t('Window height', 'Pencere yüksekliği'), px],
    ['wx', 4, 'hdr', t('Window X', 'Pencere X'), sign, t('Position of the dumped window on the screen.', 'Dökülen pencerenin ekrandaki konumu.')],
    ['wy', 4, 'hdr', t('Window Y', 'Pencere Y'), sign],
    ['border', 4, 'hdr', t('Border width', 'Kenarlık genişliği'), px],
  ]);
  if (h._end < HDR) return B.short(b.length);
  const [size, format, depth, ht, bpl, ncolors] = [h.size, h.format, h.depth, h.h, h.bpl, h.ncolors].map(Number) as number[];

  let p = HDR;
  const nameEnd = Math.min(Math.max(size!, HDR), b.length);
  if (nameEnd > p) {
    B.group(t('Window name', 'Pencere adı'));
    p = B.add(p, nameEnd - p, 'str', t('Window name', 'Pencere adı'), r.str(p, nameEnd - p).replace(/\0[\s\S]*$/, ''), t('Title of the dumped window, ending in a zero byte.', 'Dökülen pencerenin başlığı; sıfır byte ile biter.'));
  }
  // XYPixmap stores one bit plane per depth bit; the other formats store one plane of scan lines
  const plane = format === 1;
  const unit = plane ? bpl! * ht! : bpl!;
  const count = plane ? depth! : ht!;
  if (Math.max(size!, HDR) + ncolors! * 12 + unit * count > b.length) B.short(b.length);

  if (ncolors) {
    B.group(t('Colour map', 'Palet'));
    for (let i = 0; i < ncolors && p < b.length; i++) {
      if (i === MAX_COLORS) {
        const n = Math.min((ncolors - i) * 12, b.length - p);
        p = B.add(p, n, 'dat', t('More colour map entries', 'Diğer palet girdileri'), t(`${ncolors - i} entries`, `${ncolors - i} girdi`), t(`Only the first ${MAX_COLORS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_COLORS} girdi tek tek gösterilir.`));
        break;
      }
      if (p + 12 > b.length) {
        p = B.add(p, b.length - p, 'dat', t(`Colour ${i}`, `Renk ${i}`), t('cut', 'kesik'));
        break;
      }
      const rgb = [4, 6, 8].map((o) => H2[b[p + o]!]).join('');
      p = B.add(p, 10, 'dat', t(`Colour ${i}`, `Renk ${i}`), t(`pixel ${r.u32(p)}: #${rgb}`, `piksel ${r.u32(p)}: #${rgb}`), t('Pixel value, then red, green and blue as 16-bit intensities (0-65535).', 'Piksel değeri, ardından 16 bitlik yoğunluklar (0-65535) olarak kırmızı, yeşil ve mavi.'));
      p = B.add(p, 1, 'hdr', t('Flags', 'Bayraklar'), hx(b[p]!), t('Which of the three channels this entry sets.', 'Bu girdinin üç kanaldan hangilerini ayarladığı.'));
      B.bits([
        { at: 0, name: 'DoRed', desc: t('The red value is used.', 'Kırmızı değer kullanılır.') },
        { at: 1, name: 'DoGreen', desc: t('The green value is used.', 'Yeşil değer kullanılır.') },
        { at: 2, name: 'DoBlue', desc: t('The blue value is used.', 'Mavi değer kullanılır.') },
      ]);
      p = B.add(p, 1, 'dat', t('Padding', 'Dolgu'), by(1));
    }
  }

  if (unit > 0 && count > 0 && p < b.length) {
    B.group(t('Pixel data', 'Piksel verisi'));
    for (let i = 0; i < count && p < b.length; i++) {
      if (i === MAX_ROWS) {
        const n = Math.min((count - i) * unit, b.length - p);
        p = B.add(p, n, 'dat', plane ? t('More bit planes', 'Diğer bit düzlemleri') : t('More scan lines', 'Diğer tarama satırları'), by(n), t(`Only the first ${MAX_ROWS} are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} tanesi tek tek gösterilir.`));
        break;
      }
      const n = Math.min(unit, b.length - p);
      p = plane
        ? B.add(p, n, 'dat', t('Bit plane', 'Bit düzlemi'), t(`plane ${depth! - 1 - i}: ${ht} lines × ${bpl} byte`, `düzlem ${depth! - 1 - i}: ${ht} satır × ${bpl} byte`), t('One bit of every pixel, most significant plane first, line by line.', 'Her pikselin bir biti; en anlamlı düzlem önce, satır satır.'))
        : B.add(p, n, 'dat', t('Scan line', 'Tarama satırı'), t(`line ${i}: ${by(unit)}`, `satır ${i}: ${by(unit)}`), t('One row of pixels, padded to the bitmap pad, top row first.', 'Bitmap dolgusuna kadar doldurulmuş bir piksel satırı; en üst satır önce.'));
    }
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last plane or scan line; not part of the dump.', 'Son düzlem ya da tarama satırından sonraki byte’lar; dökümün parçası değildir.'));
    B.trailing();
  }
}

/** The read-order tour: version and header fields in the order a reader needs them, then the name, colour map and pixel data they locate. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const num = nums(t);
  const len = b.length;
  if (len < HDR) return B.step(0, len, t(`The file is only ${size(t, len)} long; the XWD header needs 100, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}; XWD başlığı 100 byte gerektirir, okunacak bir şey yok.`));
  const le = littleEndian(b);
  const r = reader(b, le);
  const f = Array.from({ length: 25 }, (_, i) => r.u32(i * 4));
  const [hs, version, format, depth, w, h, xoff, order, unit, bitOrder, pad, bpp, bpl, visual, red, green, blue, , entries, ncolors] = f as number[];
  /** A step whose bytes lie past the end is anchored on the header field that pointed there. */
  const step = (o: number, n: number, alt: number, say: string) => (o < len ? B.step(o, n, say) : B.step(alt, 4, say));
  const ends = (o: number, end: number) => (o >= len ? t(` The file ends at ${hx(len)}, before it.`, ` Dosya ondan önce, ${hx(len)} konumunda bitiyor.`) : end > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya onun içinde, ${hx(len)} konumunda bitiyor.`) : '');

  B.step(4, 4, t('XWD has no magic number, so check the file version first: the CARD32 at 4', 'XWD’nin sihirli sayısı yok; önce dosya sürümüne bak: 4 konumundaki CARD32') + (le
    ? t(` reads ${num(reader(b, false).u32(4))} big-endian but 7 little-endian, so this header was written little-endian: read every field that way.`, ` big-endian okununca ${num(reader(b, false).u32(4))}, little-endian okununca 7; bu başlık little-endian yazılmış, her alanı öyle oku.`)
    : version === VERSION ? t(', read big-endian, is 7, the X11 dump version.', ' big-endian okununca 7, yani X11 döküm sürümü.')
    : t(` is ${num(version!)}, not 7: this is not an X11 dump, so stop here.`, ` ${num(version!)}, 7 değil: bu bir X11 dökümü değil, burada dur.`)));
  if (!le && version !== VERSION) return;

  B.step(0, 4, t(`The header size at 0 is ${num(hs!)}`, `0 konumundaki başlık boyutu ${num(hs!)}`) + (hs! > HDR
    ? t(`: the 100-byte header plus ${size(t, hs! - HDR)} of window name. Everything after them starts at ${hx(hs!)}.`, `: 100 byte’lık başlık ile ${size(t, hs! - HDR)} tutan pencere adı. Bunlardan sonraki her şey ${hx(hs!)} konumunda başlar.`)
    : hs === HDR ? t(': the 100-byte header alone, with no window name.', ': yalnızca 100 byte’lık başlık, pencere adı yok.')
    : t(', less than the 100 bytes of the header itself, so the dump is not valid: stop here.', '; bu, başlığın kendi 100 byte’ından az, döküm geçersiz: burada dur.')));
  if (hs! < HDR) return;

  const planes = format === 1 ? depth! : 1;
  const deep = depth! >= 1 && depth! <= 32;
  B.step(8, 8, t(`Pixmap format ${format}, ${FORMATS[format!] ?? '?'}, depth ${num(depth!)}`, `Pixmap biçimi ${format}, ${FORMATS[format!] ?? '?'}, derinlik ${num(depth!)}`) + (
    format === 2 ? t(': whole pixels stored line by line.', ': satır satır saklanan tam pikseller.')
    : format === 1 ? t(`: the pixel data is ${num(depth!)} bit planes, one per bit of depth, most significant first.`, `: piksel verisi, derinliğin her biti için bir tane olmak üzere ${num(depth!)} bit düzlemidir; en anlamlısı önce gelir.`)
    : format === 0 ? t(': one bit plane, one bit per pixel', ': tek bit düzlemi, piksel başına bir bit') + (depth === 1 ? '.' : t(', but XYBitmap requires depth 1: stop here.', '; ama XYBitmap derinlik 1 ister: burada dur.'))
    : t(': not one of the three formats (0, 1, 2), so the pixel data has no known layout.', ': üç biçimden (0, 1, 2) biri değil; piksel verisinin bilinen bir düzeni yok.'))
    + (format === 1 || format === 2 ? deep ? '' : t(' X allows depth 1 to 32: stop here.', ' X 1 ile 32 arası derinliğe izin verir: burada dur.') : ''));
  if (format! > 2 || !deep || (format === 0 && depth !== 1)) return;

  B.step(16, 12, t(`Width ${num(w!)}, height ${num(h!)}: ${num(w! * h!)} pixels. `, `Genişlik ${num(w!)}, yükseklik ${num(h!)}: ${num(w! * h!)} piksel. `) + (xoff && format === 2
    ? t(`The x offset of ${num(xoff)} applies only to the XY formats; ZPixmap lines have no left pad, so it is ignored.`, `${num(xoff)} değerindeki x kayması yalnızca XY biçimleri içindir; ZPixmap satırlarında soldan dolgu yok, bu yüzden yok sayılır.`)
    : xoff
    ? t(`The x offset of ${num(xoff)} pixels is skipped at the start of every line.`, `Her satırın başında ${num(xoff)} piksellik x kayması atlanır.`)
    : t('The x offset is 0: each line starts with its first pixel.', 'X kayması 0: her satır ilk pikseliyle başlar.')));

  const ok = order! <= 1 && bitOrder! <= 1 && [8, 16, 32].includes(unit!) && [8, 16, 32].includes(pad!);
  const ord = (x: number) => ORDERS[x] ?? '?';
  B.step(28, 16, t(`Byte order ${ord(order!)}, bitmap unit ${num(unit!)}, bit order ${ord(bitOrder!)}, pad ${num(pad!)}`, `Byte sırası ${ord(order!)}, bitmap birimi ${num(unit!)}, bit sırası ${ord(bitOrder!)}, dolgu ${num(pad!)}`) + (!ok
    ? t(': not all of these are values X defines (orders 0 or 1, unit and pad 8, 16 or 32), so the lines cannot be laid out.', ': bunların hepsi X’in tanımladığı değerler değil (sıra 0 ya da 1, birim ve dolgu 8, 16 ya da 32); satırların düzeni çıkarılamaz.')
    : (format === 2
      ? t(`: every line is padded to a multiple of ${pad} bits, and a pixel of several bytes is stored ${order ? 'most' : 'least'} significant byte first.`, `: her satır ${pad} bitin katına doldurulur; birden çok byte’lık bir piksel ${order ? 'en anlamlı' : 'en az anlamlı'} byte’ı önce gelecek biçimde saklanır.`)
      : t(`: every line is padded to a multiple of ${pad} bits, and in each ${unit}-bit unit the leftmost pixel is the ${bitOrder ? 'highest' : 'lowest'} bit.`, `: her satır ${pad} bitin katına doldurulur; her ${unit} bitlik birimde en soldaki piksel ${bitOrder ? 'en yüksek' : 'en düşük'} bittir.`))));
  if (!ok) return;

  // ZPixmap has no left pad: X sizes its lines from the width alone
  const bits = format === 2 ? w! * bpp! : xoff! + w!;
  const want = Math.ceil(bits / pad!) * pad! / 8;
  const sum = format === 2 ? `${num(w!)} × ${bpp}` : `${num(xoff!)} + ${num(w!)}`;
  B.step(44, 8, (format === 2 ? t(`${bpp} bits per pixel, ${num(bpl!)} bytes per line.`, `Piksel başına ${bpp} bit, satır başına ${num(bpl!)} byte.`) : t(`${num(bpl!)} bytes per line.`, `Satır başına ${num(bpl!)} byte.`)) + t(` A line of ${sum} = ${num(bits)} bits, rounded up to a multiple of ${pad}, takes ${size(t, want)}`, ` ${sum} = ${num(bits)} bitlik bir satır, ${pad} bitin katına yuvarlanınca ${size(t, want)} tutar`)
    + (format === 2 && (bpp! < 1 || bpp! > 32) ? t('; but X allows 1 to 32 bits per pixel: stop here.', '; ama X piksel başına 1 ile 32 arası bite izin verir: burada dur.')
      : want === bpl ? t(', as stored.', '; saklanan değer de bu.')
      : bpl! > 0 && bpl! < want ? t(`, but the header says only ${num(bpl!)}: X refuses lines shorter than that, so stop here.`, `; ama başlık yalnızca ${num(bpl!)} diyor: X bundan kısa satırları reddeder, burada dur.`)
      : t(`, but the header says ${num(bpl!)}; this walk follows the stored value.`, `; ama başlık ${num(bpl!)} diyor, bu okuma saklanan değeri izler.`)));
  if ((format === 2 && (bpp! < 1 || bpp! > 32)) || (bpl! > 0 && bpl! < want)) return;

  B.step(52, visual === 4 || visual === 5 ? 16 : 4, t(`Visual class ${visual}, ${VISUALS[visual!] ?? '?'}`, `Görsel sınıfı ${visual}, ${VISUALS[visual!] ?? '?'}`) + (
    visual! < 4 ? t(': a pixel value is looked up in the colour map.', ': bir piksel değeri palette aranır.')
    : visual === 4 ? t(`: the red, green and blue masks ${hx(red!)}, ${hx(green!)} and ${hx(blue!)} cut each pixel value into its three channels.`, `: ${hx(red!)}, ${hx(green!)} ve ${hx(blue!)} kırmızı, yeşil ve mavi maskeleri her piksel değerini üç kanalına ayırır.`)
    : visual === 5 ? t(': the masks cut each pixel value into three parts, each an index into the colour map.', ': maskeler her piksel değerini, her biri palette bir indeks olan üç parçaya ayırır.')
    : t(', which X does not define (0 to 5).', '; X bunu tanımlamaz (0 ile 5 arası).')));

  const cm = Math.max(hs!, HDR);
  const cmLen = ncolors! * 12;
  B.step(72, 8, t(`The window’s colour map has ${num(entries!)} entries, and ${num(ncolors!)} are stored`, `Pencerenin paletinde ${num(entries!)} girdi var, ${num(ncolors!)} tanesi saklanmış`) + (ncolors
    ? t(`: ${num(ncolors)} × 12 = ${size(t, cmLen)} after the window name.`, `: pencere adından sonra ${num(ncolors)} × 12 = ${size(t, cmLen)}.`)
    : t(': no colour map follows the window name.', ': pencere adından sonra palet gelmez.')));

  if (hs! > HDR) {
    const end = Math.min(hs!, len);
    const z = b.subarray(HDR, end).indexOf(0);
    const n = z < 0 ? end - HDR : z;
    const s = r.str(HDR, Math.min(n, 40)).replace(/[\0-\x1f\x7f]/g, '') + (n > 40 ? '…' : '');
    step(HDR, hs! - HDR, 0, t(`Read the window name from 0x64 up to the header size, ${hx(hs!)}`, `Pencere adını 0x64 konumundan başlık boyutuna, ${hx(hs!)} konumuna kadar oku`) + (z === 0
      ? t(': it is empty, the first byte is already the zero that ends it.', ': ad boş, ilk byte onu bitiren sıfırın kendisi.')
      : `: “${s}”` + (z > 0 ? t(', ended by its zero byte.', '; sıfır byte’ı onu bitirir.') : hs! > len ? '.' : t(', with no zero byte to end it.', '; onu bitiren sıfır byte yok.')))
      + (hs! > len ? t(` The file ends at ${hx(len)}, before the header size.`, ` Dosya başlık boyutundan önce, ${hx(len)} konumunda bitiyor.`) : ''));
  }
  if (ncolors) step(cm, cmLen, 76, t(`The colour map at ${hx(cm)} holds ${num(ncolors)} entries of 12 bytes (pixel value, red, green and blue as 16-bit intensities, flags, a pad byte) and ends at ${hx(cm)} + ${num(cmLen)} = ${hx(cm + cmLen)}.`, `${hx(cm)} konumundaki palet 12 byte’lık ${num(ncolors)} girdi tutar (piksel değeri, 16 bitlik yoğunluklar olarak kırmızı, yeşil ve mavi, bayraklar, bir dolgu byte’ı) ve ${hx(cm)} + ${num(cmLen)} = ${hx(cm + cmLen)} konumunda biter.`) + ends(cm, cm + cmLen));

  const start = cm + cmLen;
  const per = bpl! * h!;
  const total = per * planes;
  const alt = ncolors ? 76 : 0;
  const arith = format === 1 ? `${num(bpl!)} × ${num(h!)} × ${num(planes)}` : `${num(bpl!)} × ${num(h!)}`;
  step(start, total, alt, (ncolors
    ? t(`The pixel data starts after the colour map, at ${hx(start)}`, `Piksel verisi paletten sonra, ${hx(start)} konumunda başlar`)
    : t(`The pixel data starts after the window name, at ${hx(start)}`, `Piksel verisi pencere adından sonra, ${hx(start)} konumunda başlar`))
    + t(`, and holds bytes per line × height${format === 1 ? ' × planes' : ''} = ${arith} = ${size(t, total)}.`, `; satır başına byte × yükseklik${format === 1 ? ' × düzlem' : ''} = ${arith} = ${size(t, total)} tutar.`)
    + (!total ? t(' There are no pixels to read.', ' Okunacak piksel yok.') : ends(start, start + total)));
  if (!total || start >= len) return;

  /** What pixel value `v` stands for: a colour map entry, the masked channels, or nothing this walk can name. */
  const rgb = (o: number) => [4, 6, 8].map((k) => r.u16(o + k)) as number[];
  const hex = (o: number) => [4, 6, 8].map((k) => H2[b[o + k]!]).join('');
  const colour = (v: number) => {
    // xwud draws a 1-bit image with a foreground and a background colour, not by pixel value
    if (format === 0) {
      if (ncolors !== 2) return t(' xwud draws a 1-bit image in two colours; with no 2-entry colour map stored, 1 bits are black and 0 bits white.', ' xwud 1 bitlik bir görüntüyü iki renkle çizer; 2 girdilik palet saklanmadığı için 1 bitler siyah, 0 bitler beyaz olur.');
      const o = cm + v * 12;
      if (o + 12 > len) return t(` With 2 colour map entries stored, xwud draws it in entry ${v}, at ${hx(o)}, but the file ends at ${hx(len)} before it is complete.`, ` 2 palet girdisi saklandığı için xwud onu ${hx(o)} konumundaki ${v}. girdiyle çizer, ama dosya girdi tamamlanmadan ${hx(len)} konumunda bitiyor.`);
      const [cr, cg, cb] = rgb(o);
      return () => B.step(o, 12, t(`With exactly 2 colour map entries stored, xwud draws 1 bits in entry 1 and 0 bits in entry 0, whatever their pixel values. Entry ${v}, at ${hx(cm)} + ${v} × 12 = ${hx(o)}, gives red ${cr}, green ${cg}, blue ${cb} out of 65535, so #${hex(o)}.`, `Tam 2 palet girdisi saklandığı için xwud, piksel değerlerine bakmadan 1 bitleri 1. girdiyle, 0 bitleri 0. girdiyle çizer. ${hx(cm)} + ${v} × 12 = ${hx(o)} konumundaki ${v}. girdi 65535 üzerinden kırmızı ${cr}, yeşil ${cg}, mavi ${cb} verir; yani #${hex(o)}.`));
    }
    if (visual === 4 || visual === 5) {
      const part = (en: string, tr: string, m: number) => {
        const s = 31 - Math.clz32(m & -m);
        return m ? `${t(en, tr)} (${hx(v)} & ${hx(m)}) >> ${s} = ${(v & m) >>> s}${visual === 4 ? `/${m >>> s}` : ''}` : t(`${en} has no mask`, `${tr} maskesi yok`);
      };
      const parts = [part('red', 'kırmızı', red!), part('green', 'yeşil', green!), part('blue', 'mavi', blue!)].join(', ');
      return visual === 4 ? t(` The masks give ${parts}.`, ` Maskeler ${parts} verir.`)
        : t(` The masks give the colour map indices ${parts}; this walk does not follow them.`, ` Maskeler ${parts} palet indekslerini verir; bu okuma onları izlemez.`);
    }
    if (visual! > 3) return '';
    const n = Math.max(0, Math.min(ncolors!, Math.floor((len - cm) / 12)));
    for (let i = 0; i < n; i++) {
      const o = cm + i * 12;
      if (r.u32(o) !== v) continue;
      const [cr, cg, cb] = rgb(o);
      return () => B.step(o, 12, t(`Find the colour map entry with pixel value ${v}: entry ${i}, at ${hx(cm)} + ${i} × 12 = ${hx(o)}, gives red ${cr}, green ${cg}, blue ${cb} out of 65535, so #${hex(o)}.`, `Piksel değeri ${v} olan palet girdisini bul: ${hx(cm)} + ${i} × 12 = ${hx(o)} konumundaki ${i}. girdi 65535 üzerinden kırmızı ${cr}, yeşil ${cg}, mavi ${cb} verir; yani #${hex(o)}.`));
    }
    return ncolors ? t(` No stored colour map entry has pixel value ${v}, so the dump does not give its colour.`, ` Saklanan hiçbir palet girdisinin piksel değeri ${v} değil; döküm bu pikselin rengini vermiyor.`)
      : t(' No colour map is stored, so the dump does not give its colour.', ' Saklanan palet yok; döküm bu pikselin rengini vermiyor.');
  };
  const say = (o: number, n: number, s: string, v: number | null) => {
    const c = v === null ? '' : colour(v);
    B.step(o, n, s + (typeof c === 'string' ? c : ''));
    if (typeof c === 'function') c();
  };

  if (format === 2) {
    const k = bpp! / 8;
    if (!Number.isInteger(k)) B.step(start, 1, t(`Pixels of ${bpp} bits share bytes; this walk does not split them.`, `${bpp} bitlik pikseller byte’ları paylaşır; bu okuma onları ayırmaz.`));
    else {
      const o = start;
      if (o + k > len) step(o, k, alt, t(`The first pixel would be at ${hx(o)}, but the file ends at ${hx(len)} before its ${size(t, k)}.`, `İlk piksel ${hx(o)} konumunda olurdu, ama dosya pikselin ${size(t, k)} tamamlanmadan ${hx(len)} konumunda bitiyor.`));
      else {
        let v = 0;
        for (let i = 0; i < k; i++) v = v * 256 + b[o + (order ? i : k - 1 - i)]!;
        const bytes = Array.from(b.subarray(o, o + k), (x) => H2[x]).join(' ');
        const shown = (x: number) => (k === 1 ? String(x) : hx(x));
        // only the low depth bits of a wider pixel count, as Xlib's XGetPixel masks them
        const kept = depth! < bpp! ? v % 2 ** depth! : v;
        const low = kept === v ? '' : t(`; the depth is ${depth}, so only the low ${depth} bits count: ${shown(kept)}`, `; derinlik ${depth} olduğu için yalnızca en düşük ${depth} bit sayılır: ${shown(kept)}`);
        say(o, k, (k === 1 ? t(`The first pixel is the byte at ${hx(o)}, ${bytes}: pixel value ${v}`, `İlk piksel ${hx(o)} konumundaki ${bytes} byte’ı: piksel değeri ${v}`)
          : t(`The first pixel is ${bytes} at ${hx(o)}, read ${order ? 'most' : 'least'} significant byte first: pixel value ${hx(v)}`, `İlk piksel ${hx(o)} konumundaki ${bytes}; ${order ? 'en anlamlı' : 'en az anlamlı'} byte’ı önce okununca piksel değeri ${hx(v)}`)) + low + '.', kept);
      }
    }
  } else if (xoff) B.step(start, 1, t(`The first pixel sits ${num(xoff)} bits into the line; this walk does not decode it.`, `İlk piksel satırın ${num(xoff)} bit içinde; bu okuma onu çözmez.`));
  else {
    // with unit-sized words stored in the other byte order, the leftmost bit lives in the unit's last byte
    const at = unit === 8 || order === bitOrder ? 0 : unit! / 8 - 1;
    const bit = bitOrder ? 7 : 0;
    const where = at ? t(`, the last byte of its ${unit}-bit unit as bytes are ${ord(order!)}`, `; byte’lar ${ord(order!)} olduğu için ${unit} bitlik biriminin son byte’ı`) : '';
    if (planes > 8) B.step(start, 1, t(`A pixel value takes one bit from each of the ${num(planes)} planes; this walk assembles at most 8.`, `Bir piksel değeri ${num(planes)} düzlemin her birinden bir bit alır; bu okuma en çok 8 tanesini birleştirir.`));
    else {
      let v = 0;
      for (let k = 0; k < planes; k++) {
        const o = start + k * per + at;
        if (o >= len) {
          step(o, 1, alt, t(`Plane ${k} would start at ${hx(start + k * per)}, but the file ends at ${hx(len)}; the pixel value is incomplete.`, `${k}. düzlem ${hx(start + k * per)} konumunda başlardı, ama dosya ${hx(len)} konumunda bitiyor; piksel değeri eksik.`));
          break;
        }
        const x = (b[o]! >> bit) & 1;
        v = v * 2 + x;
        const head = format === 0 ? t(`The leftmost pixel is bit ${bit} of ${hx(o)}${where}: ${hx(b[o]!)} gives ${x}`, `En soldaki piksel ${hx(o)} konumunun ${bit}. biti${where}: ${hx(b[o]!)} değeri ${x} verir`)
          : t(`Plane ${k}, bit ${planes - 1 - k} of every pixel, starts at ${hx(start)} + ${k} × ${num(per)} = ${hx(start + k * per)}; the leftmost pixel’s bit is bit ${bit} of ${hx(o)}${where}: ${hx(b[o]!)} gives ${x}`, `Her pikselin ${planes - 1 - k}. biti olan ${k}. düzlem ${hx(start)} + ${k} × ${num(per)} = ${hx(start + k * per)} konumunda başlar; en soldaki pikselin biti ${hx(o)} konumunun ${bit}. biti${where}: ${hx(b[o]!)} değeri ${x} verir`);
        const lastPlane = k === planes - 1;
        say(o, 1, head + (!lastPlane ? '.' : format === 0 ? t(`, the pixel value.`, `; piksel değeri bu.`) : t(`, so the ${planes} bits make pixel value ${v}.`, `; ${planes} bit birlikte piksel değeri ${v} eder.`)), lastPlane ? v : null);
      }
    }
  }

  const end = start + total;
  if (end > len) return;
  const lines = h! * planes;
  B.step(end - bpl!, bpl!, t(`The last line${format === 1 ? ` of plane ${planes - 1}` : ''}, at ${hx(start)} + ${num(lines - 1)} × ${num(bpl!)} = ${hx(end - bpl!)}, ends the pixel data at ${hx(end)}`, `${format === 1 ? `${planes - 1}. düzlemin son satırı` : 'Son satır'}, ${hx(start)} + ${num(lines - 1)} × ${num(bpl!)} = ${hx(end - bpl!)} konumunda, piksel verisini ${hx(end)} konumunda bitirir`)
    + (end === len ? t(', the end of the file.', '; dosya da orada biter.') : t(`; the ${size(t, len - end)} after it, to ${hx(len)}, are not part of the dump.`, `; ardından ${hx(len)} konumuna kadar gelen ${size(t, len - end)} dökümün parçası değil.`)));
}
