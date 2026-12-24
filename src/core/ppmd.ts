// PPMd variant H with the range coder of 7z (coder 030401). Loaded only with a file that needs it. ZIP method 98 is another variant, which this does not read.
import { INFLATE_MAX } from './bytes';
import type { Unpacked } from './lzma';

/** The largest model this page makes room for. A stream that asks for more gives nothing, with `err`; 7-Zip's own levels ask for 192 MB at most. */
export const PPMD_MEM_MAX = 256 << 20;
const MEM_MIN = 1 << 11, ORDER_MIN = 2, ORDER_MAX = 64;

/** The model lives in units of 12 bytes: a context, two symbols of one, or a piece of free space. */
const UNIT = 12;
/** Free space is kept in lists by size: 1 to 4 units, then in steps of 2, 3 and 4 units, up to 128. */
const SIZES = 38;
const UNITS = new Uint8Array(SIZES); // how many units list i has
const LIST = new Uint8Array(129); // the list for so many units
for (let i = 0, k = 0; i < SIZES; i++) {
  for (let s = i < 12 ? (i >> 2) + 1 : 4; s; s--) LIST[++k] = i;
  UNITS[i] = k;
}
const FREQ_MAX = 124;
/** The class of a context by its number of symbols less one: for the estimate of a single symbol, and for that of an escape. */
const FEW = Uint8Array.from({ length: 256 }, (_, i) => (i < 1 ? 0 : i < 2 ? 2 : i < 11 ? 4 : 6));
const MANY = new Uint8Array(256);
for (let i = 0, m = 0, k = 1; i < 256; i++) {
  MANY[i] = i < 3 ? i : m;
  if (i < 3) m = 3;
  else if (!--k) k = ++m - 2;
}
/** What the estimates start from: a single symbol by its count and its surroundings, an escape by its class (sum, then shift and count). */
const ONE = new Uint16Array(128 * 64);
const ESC = [0x3cdd, 0x1f3f, 0x59bf, 0x48f3, 0x64a1, 0x5abc, 0x6632, 0x6051];
for (let i = 0; i < ONE.length; i++) ONE[i] = (1 << 14) - ((ESC[i & 7]! / ((i >> 6) + 2)) | 0);
const SEE = Uint16Array.from({ length: 25 * 16 }, (_, i) => (5 * (i >> 4) + 10) << 3);
/** The start of an escape count, by how sure the estimate of a single symbol was. */
const FIRST = [25, 14, 9, 7, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2];
const START = new Uint8Array(256 * 6).map((_, i) => (i % 6 ? +(i % 6 === 1) : i / 6));

/**
 * Unpacks a PPMd stream of 7z. `props`: the order, then the size of the model as a 32-bit little-endian number, as 7z stores them.
 * `size`: what comes out, which the stream does not say. The model starts over when it is full, just as the packer's did.
 */
export function unppmd7(b: Uint8Array, props: number[], size: number, cap = INFLATE_MAX): Unpacked {
  const len = b.length;
  const order = props[0] ?? 0;
  const mem = ((props[1] ?? 0) | ((props[2] ?? 0) << 8) | ((props[3] ?? 0) << 16) | ((props[4] ?? 0) << 24)) >>> 0;
  const none = (err: boolean): Unpacked => ({ out: new Uint8Array(), used: 0, end: false, err, over: false });
  if (order < ORDER_MIN || order > ORDER_MAX || mem < MEM_MIN || mem > PPMD_MEM_MAX || !(size >= 0)) return none(true);
  if (len < 5) return none(!!b[0]);
  let code = ((b[1]! << 24) | (b[2]! << 16) | (b[3]! << 8) | b[4]!) >>> 0;
  if (b[0] || code === 0xffffffff) return none(true);
  let range = 0xffffffff;
  let p = 5;

  // The text seen last grows from the bottom, contexts come down from the top, symbols go up from `base`. An offset below `base` is one into the text.
  // context: count u16, sum u16, symbols u32, shorter context u32; the only symbol of a context stands in place of sum and symbols
  // symbol: byte, count u8, successor u32 in two halves; free space: 0 u16, units u16, next u32, previous u32
  const bottom = 4 - (mem & 3), top = bottom + mem;
  const M = new Uint8Array(top + UNIT), H = new Uint16Array(M.buffer), W = new Uint32Array(M.buffer);
  const free = new Uint32Array(SIZES);
  const one = new Uint16Array(ONE.length), see = new Uint16Array(SEE.length), shift = new Uint8Array(SEE.length), left = new Uint8Array(SEE.length);
  const mask = new Uint8Array(256); // symbols already ruled out by an escape hold `turn`
  let turn = 0;
  const open = new Uint32Array(256), path = new Uint32Array(ORDER_MAX);
  const run0 = -Math.min(order, 12) - 1;
  let text = 0, base = 0, lo = 0, hi = 0, glue = 0;
  let min = 0, max = 0; // the context in use and the longest one
  let found = 0; // the symbol just decoded
  let fall = 0, run = 0, good = 0, high = 0, esc = 0;

  const next = (s: number) => H[(s >> 1) + 1]! | (H[(s >> 1) + 2]! << 16);
  const setNext = (s: number, v: number) => {
    H[(s >> 1) + 1] = v;
    H[(s >> 1) + 2] = v >>> 16;
  };
  const move = (to: number, from: number) => {
    to >>= 1;
    from >>= 1;
    H[to] = H[from]!;
    H[to + 1] = H[from + 1]!;
    H[to + 2] = H[from + 2]!;
  };
  const put = (o: number, i: number) => {
    W[o >> 2] = free[i]!;
    free[i] = o;
  };
  const take = (i: number) => {
    const o = free[i]!;
    free[i] = W[o >> 2]!;
    return o;
  };
  /** Puts nu units into the lists, as two pieces when no list has that size. */
  const give = (o: number, nu: number) => {
    let i = LIST[nu]!;
    if (UNITS[i] !== nu) {
      const k = UNITS[--i]!;
      put(o + k * UNIT, nu - k - 1);
    }
    put(o, i);
  };

  const restart = () => {
    free.fill(0);
    text = bottom;
    hi = top;
    base = lo = top - ((mem / 8 / UNIT) | 0) * 7 * UNIT;
    glue = 0;
    fall = order;
    run = run0;
    good = 0;
    min = max = hi -= UNIT;
    found = lo;
    lo += 128 * UNIT;
    H[min >> 1] = 256;
    H[(min >> 1) + 1] = 257;
    W[(min >> 2) + 1] = found;
    W[(min >> 2) + 2] = 0;
    M.set(START, found);
    one.set(ONE);
    see.set(SEE);
    shift.fill(3);
    left.fill(4);
  };

  /** Joins neighbouring free pieces. The order of the lists after it decides where the model grows, so it has to be that of the packer. */
  const join = () => {
    const head = top;
    let n = head;
    glue = 255;
    for (let i = 0; i < SIZES; i++) {
      let o = free[i]!;
      free[i] = 0;
      while (o) {
        const w = o >> 2;
        W[w + 1] = n;
        W[(n >> 2) + 2] = o;
        n = o;
        o = W[w]!;
        W[w] = UNITS[i]! << 16;
      }
    }
    H[head >> 1] = 1;
    W[(head >> 2) + 1] = n;
    W[(n >> 2) + 2] = head;
    if (lo !== hi) H[lo >> 1] = 1;
    for (; n !== head; n = W[(n >> 2) + 1]!) {
      for (let nu = H[(n >> 1) + 1]!; ; ) {
        const o = n + nu * UNIT;
        nu += H[(o >> 1) + 1]!;
        if (H[o >> 1] || nu >= 0x10000) break;
        W[(W[(o >> 2) + 2]! >> 2) + 1] = W[(o >> 2) + 1]!;
        W[(W[(o >> 2) + 1]! >> 2) + 2] = W[(o >> 2) + 2]!;
        H[(n >> 1) + 1] = nu;
      }
    }
    for (n = W[(head >> 2) + 1]!; n !== head; ) {
      const after = W[(n >> 2) + 1]!;
      let nu = H[(n >> 1) + 1]!;
      for (; nu > 128; nu -= 128, n += 128 * UNIT) put(n, SIZES - 1);
      give(n, nu);
      n = after;
    }
  };
  /** Room from list i when it is empty and so is the space between symbols and contexts; 0 when the model is full. */
  const rare = (i: number) => {
    if (!glue) {
      join();
      if (free[i]) return take(i);
    }
    for (let k = i + 1; k < SIZES; k++) {
      if (!free[k]) continue;
      const o = take(k);
      give(o + UNITS[i]! * UNIT, UNITS[k]! - UNITS[i]!);
      return o;
    }
    const n = UNITS[i]! * UNIT;
    glue--;
    return base - text > n ? (base -= n) : 0;
  };
  const alloc = (i: number) => {
    if (free[i]) return take(i);
    const n = UNITS[i]! * UNIT;
    if (n > hi - lo) return rare(i);
    lo += n;
    return lo - n;
  };

  /** Where symbol c stands in context x, which has it. */
  const find = (x: number, c: number) => {
    if (H[x >> 1] === 1) return x + 2;
    let s = W[(x >> 2) + 1]!;
    while (M[s] !== c) s += 6;
    return s;
  };
  /** Makes the contexts that so far were only places in the text, and gives the longest; 0 when the model is full. */
  const grow = (skip: boolean) => {
    const c = M[found]!;
    const up = next(found);
    let x = min;
    let n = 0;
    if (!skip) path[n++] = found;
    while (W[(x >> 2) + 2]) {
      x = W[(x >> 2) + 2]!;
      const s = find(x, c);
      const to = next(s);
      if (to !== up) {
        x = to;
        if (!n) return x;
        break;
      }
      path[n++] = s;
    }
    const sym = M[up]!;
    let freq = M[x + 3]!;
    if (H[x >> 1] !== 1) {
      const cf = M[find(x, sym) + 1]! - 1;
      const s0 = H[(x >> 1) + 1]! - H[x >> 1]! - cf;
      freq = 1 + (2 * cf <= s0 ? +(5 * cf > s0) : ((2 * cf + 3 * s0 - 1) / (2 * s0)) | 0);
    }
    while (n) {
      const y = hi !== lo ? (hi -= UNIT) : free[0] ? take(0) : rare(0);
      if (!y) return 0;
      H[y >> 1] = 1;
      M[y + 2] = sym;
      M[y + 3] = freq;
      W[(y >> 2) + 1] = up + 1;
      W[(y >> 2) + 2] = x;
      setNext(path[--n]!, y);
      x = y;
    }
    return x;
  };

  /** Teaches the model the symbol just decoded; false when it is full. */
  const learn = () => {
    const c = M[found]!;
    const freq = M[found + 1]!;
    let to = next(found);
    const shorter = W[(min >> 2) + 2]!;
    if (freq < FREQ_MAX / 4 && shorter) {
      let s = find(shorter, c);
      if (H[shorter >> 1] === 1) {
        if (M[s + 1]! < 32) M[s + 1]!++;
      } else {
        if (s !== W[(shorter >> 2) + 1] && M[s + 1]! >= M[s - 5]!) swap(s), (s -= 6);
        if (M[s + 1]! < FREQ_MAX - 9) {
          M[s + 1]! += 2;
          H[(shorter >> 1) + 1]! += 2;
        }
      }
    }
    if (!fall) {
      min = max = grow(true);
      if (!min) return false;
      setNext(found, min);
      return true;
    }
    M[text++] = c;
    let here = text;
    if (text >= base) return false;
    if (to) {
      if (to <= here && !(to = grow(false))) return false;
      if (!--fall) {
        here = to;
        if (max !== min) text--;
      }
    } else {
      setNext(found, here);
      to = min;
    }
    const ns = H[min >> 1]!;
    const s0 = H[(min >> 1) + 1]! - ns - (freq - 1);
    for (let x = max; x !== min; x = W[(x >> 2) + 2]!) {
      const h = x >> 1;
      const n = H[h]!;
      let sum: number;
      if (n !== 1) {
        if (!(n & 1)) {
          const nu = n >> 1;
          const i = LIST[nu]!;
          if (i !== LIST[nu + 1]) {
            const o = alloc(i + 1);
            if (!o) return false;
            const old = W[(x >> 2) + 1]!;
            for (let k = 0; k < nu * 3; k++) W[(o >> 2) + k] = W[(old >> 2) + k]!;
            put(old, i);
            W[(x >> 2) + 1] = o;
          }
        }
        sum = H[h + 1]!;
        sum += +(2 * n < ns) + (4 * n <= ns && sum <= 8 * n ? 2 : 0);
      } else {
        const s = alloc(0);
        if (!s) return false;
        move(s, x + 2);
        W[(x >> 2) + 1] = s;
        const f = M[s + 1]!;
        M[s + 1] = f < FREQ_MAX / 4 - 1 ? f << 1 : FREQ_MAX - 4;
        sum = M[s + 1]! + esc + +(ns > 3);
      }
      let cf = 2 * freq * (sum + 6);
      const sf = s0 + sum;
      if (cf < 6 * sf) {
        cf = 1 + +(cf > sf) + +(cf >= 4 * sf);
        sum += 3;
      } else {
        cf = 4 + +(cf >= 9 * sf) + +(cf >= 12 * sf) + +(cf >= 15 * sf);
        sum += cf;
      }
      H[h + 1] = sum;
      const s = W[(x >> 2) + 1]! + n * 6;
      setNext(s, here);
      M[s] = c;
      M[s + 1] = cf;
      H[h] = n + 1;
    }
    max = min = to;
    return true;
  };
  /** Swaps a symbol with the one before it. */
  const swap = (s: number) => {
    s >>= 1;
    for (let i = s; i < s + 3; i++) {
      const v = H[i]!;
      H[i] = H[i - 3]!;
      H[i - 3] = v;
    }
  };

  /** Halves the counts of the context in use, puts its symbols in order again and drops those that fell to 0. */
  const halve = () => {
    const h = min >> 1;
    const first = W[(min >> 2) + 1]!;
    const n = H[h]!;
    /** Takes the symbol at s down to its place among the ones before it, all the way for `far`. */
    const sink = (s: number, far: boolean) => {
      const f = M[s + 1]!;
      const a = H[s >> 1]!, c = H[(s >> 1) + 1]!, d = H[(s >> 1) + 2]!;
      for (; s !== first && (far || f > M[s - 5]!); s -= 6) move(s, s - 6);
      H[s >> 1] = a;
      H[(s >> 1) + 1] = c;
      H[(s >> 1) + 2] = d;
    };
    sink(found, true);
    const add = +(fall !== 0);
    let rest = H[h + 1]! - M[first + 1]!;
    let sum = (M[first + 1]! + 4 + add) >> 1;
    M[first + 1] = sum;
    let s = first;
    for (let i = 1; i < n; i++) {
      s += 6;
      const f = M[s + 1]!;
      rest -= f;
      sum += M[s + 1] = (f + add) >> 1;
      sink(s, false);
    }
    if (!M[s + 1]) {
      let gone = 0;
      for (; !M[s + 1]; s -= 6) gone++;
      rest += gone;
      const kept = n - gone;
      H[h] = kept;
      const nu = (n + 1) >> 1;
      if (kept === 1) {
        let f = M[first + 1]!;
        do {
          f -= f >> 1;
          rest >>= 1;
        } while (rest > 1);
        const c = M[first]!;
        const to = next(first);
        put(first, LIST[nu]!);
        found = min + 2;
        M[found] = c;
        M[found + 1] = f;
        setNext(found, to);
        return;
      }
      const i = LIST[nu]!;
      const k = LIST[(kept + 1) >> 1]!;
      if (i !== k) {
        if (free[k]) {
          const o = take(k);
          for (let j = 0; j < ((kept + 1) >> 1) * 3; j++) W[(o >> 2) + j] = W[(first >> 2) + j]!;
          W[(min >> 2) + 1] = o;
          put(first, i);
        } else give(first + UNITS[k]! * UNIT, UNITS[i]! - UNITS[k]!);
      }
    }
    H[h + 1] = sum + rest - (rest >> 1);
    found = W[(min >> 2) + 1]!;
  };

  /** Narrows the range to `n` parts from `from` on; `range` is one part already. */
  const narrow = (from: number, n: number) => {
    code = (code - from * range) >>> 0;
    range *= n;
    while (range < 0x1000000) {
      range *= 256;
      code = ((code << 8) | b[p++]!) >>> 0; // a byte past the end counts as 0
    }
  };
  const step = () => {
    const to = next(found);
    if (!fall && to > text) min = max = to;
    else if (!learn()) restart();
  };
  /** Decodes a symbol; -1 when the model has no way to go on: the data is corrupt, or an end mark stands here. */
  const symbol = () => {
    let h = min >> 1;
    let n = H[h]!;
    if (n !== 1) {
      const sum = H[h + 1]!;
      range = (range / sum) >>> 0;
      const at = (code / range) >>> 0;
      let s = W[(min >> 2) + 1]!;
      let f = M[s + 1]!;
      if (at < f) {
        narrow(0, f);
        found = s;
        good = +(2 * f > sum);
        run += good;
        H[h + 1] = sum + 4;
        const c = M[s]!;
        if ((M[s + 1] = f + 4) > FREQ_MAX) halve();
        step();
        return c;
      }
      good = 0;
      let to = f;
      for (let i = 1; i < n; i++) {
        s += 6;
        to += f = M[s + 1]!;
        if (to <= at) continue;
        narrow(to - f, f);
        const c = M[s]!;
        M[s + 1] = f + 4;
        H[h + 1] = sum + 4;
        if (f + 4 > M[s - 5]!) {
          swap(s);
          s -= 6;
          found = s;
          if (f + 4 > FREQ_MAX) halve();
        } else found = s;
        step();
        return c;
      }
      if (at >= sum) return -1;
      high = M[found]! & 0xc0 ? 8 : 0;
      narrow(to, sum - to);
      ruleOut();
      for (; n; n--, s -= 6) mask[M[s]!] = turn;
    } else {
      const c = M[min + 2]!;
      high = M[found]! & 0xc0 ? 8 : 0;
      const i = ((M[min + 3]! - 1) << 6) + good + FEW[H[W[(min >> 2) + 2]! >> 1]! - 1]! + high + (c & 0xc0 ? 16 : 0) + ((run >> 26) & 32);
      const v = one[i]!;
      const mean = (v + 32) >> 7;
      const bound = (range >>> 14) * v;
      if (code < bound) {
        range = bound;
        narrow(0, 1);
        one[i] = v + 128 - mean;
        found = min + 2;
        if (M[min + 3]! < 128) M[min + 3]!++;
        good = 1;
        run++;
        step();
        return c;
      }
      code -= bound;
      range -= bound;
      narrow(0, 1);
      one[i] = v - mean;
      esc = FIRST[(v - mean) >> 10]!;
      good = 0;
      ruleOut();
      mask[c] = turn;
    }
    for (;;) {
      n = H[min >> 1]!;
      do {
        fall++;
        min = W[(min >> 2) + 2]!;
        if (!min) return -1;
      } while (H[min >> 1] === n);
      h = min >> 1;
      const all = H[h]!;
      const some = all - n;
      let part = 0;
      for (let s = W[(min >> 2) + 1]!, i = 0; i < some; s += 6) {
        if (mask[M[s]!] === turn) continue;
        part += M[s + 1]!;
        open[i++] = s;
      }
      let e = 1;
      let i = -1;
      if (all !== 256) {
        i = (MANY[some - 1]! << 4) + +(some < (H[W[(min >> 2) + 2]! >> 1]! - all) >>> 0) + (H[h + 1]! < 11 * all ? 2 : 0) + (n > some ? 4 : 0) + high;
        const v = see[i]!;
        e = v >> shift[i]!;
        see[i] = v - e;
        e ||= 1;
      }
      const sum = e + part;
      range = (range / sum) >>> 0;
      const at = (code / range) >>> 0;
      if (at < part) {
        let k = 0;
        let to = M[open[0]! + 1]!;
        while (to <= at) to += M[open[++k]! + 1]!;
        const s = open[k]!;
        const f = M[s + 1]!;
        narrow(to - f, f);
        if (i >= 0 && shift[i]! < 7 && !--left[i]!) {
          see[i]! <<= 1;
          left[i] = 3 << shift[i]!++;
        }
        const c = M[s]!;
        found = s;
        H[h + 1]! += 4;
        if ((M[s + 1] = f + 4) > FREQ_MAX) halve();
        run = run0;
        if (!learn()) restart();
        return c;
      }
      if (at >= sum) return -1;
      narrow(part, e);
      if (i >= 0) see[i]! += sum;
      for (let k = 0; k < some; k++) mask[M[open[k]!]!] = turn;
    }
  };
  /** Begins a new set of ruled out symbols. */
  const ruleOut = () => {
    if (++turn > 255) {
      mask.fill(0);
      turn = 1;
    }
  };

  const limit = Math.min(size, cap);
  let out = new Uint8Array(Math.min(limit, len * 8 + 4096));
  let n = 0;
  let bad = false;
  restart();
  for (; n < limit; n++) {
    const c = symbol();
    if (p > len) break;
    if (c < 0) {
      bad = true;
      break;
    }
    if (n === out.length) {
      const o = new Uint8Array(Math.min(limit, n * 2));
      o.set(out);
      out = o;
    }
    out[n] = c;
  }
  const over = n === cap && size > cap;
  // the packer leaves the range coder at 0 after the last symbol
  const end = n === size && p <= len && !code;
  return { out: out.subarray(0, n), used: Math.min(p, len), end, err: bad || (!end && !over && p <= len), over };
}
