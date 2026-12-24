// Deflate64, as ZIP (method 9) and 7z have it: DEFLATE with distances up to 64 KB and matches up to 64 KB long. Loaded only with a file that needs it.
import { INFLATE_MAX } from './bytes';
import type { Unpacked } from './lzma';

// base and extra bits of the length codes 257..285 and the distance codes 0..31; the last length code and the last two distances are not those of DEFLATE
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 3];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 16];
const DBASE = Array.from({ length: 32 }, (_, i) => (i < 4 ? i : (2 | (i & 1)) << ((i >> 1) - 1)) + 1);
const DEXT = DBASE.map((_, i) => (i < 4 ? 0 : (i >> 1) - 1));
const CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A code: `fast` is looked up with the next `k` bits and gives symbol << 4 | length; codes longer than that are read bit by bit. */
interface Huff { k: number; fast: Uint16Array; count: Uint16Array; symbol: Uint16Array }
/** Null for a code that no packer may write: too many codes, or too few when there is more than one 1-bit code. */
function huff(lens: Uint8Array, complete: boolean): Huff | null {
  const count = new Uint16Array(16);
  for (const l of lens) count[l]!++;
  const used = lens.length - count[0]!;
  let left = 1;
  for (let l = 1; l < 16; l++) if ((left = (left << 1) - count[l]!) < 0) return null;
  if (left > 0 && (complete || used > 1 || count[1] !== used)) return null;
  const first = new Uint16Array(16), at = new Uint16Array(16);
  let k = 1;
  for (let l = 1; l < 16; l++) {
    if (count[l]) k = Math.min(l, 10);
    if (l < 15) {
      first[l + 1] = (first[l]! + count[l]!) << 1;
      at[l + 1] = at[l]! + count[l]!;
    }
  }
  const symbol = new Uint16Array(used), fast = new Uint16Array(1 << k);
  for (let s = 0; s < lens.length; s++) {
    const l = lens[s]!;
    if (!l) continue;
    symbol[at[l]!++] = s;
    let c = first[l]!++;
    if (l > k) continue;
    // the stream has the high bit of a code first, the table is looked up with the low bit first
    let r = 0;
    for (let i = 0; i < l; i++, c >>= 1) r = (r << 1) | (c & 1);
    for (; r < fast.length; r += 1 << l) fast[r] = (s << 4) | l;
  }
  return { k, fast, count, symbol };
}
let fixed: [Huff, Huff] | undefined;

/** Unpacks one raw Deflate64 stream from the start of b; `used` says where it ended. */
export function inflate64(b: Uint8Array, cap = INFLATE_MAX): Unpacked {
  const len = b.length;
  let out = new Uint8Array(Math.min(cap, len * 4 + 4096));
  let n = 0;
  let p = 0;
  let buf = 0; // the low `cnt` bits are still to be read; past the end of b come zeros
  let cnt = 0;
  const bits = (k: number) => {
    while (cnt < k) {
      buf |= b[p++]! << cnt;
      cnt += 8;
    }
    const v = buf & ((1 << k) - 1);
    buf >>>= k;
    cnt -= k;
    return v;
  };
  const cut = () => p - (cnt >> 3) > len;
  /** The next symbol, -1 when the bits are no code. */
  const decode = (h: Huff) => {
    while (cnt < 15) {
      buf |= b[p++]! << cnt;
      cnt += 8;
    }
    const f = h.fast[buf & ((1 << h.k) - 1)]!;
    if (f) {
      buf >>>= f & 15;
      cnt -= f & 15;
      return f >> 4;
    }
    for (let l = 1, code = 0, first = 0, i = 0; l < 16; l++) {
      code |= (buf >>> (l - 1)) & 1;
      const c = h.count[l]!;
      if (code - c < first) {
        buf >>>= l;
        cnt -= l;
        return h.symbol[i + code - first]!;
      }
      i += c;
      first = (first + c) << 1;
      code <<= 1;
    }
    return -1;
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
  /** The two codes of a dynamic block. */
  const codes = (): [Huff, Huff] | null => {
    const nlen = bits(5) + 257;
    const ndist = bits(5) + 1;
    const ncode = bits(4) + 4;
    if (nlen > 286) return null;
    const cl = new Uint8Array(19);
    for (let i = 0; i < ncode; i++) cl[CLORDER[i]!] = bits(3);
    const ch = huff(cl, true);
    if (!ch) return null;
    const lens = new Uint8Array(nlen + ndist);
    for (let i = 0; i < lens.length; ) {
      const s = decode(ch);
      if (s < 16) {
        lens[i++] = s;
        continue;
      }
      if (s === 16 && !i) return null;
      const prev = s === 16 ? lens[i - 1]! : 0;
      const rep = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
      if (i + rep > lens.length) return null;
      lens.fill(prev, i, (i += rep));
    }
    const lit = lens[256] ? huff(lens.subarray(0, nlen), false) : null;
    const dist = lit && huff(lens.subarray(nlen), false);
    return dist && [lit!, dist];
  };
  const walk = (): 'end' | 'cut' | 'bad' | 'over' => {
    for (let last = 0; !last; ) {
      last = bits(1);
      const type = bits(2);
      if (cut()) return 'cut';
      if (type === 3) return 'bad';
      if (!type) {
        // stored: skip to the byte boundary, then LEN and its one's complement NLEN
        p -= cnt >> 3;
        buf = cnt = 0;
        if (p + 4 > len) return 'cut';
        const size = b[p]! | (b[p + 1]! << 8);
        if ((size ^ (b[p + 2]! | (b[p + 3]! << 8))) !== 0xffff) return 'bad';
        p += 4;
        const k = Math.min(size, len - p);
        const m = room(k);
        out.set(b.subarray(p, p + m), n);
        n += m;
        p += m;
        if (m < k) return 'over';
        if (k < size) return 'cut';
        continue;
      }
      fixed ??= [huff(Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), true)!, huff(new Uint8Array(32).fill(5), true)!];
      const pair = type === 1 ? fixed : codes();
      if (cut()) return 'cut';
      if (!pair) return 'bad';
      const [lit, dist] = pair;
      for (;;) {
        const s = decode(lit);
        if (p > len && cut()) return 'cut';
        if (s < 0) return p > len ? 'cut' : 'bad';
        if (s < 256) {
          if (n >= out.length && !room(1)) return 'over';
          out[n++] = s;
          continue;
        }
        if (s === 256) break;
        if (s > 285) return 'bad';
        const l = LBASE[s - 257]! + bits(LEXT[s - 257]!);
        const ds = decode(dist);
        const d = ds < 0 ? 0 : DBASE[ds]! + bits(DEXT[ds]!);
        if (p > len && (ds < 0 || cut())) return 'cut';
        if (!d || d > n) return 'bad';
        const m = room(l);
        const f = n - d;
        if (m > 24 && d >= m) out.copyWithin(n, f, f + m);
        else for (let i = 0; i < m; i++) out[n + i] = out[f + i]!;
        n += m;
        if (m < l) return 'over';
      }
    }
    return 'end';
  };
  const stop = walk();
  return { out: out.subarray(0, n), used: Math.min(p - (cnt >> 3), len), end: stop === 'end', err: stop === 'bad', over: stop === 'over' };
}
