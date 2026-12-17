import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';
import type { Masks } from '../core/raster';

/** Scan lines mapped one by one; the rest of the image data is one field. */
const MAX_LINES = 2_000;
const HDR = 128;
/** 0x0C marker plus 256 RGB triplets at the end of an 8-bit file. */
const VGA = 769;
/** Palette entries are stored R, G, B, so red is the low byte of the little-endian triplet. */
const RGB: Masks = [0xff, 0xff00, 0xff0000, 0];

const versionName = (t: T, x: number) =>
  ({
    0: 'PC Paintbrush 2.5',
    2: t('PC Paintbrush 2.8 with palette', 'PC Paintbrush 2.8, paletli'),
    3: t('PC Paintbrush 2.8 without palette', 'PC Paintbrush 2.8, paletsiz'),
    4: 'PC Paintbrush for Windows',
    5: t('PC Paintbrush 3.0 and later', 'PC Paintbrush 3.0 ve sonrası'),
  })[x] ?? t('unknown', 'bilinmiyor');

/**
 * PCX starts with the single byte 0x0A, so the rest of the header must agree: a known version, encoding 0 or 1,
 * a usual bit depth and plane count, a window whose max is not below its min, and bytes per line that hold the width.
 */
export function pcxMatch(b: Uint8Array) {
  if (b.length < HDR || b[0] !== 0x0a || ![0, 2, 3, 4, 5].includes(b[1]!) || b[2]! > 1) return false;
  const r = reader(b, true);
  const [bpp, planes, bpl] = [b[3]!, b[65]!, r.u16(66)];
  if (![1, 2, 4, 8].includes(bpp) || planes < 1 || planes > 4 || !bpl) return false;
  const [x0, y0, x1, y1] = [r.u16(4), r.u16(6), r.u16(8), r.u16(10)];
  return x1 >= x0 && y1 >= y0 && bpl * 8 >= (x1 - x0 + 1) * bpp;
}

export function pcx(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const px = (x: unknown) => `${x} px`;

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['man', 1, 'sig', t('Manufacturer', 'Üretici'), (x) => (x === 0x0a ? '0x0A (ZSoft)' : hx(x)), t('Always 0x0A: the only fixed byte in a PCX file.', 'Her zaman 0x0A: PCX dosyasındaki tek sabit byte.')],
    ['ver', 1, 'hdr', t('Version', 'Sürüm'), (x) => `${x} (${versionName(t, Number(x))})`, t('The PC Paintbrush release the layout follows; 5 allows the 256-colour palette at the end.', 'Düzenin uyduğu PC Paintbrush sürümü; 5, sondaki 256 renkli palete izin verir.')],
    ['enc', 1, 'hdr', t('Encoding', 'Kodlama'), (x) => (x === 1 ? '1 (RLE)' : x === 0 ? t('0 (none)', '0 (yok)') : String(x)), t('1 means scan lines are run-length encoded; it is the only value ZSoft defined.', '1, tarama satırlarının run-length kodlandığı anlamına gelir; ZSoft’un tanımladığı tek değerdir.')],
    ['bpp', 1, 'hdr', t('Bits per pixel', 'Piksel başına bit'), (x) => `${x} bit`, t('Bits per pixel in each plane: 1, 2, 4 or 8.', 'Her düzlemde piksel başına bit: 1, 2, 4 ya da 8.')],
    ['x0', 2, 'hdr', 'Xmin', px, t('Left edge of the image window.', 'Görüntü penceresinin sol kenarı.')],
    ['y0', 2, 'hdr', 'Ymin', px, t('Top edge of the image window.', 'Görüntü penceresinin üst kenarı.')],
    ['x1', 2, 'len', 'Xmax', (x) => `${x} · ${t('width', 'genişlik')} ${Number(x) - r.u16(4) + 1} px`, t('Right edge, inclusive: the width is Xmax − Xmin + 1.', 'Sağ kenar, dahil: genişlik Xmax − Xmin + 1’dir.')],
    ['y1', 2, 'len', 'Ymax', (x) => `${x} · ${t('height', 'yükseklik')} ${Number(x) - r.u16(6) + 1} px`, t('Bottom edge, inclusive: the height is Ymax − Ymin + 1.', 'Alt kenar, dahil: yükseklik Ymax − Ymin + 1’dir.')],
    ['hdpi', 2, 'hdr', t('Horizontal DPI', 'Yatay DPI'), (x) => `${x} dpi`],
    ['vdpi', 2, 'hdr', t('Vertical DPI', 'Dikey DPI'), (x) => `${x} dpi`],
  ]);
  if (h._end < 16) return B.short(b.length);
  const deep = Number(h.bpp) * (b[65] ?? 1) > 4;
  B.add(16, 48, 'dat', t('EGA palette', 'EGA paleti'), `16 × RGB · ${deep ? t('not used at this depth', 'bu derinlikte kullanılmaz') : t('used at this depth', 'bu derinlikte kullanılır')}`, t('16 colours of 3 bytes each, for images of 4 bits per pixel or fewer.', 'Piksel başına 4 bit ya da daha az olan görüntüler için 3’er byte’lık 16 renk.'));
  const g = seq(r, B, 64, [
    ['res', 1, 'hdr', t('Reserved', 'Ayrılmış'), undefined, t('Should be 0.', '0 olmalıdır.')],
    ['planes', 1, 'hdr', t('Colour planes', 'Renk düzlemleri'), undefined, t('Planes stored one after another in each scan line: 3 for 24-bit RGB, 1 for paletted images.', 'Her tarama satırında art arda saklanan düzlemler: 24 bit RGB için 3, paletli görüntüler için 1.')],
    ['bpl', 2, 'len', t('Bytes per line', 'Satır başına byte'), (x) => by(x), t('Decoded bytes of one plane of one scan line; the specification asks for an even number.', 'Bir tarama satırının bir düzleminin çözülmüş byte sayısı; belirtim çift sayı ister.')],
    ['pal', 2, 'hdr', t('Palette info', 'Palet bilgisi'), (x) => (x === 1 ? t('1 (colour or black and white)', '1 (renkli ya da siyah beyaz)') : x === 2 ? t('2 (greyscale)', '2 (gri tonlamalı)') : String(x)), t('How to read the palette: 1 colour or black and white, 2 greyscale.', 'Paletin nasıl okunacağı: 1 renkli ya da siyah beyaz, 2 gri tonlamalı.')],
    ['hs', 2, 'hdr', t('Horizontal screen size', 'Yatay ekran boyutu'), px, t('Screen size of the writer; added in PC Paintbrush IV Plus and often 0.', 'Yazan programın ekran boyutu; PC Paintbrush IV Plus ile eklendi, çoğu zaman 0.')],
    ['vs', 2, 'hdr', t('Vertical screen size', 'Dikey ekran boyutu'), px],
  ]);
  if (g._end < 74) return B.short(b.length);
  B.add(74, 54, 'dat', t('Filler', 'Dolgu'), by(54), t('Blank bytes that pad the header to 128 bytes.', 'Başlığı 128 byte’a tamamlayan boş byte’lar.'));
  if (b.length < HDR) return B.short(b.length);

  const [bpp, planes, bpl] = [Number(h.bpp), Number(g.planes), Number(g.bpl)];
  const height = Math.max(0, Number(h.y1) - Number(h.y0) + 1);
  const size = planes * bpl;
  const vga = bpp === 8 && planes === 1 && b.length >= HDR + VGA && b[b.length - VGA] === 0x0c;
  const limit = vga ? b.length - VGA : b.length;
  const rle = h.enc === 1;
  const width = Number(h.x1) - Number(h.x0) + 1;
  // RLE rows and planar layouts (several planes per row) are not a Raster; 1-bit uses black and white in readers, not the often blank header palette
  // versions 0 and 3 store no header palette (readers use a built-in EGA one), so the bytes at 16 are not the colours
  if (h.enc === 0 && planes === 1 && ((bpp === 8 && vga) || (bpp === 4 && h.ver !== 0 && h.ver !== 3)) && HDR + height * bpl <= limit)
    B.raster?.({ w: width, h: height, o: HDR, stride: bpl, bpp, top: true, enc: 'pal', pal: vga ? { o: limit + 1, es: 3, n: 256, m: RGB } : { o: 16, es: 3, n: 16, m: RGB } });

  let p = HDR;
  let line = 0;
  if (size && p < limit) {
    B.group(t('Image data', 'Görüntü verisi'));
    let carry = 0;
    let rest = -1;
    const desc = rle
      ? t('One scan line: every plane of the row in turn. A byte with the top two bits set (0xC0) repeats the next byte (low 6 bits) times; any other byte is one literal byte.', 'Bir tarama satırı: satırın her düzlemi sırayla. Üst iki biti açık (0xC0) bir byte sonraki byte’ı (alt 6 bit) kez tekrarlar; diğer her byte tek bir düz byte’tır.')
      : t('One uncompressed scan line: every plane of the row in turn.', 'Sıkıştırmasız bir tarama satırı: satırın her düzlemi sırayla.');
    while (line < height && p < limit) {
      const start = p;
      let got = carry;
      let runs = 0;
      let lits = 0;
      if (rle) {
        while (got < size && p < limit) {
          const c = b[p]!;
          if ((c & 0xc0) === 0xc0) {
            got += c & 0x3f;
            runs++;
            p += 2;
          } else {
            got++;
            lits++;
            p++;
          }
        }
        p = Math.min(p, limit);
      } else {
        got = Math.min(size, limit - p);
        p += got;
      }
      // a run may cross into the next line; its bytes count there
      carry = Math.max(0, got - size);
      if (line === MAX_LINES) rest = start;
      if (rest < 0)
        B.add(start, p - start, 'dat', t(`Scan line ${line + 1}`, `Tarama satırı ${line + 1}`), rle ? t(`${p - start} byte → ${size} byte · ${runs} runs, ${lits} literal`, `${p - start} byte → ${size} byte · ${runs} tekrar, ${lits} düz`) : t(`${p - start} byte, uncompressed`, `${p - start} byte, sıkıştırmasız`), desc);
      if (got < size) break;
      line++;
    }
    if (rest >= 0) B.add(rest, p - rest, 'dat', t('More scan lines', 'Diğer tarama satırları'), by(p - rest), t(`Only the first ${MAX_LINES} scan lines are mapped one by one.`, `Yalnızca ilk ${MAX_LINES} tarama satırı tek tek gösterilir.`));
  }
  if (line < height && !vga) B.short(b.length);

  if (p < limit) {
    if (vga) B.add(p, limit - p, 'dat', t('Padding before palette', 'Palet öncesi dolgu'), by(limit - p), t('Bytes between the last scan line and the 256-colour palette.', 'Son tarama satırı ile 256 renkli palet arasındaki byte’lar.'));
    else {
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(p, limit - p, 'dat', t('Data after image', 'Görüntü sonrası veri'), by(limit - p), t('Bytes after the last scan line; readers ignore them.', 'Son tarama satırından sonraki byte’lar; okuyucular yok sayar.'));
      B.trailing();
    }
  }

  if (vga) {
    B.group(t('VGA palette', 'VGA paleti'));
    B.add(limit, 1, 'hdr', t('Palette marker', 'Palet işaretçisi'), '0x0C', t('Marks the 256-colour palette in the last 769 bytes of version 5 files.', 'Sürüm 5 dosyalarında son 769 byte’taki 256 renkli paleti işaretler.'));
    B.add(limit + 1, 768, 'dat', t('Palette', 'Palet'), '256 × RGB', t('256 colours of 3 bytes (red, green, blue); each 8-bit pixel is an index into it.', '3 byte’lık (kırmızı, yeşil, mavi) 256 renk; her 8 bitlik piksel buna bir dizindir.'));
  }
}
