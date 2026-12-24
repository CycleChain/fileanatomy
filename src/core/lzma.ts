// LZMA, LZMA2 and whole .xz files, with the branch and Delta filters 7z and xz put in front of them, and the coder graphs of 7z. Loaded only with a file that needs it.
import { at, crc32, inflate, INFLATE_MAX, inflateJs } from './bytes';
import type { Coder } from './listing';

export interface Unpacked {
  /** What came out, right up to the damage or the cut. */
  out: Uint8Array;
  /** How many input bytes were read. */
  used: number;
  /** Everything that was asked for came out, and the data ended as it should. */
  end: boolean;
  /** The data is corrupt, not merely cut short; with `end`, a checksum of its own (BZip2) does not match. */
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
  /** The size of the dictionary: no copy may come from further back. */
  far = Infinity;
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
    const base = this.base, far = this.far, lc = this.lc, lpm = (1 << this.lp) - 1, pbm = (1 << this.pb) - 1;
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
      if (r0 >= n - base || r0 >= far) {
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
      const sh = (5 + slot * 41) & 7;
      // the slot is bits sh to sh + 40 of the 6 bytes at o; what changes, and the opcode, is in the last 4 of them
      const v = u32(b, o + 2);
      if (((v >>> (21 + sh)) & 15) !== 5 || ((b[o + 1]! | (b[o + 2]! << 8)) >>> (1 + sh)) & 7) continue;
      const to = (((v >>> (sh - 3)) & 0xfffff) | (((v >>> (20 + sh)) & 1) << 20)) - ((at + i) >>> 4);
      put(b, o + 2, (v & ~(0x8fffff << (sh - 3))) | ((to & 0xfffff) << (sh - 3)) | (((to >> 20) & 1) << (20 + sh)));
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

/** Delta and the branch filters: they change bytes in place. */
export const isFilter = ([id]: Coder) => id === '03' || id in BRANCH;

const BCJ2 = '0303011b';
/**
 * Undoes BCJ2, which moved the targets of x86 calls (E8) and of jumps (E9, 0F 80 to 0F 8F) into two streams of their own, big-endian and absolute;
 * a range-coded bit after each such opcode in the main stream says whether its target was moved. Gives `limit` of `all` bytes, or what comes before the input runs out.
 */
function unbcj2([main, call, jump, rc]: Unpacked[], all: number, limit: number): Unpacked {
  const [b, to, r] = [main!.out, [call!.out, jump!.out], rc!.out];
  const out = new Uint8Array(Math.min(limit, b.length + to[0]!.length + to[1]!.length));
  // by the byte before an E8; then one for E9 and one for the conditional jumps
  const probs = new Uint16Array(258).fill(1024);
  const pos = [0, 0];
  let range = 0xffffffff;
  let code = r.length < 5 ? 0 : be32(r, 1) >>> 0;
  let p = 0;
  let q = 5;
  let n = 0;
  let prev = 0;
  /** The output ends on an opcode, whose bit nobody needs: encoders may leave it out. */
  let open = false;
  let stop: Stop = r.length < 5 ? 'cut' : r[0] || code === 0xffffffff ? 'bad' : 'full';
  while (stop === 'full' && n < limit) {
    if (p >= b.length) {
      stop = 'cut';
      break;
    }
    const c = b[p++]!;
    out[n++] = c;
    const near = (c & 0xfe) === 0xe8;
    if (!near && (prev !== 0x0f || (c & 0xf0) !== 0x80)) {
      prev = c;
      continue;
    }
    if ((open = n === limit)) break;
    const i = c === 0xe8 ? prev : near ? 256 : 257;
    const v = probs[i]!;
    const bound = (range >>> 11) * v;
    const moved = code >= bound;
    if (moved) {
      range -= bound;
      code -= bound;
      probs[i] = v - (v >> 5);
    } else {
      range = bound;
      probs[i] = v + ((2048 - v) >> 5);
    }
    if (range < 0x1000000) {
      range = (range << 8) >>> 0;
      code = ((code << 8) | r[q++]!) >>> 0;
    }
    if (q > r.length) stop = 'cut';
    else if (!moved) prev = c;
    else {
      const k = c === 0xe8 ? 0 : 1;
      if (pos[k]! + 4 > to[k]!.length) stop = 'cut';
      else {
        const d = be32(to[k]!, pos[k]!) - (n + 4);
        pos[k]! += 4;
        // the last target may be cut by the end of the output, which drops what is written past it
        put(out, n, d);
        n = Math.min(limit, n + 4);
        prev = d >>> 24;
      }
    }
  }
  // all of the input belongs to all of the output, and the range coder ends on zero
  const left = limit === all && (p < b.length || pos.some((x, k) => x !== to[k]!.length) || (!open && (q !== r.length || !!code)));
  // an input stream that is all there and still too short is as wrong as one with too much
  const short = stop === 'cut' && [main, call, jump, rc].every((x) => x!.end);
  return { out: out.subarray(0, n), used: 0, end: stop === 'full' && !left, err: stop === 'bad' || (stop === 'full' && left) || short, over: false };
}

/** Unpacks one stream to `size` byte, Infinity when unknown, or to the first `limit` of them. Null when it cannot run here. */
export type Decoder = (b: Uint8Array, props: number[], size: number, limit: number) => Unpacked | null;

const lzma = (two: boolean): Decoder => (b, props, size, limit) => {
  const d = new Lzma(b, limit);
  // no encoder goes below 4 KiB, and readers take a smaller number for that
  if (!two && props.length >= 5) d.far = Math.max(4096, u32(Uint8Array.from(props), 1));
  const { p, stop, clean } = two ? { ...d.lzma2(0, limit), clean: true }
    : d.props(props[0] ?? 255) ? d.run(0, b.length, limit, limit === size ? 'may' : size === Infinity ? 'must' : '')
    : { p: 0, stop: 'bad' as const, clean: false };
  // the range coder ends on zero after a marker too
  const mark = stop === 'mark' && clean;
  const end = size === Infinity ? mark : d.n === size && (mark || stop === 'full');
  const over = !end && (stop === 'long' || (stop === 'full' && size > limit));
  return { out: d.out.subarray(0, d.n), used: Math.min(p, b.length), end, err: !end && !over && stop !== 'cut', over };
};
const inflated = (codec: 'deflate' | 'zstd'): Decoder => (b, _, size, limit) => {
  // one byte more tells a stream that is too long from one that ends there
  const cap = limit + 1;
  let r = inflate(b, 0, b.length, codec, cap);
  // the WASM core drops the last piece before the damage
  if (r?.err) r = inflateJs(b, 0, b.length, codec, cap) ?? r;
  return r && { ...r, out: r.out.subarray(0, limit), over: r.out.length > limit };
};
const DECODERS: Record<string, Decoder> = { '030101': lzma(false), '21': lzma(true), '040108': inflated('deflate'), '04f71101': inflated('zstd') };
/** The decoders with a file of their own, which the caller of uncode() loads and hands over: PPMd, Deflate64 and BZip2. */
export const LAZY = ['030401', '040109', '040202'];

/** More coders than any archive needs; each may go over all of the output once more. */
const CODERS_MAX = 5;
/** Where a coder reads from: a packed stream k as ~k, or the output of an earlier coder of the list. */
const inputs = ([, , from]: Coder, k: number) => from ?? [k ? k - 1 : ~0];
/** Whether uncode() can undo these coders, with the LAZY ones or without: every packing method reads a packed stream itself, and what reads the output of others is a filter or BCJ2. */
export const canUncode = (coders: Coder[], lazy = true) => coders.length > 0 && coders.length <= CODERS_MAX && coders.every((c, k) => {
  const from = inputs(c, k);
  if (c[0] === BCJ2) return from.length === 4;
  return from.length === 1 && (isFilter(c) || (from[0]! < 0 && (c[0] in DECODERS || (lazy && LAZY.includes(c[0])))));
});

/**
 * Undoes a graph of coders, listed in the order of unpacking; the output of the last is the result. `size` is what comes out, -1 when unknown.
 * `upTo`: only the first so many bytes are needed. Null when a decoder is not there; coders that canUncode() refuses give nothing, with `err`.
 */
export function uncode(streams: Uint8Array[], coders: Coder[], size = -1, upTo = size, cap = INFLATE_MAX, more: Record<string, Decoder> = {}): Unpacked | null {
  if (!canUncode(coders)) return { out: new Uint8Array(), used: 0, end: false, err: true, over: false };
  const run = (k: number, need: number): Unpacked | null => {
    if (k < 0) {
      const b = streams[~k];
      return b ? { out: b, used: b.length, end: true, err: false, over: false } : { out: new Uint8Array(), used: 0, end: false, err: false, over: false };
    }
    const c = coders[k]!;
    const [id, props, , own = size] = c;
    const all = own < 0 ? Infinity : own;
    const limit = Math.min(all, need, cap);
    const from = inputs(c, k);
    let r: Unpacked | null;
    if (id === BCJ2) {
      // each byte these give is one of the output
      const x = from.map((i) => run(i, limit));
      if (x.includes(null)) return null;
      const ins = x as Unpacked[];
      r = unbcj2(ins, all, limit);
      r = { ...r, used: ins.reduce((n, i) => n + i.used, 0), end: r.end && ins.every((i) => i.end), err: r.err || ins.some((i) => i.err) };
    } else if (isFilter(c)) {
      // a branch filter looks at up to 16 bytes at once
      r = run(from[0]!, limit + 16);
      if (!r) return null;
      // a packed stream may be part of the file itself
      if (from[0]! < 0) r.out = r.out.slice(0, limit + 16);
      unfilter(r.out, [c]);
      r = { ...r, out: r.out.subarray(0, limit) };
    } else {
      const f = DECODERS[id] ?? more[id];
      r = f ? f(run(from[0]!, Infinity)!.out, props, all, limit) : null;
      if (!r) return null;
    }
    // what follows the part that is needed does not matter
    if (need === limit && limit < all && r.out.length === limit) return { ...r, end: true, err: false, over: false };
    const over = r.over && limit === cap && all > cap;
    const end = r.end && (all === Infinity || r.out.length === all);
    return { ...r, end, over, err: end ? r.err : !over && (r.err || r.over || (r.end && r.out.length !== all)) };
  };
  return run(coders.length - 1, upTo < 0 ? Infinity : upTo);
}

export interface Unxz extends Unpacked {
  /** For each block, where its output begins and the offset of its compressed data. */
  starts: number[];
  /** For each block that came out whole, whether its check matches; null when it was not compared, as its ID is reserved, or has none. */
  checks: (boolean | null)[];
  /** The kind of a check that does not match, such as CRC-64; `err` is then set too, though the data may have ended well. */
  wrong: string;
  /** The kind of a check that was not compared, as its ID is reserved. */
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

// the round constants of FIPS 180-4
const K = Uint32Array.of(
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
);
/** SHA-256, as the browser's own is asynchronous and a parser is not. */
export function sha256(b: Uint8Array): Uint8Array {
  const h = Int32Array.of(0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19);
  const w = new Int32Array(64);
  const whole = b.length & ~63;
  // the last bytes, a 1 bit, zeros, and the length in bits as 64 bits
  const tail = new Uint8Array(b.length - whole < 56 ? 64 : 128);
  tail.set(b.subarray(whole));
  tail[b.length - whole] = 0x80;
  putBe(tail, tail.length - 8, Math.floor(b.length / 2 ** 29));
  putBe(tail, tail.length - 4, b.length << 3);
  const over = (s: Uint8Array, z: number) => {
    for (let o = 0; o < z; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = be32(s, o + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15]!;
        const y = w[i - 2]!;
        w[i] = w[i - 16]! + w[i - 7]! + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10));
      }
      // one by one, as a list here would be made for every 64 bytes
      let a = h[0]!, c = h[1]!, d = h[2]!, e = h[3]!, f = h[4]!, g = h[5]!, j = h[6]!, k = h[7]!;
      for (let i = 0; i < 64; i++) {
        const t = (k + (((f >>> 6) | (f << 26)) ^ ((f >>> 11) | (f << 21)) ^ ((f >>> 25) | (f << 7))) + ((f & g) ^ (~f & j)) + K[i]! + w[i]!) | 0;
        const u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
        k = j;
        j = g;
        g = f;
        f = (e + t) | 0;
        e = d;
        d = c;
        c = a;
        a = (t + u) | 0;
      }
      h[0]! += a;
      h[1]! += c;
      h[2]! += d;
      h[3]! += e;
      h[4]! += f;
      h[5]! += g;
      h[6]! += j;
      h[7]! += k;
    }
  };
  over(b, whole);
  over(tail, tail.length);
  const out = new Uint8Array(32);
  h.forEach((v, i) => putBe(out, i * 4, v));
  return out;
}

/** Whether the check of a block at b[o..), of this XZ check ID, is that of `out`; null for the IDs the format reserves. */
const xzCheck = (id: number, b: Uint8Array, o: number, out: Uint8Array): boolean | null =>
  id === 1 ? crc32(out, 0, out.length) === u32(b, o)
  : id === 4 ? crc64(out).every((v, i) => v === u32(b, o + i * 4))
  : id === 10 ? sha256(out).every((v, i) => v === b[o + i]) : null;

const XZ = '\xfd7zXZ\0';

/** Unpacks an .xz file: every block of every stream, with its sizes, index and checks compared. Bytes that are no stream after the last one are left, so `used` is less than the file. */
export function unxz(b: Uint8Array, cap = INFLATE_MAX): Unxz {
  const d = new Lzma(b, cap);
  const len = b.length;
  const r = { starts: [] as number[], checks: [] as (boolean | null)[], wrong: '', unchecked: '', late: '', no: '' };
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
        const right = xzCheck(check, b, p, out);
        r.checks.push(right);
        if (right === false) r.wrong ||= kind;
        else if (right === null && check) r.unchecked = kind;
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
