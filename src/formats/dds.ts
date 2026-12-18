import { H2, at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import { nums } from './bmp';

/** Surfaces (faces × array slices × mip levels) mapped one by one; the rest is one field. */
const MAX_SURFACES = 2_000;

/** DDS files start with "DDS " and a header that says it is 124 bytes long. */
export const ddsMatch = (b: Uint8Array) => b.length >= 8 && at(b, 0, 'DDS ') && reader(b, true).u32(4) === 124;

/** DXGI formats: [name, bytes per 4×4 block] for block compression, or [name, -bits per pixel]. */
const DXGI: Record<number, [string, number]> = {
  2: ['R32G32B32A32_FLOAT', -128], 10: ['R16G16B16A16_FLOAT', -64], 11: ['R16G16B16A16_UNORM', -64],
  24: ['R10G10B10A2_UNORM', -32], 26: ['R11G11B10_FLOAT', -32], 28: ['R8G8B8A8_UNORM', -32], 29: ['R8G8B8A8_UNORM_SRGB', -32],
  34: ['R16G16_FLOAT', -32], 41: ['R32_FLOAT', -32], 49: ['R8G8_UNORM', -16], 54: ['R16_FLOAT', -16], 56: ['R16_UNORM', -16],
  61: ['R8_UNORM', -8], 65: ['A8_UNORM', -8], 67: ['R9G9B9E5_SHAREDEXP', -32], 85: ['B5G6R5_UNORM', -16], 86: ['B5G5R5A1_UNORM', -16],
  87: ['B8G8R8A8_UNORM', -32], 88: ['B8G8R8X8_UNORM', -32], 91: ['B8G8R8A8_UNORM_SRGB', -32], 93: ['B8G8R8X8_UNORM_SRGB', -32],
  70: ['BC1_TYPELESS', 8], 71: ['BC1_UNORM', 8], 72: ['BC1_UNORM_SRGB', 8], 73: ['BC2_TYPELESS', 16], 74: ['BC2_UNORM', 16], 75: ['BC2_UNORM_SRGB', 16],
  76: ['BC3_TYPELESS', 16], 77: ['BC3_UNORM', 16], 78: ['BC3_UNORM_SRGB', 16], 79: ['BC4_TYPELESS', 8], 80: ['BC4_UNORM', 8], 81: ['BC4_SNORM', 8],
  82: ['BC5_TYPELESS', 16], 83: ['BC5_UNORM', 16], 84: ['BC5_SNORM', 16], 94: ['BC6H_TYPELESS', 16], 95: ['BC6H_UF16', 16], 96: ['BC6H_SF16', 16],
  97: ['BC7_TYPELESS', 16], 98: ['BC7_UNORM', 16], 99: ['BC7_UNORM_SRGB', 16],
};
/** Legacy FourCC codes: bytes per 4×4 block, or -bits per pixel for the numeric D3DFORMAT codes. */
const FOURCC: Record<string, number> = { DXT1: 8, DXT2: 16, DXT3: 16, DXT4: 16, DXT5: 16, ATI1: 8, BC4U: 8, BC4S: 8, ATI2: 16, BC5U: 16, BC5S: 16, '36': -64, '110': -64, '111': -16, '112': -32, '113': -64, '114': -32, '115': -64, '116': -128 };

const flagList = (x: number, names: Record<number, string>) => Object.entries(names).filter(([k]) => x & Number(k)).map(([, v]) => v).join(', ') || '-';
const HEADER_FLAGS = { 1: 'CAPS', 2: 'HEIGHT', 4: 'WIDTH', 8: 'PITCH', 0x1000: 'PIXELFORMAT', 0x20000: 'MIPMAPCOUNT', 0x80000: 'LINEARSIZE', 0x800000: 'DEPTH' };
const PF_FLAGS = { 1: 'ALPHAPIXELS', 2: 'ALPHA', 4: 'FOURCC', 0x40: 'RGB', 0x200: 'YUV', 0x20000: 'LUMINANCE', 0x80000: 'BUMPDUDV' };
const CAPS = { 8: 'COMPLEX', 0x1000: 'TEXTURE', 0x400000: 'MIPMAP' };
const CAPS2 = { 0x200: 'CUBEMAP', 0x400: '+X', 0x800: '-X', 0x1000: '+Y', 0x2000: '-Y', 0x4000: '+Z', 0x8000: '-Z', 0x200000: 'VOLUME' };
const BIT_DESC: Record<string, [string, string]> = {
  CAPS: ['Required.', 'Zorunlu.'],
  PIXELFORMAT: ['Required.', 'Zorunlu.'],
  PITCH: ['The pitch field gives bytes per row (uncompressed).', 'Adım alanı satır başına byte verir (sıkıştırmasız).'],
  LINEARSIZE: ['The pitch field gives the size of the top surface (compressed).', 'Adım alanı en üst yüzeyin boyutunu verir (sıkıştırılmış).'],
  ALPHAPIXELS: ['The alpha mask is valid.', 'Alfa maskesi geçerli.'],
  FOURCC: ['The FourCC field names the format.', 'FourCC alanı biçimi adlandırır.'],
  RGB: ['The colour masks are valid.', 'Renk maskeleri geçerli.'],
  COMPLEX: ['More than one surface: mipmaps, cube map or volume.', 'Birden çok yüzey: mipmap, küp haritası ya da hacim.'],
  MIPMAP: ['Mipmap levels follow the top surface.', 'En üst yüzeyi mipmap seviyeleri izler.'],
  TEXTURE: ['Required.', 'Zorunlu.'],
  CUBEMAP: ['Six faces, those listed by the face bits.', 'Altı yüz; yüz bitlerinin listelediği yüzler.'],
  VOLUME: ['A 3D texture with depth slices.', 'Derinlik dilimli 3B doku.'],
};
/** Bit parts of a flags table keyed by mask. */
const bitsOf = (names: Record<number, string>, t: T) =>
  Object.entries(names).map(([k, name]) => {
    const d = BIT_DESC[name];
    return { at: Math.log2(Number(k)), name, ...(d ? { desc: t(d[0], d[1]) } : {}) };
  });
const FACES = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];

const dim = (t: T, x: number) => ({ 2: t('1D texture', '1B doku'), 3: t('2D texture', '2B doku'), 4: t('3D (volume) texture', '3B (hacim) doku') })[x] ?? t('unknown', 'bilinmiyor');

export function dds(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  tour(b, B);

  B.group(t('Header', 'Başlık'));
  if (b.length < 4) return;
  B.add(0, 4, 'sig', t('Magic', 'Sihirli sayı'), 'DDS ', t('ASCII "DDS " (44 44 53 20).', 'ASCII "DDS " (44 44 53 20).'));
  const hf = seq(r, B, 4, [
    ['size', 4, 'len', t('Header size', 'Başlık boyutu'), (x) => by(x), t('Always 124.', 'Her zaman 124.')],
    ['flags', 4, 'hdr', t('Flags', 'Bayraklar'), (x) => `${hx(x)}: ${flagList(Number(x), HEADER_FLAGS)}`, t('Which header fields hold valid values. Readers should not rely on them; many writers set them loosely.', 'Hangi başlık alanlarının geçerli olduğunu söyler. Okuyucular buna güvenmemeli; birçok yazıcı bunları özensiz ayarlar.')],
  ]);
  if (hf._end === 12) B.bits(bitsOf(HEADER_FLAGS, t));
  const h = seq(r, B, 12, [
    ['h', 4, 'len', t('Height', 'Yükseklik'), (x) => `${x} px`],
    ['w', 4, 'len', t('Width', 'Genişlik'), (x) => `${x} px`],
    ['pitch', 4, 'len', t('Pitch or linear size', 'Satır adımı ya da doğrusal boyut'), (x) => by(x), t('Bytes per row for uncompressed data, or bytes in the top-level surface for compressed data.', 'Sıkıştırmasız veride satır başına byte, sıkıştırılmış veride en üst yüzeyin byte sayısı.')],
    ['depth', 4, 'len', t('Depth', 'Derinlik'), undefined, t('Slices of a volume texture; 0 or 1 otherwise.', 'Hacim dokusunun dilim sayısı; diğerlerinde 0 ya da 1.')],
    ['mips', 4, 'len', t('Mipmap count', 'Mipmap sayısı'), undefined, t('Levels including the full-size one, each half the size of the previous.', 'Tam boyutlu olan dahil seviyeler; her biri bir öncekinin yarısıdır.')],
  ]);
  let p = h._end;
  if (p + 44 <= b.length) {
    const writer = r.str(p, 44).replace(/\0+/g, ' ').trim();
    p = B.add(p, 44, 'dat', t('Reserved', 'Ayrılmış'), writer || t('zeros', 'sıfırlar'), t('Eleven unused 32-bit values. Some tools write their name here, such as NVTT or GIMP.', 'Kullanılmayan on bir 32 bitlik değer. NVTT ya da GIMP gibi bazı araçlar adlarını buraya yazar.'));
  } else return B.short(b.length);

  B.group(t('Pixel format', 'Piksel biçimi'));
  const pf = seq(r, B, p, [
    ['size', 4, 'len', t('Pixel format size', 'Piksel biçimi boyutu'), (x) => by(x), t('Always 32.', 'Her zaman 32.')],
    ['flags', 4, 'hdr', t('Pixel format flags', 'Piksel biçimi bayrakları'), (x) => `${hx(x)}: ${flagList(Number(x), PF_FLAGS)}`, t('FOURCC means the next field names a compressed or special format; RGB, LUMINANCE and ALPHA mean the bit masks describe the pixels.', 'FOURCC, sonraki alanın sıkıştırılmış ya da özel bir biçim adı taşıdığını söyler; RGB, LUMINANCE ve ALPHA bit maskelerinin pikselleri tanımladığını söyler.')],
  ]);
  p = pf._end;
  if (p === 84) B.bits(bitsOf(PF_FLAGS, t));
  if (p + 4 > b.length) return B.short(b.length);
  const fcRaw = r.u32(p);
  const fcText = r.str(p, 4);
  const fourcc = /^[\x20-\x7e]{4}$/.test(fcText) ? fcText.trim() : fcRaw ? String(fcRaw) : '';
  p = B.add(p, 4, 'sig', 'FourCC', fourcc || t('none', 'yok'), t('DXT1-DXT5 are BC1-BC3; ATI1/ATI2 are BC4/BC5; DX10 means a DX10 header with a DXGI format follows. A number is a Direct3D 9 format code.', 'DXT1-DXT5, BC1-BC3’tür; ATI1/ATI2, BC4/BC5’tir; DX10 ise DXGI biçimli bir DX10 başlığının geldiğini söyler. Sayı ise bir Direct3D 9 biçim kodudur.'));
  const pf2 = seq(r, B, p, [
    ['bits', 4, 'len', t('Bits per pixel', 'Piksel başına bit'), undefined, t('For uncompressed formats.', 'Sıkıştırmasız biçimler için.')],
    ['rm', 4, 'hdr', t('Red mask', 'Kırmızı maskesi'), (x) => hx(x)],
    ['gm', 4, 'hdr', t('Green mask', 'Yeşil maskesi'), (x) => hx(x)],
    ['bm', 4, 'hdr', t('Blue mask', 'Mavi maskesi'), (x) => hx(x)],
    ['am', 4, 'hdr', t('Alpha mask', 'Alfa maskesi'), (x) => hx(x)],
  ]);
  p = pf2._end;

  B.group(t('Capabilities', 'Yetenekler'));
  const c1 = seq(r, B, p, [
    ['caps', 4, 'hdr', t('Caps', 'Caps'), (x) => `${hx(x)}: ${flagList(Number(x), CAPS)}`, t('TEXTURE is required; MIPMAP and COMPLEX mark mipmaps, cube maps and volumes.', 'TEXTURE zorunludur; MIPMAP ve COMPLEX mipmap, küp haritası ve hacimleri işaretler.')],
  ]);
  if (c1._end === 112) B.bits(bitsOf(CAPS, t));
  const c2 = seq(r, B, c1._end, [
    ['caps2', 4, 'hdr', t('Caps 2', 'Caps 2'), (x) => `${hx(x)}: ${flagList(Number(x), CAPS2)}`, t('Cube map faces present, or a volume texture.', 'Bulunan küp haritası yüzleri ya da hacim dokusu.')],
  ]);
  if (c2._end === 116) B.bits(bitsOf(CAPS2, t));
  const c3 = seq(r, B, c2._end, [
    ['caps3', 4, 'hdr', t('Caps 3', 'Caps 3'), (x) => hx(x), t('Unused.', 'Kullanılmaz.')],
    ['caps4', 4, 'hdr', t('Caps 4', 'Caps 4'), (x) => hx(x), t('Unused.', 'Kullanılmaz.')],
    ['res2', 4, 'hdr', t('Reserved', 'Ayrılmış'), (x) => hx(x)],
  ]);
  const caps = { ...c1, ...c2 };
  p = c3._end;
  if (p < 128) return B.short(b.length);

  let dxgi = 0;
  let layers = 1;
  let cube = (Number(caps.caps2) & 0x200) !== 0;
  if (fourcc === 'DX10') {
    B.group(t('DX10 header', 'DX10 başlığı'));
    const d1 = seq(r, B, p, [
      ['fmt', 4, 'hdr', t('DXGI format', 'DXGI biçimi'), (x) => `${x} (${DXGI[Number(x)]?.[0] ?? t('other', 'diğer')})`, t('The DXGI_FORMAT of the pixels, as in Direct3D 10 and later.', 'Direct3D 10 ve sonrasındaki gibi piksellerin DXGI_FORMAT değeri.')],
      ['dim', 4, 'hdr', t('Resource dimension', 'Kaynak boyutu'), (x) => `${x} (${dim(t, Number(x))})`],
      ['misc', 4, 'hdr', t('Misc flags', 'Diğer bayraklar'), (x) => `${hx(x)}${Number(x) & 4 ? t(': cube map', ': küp haritası') : ''}`],
    ]);
    if (d1._end === 140) B.bits([{ at: 2, name: 'TEXTURECUBE', desc: t('The 2D texture is a cube map: six faces per array element.', '2B doku bir küp haritasıdır: dizi öğesi başına altı yüz.') }]);
    const d2 = seq(r, B, d1._end, [
      ['arr', 4, 'len', t('Array size', 'Dizi boyutu'), undefined, t('Textures in the array; for a cube map, the number of cubes.', 'Dizideki doku sayısı; küp haritasında küp sayısı.')],
      ['misc2', 4, 'hdr', t('Misc flags 2', 'Diğer bayraklar 2'), (x) => `${hx(x)}: ${t(['alpha unknown', 'straight alpha', 'premultiplied alpha', 'opaque', 'custom alpha'][Number(x) & 7] ?? '-', ['alfa bilinmiyor', 'düz alfa', 'önceden çarpılmış alfa', 'opak', 'özel alfa'][Number(x) & 7] ?? '-')}`],
    ]);
    if (d2._end === 148) B.bits([{ at: 0, w: 3, name: t('Alpha mode', 'Alfa kipi'), vals: { 0: t('unknown', 'bilinmiyor'), 1: t('straight', 'düz'), 2: t('premultiplied', 'önceden çarpılmış'), 3: t('opaque', 'opak'), 4: t('custom', 'özel') } }]);
    const d = { ...d1, ...d2 };
    p = d2._end;
    dxgi = Number(d.fmt ?? 0);
    cube = (Number(d.misc ?? 0) & 4) !== 0;
    layers = Math.max(1, Number(d.arr ?? 1));
  }
  // the header promises surfaces; none are there
  if (p >= b.length) return B.short(p);

  // bytes of one surface at a mip level: block-compressed (>0) or bits per pixel (<0)
  const pfBits = Number(pf2.bits ?? 0);
  const unit = fourcc === 'DX10' ? DXGI[dxgi]?.[1] : fourcc ? FOURCC[fourcc] : pfBits ? -pfBits : undefined;
  const faces = cube ? (fourcc === 'DX10' ? FACES : FACES.filter((_, i) => Number(caps.caps2) & (0x400 << i))) : [''];
  const mips = Math.min(32, Math.max(1, Number(h.mips ?? 1)));
  const vol = Number(caps.caps2) & 0x200000 ? Math.max(1, Number(h.depth ?? 1)) : 1;
  const [w0, h0] = [Number(h.w ?? 0), Number(h.h ?? 0)];

  B.group(t('Surface data', 'Yüzey verisi'));
  if (!unit || !w0 || !h0) {
    B.add(p, b.length - p, 'dat', t('Surface data', 'Yüzey verisi'), by(b.length - p), t('Pixel data in a format this map does not size.', 'Bu haritanın boyutunu hesaplamadığı bir biçimde piksel verisi.'));
    return;
  }
  let k = 0;
  let rest = -1;
  for (let a = 0; a < Math.min(layers, 1 << 16) && p < b.length; a++) {
    for (const face of faces) {
      for (let m = 0; m < mips && p < b.length; m++) {
        const [w, hh, dd] = [Math.max(1, w0 >>> m), Math.max(1, h0 >>> m), Math.max(1, vol >>> m)];
        const size = (unit > 0 ? Math.ceil(w / 4) * Math.ceil(hh / 4) * unit : Math.ceil((w * -unit) / 8) * hh) * dd;
        if (k++ === MAX_SURFACES) rest = p;
        const where = [layers > 1 ? t(`slice ${a}`, `dilim ${a}`) : '', face ? t(`face ${face}`, `yüz ${face}`) : ''].filter(Boolean).join(', ');
        if (rest < 0) B.add(p, Math.min(size, b.length - p), 'dat', t(`Mip ${m}`, `Mip ${m}`) + (where ? ` (${where})` : ''), `${w}×${hh}${dd > 1 ? '×' + dd : ''}, ${by(size)}`, m === 0 ? t(unit > 0 ? `Compressed 4×4 blocks of ${unit} bytes, row by row.` : `Uncompressed pixels, ${-unit} bits each.`, unit > 0 ? `${unit} byte’lık sıkıştırılmış 4×4 bloklar, satır satır.` : `Her biri ${-unit} bit olan sıkıştırmasız pikseller.`) : '');
        p = Math.min(p + size, b.length);
      }
    }
  }
  if (rest >= 0) B.add(rest, p - rest, 'dat', t('More surfaces', 'Diğer yüzeyler'), by(p - rest), t(`Only the first ${MAX_SURFACES} surfaces are mapped one by one.`, `Yalnızca ilk ${MAX_SURFACES} yüzey tek tek gösterilir.`));
  if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last surface the header describes.', 'Başlığın tanımladığı son yüzeyden sonraki byte’lar.'));
    B.trailing?.();
  }
}

/** Mip levels of the first chain given one step each; the rest of the chain is one step. */
const SHOW_MIPS = 10;
const BC: Record<string, number> = { DXT1: 1, DXT2: 2, DXT3: 2, DXT4: 3, DXT5: 3 };

/** The read-order tour: magic, header, pixel format, caps, the DX10 header, then the surfaces level by level. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = nums(t);
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  if (len < 128) return B.step(0, len, t(`The file is only ${size(t, len)} long; the 4-byte magic and the 124-byte header need 128, so there is no header to read.`, `Dosya yalnızca ${size(t, len)}; 4 byte’lık sihirli sayı ve 124 byte’lık başlık 128 byte ister, okunacak başlık yok.`));
  if (!at(b, 0, 'DDS ')) return B.step(0, 4, t(`The first 4 bytes are ${hex(0, 4)}, not “DDS ” (44 44 53 20): this is not a DDS file.`, `İlk 4 byte ${hex(0, 4)}; “DDS ” (44 44 53 20) değil: bu bir DDS dosyası değil.`));
  B.step(0, 4, t('Check the first 4 bytes: “DDS ” (44 44 53 20) marks a DirectDraw Surface. The header follows.', 'İlk 4 byte’ı denetle: “DDS ” (44 44 53 20) bir DirectDraw Surface dosyasını işaretler. Ardından başlık gelir.'));
  const hs = r.u32(4);
  B.step(4, 4, t(`The header size is ${num(hs)}`, `Başlık boyutu ${num(hs)}`) + (hs === 124 ? t(', as the format requires.', '; biçimin istediği gibi.') : t(', but the format requires 124. The fields are read at their usual places anyway.', '; ama biçim 124 ister. Alanlar yine de olağan yerlerinden okunur.')));
  const [h0, w0, mc] = [r.u32(12), r.u32(16), r.u32(28)];
  B.step(12, 8, t(`Height ${num(h0)}, width ${num(w0)}`, `Yükseklik ${num(h0)}, genişlik ${num(w0)}`) + (h0 && w0 ? t(`: the full-size level is ${num(w0)} × ${num(h0)} pixels.`, `: tam boyutlu seviye ${num(w0)} × ${num(h0)} piksel.`) : t(': the image has no pixels to read.', ': görüntüde okunacak piksel yok.')));
  const mips = Math.min(32, Math.max(1, mc));
  B.step(28, 4, t(`Mipmap count ${num(mc)}`, `Mipmap sayısı ${num(mc)}`) + (mc === 0 ? t(': 0 is read as one level, the full-size one.', ': 0, tek seviye, yani tam boyutlu seviye olarak okunur.')
    : mc === 1 ? t(': only the full-size level.', ': yalnızca tam boyutlu seviye.')
    : (mc > 32 ? t(': this walk reads at most 32 levels,', ': bu okuma en çok 32 seviye okur:') : ':')
      + t(` the full-size level and ${num(mips - 1)} smaller one${mips === 2 ? '' : 's'}, each half the width and height of the one before, at least 1.`, ` tam boyutlu seviye ve her biri bir öncekinin yarı genişlik ve yüksekliğinde (en az 1) ${num(mips - 1)} küçük seviye.`)));

  const pfs = r.u32(76);
  B.step(76, 4, t(`At 0x4C the pixel format starts with its size, ${num(pfs)}`, `0x4C konumunda piksel biçimi kendi boyutuyla başlar: ${num(pfs)}`) + (pfs === 32 ? t(', as the format requires.', '; biçimin istediği gibi.') : t(', but the format requires 32.', '; ama biçim 32 ister.')));
  const pff = r.u32(80);
  const fcRaw = r.u32(84);
  const fcText = r.str(84, 4);
  const fourcc = /^[\x20-\x7e]{4}$/.test(fcText) ? fcText.trim() : fcRaw ? String(fcRaw) : '';
  const dx10 = fourcc === 'DX10';
  const bits = r.u32(88);
  const fl = (x: number, names: Record<number, string>) => hx(x) + (flagList(x, names) === '-' ? '' : ': ' + flagList(x, names));
  const flags = t(`Pixel format flags ${fl(pff, PF_FLAGS)}. `, `Piksel biçimi bayrakları ${fl(pff, PF_FLAGS)}. `);
  if (fourcc) {
    const u = FOURCC[fourcc];
    B.step(80, 8, flags + t(`The FourCC is “${fourcc}”`, `FourCC “${fourcc}”`) + (dx10 ? t(': a 20-byte DX10 header follows the main one at 0x80 and names the format.', ': ana başlıktan sonra, 0x80 konumunda, biçimi adlandıran 20 byte’lık bir DX10 başlığı gelir.')
      : u === undefined ? t(', which this walk does not size.', '; bu okuma bu biçimin boyutunu hesaplamaz.')
      : u > 0 ? t(`: compressed 4×4 blocks of ${u} bytes.`, `: ${u} byte’lık sıkıştırılmış 4×4 bloklar.`)
      : t(`: a Direct3D 9 format code with ${-u} bits per pixel.`, `: piksel başına ${-u} bit olan bir Direct3D 9 biçim kodu.`)));
  } else {
    B.step(80, 4, flags + t('The FourCC names no format, so the bit count and masks describe the pixels.', 'FourCC bir biçim adlandırmıyor; pikselleri bit sayısı ve maskeler tanımlar.'));
    const m = [92, 96, 100, 104].map((o) => hx(r.u32(o)));
    B.step(88, 20, t(`${num(bits)} bits per pixel; masks: red ${m[0]}, green ${m[1]}, blue ${m[2]}, alpha ${m[3]}.`, `Piksel başına ${num(bits)} bit; maskeler: kırmızı ${m[0]}, yeşil ${m[1]}, mavi ${m[2]}, alfa ${m[3]}.`)
      + (bits ? '' : t(' With 0 bits per pixel there is no size to compute.', ' Piksel başına 0 bit ile hesaplanacak boyut yok.')));
  }

  const caps = r.u32(108);
  const caps2 = r.u32(112);
  const listed = FACES.filter((_, i) => caps2 & (0x400 << i));
  const isVol = (caps2 & 0x200000) !== 0;
  let cube = (caps2 & 0x200) !== 0;
  B.step(108, 8, t(`Caps ${fl(caps, CAPS)}; caps 2 ${fl(caps2, CAPS2)}.`, `Caps değeri ${fl(caps, CAPS)}; caps 2 değeri ${fl(caps2, CAPS2)}.`)
    + (dx10 ? (cube ? t(' With a DX10 header, its misc flags decide whether this is a cube map.', ' DX10 başlığı varken küp haritası olup olmadığına onun diğer bayrakları karar verir.') : '')
      : cube ? (listed.length ? t(` A cube map with ${listed.length} face${listed.length === 1 ? '' : 's'} (${listed.join(', ')}), stored one after another, each with its own chain of ${num(mips)} level${mips === 1 ? '' : 's'}.`, ` ${listed.length} yüzlü (${listed.join(', ')}) bir küp haritası; yüzler art arda saklanır ve her birinin ${num(mips)} seviyelik kendi zinciri vardır.`)
        : t(' A cube map, but no face bits are set, so no face is stored.', ' Bir küp haritası, ama hiçbir yüz biti açık değil; saklanan yüz yok.'))
      : isVol ? '' : t(' No cube map and no volume: one surface per level.', ' Küp haritası ya da hacim değil: her seviyede tek yüzey.')));
  const depth = r.u32(24);
  const vol = isVol ? Math.max(1, depth) : 1;
  if (isVol) B.step(24, 4, t(`A volume texture, so read the depth at 0x18: ${num(depth)}`, `Hacim dokusu; 0x18 konumundaki derinliği oku: ${num(depth)}`) + (depth ? t(` slice${depth === 1 ? '' : 's'} at full size, halved with each level like width and height, at least 1.`, ` dilim tam boyutta; genişlik ve yükseklik gibi her seviyede yarıya iner, en az 1.`) : t(', read as 1 slice.', '; 1 dilim olarak okunur.')));

  let p = 128;
  let dxgi = 0;
  let layers = 1;
  if (dx10) {
    if (len < 148) return B.step(128, 20, t(`The DX10 header should take 20 bytes at 0x80, but the file ends at ${hx(len)}, inside it.`, `DX10 başlığı 0x80 konumunda 20 byte tutmalı, ama dosya onun içinde, ${hx(len)} konumunda bitiyor.`));
    dxgi = r.u32(128);
    const [dimv, misc, arr] = [r.u32(132), r.u32(136), r.u32(140)];
    const d = DXGI[dxgi];
    cube = (misc & 4) !== 0;
    layers = Math.max(1, arr);
    B.step(128, 20, t(`Read the DX10 header at 0x80: DXGI format ${dxgi}`, `0x80 konumundaki DX10 başlığını oku: DXGI biçimi ${dxgi}`)
      + (d ? ` (${d[0]}), ` + (d[1] > 0 ? t(`4×4 blocks of ${d[1]} bytes`, `${d[1]} byte’lık 4×4 bloklar`) : t(`${-d[1]} bits per pixel`, `piksel başına ${-d[1]} bit`)) : t(', which this walk does not size', '; bu okuma bu biçimin boyutunu hesaplamaz'))
      + t(`; resource dimension ${dimv}, ${dim(t, dimv)}; misc flags ${hx(misc)}`, `; kaynak boyutu ${dimv}, ${dim(t, dimv)}; diğer bayraklar ${hx(misc)}`)
      + (cube ? t(', a cube map: six faces per array element', ', bir küp haritası: dizi öğesi başına altı yüz') : '')
      + t(`; array size ${num(arr)}`, `; dizi boyutu ${num(arr)}`) + (arr > 1 << 16 ? t(`, of which this walk counts the first ${num(1 << 16)}.`, `; bu okuma bunların ilk ${num(1 << 16)} tanesini sayar.`) : arr ? '.' : t(', read as 1.', '; 1 olarak okunur.')));
    p = 148;
  }
  if (p >= len) return B.step(0, p, t(`The header ends at ${hx(p)}, and so does the file: there are no surfaces to read.`, `Başlık ${hx(p)} konumunda bitiyor, dosya da öyle: okunacak yüzey yok.`));
  const unit = dx10 ? DXGI[dxgi]?.[1] : fourcc ? FOURCC[fourcc] : bits ? -bits : undefined;
  const rest = size(t, len - p);
  if (!unit || !w0 || !h0) return B.step(p, len - p, t(`The surfaces start at ${hx(p)}, ${rest} up to the end of the file, but `, `Yüzeyler ${hx(p)} konumunda başlar ve dosya sonuna kadar ${rest} tutar, ama `)
    + (!unit ? t('this walk does not size their format.', 'bu okuma biçimlerinin boyutunu hesaplamaz.') : t('with a width or height of 0 there is no level to size.', 'genişlik ya da yükseklik 0 olunca boyutu hesaplanacak seviye yok.')));
  const faces = cube ? (dx10 ? FACES : listed) : [''];
  const L = Math.min(layers, 1 << 16);
  const chains = L * faces.length;
  if (!chains) return B.step(p, len - p, t(`With no face listed, the ${rest} from ${hx(p)} to the end of the file are not surfaces the header describes.`, `Listelenen yüz olmadığından ${hx(p)} konumundan dosya sonuna kadar olan ${rest} başlığın tanımladığı yüzeyler değil.`));

  const lv = (m: number) => {
    const [w, h, d] = [Math.max(1, w0 >>> m), Math.max(1, h0 >>> m), Math.max(1, vol >>> m)];
    const n = (unit > 0 ? Math.ceil(w / 4) * Math.ceil(h / 4) * unit : Math.ceil((w * -unit) / 8) * h) * d;
    const sum = (unit > 0 ? `ceil(${num(w)} / 4) × ceil(${num(h)} / 4) × ${unit}` : `ceil(${num(w)} × ${-unit} / 8) × ${num(h)}`) + (d > 1 ? ` × ${num(d)}` : '');
    // past 2^53 a double no longer holds the exact byte count
    const big = !Number.isSafeInteger(n);
    return { w, h, d, n, big, sum: `${sum} = ` + (big ? t('over 2^53 bytes', '2^53 byte’tan fazla') : size(t, n)), dims: `${num(w)} × ${num(h)}${d > 1 ? ` × ${num(d)}` : ''}` };
  };
  /** Name of the i-th chain: a face, an array slice, or both. */
  const label = (i: number) => {
    const f = faces.length > 1 || cube ? faces[i % faces.length]! : '';
    const a = L > 1 ? Math.floor(i / faces.length) : -1;
    return [a >= 0 ? t(`array slice ${a}`, `dizi dilimi ${a}`) : '', f ? t(`face ${f}`, `yüz ${f}`) : ''].filter(Boolean).join(', ');
  };
  let chain = 0;
  for (let m = 0; m < mips; m++) chain += lv(m).n;
  const end = p + chain * chains;
  const tail = (e: number) => t(`. The data ends at ${hx(e)}`, `. Veri ${hx(e)} konumunda biter`) + (e === len ? t(', the end of the file.', '; dosyanın sonu da orası.')
    : t(`; the ${size(t, len - e)} after it, up to the end of the file at ${hx(len)}, are not described by the header.`, `; ardından dosya sonuna (${hx(len)}) kadar gelen ${size(t, len - e)} başlıkta tanımlı değil.`));
  const cut = (o: number) => t(` The file ends at ${hx(len)}, ${size(t, len - o)} into it.`, ` Dosya ${hx(len)} konumunda, bunun ${size(t, len - o)} içinde bitiyor.`);

  let q = p;
  let prev: [number, number] = [p, 0];
  // the file stops exactly where a level ends: a step at the end offset would be dropped, so say it on the last level read
  const gone = () => B.step(prev[0], prev[1], t(`The file ends here, at ${hx(len)}; the header describes ${size(t, end - len)} more, which are missing.`, `Dosya burada, ${hx(len)} konumunda bitiyor; başlığın tanımladığı ${size(t, end - len)} daha eksik.`));
  let small = false;
  const show = Math.min(mips, SHOW_MIPS);
  for (let m = 0; m < show; m++) {
    if (q >= len) return gone();
    const x = lv(m);
    const where = chains > 1 ? ` (${label(0)})` : '';
    const first = m === 0 ? block(q, unit, x.n) : [];
    const ends = chains === 1 && m === mips - 1;
    const note: string = unit > 0 && (x.w < 4 || x.h < 4) && !small ? t(' Below 4 × 4 a level still takes whole blocks.', ' 4 × 4’ün altındaki bir seviye de tam bloklar kaplar.') : '';
    small ||= note !== '';
    B.step(q, x.n, (m === 0
      ? t(`The surfaces start at ${hx(p)}. Mip 0${where} is the full ${x.dims} level: ${x.sum}`, `Yüzeyler ${hx(p)} konumunda başlar. Mip 0${where}, tam ${x.dims} seviyedir: ${x.sum}`)
      : t(`Mip ${m} at ${hx(q)}: ${x.dims}, ${x.sum}`, `${hx(q)} konumunda mip ${m}: ${x.dims}, ${x.sum}`))
      + (first.length ? '.' : q + x.n > len ? '.' + cut(q) : ends ? tail(q + x.n) : '.') + note);
    for (const [o, n, say] of first) B.step(o, n, say);
    // after the block, close on the level it belongs to
    if (first.length && q + x.n > len) return B.step(q, x.n, (x.big ? t('Mip 0 needs over 2^53 bytes.', 'Mip 0 2^53 byte’tan fazlasını ister.') : t(`Mip 0 runs to ${hx(q + x.n)}.`, `Mip 0 ${hx(q + x.n)} konumuna kadar sürer.`)) + cut(q));
    if (q + x.n > len) return;
    if (ends && first.length) B.step(q, x.n, t('That is the only surface', 'Bu tek yüzeydir') + tail(q + x.n));
    prev = [q, x.n];
    q += x.n;
  }
  if (mips > show) {
    if (q >= len) return gone();
    const n = chain - (q - p);
    const [a, z] = [lv(show), lv(mips - 1)];
    B.step(q, n, t(`Mips ${show} to ${mips - 1}, ${a.dims} down to ${z.dims}, follow the same way: ${size(t, n)} more, from ${hx(q)} to ${hx(q + n)}`, `Mip ${show} ile ${mips - 1} arası, ${a.dims} boyutundan ${z.dims} boyutuna, aynı biçimde gelir: ${hx(q)} ile ${hx(q + n)} arasında ${size(t, n)} daha`)
      + (q + n > len ? t(`. The file ends at ${hx(len)}, inside them.`, `. Dosya bunların içinde, ${hx(len)} konumunda bitiyor.`) : chains === 1 ? tail(q + n) : '.'));
    if (q + n > len) return;
    prev = [q, n];
    q += n;
  }
  if (chains === 1) return;
  if (q >= len) return gone();
  const more = chains - 1;
  const whole = Math.floor((len - q) / chain);
  const what = cube ? (L > 1 ? t('face of each array slice', 'dizi diliminin her yüzü') : t('face', 'yüz')) : t('array slice', 'dizi dilimi');
  B.step(q, more * chain, t(`That ends the first chain at ${hx(q)}. ${num(more)} more chain${more === 1 ? '' : 's'} follow, one per ${what}, each ${size(t, chain)}: ${num(more)} × ${num(chain)} = ${size(t, more * chain)}, up to ${hx(end)}.`, `İlk zincir ${hx(q)} konumunda biter. Ardından her ${what} için bir tane olmak üzere, her biri ${size(t, chain)} tutan ${num(more)} zincir daha gelir: ${num(more)} × ${num(chain)} = ${size(t, more * chain)}, ${hx(end)} konumuna kadar.`)
    + (end > len ? t(` The file ends at ${hx(len)}: `, ` Dosya ${hx(len)} konumunda bitiyor: `) + (whole ? t(`only ${num(whole)} of them ${whole === 1 ? 'is' : 'are'} whole.`, `bunlardan yalnızca ${num(whole)} tanesi tam.`) : t('none of them is whole.', 'hiçbiri tam değil.')) : ''));
  if (end > len) return;
  const z = lv(mips - 1);
  B.step(end - z.n, z.n, t(`The last surface, mip ${mips - 1} of ${label(chains - 1)}, is ${z.dims}: ${size(t, z.n)} at ${hx(end - z.n)}`, `Son yüzey (${label(chains - 1)}, mip ${mips - 1}) ${z.dims} boyutunda: ${hx(end - z.n)} konumunda ${size(t, z.n)}`) + tail(end));

  /** Steps for the first 4×4 block of a BC1-BC3 surface, or the first pixel of an RGB one, when the file holds it. */
  function block(o: number, u: number, n: number): [number, number, string][] {
    const out: [number, number, string][] = [];
    if (u < 0) {
      const k = -u / 8;
      if (dx10 || fourcc || !(pff & 0x40) || ![2, 3, 4].includes(k) || o + k > len || n < k) return out;
      let v = 0;
      for (let i = k - 1; i >= 0; i--) v = v * 256 + b[o + i]!;
      const ch = [92, 96, 100, 104].map((a) => {
        const mask = r.u32(a);
        const low = (mask & -mask) >>> 0;
        if (!mask) return null;
        const max = mask / low;
        const x = ((v & mask) >>> 0) / low;
        return { x, max, c: Math.round((x * 255) / max) };
      });
      const [R, G, Bl, A] = ch;
      const val = (c: typeof R) => (c ? `${c.x}${c.max === 255 ? '' : t(` of ${c.max}`, `/${c.max}`)}` : '0');
      const rgb = '#' + [R, G, Bl].map((c) => H2[c ? c.c : 0]).join('');
      out.push([o, k, t(`The first pixel, the top-left one: ${hex(o, k)}, ${hx(v)} read little-endian. The masks give red ${val(R)}, green ${val(G)}, blue ${val(Bl)}`, `İlk piksel, sol üstteki: ${hex(o, k)}, little-endian okunursa ${hx(v)}. Maskeler kırmızı ${val(R)}, yeşil ${val(G)}, mavi ${val(Bl)}`)
        + (A ? t(`, alpha ${val(A)}`, `, alfa ${val(A)}`) : '') + t(`: ${rgb}.`, ` verir: ${rgb}.`)]);
      return out;
    }
    const kind = dx10 ? (dxgi >= 70 && dxgi <= 78 ? Math.floor((dxgi - 70) / 3) + 1 : 0) : BC[fourcc] ?? 0;
    if (!kind) return out;
    let c = o;
    if (kind > 1) {
      if (o + 8 > len) return out;
      const [a0, a1] = [b[o]!, b[o + 1]!];
      out.push([o, 8, kind === 2
        ? t('The first 4×4 block starts with 8 bytes of alpha: 4 bits for each of its 16 pixels.', 'İlk 4×4 blok 8 byte alfayla başlar: 16 pikselin her biri için 4 bit.')
        : t(`The first 4×4 block starts with its alpha: endpoints ${a0} and ${a1}, then 3 bits per pixel in the next 6 bytes. `, `İlk 4×4 blok alfasıyla başlar: uç değerler ${a0} ve ${a1}, ardından sonraki 6 byte’ta piksel başına 3 bit. `)
          + (a0 > a1 ? t('As the first is larger, six more values are blended between them.', 'İlki daha büyük olduğundan aralarında altı değer daha harmanlanır.')
            : t('As the first is not larger, four more values are blended between them, and the last two codes mean 0 and 255.', 'İlki daha büyük olmadığından aralarında dört değer daha harmanlanır; son iki kod 0 ve 255 anlamına gelir.'))]);
      c = o + 8;
    }
    if (c + 8 > len) return out;
    const [c0, c1] = [r.u16(c), r.u16(c + 2)];
    const col = (x: number) => '#' + H2[((x >> 11) << 3) | (x >> 13)]! + H2[(((x >> 5) & 63) << 2) | ((x >> 9) & 3)]! + H2[((x & 31) << 3) | ((x >> 2) & 7)]!;
    out.push([c, 8, (kind === 1 ? t(`The first 4×4 block at ${hx(c)}`, `${hx(c)} konumundaki ilk 4×4 blok`) : t(`Its colour half at ${hx(c)}`, `${hx(c)} konumundaki renk yarısı`))
      + t(`: colour 0 is ${hx(c0)} and colour 1 is ${hx(c1)}, read little-endian as 5-6-5 bits of red, green, blue: ${col(c0)} and ${col(c1)} when widened to 8 bits. `, `: renk 0 ${hx(c0)}, renk 1 ${hx(c1)}; little-endian okunup kırmızı, yeşil, mavi için 5-6-5 bit olarak ayrılır ve 8 bite genişletilince ${col(c0)} ve ${col(c1)} olur. `)
      + (kind > 1 ? t('Two more colours are always blended between them, and 2 bits per pixel in the next 4 bytes pick one of the four.', 'Aralarında her zaman iki renk daha harmanlanır; sonraki 4 byte’ta piksel başına 2 bit dört renkten birini seçer.')
        : c0 > c1 ? t('As colour 0 is larger, two more colours are blended between them, and 2 bits per pixel in the next 4 bytes pick one of the four.', 'Renk 0 daha büyük olduğundan aralarında iki renk daha harmanlanır; sonraki 4 byte’ta piksel başına 2 bit dört renkten birini seçer.')
        : t('As colour 0 is not larger, one colour is blended halfway, the fourth code means transparent black, and 2 bits per pixel in the next 4 bytes pick one.', 'Renk 0 daha büyük olmadığından yalnızca yarı yolda bir renk harmanlanır, dördüncü kod saydam siyah anlamına gelir; sonraki 4 byte’ta piksel başına 2 bit birini seçer.'))]);
    return out;
  }
}
