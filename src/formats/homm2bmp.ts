import { by, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

/** Rows mapped one by one; the rest of the pixel data is one field. */
const MAX_ROWS = 2_000;
const HDR = 6;
const MAGIC = 0x0021;

/**
 * The 16-bit magic 0x0021, a non-zero width and height, and a size of exactly 6 + width × height:
 * the format has no other check, so the exact size keeps it from claiming unrelated files.
 */
export function homm2bmpMatch(b: Uint8Array) {
  if (b.length < HDR + 1 || b[0] !== 0x21 || b[1] !== 0) return false;
  const r = reader(b, true);
  const [w, h] = [r.u16(2), r.u16(4)];
  return w > 0 && h > 0 && b.length === HDR + w * h;
}

export function homm2bmp(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const px = (x: unknown) => `${x} px`;

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['magic', 2, 'sig', t('Magic', 'Sihirli sayı'), (x) => (x === MAGIC ? '0x0021' : '0x' + Number(x).toString(16).toUpperCase().padStart(4, '0')), t('The bytes 21 00 in the files this page recognises. fheroes2 reads the first byte as the palette index it draws pixels of value 2 with, and skips the second.', 'Bu sayfanın tanıdığı dosyalarda 21 00 byte’ları. fheroes2 ilk byte’ı 2 değerli piksellerin çizildiği palet dizini olarak okur, ikincisini atlar.')],
    ['w', 2, 'len', t('Width', 'Genişlik'), px, t('Pixels per row; each pixel is one byte.', 'Satır başına piksel; her piksel bir byte’tır.')],
    ['h', 2, 'len', t('Height', 'Yükseklik'), px, t('Number of rows, stored top row first.', 'Satır sayısı; en üst satır önce saklanır.')],
  ]);
  if (h._end < HDR) return B.short(b.length);
  const [w, ht] = [Number(h.w), Number(h.h)];
  const size = w * ht;
  if (b.length < HDR + size) B.short(b.length);
  const end = Math.min(HDR + size, b.length);

  let p: number = HDR;
  if (w && p < end) {
    B.group(t('Pixel data', 'Piksel verisi'));
    for (let y = 0; y < ht && p < end; y++) {
      if (y === MAX_ROWS) {
        B.add(p, end - p, 'dat', t('More rows', 'Diğer satırlar'), by(end - p), t(`Only the first ${MAX_ROWS} rows are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} satır tek tek gösterilir.`));
        p = end;
        break;
      }
      const n = Math.min(w, end - p);
      const c = [0, 0, 0];
      for (let i = p; i < p + n; i++) c[b[i] === 1 ? 1 : b[i] === 2 ? 2 : 0]!++;
      p = B.add(p, n, 'dat', t(`Row ${y + 1}`, `Satır ${y + 1}`), t(`${by(n)} · ${c[1]} white, ${c[2]} black, ${c[0]} clear`, `${by(n)} · ${c[1]} beyaz, ${c[2]} siyah, ${c[0]} saydam`), t('One byte per pixel, left to right. fheroes2 draws 1 as white (palette index 11), 2 in the colour named by the first header byte, and every other value as transparent; the palette (KB.PAL) is not in this file.', 'Soldan sağa piksel başına bir byte. fheroes2 1’i beyaz (palet dizini 11), 2’yi başlığın ilk byte’ının belirttiği renkte çizer, diğer her değeri saydam bırakır; palet (KB.PAL) bu dosyada değildir.'));
    }
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Data after image', 'Görüntüden sonraki veri'), by(b.length - p), t('Bytes past width × height pixels; the format defines nothing here.', 'Genişlik × yükseklik pikselden sonraki byte’lar; format burada bir şey tanımlamaz.'));
    B.trailing();
  }
}
