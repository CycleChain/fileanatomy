import { H2, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size as bytes } from '../core/model';
import type { Masks } from '../core/raster';
import { nums } from './bmp';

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
  // a Minecraft NBT root without a name starts 0A 00 00 too; its first tag's name is where a picture has a small Ymin
  if (!b[1] && !b[2] && b[6]! >= 0x20 && b[7]! >= 0x20) return false;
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
  if (b.length < HDR) B.step(0, b.length, t(`The file is only ${bytes(t, b.length)} long; the header needs 128, so there is nothing to read.`, `Dosya yalnızca ${bytes(t, b.length)}; başlık 128 byte gerektirir, okunacak bir şey yok.`));

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['man', 1, 'sig', t('Manufacturer', 'Üretici'), (x) => (x === 0x0a ? '0x0A (ZSoft)' : hx(x)), t('Always 0x0A: the ZSoft mark every PCX file starts with.', 'Her zaman 0x0A: her PCX dosyasının başındaki ZSoft işareti.')],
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
  B.add(16, 48, 'dat', t('EGA palette', 'EGA paleti'), `16 × RGB · ${deep ? t('not used at this depth', 'bu derinlikte kullanılmaz') : h.ver === 0 || h.ver === 3 ? t(`not used in version ${h.ver}`, `sürüm ${h.ver} içinde kullanılmaz`) : t('used at this depth', 'bu derinlikte kullanılır')}`, t('16 colours of 3 bytes each, for images of 4 bits per pixel or fewer. Versions 0 and 3 store no palette here.', 'Piksel başına 4 bit ya da daha az olan görüntüler için 3’er byte’lık 16 renk. Sürüm 0 ve 3 burada palet saklamaz.'));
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
  const scan = { end: HDR, runs: 0, lits: 0, got: 0, last: HDR, lost: false, lost1: false };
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
      let lost = false;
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
        lost = p > limit;
        p = Math.min(p, limit);
      } else {
        got = Math.min(size, limit - p);
        p += got;
      }
      // a run may cross into the next line; its bytes count there
      carry = Math.max(0, got - size);
      if (!line) Object.assign(scan, { end: p, runs, lits, got, lost1: lost && got >= size });
      Object.assign(scan, { last: start, lost: lost && got >= size });
      if (line === MAX_LINES) rest = start;
      if (rest < 0)
        B.add(start, p - start, 'dat', t(`Scan line ${line + 1}`, `Tarama satırı ${line + 1}`), rle ? t(`${p - start} byte → ${size} byte · ${runs} runs, ${lits} literal`, `${p - start} byte → ${size} byte · ${runs} tekrar, ${lits} düz`) : t(`${p - start} byte, uncompressed`, `${p - start} byte, sıkıştırmasız`), desc);
      if (got < size) break;
      line++;
    }
    if (rest >= 0) B.add(rest, p - rest, 'dat', t('More scan lines', 'Diğer tarama satırları'), by(p - rest), t(`Only the first ${MAX_LINES} scan lines are mapped one by one.`, `Yalnızca ilk ${MAX_LINES} tarama satırı tek tek gösterilir.`));
  }
  // rows missing before the palette or the end of the file, or the last run without its value byte
  if (line < height || scan.lost) B.short(limit);
  // the palette marker follows the rows, but the file ends inside the 768 bytes after it
  else if (!vga && bpp === 8 && planes === 1 && p < limit && b[p] === 0x0c && limit - p < VGA) B.short(limit);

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
  if (b.length >= HDR) tour(b, B, { ...scan, p, line, height, width, size, vga, limit, rle });
}

interface Scan { end: number; runs: number; lits: number; got: number; last: number; lost: boolean; lost1: boolean; p: number; line: number; height: number; width: number; size: number; vga: boolean; limit: number; rle: boolean }

/** The read-order tour: the 128-byte header, the colours it points to, the scan lines from 0x80, then the 256-colour palette at the end. */
function tour(b: Uint8Array, B: Builder, s: Scan) {
  const { t } = B;
  const r = reader(b, true);
  const num = nums(t);
  const len = b.length;
  const { p, line, height: h, width: w, size, vga, limit, rle } = s;
  const [ver, enc, bpp, planes, bpl] = [b[1]!, b[2]!, b[3]!, b[65]!, r.u16(66)];
  const [x0, y0, x1, y1] = [r.u16(4), r.u16(6), r.u16(8), r.u16(10)];
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  const rgb = (o: number) => `${hex(o, 3)}, #${hex(o, 3).replaceAll(' ', '')}`;
  const depth = bpp * planes;

  B.step(0, 1, t('Read the 128-byte header from the start. ', '128 byte’lık başlığı baştan oku. ') + (b[0] === 0x0a
    ? t('The first byte, 0x0A, is the ZSoft manufacturer mark that every PCX file starts with.', 'İlk byte, 0x0A, her PCX dosyasının başında bulunan ZSoft üretici işaretidir.')
    : t(`The first byte is ${hx(b[0]!)}, not the 0x0A every PCX file starts with.`, `İlk byte ${hx(b[0]!)}; her PCX dosyasının başladığı 0x0A değil.`)));
  B.step(1, 1, t(`Version ${ver}, ${versionName(t, ver)}`, `Sürüm ${ver}, ${versionName(t, ver)}`) + (ver === 5
    ? t(': the version that may end in a 256-colour palette.', ': sonunda 256 renkli bir palet bulunabilen sürüm.')
    : '.'));
  B.step(2, 1, enc === 1 ? t('Encoding 1: every scan line is run-length encoded.', 'Kodlama 1: her tarama satırı run-length ile kodlanmıştır.')
    : t(`Encoding ${enc}: ZSoft defines only 1 (RLE), so this walk reads the scan lines as plain bytes.`, `Kodlama ${enc}: ZSoft yalnızca 1’i (RLE) tanımlar; bu okuma tarama satırlarını düz byte olarak okur.`));
  B.step(3, 1, t(`${bpp} bit${bpp === 1 ? '' : 's'} per pixel in each colour plane.`, `Her renk düzleminde piksel başına ${bpp} bit.`));
  B.step(4, 8, t(`The window is Xmin ${x0}, Ymin ${y0}, Xmax ${x1}, Ymax ${y1}, edges included: `, `Pencere Xmin ${x0}, Ymin ${y0}, Xmax ${x1}, Ymax ${y1}; kenarlar dahil: `) + (w > 0 && h > 0
    ? t(`width ${x1} − ${x0} + 1 = ${num(w)}, height ${y1} − ${y0} + 1 = ${num(h)}.`, `genişlik ${x1} − ${x0} + 1 = ${num(w)}, yükseklik ${y1} − ${y0} + 1 = ${num(h)}.`)
    : t(`${w > 0 ? 'Ymax' : 'Xmax'} is below ${w > 0 ? 'Ymin' : 'Xmin'}, so the image has no pixels.`, `${w > 0 ? 'Ymax' : 'Xmax'}, ${w > 0 ? 'Ymin' : 'Xmin'} değerinin altında; görüntüde piksel yok.`)));
  B.step(65, 1, t(`${planes} colour plane${planes === 1 ? '' : 's'} of ${bpp} bit${bpp === 1 ? '' : 's'}: `, `${bpp} bitlik ${planes} renk düzlemi: `) + (!planes
    ? t('with no planes there is no image data.', 'düzlem olmadan görüntü verisi yoktur.')
    : !bpp ? t('0 bits per pixel: the pixels carry no value.', 'piksel başına 0 bit: pikseller değer taşımaz.')
    : depth === 1 ? t('a two-colour image.', 'iki renkli bir görüntü.')
    : depth <= 4 ? t(`${depth} bits per pixel${planes > 1 ? `, ${bpp === 1 ? 'one' : bpp} from each plane` : ''}, an index into ${2 ** depth} colours of the header palette.`, `piksel başına ${depth} bit${planes > 1 ? `, her düzlemden ${bpp === 1 ? 'biri' : bpp}` : ''}; başlık paletinin ${2 ** depth} rengi içinde bir indeks.`)
    : bpp === 8 && planes === 1 ? t('each pixel is one byte, an index into a 256-colour palette.', 'her piksel bir byte, 256 renkli bir paletteki indeks.')
    : bpp === 8 && (planes === 3 || planes === 4) ? t(`each line stores the red bytes of the row, then the green, then the blue${planes === 4 ? ', then a fourth plane' : ''}: the pixels carry their colours, with no palette.`, `her satır önce satırın kırmızı byte’larını, sonra yeşilleri, sonra mavileri saklar${planes === 4 ? ', ardından dördüncü bir düzlem' : ''}: pikseller rengini kendisi taşır, palet yoktur.`)
    : t(`${num(depth)} bits per pixel in all; this walk does not say how they map to colours.`, `toplam piksel başına ${num(depth)} bit; bu okuma bunların renklere nasıl eşlendiğini söylemez.`)));
  const need = Math.ceil((Math.max(0, w) * bpp) / 8);
  B.step(66, 2, t(`Bytes per line ${num(bpl)}: one decoded scan line is ${planes} plane${planes === 1 ? '' : 's'} × ${num(bpl)} = ${bytes(t, size)}.`, `Satır başına byte ${num(bpl)}: çözülmüş bir tarama satırı ${planes} düzlem × ${num(bpl)} = ${bytes(t, size)} tutar.`)
    + (w <= 0 ? '' : t(` A plane needs ceil(${num(w)} × ${bpp} / 8) = ${num(need)}`, ` Bir düzlem için ceil(${num(w)} × ${bpp} / 8) = ${num(need)} byte gerekir`)
      + (bpl === need ? t(', exactly that.', '; tam bu kadar.') : bpl > need ? t(`; the other ${num(bpl - need)} are padding.`, `; kalan ${num(bpl - need)} byte dolgudur.`) : t(`, more than it holds: the rows are cut.`, `; satır başına byte bundan az: satırlar kesik.`)))
    + (bpl & 1 ? t(' The specification asks for an even number.', ' Belirtim çift sayı ister.') : ''));

  if (depth && depth <= 4) {
    if (ver === 0 || ver === 3) B.step(16, 48, t(`Version ${ver} stores no palette information, so the 48 bytes at 0x10 are not this image’s colours: a reader uses the standard EGA palette instead.`, `Sürüm ${ver} palet bilgisi saklamaz; 0x10 konumundaki 48 byte bu görüntünün renkleri değildir: okuyucu onların yerine standart EGA paletini kullanır.`));
    else if (depth === 1) B.step(16, 6, t(`The 16-entry header palette at 0x10 holds 3 bytes per entry (red, green, blue); for a two-colour image the specification does not say whether it applies. Entries 0 and 1 are ${rgb(16)} and ${rgb(19)}.`, `0x10 konumundaki 16 girdilik başlık paleti girdi başına 3 byte (kırmızı, yeşil, mavi) tutar; belirtim iki renkli bir görüntüde bu paletin geçerli olup olmadığını söylemez. 0 ve 1. girdiler ${rgb(16)} ve ${rgb(19)}.`)
      + (hex(16, 3) === hex(19, 3) ? t(' They are the same colour, so they cannot tell the two pixel values apart.', ' İkisi aynı renk; iki piksel değerini birbirinden ayıramazlar.') : ''));
    else if (bpp === 2 && planes === 1) B.step(16, 4, t(`A 4-colour image of one plane may be a CGA image, but no header field says so. For a CGA image the specification reads these header bytes as CGA settings, not RGB entries. The top 4 bits of 0x10 give the background colour, ${b[16]! >> 4}; the top 3 bits of 0x13, ${b[19]! >> 5}, choose the foreground palette.`, `Tek düzlemli 4 renkli görüntü bir CGA görüntüsü olabilir, ama bunu söyleyen bir başlık alanı yoktur. CGA görüntüsünde belirtim bu başlık byte’larını RGB girdileri olarak değil, CGA ayarları olarak okur. 0x10’un üst 4 biti arka plan rengini verir: ${b[16]! >> 4}; 0x13’ün üst 3 biti, ${b[19]! >> 5}, ön plan paletini seçer.`));
    else B.step(16, 3, t(`The colours come from the 16-entry palette at 0x10, 3 bytes each (red, green, blue), of which this image uses ${2 ** depth}. Entry 0 is ${rgb(16)}.`, `Renkler 0x10 konumundaki 16 girdilik paletten gelir; her girdi 3 byte (kırmızı, yeşil, mavi); bu görüntü bunların ${2 ** depth} tanesini kullanır. 0. girdi ${rgb(16)}.`));
  }

  if (!size || h <= 0) return;
  if (HDR >= limit) return B.step(0, HDR, t(`The scan lines should start at 0x80, but ${vga ? 'the 256-colour palette starts there' : 'the file ends there'}: there are none to read.`, `Tarama satırları 0x80 konumunda başlamalıydı, ama ${vga ? '256 renkli palet orada başlıyor' : 'dosya orada bitiyor'}: okunacak satır yok.`));

  const c = b[HDR]!;
  const run = rle && c >= 0xc0;
  const first = run ? (c & 0x3f && HDR + 1 < limit ? b[HDR + 1] : undefined) : b[HDR];
  if (rle) B.step(HDR, run ? 2 : 1, t(`Decode the first scan line, the top row, from 0x80. Its first byte, ${H2[c]}, `, `İlk tarama satırını, en üst satırı, 0x80 konumundan çöz. İlk byte’ı, ${H2[c]}, `) + (!run
    ? t('is below 0xC0: one literal byte, itself.', '0xC0’ın altında: kendisi olan tek bir düz byte.')
    : HDR + 1 < limit
      ? t(`has its top two bits set: a run of ${hx(c)} & 0x3F = ${c & 0x3f} copies of the next byte, ${H2[b[HDR + 1]!]}.`, `üst iki biti açık, yani bir tekrar: sonraki byte, ${H2[b[HDR + 1]!]}, ${hx(c)} & 0x3F = ${c & 0x3f} kez yazılır.`)
      : t(`has its top two bits set: a run of ${hx(c)} & 0x3F = ${c & 0x3f} copies of the next byte, but the data ends before that byte.`, `üst iki biti açık, yani bir tekrar: sonraki byte ${hx(c)} & 0x3F = ${c & 0x3f} kez yazılır, ama veri o byte’tan önce bitiyor.`)));
  const firstEnd = Math.max(s.end, HDR + 1);
  B.step(HDR, firstEnd - HDR, (rle
    ? t(`${s.runs} run${s.runs === 1 ? '' : 's'} and ${s.lits} literal${s.lits === 1 ? '' : 's'} in ${bytes(t, s.end - HDR)}`, `${bytes(t, s.end - HDR)} içindeki ${s.runs} tekrar ve ${s.lits} düz byte`)
    : t(`The first scan line, the top row, is stored as it is from 0x80`, `İlk tarama satırı, en üst satır, 0x80 konumundan olduğu gibi saklanır`))
    + (s.lost1
      ? t(` end inside a run: the data ends at ${hx(limit)} before the value byte of the last run, so the line is cut short.`, `, bir tekrarın içinde biter: veri son tekrarın değer byte’ından önce ${hx(limit)} konumunda bitiyor; satır yarıda kalır.`)
      : s.got >= size
      ? (rle ? t(` fill the line’s ${planes} × ${num(bpl)} = ${bytes(t, size)}`, `, satırın ${planes} × ${num(bpl)} = ${num(size)} byte’ını doldurur`) : t(`: ${planes} × ${num(bpl)} = ${bytes(t, size)}`, `: ${planes} × ${num(bpl)} = ${bytes(t, size)}`))
        + (planes > 1 ? t(', the planes one after another', '; düzlemler art arda gelir') : '') + t(`, up to ${hx(s.end)}.`, `; ${hx(s.end)} konumuna kadar.`)
        + (s.got > size ? t(` The last run gives ${bytes(t, s.got - size)} more than the line needs; this walk counts them in the next line.`, ` Son tekrar satırın gerektirdiğinden ${bytes(t, s.got - size)} fazla verir; bu okuma onları sonraki satıra sayar.`) : '')
      : t(`${rle ? ' give' : ', but there are'} only ${num(s.got)} of the line’s ${bytes(t, size)}: the data ends at ${hx(limit)}${vga ? ', where the 256-colour palette starts' : ''}, so the line is cut short.`, `${rle ? ', satırın' : ', ama satırın'} ${num(size)} byte’ından yalnızca ${num(s.got)} tanesi${rle ? 'ni verir' : ' var'}: veri ${hx(limit)} konumunda bitiyor${vga ? ', 256 renkli paletin başladığı yerde' : ''}; satır yarıda kalır.`)));

  const after = vga
    ? p === limit ? t(', right where the palette marker sits.', '; palet işaretçisi tam oradadır.') : t(`; the ${bytes(t, limit - p)} up to the palette marker at ${hx(limit)} ${limit - p === 1 ? 'is' : 'are'} not image data.`, `; ${hx(limit)} konumundaki palet işaretçisine kadarki ${bytes(t, limit - p)} görüntü verisi değil.`)
    : p === len ? t(', the end of the file.', '; dosyanın sonu da orası.') : t(`; the ${bytes(t, len - p)} after them ${len - p === 1 ? 'is' : 'are'} not image data.`, `; ardından gelen ${bytes(t, len - p)} görüntü verisi değil.`);
  const [go, goTr] = rle ? ['Decode', 'çöz'] : ['Read', 'oku'];
  const whole = line - (s.lost ? 1 : 0);
  if (whole >= h) {
    if (h > 1) B.step(s.last, Math.max(1, p - s.last), t(`${go} the other lines the same way, top to bottom. Line ${num(h)}, the bottom row, starts at ${hx(s.last)}; the ${num(h)} lines give ${num(h)} × ${num(size)} = ${bytes(t, h * size)} from ${bytes(t, p - HDR)} and end at ${hx(p)}`, `Diğer satırları aynı şekilde, yukarıdan aşağıya ${goTr}. ${num(h)}. satır, en alt satır, ${hx(s.last)} konumunda başlar; ${num(h)} satır ${bytes(t, p - HDR)} veriden ${num(h)} × ${num(size)} = ${bytes(t, h * size)} çıkarır ve ${hx(p)} konumunda biter`) + after);
    else B.step(HDR, firstEnd - HDR, t(`That is the only row; the image data ends at ${hx(p)}`, `Tek satır bu; görüntü verisi ${hx(p)} konumunda biter`) + after);
  } else if (whole || (line && !s.lost1)) B.step(Math.min(s.last, limit - 1), Math.max(1, p - s.last), t(`${go} the other lines the same way, top to bottom. The image needs ${num(h)}, but the data ends at ${hx(limit)}${vga ? ', where the 256-colour palette starts,' : ''} after ${num(whole)} whole line${whole === 1 ? '' : 's'}${s.lost ? `, before the value byte of the last run of line ${num(line)}` : ''}: the bottom of the image is missing.`, `Diğer satırları aynı şekilde, yukarıdan aşağıya ${goTr}. Görüntü ${num(h)} satır ister, ama veri ${num(whole)} tam satırdan sonra${s.lost ? `, ${num(line)}. satırın son tekrarının değer byte’ından önce` : ''} ${hx(limit)} konumunda bitiyor${vga ? ', 256 renkli paletin başladığı yerde' : ''}: görüntünün alt kısmı eksik.`));

  if (bpp !== 8 || planes !== 1) return;
  if (!vga) return B.step(len < HDR + VGA ? len - 1 : len - VGA, 1, len < HDR + VGA
    ? t(`The 256-colour palette would fill the last 769 bytes after the header, but the file is only ${bytes(t, len)}: there is no palette, so the file holds no colours for its indices.`, `256 renkli palet başlıktan sonraki son 769 byte’ı doldururdu, ama dosya yalnızca ${bytes(t, len)}: palet yok; dosyada indekslerin renkleri bulunmuyor.`)
    : t(`769 bytes before the end, at ${hx(len - VGA)}, is 0x${H2[b[len - VGA]!]}, not the 0x0C marker: there is no 256-colour palette, so the file holds no colours for its indices.`, `Sondan 769 byte önce, ${hx(len - VGA)} konumunda 0x${H2[b[len - VGA]!]} var, 0x0C işaretçisi değil: 256 renkli palet yok; dosyada indekslerin renkleri bulunmuyor.`));
  B.step(limit, 1, t(`Go to 769 bytes before the end, ${num(len)} − 769 = ${hx(limit)}: the byte there is 0x0C, the marker of the 256-colour palette.`, `Sondan 769 byte önceye git, ${num(len)} − 769 = ${hx(limit)}: oradaki byte 0x0C, 256 renkli paletin işaretçisi.`));
  const i = first ?? 0;
  const e = limit + 1 + i * 3;
  B.step(e, 3, t(`The 256 entries after it are 3 bytes each: red, green, blue. `, `Ardından gelen 256 girdi 3’er byte: kırmızı, yeşil, mavi. `) + (first === undefined
    ? t(`Entry 0, at ${hx(e)}, is ${rgb(e)}.`, `${hx(e)} konumundaki 0. girdi ${rgb(e)}.`)
    : t(`The top-left pixel, index ${i}, is entry ${i} at ${hx(limit + 1)} + ${i} × 3 = ${hx(e)}: ${rgb(e)}.`, `Sol üst piksel, indeks ${i}, ${hx(limit + 1)} + ${i} × 3 = ${hx(e)} konumundaki ${i}. girdidir: ${rgb(e)}.`)));
}
