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
