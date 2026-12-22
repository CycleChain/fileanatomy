import { Unzlib } from 'fflate';
import type { T } from './i18n';

export type Int = number | bigint;

export interface Reader {
  len: number;
  u8(o: number): number;
  u16(o: number): number;
  u32(o: number): number;
  big(o: number): bigint;
  /** Latin-1 string, cut at the end of the file. */
  str(o: number, n: number): string;
  utf(o: number, n: number): string;
}

export function reader(b: Uint8Array, littleEndian: boolean): Reader {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    len: b.length,
    u8: (o) => v.getUint8(o),
    u16: (o) => v.getUint16(o, littleEndian),
    u32: (o) => v.getUint32(o, littleEndian),
    big: (o) => v.getBigUint64(o, littleEndian),
    str: (o, n) => {
      let s = '';
      for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]!);
      return s;
    },
    utf: (o, n) => new TextDecoder().decode(b.subarray(o, o + n)),
  };
}

/** True when b holds the Latin-1 string `sig` at offset `o`. */
export const at = (b: Uint8Array, o: number, sig: string) => {
  if (o + sig.length > b.length) return false;
  for (let i = 0; i < sig.length; i++) if (b[o + i] !== sig.charCodeAt(i)) return false;
  return true;
};

export const hx = (x: Int) => '0x' + x.toString(16).toUpperCase();
export const pad = (x: number) => String(x).padStart(2, '0');
export const by = (x: Int) => x + ' byte';
/** A stored float for showing; one that is infinite or not a number is said in words. */
export const float = (t: T, x: number, unit = '', show: (x: number) => string = String) => (Number.isFinite(x) ? show(x) + unit : t('not a usable number', 'kullanılabilir bir sayı değil'));
/** As `float`, for typed values where NaN and infinity are legal: they are named exactly. */
export const typed = (t: T, x: number, show: (x: number) => string = String) => (Number.isFinite(x) ? show(x) : Number.isNaN(x) ? t('NaN (not a number)', 'NaN (sayı değil)') : (x < 0 ? '-' : '') + t('infinity', 'sonsuz'));
/** Where the first infinite or NaN float of `w` bytes in [o, z) stands, or -1. */
export const badFloat = (b: Uint8Array, o: number, z: number, w = 4, le = true) => {
  const hi = le ? w - 1 : 0, next = le ? w - 2 : 1, m = w === 4 ? 0x80 : 0xf0;
  for (z = Math.min(z, b.length); o + w <= z; o += w) if ((b[o + hi]! & 0x7f) === 0x7f && (b[o + next]! & m) === m) return o;
  return -1;
};
/** Says which value of a field that lists none is infinite or not a number. */
export const badAt = (t: T, o: number) => t(`the value at ${hx(o)} is not a usable number`, `${hx(o)} konumundaki değer kullanılabilir bir sayı değil`);
export const H2 = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'));

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ESC[c]!);

const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export type Crc32 = (b: Uint8Array, a: number, z: number) => number;

/** Plain JS CRC-32 over b[a..z); the reference and the fallback for the Rust/WASM one. */
export const crc32js: Crc32 = (b, a, z) => {
  let c = ~0;
  for (let i = a; i < z; i++) c = CRC[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
};

let crcImpl: Crc32 = crc32js;
export const crc32: Crc32 = (b, a, z) => crcImpl(b, a, z);
/** Swaps in a faster implementation (the WASM core in the browser). */
export const useCrc32 = (fn: Crc32) => {
  crcImpl = fn;
};

/** Adler-32 of RFC 1950. */
export function adler32(b: Uint8Array) {
  let x = 1;
  let y = 0;
  for (let i = 0; i < b.length; ) {
    // 5552 is the most bytes whose sums stay below 2^32
    for (const z = Math.min(b.length, i + 5552); i < z; i++) y += x += b[i]!;
    x %= 65521;
    y %= 65521;
  }
  return ((y << 16) | x) >>> 0;
}

export type Codec = 'deflate' | 'zlib' | 'zstd';
/**
 * Decompressed bytes of b[a..z), at most `cap`; `end` is false when the stream is corrupt, cut short or over the cap,
 * `err` true when it is corrupt (not merely cut short), `used` how many input bytes the stream took (its length once it ended).
 * Null when the codec is not available.
 */
export type Inflate = (b: Uint8Array, a: number, z: number, codec: Codec, cap?: number) => { out: Uint8Array; end: boolean; err: boolean; used: number } | null;

/** Most bytes one stream is inflated to, so a decompression bomb cannot exhaust memory. */
export const INFLATE_MAX = 64 << 20;

/** Joins chunks into one array of length n (n ≤ their total). */
export function concat(parts: Uint8Array[], n: number) {
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of parts) {
    if (o >= n) break;
    out.set(c.subarray(0, n - o), o);
    o += Math.min(c.length, n - o);
  }
  return out;
}

// RFC 1951 tables: base and extra bits of the length codes 257..285 and the distance codes 0..29
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const EOF = new Error('eof');
const BAD = new Error('bad');
const OVER = new Error('over');

interface Huff { count: Uint16Array; symbol: Uint16Array }
/**
 * Canonical Huffman code from code lengths. Too many codes is corrupt; with `complete`, so are too few (other than a single code),
 * which a dynamic block must avoid: the fixed distance code uses 30 of its 32 codes.
 */
function huff(lens: ArrayLike<number>, complete: 0 | 1 | 2): Huff {
  const count = new Uint16Array(16);
  for (let i = 0; i < lens.length; i++) count[lens[i]!]!++;
  let left = 1;
  for (let l = 1; l < 16; l++) if ((left = (left << 1) - count[l]!) < 0) throw BAD;
  // as zlib: an incomplete dynamic code is fine only when empty or a single 1-bit code
  if (left > 0 && (complete === 2 || (complete === 1 && (count[1]! > 1 || lens.length - count[0]! - count[1]! !== 0)))) throw BAD;
  const offs = new Uint16Array(16);
  for (let l = 1; l < 15; l++) offs[l + 1] = offs[l]! + count[l]!;
  const symbol = new Uint16Array(lens.length);
  for (let i = 0; i < lens.length; i++) if (lens[i]) symbol[offs[lens[i]!]!++] = i;
  return { count, symbol };
}
let fixed: [Huff, Huff] | undefined;

/**
 * Raw DEFLATE decoder (stored, fixed and dynamic Huffman blocks) for when the WASM core is not there.
 * It knows exactly where the final block ends, so `used` is the stream's length even with a trailer or more data after it.
 */
function inflateRaw(b: Uint8Array, a: number, z: number, cap: number) {
  let pos = a;
  let buf = 0;
  let cnt = 0;
  // z may be the end of the whole file (one member of many): start small and let room() double it
  let out = new Uint8Array(Math.min(cap, 1 << 12));
  let n = 0;
  const bits = (k: number) => {
    while (cnt < k) {
      if (pos >= z) throw EOF;
      buf |= b[pos++]! << cnt;
      cnt += 8;
    }
    const v = buf & ((1 << k) - 1);
    buf >>>= k;
    cnt -= k;
    return v;
  };
  /** Makes room for k more bytes and returns how many fit under the cap. */
  const room = (k: number) => {
    if (n + k > out.length && out.length < cap) {
      const o = new Uint8Array(Math.min(cap, Math.max(n + k, out.length * 2)));
      o.set(out.subarray(0, n));
      out = o;
    }
    return Math.min(k, cap - n);
  };
  const decode = (h: Huff) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let l = 1; l < 16; l++) {
      code |= bits(1);
      const c = h.count[l]!;
      if (code - c < first) return h.symbol[index + code - first]!;
      index += c;
      first = (first + c) << 1;
      code <<= 1;
    }
    throw BAD;
  };
  let end = false;
  let err = false;
  try {
    for (let last = 0; !last; ) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        // stored: skip to the byte boundary, then LEN and its one's complement NLEN
        buf = cnt = 0;
        if (pos + 4 > z) throw EOF;
        const len = b[pos]! | (b[pos + 1]! << 8);
        if (len !== (~(b[pos + 2]! | (b[pos + 3]! << 8)) & 0xffff)) throw BAD;
        pos += 4;
        const k = Math.min(len, z - pos);
        const m = room(k);
        out.set(b.subarray(pos, pos + m), n);
        n += m;
        pos += k;
        if (m < k) throw OVER;
        if (k < len) throw EOF;
        continue;
      }
      if (type === 3) throw BAD;
      let lit: Huff;
      let dist: Huff;
      if (type === 1) {
        fixed ??= [huff(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), 0), huff(new Array(30).fill(5), 0)];
        [lit, dist] = fixed;
      } else {
        const nlen = bits(5) + 257;
        const ndist = bits(5) + 1;
        const ncode = bits(4) + 4;
        if (nlen > 286 || ndist > 30) throw BAD;
        const cl = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) cl[CLORDER[i]!] = bits(3);
        const ch = huff(cl, 2);
        const lens = new Uint8Array(nlen + ndist);
        for (let i = 0; i < lens.length; ) {
          const sym = decode(ch);
          if (sym < 16) {
            lens[i++] = sym;
            continue;
          }
          const prev = sym === 16 ? (i ? lens[i - 1]! : -1) : 0;
          if (prev < 0) throw BAD;
          const rep = sym === 16 ? 3 + bits(2) : sym === 17 ? 3 + bits(3) : 11 + bits(7);
          if (i + rep > lens.length) throw BAD;
          lens.fill(prev, i, i + rep);
          i += rep;
        }
        if (!lens[256]) throw BAD;
        lit = huff(lens.subarray(0, nlen), 1);
        dist = huff(lens.subarray(nlen), 1);
      }
      for (let sym = decode(lit); sym !== 256; sym = decode(lit)) {
        if (sym < 256) {
          if (!room(1)) throw OVER;
          out[n++] = sym;
          continue;
        }
        sym -= 257;
        if (sym >= 29) throw BAD;
        const len = LBASE[sym]! + bits(LEXT[sym]!);
        const ds = decode(dist);
        if (ds >= 30) throw BAD;
        const d = DBASE[ds]! + bits(DEXT[ds]!);
        if (d > n) throw BAD;
        const m = room(len);
        for (let i = 0; i < m; i++, n++) out[n] = out[n - d]!;
        if (m < len) throw OVER;
      }
    }
    end = true;
  } catch (e) {
    if (e === BAD) err = true;
    else if (e !== OVER && e !== EOF) throw e;
  }
  // the partial last byte belongs to the stream; whole bytes are never held in the bit buffer
  // a right-sized copy when most of the buffer is unused, so callers that keep many results do not keep the slack
  return { out: n < out.length >> 1 ? out.slice(0, n) : out.subarray(0, n), end, err, used: end ? pos - a : z - a };
}

/** Plain JS fallback for DEFLATE and zlib; zstd needs the WASM core. */
export const inflateJs: Inflate = (b, a, z, codec, cap = INFLATE_MAX) => {
  if (codec === 'zstd') return null;
  if (codec === 'deflate') return inflateRaw(b, a, z, cap);
  const parts: Uint8Array[] = [];
  let n = 0;
  let end = false;
  let err = false;
  const s = new Unzlib((c) => {
    if (n < cap) parts.push(c);
    n += c.length;
  });
  try {
    for (let p = a; n < cap; p += 1 << 16) {
      const last = p + (1 << 16) >= z;
      s.push(b.subarray(p, Math.min(z, p + (1 << 16))), last);
      if (last) {
        end = true;
        break;
      }
    }
  } catch (e) {
    // code 0 is "unexpected EOF": the input ran out, anything else is corrupt data
    err = (e as { code?: number }).code !== 0;
  }
  return { out: concat(parts, Math.min(n, cap)), end: end && n <= cap, err, used: z - a };
};

let inflateImpl: Inflate = inflateJs;
let memo: { b: Uint8Array; a: number; z: number; codec: Codec; cap: number; r: ReturnType<Inflate> } | null = null;
/** The gzip parser and the archive listing inflate the same stream, so the last result is kept and it runs once. */
export const inflate: Inflate = (b, a, z, codec, cap = INFLATE_MAX) => {
  if (memo?.b !== b || memo.a !== a || memo.z !== z || memo.codec !== codec || memo.cap !== cap) memo = { b, a, z, codec, cap, r: inflateImpl(b, a, z, codec, cap) };
  return memo.r;
};
/** Swaps in a faster implementation (the WASM core in the browser). */
export const useInflate = (fn: Inflate) => {
  inflateImpl = fn;
  memo = null;
};

/** Offset of the DEFLATE data after a gzip member header (RFC 1952), or -1 when the header is not whole. */
export function gzipDataStart(b: Uint8Array) {
  if (b.length < 10 || b[0] !== 0x1f || b[1] !== 0x8b) return -1;
  const fl = b[3]!;
  let p = 10;
  if (fl & 4) p = p + 2 > b.length ? b.length : p + 2 + (b[p]! | (b[p + 1]! << 8));
  for (const bit of [8, 16]) {
    if (!(fl & bit)) continue;
    const z = b.indexOf(0, p);
    if (z < 0) return -1;
    p = z + 1;
  }
  if (fl & 2) p += 2;
  return p < b.length ? p : -1;
}
