import { by, H2, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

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
