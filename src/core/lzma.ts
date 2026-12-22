// LZMA, LZMA2 and whole .xz files, with the branch and Delta filters 7z and xz put in front of them. Loaded only with a file that needs it.
import { at, crc32, INFLATE_MAX } from './bytes';
import type { Coder } from './listing';

export interface Unpacked {
  /** What came out, right up to the damage or the cut. */
  out: Uint8Array;
  /** How many input bytes were read. */
  used: number;
  /** Everything that was asked for came out, and the data ended as it should. */
  end: boolean;
  /** The data is corrupt, not merely cut short. */
  err: boolean;
  /** More would have come out than the cap allows. */
  over: boolean;
}

// where each group of probabilities starts in the one array
const REP = 192, REP_G0 = 204, REP_G1 = 216, REP_G2 = 228, REP0_LONG = 240, SLOT = 432, SPEC = 688, ALIGN = 803, LEN = 819, REP_LEN = 1333, LIT = 1846;
/** The longest match; the output always has room for one past the limit, so the loop need not check. */
const MATCH_MAX = 273;

/** Why run() stopped: at the limit, past it, at an end marker, at the end of the input, or at corrupt data. */
type Stop = 'full' | 'long' | 'mark' | 'cut' | 'bad';

/** One output with the state of the LZMA decoder that writes it. */
class Lzma {
  out: Uint8Array;
  n = 0;
  /** Where the dictionary starts: after a reset, matches reach no further back. */
  base = 0;
  private probs = new Uint16Array(0);
  private lc = 0;
  private lp = 0;
  private pb = 0;
  private st = 0;
  private reps = [0, 0, 0, 0];

  constructor(readonly b: Uint8Array, readonly cap: number) {
    this.out = new Uint8Array(Math.min(cap, b.length * 4 + 4096) + MATCH_MAX);
  }

  /** The lc/lp/pb byte; false when it is not a legal one. */
  props(d: number, most = 12) {
    if (d >= 225) return false;
    this.lc = d % 9;
    this.lp = ((d / 9) | 0) % 5;
    this.pb = (d / 45) | 0;
    if (this.lc + this.lp > most) return false;
    this.reset();
    return true;
  }

  reset() {
    const n = LIT + (768 << (this.lc + this.lp));
    if (this.probs.length !== n) this.probs = new Uint16Array(n);
    this.probs.fill(1024);
    this.st = 0;
    this.reps = [0, 0, 0, 0];
  }

  /** Makes room for output up to n. */
  room(n: number) {
    if (n + MATCH_MAX <= this.out.length) return;
    const o = new Uint8Array(Math.min(this.cap, Math.max(n, this.out.length * 2)) + MATCH_MAX);
    o.set(this.out.subarray(0, this.n));
    this.out = o;
  }

  /** Stored bytes, as LZMA2 has them. */
  copy(a: number, z: number) {
    this.room(this.n + z - a);
    this.out.set(this.b.subarray(a, z), this.n);
    this.n += z - a;
  }

  /**
   * Decodes the range-coded data at b[p..z) until the output has `limit` bytes (at most the cap). `tail`: an end marker may follow there,
   * or 'must' when the size is not known. `clean`: the range coder ended on zero, as it does after the last symbol.
   */
  run(p: number, z: number, limit: number, tail: '' | 'may' | 'must'): { p: number; stop: Stop; clean: boolean } {
    const b = this.b;
    if (p + 5 > z) return { p: z, stop: 'cut', clean: false };
    const P = this.probs;
    const base = this.base, lc = this.lc, lpm = (1 << this.lp) - 1, pbm = (1 << this.pb) - 1;
    let out = this.out, n = this.n, st = this.st;
    let [r0, r1, r2, r3] = this.reps as [number, number, number, number];
    let range = 0xffffffff;
    let code = ((b[p + 1]! << 24) | (b[p + 2]! << 16) | (b[p + 3]! << 8) | b[p + 4]!) >>> 0;
    if (b[p] || code === 0xffffffff) return { p, stop: 'bad', clean: false };
    p += 5;
    // reads past the end of b give undefined, which counts as 0; the loop sees p > z and drops the symbol
    const bit = (i: number): number => {
      const v = P[i]!;
      const bound = (range >>> 11) * v;
      let r: number;
      if (code < bound) {
        range = bound;
        P[i] = v + ((2048 - v) >> 5);
        r = 0;
      } else {
        range -= bound;
        code -= bound;
        P[i] = v - (v >> 5);
        r = 1;
      }
      if (range < 0x1000000) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | b[p++]!) >>> 0;
      }
      return r;
    };
    const tree = (o: number, k: number) => {
      let m = 1;
      for (let i = 0; i < k; i++) m = (m << 1) | bit(o + m);
      return m - (1 << k);
    };
    const back = (o: number, k: number) => {
      let m = 1;
      let v = 0;
      for (let i = 0; i < k; i++) {
        const x = bit(o + m);
        m = (m << 1) | x;
        v |= x << i;
      }
      return v;
    };
    const len = (o: number, ps: number) => (!bit(o) ? tree(o + 2 + ps * 8, 3) : !bit(o + 1) ? 8 + tree(o + 130 + ps * 8, 3) : 16 + tree(o + 258, 8));
    let stop: Stop;
    for (let prev = n; ; ) {
      if (p > z) {
        stop = 'cut';
        n = prev;
        break;
      }
      if (n >= limit) {
        if (n > limit) {
          stop = 'long';
          n = limit;
          break;
        }
        if (!tail || (tail === 'may' && !code)) {
          stop = 'full';
          break;
        }
      }
      if (n + MATCH_MAX > out.length) {
        this.n = n;
        this.room(n + 1);
        out = this.out;
      }
      prev = n;
      const ps = (n - base) & pbm;
      if (!bit(st * 16 + ps)) {
        const o = LIT + 768 * ((((n - base) & lpm) << lc) + ((n > base ? out[n - 1]! : 0) >> (8 - lc)));
        let m = 1;
        if (st >= 7) {
          let mb = out[n - r0 - 1]!;
          do {
            const k = (mb >> 7) & 1;
            mb <<= 1;
            const x = bit(o + ((1 + k) << 8) + m);
            m = (m << 1) | x;
            if (k !== x) break;
          } while (m < 256);
        }
        while (m < 256) m = (m << 1) | bit(o + m);
        out[n++] = m;
        st = st < 4 ? 0 : st < 10 ? st - 3 : st - 6;
        continue;
      }
      let l = 1;
      if (!bit(REP + st)) {
        r3 = r2;
        r2 = r1;
        r1 = r0;
        l = len(LEN, ps);
        st = st < 7 ? 7 : 10;
        const s = tree(SLOT + Math.min(l, 3) * 64, 6);
        l += 2;
        if (s < 4) r0 = s;
        else {
          const k = (s >> 1) - 1;
          let d = (2 | (s & 1)) << k;
          if (s < 14) d += back(SPEC + d - s, k);
          else {
            let h = 0;
            for (let i = k - 4; i > 0; i--) {
              range >>>= 1;
              h <<= 1;
              if (code >= range) {
                code -= range;
                h |= 1;
              }
              if (range < 0x1000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | b[p++]!) >>> 0;
              }
            }
            d += (h << 4) + back(ALIGN, 4);
          }
          r0 = d >>> 0;
          if (r0 === 0xffffffff) {
            stop = p > z ? 'cut' : 'mark';
            break;
          }
        }
      } else {
        let short = false;
        if (!bit(REP_G0 + st)) short = !bit(REP0_LONG + st * 16 + ps);
        else {
          let d = r1;
          if (bit(REP_G1 + st)) {
            d = r2;
            if (bit(REP_G2 + st)) {
              d = r3;
              r3 = r2;
            }
            r2 = r1;
          }
          r1 = r0;
          r0 = d;
        }
        if (short) st = st < 7 ? 9 : 11;
        else {
          l = 2 + len(REP_LEN, ps);
          st = st < 7 ? 8 : 11;
        }
      }
      if (r0 >= n - base) {
        stop = p > z ? 'cut' : 'bad';
        break;
      }
      const f = n - r0 - 1;
      if (l > 24 && r0 + 1 >= l) out.copyWithin(n, f, f + l);
      else for (let i = 0; i < l; i++) out[n + i] = out[f + i]!;
      n += l;
    }
    this.n = n;
    this.st = st;
    this.reps = [r0, r1, r2, r3];
    return { p, stop, clean: !code };
  }
  /** Decodes LZMA2 chunks from b[p] until the one that ends them ('mark') or until the output has `limit` bytes and more would come ('long'). */
  lzma2(p: number, limit: number): { p: number; stop: Stop } {
    const b = this.b;
    let fresh = true; // the first chunk must reset the dictionary
    let ready = false; // properties are set
    for (;;) {
      if (p >= b.length) return { p, stop: 'cut' };
      const c = b[p]!;
      if (!c) return { p: p + 1, stop: 'mark' };
      if (this.n >= limit) return { p, stop: 'long' };
      if (c > 2 && c < 0x80) return { p, stop: 'bad' };
      if (c === 1 || c >= 0xe0) {
        this.base = this.n;
        fresh = ready = false;
      }
      if (fresh || (c >= 0x80 && c < 0xc0 && !ready)) return { p, stop: 'bad' };
      const q = p + (c < 0x80 ? 3 : c < 0xc0 ? 5 : 6);
      if (q > b.length) return { p: b.length, stop: 'cut' };
      const size = (c < 0x80 ? 0 : (c & 0x1f) << 16) + (b[p + 1]! << 8) + b[p + 2]! + 1;
      const n = this.n + size;
      const z = q + (c < 0x80 ? size : (b[p + 3]! << 8) + b[p + 4]! + 1);
      if (c < 0x80) {
        this.copy(q, Math.min(z, b.length, q + limit - this.n));
        if (this.n < n) return n > limit ? { p: q + size - (n - this.n), stop: this.n === limit ? 'long' : 'cut' } : { p: b.length, stop: 'cut' };
      } else {
        if (c >= 0xc0) {
          if (!this.props(b[p + 5]!, 4)) return { p, stop: 'bad' };
          ready = true;
        } else if (c >= 0xa0) this.reset();
        const r = this.run(q, Math.min(z, b.length), Math.min(limit, n), '');
        if (n > limit && this.n === limit) return { p: r.p, stop: 'long' };
        if (r.stop !== 'full' || r.p !== z || !r.clean) return { p: Math.min(r.p, b.length), stop: r.stop === 'cut' && z > b.length ? 'cut' : 'bad' };
      }
      p = z;
    }
  }
}

const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const be32 = (b: Uint8Array, o: number) => (b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!;
const put = (b: Uint8Array, o: number, v: number, n = 4) => {
  for (let i = 0; i < n; i++) b[o + i] = v >>> (8 * i);
};
const putBe = (b: Uint8Array, o: number, v: number) => {
  for (let i = 0; i < 4; i++) b[o + i] = v >>> (24 - 8 * i);
};
const ends = (v: number) => v === 0 || v === 255;

/** The slots of an IA-64 bundle that can hold a branch, as a bit mask for each template from 0x10 on. */
const IA64 = [4, 4, 6, 6, 0, 0, 7, 7, 4, 4, 0, 0, 4, 4, 0, 0];

/** Undoes one filter in place. The branch filters turned relative branch targets into absolute ones, counted from `at`, so that equal targets pack well. */
type Filter = (b: Uint8Array, at: number) => void;
const x86: Filter = (b, at) => {
  // bit i of `mask`: the byte i + 1 back looked like an opcode too, so this one may be part of its operand
  let mask = 0;
  let last = -1;
  for (let i = 0; i + 4 < b.length; ) {
    if ((b[i]! & 0xfe) !== 0xe8) {
      i++;
      continue;
    }
    const gap = i - last;
    mask = gap > 3 ? 0 : (mask << (gap - 1)) & 7;
    last = i;
    const back = mask > 3 ? 3 : mask > 1 ? 2 : mask;
    if (!ends(b[i + 4]!) || (mask && (mask === 3 || mask > 4 || ends(b[i + 4 - back]!)))) {
      mask = ((mask << 1) & 7) | 1;
      i++;
      continue;
    }
    const pc = at + i + 5;
    let v = (u32(b, i + 1) - pc) | 0;
    // the same bytes can come from two targets; the packer took the other one when this byte would have looked converted
    if (mask && ends((v >>> (24 - back * 8)) & 255)) v = ((v ^ ((1 << (32 - back * 8)) - 1)) - pc) | 0;
    put(b, i + 1, v, 3);
    b[i + 4] = v & 0x1000000 ? 255 : 0;
    i += 5;
  }
};
const ppc: Filter = (b, at) => {
  for (let i = 0; i + 4 <= b.length; i += 4) {
    const v = be32(b, i);
    if ((v & 0xfc000003) === 0x48000001) putBe(b, i, 0x48000001 | ((v - at - i) & 0x3fffffc));
  }
};
const ia64: Filter = (b, at) => {
  for (let i = 0; i + 16 <= b.length; i += 16) {
    const mask = IA64[(b[i]! & 31) - 16] ?? 0;
    for (let slot = 0; slot < 3; slot++) {
      if (!((mask >> slot) & 1)) continue;
      const o = i + ((5 + slot * 41) >> 3);
      const sh = BigInt((5 + slot * 41) & 7);
      let w = 0n;
      for (let k = 5; k >= 0; k--) w = (w << 8n) | BigInt(b[o + k]!);
      const v = w >> sh;
      if (((v >> 37n) & 15n) !== 5n || (v >> 9n) & 7n) continue;
      const to = (Number((v >> 13n) & 0xfffffn) + Number((v >> 36n) & 1n) * 0x100000) - ((at + i) >>> 4);
      w = (w & ~(0x8fffffn << (13n + sh))) | (BigInt(to & 0xfffff) << (13n + sh)) | (BigInt((to >> 20) & 1) << (36n + sh));
      for (let k = 0; k < 6; k++) b[o + k] = Number((w >> BigInt(8 * k)) & 255n);
    }
  }
};
const arm: Filter = (b, at) => {
  for (let i = 0; i + 4 <= b.length; i += 4) if (b[i + 3] === 0xeb) put(b, i, (u32(b, i) & 0xffffff) - ((at + i + 8) >>> 2), 3);
};
const thumb: Filter = (b, at) => {
  for (let i = 0; i + 4 <= b.length; i += 2) {
    if ((b[i + 1]! & 0xf8) !== 0xf0 || (b[i + 3]! & 0xf8) !== 0xf8) continue;
    const v = (((b[i + 1]! & 7) << 19) | (b[i]! << 11) | ((b[i + 3]! & 7) << 8) | b[i + 2]!) - ((at + i + 4) >>> 1);
    put(b, i, 0xf800f000 | ((v >>> 11) & 0x7ff) | ((v & 0x7ff) << 16));
    i += 2;
  }
};
const sparc: Filter = (b, at) => {
  for (let i = 0; i + 4 <= b.length; i += 4) {
    if (!(b[i] === 0x40 && b[i + 1]! < 0x40) && !(b[i] === 0x7f && b[i + 1]! >= 0xc0)) continue;
    const v = be32(b, i) - ((at + i) >>> 2);
    putBe(b, i, (v & 0x400000 ? 0x3fc00000 : 0) | (v & 0x3fffff) | 0x40000000);
  }
};
const arm64: Filter = (b, at) => {
  for (let i = 0; i + 4 <= b.length; i += 4) {
    const v = u32(b, i);
    const pc = at + i;
    if (v >>> 26 === 0x25) put(b, i, 0x94000000 | ((v - (pc >>> 2)) & 0x3ffffff)); // BL
    else if ((v & 0x9f000000) >>> 0 === 0x90000000) {
      // ADRP, only within 512 MB either way
      const page = ((v >>> 29) & 3) | ((v >>> 3) & 0x1ffffc);
      if ((page + 0x20000) & 0x1c0000) continue;
      const to = page - (pc >>> 12);
      put(b, i, (v & 0x9000001f) | ((to & 3) << 29) | ((to & 0x3fffc) << 3) | (to & 0x20000 ? 0xe00000 : 0));
    }
  }
};

/** By the ID 7z gives them; the short ones are those of xz too. 7-Zip before 23 wrote the long ones for the branch filters. */
const BRANCH: Record<string, Filter> = {
  '04': x86, '05': ppc, '06': ia64, '07': arm, '08': thumb, '09': sparc, '0a': arm64,
  '03030103': x86, '03030205': ppc, '03030401': ia64, '03030501': arm, '03030701': thumb, '03030805': sparc,
};

function unfilter(b: Uint8Array, filters: Coder[]) {
  for (const [id, props] of filters) {
    if (id === '03') for (let i = (props[0] ?? 0) + 1, d = i; i < b.length; i++) b[i] = b[i]! + b[i - d]!;
    else BRANCH[id]!(b, props.length >= 4 ? u32(Uint8Array.from(props), 0) : 0);
  }
}

const isFilter = ([id]: Coder) => id === '03' || id in BRANCH;

/** Whether unlzma() knows every coder of a chain: LZMA (030101) or LZMA2 (21) first, then only filters. */
export const canUnlzma = (coders: Coder[]) => (coders[0]?.[0] === '030101' || coders[0]?.[0] === '21') && coders.slice(1).every(isFilter);

/**
 * Undoes a chain of coders in the order of unpacking: LZMA or LZMA2 first, then its filters. `size` is what all of b unpacks to, -1 when unknown.
 * `upTo`: only the first so many bytes are needed. A chain that canUnlzma() refuses gives nothing, with `err`.
 */
export function unlzma(b: Uint8Array, coders: Coder[], size = -1, upTo = size, cap = INFLATE_MAX): Unpacked {
  if (!canUnlzma(coders)) return { out: new Uint8Array(), used: 0, end: false, err: true, over: false };
  const all = size < 0 ? Infinity : size;
  // a branch filter looks at up to 16 bytes at once
  const limit = Math.min(all, upTo < 0 ? Infinity : upTo + 16, cap);
  const d = new Lzma(b, limit);
  const [[id, props], ...filters] = coders as [Coder, ...Coder[]];
  const { p, stop } = id === '21' ? d.lzma2(0, limit)
    : d.props(props[0] ?? 255) ? d.run(0, b.length, limit, limit === size ? 'may' : limit === cap ? 'must' : '')
    : { p: 0, stop: 'bad' as const };
  unfilter(d.out.subarray(0, d.n), filters);
  const end = (upTo >= 0 && upTo < all && d.n >= upTo) || (size < 0 ? stop === 'mark' : d.n === size && (stop === 'mark' || stop === 'full'));
  const over = !end && d.n === cap && all > cap && (stop === 'long' || stop === 'full');
  return { out: d.out.subarray(0, upTo < 0 ? d.n : Math.min(d.n, upTo)), used: Math.min(p, b.length), end, err: !end && !over && stop !== 'cut', over };
}

export interface Unxz extends Unpacked {
  /** For each block, where its output begins and the offset of its compressed data. */
  starts: number[];
  /** The kind of a check that does not match, such as CRC-64; `err` is then set too, though the data may have ended well. */
  wrong: string;
  /** The kind of a check that was not compared, such as SHA-256. */
  unchecked: string;
  /** The kind of the check of the block that went past the cap, which was not compared either. */
  late: string;
  /** The filter this page lacks, where unpacking stopped. */
  no: string;
}

/** Two halves of each entry of the CRC-64 table (ECMA-182, reflected), as Numbers do not hold 64 bits. */
let crcTable: [lo: Uint32Array, hi: Uint32Array] | undefined;
/** The CRC-64 of xz as its two 32-bit halves. */
export function crc64(b: Uint8Array): [lo: number, hi: number] {
  if (!crcTable) {
    crcTable = [new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < 256; i++) {
      let [lo, hi] = [i, 0];
      for (let k = 0; k < 8; k++) {
        const x = lo & 1;
        lo = (lo >>> 1) | (hi << 31);
        hi >>>= 1;
        if (x) {
          lo ^= 0xd7870f42;
          hi ^= 0xc96c5795;
        }
      }
      crcTable[0][i] = lo;
      crcTable[1][i] = hi;
    }
  }
  const [L, H] = crcTable;
  let [lo, hi] = [-1, -1];
  for (let i = 0; i < b.length; i++) {
    const k = (lo ^ b[i]!) & 255;
    lo = ((lo >>> 8) | (hi << 24)) ^ L[k]!;
    hi = (hi >>> 8) ^ H[k]!;
  }
  return [~lo >>> 0, ~hi >>> 0];
}

const XZ = '\xfd7zXZ\0';

/** Unpacks an .xz file: every block of every stream, with its sizes, index and checks compared. Bytes that are no stream after the last one are left, so `used` is less than the file. */
export function unxz(b: Uint8Array, cap = INFLATE_MAX): Unxz {
  const d = new Lzma(b, cap);
  const len = b.length;
  const r = { starts: [] as number[], wrong: '', unchecked: '', late: '', no: '' };
  let p = 0;
  let err = false;
  /** A number of 7 bits per byte, low ones first, that ends before z; -1 when it does not. */
  const vli = (z: number) => {
    for (let k = 0, v = 0; k < 9 && p < z; k++) {
      const c = b[p++]!;
      v += (c & 127) * 2 ** (7 * k);
      if (c < 128) return v;
    }
    return -1;
  };
  const sum = (a: number, z: number) => crc32(b, a, z) === u32(b, z);
  const walk = (): Stop => {
    for (;;) {
      if (!at(b, p, XZ)) return len < 6 ? 'cut' : 'bad';
      if (p + 12 > len) return 'cut';
      const check = b[p + 7]!;
      if (b[p + 6] || check > 15) return 'bad';
      // a wrong CRC-32 of a header is damage, but the data may still be whole
      if (!sum(p + 6, p + 8)) err = true;
      const kind = { 1: 'CRC-32', 4: 'CRC-64', 10: 'SHA-256' }[check] ?? '#' + check;
      const width = check && 4 << (((check - 1) / 3) | 0);
      const records: number[] = [];
      p += 12;
      while (b[p]) {
        const h = p;
        const data = h + (b[h]! + 1) * 4;
        const z = data - 4;
        if (data > len) return 'cut';
        if (!sum(h, z)) err = true;
        const flags = b[h + 1]!;
        p += 2;
        const packed = flags & 0x40 ? vli(z) : -2;
        const size = flags & 0x80 ? vli(z) : -2;
        if (flags & 0x3c || packed === -1 || size === -1) return 'bad';
        const chain: Coder[] = [];
        for (let i = 0; i <= (flags & 3); i++) {
          const id = vli(z);
          const n = vli(z);
          if (id < 0 || n < 0 || p + n > z) return 'bad';
          chain.unshift([id.toString(16).padStart(2, '0'), [...b.subarray(p, (p += n))]]);
        }
        const [lz, ...filters] = chain as [Coder, ...Coder[]];
        const no = lz[0] !== '21' ? lz : filters.find((f) => !isFilter(f));
        if (no) {
          r.no = no[0] === '0b' ? 'RISC-V' : '#' + no[0];
          return 'bad';
        }
        const from = d.n;
        r.starts.push(from, data);
        const x = d.lzma2(data, cap);
        const out = d.out.subarray(from, d.n);
        unfilter(out, filters);
        p = x.p;
        if (x.stop === 'long' && check) r.late = kind;
        if (x.stop !== 'mark') return x.stop;
        if ((size >= 0 && size !== out.length) || (packed >= 0 && packed !== p - data)) return 'bad';
        records.push(p - h + width, out.length);
        while ((p - h) & 3) if (b[p++]) return 'bad';
        if (p + width > len) return 'cut';
        if (check === 1 ? crc32(out, 0, out.length) !== u32(b, p) : check === 4 && crc64(out).some((v, i) => v !== u32(b, p + i * 4))) r.wrong ||= kind;
        else if (check && check !== 1 && check !== 4) r.unchecked = kind;
        p += width;
      }
      const index = p++;
      for (const v of [records.length / 2, ...records]) if (vli(len) !== v) return p >= len ? 'cut' : 'bad';
      while ((p - index) & 3) if (b[p++]) return 'bad';
      const foot = p + 4;
      if (foot + 12 > len) return 'cut';
      if (!sum(index, p) || crc32(b, foot + 4, foot + 10) !== u32(b, foot) || (u32(b, foot + 4) + 1) * 4 !== foot - index || b[foot + 8] || b[foot + 9] !== check || !at(b, foot + 10, 'YZ')) err = true;
      p = foot + 12;
      let q = p;
      while (b[q] === 0) q++;
      // zeros in fours may stand between the streams and after them
      const fours = !((q - p) & 3);
      if (!at(b, q, XZ)) {
        if (q === len && fours) p = q;
        return 'mark';
      }
      if (!fours) err = true;
      p = q;
    }
  };
  const stop = walk();
  return { ...r, out: d.out.subarray(0, d.n), used: Math.min(p, len), end: stop === 'mark', err: err || !!r.wrong || stop === 'bad', over: stop === 'long' };
}
