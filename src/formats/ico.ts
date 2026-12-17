import { at, by, hx, reader } from '../core/bytes';
import { seq } from '../core/model';
import type { Builder } from '../core/model';
import { BGR, BGRA, RGB555 } from '../core/raster';
import type { Raster } from '../core/raster';
import { dib, stride } from './bmp';
import { png } from './png';

const MAX_IMAGES = 1024;

/** Lets a parser written for a whole file map an embedded image at `base`. */
const shifted = (B: Builder, base: number, prefix: string): Builder => ({
  t: B.t,
  group: (name) => B.group(prefix + name),
  bad: (eof) => B.bad(eof),
  bits: (spec, le) => B.bits(spec, le),
  // an embedded image's own read order is not the container's tour
  step() {},
  short: (o) => B.short(base + o),
  trailing: () => B.trailing(),
  trait: (x) => B.trait({ ...x, o: base + x.o }),
  add: (o, n, k, name, val, desc) => B.add(base + o, n, k, name, val, desc),
});

export function ico(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  B.group(t('Icon directory', 'Simge dizini'));
  const h = seq(r, B, 0, [
    ['res', 2, 'sig', t('Reserved', 'Ayrılmış'), String, t('Always 0; together with the type it acts as the signature.', 'Her zaman 0; türle birlikte imza işlevi görür.')],
    ['type', 2, 'sig', t('Type', 'Tür'), (x) => x + ' · ' + (Number(x) === 1 ? t('icon (.ico)', 'simge (.ico)') : Number(x) === 2 ? t('cursor (.cur)', 'imleç (.cur)') : t('invalid', 'geçersiz'))],
    ['n', 2, 'len', t('Image count', 'Görüntü sayısı'), String, t('Number of directory entries; each points to one image size or depth.', 'Dizin kaydı sayısı; her biri bir boyut ya da renk derinliğindeki görüntüyü gösterir.')],
  ]);
  const cur = Number(h.type) === 2;
  const n = Math.min(Number(h.n ?? 0), MAX_IMAGES);
  const images: [number, number, number][] = [];
  for (let i = 0; i < n && 6 + i * 16 + 16 <= b.length; i++) {
    const p = 6 + i * 16;
    B.group(t(`Directory entry ${i + 1}`, `Dizin kaydı ${i + 1}`));
    const e = seq(r, B, p, [
      ['w', 1, 'hdr', t('Width', 'Genişlik'), (x) => (Number(x) || 256) + ' px', t('0 means 256 pixels.', '0, 256 piksel demektir.')],
      ['h', 1, 'hdr', t('Height', 'Yükseklik'), (x) => (Number(x) || 256) + ' px', t('0 means 256 pixels.', '0, 256 piksel demektir.')],
      ['c', 1, 'hdr', t('Palette colours', 'Palet renkleri'), (x) => (Number(x) ? String(x) : t('0 · no palette', '0 · palet yok'))],
      ['r', 1, 'hdr', t('Reserved', 'Ayrılmış'), String, t('Should be 0.', '0 olmalı.')],
      cur
        ? ['x', 2, 'hdr', t('Hotspot X', 'Etkin nokta X'), (x) => x + ' px', t('Cursor click point, from the left.', 'İmlecin tıklama noktası, soldan.')]
        : ['x', 2, 'hdr', t('Colour planes', 'Renk düzlemi'), String, t('0 or 1.', '0 ya da 1.')],
      cur
        ? ['y', 2, 'hdr', t('Hotspot Y', 'Etkin nokta Y'), (x) => x + ' px', t('Cursor click point, from the top.', 'İmlecin tıklama noktası, üstten.')]
        : ['y', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), String, t('Often 0; the image header holds the real value.', 'Çoğu zaman 0; gerçek değer görüntü başlığındadır.')],
      ['size', 4, 'len', t('Image data size', 'Görüntü verisi boyutu'), by],
      ['off', 4, 'len', t('Image data offset', 'Görüntü verisi ofseti'), hx, t('Where this image starts, from the start of the file.', 'Bu görüntünün dosya başından itibaren başladığı yer.')],
    ]);
    if (e.off !== undefined) images.push([i, Number(e.off), Number(e.size)]);
  }

  const dirEnd = 6 + n * 16;
  const seen = new Set<number>();
  // the Pixels tab shows one image: the largest uncompressed DIB, the first of equal sizes
  let pick: Raster | null = null;
  for (const [i, off, size] of images) {
    if (off < dirEnd || off >= b.length || seen.has(off)) continue;
    seen.add(off);
    const end = Math.min(off + size, b.length);
    const prefix = t(`Image ${i + 1} · `, `Görüntü ${i + 1} · `);
    if (at(b, off, '\x89PNG\r\n\x1a\n')) {
      // Vista+ icons store large sizes as complete PNG files
      png(b.subarray(off, end), shifted(B, off, prefix));
      continue;
    }
    B.group(prefix + t('BMP header', 'BMP başlığı'));
    if (off + 4 > end) {
      B.add(off, end - off, 'dat', t('Image data', 'Görüntü verisi'), by(end - off));
      continue;
    }
    const img = b.subarray(0, end);
    const d = dib(img, B, reader(img, true), off, true);
    let q = d.end;
    if (q >= end) continue;
    const xor = stride(d.w, d.bpp) * d.h;
    // an entry size that stops inside the XOR bitmap would put other bytes in the picture; a cut file only loses pixels
    const whole = q + xor <= end || end === b.length;
    if (whole && d.comp === 0 && [1, 2, 4, 8, 16, 24, 32].includes(d.bpp) && (d.bpp > 8 || d.pal) && (!pick || d.w * d.h > pick.w * pick.h)) {
      let alpha = false;
      for (let i = q + 3; d.bpp === 32 && !alpha && i < Math.min(q + xor, end); i += 4) alpha = b[i] !== 0;
      // Windows reads the 4th byte as alpha unless every one is 0, then the AND mask gives transparency
      const m = d.bpp === 32 ? (alpha ? BGRA : BGR) : d.bpp === 16 ? RGB555 : BGR;
      const and = { o: q + xor, stride: stride(d.w, 1) };
      const masked = !alpha && (and.o + and.stride * d.h <= end || end === b.length);
      pick = { w: d.w, h: d.h, o: q, stride: stride(d.w, d.bpp), bpp: d.bpp, top: d.top, ...(d.bpp > 8 ? { enc: 'masks', m } : { enc: 'pal', pal: { ...d.pal!, m: BGR } }), ...(masked ? { and } : {}) };
    }
    B.group(prefix + t('Pixels', 'Pikseller'));
    q = B.add(q, Math.min(xor, end - q), 'dat', t('XOR (colour) bitmap', 'XOR (renk) bit eşlemi'), by(xor), t('Colour pixels, bottom row first, rows padded to 4 bytes. 32-bit icons carry alpha here.', 'Renk pikselleri; en alttaki satır önce gelir, satırlar 4 byte’a doldurulur. 32 bit simgeler alfayı burada taşır.'));
    if (q < end) {
      const and = stride(d.w, 1) * d.h;
      q = B.add(q, Math.min(and, end - q), 'dat', t('AND (transparency) mask', 'AND (saydamlık) maskesi'), by(and), t('1 bit per pixel; 1 means transparent. Rows padded to 4 bytes.', 'Piksel başına 1 bit; 1 saydam demektir. Satırlar 4 byte’a doldurulur.'));
    }
    if (q < end) B.add(q, end - q, 'dat', t('Extra image bytes', 'Fazla görüntü byte’ı'), by(end - q));
  }
  if (pick) B.raster?.(pick);
}
