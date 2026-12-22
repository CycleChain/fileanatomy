import { H2, by, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { nums } from './bmp';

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
 * ID 0x00000010, flags with pixel mode 0-4, and a whole first block header whose length is
 * its 12 bytes plus width × height 16-bit units, neither zero. The 4-byte ID alone fits many unrelated files.
 * The flag bits above bit 3 should be 0, but some writers leave old values there, so they are not checked here.
 */
export function timMatch(b: Uint8Array) {
  if (b.length < 8 + BLOCK) return false;
  const r = reader(b, true);
  const f = r.u32(4);
  if (r.u32(0) !== ID || (f & 7) > 4) return false;
  const [w, h] = [r.u16(16), r.u16(18)];
  return w > 0 && h > 0 && r.u32(8) === BLOCK + w * h * 2;
}

/** The image block at p has a length too small for its own rows. Nothing follows the image, so the rows win over the length. */
const tooShort = (r: Reader, p: number) => p + BLOCK <= r.len && r.u32(p) < BLOCK + r.u16(p + 8) * r.u16(p + 10) * 2;

export function tim(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  tour(b, B);

  B.group(t('Header', 'Başlık'));
  const h = seq(r, B, 0, [
    ['id', 4, 'sig', 'ID', (x) => hx(x), t('0x10 in the first byte, then version 0 and two reserved zero bytes, read as one little-endian 32-bit value.', 'İlk byte’ta 0x10, ardından sürüm 0 ve iki ayrılmış sıfır byte; tek bir little-endian 32 bitlik değer olarak okunur.')],
    ['flags', 4, 'hdr', t('Flags', 'Bayraklar'), (x) => {
      const f = Number(x);
      return `${hx(f)}: ${modes(t)[f & 7] ?? t('unknown mode', 'bilinmeyen mod')}${f & 8 ? t(', CLUT present', ', CLUT var') : ''}${f > 15 ? t(', reserved bits set', ', ayrılmış bitler dolu') : ''}`;
    }, t('Bits 0-2: pixel mode (0 = 4-bit, 1 = 8-bit, 2 = 16-bit, 3 = 24-bit, 4 = mixed). Bit 3: a CLUT block follows. The other bits are reserved and should be 0.', 'Bit 0-2: piksel modu (0 = 4 bit, 1 = 8 bit, 2 = 16 bit, 3 = 24 bit, 4 = karışık). Bit 3: ardından bir CLUT bloğu gelir. Diğer bitler ayrılmıştır ve 0 olmalıdır.')],
  ]);
  if (h._end < 8) return B.short(b.length);
  const flags = Number(h.flags);
  const mode = flags & 7;
  if (flags > 15) B.bad('warn');
  B.bits([
    { at: 0, w: 3, name: t('Pixel mode', 'Piksel modu'), vals: Object.fromEntries(modes(t).map((x, i) => [i, x])), desc: t('Bits per pixel of the image block.', 'Görüntü bloğunun piksel başına bit sayısı.') },
    { at: 3, name: t('CLUT flag', 'CLUT bayrağı'), desc: t('Set when a colour look-up table block comes before the image block.', 'Görüntü bloğundan önce bir renk arama tablosu (CLUT) bloğu geliyorsa açıktır.') },
  ]);

  /** One block: length, VRAM X and Y, width and height, then the data. Returns where the next block starts. */
  const block = (p: number, clut: boolean) => {
    const name = clut ? 'CLUT' : t('Image', 'Görüntü');
    B.group(name);
    const L = seq(r, B, p, [['len', 4, 'len', clut ? t('CLUT block length', 'CLUT blok uzunluğu') : t('Image block length', 'Görüntü blok uzunluğu'), (x) => by(x), t('Bytes in this block, counting its own 12-byte header.', 'Bu bloktaki byte sayısı; 12 byte’lık kendi başlığı dahil.')]]);
    if (L._end > p && (Number(L.len) < BLOCK || (!clut && tooShort(r, p)))) B.bad();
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
    const n = len < BLOCK || (!clut && tooShort(r, p)) ? w * ht * 2 : len - BLOCK;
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

/** The read-order tour: the ID and flags, the CLUT block when bit 3 asks for one, then the image block to its first pixel and last row. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = nums(t);
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  /** A 16-bit PlayStation colour: red, green and blue of 0-31 and the STP bit. */
  const colour = (v: number) => (v
    ? t(`${hx(v)}: red ${v & 31}, green ${(v >> 5) & 31}, blue ${(v >> 10) & 31} of 31, STP bit ${v >> 15}`, `${hx(v)}: 31 üzerinden kırmızı ${v & 31}, yeşil ${(v >> 5) & 31}, mavi ${(v >> 10) & 31}; STP biti ${v >> 15}`)
    : t('0x0: black with the STP bit clear, which the GPU draws as transparent', '0x0: STP biti kapalı siyah; GPU bunu saydam çizer'));
  /** No block header at `p`: the file ends at or before it. */
  const end = (p: number, img: boolean) => B.step(len - 1, 1, p === len
    ? t(`The file ends after this byte, at ${hx(len)}, where the ${img ? 'image' : 'CLUT'} block should start: there is nothing more to read.`, `Dosya bu byte’tan sonra, ${img ? 'görüntü' : 'CLUT'} bloğunun başlaması gereken ${hx(len)} konumunda bitiyor: okunacak başka bir şey yok.`)
    : t(`The image block should start at ${hx(p)}, but the file ends after this byte, at ${hx(len)}: there is nothing more to read.`, `Görüntü bloğu ${hx(p)} konumunda başlamalı, ama dosya bu byte’tan sonra, ${hx(len)} konumunda bitiyor: okunacak başka bir şey yok.`));

  if (len < 8) return B.step(0, len, t(`The file is only ${size(t, len)} long; the TIM header needs 8, the ID and the flags, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}; TIM başlığı kimlik ve bayraklar için 8 byte ister, okunacak bir şey yok.`));
  const id = r.u32(0);
  if (id !== ID) return B.step(0, 4, t(`Read the first 4 bytes, ${hex(0, 4)}, as a little-endian 32-bit value: ${hx(id)}, not 0x10, the ID of a plain TIM, so the walk stops here.`, `İlk 4 byte’ı (${hex(0, 4)}) little-endian 32 bitlik bir değer olarak oku: ${hx(id)}; düz bir TIM’in kimliği olan 0x10 değil, okuma burada durur.`));
  B.step(0, 4, t(`Read the first 4 bytes, ${hex(0, 4)}, as a little-endian 32-bit value: 0x10, the TIM ID, with version 0 and two reserved zero bytes.`, `İlk 4 byte’ı (${hex(0, 4)}) little-endian 32 bitlik bir değer olarak oku: 0x10, yani TIM kimliği; sürüm 0 ve iki ayrılmış sıfır byte ile.`));

  const f = r.u32(4);
  const mode = f & 7;
  const clut = (f & 8) !== 0;
  const name = modes(t)[mode];
  const rest = (f & ~0xf) >>> 0;
  B.step(4, 4, t(`Flags ${hx(f)}: bits 0-2 give pixel mode ${mode}`, `Bayraklar ${hx(f)}: bit 0-2’deki piksel modu ${mode}`) + (name
    ? t(`, ${name}. `, `, yani ${name}. `)
    : t(', which the format does not define (0-4). ', '; biçim bu modu tanımlamaz (0-4). '))
    + (clut ? t('Bit 3 is set, so a CLUT block comes first at 0x8.', 'Bit 3 açık; önce 0x8 konumunda bir CLUT bloğu gelir.') : t('Bit 3 is clear, so the image block starts at 0x8.', 'Bit 3 kapalı; görüntü bloğu 0x8 konumunda başlar.'))
    + (rest ? t(` The bits above bit 3, ${hx(rest)}, are reserved and should be 0.`, ` Bit 3’ün üstündeki bitler (${hx(rest)}) ayrılmıştır ve 0 olmalıdır.`) : ''));

  /** One block's header steps; returns its data start, data size (as the field map takes it), width and height, or null when the header is cut. */
  const head = (p: number, isClut: boolean) => {
    if (p >= len) return end(p, !isClut), null;
    const what = isClut ? t('CLUT', 'CLUT') : t('image', 'görüntü');
    if (p + BLOCK > len) return B.step(p, len - p, t(`The ${what} block header at ${hx(p)} needs 12 bytes, but only ${size(t, len - p)} are left: the file is cut inside it.`, `${hx(p)} konumundaki ${what} blok başlığı 12 byte ister, ama yalnızca ${size(t, len - p)} kaldı: dosya başlığın içinde kesilmiş.`)), null;
    const L = r.u32(p);
    B.step(p, 4, t(`The ${what} block starts at ${hx(p)} with its length: ${num(L)} bytes, counting its own 12-byte header.`, `${what[0]!.toUpperCase() + what.slice(1)} bloğu ${hx(p)} konumunda uzunluğuyla başlar: 12 byte’lık kendi başlığı dahil ${num(L)} byte.`)
      + (L < BLOCK ? t(' That is shorter than the header itself, so the length is wrong.', ' Bu başlığın kendisinden kısa; uzunluk yanlış.') : ''));
    const [x, y] = [r.u16(p + 4), r.u16(p + 6)];
    B.step(p + 4, 4, t(`Load it into VRAM at x ${num(x)}, y ${num(y)}: x counts 16-bit units across the 1024 × 512 frame buffer, y counts lines.`, `Bunu VRAM’de x ${num(x)}, y ${num(y)} konumuna yükle: x 1024 × 512 kare arabelleğinde 16 bitlik birim, y satır sayar.`)
      + (x >= 1024 || y >= 512 ? t(' That point is outside the frame buffer.', ' Bu nokta kare arabelleğinin dışında.') : ''));
    const [w, h] = [r.u16(p + 8), r.u16(p + 10)];
    const need = w * h * 2;
    const low = !isClut && L >= BLOCK && tooShort(r, p);
    const n = L < BLOCK || low ? need : L - BLOCK;
    const sum = isClut
      ? t(`${num(w)} colours per CLUT × ${num(h)} CLUT${h === 1 ? '' : 's'} = ${num(w * h)} entries of 2 bytes, ${num(need)} bytes.`, `CLUT başına ${num(w)} renk × ${num(h)} CLUT = 2 byte’lık ${num(w * h)} girdi, ${num(need)} byte.`)
      : pixels3(w, mode) + t(` There are ${num(h)} rows of ${num(w)} × 2 = ${num(w * 2)} bytes, ${num(need)} bytes in all.`, ` ${num(w * 2)} byte’lık (${num(w)} × 2) ${num(h)} satır var, toplam ${num(need)} byte.`);
    const fit = L < BLOCK
      ? t(' Take the data size from these instead.', ' Veri boyutunu bunun yerine bunlardan al.')
      : low ? t(` The block length leaves only ${num(L)} − 12 = ${num(L - BLOCK)}, too few for these rows; `, ` Blok uzunluğu yalnızca ${num(L)} − 12 = ${num(L - BLOCK)} bırakıyor, bu satırlar için az; `)
        + (p + BLOCK + need <= len ? t('the file holds them all, so the length is wrong and the rows are taken.', 'dosyada hepsi var; uzunluk yanlış, satırlar esas alınır.') : t('the rows are taken.', 'satırlar esas alınır.'))
      : n === need ? t(` That matches the block length: ${num(L)} − 12 = ${num(n)}.`, ` Bu blok uzunluğuyla uyuşuyor: ${num(L)} − 12 = ${num(n)}.`)
      : t(` The block length leaves ${num(L)} − 12 = ${num(n)} instead; the block still ends where its length says.`, ` Blok uzunluğu ise ${num(L)} − 12 = ${num(n)} bırakıyor; blok yine uzunluğunun dediği yerde biter.`);
    const d = p + BLOCK;
    const cut = d + n > len ? t(` The data would end at ${hx(d + n)}, but the file ends at ${hx(len)}: it is ${size(t, d + n - len)} short.`, ` Veri ${hx(d + n)} konumunda bitmeli, ama dosya ${hx(len)} konumunda bitiyor: ${size(t, d + n - len)} eksik.`) : '';
    B.step(p + 8, 4, sum + fit + cut);
    return { d, n, w, h };
  };
  /** The width arithmetic for one image row in pixel mode `m`. */
  const pixels3 = (w: number, m: number) => {
    const u = t(`Width ${num(w)} units of 16 bits`, `Genişlik 16 bitlik ${num(w)} birim`);
    if (m === 0) return u + t(`, 4 pixels each at 4 bits: ${num(w)} × 4 = ${num(w * 4)} pixels per row.`, `; 4 bitte her biri 4 piksel: satır başına ${num(w)} × 4 = ${num(w * 4)} piksel.`);
    if (m === 1) return u + t(`, 2 pixels each at 8 bits: ${num(w)} × 2 = ${num(w * 2)} pixels per row.`, `; 8 bitte her biri 2 piksel: satır başına ${num(w)} × 2 = ${num(w * 2)} piksel.`);
    if (m === 2) return u + t(`, one pixel each at 16 bits: ${num(w)} pixels per row.`, `; 16 bitte her biri bir piksel: satır başına ${num(w)} piksel.`);
    if (m === 3) {
      const k = (w * 2) % 3;
      return u + t(`, ${num(w * 2)} bytes; at 3 bytes a pixel that is ${num(w * 2)} / 3 = ${num(Math.floor((w * 2) / 3))} pixels per row`, `, ${num(w * 2)} byte; piksel başına 3 byte ile satır başına ${num(w * 2)} / 3 = ${num(Math.floor((w * 2) / 3))} piksel`)
        + (k ? t(`, with ${size(t, k)} left over.`, `; ${size(t, k)} artar.`) : '.');
    }
    return u + t('; this pixel mode has no fixed number of pixels per unit.', '; bu piksel modunda birim başına sabit piksel sayısı yok.');
  };

  let p = 8;
  let pal: { d: number; n: number; w: number; h: number } | null = null;
  /** Entry `i` of the first CLUT is in the CLUT data that is there: inside the block's length and the file. */
  const entry = (i: number) => !!pal && pal.h > 0 && i < pal.w && pal.d + i * 2 + 2 <= Math.min(len, pal.d + pal.n);
  if (clut) {
    pal = head(p, true);
    if (!pal) return;
    if (entry(0)) B.step(pal.d, 2, t(`The first colour, entry 0 at ${hx(pal.d)}, is ${colour(r.u16(pal.d))}.`, `İlk renk, ${hx(pal.d)} konumundaki 0. girdi; değeri ${colour(r.u16(pal.d))}.`));
    p = pal.d + pal.n;
  }
  const img = head(p, false);
  if (!img) return;
  const { d, n, w, h } = img;
  const row = w * 2;
  if (!row || !h) return B.step(p + 8, 4, t('The image has no pixels, so there is nothing more to read.', 'Görüntüde piksel yok; okunacak başka bir şey yok.'));
  // the size step already said the pixels are missing
  if (d >= len) return;

  const lookup = (i: number) => {
    if (mode > 1) return '';
    if (pal && !i && entry(0)) return t(` In the first CLUT, index 0 is the colour read at ${hx(pal.d)}; the image does not say which CLUT the draw command uses.`, ` İlk CLUT’ta 0 dizini ${hx(pal.d)} konumunda okunan renktir; görüntü, çizim komutunun hangi CLUT’u kullandığını söylemez.`);
    if (!pal) return t(' The flags name no CLUT block, so this file gives the index no colour.', ' Bayraklar CLUT bloğu belirtmiyor; bu dosya dizine bir renk vermiyor.');
    if (i >= pal.w) return t(` Index ${i} is past the ${num(pal.w)} colours of a CLUT.`, ` ${i} dizini bir CLUT’taki ${num(pal.w)} rengin dışında.`);
    if (!entry(i)) return t(` Entry ${i} of the first CLUT is not in this file’s CLUT data.`, ` İlk CLUT’un ${i}. girdisi bu dosyadaki CLUT verisinde yok.`);
    return '';
  };
  const v = b[d]!;
  if (mode === 0) B.step(d, 1, t(`The first byte, ${hex(d, 1)}, holds the two leftmost pixels of the top row: the low nibble, ${v & 15}, is the first pixel’s index, the high nibble, ${v >> 4}, the second’s.`, `İlk byte (${hex(d, 1)}) üst satırın en soldaki iki pikselini taşır: alt yarım byte (${v & 15}) ilk pikselin dizini, üst yarım byte (${v >> 4}) ikincinin.`) + lookup(v & 15));
  else if (mode === 1) B.step(d, 1, t(`The first byte, ${hex(d, 1)}, is the top-left pixel’s index, ${v}.`, `İlk byte (${hex(d, 1)}) sol üst pikselin dizini: ${v}.`) + lookup(v));
  else if (mode === 2 && d + 2 <= len) B.step(d, 2, t(`The top-left pixel is one 16-bit colour, ${colour(r.u16(d))}.`, `Sol üst piksel 16 bitlik tek bir renk: ${colour(r.u16(d))}.`));
  else if (mode === 3 && d + 3 <= len) B.step(d, 3, t(`The top-left pixel is the bytes ${hex(d, 3)}: red, green, blue, so #${hex(d, 3).replace(/ /g, '')}.`, `Sol üst piksel ${hex(d, 3)} byte’ları: kırmızı, yeşil, mavi; yani #${hex(d, 3).replace(/ /g, '')}.`));
  else if (mode > 3) B.step(d, Math.min(2, len - d), t('This walk does not decode pixels in this mode.', 'Bu okuma bu moddaki pikselleri çözmez.'));
  // the CLUT colour of the first index; the image does not say which CLUT it uses
  const i = mode === 0 ? v & 15 : v;
  if (pal && mode <= 1 && i && entry(i)) B.step(pal.d + i * 2, 2, t(`The image does not say which CLUT it uses; the draw command picks one. In the first CLUT, index ${i} is at ${hx(pal.d)} + ${i} × 2 = ${hx(pal.d + i * 2)}: ${colour(r.u16(pal.d + i * 2))}.`, `Görüntü hangi CLUT’u kullandığını söylemez; onu çizim komutu seçer. İlk CLUT’ta ${i} dizini ${hx(pal.d)} + ${i} × 2 = ${hx(pal.d + i * 2)} konumunda: ${colour(r.u16(pal.d + i * 2))}.`));

  const last = d + (h - 1) * row;
  const q = d + n;
  if (last + row > len) {
    const k = Math.floor((len - d) / row);
    B.step(d, len - d, t(`The file ends at ${hx(len)}, ${size(t, len - d)} into the pixels: ${num(k)} of the ${num(h)} rows are whole, the rest are missing.`, `Dosya ${hx(len)} konumunda, pikseller başladıktan ${size(t, len - d)} sonra bitiyor: ${num(h)} satırın ${num(k)} tanesi tam, gerisi eksik.`));
  } else if (h > 1) {
    B.step(last, row, t(`The last row, row ${num(h - 1)}, starts at ${hx(d)} + ${num(h - 1)} × ${num(row)} = ${hx(last)} and ends at ${hx(last + row)}`, `Son satır (${num(h - 1)}. satır) ${hx(d)} + ${num(h - 1)} × ${num(row)} = ${hx(last)} konumunda başlar ve ${hx(last + row)} konumunda biter`)
      + (last + row === len ? t(', the end of the file.', '; dosyanın sonu da orası.') : '.'));
  }
  if (q < len) B.step(q, len - q, t(`The image block ends at ${hx(q)}; a TIM ends there, so the ${size(t, len - q)} after it lie outside the block.`, `Görüntü bloğu ${hx(q)} konumunda biter; bir TIM orada sona erer, ardındaki ${size(t, len - q)} bloğun dışında kalır.`));
}
