// bzip2 as bzip2, pbzip2, 7z and ZIP write it. Loaded only with a file that needs it.
import { INFLATE_MAX } from './bytes';
import type { Unpacked } from './lzma';

/** How many bits of a code the table looks up at once; the rare longer codes (up to 20 bits) are compared length by length. */
const FAST = 10;
/** The most one step of the last pass writes: a count byte after four equal bytes. */
const RUN_MAX = 255;

/** Where bzip2 0.9.0 and older flipped a bit of a block that sorted badly: the gaps between the flipped bytes, in turn. */
const GAPS = [
  619, 720, 127, 481, 931, 816, 813, 233, 566, 247, 985, 724, 205, 454, 863, 491, 741, 242, 949, 214, 733, 859, 335, 708, 621, 574, 73, 654, 730, 472, 419, 436,
  278, 496, 867, 210, 399, 680, 480, 51, 878, 465, 811, 169, 869, 675, 611, 697, 867, 561, 862, 687, 507, 283, 482, 129, 807, 591, 733, 623, 150, 238, 59, 379,
  684, 877, 625, 169, 643, 105, 170, 607, 520, 932, 727, 476, 693, 425, 174, 647, 73, 122, 335, 530, 442, 853, 695, 249, 445, 515, 909, 545, 703, 919, 874, 474,
  882, 500, 594, 612, 641, 801, 220, 162, 819, 984, 589, 513, 495, 799, 161, 604, 958, 533, 221, 400, 386, 867, 600, 782, 382, 596, 414, 171, 516, 375, 682, 485,
  911, 276, 98, 553, 163, 354, 666, 933, 424, 341, 533, 870, 227, 730, 475, 186, 263, 647, 537, 686, 600, 224, 469, 68, 770, 919, 190, 373, 294, 822, 808, 206,
  184, 943, 795, 384, 383, 461, 404, 758, 839, 887, 715, 67, 618, 276, 204, 918, 873, 777, 604, 560, 951, 160, 578, 722, 79, 804, 96, 409, 713, 940, 652, 934,
  970, 447, 318, 353, 859, 672, 112, 785, 645, 863, 803, 350, 139, 93, 354, 99, 820, 908, 609, 772, 154, 274, 580, 184, 79, 626, 630, 742, 653, 282, 762, 623,
  680, 81, 927, 626, 789, 125, 411, 521, 938, 300, 821, 78, 343, 175, 128, 250, 170, 774, 972, 275, 999, 639, 495, 78, 352, 126, 857, 956, 358, 619, 580, 124,
  737, 594, 701, 612, 669, 112, 134, 694, 363, 992, 809, 743, 168, 974, 944, 375, 748, 52, 600, 747, 642, 182, 862, 81, 344, 805, 988, 739, 511, 655, 814, 334,
  249, 515, 897, 955, 664, 981, 649, 113, 974, 459, 893, 228, 433, 837, 553, 268, 926, 240, 102, 654, 459, 51, 686, 754, 806, 760, 493, 403, 415, 394, 687, 700,
  946, 670, 656, 610, 738, 392, 760, 799, 887, 653, 978, 321, 576, 617, 626, 502, 894, 679, 243, 440, 680, 879, 194, 572, 640, 724, 926, 56, 204, 700, 707, 151,
  457, 449, 797, 195, 791, 558, 945, 679, 297, 59, 87, 824, 713, 663, 412, 693, 342, 606, 134, 108, 571, 364, 631, 212, 174, 643, 304, 329, 343, 97, 430, 751,
  497, 314, 983, 374, 822, 928, 140, 206, 73, 263, 980, 736, 876, 478, 430, 305, 170, 514, 364, 692, 829, 82, 855, 953, 676, 246, 369, 970, 294, 750, 807, 827,
  150, 790, 288, 923, 804, 378, 215, 828, 592, 281, 565, 555, 710, 82, 896, 831, 547, 261, 524, 462, 293, 465, 502, 56, 661, 821, 976, 991, 658, 869, 905, 758,
  745, 193, 768, 550, 608, 933, 378, 286, 215, 979, 792, 961, 61, 688, 793, 644, 986, 403, 106, 366, 905, 644, 372, 567, 466, 434, 645, 210, 389, 550, 919, 135,
  780, 773, 635, 389, 707, 100, 626, 958, 165, 504, 920, 176, 193, 713, 857, 265, 203, 50, 668, 108, 645, 990, 626, 197, 510, 357, 358, 850, 858, 364, 936, 638,
];

/** CRC-32 as bzip2 has it: the usual polynomial, high bit first. */
const CRC = new Int32Array(256).map((_, n) => {
  n <<= 24;
  for (let k = 0; k < 8; k++) n = n < 0 ? (n << 1) ^ 0x04c11db7 : n << 1;
  return n;
});

/** One Huffman code; `bad` when it has more codes than fit, which matters only once it is used. */
interface Huff { fast: Uint16Array; limit: Int32Array; off: Int32Array; perm: Uint16Array; bad: boolean }
function huff(lens: Uint8Array): Huff {
  const count = new Int32Array(21);
  for (const l of lens) count[l]!++;
  // limit[l]: the first 20-bit value past the codes of l bits; off[l]: what turns a code of l bits into its place in perm
  const limit = new Int32Array(21), off = new Int32Array(21), next = new Int32Array(21);
  const perm = new Uint16Array(lens.length), fast = new Uint16Array(1 << FAST);
  let code = 0;
  for (let l = 1, i = 0; l <= 20; l++) {
    off[l] = i - code;
    next[l] = i;
    i += count[l]!;
    code += count[l]!;
    limit[l] = code << (20 - l);
    if (code > 1 << l) return { fast, limit, off, perm, bad: true };
    code <<= 1;
  }
  for (let s = 0; s < lens.length; s++) {
    const l = lens[s]!;
    const i = next[l]!++;
    perm[i] = s;
    if (l <= FAST) fast.fill((s << 5) | l, (i - off[l]!) << (FAST - l), (i - off[l]! + 1) << (FAST - l));
  }
  return { fast, limit, off, perm, bad: false };
}

/** Unpacks every bzip2 stream of b, one after another. Bytes that are no stream after the last one are left, so `used` is less than b then. */
export function unbzip2(b: Uint8Array, cap = INFLATE_MAX): Unpacked {
  const len = b.length;
  let out = new Uint8Array(Math.min(cap, len * 4 + 4096) + RUN_MAX);
  let n = 0;
  let p = 0;
  let buf = 0; // the low `cnt` bits are still to be read; past the end of b come zeros
  let cnt = 0;
  let wrong = false;
  let tt = new Uint32Array(0);
  const bits = (k: number) => {
    while (cnt < k) {
      buf = (buf << 8) | b[p++]!;
      cnt += 8;
    }
    cnt -= k;
    return (buf >>> cnt) & ((1 << k) - 1);
  };
  const cut = () => p - (cnt >> 3) > len;
  const word = () => ((bits(16) << 16) | bits(16)) | 0;

  /** Undoes the Huffman, run-length and move-to-front coding of a block into tt; gives its size, -1 when it is corrupt or cut. */
  const symbols = (most: number) => {
    const mtf = new Uint8Array(256);
    let kinds = 0;
    const rows = bits(16);
    for (let i = 0; i < 16; i++) {
      if (!((rows >> (15 - i)) & 1)) continue;
      const row = bits(16);
      for (let k = 0; k < 16; k++) if ((row >> (15 - k)) & 1) mtf[kinds++] = i * 16 + k;
    }
    const tables = bits(3);
    const groups = bits(15);
    if (!kinds || tables < 2 || tables > 6 || !groups) return -1;
    const order = [0, 1, 2, 3, 4, 5];
    const pick = new Uint8Array(groups);
    for (let i = 0; i < groups; i++) {
      let k = 0;
      while (bits(1)) if (++k >= tables) return -1;
      order.unshift(...order.splice(k, 1));
      pick[i] = order[0]!;
    }
    const end = kinds + 1;
    const codes: Huff[] = [];
    for (let i = 0; i < tables; i++) {
      const lens = new Uint8Array(end + 1);
      let l = bits(5);
      for (let s = 0; s <= end; s++) {
        for (;;) {
          if (l < 1 || l > 20) return -1;
          if (!bits(1)) break;
          l += bits(1) ? -1 : 1;
        }
        lens[s] = l;
      }
      codes.push(huff(lens));
    }
    if (tt.length < most) tt = new Uint32Array(most);
    const t = tt;
    let q = p, w = buf, c = cnt; // local copies, for speed
    let size = 0;
    let run = 0;
    let bit = 1;
    const done = (v: number) => {
      p = q;
      buf = w;
      cnt = c;
      return v;
    };
    for (let g = 0; g < groups; g++) {
      const { fast, limit, off, perm, bad } = codes[pick[g]!]!;
      if (bad || q - (c >> 3) > len) return done(-1);
      for (let i = 0; i < 50; i++) {
        while (c < 20) {
          w = (w << 8) | b[q++]!;
          c += 8;
        }
        const f = fast[(w >>> (c - FAST)) & ((1 << FAST) - 1)]!;
        let s = f >> 5;
        if (f) c -= f & 31;
        else {
          const v = (w >>> (c - 20)) & 0xfffff;
          let l = FAST + 1;
          while (l <= 20 && v >= limit[l]!) l++;
          if (l > 20) return done(-1);
          s = perm[(v >> (20 - l)) + off[l]!]!;
          c -= l;
        }
        if (s < 2) {
          // a run of the front byte: its length in digits 1 and 2, low one first
          run += bit << s;
          bit <<= 1;
          if (run > most - size) return done(-1);
          continue;
        }
        if (run) {
          t.fill(mtf[0]!, size, (size += run));
          run = 0;
          bit = 1;
        }
        if (s === end) return done(size);
        if (size >= most) return done(-1);
        const v = mtf[--s]!;
        if (s < 16) for (; s; s--) mtf[s] = mtf[s - 1]!;
        else mtf.copyWithin(1, 0, s);
        mtf[0] = v;
        t[size++] = v;
      }
    }
    return done(-1);
  };

  /** Undoes the sorting of a block and the run-length coding under it; gives the CRC of what was written, up to the cap. */
  const write = (size: number, from: number, random: number) => {
    const t = tt;
    const sum = new Uint32Array(257);
    for (let i = 0; i < size; i++) sum[(t[i]! & 255) + 1]!++;
    for (let i = 1; i < 256; i++) sum[i]! += sum[i - 1]!;
    for (let i = 0; i < size; i++) t[sum[t[i]! & 255]!++]! |= i << 8;
    let o = out, m = n, crc = -1;
    let at = t[from]! >>> 8;
    let same = 0;
    let last = -1;
    let gap = random ? GAPS[0]! : -1;
    let turn = 0;
    for (let i = 0; i < size && m <= cap; i++) {
      const e = t[at]!;
      let c = e & 255;
      at = e >>> 8;
      if (random) {
        if (!gap) gap = GAPS[(turn = (turn + 1) & 511)]!;
        if (--gap === 1) c ^= 1;
      }
      if (m + RUN_MAX > o.length) {
        o = new Uint8Array(Math.min(cap, o.length * 2) + RUN_MAX);
        o.set(out.subarray(0, m));
        out = o;
      }
      if (same === 4) {
        for (same = 0; c; c--) {
          o[m++] = last;
          crc = (crc << 8) ^ CRC[(crc >>> 24) ^ last]!;
        }
        last = -1;
        continue;
      }
      same = c === last ? same + 1 : 1;
      last = c;
      o[m++] = c;
      crc = (crc << 8) ^ CRC[(crc >>> 24) ^ c]!;
    }
    n = m;
    return ~crc;
  };

  const walk = (): 'mark' | 'cut' | 'bad' | 'over' => {
    for (let first = true; ; first = false) {
      const start = p;
      for (let i = 0; i < 4; i++) {
        if (p >= len) return i || first ? 'cut' : 'mark';
        const c = b[p++]!;
        if (i < 3 ? c !== 'BZh'.charCodeAt(i) : c < 49 || c > 57) {
          p = start;
          return first ? 'bad' : 'mark';
        }
      }
      const most = (b[p - 1]! - 48) * 100000;
      let all = 0;
      for (;;) {
        const hi = bits(24);
        const lo = bits(24);
        const crc = word();
        if (cut()) return 'cut';
        if (hi === 0x177245 && lo === 0x385090) {
          if (crc !== all) wrong = true;
          break;
        }
        if (hi !== 0x314159 || lo !== 0x265359) return 'bad';
        const random = bits(1);
        const from = bits(24);
        const size = symbols(most);
        if (cut()) return 'cut';
        if (size < 0 || from >= size) return p > len ? 'cut' : 'bad';
        const got = write(size, from, random);
        if (n > cap) {
          n = cap;
          return 'over';
        }
        if (got !== crc) wrong = true;
        all = ((all << 1) | (all >>> 31)) ^ crc;
      }
      // the last byte is filled up with zeros; whole bytes in the buffer belong to what follows
      p -= cnt >> 3;
      buf = cnt = 0;
    }
  };
  const stop = walk();
  return { out: out.subarray(0, n), used: Math.min(p - (cnt >> 3), len), end: stop === 'mark', err: wrong || stop === 'bad', over: stop === 'over' };
}
