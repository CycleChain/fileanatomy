import { H2, at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { nums } from './bmp';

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
  tour(b, B);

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

/** The read-order tour: the fixed header, the magic and spacing of version 2, the name, then the pixels the header size points at. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const num = nums(t);
  const big = (x: bigint) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  if (len < HDR1) return B.step(0, len, t(`The file is only ${size(t, len)} long; the fixed header needs 20 bytes, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}; sabit başlık 20 byte gerektirir, okunacak bir şey yok.`));
  const [hs, ver, w, h, bpp] = [0, 4, 8, 12, 16].map((o) => r.u32(o)) as [number, number, number, number, number];
  B.step(0, 4, t(`Read the header size, the first 4 bytes, big-endian like every number in the header: ${size(t, hs)}. The brush name ends there and the pixels start there.`, `Başlık boyutunu, ilk 4 byte’ı oku; başlıktaki her sayı gibi big-endian’dır: ${size(t, hs)}. Fırça adı orada biter, pikseller orada başlar.`));
  B.step(4, 4, t(`Version ${ver}: `, `Sürüm ${ver}: `) + (ver === 2 ? t('the magic and the spacing follow the common fields, so the fixed header is 28 bytes.', 'ortak alanlardan sonra sihirli sayı ve aralık gelir; sabit başlık 28 byte’tır.')
    : ver === 1 ? t('the old layout without the magic and the spacing, so the fixed header is 20 bytes.', 'sihirli sayı ve aralık olmayan eski düzen; sabit başlık 20 byte’tır.')
    : ver === 3 ? t('a CinePaint variant of version 2 that gbr.txt describes, where the field at 0x10 is a data format code; this tour follows only versions 1 and 2.', 'gbr.txt’nin anlattığı, 0x10’daki alanın bir veri biçimi kodu olduğu bir CinePaint sürüm 2 türevi; bu tur yalnızca 1 ve 2 sürümlerini izler.')
    : t('gbr.txt describes only versions 1, 2 and 3, so what follows the first 20 bytes has no known layout.', 'gbr.txt yalnızca 1, 2 ve 3 sürümlerini anlatır; ilk 20 byte’tan sonrasının bilinen bir düzeni yok.')));
  const N = BigInt(w) * BigInt(h) * BigInt(bpp);
  B.step(8, 8, t(`Width ${num(w)}, height ${num(h)}: `, `Genişlik ${num(w)}, yükseklik ${num(h)}: `) + (w && h ? t(`${num(w)} × ${num(h)} = ${big(BigInt(w) * BigInt(h))} pixels.`, `${num(w)} × ${num(h)} = ${big(BigInt(w) * BigInt(h))} piksel.`) : t('the brush has no pixels.', 'fırçada piksel yok.')));
  B.step(16, 4, ver === 3 ? t(`Data format ${num(bpp)}: `, `Veri biçimi ${num(bpp)}: `) + (bpp === 18 ? t('16-bit floats, the only code gbr.txt names for version 3.', 'sürüm 3 için gbr.txt’nin andığı tek kod olan 16 bit kayan noktalı sayılar.') : t('gbr.txt names only 18, 16-bit floats, for version 3.', 'gbr.txt sürüm 3 için yalnızca 18’i, 16 bit kayan noktalı sayıları anar.'))
    : bpp === 1 ? t('1 byte per pixel: a greyscale mask that paints in the current colour.', 'Piksel başına 1 byte: o anki renkle boyayan gri tonlamalı bir maske.')
    : bpp === 4 ? t('4 bytes per pixel: red, green, blue and alpha, so the brush paints its own colours.', 'Piksel başına 4 byte: kırmızı, yeşil, mavi ve alfa; fırça kendi renkleriyle boyar.')
    : t(`${num(bpp)} bytes per pixel: the format defines 1 (greyscale) and 4 (RGBA).`, `Piksel başına ${num(bpp)} byte: format 1 (gri tonlamalı) ve 4 (RGBA) tanımlar.`));
  if (ver !== 1 && ver !== 2) return;

  const fixed = ver === 1 ? HDR1 : HDR2;
  if (ver === 2) {
    if (len < HDR2) return B.step(HDR1, 8, t(`The magic and the spacing should fill 0x14 to 0x1C, but the file ends at ${hx(len)}.`, `Sihirli sayı ve aralık 0x14 ile 0x1C arasını doldurmalı, ama dosya ${hx(len)} konumunda bitiyor.`));
    const magic = r.str(HDR1, 4);
    if (magic !== 'GIMP') return B.step(HDR1, 4, t(`The 4 bytes at 0x14 read “${magic.replace(/[^ -~]/g, '.')}”, but a version 2 brush must have “GIMP” there.`, `0x14 konumundaki 4 byte “${magic.replace(/[^ -~]/g, '.')}” diyor, ama sürüm 2 bir fırçada orada “GIMP” olmalı.`));
    B.step(HDR1, 4, t('Check the magic at 0x14: “GIMP”, as a version 2 brush requires.', '0x14 konumundaki sihirli sayıya bak: “GIMP”; sürüm 2 bir fırçanın istediği gibi.'));
    const sp = r.u32(24);
    B.step(24, 4, t(`Spacing ${num(sp)}: by default, stamps along a stroke are ${num(sp)} % of the brush width apart.`, `Aralık ${num(sp)}: varsayılan olarak bir darbedeki damgalar arasındaki uzaklık, fırça genişliğinin yüzde ${num(sp)} kadarıdır.`));
  }
  if (hs < fixed) return B.step(0, 4, t(`The header size, ${size(t, hs)}, is smaller than the ${fixed}-byte fixed header, which the format does not allow: the name and the pixels have no valid place.`, `Başlık boyutu (${size(t, hs)}) ${fixed} byte’lık sabit başlıktan küçük; format buna izin vermez: ad ve pikseller için geçerli bir yer yok.`));

  const nameEnd = Math.min(hs, len);
  const z = b.subarray(fixed, nameEnd).indexOf(0);
  const raw = r.utf(fixed, z < 0 ? nameEnd - fixed : z).replace(/[\0-\x1f\x7f]/g, '');
  const cps = Array.from(raw);
  const name = cps.length > 40 ? cps.slice(0, 40).join('') + '…' : raw;
  const span = t(`The name fills ${hx(fixed)} up to the header size, ${num(hs)} − ${fixed} = ${size(t, hs - fixed)}`, `Ad ${hx(fixed)} konumundan başlık boyutuna kadar uzanır, ${num(hs)} − ${fixed} = ${size(t, hs - fixed)}`);
  if (hs === fixed) B.step(0, 4, t(`The header size equals the ${fixed}-byte fixed header: there are no name bytes, not even the zero byte the format puts at its end.`, `Başlık boyutu ${fixed} byte’lık sabit başlığa eşit: ad byte’ı yok, formatın sonuna koyduğu sıfır byte bile yok.`));
  else if (z >= 0) B.step(fixed, hs - fixed, span + t(`: “${name}”, ended by the zero byte at ${hx(fixed + z)}`, `: “${name}”; ${hx(fixed + z)} konumundaki sıfır byte onu bitirir`)
    + (fixed + z + 1 < hs ? t(`. The ${size(t, hs - fixed - z - 1)} after it, up to the header size, are not part of the name.`, `. Ondan sonra başlık boyutuna kadar gelen ${size(t, hs - fixed - z - 1)} adın parçası değil.`) : '.')
    + (hs > len ? t(` The file ends at ${hx(len)}, before the header size, so the pixels are missing.`, ` Dosya başlık boyutundan önce, ${hx(len)} konumunda bitiyor; pikseller eksik.`) : ''));
  else B.step(fixed, hs - fixed, span + (hs > len
    ? t(`, but the file ends at ${hx(len)}, inside it${name ? `, after “${name}”` : ''}.`, `, ama dosya onun içinde, ${hx(len)} konumunda bitiyor${name ? `; “${name}” sonrasında` : ''}.`)
    : t(`: “${name}”, with no zero byte at its end; GIMP’s loader drops the last name byte as if it were that zero.`, `: “${name}”; sonunda sıfır byte yok; GIMP’in yükleyicisi adın son byte’ını o sıfırmış gibi atar.`)));
  if (hs > len) return;

  if (!N) {
    if (hs < len) B.step(hs, len - hs, t(`With no pixel bytes, the brush ends at the header size, ${hx(hs)}; the ${size(t, len - hs)} after it are not part of the brush.`, `Piksel byte’ı olmadığından fırça başlık boyutunda, ${hx(hs)} konumunda biter; ondan sonraki ${size(t, len - hs)} fırçanın parçası değil.`));
    return;
  }
  if (hs === len) return B.step(0, 4, t(`The pixels should start at the header size, ${hx(hs)}, but the file ends there: there are none to read.`, `Pikseller başlık boyutunda, ${hx(hs)} konumunda başlamalı, ama dosya orada bitiyor: okunacak piksel yok.`));
  const end = BigInt(hs) + N;
  B.step(hs, Math.min(Number(N), len - hs), t(`Jump to the header size, ${hx(hs)}: the pixels take ${num(w)} × ${num(h)} × ${num(bpp)} = ${big(N)} byte${N === 1n ? '' : 's'}, row by row from the top, and end at ${hx(hs)} + ${big(N)} = ${hx(end)}.`, `Başlık boyutuna, ${hx(hs)} konumuna atla: pikseller üstten başlayarak satır satır ${num(w)} × ${num(h)} × ${num(bpp)} = ${big(N)} byte tutar ve ${hx(hs)} + ${big(N)} = ${hx(end)} konumunda biter.`));
  if ((bpp === 1 || bpp === 4) && hs + bpp <= len) {
    const v = b[hs]!;
    const px = Array.from(b.subarray(hs, hs + bpp), (x) => H2[x]).join(' ');
    B.step(hs, bpp, bpp === 1
      ? t(`The first byte, ${px}, is the top-left pixel: `, `İlk byte, ${px}, sol üst pikseldir: `) + (v ? t(`the brush paints there at strength ${v} of 255.`, `fırça orada 255 üzerinden ${v} güçle boyar.`) : t('0 of 255, so the brush paints nothing there.', '255 üzerinden 0; fırça orada hiç boyamaz.'))
      : t(`The first 4 bytes, ${px}, are the top-left pixel: red ${v}, green ${b[hs + 1]}, blue ${b[hs + 2]}, alpha ${b[hs + 3]}.`, `İlk 4 byte, ${px}, sol üst pikseldir: kırmızı ${v}, yeşil ${b[hs + 1]}, mavi ${b[hs + 2]}, alfa ${b[hs + 3]}.`));
  }
  const row = w * bpp;
  if (end <= BigInt(len)) {
    const e = Number(end);
    const lastO = hs + (h - 1) * row;
    B.step(lastO, row, t(`The last row, at ${hx(hs)} + ${num(h - 1)} × ${num(row)} = ${hx(lastO)}, is the bottom of the brush. The pixel data ends at ${hx(e)}`, `Son satır, ${hx(hs)} + ${num(h - 1)} × ${num(row)} = ${hx(lastO)} konumunda, fırçanın en alt satırıdır. Piksel verisi ${hx(e)} konumunda biter`)
      + (e === len ? t(', the end of the file.', '; dosyanın sonu da orası.') : '.'));
    if (e < len) B.step(e, len - e, t(`The file goes on for ${size(t, len - e)} after the last pixel, up to ${hx(len)}; `, `Dosya son pikselden sonra ${hx(len)} konumuna kadar ${size(t, len - e)} daha sürüyor; `)
      + (bpp === 1 && at(b, e + 20, 'GPAT') ? t(`“GPAT” at ${hx(e + 20)} starts a GIMP pattern, the old .gpb layout that GIMP’s loader still looks for after a greyscale brush.`, `${hx(e + 20)} konumundaki “GPAT” bir GIMP deseni başlatır; bu, GIMP’in yükleyicisinin gri tonlamalı bir fırçadan sonra hâlâ aradığı eski .gpb düzenidir.`)
        : t('the format puts nothing there.', 'format oraya hiçbir şey koymaz.')));
    return;
  }
  const whole = Math.floor((len - hs) / row);
  B.step(Math.min(hs + whole * row, len - 1), row, t(`${h === 1 ? 'The single row needs' : `The ${num(h)} rows need`} up to ${hx(end)}, but the file ends at ${hx(len)}: only ${num(whole)} whole row${whole === 1 ? ' is' : 's are'} here, so the bottom of the brush is missing.`, `${num(h)} satır ${hx(end)} konumuna kadar sürmeli, ama dosya ${hx(len)} konumunda bitiyor: yalnızca ${num(whole)} tam satır var; fırçanın alt kısmı eksik.`));
}
