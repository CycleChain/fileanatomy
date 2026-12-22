import { H2, at, by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import { BGR, RGB555, colourAt, pixelBytes } from '../core/raster';
import type { Masks, Raster } from '../core/raster';
import type { Builder, Spec } from '../core/model';

const compressions = (t: T): Record<number, string> => ({
  0: t('BI_RGB · uncompressed', 'BI_RGB · sıkıştırmasız'),
  1: 'BI_RLE8',
  2: 'BI_RLE4',
  3: t('BI_BITFIELDS · uncompressed with masks', 'BI_BITFIELDS · maskeli sıkıştırmasız'),
  4: 'BI_JPEG',
  5: 'BI_PNG',
  6: t('BI_ALPHABITFIELDS · masks with alpha', 'BI_ALPHABITFIELDS · alfalı maskeler'),
  11: 'BI_CMYK',
  12: 'BI_CMYKRLE8',
  13: 'BI_CMYKRLE4',
});
export const HEADERS: Record<number, string> = { 12: 'BITMAPCOREHEADER', 16: 'OS22XBITMAPHEADER', 40: 'BITMAPINFOHEADER', 52: 'BITMAPV2INFOHEADER', 56: 'BITMAPV3INFOHEADER', 64: 'OS22XBITMAPHEADER', 108: 'BITMAPV4HEADER', 124: 'BITMAPV5HEADER' };
const MAX_PALETTE = 256;

const i32 = (x: Int) => String(Number(x) | 0);
/** Four-letter codes like 'sRGB' are stored as a little-endian u32. */
const fourcc = (x: Int) => {
  const v = Number(x);
  return v ? String.fromCharCode((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255) : '0 · LCS_CALIBRATED_RGB';
};
// toLocaleString builds a formatter per call, which costs more than the rest of a tour
const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');
/** Numbers for tour sentences, with a true minus sign. */
export const nums = (t: T) => (x: number) => t(EN.format(x), TR.format(x)).replace('-', '−');
export const stride = (w: number, bpp: number) => Math.floor((w * bpp + 31) / 32) * 4;

export interface Dib {
  w: number;
  h: number;
  bpp: number;
  comp: number;
  sizeImage: number;
  /** First byte after the header, masks and colour table. */
  end: number;
  /** A negative height: rows are stored from the top. */
  top: boolean;
  /** Where the colour table starts, its entries and their size (3 bytes in the old core header, else 4). */
  pal?: { o: number; n: number; es: number };
}

/**
 * Maps a DIB header (BITMAPINFOHEADER and its relatives), the optional bit masks and the colour table at p.
 * In an ICO the height counts the XOR image and the AND mask together, so `ico` halves it.
 */
export function dib(b: Uint8Array, B: Builder, r: Reader, p: number, ico: boolean, lim = b.length): Dib {
  const { t } = B;
  const C = compressions(t);
  const hs = r.u32(p);
  const core = hs === 12;
  B.add(p, 4, 'len', t('Header size', 'Başlık boyutu'), hs + ' · ' + (HEADERS[hs] ?? t('unknown', 'bilinmiyor')), t(
    'Size of this header; it tells the version: 12 OS/2 core, 40 Windows 3.x, 108 V4 (colour space), 124 V5 (ICC profile).',
    'Bu başlığın boyutu; sürümü belirtir: 12 OS/2 core, 40 Windows 3.x, 108 V4 (renk uzayı), 124 V5 (ICC profili).',
  ));
  const heightDesc = ico
    ? t('Twice the icon height: the XOR (colour) image and the AND (transparency) mask are stacked.', 'Simge yüksekliğinin iki katı: XOR (renk) görüntüsü ile AND (saydamlık) maskesi üst üste durur.')
    : t('Positive: rows are stored bottom-up. Negative: top-down.', 'Pozitif: satırlar alttan üste saklanır. Negatif: üstten alta.');
  const spec: Spec = core
    ? [
        ['w', 2, 'hdr', t('Width', 'Genişlik'), (x) => x + ' px'],
        ['h', 2, 'hdr', t('Height', 'Yükseklik'), (x) => x + ' px', heightDesc],
        ['planes', 2, 'hdr', t('Colour planes', 'Renk düzlemi'), String, t('Always 1.', 'Her zaman 1.')],
        ['bpp', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), String],
      ]
    : [
        ['w', 4, 'hdr', t('Width', 'Genişlik'), (x) => i32(x) + ' px'],
        ['h', 4, 'hdr', t('Height', 'Yükseklik'), (x) => i32(x) + ' px' + ((Number(x) | 0) < 0 ? t(' · top-down', ' · üstten alta') : ''), heightDesc],
        ['planes', 2, 'hdr', t('Colour planes', 'Renk düzlemi'), String, t('Always 1.', 'Her zaman 1.')],
        ['bpp', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), String, t('1, 4 and 8 use the colour table; 16, 24 and 32 store colours directly.', '1, 4 ve 8 renk tablosunu kullanır; 16, 24 ve 32 rengi doğrudan saklar.')],
        ['comp', 4, 'hdr', t('Compression', 'Sıkıştırma'), (x) => x + ' · ' + (C[Number(x)] ?? t('unknown', 'bilinmiyor'))],
        ['si', 4, 'len', t('Image size', 'Görüntü boyutu'), by, t('Size of the pixel data; may be 0 for uncompressed images.', 'Piksel verisinin boyutu; sıkıştırmasız görüntülerde 0 olabilir.')],
        ['xr', 4, 'hdr', t('Horizontal resolution', 'Yatay çözünürlük'), (x) => i32(x) + t(' px/m', ' px/m') + ' · ' + Math.round((Number(x) | 0) * 0.0254) + ' DPI'],
        ['yr', 4, 'hdr', t('Vertical resolution', 'Dikey çözünürlük'), (x) => i32(x) + t(' px/m', ' px/m') + ' · ' + Math.round((Number(x) | 0) * 0.0254) + ' DPI'],
        ['cu', 4, 'len', t('Colours used', 'Kullanılan renk'), String, t('Entries in the colour table; 0 means the maximum for the bit depth.', 'Renk tablosundaki kayıt sayısı; 0, bit derinliğinin izin verdiği en yüksek sayı demektir.')],
        ['ci', 4, 'len', t('Important colours', 'Önemli renkler'), String, t('0 means all colours are important.', '0 tüm renklerin önemli olduğu anlamına gelir.')],
      ];
  const MASKS: Spec = [
    ['rm', 4, 'hdr', t('Red mask', 'Kırmızı maskesi'), hx, t('Bits of each pixel that hold red.', 'Her pikselde kırmızıyı taşıyan bitler.')],
    ['gm', 4, 'hdr', t('Green mask', 'Yeşil maskesi'), hx],
    ['bm', 4, 'hdr', t('Blue mask', 'Mavi maskesi'), hx],
    ['am', 4, 'hdr', t('Alpha mask', 'Alfa maskesi'), hx],
  ];
  if (!core && [52, 56, 108, 124].includes(hs)) {
    spec.push(...MASKS);
    if (hs >= 108)
      spec.push(
        ['cs', 4, 'hdr', t('Colour space', 'Renk uzayı'), fourcc, t('sRGB, “Win ” (system default), LINK/MBED (ICC profile file or embedded) or calibrated RGB.', 'sRGB, “Win ” (sistem varsayılanı), LINK/MBED (ICC profil dosyası ya da gömülü) veya kalibre RGB.')],
        ['ep', 36, 'hdr', t('Colour endpoints', 'Renk uç noktaları'), () => t('CIEXYZ × 3', 'CIEXYZ × 3'), t('Red, green and blue endpoints as CIEXYZ (2.30 fixed point); used with calibrated RGB.', 'Kırmızı, yeşil ve mavi uç noktaları CIEXYZ olarak (2.30 sabit noktalı); kalibre RGB’de kullanılır.')],
        ['gr', 4, 'hdr', t('Red gamma', 'Kırmızı gama'), hx, t('16.16 fixed point.', '16.16 sabit noktalı.')],
        ['gg', 4, 'hdr', t('Green gamma', 'Yeşil gama'), hx],
        ['gb', 4, 'hdr', t('Blue gamma', 'Mavi gama'), hx],
      );
    if (hs >= 124)
      spec.push(
        ['in', 4, 'hdr', t('Rendering intent', 'Görüntüleme amacı'), (x) => x + ' · ' + ({ 1: 'LCS_GM_BUSINESS', 2: 'LCS_GM_GRAPHICS', 4: 'LCS_GM_IMAGES', 8: 'LCS_GM_ABS_COLORIMETRIC' }[Number(x)] ?? t('unknown', 'bilinmiyor'))],
        ['po', 4, 'len', t('Profile offset', 'Profil ofseti'), hx, t('Offset of the ICC profile from the start of this header.', 'ICC profilinin bu başlığın başından ofseti.')],
        ['ps', 4, 'len', t('Profile size', 'Profil boyutu'), by],
        ['res', 4, 'hdr', t('Reserved', 'Ayrılmış'), String],
      );
  }
  // shortcut: header bytes past the known fields (OS/2 2.x, future versions) are one field, name them if such files show up
  let room = hs - 4;
  const fit: Spec = [];
  for (const s of spec) {
    if (s[1] > room) break;
    fit.push(s);
    room -= s[1];
  }
  const v = seq(r, B, p + 4, fit);
  const hEnd = p + Math.max(hs, 4);
  if (v._end < hEnd && v._end < b.length)
    B.add(v._end, Math.min(hEnd, b.length) - v._end, 'dat', t('Extra header fields', 'Ek başlık alanları'), by(hEnd - v._end), t('Header bytes beyond the fields this site knows (e.g. OS/2 2.x halftoning).', 'Bu sitenin tanıdığı alanların ötesindeki başlık byte’ları (ör. OS/2 2.x yarım ton).'));
  // a negative width is invalid; 0 keeps the row maths from going negative
  const w = Math.max(0, core ? Number(v.w ?? 0) : Number(v.w ?? 0) | 0);
  let h = Math.abs(core ? Number(v.h ?? 0) : Number(v.h ?? 0) | 0);
  if (ico) h = Math.floor(h / 2);
  const bpp = Number(v.bpp ?? 0);
  const comp = Number(v.comp ?? 0);
  let q = hEnd;
  if (hs === 40 && (comp === 3 || comp === 6)) q = seq(r, B, q, MASKS.slice(0, comp === 6 ? 4 : 3))._end;

  const used = Number(v.cu ?? 0);
  // bpp 0 means the JPEG/PNG stream carries its own colours, so there is no table
  const n = Math.min(used || (bpp >= 1 && bpp <= 8 ? 2 ** bpp : 0), 2 ** 24);
  const es = core ? 3 : 4;
  const pal = n && q < lim ? { o: q, n: Math.min(n, Math.floor((lim - q) / es)), es } : undefined;
  if (n && q < lim) {
    const size = Math.min(n * es, lim - q);
    if (n <= MAX_PALETTE) {
      for (let i = 0; i < n && q + es <= lim; i++) {
        const c = '#' + [b[q + 2]!, b[q + 1]!, b[q]!].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('');
        q = B.add(q, es, 'dat', t(`Colour ${i}`, `Renk ${i}`), c, i ? '' : t('Colour table entry stored as blue, green, red' + (core ? '.' : ', reserved.'), 'Renk tablosu kaydı; mavi, yeşil, kırmızı' + (core ? ' sırasıyla.' : ', ayrılmış sırasıyla.')));
      }
    } else q = B.add(q, size, 'dat', t('Colour table', 'Renk tablosu'), n + t(' entries', ' kayıt'), t('Palette entries stored as blue, green, red, reserved.', 'Palet kayıtları; mavi, yeşil, kırmızı, ayrılmış sırasıyla.'));
  }
  return { w, h, bpp, comp, sizeImage: Number(v.si ?? 0), end: q, top: !core && (Number(v.h ?? 0) | 0) < 0, ...(pal ? { pal } : {}) };
}

export function bmp(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  B.group(t('File header', 'Dosya başlığı'));
  const f = seq(r, B, 0, [
    ['sig', 2, 'sig', t('Signature', 'İmza'), () => 'BM', t('“BM” marks a Windows or OS/2 bitmap. BA, CI, CP, IC and PT mark OS/2 bitmap arrays, icons and pointers.', '“BM” bir Windows ya da OS/2 bit eşlemini belirtir. BA, CI, CP, IC ve PT ise OS/2 bit eşlem dizilerini, simgelerini ve imleçlerini belirtir.')],
    ['size', 4, 'len', t('File size', 'Dosya boyutu'), (x) => by(x) + (Number(x) === b.length ? '' : t(' · differs from actual', ' · gerçek boyuttan farklı')), t('Size of the whole file in bytes.', 'Tüm dosyanın byte cinsinden boyutu.')],
    ['r1', 2, 'hdr', t('Reserved 1', 'Ayrılmış 1'), String, t('Application specific; usually 0.', 'Uygulamaya özel; genelde 0.')],
    ['r2', 2, 'hdr', t('Reserved 2', 'Ayrılmış 2'), String],
    ['off', 4, 'len', t('Pixel data offset', 'Piksel verisi ofseti'), hx, t('Where the pixel array starts, from the start of the file.', 'Piksel dizisinin dosya başından itibaren başladığı yer.')],
  ]);
  // the header states the whole file size, so a shorter file was cut
  if (Number(f.size ?? 0) > b.length) B.short(b.length);
  if (b.length < 18) return tour(b, B);
  B.group(t('DIB header', 'DIB başlığı'));
  const off = Number(f.off ?? 0);
  // a colour table that claims more entries than fit before the pixel data stops there
  const d = dib(b, B, r, 14, false, off > 18 && off <= b.length ? off : b.length);

  const hs = r.u32(14);
  if (hs === 124 && 14 + 124 <= b.length) {
    const po = 14 + r.u32(14 + 112);
    const ps = r.u32(14 + 116);
    const cs = r.u32(14 + 56);
    // only an embedded profile (MBED) holds bytes; LINK holds a file name
    if (ps && po >= d.end && po < b.length && (cs === 0x4d424544 || cs === 0x4c494e4b)) {
      B.group(t('Colour profile', 'Renk profili'));
      if (cs === 0x4c494e4b) B.add(po, ps, 'str', t('Profile file name', 'Profil dosya adı'), r.str(po, Math.min(ps, 160)));
      else B.add(po, ps, 'dat', t('ICC profile', 'ICC profili'), by(ps), t('Embedded ICC colour profile.', 'Gömülü ICC renk profili.'));
    }
  }

  const row = stride(d.w, d.bpp);
  // BI_RGB and BI_(ALPHA)BITFIELDS hold plain pixels; their masks sit right after the 40-byte header in every version
  const fields = d.comp === 3 || d.comp === 6;
  const masks: Masks | null = fields
    ? (b.length >= 70 ? [r.u32(54), r.u32(58), r.u32(62), (d.comp === 6 && hs !== 52) || hs >= 56 ? r.u32(66) : 0] : null)
    : d.bpp === 16 ? RGB555 : d.bpp >= 24 ? BGR : null;
  const ras: Raster | null = off >= d.end && off < b.length && (d.comp === 0 || (fields && (d.bpp === 16 || d.bpp === 32))) && [1, 2, 4, 8, 16, 24, 32].includes(d.bpp) && (d.bpp > 8 ? masks : d.pal)
    ? { w: d.w, h: d.h, o: off, stride: row, bpp: d.bpp, top: d.top, ...(d.bpp > 8 ? { enc: 'masks', m: masks! } : { enc: 'pal', pal: { ...d.pal!, m: BGR } }) }
    : null;
  tour(b, B, d, ras);

  if (off >= d.end && off < b.length) {
    B.group(t('Pixel data', 'Piksel verisi'));
    const raw = [0, 3, 6, 11].includes(d.comp);
    if (ras) B.raster?.(ras);
    const size = raw ? row * d.h : d.sizeImage || b.length - off;
    B.add(off, size, 'dat', t('Pixel array', 'Piksel dizisi'), by(size) + (raw ? ' · ' + d.h + t(' rows × ', ' satır × ') + by(row) : ''), raw
      ? t('Rows padded to a multiple of 4 bytes, each pixel stored as B, G, R (or a palette index).', 'Satırlar 4 byte’ın katına doldurulur; her piksel B, G, R (ya da palet indeksi) olarak saklanır.')
      : t('Compressed pixel data (RLE, JPEG or PNG stream).', 'Sıkıştırılmış piksel verisi (RLE, JPEG ya da PNG akışı).'));
    if (off + size < b.length) {
      B.group(t('Trailing data', 'Artık veri'));
      B.add(off + size, b.length - off - size, 'dat', t('After pixel data', 'Piksel verisinden sonra'), by(b.length - off - size), t('Bytes past the pixel array; ignored by readers.', 'Piksel dizisinden sonraki byte’lar; okuyucular yok sayar.'));
      B.trailing?.();
    }
  }
}

/** The read-order tour: the file header, the DIB header, masks and colour table, then the rows from the pixel offset. */
function tour(b: Uint8Array, B: Builder, d?: Dib, ras?: Raster | null) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = nums(t);
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  // a channel whose mask is 0 reads as -1, which the canvas draws as 0
  const rgb = (c: number[]) => '#' + c.slice(0, 3).map((x) => H2[Math.max(0, x)]).join('');
  B.step(0, 2, t(
    'Check the first 2 bytes: “BM” marks a Windows bitmap. They open the 14-byte file header: the file size, two reserved words and where the pixels start.',
    'İlk 2 byte’ı denetle: “BM” bir Windows bit eşlemini belirtir. 14 byte’lık dosya başlığını açarlar: dosya boyutu, iki ayrılmış alan ve piksellerin başladığı yer.',
  ));
  if (!d) return B.step(0, len, t(`The file is only ${size(t, len)} long; the file header and the size of the DIB header need 18, so there is nothing more to read.`, `Dosya yalnızca ${size(t, len)}; dosya başlığı ve DIB başlığının boyutu için 18 byte gerekir, okunacak başka bir şey yok.`));

  const fs = r.u32(2);
  B.step(2, 4, fs === len
    ? t(`The file size at 0x2 is ${num(fs)} bytes, the real length of the file.`, `0x2 konumundaki dosya boyutu ${num(fs)} byte; dosyanın gerçek uzunluğu da bu.`)
    : !fs ? t('The file size at 0x2 is 0: the writer left it unset, so go by the other headers.', '0x2 konumundaki dosya boyutu 0: yazan program bunu doldurmamış; diğer başlıklara bak.')
    : fs > len ? t(`The file size at 0x2 says ${num(fs)} bytes, but the file has ${num(len)}: it is ${size(t, fs - len)} shorter than the header says, cut short or wrongly sized.`, `0x2 konumundaki dosya boyutu ${num(fs)} byte diyor, ama dosya ${num(len)} byte: başlığın söylediğinden ${size(t, fs - len)} kısa; ya yarıda kesilmiş ya da boyut yanlış.`)
    : t(`The file size at 0x2 says ${num(fs)} bytes, but the file has ${num(len)}: the last ${size(t, len - fs)} lie outside what the header counts.`, `0x2 konumundaki dosya boyutu ${num(fs)} byte diyor, ama dosya ${num(len)} byte: son ${size(t, len - fs)} başlığın saydığı alanın dışında.`));

  const off = r.u32(10);
  B.step(10, 4, t(`The pixel data offset at 0xA is ${hx(off)}. After the headers a reader seeks there for the first row; it does not assume the pixels follow on.`, `0xA konumundaki piksel verisi ofseti ${hx(off)}. Okuyucu başlıklardan sonra ilk satır için oraya atlar; piksellerin hemen ardından geldiğini varsaymaz.`)
    + (off >= len ? t(` That is past the end of the file at ${hx(len)}.`, ` Bu, ${hx(len)} konumunda biten dosyanın dışında.`) : ''));

  const hs = r.u32(14);
  const name = HEADERS[hs];
  const core = hs === 12;
  const what: Record<number, [string, string]> = {
    12: ['the OS/2 1.x core header, with 16-bit width and height and no compression field', '16 bitlik genişlik ve yükseklikli, sıkıştırma alanı olmayan OS/2 1.x çekirdek başlığı'],
    16: ['a short OS/2 2.x header', 'kısa bir OS/2 2.x başlığı'],
    40: ['the Windows 3.x version', 'Windows 3.x sürümü'],
    52: ['the 40-byte fields plus red, green and blue masks', '40 byte’lık alanlar ile kırmızı, yeşil ve mavi maskeleri'],
    56: ['the 40-byte fields plus red, green, blue and alpha masks', '40 byte’lık alanlar ile kırmızı, yeşil, mavi ve alfa maskeleri'],
    64: ['the OS/2 2.x header', 'OS/2 2.x başlığı'],
    108: ['version 4, which adds masks and a colour space', 'maskeleri ve renk uzayını ekleyen 4. sürüm'],
    124: ['version 5, which adds an ICC profile to version 4', '4. sürüme ICC profili ekleyen 5. sürüm'],
  };
  const head = t(`The DIB header at 0xE starts with its own size, ${num(hs)}`, `0xE konumundaki DIB başlığı kendi boyutuyla başlar: ${num(hs)}`);
  if (!name) return B.step(14, 4, head + t(', which no version uses (12, 16, 40, 52, 56, 64, 108 or 124), so this walk cannot tell its fields and stops here.', '; bunu hiçbir sürüm kullanmaz (12, 16, 40, 52, 56, 64, 108 ya da 124), bu yüzden bu okuma alanlarını bilemez ve burada durur.'));
  const need = 14 + (core ? 12 : Math.min(hs, 40));
  B.step(14, 4, head + t(`: ${name}, ${what[hs]![0]}. The size is how a reader tells the versions apart.`, `; bu ${name}, yani ${what[hs]![1]}. Okuyucu sürümleri bu boyuttan ayırt eder.`)
    + (len < need ? t(` The file ends at ${hx(len)}, before the fields up to ${hx(need)}: there is nothing more to read.`, ` Dosya ${hx(len)} konumunda, ${hx(need)} konumuna kadar süren alanlardan önce bitiyor: okunacak başka bir şey yok.`) : ''));
  if (len < need) return;

  const hRaw = core ? r.u16(20) : r.u32(22) | 0;
  const wRaw = core ? r.u16(18) : r.u32(18) | 0;
  const { w, h, bpp, comp } = d;
  B.step(18, core ? 4 : 8, t(`Width ${num(wRaw)}, height ${num(hRaw)}. `, `Genişlik ${num(wRaw)}, yükseklik ${num(hRaw)}. `) + (!w || !h
    ? t('The image has no pixels to read.', 'Görüntüde okunacak piksel yok.')
    : d.top ? t(`The height is negative, so the rows are stored top-down: the first row in the file is the top row of the image, which has ${num(h)} rows.`, `Yükseklik negatif; satırlar üstten alta saklanır: dosyadaki ilk satır, ${num(h)} satırlık görüntünün en üst satırıdır.`)
    : t('A positive height means the rows are stored bottom-up: the first row in the file is the bottom row of the image.', 'Pozitif yükseklik satırların alttan üste saklandığını gösterir: dosyadaki ilk satır görüntünün en alt satırıdır.')));

  const planes = r.u16(core ? 22 : 26);
  const indexed = bpp >= 1 && bpp <= 8;
  B.step(core ? 22 : 26, 4, t(`Planes ${planes}, ${bpp} bit${bpp === 1 ? '' : 's'} per pixel: `, `Düzlem ${planes}, piksel başına ${bpp} bit: `) + ([1, 2, 4, 8].includes(bpp)
    ? t(`each pixel is an index into a colour table of up to 2^${bpp} = ${2 ** bpp} colours.`, `her piksel en çok 2^${bpp} = ${2 ** bpp} renklik bir renk tablosunda indekstir.`)
    : [16, 24, 32].includes(bpp) ? t('each pixel holds its colour directly.', 'her piksel rengini doğrudan taşır.')
    : !bpp ? t('0 leaves the depth to the JPEG or PNG stream the bitmap holds.', '0, derinliği bit eşlemin taşıdığı JPEG ya da PNG akışına bırakır.')
    : t('not a depth BMP defines (1, 4, 8, 16, 24 or 32).', 'BMP’nin tanımladığı bir derinlik değil (1, 4, 8, 16, 24 ya da 32).'))
    + (planes === 1 ? '' : t(' Planes must be 1.', ' Düzlem sayısı 1 olmalı.')));

  const row = stride(w, bpp);
  // OS/2 2.x numbers its own kinds: 3 is Huffman 1D and 4 is RLE24
  const os2 = hs === 64 && (comp === 3 || comp === 4);
  const fields = !os2 && (comp === 3 || comp === 6);
  const rle = comp === 1 || comp === 2;
  const si = d.sizeImage;
  if (!core && hs >= 20) {
    const C = compressions(t);
    const c = t(`Compression ${comp} (${os2 ? (comp === 3 ? 'OS/2 Huffman 1D' : 'OS/2 RLE24') : C[comp] ?? 'unknown'})`, `Sıkıştırma ${comp} (${os2 ? (comp === 3 ? 'OS/2 Huffman 1D' : 'OS/2 RLE24') : C[comp] ?? 'bilinmiyor'})`);
    const sized = hs >= 24;
    B.step(30, sized ? 8 : 4, c + (comp === 0 || fields
      ? t(': rows of plain pixels', ': düz piksel satırları') + (fields ? t(', with bit masks saying where each colour sits in a pixel.', '; bit maskeleri her rengin pikselde nerede durduğunu söyler.') : '.')
        + (!sized ? '' : !si ? t(' The image size is 0, which uncompressed pixels allow.', ' Görüntü boyutu 0; sıkıştırmasız piksellerde buna izin verilir.')
        : si === row * h ? t(` The image size, ${num(si)} bytes, is what the rows need.`, ` Görüntü boyutu ${num(si)} byte; satırların gerektirdiği kadar.`)
        : t(` The image size says ${num(si)} bytes, but the rows need ${num(row)} × ${num(h)} = ${num(row * h)}.`, ` Görüntü boyutu ${num(si)} byte diyor, ama satırlar ${num(row)} × ${num(h)} = ${num(row * h)} byte gerektirir.`))
      : rle ? t(': the pixels are run-length pairs, not padded rows.', ': pikseller dolgulu satırlar değil, run-length çiftleridir.') + (!sized ? '' : si
        ? t(` The image size, ${num(si)} bytes, is the length of that compressed data.`, ` Görüntü boyutu (${num(si)} byte) bu sıkıştırılmış verinin uzunluğudur.`)
        : t(' The image size should give the length of that compressed data, but it is 0.', ' Görüntü boyutu bu sıkıştırılmış verinin uzunluğunu vermeli, ama 0.'))
      : !os2 && (comp === 4 || comp === 5) ? t(`: the pixel data is a ${comp === 4 ? 'JPEG' : 'PNG'} stream of ${size(t, si)}, which this walk does not decode.`, `: piksel verisi ${size(t, si)} tutan bir ${comp === 4 ? 'JPEG' : 'PNG'} akışıdır; bu okuma onu çözmez.`)
      : t(': this walk does not decode such pixels.', ': bu okuma böyle pikselleri çözmez.')));
  }

  if (fields) {
    const m = (comp === 6 && hs !== 52) || hs >= 56 ? 4 : 3; // a 52-byte header ends after the blue mask
    if (54 + m * 4 <= len) {
      const list = [t('red', 'kırmızı'), t('green', 'yeşil'), t('blue', 'mavi'), t('alpha', 'alfa')].slice(0, m).map((x, i) => `${x} ${hx(r.u32(54 + i * 4))}`).join(', ');
      B.step(54, m * 4, t(`Read the bit masks at 0x36, right after the first 40 header bytes: ${list}.`, `0x36 konumundaki bit maskelerini oku; başlığın ilk 40 byte’ının hemen ardındadırlar: ${list}.`));
    } else B.step(54, m * 4, t(`The bit masks should be at 0x36, but the file ends at ${hx(len)} before all ${m} are here.`, `Bit maskeleri 0x36 konumunda olmalıydı, ama dosya ${m} maskenin tamamından önce, ${hx(len)} konumunda bitiyor.`));
  }

  const q = 14 + hs + (hs === 40 && fields ? (comp === 6 ? 16 : 12) : 0);
  const used = !core && hs >= 36 ? r.u32(46) : 0;
  const n = Math.min(used || (indexed ? 2 ** bpp : 0), 2 ** 24);
  const es = core ? 3 : 4;
  const pe = q + n * es;
  if (n) {
    const count = core ? t(`The core header has no colour count, so a reader takes 2^${bpp} = ${n}`, `Çekirdek başlıkta renk sayısı yok; okuyucu 2^${bpp} = ${n} alır`)
      : used ? t(`Colours used is ${num(used)}`, `Kullanılan renk sayısı ${num(used)}`)
      : t(`Colours used is 0, which means the full 2^${bpp} = ${n}`, `Kullanılan renk sayısı 0; bu, tam 2^${bpp} = ${n} demektir`);
    B.step(q, n * es, count + t(`: the colour table at ${hx(q)} holds ${num(n)} entr${n === 1 ? 'y' : 'ies'} of ${es} bytes (blue, green, red${es === 4 ? ', reserved' : ''}) and ends at ${hx(q)} + ${num(n)} × ${es} = ${hx(pe)}.`, `: ${hx(q)} konumundaki renk tablosu ${es} byte’lık ${num(n)} kayıt tutar (mavi, yeşil, kırmızı${es === 4 ? ', ayrılmış' : ''}) ve ${hx(q)} + ${num(n)} × ${es} = ${hx(pe)} konumunda biter.`)
      + (!indexed ? t(` Pixels of ${bpp} bits hold their own colours, so a reader can skip it.`, ` ${bpp} bitlik pikseller kendi rengini taşır; okuyucu tabloyu atlayabilir.`)
      : q >= len ? t(` The file ends at ${hx(len)}, before it.`, ` Dosya ondan önce, ${hx(len)} konumunda bitiyor.`)
      : pe === off ? t(' The pixels start right there.', ' Pikseller tam orada başlar.')
      : pe < off ? t(` The pixels start ${size(t, off - pe)} later, at ${hx(off)}.`, ` Pikseller ${size(t, off - pe)} sonra, ${hx(off)} konumunda başlar.`)
      : t(` That runs past the pixel offset ${hx(off)}; only the ${num(Math.max(0, Math.floor((off - q) / es)))} entries before it count.`, ` Bu, ${hx(off)} piksel ofsetini aşıyor; yalnızca ondan önceki ${num(Math.max(0, Math.floor((off - q) / es)))} kayıt geçerli.`)));
  }

  // the pixels: stop with the reason when a reader could not go on
  if (off >= len) return B.step(10, 4, t(`The pixels should start at ${hx(off)}, but the file ends at ${hx(len)}: there are none to read.`, `Pikseller ${hx(off)} konumunda başlamalıydı, ama dosya ${hx(len)} konumunda bitiyor: okunacak piksel yok.`));
  if (off < d.end) return B.step(10, 4, t(`The pixel offset ${hx(off)} lies inside the headers and colour table, which end at ${hx(d.end)}: no reader can take pixels from there.`, `${hx(off)} piksel ofseti, ${hx(d.end)} konumunda biten başlıkların ve renk tablosunun içinde kalıyor: oradan piksel okunamaz.`));
  if (!w || !h) return;
  const corner = d.top ? t('top-left', 'sol üst') : t('bottom-left', 'sol alt');
  const Corner = corner[0]!.toUpperCase() + corner.slice(1);
  if (!os2 && (comp === 4 || comp === 5)) return B.step(off, si || len - off, t(`At ${hx(off)} the ${comp === 4 ? 'JPEG' : 'PNG'} stream starts, ${hex(off, 4)}; a reader hands it to that decoder.`, `${comp === 4 ? 'JPEG' : 'PNG'} akışı ${hx(off)} konumunda başlar (${hex(off, 4)}); okuyucu onu o çözücüye verir.`));
  if (rle) {
    const nib = comp === 2;
    if (bpp !== (nib ? 4 : 8)) return B.step(off, 2, t(`${nib ? 'RLE4' : 'RLE8'} needs ${nib ? 4 : 8} bits per pixel, not ${bpp}, so this walk stops.`, `${nib ? 'RLE4' : 'RLE8'} piksel başına ${bpp} değil ${nib ? 4 : 8} bit gerektirir; bu okuma burada durur.`));
    if (off + 2 > len) return B.step(off, 2, t(`The file ends at ${hx(len)}, before the first pair at ${hx(off)}.`, `Dosya ${hx(len)} konumunda, ${hx(off)} konumundaki ilk çiftten önce bitiyor.`));
    const c = b[off]!;
    const v = b[off + 1]!;
    const colour = (i: number) => (d.pal && i < d.pal.n && d.pal.o + (i + 1) * d.pal.es <= len ? ` (#${H2[b[d.pal.o + i * d.pal.es + 2]!]}${H2[b[d.pal.o + i * d.pal.es + 1]!]}${H2[b[d.pal.o + i * d.pal.es]!]})` : t(' (no colour table entry)', ' (renk tablosunda kaydı yok)'));
    const lead = t(`Read the first pair at ${hx(off)}, ${hex(off, 2)}: `, `${hx(off)} konumundaki ilk çifti oku, ${hex(off, 2)}: `);
    const absN = c === 0 && v >= 3 ? (nib ? Math.ceil(v / 2) : v) : 0;
    B.step(off, c === 0 && v === 2 ? 4 : 2 + absN + (absN & 1), lead + (c
      ? nib ? t(`a run of ${c} pixel${c === 1 ? '' : 's'} alternating index ${v >> 4}${colour(v >> 4)} and index ${v & 15}${colour(v & 15)}`, `${c} piksellik bir dizi; sırayla ${v >> 4}${colour(v >> 4)} ve ${v & 15}${colour(v & 15)} indeksleri`)
        : t(`a run of ${c} pixel${c === 1 ? '' : 's'} of index ${v}${colour(v)}`, `${v} indeksinden${colour(v)} ${c} piksellik bir dizi`)
      : v === 0 ? t('an escape that ends the line', 'satırı bitiren bir kaçış')
      : v === 1 ? t('an escape that ends the bitmap', 'bit eşlemini bitiren bir kaçış')
      : v === 2 ? t(`a delta escape: move ${b[off + 2] ?? 0} pixel${b[off + 2] === 1 ? '' : 's'} right and ${b[off + 3] ?? 0} row${b[off + 3] === 1 ? '' : 's'} on`, `bir kaydırma kaçışı: ${b[off + 2] ?? 0} piksel sağa ve ${b[off + 3] ?? 0} satır ileri git`)
      : t(`absolute mode: the next ${v} pixels are stored as they are in ${size(t, absN)}, padded to an even length`, `mutlak kip: sonraki ${v} piksel olduğu gibi ${size(t, absN)} içinde saklanır, çift uzunluğa doldurulur`))
      + (c || v >= 3 ? t(`, starting at the ${corner} pixel.`, `; ${corner} pikselden başlar.`) : '.'));
    const end = si && off + si <= len ? off + si : len;
    // writers may pad the data to a multiple of 4 after the end marker
    const pad = end - 4 >= off && at(b, end - 4, '\0\x01\0\0') ? 2 : 0;
    if (end - 2 > off) B.step(end - 2 - pad, 2 + pad, t(`The compressed data ends at ${si && off + si <= len ? `${hx(off)} + ${num(si)} = ${hx(end)}` : `the end of the file, ${hx(end)}`}. `, `Sıkıştırılmış veri ${si && off + si <= len ? `${hx(off)} + ${num(si)} = ${hx(end)}` : `dosyanın sonunda, ${hx(end)}`} konumunda biter. `)
      + (pad ? t('It ends with 00 01, the escape that ends the bitmap, and 2 bytes of padding follow it.', 'Sonunda bit eşlemini bitiren kaçış, 00 01, ve ardından 2 byte dolgu var.')
        : b[end - 2] === 0 && b[end - 1] === 1
        ? t('Its last two bytes are 00 01, the escape that ends the bitmap.', 'Son iki byte’ı 00 01: bit eşlemini bitiren kaçış.')
        : t(`Its last two bytes are ${hex(end - 2, 2)}, not the 00 01 that ends the bitmap: the data is cut short or ends without it.`, `Son iki byte’ı ${hex(end - 2, 2)}; bit eşlemini bitiren 00 01 değil: veri ya kesilmiş ya da onsuz bitiyor.`)));
    return;
  }
  // only BI_RGB, the bit-field kinds and CMYK store plain rows
  if (!row || os2 || ![0, 3, 6, 11].includes(comp)) return;
  const bytes = Math.ceil((bpp * w) / 8);
  B.step(off, row, t(`Each row takes floor((${bpp} × ${num(w)} + 31) / 32) × 4 = ${num(row)} bytes: ${num(bytes)} of pixels`, `Her satır floor((${bpp} × ${num(w)} + 31) / 32) × 4 = ${num(row)} byte tutar: ${num(bytes)} byte piksel`)
    + (row > bytes ? t(` and ${num(row - bytes)} of padding up to a multiple of 4.`, ` ve 4’ün katına tamamlayan ${num(row - bytes)} byte dolgu.`) : t(', a multiple of 4 already.', '; bu zaten 4’ün katı.'))
    + t(` The first row in the file, at ${hx(off)}, is the ${d.top ? 'top' : 'bottom'} row of the image.`, ` ${hx(off)} konumundaki ilk satır görüntünün en ${d.top ? 'üst' : 'alt'} satırıdır.`)
    + (off + row > len ? t(` The file ends ${size(t, len - off)} into it.`, ` Dosya bu satırın ${size(t, len - off)} içinde bitiyor.`) : '')
    + (ras ? '' : t(' This walk does not decode these pixels.', ' Bu okuma bu pikselleri çözmez.')));

  if (ras) {
    const y = ras.top ? 0 : ras.h - 1;
    const p = pixelBytes(ras, 0, y);
    const c = colourAt(b, ras, 0, y);
    if (p.o + p.n > len) return;
    const px = hex(p.o, p.n);
    if (ras.enc === 'pal') {
      const i = bpp < 8 ? b[p.o]! >> (8 - bpp) : b[p.o]!;
      const pal = ras.pal!;
      const e = pal.o + i * pal.es;
      const first = bpp < 8 ? t(`The ${corner} pixel is the top ${bpp} bit${bpp > 1 ? 's' : ''} of byte ${px}: index ${i}.`, `${Corner} piksel, ${px} byte’ının en üstteki ${bpp} bitidir: indeks ${i}.`)
        : t(`The ${corner} pixel, byte ${px}, is index ${i}.`, `${Corner} piksel, ${px} byte’ı, indeks ${i}.`);
      B.step(p.o, 1, first + (c ? '' : t(` The table has only ${num(pal.n)} entries, so it has no colour.`, ` Tabloda yalnızca ${num(pal.n)} kayıt var; bu pikselin rengi yok.`)));
      if (c) B.step(e, pal.es, t(`Look up entry ${i} at ${hx(e)}: blue, green, red ${hex(e, 3)} give ${rgb(c)}.`, `${hx(e)} konumundaki ${i}. kayda bak: mavi, yeşil, kırmızı ${hex(e, 3)}, yani ${rgb(c)}.`));
    } else if (comp === 0 && bpp >= 24) {
      B.step(p.o, p.n, t(`The ${corner} pixel, ${px}, is blue, green, red${bpp === 32 ? ' and a byte BI_RGB leaves unused' : ''}: ${rgb(c!)}.`, `${Corner} piksel, ${px}: mavi, yeşil, kırmızı${bpp === 32 ? ' ve BI_RGB’nin kullanmadığı bir byte' : ''}, yani ${rgb(c!)}.`));
    } else {
      let v = 0;
      for (let k = p.n - 1; k >= 0; k--) v = v * 256 + b[p.o + k]!;
      const m = ras.m!;
      const part = (mask: number, en: string, tr: string) => {
        if (!mask) return en === 'alpha' ? '' : t(`no ${en} bits`, `${tr} biti yok`);
        let s = 0;
        while (!((mask / 2 ** s) & 1)) s++;
        const max = mask / 2 ** s;
        const x = (Math.floor(v / 2 ** s) & max) >>> 0;
        return t(`${en} ${x} of ${max}`, `${tr} ${max} üzerinden ${x}`);
      };
      const list = [part(m[0], 'red', 'kırmızı'), part(m[1], 'green', 'yeşil'), part(m[2], 'blue', 'mavi'), part(m[3], 'alpha', 'alfa')].filter(Boolean).join(', ');
      B.step(p.o, p.n, t(`The ${corner} pixel, ${px}, is ${hx(v)} read little-endian`, `${Corner} piksel, ${px}, little-endian okunursa ${hx(v)}`)
        + (comp === 0 ? t('; BI_RGB stores 16 bits as 5-5-5', '; BI_RGB 16 biti 5-5-5 olarak saklar') : '')
        + t(`. Through the masks: ${list}, so ${rgb(c!)}${m[3] ? `, alpha ${c![3]}` : ''}.`, `. Maskelerle: ${list}; yani ${rgb(c!)}${m[3] ? `, alfa ${c![3]}` : ''}.`));
    }
  }

  if (h < 2) return;
  const lastO = off + (h - 1) * row;
  const ends = off + h * row;
  if (ends <= len) B.step(lastO, row, t(`The last row in the file, at ${hx(off)} + ${num(h - 1)} × ${num(row)} = ${hx(lastO)}, is the ${d.top ? 'bottom' : 'top'} row of the image. The rows end at ${hx(ends)}`, `Dosyadaki son satır, ${hx(off)} + ${num(h - 1)} × ${num(row)} = ${hx(lastO)} konumunda, görüntünün en ${d.top ? 'alt' : 'üst'} satırıdır. Satırlar ${hx(ends)} konumunda biter`)
    + (ends === len ? t(', the end of the file.', '; dosyanın sonu da orası.') : t(`; the ${size(t, len - ends)} after them are not pixels.`, `; ardındaki ${size(t, len - ends)} piksel değil.`)));
  else {
    const whole = Math.floor((len - off) / row);
    B.step(Math.min(off + whole * row, len - 1), row, t(`The ${num(h)} rows need ${hx(off)} + ${num(h)} × ${num(row)} = ${hx(ends)}, but the file ends at ${hx(len)}: only ${num(whole)} whole row${whole === 1 ? ' is' : 's are'} here, so the ${d.top ? 'bottom' : 'top'} of the image is missing.`, `${num(h)} satır için ${hx(off)} + ${num(h)} × ${num(row)} = ${hx(ends)} gerekir, ama dosya ${hx(len)} konumunda bitiyor: yalnızca ${num(whole)} tam satır var; görüntünün ${d.top ? 'alt' : 'üst'} kısmı eksik.`));
  }
}
