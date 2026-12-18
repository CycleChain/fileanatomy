import { H2, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { nums } from './bmp';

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
  tour(b, B);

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

/** The walk fheroes2's decodeBMPFile makes: byte 0, the skipped byte 1, width and height, the exact-size check, then the pixels. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const num = nums(t);
  if (len < HDR) return B.step(0, len, t(`The file is only ${size(t, len)} long; the header needs 6, and fheroes2 rejects anything shorter.`, `Dosya yalnızca ${size(t, len)}; başlık 6 byte ister ve fheroes2 daha kısa dosyaları reddeder.`));
  const r = reader(b, true);
  const [w, h] = [r.u16(2), r.u16(4)];
  const k = b[0]!;
  B.step(0, 1, t(`Read the first byte, ${H2[k]}: fheroes2 keeps it as the palette index (${k}) it draws pixels of value 2 with.`, `İlk byte’ı oku, ${H2[k]}: fheroes2 bunu 2 değerli pikselleri çizdiği palet dizini (${k}) olarak saklar.`));
  B.step(1, 1, t(`Skip the second byte, ${H2[b[1]!]}; fheroes2 does not use it.`, `İkinci byte’ı, ${H2[b[1]!]}, atla; fheroes2 onu kullanmaz.`));
  const need = HDR + w * h;
  const fit = len === need
    ? t(`exactly this file’s size, so it is accepted.`, `tam bu dosyanın boyutu, bu yüzden kabul edilir.`)
    : t(`but this file is ${size(t, len)}, and fheroes2 rejects it; the steps below show what the bytes hold.`, `ama bu dosya ${size(t, len)} ve fheroes2 onu reddeder; sonraki adımlar byte’ların ne tuttuğunu gösterir.`);
  B.step(2, 4, t(`Width ${num(w)} and height ${num(h)}, little-endian. fheroes2 needs the file to be 6 + ${num(w)} × ${num(h)} = ${num(need)} bytes, ${fit}`, `Genişlik ${num(w)}, yükseklik ${num(h)}, little-endian. fheroes2 dosyanın 6 + ${num(w)} × ${num(h)} = ${num(need)} byte olmasını ister; ${fit}`));
  const extra = () => len > need && B.step(need, len - need, t(`The pixels end at ${hx(need)}, but ${size(t, len - need)} follow up to ${hx(len)}. The format defines nothing here, and fheroes2 rejects the file for them.`, `Pikseller ${hx(need)} konumunda biter, ama ardından ${hx(len)} konumuna kadar ${size(t, len - need)} daha var. Format burada bir şey tanımlamaz ve fheroes2 bu yüzden dosyayı reddeder.`));
  if (!w || !h) return B.step(2, 4, t('The image has no pixels to read.', 'Görüntüde okunacak piksel yok.')), extra();
  if (len === HDR) return B.step(2, 4, t(`The file ends at ${hx(len)}, right after the header: there are no pixels to read.`, `Dosya başlığın hemen ardından, ${hx(len)} konumunda bitiyor: okunacak piksel yok.`));
  const count = (o: number) => {
    const n = Math.min(w, len - o);
    const c = [0, 0, 0];
    for (let i = o; i < o + n; i++) c[b[i] === 1 ? 1 : b[i] === 2 ? 2 : 0]!++;
    return [n, c] as const;
  };
  const say = (n: number, c: readonly number[]) => t(`${num(c[1]!)} white (1), ${num(c[2]!)} of value 2, ${num(c[0]!)} transparent (any other value)`, `${num(c[1]!)} beyaz (1), değeri 2 olan ${num(c[2]!)}, ${num(c[0]!)} saydam (diğer değerler)`) + (n < w ? t(`; the file ends after ${num(n)} of its ${num(w)} bytes`, `; dosya satırın ${num(w)} byte’ından ${num(n)} tanesinden sonra bitiyor`) : '');
  const [n0, c0] = count(HDR);
  B.step(HDR, n0, t(`The pixels start at 0x6, one byte each, top row first. Row 1 is ${size(t, w)}, left to right: ${say(n0, c0)}.`, `Pikseller 0x6 konumunda başlar, her biri bir byte, önce en üst satır gelir. 1. satır soldan sağa ${size(t, w)}: ${say(n0, c0)}.`));
  const p = b[HDR]!;
  const draw = p === 1 ? t(', so fheroes2 draws it white, palette index 11', ', bu yüzden fheroes2 onu beyaz, palet dizini 11 ile çizer') : p === 2 ? t(`, so fheroes2 draws it with palette index ${k}, the first byte`, `, bu yüzden fheroes2 onu ilk byte’taki palet dizini ${k} ile çizer`) : t(', neither 1 nor 2, so fheroes2 leaves it transparent', '; 1 ya da 2 olmadığı için fheroes2 onu saydam bırakır');
  B.step(HDR, 1, t(`The top-left pixel is ${H2[p]}${draw}. The palette, KB.PAL, is a separate entry of the archive.`, `Sol üst piksel ${H2[p]}${draw}. Palet, KB.PAL, arşivde ayrı bir giriştir.`));
  const rows = Math.min(h, Math.floor((len - HDR) / w));
  if (len < need) {
    const lo = HDR + rows * w;
    const at = lo < len ? lo : HDR + (rows - 1) * w;
    return B.step(at, len - at, t(`The ${num(h)} rows need 0x6 + ${num(h)} × ${num(w)} = ${hx(need)}, but the file ends at ${hx(len)}: only ${num(rows)} whole row${rows === 1 ? ' is' : 's are'} here, so the bottom of the image is missing.`, `${num(h)} satır 0x6 + ${num(h)} × ${num(w)} = ${hx(need)} konumuna kadar uzanmalı, ama dosya ${hx(len)} konumunda bitiyor: yalnızca ${num(rows)} tam satır var, görüntünün altı eksik.`));
  }
  const last = HDR + (h - 1) * w;
  const tail = len === need ? t(` The pixels end at ${hx(need)}, the end of the file.`, ` Pikseller ${hx(need)} konumunda, dosyanın sonunda biter.`) : '';
  if (h > 1) {
    const [n, c] = count(last);
    B.step(last, n, t(`Row ${num(h)}, the bottom row, starts at 0x6 + (${num(h)} − 1) × ${num(w)} = ${hx(last)}: ${say(n, c)}.${tail}`, `En alt satır olan ${num(h)}. satır 0x6 + (${num(h)} − 1) × ${num(w)} = ${hx(last)} konumunda başlar: ${say(n, c)}.${tail}`));
  } else if (tail) B.step(HDR, n0, t(`There is only one row.${tail}`, `Tek bir satır var.${tail}`));
  extra();
}
