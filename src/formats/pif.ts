import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';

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
  tour(b, B);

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
  // bytes the raw pixels need; below 8 bit they run on from row to row, the smallest of the packings writers use
  const total = Number(h.w) * Number(h.h);
  const need = bpp! < 8 ? Math.ceil(total / Math.floor(8 / Math.max(1, bpp!))) : total * (bpp! > 16 ? 3 : bpp! > 8 ? 2 : 1);
  if (end <= start && need) B.short(start);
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
      let lost = false;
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
        lost = p + n > end;
        p = Math.min(p + n, end);
      }
      if (lost || got < (bpp! < 8 ? need : total)) B.short(end);
      if (rest >= 0) B.add(rest, end - rest, 'dat', t('More RLE packets', 'Diğer RLE paketleri'), by(end - rest), t(`Only the first ${MAX_PACKETS} packets are mapped one by one.`, `Yalnızca ilk ${MAX_PACKETS} paket tek tek gösterilir.`));
    } else {
      const few = comp === 0 && end - start < need;
      if (few) B.short(end);
      B.add(start, end - start, 'dat', t('Pixels', 'Pikseller'), `${h.w} × ${h.h} × ${bpp} bit` + (few ? t(` · ${end - start} of ${need} byte`, ` · ${need} byte’ın ${end - start} byte’ı`) : ''), t('Raw pixels row by row from the top-left corner, little-endian; small pixels are packed from the least significant bit.', 'Sol üst köşeden başlayarak satır satır ham pikseller, little-endian; küçük pikseller en düşük bitten paketlenir.'));
    }
  }

  const tail = Math.max(end, used, start);
  if (tail < b.length) {
    B.group(t('Trailing data', 'Artık veri'));
    B.add(tail, b.length - tail, 'dat', t('Trailing data', 'Artık veri'), by(b.length - tail), t('Bytes after the image data; no PIF field points to them.', 'Görüntü verisinden sonraki byte’lar; hiçbir PIF alanı onları göstermez.'));
    B.trailing();
  }
}

/** RLE packets the tour shows one by one before it sums up the rest. */
const SHOW = 6;

/** The read-order tour: the 28 header bytes in order, the colour table at 0x1C, then a seek to the pixel data offset for the rows or the RLE packets. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const r = reader(b, true);
  B.step(0, 4, t('Check the first 4 bytes: “PIF” and a zero byte mark a PIF image. A 12-byte file header and a 16-byte information header follow, 28 bytes in all.', 'İlk 4 byte’ı denetle: “PIF” ve bir sıfır byte’ı PIF görüntüsünü belirtir. Ardından 12 byte’lık dosya başlığı ve 16 byte’lık bilgi başlığı gelir; toplam 28 byte.')
    + (at(b, 0, 'PIF\0') ? '' : t(' These bytes are not that signature.', ' Bu byte’lar o imza değil.')));
  if (len < HDR) return B.step(0, len, t(`The file is only ${size(t, len)} long and ends inside the 28 header bytes: there is nothing more to read.`, `Dosya yalnızca ${size(t, len)} ve 28 byte’lık başlığın içinde bitiyor: okunacak başka bir şey yok.`));

  const fs = r.u32(4);
  B.step(4, 4, fs === len
    ? t(`The file size at 0x4 is ${fs} bytes, the real length of the file.`, `0x4 konumundaki dosya boyutu ${fs} byte; dosyanın gerçek uzunluğu da bu.`)
    : fs > len ? t(`The file size at 0x4 says ${fs} bytes, but the file has ${len}: it is ${size(t, fs - len)} shorter than the header says.`, `0x4 konumundaki dosya boyutu ${fs} byte diyor, ama dosya ${len} byte: başlığın söylediğinden ${size(t, fs - len)} kısa.`)
    : t(`The file size at 0x4 says ${fs} bytes, but the file has ${len}: the last ${size(t, len - fs)} lie outside what the header counts.`, `0x4 konumundaki dosya boyutu ${fs} byte diyor, ama dosya ${len} byte: son ${size(t, len - fs)} başlığın saydığı alanın dışında.`));

  const off = r.u32(8);
  const type = r.u16(12);
  const k = TYPES[type];
  const e = k?.[2] ?? 0;
  B.step(8, 4, t(`Note the pixel data offset at 0x8, ${hx(off)}: a reader seeks there for the pixels`, `0x8 konumundaki piksel verisi ofsetini not et: ${hx(off)}. Okuyucu`)
    + (e ? t(' after it has read the colour table.', ' renk tablosunu okuduktan sonra pikseller için oraya atlar.') : t('.', ' pikseller için oraya atlar.'))
    + (off > len ? t(` That is past the end of the file at ${hx(len)}.`, ` Bu, ${hx(len)} konumunda biten dosyanın dışında.`) : off < HDR ? t(` That is inside the 28 header bytes.`, ` Bu, 28 byte’lık başlığın içinde.`) : ''));

  B.step(12, 2, t(`Image type ${typeName(t, type)}: `, `Görüntü türü ${typeName(t, type)}: `) + (!k
    ? t('not one of the eight codes the specification defines, so the pixels cannot be told apart.', 'belirtimin tanımladığı sekiz koddan biri değil; pikseller ayırt edilemez.')
    : e ? t(`each pixel is an index into a colour table of ${e}-byte entries.`, `her piksel, girdileri ${e} byte olan bir renk tablosunda indekstir.`)
    : t('each pixel holds its colour directly, with no colour table.', 'her piksel rengini renk tablosu olmadan doğrudan taşır.')));

  const bpp = r.u16(14);
  const ok = bpp >= 1 && bpp <= 24;
  // pixels below 8 bits never cross a byte; above 8 they take 2 or 3 bytes
  const per = bpp < 8 ? Math.floor(8 / Math.max(1, bpp)) : 1;
  const unit = bpp > 16 ? 3 : bpp > 8 ? 2 : 1;
  B.step(14, 2, t(`${bpp} bit${bpp === 1 ? '' : 's'} per pixel: `, `Piksel başına ${bpp} bit: `) + (!ok
    ? t('that is not 1 to 24, so the pixel size is unknown and the pixels cannot be read.', '1 ile 24 arasında değil; piksel boyutu bilinmiyor, pikseller okunamaz.')
    : bpp < 8 ? t(`${per} pixel${per === 1 ? '' : 's'} to a byte, from the least significant bit up, none crossing a byte boundary.`, `en düşük bitten başlayarak byte başına ${per} piksel; hiçbiri byte sınırını aşmaz.`)
    : unit === 1 ? t('each pixel takes 1 byte.', 'her piksel 1 byte tutar.')
    : t(`each pixel takes ${size(t, unit)}, little-endian.`, `her piksel ${size(t, unit)} tutar, little-endian.`)));

  const w = r.u16(16);
  const h = r.u16(18);
  const row = bpp < 8 ? Math.ceil(w / per) : w * unit;
  // small pixels run on from row to row with no padding, as the reference encoder and decoders pack them
  const raw = bpp < 8 ? Math.ceil((w * h) / per) : row * h;
  B.step(16, 4, t(`Width ${w}, height ${h}: ${w} × ${h} = ${w * h} pixels. `, `Genişlik ${w}, yükseklik ${h}: ${w} × ${h} = ${w * h} piksel. `) + (!w || !h
    ? t('The image has no pixels to read.', 'Görüntüde okunacak piksel yok.')
    : bpp < 8 && w % per ? t(`${w} is not a multiple of ${per}, so rows do not end on a byte boundary: the pixels run on from row to row and need ⌈${w} × ${h} / ${per}⌉ = ${size(t, raw)}.`, `${w}, ${per} sayısının katı değil; satırlar byte sınırında bitmez: pikseller satırdan satıra kesintisiz sürer ve ⌈${w} × ${h} / ${per}⌉ = ${size(t, raw)} gerektirir.`)
    : bpp < 8 ? t(`Each row takes ${w} / ${per} = ${size(t, row)}, so uncompressed rows need ${row} × ${h} = ${size(t, raw)}.`, `Her satır ${w} / ${per} = ${size(t, row)} tutar; sıkıştırmasız satırlar ${row} × ${h} = ${size(t, raw)} gerektirir.`)
    : t(`Each row takes ${w} × ${unit} = ${size(t, row)}, so uncompressed rows need ${row} × ${h} = ${size(t, raw)}.`, `Her satır ${w} × ${unit} = ${size(t, row)} tutar; sıkıştırmasız satırlar ${row} × ${h} = ${size(t, raw)} gerektirir.`)));

  const img = r.u32(20);
  B.step(20, 4, t(`The image size at 0x14 says the pixel data, as stored, is ${size(t, img)}.`, `0x14 konumundaki görüntü boyutu, piksel verisinin saklandığı hâliyle ${size(t, img)} olduğunu söyler.`));

  const ct = r.u16(24);
  const n = e ? Math.floor(ct / e) : 0;
  B.step(24, 2, t(`The colour table size at 0x18 is ${size(t, ct)}`, `0x18 konumundaki renk tablosu boyutu ${size(t, ct)}`) + (e
    ? t(`: ${ct} / ${e} = ${n} colour${n === 1 ? '' : 's'}`, `: ${ct} / ${e} = ${n} renk`) + (ct % e ? t(`, with ${size(t, ct % e)} left over.`, `; ${size(t, ct % e)} artıyor.`) : '.')
      + (bpp <= 8 && ok && n < 2 ** bpp ? t(` ${bpp}-bit indexes can name ${2 ** bpp} entries, so some may point past the table.`, ` ${bpp} bitlik indeksler ${2 ** bpp} girdiyi gösterebilir; bazıları tablonun dışına düşebilir.`) : '')
    : ct ? t(', but this image type uses no colour table.', '; ama bu görüntü türü renk tablosu kullanmaz.') : t(': no colour table, as this image type needs none.', ': renk tablosu yok; bu görüntü türünün buna ihtiyacı yok.')));

  const comp = r.u16(26);
  const rle = comp === RLE;
  B.step(26, 2, rle
    ? t(`Compression 0x7DDE: the ${size(t, img)} of pixel data are RLE packets, each a signed count byte and then pixels.`, `Sıkıştırma 0x7DDE: ${size(t, img)} piksel verisi RLE paketleridir; her biri işaretli bir sayaç byte’ı ve ardından piksellerdir.`)
    : comp === 0 ? t(`Compression 0: raw rows. `, `Sıkıştırma 0: ham satırlar. `) + (img === raw
      ? t(`The image size, ${size(t, img)}, is what the rows need.`, `Görüntü boyutu (${size(t, img)}) satırların gerektirdiği kadar.`)
      : t(`The image size says ${size(t, img)}, but the rows need ${size(t, raw)}.`, `Görüntü boyutu ${size(t, img)} diyor, ama satırlar ${size(t, raw)} gerektirir.`))
    : t(`Compression ${hx(comp)} is neither 0 nor 0x7DDE, so the pixels cannot be read.`, `Sıkıştırma ${hx(comp)} ne 0 ne 0x7DDE; pikseller okunamaz.`));
  if ((comp && !rle) || !ok || !k) return;

  const ctEnd = Math.min(HDR + ct, len);
  if (ct) B.step(HDR, ct, t(`Read the colour table at 0x1C, right after the headers: ${size(t, ct)}`, `Başlıkların hemen ardından, 0x1C konumundaki renk tablosunu oku: ${size(t, ct)}`)
    + (HDR + e <= ctEnd && e ? t(`; entry 0 is ${hexes(b, HDR, e)}.`, `; 0. girdi ${hexes(b, HDR, e)}.`) : '.')
    + (HDR + ct > len ? t(` The file ends at ${hx(len)}, before the table does.`, ` Dosya tablodan önce, ${hx(len)} konumunda bitiyor.`) : ''));

  const start = off >= HDR && off <= len ? off : ctEnd;
  const end = Math.min(start + img, len);
  const seek = off === start
    ? t(`Seek to the pixel data offset, ${hx(start)}`, `Piksel verisi ofsetine, ${hx(start)} konumuna atla`)
    : t(`The offset ${hx(off)} cannot be used, so take the pixels right after the colour table, at ${hx(start)}`, `${hx(off)} ofseti kullanılamaz; pikselleri renk tablosunun hemen ardından, ${hx(start)} konumundan al`);
  if (end <= start) return B.step(start < len ? start : 8, start < len ? 1 : 4, seek + t(`: there is no pixel data to read.`, `: okunacak piksel verisi yok.`));

  /** The colour table entry an 8-bit index names, as the reader looks it up. */
  const look = (i: number) => {
    if (!e || bpp > 8) return;
    const o = HDR + i * e;
    B.step(o < ctEnd ? o : HDR, o < ctEnd ? e : Math.max(1, ctEnd - HDR), o + e <= ctEnd
      ? t(`Look up index ${i} in the colour table: entry ${i} at ${hx(o)} is ${hexes(b, o, e)}.`, `İndeks ${i} için renk tablosuna bak: ${hx(o)} konumundaki ${i}. girdi ${hexes(b, o, e)}.`)
      : i >= n ? t(`Index ${i} points past the ${n}-colour table, so it has no colour.`, `İndeks ${i}, ${n} renklik tablonun dışını gösteriyor; rengi yok.`)
      : t(`Look up index ${i} in the colour table: entry ${i} at ${hx(o)} is cut off by the end of the file at ${hx(len)}.`, `İndeks ${i} için renk tablosuna bak: ${hx(o)} konumundaki ${i}. girdi, ${hx(len)} konumundaki dosya sonunda kesiliyor.`));
  };
  const val = (o: number) => o + unit > end ? t('cut off', 'kesik') : unit === 3 ? hexes(b, o, 3) : hx(unit === 2 ? r.u16(o) : b[o]!);

  if (!rle) {
    if (!w || !h) return B.step(start, 1, seek + t(`: with no pixels in the header, there is nothing to read there.`, `: başlıkta piksel olmadığından orada okunacak bir şey yok.`));
    const first = b[start]!;
    B.step(start, row || 1, seek + t(`, and read the first row: ${size(t, row)}.`, ` ve ilk satırı oku: ${size(t, row)}.`));
    B.step(start, unit, bpp < 8
      ? t(`The first byte is ${hx(first)}; its low ${bpp === 1 ? 'bit is' : `${bpp} bits are`} the first pixel: ${hx(first)} & ${hx(2 ** bpp - 1)} = ${first & (2 ** bpp - 1)}.`, `İlk byte ${hx(first)}; en düşük ${bpp} biti ilk pikseldir: ${hx(first)} & ${hx(2 ** bpp - 1)} = ${first & (2 ** bpp - 1)}.`)
      : t(`The first pixel is ${val(start)}.`, `İlk piksel ${val(start)}.`));
    look(bpp < 8 ? first & (2 ** bpp - 1) : first);
    if (h < 2) return;
    const px = (h - 1) * w;
    const lo = bpp < 8 && w % per ? start + Math.floor(px / per) : start + (h - 1) * row;
    const slot = bpp === 3 ? 4 : bpp; // the format's own decoders pack 3-bit pixels as 4-bit ones
    const to = start + raw;
    if (to > end) return B.step(start, end - start, t(`The rows need ${size(t, raw)}, up to ${hx(to)}, but the pixel data ends at ${hx(end)}: ${size(t, to - end)} ${to - end === 1 ? 'is' : 'are'} missing.`, `Satırlar ${hx(to)} konumuna kadar ${size(t, raw)} ister, ama piksel verisi ${hx(end)} konumunda bitiyor: ${size(t, to - end)} eksik.`));
    B.step(lo, to - lo, (lo === start + (h - 1) * row
      ? t(`The last row starts at ${hx(start)} + (${h} − 1) × ${row} = ${hx(lo)}`, `Son satır ${hx(start)} + (${h} − 1) × ${row} = ${hx(lo)} konumunda başlar`)
      : t(`The last row starts with pixel (${h} − 1) × ${w} = ${px}, in byte ${hx(start)} + ⌊${px} / ${per}⌋ = ${hx(lo)} at bit ${(px % per) * slot},`, `Son satır (${h} − 1) × ${w} = ${px} numaralı pikselle, ${hx(start)} + ⌊${px} / ${per}⌋ = ${hx(lo)} konumundaki byte’ın ${(px % per) * slot}. bitinde başlar`))
      + t(` and ends the pixels at ${hx(to)}.`, ` ve pikseller ${hx(to)} konumunda biter.`));
    return;
  }

  const u = bpp < 8 ? t('byte', 'byte') : t('pixel', 'piksel');
  const us = bpp < 8 ? t('bytes', 'byte') : t('pixels', 'piksel');
  const max = bpp < 8 ? raw : w * h;
  const shown: [number, number, number, number][] = [];
  let p = start;
  let count = 0;
  let got = 0;
  let last: [number, number, number, number] = [start, 1, 0, 0];
  while (p < end) {
    const c = (b[p]! << 24) >> 24;
    const m = c > 0 ? 1 + unit : c < 0 ? 1 - c * unit : 1;
    got += Math.abs(c);
    last = [p, m, c, got];
    if (count++ < SHOW) shown.push(last);
    p += m;
  }
  const neg = (c: number) => String(c).replace('-', '−');
  const packet = ([o, m, c, g]: [number, number, number, number], i: number, tail = '') => {
    const head = i ? t(`Packet ${i + 1} at ${hx(o)}: `, `${hx(o)} konumundaki ${i + 1}. paket: `) : seek + t(`, and read packet 1: `, ` ve 1. paketi oku: `);
    const body = c > 0
      ? t(`count ${hx(b[o]!)} = ${c} is positive, so the next ${u}, ${val(o + 1)}, repeats ${c === 1 ? 'once' : `${c} times`}`, `sayaç ${hx(b[o]!)} = ${c} pozitif; sonraki ${u} (${val(o + 1)}) ${c} kez tekrarlanır`)
      : c < 0 ? t(`count ${hx(b[o]!)} = ${neg(c)} is negative, so ${-c} raw ${-c === 1 ? u : us} follow, the first ${val(o + 1)}`, `sayaç ${hx(b[o]!)} = ${neg(c)} negatif; ardından ${-c} ham ${u} gelir, ilki ${val(o + 1)}`)
      : t('a count of 0 is not allowed', '0 sayacına izin verilmez');
    B.step(o, m, head + body + t(`; ${g} ${g === 1 ? u : us} so far.`, `; şimdiye kadar ${g} ${u}.`) + (o + m > end ? t(` The packet is cut off at ${hx(end)}.`, ` Paket ${hx(end)} konumunda kesiliyor.`) : '') + tail);
    if (!i && c && bpp === 8 && o + 1 < end) look(b[o + 1]!);
  };
  const lastShown = count <= SHOW;
  shown.forEach((x, i) => (lastShown && i === count - 1 ? null : packet(x, i)));
  if (!lastShown) {
    const from = shown.at(-1)![0] + shown.at(-1)![1];
    if (last[0] > from) B.step(from, last[0] - from, (count - 1 === SHOW + 1
      ? t(`Read packet ${SHOW + 1} the same way, up to ${hx(last[0])}; with the first ${shown.length} it gives ${got - Math.abs(last[2])} ${us}.`, `${SHOW + 1}. paketi aynı yolla, ${hx(last[0])} konumuna kadar oku; ilk ${shown.length} paketle birlikte ${got - Math.abs(last[2])} ${u} verir.`)
      : t(`Read packets ${SHOW + 1} to ${count - 1} the same way, up to ${hx(last[0])}; with the first ${shown.length} they give ${got - Math.abs(last[2])} ${us}.`, `${SHOW + 1}. ile ${count - 1}. paketleri aynı yolla, ${hx(last[0])} konumuna kadar oku; ilk ${shown.length} paketle birlikte ${got - Math.abs(last[2])} ${u} verirler.`)));
  }
  packet(last, count - 1, t(` That was the last of ${count} packet${count === 1 ? '' : 's'}: they give ${got} ${us}, and ${w} × ${h} needs ${max}`, ` Bu, ${count} paketin sonuncusuydu: ${got} ${u} verirler; ${w} × ${h} için ${max} gerekir`)
    + (bpp < 8 ? t(` (⌈${w} × ${h} / ${per}⌉ bytes)`, ` (⌈${w} × ${h} / ${per}⌉ byte)`) : '')
    + (got === max ? t(', so the image is complete.', '; görüntü tam.') : got < max ? t(`, so ${max - got} are missing.`, `; ${max - got} eksik.`) : t(`, so the packets give ${got - max} too many.`, `; paketler ${got - max} fazla veriyor.`))
    + (start + img > len ? t(` The image size runs past the end of the file at ${hx(len)}.`, ` Görüntü boyutu ${hx(len)} konumundaki dosya sonunu aşıyor.`) : end < len ? t(` The ${size(t, len - end)} after ${hx(end)} are not pixel data.`, ` ${hx(end)} sonrasındaki ${size(t, len - end)} piksel verisi değil.`) : ''));
}

/** Bytes as hex pairs, as they sit in the file. */
const hexes = (b: Uint8Array, o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
