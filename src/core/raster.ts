// Pixels of an uncompressed image and the bytes that hold them, both ways. Parsers describe the layout
// (Model.raster); the viewer draws the picture from the bytes and links each pixel to its bytes.

/** Channel masks of a little-endian pixel (or palette entry) integer: red, green, blue, alpha (0: opaque). */
export type Masks = [number, number, number, number];

export interface Raster {
  w: number;
  h: number;
  /** File offset of the first stored row; rows are `stride` bytes apart. */
  o: number;
  stride: number;
  /** Bits per stored pixel: 1, 2, 4, 8, 15, 16, 24 or 32 (15 is stored in 2 bytes). */
  bpp: number;
  /** The first stored row is the top one; otherwise the image is stored bottom-up. */
  top: boolean;
  /** Pixels in a row run right to left. */
  rtl?: boolean;
  /** How a pixel becomes a colour: an index into `pal`, a grey level (low byte, alpha in the high byte of 16 bits), or channel masks. */
  enc: 'pal' | 'grey' | 'masks';
  m?: Masks;
  /** Colour table: file offset, bytes per entry, entries, masks of an entry, and the index of the first entry stored. */
  pal?: { o: number; es: number; n: number; m: Masks; first?: number };
  /** A separate 1-bit transparency mask in the same row order (the AND mask of an icon): offset and bytes per row; a set bit is transparent. */
  and?: { o: number; stride: number };
}

/** BGR in 24 bits and BGRx/BGRA in 32 bits, as BMP and TGA store them. */
export const BGR: Masks = [0xff0000, 0xff00, 0xff, 0];
export const BGRA: Masks = [0xff0000, 0xff00, 0xff, 0xff000000];
/** 16-bit 5-5-5, with the top bit as alpha in TGA when the descriptor says so. */
export const RGB555: Masks = [0x7c00, 0x3e0, 0x1f, 0];

/** Bytes per pixel as stored; sub-byte pixels share one byte. */
const width = (bpp: number) => (bpp === 15 ? 2 : Math.max(1, bpp >> 3));

/** The bytes of pixel (x, y), counted from the top-left corner as the image is shown. */
export function pixelBytes(r: Raster, x: number, y: number): { o: number; n: number } {
  const row = r.top ? y : r.h - 1 - y;
  const col = r.rtl ? r.w - 1 - x : x;
  const bits = r.bpp === 15 ? 16 : r.bpp;
  return { o: r.o + row * r.stride + Math.floor((col * bits) / 8), n: bits < 8 ? 1 : width(r.bpp) };
}

/** The pixel stored at byte `i`, and how many pixels share that byte (x is the leftmost shown); null for header or row padding. */
export function pixelAt(r: Raster, i: number): { x: number; y: number; k: number } | null {
  const d = i - r.o;
  if (d < 0 || d >= r.stride * r.h) return null;
  const row = Math.floor(d / r.stride);
  const bits = r.bpp === 15 ? 16 : r.bpp;
  const col = Math.floor(((d % r.stride) * 8) / bits);
  if (col >= r.w) return null;
  const k = bits < 8 ? Math.min(8 / bits, r.w - col) : 1;
  const y = r.top ? row : r.h - 1 - row;
  return { x: r.rtl ? r.w - col - k : col, y, k };
}

/** Reads `n` bytes little-endian from `o` as an unsigned integer; null past the end of the file. */
function le(b: Uint8Array, o: number, n: number) {
  if (o < 0 || o + n > b.length) return null;
  let v = 0;
  for (let i = n - 1; i >= 0; i--) v = v * 256 + b[o + i]!;
  return v;
}

/** Scales the bits of `v` under `mask` to 0-255. */
function chan(v: number, mask: number) {
  if (!mask) return -1;
  let shift = 0;
  while (!((mask / 2 ** shift) & 1)) shift++;
  const max = mask / 2 ** shift;
  return Math.round(((Math.floor(v / 2 ** shift) & max) * 255) / max);
}

const rgba = (v: number, m: Masks): [number, number, number, number] => {
  const a = chan(v, m[3]);
  return [chan(v, m[0]), chan(v, m[1]), chan(v, m[2]), a < 0 ? 255 : a];
};

/** Where the transparency mask holds pixel (x, y) and whether it hides it; null without a mask or past the end of the file. */
export function maskAt(b: Uint8Array, r: Raster, x: number, y: number): { o: number; clear: boolean } | null {
  if (!r.and) return null;
  const o = r.and.o + (r.top ? y : r.h - 1 - y) * r.and.stride + (x >> 3);
  return o < b.length ? { o, clear: ((b[o]! >> (7 - (x & 7))) & 1) === 1 } : null;
}

/** Colour of pixel (x, y) as R, G, B, A; null when its bytes are missing or the index has no palette entry. */
export function colourAt(b: Uint8Array, r: Raster, x: number, y: number): [number, number, number, number] | null {
  const c = storedColour(b, r, x, y);
  if (c && maskAt(b, r, x, y)?.clear) c[3] = 0;
  return c;
}

function storedColour(b: Uint8Array, r: Raster, x: number, y: number): [number, number, number, number] | null {
  const { o, n } = pixelBytes(r, x, y);
  const v = le(b, o, n);
  if (v === null) return null;
  if (r.enc === 'masks') return rgba(v, r.m!);
  if (r.enc === 'grey') return r.bpp === 16 ? [v & 255, v & 255, v & 255, v >>> 8] : [v, v, v, 255];
  const p = r.pal!;
  let i = v;
  if (r.bpp < 8) {
    const col = (r.rtl ? r.w - 1 - x : x) * r.bpp;
    i = (v >> (8 - r.bpp - (col % 8))) & ((1 << r.bpp) - 1);
  }
  i -= p.first ?? 0;
  if (i < 0 || i >= p.n) return null;
  const e = le(b, p.o + i * p.es, p.es);
  return e === null ? null : rgba(e, p.m);
}

/** Pixels the viewer draws; a larger image is described but not drawn. */
export const DRAW_MAX = 4096 * 4096;

/** The whole image as RGBA rows from the top, for a canvas; missing pixels stay transparent. */
export function rgbaOf(b: Uint8Array, r: Raster): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const c = colourAt(b, r, x, y);
      if (c) out.set(c, (y * r.w + x) * 4);
    }
  return out;
}
