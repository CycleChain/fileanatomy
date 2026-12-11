import { Inflate as InflateStream, Unzlib } from 'fflate';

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

/** fflate fallback for DEFLATE and zlib; zstd needs the WASM core. */
export const inflateJs: Inflate = (b, a, z, codec, cap = INFLATE_MAX) => {
  if (codec === 'zstd') return null;
  const parts: Uint8Array[] = [];
  let n = 0;
  let end = false;
  let err = false;
  let fed = 0;
  const s = new (codec === 'zlib' ? Unzlib : InflateStream)((c) => {
    if (n < cap) parts.push(c);
    n += c.length;
  });
  // fflate 0.7.5 internals: s.s.f with no s.s.l is a finished final block, s.p the unread input, s.s.p its bit offset
  const st = s as unknown as { p: Uint8Array; s: { f?: number; l?: unknown; p?: number } };
  try {
    for (let p = a; n < cap; p += 1 << 16) {
      const last = p + (1 << 16) >= z;
      const c = b.subarray(p, Math.min(z, p + (1 << 16)));
      fed += c.length;
      s.push(c, last);
      // a DEFLATE stream can end before z, with a gzip trailer or the next member after it
      if (last || (codec === 'deflate' && st.s.f && !st.s.l)) {
        end = true;
        break;
      }
    }
  } catch (e) {
    // code 0 is "unexpected EOF": the input ran out, anything else is corrupt data
    err = (e as { code?: number }).code !== 0;
  }
  const used = end && codec === 'deflate' ? fed - st.p.length + (st.s.p ? 1 : 0) : fed;
  return { out: concat(parts, Math.min(n, cap)), end: end && n <= cap, err, used };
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
