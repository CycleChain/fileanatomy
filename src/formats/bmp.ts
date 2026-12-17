import { by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import { BGR, RGB555 } from '../core/raster';
import type { Masks } from '../core/raster';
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
const HEADERS: Record<number, string> = { 12: 'BITMAPCOREHEADER', 16: 'OS22XBITMAPHEADER', 40: 'BITMAPINFOHEADER', 52: 'BITMAPV2INFOHEADER', 56: 'BITMAPV3INFOHEADER', 64: 'OS22XBITMAPHEADER', 108: 'BITMAPV4HEADER', 124: 'BITMAPV5HEADER' };
const MAX_PALETTE = 256;

const i32 = (x: Int) => String(Number(x) | 0);
/** Four-letter codes like 'sRGB' are stored as a little-endian u32. */
const fourcc = (x: Int) => {
  const v = Number(x);
  return v ? String.fromCharCode((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255) : '0 · LCS_CALIBRATED_RGB';
};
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
    ['sig', 2, 'sig', t('Signature', 'İmza'), () => 'BM', t('“BM” marks a Windows bitmap. OS/2 used BA, CI, CP, IC and PT.', '“BM” Windows bit eşlemini belirtir. OS/2 BA, CI, CP, IC ve PT kullanırdı.')],
    ['size', 4, 'len', t('File size', 'Dosya boyutu'), (x) => by(x) + (Number(x) === b.length ? '' : t(' · differs from actual', ' · gerçek boyuttan farklı')), t('Size of the whole file in bytes.', 'Tüm dosyanın byte cinsinden boyutu.')],
    ['r1', 2, 'hdr', t('Reserved 1', 'Ayrılmış 1'), String, t('Application specific; usually 0.', 'Uygulamaya özel; genelde 0.')],
    ['r2', 2, 'hdr', t('Reserved 2', 'Ayrılmış 2'), String],
    ['off', 4, 'len', t('Pixel data offset', 'Piksel verisi ofseti'), hx, t('Where the pixel array starts, from the start of the file.', 'Piksel dizisinin dosya başından itibaren başladığı yer.')],
  ]);
  // the header states the whole file size, so a shorter file was cut
  if (Number(f.size ?? 0) > b.length) B.short(b.length);
  if (b.length < 18) return;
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

  if (off >= d.end && off < b.length) {
    B.group(t('Pixel data', 'Piksel verisi'));
    const raw = [0, 3, 6, 11].includes(d.comp);
    const row = stride(d.w, d.bpp);
    // BI_RGB and BI_(ALPHA)BITFIELDS hold plain pixels; their masks sit right after the 40-byte header in every version
    const fields = d.comp === 3 || d.comp === 6;
    const masks: Masks | null = fields
      ? (b.length >= 70 ? [r.u32(54), r.u32(58), r.u32(62), d.comp === 6 || hs >= 56 ? r.u32(66) : 0] : null)
      : d.bpp === 16 ? RGB555 : d.bpp >= 24 ? BGR : null;
    if ((d.comp === 0 || (fields && (d.bpp === 16 || d.bpp === 32))) && [1, 2, 4, 8, 16, 24, 32].includes(d.bpp))
      if (d.bpp > 8 ? masks : d.pal) B.raster?.({ w: d.w, h: d.h, o: off, stride: row, bpp: d.bpp, top: d.top, ...(d.bpp > 8 ? { enc: 'masks', m: masks! } : { enc: 'pal', pal: { ...d.pal!, m: BGR } }) });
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
