import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

/** RLE packets mapped one by one; the rest of the pixel data is one field. */
const MAX_PACKETS = 2_000;
/** File header (12 bytes) plus information header (16 bytes); the colour table starts here. */
const HDR = 28;
const RLE = 0x7dde;

/** Image type codes from the specification: [English, Turkish, bytes per colour table entry]. */
const TYPES: Record<number, [string, string, number]> = {
  0x433c: ['RGB888', 'RGB888', 0],
  0xe5c5: ['RGB565', 'RGB565', 0],
  0x1e53: ['RGB332', 'RGB332', 0],
  0xb895: ['16 fixed colours', '16 sabit renk', 0],
  0x7daa: ['black and white', 'siyah beyaz', 0],
  0x4952: ['indexed, RGB888 colour table', 'indeksli, RGB888 renk tablosu', 3],
  0x4947: ['indexed, RGB565 colour table', 'indeksli, RGB565 renk tablosu', 2],
  0x4942: ['indexed, RGB332 colour table', 'indeksli, RGB332 renk tablosu', 1],
};

const typeName = (t: T, x: number) => {
  const k = TYPES[x];
  return `${hx(x)} (${k ? t(k[0], k[1]) : t('unknown', 'bilinmiyor')})`;
};

/** "PIF\0", a known image type, a bit depth of 1 to 24, a non-zero size and a known compression. */
export function pifMatch(b: Uint8Array) {
  if (b.length < HDR || !at(b, 0, 'PIF\0')) return false;
  const r = reader(b, true);
  const bpp = r.u16(14);
  return r.u16(12) in TYPES && bpp >= 1 && bpp <= 24 && r.u16(16) > 0 && r.u16(18) > 0 && [0, RLE].includes(r.u16(26));
}

export function pif(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);

  B.group(t('File header', 'Dosya başlığı'));
  if (b.length < 4) {
    if (b.length) B.add(0, b.length, 'sig', t('Signature', 'İmza'), '');
    return B.short(b.length);
  }
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'PIF\\0', t('The letters "PIF" and a zero byte.', '"PIF" harfleri ve bir sıfır byte’ı.'));
  const f = seq(r, B, 4, [
    ['size', 4, 'len', t('File size', 'Dosya boyutu'), (x) => by(x), t('Size of the whole file, from the signature to the last pixel.', 'Tüm dosyanın imzadan son piksele kadar boyutu.')],
    ['off', 4, 'hdr', t('Pixel data offset', 'Piksel verisi ofseti'), (x) => hx(x), t('Where the pixel data starts; 0x1C when there is no colour table.', 'Piksel verisinin başladığı yer; renk tablosu yoksa 0x1C.')],
  ]);
  if (f._end < 12) return B.short(b.length);
  const size = Number(f.size);
  const off = Number(f.off);

  B.group(t('Information header', 'Bilgi başlığı'));
  let type = 0;
  const h = seq(r, B, 12, [
    ['type', 2, 'hdr', t('Image type', 'Görüntü türü'), (x) => typeName(t, (type = Number(x))), t('A 16-bit code for how pixels are stored: direct RGB888, RGB565 or RGB332, 16 fixed colours, black and white, or indexes into a colour table.', 'Piksellerin nasıl saklandığını söyleyen 16 bitlik kod: doğrudan RGB888, RGB565 ya da RGB332, 16 sabit renk, siyah beyaz ya da renk tablosuna indeks.')],
    ['bpp', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), (x) => `${x} bit`, t('Pixels smaller than a byte are packed from the least significant bit up and never cross a byte boundary.', 'Bir byte’tan küçük pikseller en düşük bitten başlayarak paketlenir ve byte sınırını aşmaz.')],
    ['w', 2, 'len', t('Width', 'Genişlik'), (x) => `${x} px`],
    ['h', 2, 'len', t('Height', 'Yükseklik'), (x) => `${x} px`],
    ['img', 4, 'len', t('Image size', 'Görüntü boyutu'), (x) => by(x), t('Bytes of pixel data as stored, after compression.', 'Piksel verisinin saklandığı hâliyle, sıkıştırmadan sonraki byte sayısı.')],
    ['ct', 2, 'len', t('Colour table size', 'Renk tablosu boyutu'), (x) => {
      const e = TYPES[type]?.[2];
      return e ? `${by(x)} (${t(`${Math.floor(Number(x) / e)} colours`, `${Math.floor(Number(x) / e)} renk`)})` : by(x);
    }, t('Bytes in the colour table; zero unless the image type is indexed.', 'Renk tablosundaki byte sayısı; görüntü türü indeksli değilse sıfır.')],
    ['comp', 2, 'hdr', t('Compression', 'Sıkıştırma'), (x) => (Number(x) === RLE ? '0x7DDE (RLE)' : Number(x) === 0 ? t('0 (none)', '0 (yok)') : `${hx(x)} (${t('unknown', 'bilinmiyor')})`), t('0x7DDE means run-length encoded pixel data; 0 means raw pixels.', '0x7DDE piksel verisinin run-length kodlu olduğunu, 0 ham piksel olduğunu belirtir.')],
  ]);
  if (size > b.length && h._end >= HDR) B.short(b.length);
  if (h._end < HDR) return B.short(b.length);
  const [ct, img, bpp, comp] = [h.ct, h.img, h.bpp, h.comp].map(Number) as number[];

  // colour table at 0x1C, pixel data where the offset says (or right after the table when the offset is out of range)
  const ctEnd = Math.min(HDR + ct!, b.length);
  const start = off >= HDR && off <= b.length ? off : ctEnd;
  if (off > b.length) B.short(b.length);
  if (ct) {
    const n = Math.min(ctEnd, start) - HDR;
    if (n > 0) {
      B.group(t('Colour table', 'Renk tablosu'));
      B.add(HDR, n, 'dat', t('Colour table', 'Renk tablosu'), by(ct!), t('Colours that indexed pixels point to, each RGB888 (3 bytes), RGB565 (2) or RGB332 (1) as the image type says.', 'İndeksli piksellerin gösterdiği renkler; görüntü türüne göre her biri RGB888 (3 byte), RGB565 (2) ya da RGB332 (1).'));
    }
  }
  const used = Math.max(ctEnd, HDR);
  if (start > used) {
    B.add(used, start - used, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(start - used), t('Bytes between the colour table and the pixel data offset.', 'Renk tablosu ile piksel verisi ofseti arasındaki byte’lar.'));
  }

  const end = Math.min(start + img!, b.length);
  if (start + img! > b.length) B.short(b.length);
  if (end > start) {
    B.group(t('Pixel data', 'Piksel verisi'));
    if (comp === RLE) {
      const unit = bpp! > 16 ? 3 : bpp! > 8 ? 2 : 1;
      const u = bpp! < 8 ? 'byte' : t('pixel', 'piksel');
      let p = start;
      let k = 0;
      let rest = -1;
      // pixels (bytes below 8 bit) the header allows; small pixels counted with each row rounded up to a byte
      const max = bpp! < 8 ? Number(h.h) * Math.ceil(Number(h.w) / Math.floor(8 / Math.max(1, bpp!))) : Number(h.w) * Number(h.h);
      let got = 0;
      while (p < end) {
        const c = (b[p]! << 24) >> 24;
        const n = c > 0 ? 1 + unit : c < 0 ? 1 - c * unit : 1;
        got += Math.abs(c);
        if (k++ === MAX_PACKETS) rest = p;
        if (rest < 0) {
          const v = c > 0 ? t(`run: 1 ${u} × ${c}`, `tekrar: 1 ${u} × ${c}`) : c < 0 ? (c === -1 ? t(`1 raw ${u}`, `1 ham ${u}`) : t(`${-c} raw ${u === 'byte' ? 'bytes' : 'pixels'}`, `${-c} ham ${u}`)) : t('0 (invalid)', '0 (geçersiz)');
          B.add(p, Math.min(n, end - p), 'dat', t('RLE packet', 'RLE paketi'), v, t('A signed count byte: positive means the next pixel repeats that many times, negative means that many raw pixels follow. Zero is not allowed, and the packets may not yield more pixels than width × height.', 'İşaretli sayaç byte’ı: pozitifse sonraki piksel o kadar tekrarlanır, negatifse o kadar ham piksel gelir. Sıfıra izin verilmez; paketler genişlik × yükseklikten fazla piksel çıkaramaz.'));
          if (!c || got > max) B.bad();
        }
        p = Math.min(p + n, end);
      }
      if (rest >= 0) B.add(rest, end - rest, 'dat', t('More RLE packets', 'Diğer RLE paketleri'), by(end - rest), t(`Only the first ${MAX_PACKETS} packets are mapped one by one.`, `Yalnızca ilk ${MAX_PACKETS} paket tek tek gösterilir.`));
    } else {
      B.add(start, end - start, 'dat', t('Pixels', 'Pikseller'), t(`${h.w} × ${h.h} × ${bpp} bit`, `${h.w} × ${h.h} × ${bpp} bit`), t('Raw pixels row by row from the top-left corner, little-endian; small pixels are packed from the least significant bit.', 'Sol üst köşeden başlayarak satır satır ham pikseller, little-endian; küçük pikseller en düşük bitten paketlenir.'));
    }
  }

  const tail = Math.max(end, used, start);
  if (tail < b.length) {
    B.group(t('Trailing data', 'Artık veri'));
    B.add(tail, b.length - tail, 'dat', t('Trailing data', 'Artık veri'), by(b.length - tail), t('Bytes after the image data; no PIF field points to them.', 'Görüntü verisinden sonraki byte’lar; hiçbir PIF alanı onları göstermez.'));
    B.trailing();
  }
}
