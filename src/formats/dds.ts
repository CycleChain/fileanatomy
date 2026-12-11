import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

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
        const [w, hh, dd] = [Math.max(1, w0 >> m), Math.max(1, h0 >> m), Math.max(1, vol >> m)];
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
