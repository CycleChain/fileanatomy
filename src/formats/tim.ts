import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

const ID = 0x10;
const BLOCK = 12;

const modes = (t: T) => [
  t('4-bit indexed', '4 bit paletli'),
  t('8-bit indexed', '8 bit paletli'),
  t('16-bit direct', '16 bit doğrudan renk'),
  t('24-bit direct', '24 bit doğrudan renk'),
  t('mixed', 'karışık'),
];

/** Pixels in `w` 16-bit VRAM units for pixel mode `m`; mixed mode has no fixed ratio. */
const pixels = (m: number, w: number) => [w * 4, w * 2, w, Math.floor((w * 2) / 3), w][m] ?? w;

/**
 * ID 0x00000010, flags with pixel mode 0-4 and the CLUT bit only, and a whole first block header whose length is
 * its 12 bytes plus width × height 16-bit units, neither zero. The 4-byte ID alone fits many unrelated files.
 */
export function timMatch(b: Uint8Array) {
  if (b.length < 8 + BLOCK) return false;
  const r = reader(b, true);
  const f = r.u32(4);
  if (r.u32(0) !== ID || f & ~0xf || (f & 7) > 4) return false;
  const [w, h] = [r.u16(16), r.u16(18)];
  return w > 0 && h > 0 && r.u32(8) === BLOCK + w * h * 2;
}

export function tim(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['id', 4, 'sig', 'ID', (x) => hx(x), t('0x10 in the first byte, then version 0 and two reserved zero bytes, read as one little-endian 32-bit value.', 'İlk byte’ta 0x10, ardından sürüm 0 ve iki ayrılmış sıfır byte; tek bir little-endian 32 bitlik değer olarak okunur.')],
    ['flags', 4, 'hdr', t('Flags', 'Bayraklar'), (x) => {
      const f = Number(x);
      return `${hx(f)}: ${modes(t)[f & 7] ?? t('unknown mode', 'bilinmeyen mod')}${f & 8 ? t(', CLUT present', ', CLUT var') : ''}`;
    }, t('Bits 0-2: pixel mode (0 = 4-bit, 1 = 8-bit, 2 = 16-bit, 3 = 24-bit, 4 = mixed). Bit 3: a CLUT block follows.', 'Bit 0-2: piksel modu (0 = 4 bit, 1 = 8 bit, 2 = 16 bit, 3 = 24 bit, 4 = karışık). Bit 3: ardından bir CLUT bloğu gelir.')],
  ]);
  if (h._end < 8) return B.short(b.length);
  const flags = Number(h.flags);
  const mode = flags & 7;
  B.bits([
    { at: 0, w: 3, name: t('Pixel mode', 'Piksel modu'), vals: Object.fromEntries(modes(t).map((x, i) => [i, x])), desc: t('Bits per pixel of the image block.', 'Görüntü bloğunun piksel başına bit sayısı.') },
    { at: 3, name: t('CLUT flag', 'CLUT bayrağı'), desc: t('Set when a colour look-up table block comes before the image block.', 'Görüntü bloğundan önce bir renk arama tablosu (CLUT) bloğu geliyorsa açıktır.') },
  ]);

  /** One block: length, VRAM X and Y, width and height, then the data. Returns where the next block starts. */
  const block = (p: number, clut: boolean) => {
    const name = clut ? 'CLUT' : t('Image', 'Görüntü');
    B.group(name);
    const L = seq(r, B, p, [['len', 4, 'len', clut ? t('CLUT block length', 'CLUT blok uzunluğu') : t('Image block length', 'Görüntü blok uzunluğu'), (x) => by(x), t('Bytes in this block, counting its own 12-byte header.', 'Bu bloktaki byte sayısı; 12 byte’lık kendi başlığı dahil.')]]);
    if (L._end > p && Number(L.len) < BLOCK) B.bad();
    const k = seq(r, B, p + 4, [
      ['x', 2, 'hdr', clut ? t('CLUT VRAM X', 'CLUT VRAM X') : t('Image VRAM X', 'Görüntü VRAM X'), undefined, t('Left edge in the 1024 × 512 frame buffer, in 16-bit units, where the console loads the block.', 'Konsolun bloğu yüklediği 1024 × 512 kare arabelleğinde sol kenar, 16 bitlik birim olarak.')],
      ['y', 2, 'hdr', clut ? t('CLUT VRAM Y', 'CLUT VRAM Y') : t('Image VRAM Y', 'Görüntü VRAM Y'), undefined, t('Top edge in the frame buffer, in lines.', 'Kare arabelleğinde üst kenar, satır olarak.')],
      clut
        ? ['w', 2, 'len', t('Colours per CLUT', 'CLUT başına renk'), undefined, t('Entries in one CLUT: usually 16 for 4-bit and 256 for 8-bit images.', 'Bir CLUT’taki girdi sayısı: 4 bitlik görüntülerde genelde 16, 8 bitlikte 256.')]
        : ['w', 2, 'len', t('Image width', 'Görüntü genişliği'), (x) => t(`${x} × 16 bit (${pixels(mode, Number(x))} px)`, `${x} × 16 bit (${pixels(mode, Number(x))} px)`), t('Width in 16-bit VRAM units: one unit holds 4 pixels at 4-bit, 2 at 8-bit, 1 at 16-bit and 2/3 at 24-bit.', '16 bitlik VRAM birimi olarak genişlik: bir birim 4 bitte 4, 8 bitte 2, 16 bitte 1, 24 bitte 2/3 piksel taşır.')],
      clut
        ? ['h', 2, 'len', t('CLUT count', 'CLUT sayısı'), undefined, t('Number of CLUTs stored one under the other; the image picks one when drawn.', 'Alt alta saklanan CLUT sayısı; görüntü çizilirken birini seçer.')]
        : ['h', 2, 'len', t('Image height', 'Görüntü yüksekliği'), (x) => `${x} px`],
    ]);
    if (k._end < p + BLOCK) {
      B.short(b.length);
      return b.length;
    }
    const [w, ht, len] = [Number(k.w), Number(k.h), Number(L.len)];
    const n = len >= BLOCK ? len - BLOCK : w * ht * 2;
    if (p + BLOCK + n > b.length) B.short(b.length);
    if (n) {
      if (clut) B.add(p + BLOCK, n, 'dat', t('CLUT entries', 'CLUT girdileri'), t(`${w * ht} colours × 16 bit`, `${w * ht} renk × 16 bit`), t('Each colour is little-endian 16-bit: red in bits 0-4, green 5-9, blue 10-14, and bit 15 the semi-transparency (STP) bit. 0x0000 is drawn transparent.', 'Her renk little-endian 16 bittir: kırmızı bit 0-4, yeşil 5-9, mavi 10-14’te, bit 15 yarı saydamlık (STP) bitidir. 0x0000 saydam çizilir.'));
      else B.add(p + BLOCK, n, 'dat', t('Pixels', 'Pikseller'), t(`${pixels(mode, w)} × ${ht} px, ${by(w * ht * 2)}`, `${pixels(mode, w)} × ${ht} px, ${by(w * ht * 2)}`), t('Rows top to bottom. 4-bit pixels pack the left one in the low nibble; 16-bit pixels use the CLUT colour layout; 24-bit pixels are R, G, B bytes.', 'Satırlar yukarıdan aşağı. 4 bitlik piksellerde soldaki alt yarım byte’tadır; 16 bitlik pikseller CLUT renk düzenini kullanır; 24 bitlik pikseller R, G, B byte’larıdır.'));
    }
    return p + BLOCK + n;
  };

  let p = 8;
  if (flags & 8) p = block(p, true);
  if (p < b.length) p = block(p, false);
  else B.short(b.length);
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the image block; a TIM ends there.', 'Görüntü bloğundan sonraki byte’lar; bir TIM orada biter.'));
    B.trailing();
  }
}
