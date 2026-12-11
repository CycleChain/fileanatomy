import { at, by, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

/** Version 1 headers stop after the bytes-per-pixel field; version 2 adds the magic and the spacing. */
const HDR1 = 20;
const HDR2 = 28;
/** GIMP refuses brushes wider or taller than this. */
const MAX_SIDE = 10_000;
/** Longest header accepted by the matcher: the fixed part plus a generous name. */
const MAX_HDR = HDR2 + 1024;

/**
 * Version 2 brushes carry "GIMP" at offset 20. Version 1 has no magic, so its header must be
 * self-consistent: a sane header size, a zero byte ending the name, and room for every pixel.
 */
export function gbrMatch(b: Uint8Array) {
  if (b.length < HDR1) return false;
  const r = reader(b, false);
  const [hs, ver, w, h, bpp] = [0, 4, 8, 12, 16].map((o) => r.u32(o)) as number[];
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) return false;
  if (ver === 2) return b.length >= HDR2 && at(b, 20, 'GIMP') && hs >= HDR2 && hs <= MAX_HDR && (bpp === 1 || bpp === 4);
  return ver === 1 && bpp === 1 && hs > HDR1 && hs <= MAX_HDR && b[hs - 1] === 0 && hs + w * h <= b.length;
}

export function gbr(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['hs', 4, 'len', t('Header size', 'Başlık boyutu'), (x) => by(x), t('Bytes from the start of the file to the first pixel, brush name included. Every number in the header is big-endian.', 'Dosyanın başından ilk piksele kadar, fırça adı dahil byte sayısı. Başlıktaki tüm sayılar big-endian’dır.')],
    ['ver', 4, 'hdr', t('Version', 'Sürüm'), undefined, t('2 for current brushes; 1 for old ones without the magic and the spacing.', 'Güncel fırçalarda 2; sihirli sayısı ve aralığı olmayan eski fırçalarda 1.')],
    ['w', 4, 'len', t('Width', 'Genişlik'), (x) => `${x} px`],
    ['h', 4, 'len', t('Height', 'Yükseklik'), (x) => `${x} px`],
    ['bpp', 4, 'hdr', t('Bytes per pixel', 'Piksel başına byte'), (x) => (x === 1 ? t('1 (greyscale)', '1 (gri tonlamalı)') : x === 4 ? '4 (RGBA)' : String(x)), t('1 for a greyscale mask that takes the paint colour, 4 for a full-colour RGBA brush.', 'Boya rengini alan gri tonlamalı maske için 1, tam renkli RGBA fırça için 4.')],
  ]);
  let p = h._end;
  if (p < HDR1) return B.short(b.length);
  const [hs, ver, w, ht, bpp] = [h.hs, h.ver, h.w, h.h, h.bpp].map(Number) as number[];

  if (ver !== 1) {
    if (p + 4 > b.length) return B.short(b.length);
    const magic = r.str(p, 4);
    p = B.add(p, 4, 'sig', t('Magic', 'Sihirli sayı'), magic, t('"GIMP" marks a version 2 brush; GIMP patterns put "GPAT" in the same place.', '"GIMP" sürüm 2 fırçayı işaretler; GIMP desenleri aynı yere "GPAT" koyar.'));
    if (magic !== 'GIMP') B.bad();
    if (p + 4 > b.length) return B.short(b.length);
    p = B.add(p, 4, 'hdr', t('Spacing', 'Aralık'), `${r.u32(p)} %`, t('Default distance between brush stamps along a stroke, as a percentage of the brush size.', 'Bir fırça darbesi boyunca damgalar arasındaki varsayılan uzaklık, fırça boyutunun yüzdesi olarak.'));
  }

  const end = Math.min(Math.max(hs, p), b.length);
  if (end > p) {
    B.group(t('Brush name', 'Fırça adı'));
    p = B.add(p, end - p, 'str', t('Brush name', 'Fırça adı'), r.utf(p, end - p).replace(/\0[\s\S]*$/, ''), t('UTF-8 text ending in a zero byte; GIMP shows it in the brush list.', 'Sıfır byte ile biten UTF-8 metin; GIMP bunu fırça listesinde gösterir.'));
  }
  if (hs > b.length) return B.short(b.length);

  const n = w! * ht! * bpp!;
  if (n > 0 && p < b.length) {
    B.group(t('Pixel data', 'Piksel verisi'));
    B.add(p, Math.min(n, b.length - p), 'dat', t('Pixels', 'Pikseller'), `${w} × ${ht} × ${bpp} byte`, bpp === 4
      ? t('Row by row from the top, four bytes per pixel: red, green, blue, alpha.', 'Üstten başlayarak satır satır, piksel başına dört byte: kırmızı, yeşil, mavi, alfa.')
      : t('Row by row from the top, one byte per pixel: how strongly the brush paints there, 0 none and 255 full.', 'Üstten başlayarak satır satır, piksel başına bir byte: fırçanın orada ne kadar boyadığı, 0 hiç, 255 tam.'));
  }
  if (p + n > b.length) return B.short(b.length);
  p += n;
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last pixel; a GIMP brush has nothing there.', 'Son pikselden sonraki byte’lar; bir GIMP fırçasında orada hiçbir şey yoktur.'));
    B.trailing();
  }
}
