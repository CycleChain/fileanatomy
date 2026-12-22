import { at, by, hx, reader } from '../core/bytes';
import { seq, size } from '../core/model';
import type { Builder } from '../core/model';
import { BGR, BGRA, RGB555 } from '../core/raster';
import type { Raster } from '../core/raster';
import { HEADERS, dib, nums, stride } from './bmp';
import { png } from './png';

const MAX_IMAGES = 1024;
/** Directory entries told one by one in the tour; the rest are one step. */
const TOUR_ENTRIES = 6;

/** Lets a parser written for a whole file map an embedded image at `base`. */
const shifted = (B: Builder, base: number, prefix: string): Builder => ({
  t: B.t,
  group: (name) => B.group(prefix + name),
  bad: (how) => B.bad(how),
  partial: (say) => B.partial(say),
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
  tour(b, B);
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
      ['c', 1, 'hdr', t('Palette colours', 'Palet renkleri'), (x) => (Number(x) ? String(x) : t('0 · no palette, or 256 or more colours', '0 · palet yok ya da 256 veya daha çok renk'))],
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
    if (size && off + size > b.length) B.short(b.length);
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

/** The read-order tour: the directory, the entry a reader would pick, then that image as a PNG or as a DIB with its AND mask. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = nums(t);
  if (len < 6) return B.step(0, len, t(`The file is only ${size(t, len)} long; the reserved word, the type and the image count need 6.`, `Dosya yalnızca ${size(t, len)}; ayrılmış alan, tür ve görüntü sayısı için 6 byte gerekir.`));
  const res = r.u16(0);
  const type = r.u16(2);
  const cur = type === 2;
  if (res || (type !== 1 && type !== 2))
    return B.step(0, 4, t(`Read the first 4 bytes: reserved ${res} and type ${type}. An icon has 0 and 1, a cursor 0 and 2, so this is neither and this walk stops.`, `İlk 4 byte’ı oku: ayrılmış ${res}, tür ${type}. Simgede 0 ve 1, imleçte 0 ve 2 olur; bu ikisi de değil, okuma burada durur.`));
  B.step(0, 4, cur
    ? t('Read the first 4 bytes: reserved 0 and type 2, a cursor. A directory of images follows; each entry also gives the hotspot, the pixel that does the clicking.', 'İlk 4 byte’ı oku: ayrılmış 0, tür 2, yani imleç. Ardından görüntü dizini gelir; her kayıt tıklamayı yapan pikseli, etkin noktayı da verir.')
    : t('Read the first 4 bytes: reserved 0 and type 1, an icon. A directory follows; one icon file can hold the same picture at several sizes and depths.', 'İlk 4 byte’ı oku: ayrılmış 0, tür 1, yani simge. Ardından dizin gelir; bir simge dosyası aynı resmi birkaç boyut ve derinlikte tutabilir.'));
  const n = r.u16(4);
  const dirEnd = 6 + n * 16;
  const whole = Math.min(n, Math.floor((len - 6) / 16));
  B.step(4, 2, !n
    ? t('The image count is 0: there is no image to show.', 'Görüntü sayısı 0: gösterilecek görüntü yok.')
    : t(`${num(n)} image${n > 1 ? 's' : ''}: the directory of 16-byte entries runs from 0x6 to 6 + ${num(n)} × 16 = ${hx(dirEnd)}.`, `${num(n)} görüntü: 16 byte’lık kayıtlardan oluşan dizin 0x6 konumundan 6 + ${num(n)} × 16 = ${hx(dirEnd)} konumuna kadar sürer.`)
      + (whole < n ? t(` The file ends at ${hx(len)}, so only ${num(whole)} entr${whole === 1 ? 'y is' : 'ies are'} whole.`, ` Dosya ${hx(len)} konumunda bitiyor; yalnızca ${num(whole)} kayıt tam.`) : ''));
  if (!n || !whole) return;

  const entry = (i: number) => {
    const p = 6 + i * 16;
    return { p, w: b[p]! || 256, h: b[p + 1]! || 256, zero: !b[p] || !b[p + 1], c: b[p + 2]!, x: r.u16(p + 4), y: r.u16(p + 6), size: r.u32(p + 8), off: r.u32(p + 12) };
  };
  // a single leftover entry is told in full rather than as "entries 7 to 7"
  const told = whole > TOUR_ENTRIES + 1 ? TOUR_ENTRIES : whole;
  for (let i = 0; i < told; i++) {
    const e = entry(i);
    B.step(e.p, 16, t(`Entry ${i + 1} at ${hx(e.p)}: ${e.w}×${e.h} pixels${e.zero ? ' (a stored 0 means 256)' : ''}, `, `${i + 1}. kayıt (${hx(e.p)}): ${e.w}×${e.h} piksel${e.zero ? ' (saklanan 0, 256 demektir)' : ''}, `)
      + (e.c ? t(`${e.c} palette colours, `, `paletinde ${e.c} renk, `) : t('colour count 0 (no palette, or 256 or more colours), ', 'renk sayısı 0 (palet yok ya da 256 veya daha çok renk), '))
      + (cur ? t(`hotspot (${e.x}, ${e.y})`, `etkin nokta (${e.x}, ${e.y})`)
        : e.y ? t(`${e.x} plane${e.x === 1 ? '' : 's'}, ${e.y} bits per pixel`, `${e.x} düzlem, piksel başına ${e.y} bit`)
        : t(`${e.x} plane${e.x === 1 ? '' : 's'} and bit count 0, so the image header gives the depth`, `${e.x} düzlem ve bit sayısı 0; derinliği görüntü başlığı verir`))
      + t(`; its ${size(t, e.size)} start at ${hx(e.off)}.`, `; ${size(t, e.size)} verisi ${hx(e.off)} konumunda başlar.`)
      + (e.size && e.off + e.size > len ? t(` The file ends at ${hx(len)}, before that data does.`, ` Dosya bu veri bitmeden, ${hx(len)} konumunda bitiyor.`) : ''));
  }
  if (told < whole) B.step(6 + told * 16, (whole - told) * 16, t(`Entries ${told + 1} to ${whole} read the same way, 16 bytes each.`, `${told + 1}. kayıttan ${whole}. kayda kadar hepsi aynı biçimde okunur, her biri 16 byte.`));

  // largest size first, then the most bits per pixel; a cursor entry has no depth, so size alone decides
  let k = 0;
  for (let i = 1; i < whole; i++) {
    const a = entry(i);
    const z = entry(k);
    if (a.w * a.h > z.w * z.h || (a.w * a.h === z.w * z.h && !cur && a.y > z.y)) k = i;
  }
  const e = entry(k);
  const { off } = e;
  const dw = e.w;
  const dh = e.h;
  let say = whole === 1
    ? t(`There is one image, so a reader takes entry 1 and follows its offset to ${hx(off)}.`, `Tek görüntü var; okuyucu 1. kaydı alır ve ofsetini izleyerek ${hx(off)} konumuna gider.`)
    : t(`Pick one image: a reader takes the size closest to what it will draw${cur ? '' : '; among images of that size Windows picks the colour depth that best fits the display'}. The largest here is entry ${k + 1}, ${dw}×${dh}${!cur && e.y ? ` at ${e.y} bits` : ''}; follow its offset to ${hx(off)}.`, `Bir görüntü seç: okuyucu çizeceği boyuta en yakın olanı alır${cur ? '' : '; aynı boyutta birden çok görüntü varsa Windows ekranın renk derinliğine en uygun olanı seçer'}. Buradaki en büyüğü ${k + 1}. kayıt, ${dw}×${dh}${!cur && e.y ? `, ${e.y} bit` : ''}; ofsetini izleyerek ${hx(off)} konumuna git.`);
  if (off >= len) return B.step(e.p + 12, 4, say + t(` That is past the end of the file at ${hx(len)}: the image is missing.`, ` Bu, ${hx(len)} konumunda biten dosyanın dışında: görüntü yok.`));
  if (off < dirEnd) return B.step(e.p + 12, 4, say + t(` That lies inside the directory, which ends at ${hx(dirEnd)}, so no image starts there.`, ` Bu konum ${hx(dirEnd)} konumunda biten dizinin içinde; orada görüntü başlamaz.`));
  for (let i = 0; i < whole; i++) {
    const o = entry(i);
    if (i !== k && o.off < off + e.size && off < o.off + o.size) {
      say += t(` Entry ${i + 1} points into the same bytes.`, ` ${i + 1}. kayıt da aynı byte’ları gösteriyor.`);
      break;
    }
  }
  if (off + e.size > len) say += t(` Its ${size(t, e.size)} would end at ${hx(off + e.size)}, past the end of the file at ${hx(len)}.`, ` ${size(t, e.size)} verisi ${hx(off + e.size)} konumunda bitmeliydi, ama dosya ${hx(len)} konumunda bitiyor.`);
  B.step(e.p + 12, 4, say);
  const end = Math.min(off + e.size, len);
  const inside = t(` The data ends at ${hx(end)}, inside it.`, ` Veri ${hx(end)} konumunda, bunun içinde bitiyor.`);

  if (off + 8 <= end && at(b, off, '\x89PNG\r\n\x1a\n')) {
    B.step(off, 8, t(`At ${hx(off)} the data starts with 89 50 4E 47 0D 0A 1A 0A: this image is stored as a PNG file of ${size(t, e.size)}, not as a DIB, and has no AND mask. A reader hands those bytes to a PNG decoder.`, `${hx(off)} konumundaki veri 89 50 4E 47 0D 0A 1A 0A ile başlıyor: bu görüntü DIB olarak değil, ${size(t, e.size)} tutan bir PNG dosyası olarak saklanmış ve AND maskesi yok. Okuyucu bu byte’ları bir PNG çözücüsüne verir.`)
      + (off + 33 > end ? t(' The data ends before its IHDR chunk is whole.', ' Veri, IHDR bloğu tamamlanmadan bitiyor.') : ''));
    if (off + 33 > end) return;
    const v = new DataView(b.buffer, b.byteOffset, len);
    const ct = r.str(off + 12, 4);
    if (ct !== 'IHDR') return B.step(off + 8, 8, t(`Its first chunk is ${JSON.stringify(ct)}, not IHDR, so a PNG decoder stops.`, `İlk bloğu IHDR değil, ${JSON.stringify(ct)}; PNG çözücüsü durur.`));
    const pw = v.getUint32(off + 16);
    const ph = v.getUint32(off + 20);
    return B.step(off + 8, 25, t(`Its IHDR at ${hx(off + 8)} gives ${num(pw)}×${num(ph)}, bit depth ${b[off + 24]}, colour type ${b[off + 25]}`, `${hx(off + 8)} konumundaki IHDR bloğu ${num(pw)}×${num(ph)}, bit derinliği ${b[off + 24]}, renk tipi ${b[off + 25]} veriyor`)
      + (pw === dw && ph === dh ? t(', as the directory says.', '; dizindeki değerle aynı.') : t(`; the directory says ${dw}×${dh}.`, `; dizin ise ${dw}×${dh} diyor.`)));
  }

  if (end - off < 4) return B.step(off, end - off, t(`Only ${size(t, end - off)} here, too few for an image header.`, `Burada yalnızca ${size(t, end - off)} var; görüntü başlığı için çok az.`));
  const hs = r.u32(off);
  const core = hs === 12;
  if (!HEADERS[hs]) return B.step(off, 4, t(`No PNG signature at ${hx(off)}, so this should be a DIB starting with its header size, but ${num(hs)} is not one any version uses; this walk stops.`, `${hx(off)} konumunda PNG imzası yok; burası başlık boyutuyla başlayan bir DIB olmalıydı, ama ${num(hs)} hiçbir sürümün kullandığı bir boyut değil; okuma burada durur.`));
  const hdr = core ? 12 : 20;
  B.step(off, 4, t(`No PNG signature at ${hx(off)}, so the image is a DIB: it starts with its header size, ${hs} (${HEADERS[hs]}), with no 14-byte file header before it.`, `${hx(off)} konumunda PNG imzası yok; görüntü bir DIB: önünde 14 byte’lık dosya başlığı olmadan, başlık boyutuyla (${hs}, ${HEADERS[hs]}) başlar.`)
    + (off + hdr > end ? inside : ''));
  if (off + hdr > end) return;
  const w = core ? r.u16(off + 4) : Math.max(0, r.u32(off + 4) | 0);
  const hr = core ? r.u16(off + 6) : r.u32(off + 8) | 0;
  const h = Math.floor(Math.abs(hr) / 2);
  const top = hr < 0;
  B.step(off + 4, core ? 4 : 8, t(`Width ${num(w)}, height ${num(hr)}: the height counts the colour (XOR) image and the AND mask together, so the picture has ${num(Math.abs(hr))} / 2 = ${num(h)} rows`, `Genişlik ${num(w)}, yükseklik ${num(hr)}: yükseklik renk (XOR) görüntüsünü ve AND maskesini birlikte sayar; resim ${num(Math.abs(hr))} / 2 = ${num(h)} satırdır`)
    + (Math.abs(hr) & 1 ? t(' (rounded down)', ' (aşağı yuvarlanmış)') : '')
    + (w === dw && h === dh ? t(', as the directory says.', '; dizindeki değerle aynı.') : t(`; the directory says ${dw}×${dh}.`, `; dizin ise ${dw}×${dh} diyor.`))
    + (!w || !h ? t(' There are no pixels to read.', ' Okunacak piksel yok.') : ''));
  if (!w || !h) return;
  const planes = r.u16(off + (core ? 8 : 12));
  const bpp = r.u16(off + (core ? 10 : 14));
  const comp = core ? 0 : r.u32(off + 16);
  const okDepth = [1, 2, 4, 8, 16, 24, 32].includes(bpp);
  B.step(off + (core ? 8 : 12), core ? 4 : 8, t(`${planes} plane${planes === 1 ? '' : 's'}, ${bpp} bit${bpp === 1 ? '' : 's'} per pixel${core ? '' : `, compression ${comp}`}.`, `${planes} düzlem, piksel başına ${bpp} bit${core ? '' : `, sıkıştırma ${comp}`}.`)
    + (comp ? t(' This walk only lays out uncompressed icon bitmaps, so it stops here.', ' Bu okuma yalnızca sıkıştırmasız simge bit eşlemlerini çözümler; burada durur.')
      : !okDepth ? t(' That is not a depth this walk can lay out, so it stops here.', ' Bu, bu okumanın çözümleyebildiği bir derinlik değil; burada durur.') : ''));
  if (comp || !okDepth) return;

  let xo = off + hs;
  if (xo > end) return B.step(off, end - off, t(`The ${hs}-byte header would end at ${hx(xo)}, but the data ends at ${hx(end)}, inside it.`, `${hs} byte’lık başlık ${hx(xo)} konumunda bitmeliydi, ama veri ${hx(end)} konumunda, başlığın içinde bitiyor.`));
  if (bpp <= 8) {
    const used = !core && hs >= 36 && off + 36 <= end ? r.u32(off + 32) : 0;
    const n = Math.min(used || 2 ** bpp, 2 ** 24);
    const es = core ? 3 : 4;
    const qe = xo + n * es;
    B.step(xo, Math.min(n * es, end - xo), t(`The colour table at ${hx(xo)}: ${num(n)} entries of ${es} bytes, so it ends at ${hx(xo)} + ${num(n)} × ${es} = ${hx(qe)}.`, `${hx(xo)} konumundaki renk tablosu: ${es} byte’lık ${num(n)} kayıt; ${hx(xo)} + ${num(n)} × ${es} = ${hx(qe)} konumunda biter.`) + (qe > end ? inside : ''));
    if (qe > end) return;
    xo = qe;
  }
  const xs = stride(w, bpp);
  const xe = xo + xs * h;
  let alpha = '';
  let seen = false;
  if (bpp === 32 && xe <= end) {
    for (let i = xo + 3; !seen && i < xe; i += 4) seen = b[i] !== 0;
    alpha = seen ? t(' Some alpha bytes are not 0, so they give the transparency.', ' Bazı alfa byte’ları 0 değil; saydamlığı onlar verir.') : t(' Every alpha byte is 0, so the transparency comes from the AND mask.', ' Bütün alfa byte’ları 0; saydamlık AND maskesinden gelir.');
  }
  B.step(xo, Math.min(xs * h, end - xo), t(`The XOR (colour) image at ${hx(xo)}: ${num(h)} rows of floor((${bpp} × ${num(w)} + 31) / 32) × 4 = ${num(xs)} bytes, ${top ? 'top' : 'bottom'} row first, ending at ${hx(xo)} + ${num(h)} × ${num(xs)} = ${hx(xe)}.`, `${hx(xo)} konumundaki XOR (renk) görüntüsü: floor((${bpp} × ${num(w)} + 31) / 32) × 4 = ${num(xs)} byte’lık ${num(h)} satır; önce en ${top ? 'üst' : 'alt'} satır gelir ve ${hx(xo)} + ${num(h)} × ${num(xs)} = ${hx(xe)} konumunda biter.`)
    + alpha + (xe > end ? inside : xe === end ? t(' The entry’s data ends right there, so it has no AND mask.', ' Kaydın verisi tam orada bitiyor; AND maskesi yok.') : ''));
  if (xe >= end) return;
  const as = stride(w, 1);
  const ae = xe + as * h;
  const stop = off + e.size;
  B.step(xe, Math.min(as * h, end - xe), t(`Then the AND mask: 1 bit per pixel, floor((${num(w)} + 31) / 32) × 4 = ${num(as)} bytes per row, ${num(h)} × ${num(as)} = ${size(t, as * h)} from ${hx(xe)} to ${hx(ae)}.`, `Ardından AND maskesi: piksel başına 1 bit, satır başına floor((${num(w)} + 31) / 32) × 4 = ${num(as)} byte, ${hx(xe)} konumundan ${hx(ae)} konumuna ${num(h)} × ${num(as)} = ${size(t, as * h)}.`)
    + (seen ? t(' Normal drawing uses the alpha bytes, but the mask must still be there.', ' Normal çizim alfa byte’larını kullanır, ama maske yine de bulunmalıdır.')
      : t(' A set bit makes its pixel transparent where the XOR colour is black; any other colour is XORed with the screen.', ' Biti 1 olan piksel, XOR rengi siyahsa saydamdır; başka bir renk ekranla XOR’lanır.'))
    + (ae > end ? t(` But the data ends at ${hx(end)}: the mask is cut short.`, ` Ama veri ${hx(end)} konumunda bitiyor: maske eksik.`)
      : ae === stop ? t(` That is exactly where the entry’s ${size(t, e.size)} end.`, ` Kaydın verdiği ${size(t, e.size)} tam orada biter.`)
      : t(` The entry gives ${size(t, e.size)}, so ${size(t, stop - ae)} after the mask are not part of the image.`, ` Kayıt ${size(t, e.size)} veriyor; maskeden sonraki ${size(t, stop - ae)} görüntünün parçası değil.`)));
}
