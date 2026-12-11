// The glossary's small decoders, shared by the build (the first result is in the HTML) and the page.
import { crc32js } from '../core/bytes';
import type { Demo } from './glossary';

/** Hex typed by hand: "89 50 4E 47", "0x89,0xd,0xa", "\x89\x50", "89504e47". Separated tokens of one or two
 * digits are one byte each; longer runs are read in pairs, and an odd last digit of a run is dropped. */
export function parseHex(s: string): Uint8Array {
  const out: number[] = [];
  for (const tok of s.split(/0x|[^0-9a-f]+/i)) {
    if (tok.length <= 2) {
      if (tok) out.push(parseInt(tok, 16));
      continue;
    }
    for (let i = 0; i + 1 < tok.length; i += 2) out.push(parseInt(tok.slice(i, i + 2), 16));
  }
  return Uint8Array.from(out);
}

/** True when parseHex dropped the odd last digit of a run, so the user can be told. */
export const oddHex = (s: string) => s.split(/0x|[^0-9a-f]+/i).some((tok) => tok.length > 2 && tok.length % 2 === 1);

export const HALF_BYTE = (tr: boolean) => (tr ? 'Son yarım byte (tek hex hanesi) yok sayıldı.' : 'The last half byte (one hex digit) was ignored.');

export const hexOf = (b: Uint8Array) => [...b].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join(' ');

/** Reads LEB128 (little end first) or VLQ (big end first) from the start of b. */
export function varint(b: Uint8Array, bigFirst = false) {
  let u = 0n;
  let n = 0;
  for (; n < b.length && n < 10; n++) {
    const g = BigInt(b[n]! & 0x7f);
    u = bigFirst ? (u << 7n) | g : u | (g << BigInt(7 * n));
    if (!(b[n]! & 0x80)) return { u, n: n + 1, done: true };
  }
  return { u, n, done: false };
}

export function sleb128(b: Uint8Array) {
  const { u, n, done } = varint(b);
  const bits = BigInt(7 * n);
  return done && n && b[n - 1]! & 0x40 ? u - (1n << bits) : u;
}

export function adler32(b: Uint8Array) {
  let a = 1;
  let s = 0;
  for (const v of b) {
    a = (a + v) % 65521;
    s = (s + a) % 65521;
  }
  return ((s << 16) | a) >>> 0;
}

export function entropy(b: Uint8Array) {
  if (!b.length) return 0;
  const h = new Map<number, number>();
  for (const v of b) h.set(v, (h.get(v) ?? 0) + 1);
  let e = 0;
  for (const c of h.values()) e -= (c / b.length) * Math.log2(c / b.length);
  return e;
}

const u32 = (b: Uint8Array, le: boolean) => (le ? (b[0]! | (b[1]! << 8) | (b[2]! << 16) | (b[3]! << 24)) >>> 0 : ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0);
const h8 = (v: number) => '0x' + v.toString(16).toUpperCase().padStart(8, '0');

/** What each decoder reads: text or hex, and the example it opens with. */
export const DEMO_INPUT: Record<Demo, { hex: boolean; value: string }> = {
  leb128: { hex: true, value: 'E5 8E 26' },
  endian: { hex: true, value: '01 02 03 04' },
  crc32: { hex: false, value: '123456789' },
  adler32: { hex: false, value: 'Wikipedia' },
  entropy: { hex: false, value: 'aaaaaaaabbbbcc' },
  fourcc: { hex: false, value: 'RIFF' },
  unixtime: { hex: true, value: '80 8E 0A 66' },
  dosdate: { hex: true, value: '00 50 21 58' },
};

/** The decoded result as lines of "label: value", plus a note when hex input lost a half byte. */
export function decode(kind: Demo, input: string, tr: boolean): string[] {
  const out = lines(kind, input, tr);
  return DEMO_INPUT[kind].hex && oddHex(input) ? [...out, HALF_BYTE(tr)] : out;
}

function lines(kind: Demo, input: string, tr: boolean): string[] {
  const L = (en: string, t: string) => (tr ? t : en);
  const text = new TextEncoder().encode(input);
  const b = DEMO_INPUT[kind].hex ? parseHex(input) : text;
  if (!b.length) return [L('Type some bytes.', 'Birkaç byte yazın.')];
  switch (kind) {
    case 'leb128': {
      const r = varint(b);
      const v = varint(b, true);
      if (!r.done && r.n < b.length) return [L('Longer than 10 bytes: more than 64 bits.', '10 byte’tan uzun: 64 bitten fazla.')];
      if (!r.done) return [L('Unfinished: every byte has its top bit set.', 'Bitmemiş: her byte’ın üst biti 1.')];
      return [
        ...(r.u >> 64n ? [L('Over 64 bits: too large for a 64-bit LEB128.', '64 bitten büyük: 64 bitlik bir LEB128’e sığmaz.')] : []),
        `${L('Unsigned LEB128', 'İşaretsiz LEB128')}: ${r.u}`,
        `${L('Signed LEB128', 'İşaretli LEB128')}: ${sleb128(b)}`,
        `VLQ (${L('big end first', 'büyük uç önce')}): ${v.u}`,
        `${L('Bytes used', 'Kullanılan byte')}: ${r.n} (${hexOf(b.subarray(0, r.n))})`,
      ];
    }
    case 'endian': {
      const out: string[] = [];
      if (b.length >= 2) out.push(`u16 LE: ${b[0]! | (b[1]! << 8)}`, `u16 BE: ${(b[0]! << 8) | b[1]!}`);
      if (b.length >= 4) out.push(`u32 LE: ${u32(b, true)} (${h8(u32(b, true))})`, `u32 BE: ${u32(b, false)} (${h8(u32(b, false))})`);
      return out.length ? out : [L('Type at least two bytes.', 'En az iki byte yazın.')];
    }
    case 'crc32': {
      const c = crc32js(text, 0, text.length) >>> 0;
      return [`CRC-32: ${h8(c)}`, `${L('Stored big-endian', 'Big-endian saklanmış')}: ${hexOf(new Uint8Array([c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255, c & 255]))}`, `${L('Stored little-endian', 'Little-endian saklanmış')}: ${hexOf(new Uint8Array([c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24]))}`];
    }
    case 'adler32':
      return [`Adler-32: ${h8(adler32(text))}`, `${L('Bytes', 'Byte’lar')}: ${text.length}`];
    case 'entropy':
      return [`${L('Entropy', 'Entropi')}: ${entropy(text).toFixed(3)} ${L('bits per byte', 'bit / byte')}`, `${L('Distinct byte values', 'Farklı byte değeri')}: ${new Set(text).size} / ${text.length}`];
    case 'fourcc': {
      const c = text.subarray(0, 4);
      if (c.length < 4) return [L('A FourCC has four characters.', 'Bir FourCC dört karakterdir.')];
      return [`${L('Bytes', 'Byte’lar')}: ${hexOf(c)}`, `u32 LE: ${h8(u32(c, true))}`, `u32 BE: ${h8(u32(c, false))}`];
    }
    case 'unixtime': {
      if (b.length < 4) return [L('Type four bytes.', 'Dört byte yazın.')];
      const s = u32(b, true);
      return [`u32 LE: ${s}`, `UTC: ${new Date(s * 1000).toISOString().replace('.000Z', 'Z')}`];
    }
    case 'dosdate': {
      if (b.length < 4) return [L('Type four bytes: time, then date.', 'Dört byte yazın: önce saat, sonra tarih.')];
      const tm = b[0]! | (b[1]! << 8);
      const dt = b[2]! | (b[3]! << 8);
      const p = (v: number) => String(v).padStart(2, '0');
      const [mo, d, h, mi, s2] = [(dt >> 5) & 15, dt & 31, tm >> 11, (tm >> 5) & 63, tm & 31];
      if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s2 > 29) return [L('Not a valid DOS date/time: a field is out of range.', 'Geçerli bir DOS tarihi/saati değil: bir alan aralık dışında.')];
      return [`${L('Date', 'Tarih')}: ${1980 + (dt >> 9)}-${p(mo)}-${p(d)}`, `${L('Time', 'Saat')}: ${p(h)}:${p(mi)}:${p(s2 * 2)}`];
    }
  }
}
