// Readable text in any file: runs of printable ASCII, and of UTF-16LE (each ASCII character followed by a
// zero byte, as Windows stores strings). Kept as typed arrays plus one joined string, so handing them from
// the parse worker to the page is a cheap copy even for tens of thousands of strings.

/** Shortest run reported, in characters. */
export const STR_MIN = 6;
/** Most strings kept; past it the list says it was cut short. */
export const STR_MAX = 50_000;
/** Characters kept per string; `n` still says the run's full size in bytes. */
const TEXT_MAX = 200;

export interface Strings {
  /** Offset of each string's first byte. */
  o: Uint32Array;
  /** Size of each string in bytes. */
  n: Uint32Array;
  /** 1: ASCII, 2: UTF-16LE. */
  w: Uint8Array;
  /** The strings' text, joined with \n (no string holds one). */
  text: string;
  /** The cap was reached: strings past the last offset were not collected. */
  more: boolean;
}

/** Printable ASCII and tab. */
const P = new Uint8Array(256);
for (let c = 0x20; c < 0x7f; c++) P[c] = 1;
P[9] = 1;

const text = (b: Uint8Array, o: number, chars: number, step: number) => {
  let s = '';
  for (let i = 0; i < Math.min(chars, TEXT_MAX); i++) s += String.fromCharCode(b[o + i * step]!);
  return chars > TEXT_MAX ? s + '…' : s;
};

/** One pass over the bytes: ASCII runs directly, a UTF-16LE run wherever a printable byte is followed by a zero. */
export function strings(b: Uint8Array, cap = STR_MAX): Strings {
  const a: number[] = [];
  const u: number[] = [];
  const len = b.length;
  let start = -1;
  let uEnd = 0;
  let i = 0;
  for (; i <= len && a.length + u.length < cap * 2; i++) {
    const v = i < len ? b[i]! : 0;
    if (P[v] === 1) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0) {
      if (i - start >= STR_MIN) a.push(start, i - start);
      start = -1;
    }
    if (v !== 0 || i === 0 || i - 1 < uEnd || P[b[i - 1]!] !== 1 || i >= len) continue;
    let k = i - 1;
    while (k + 1 < len && P[b[k]!] === 1 && b[k + 1] === 0) k += 2;
    uEnd = k;
    if ((k - (i - 1)) / 2 >= STR_MIN) u.push(i - 1, k - (i - 1));
  }
  // merge the two lists, both in offset order
  const k = (a.length + u.length) / 2;
  const out: Strings = { o: new Uint32Array(k), n: new Uint32Array(k), w: new Uint8Array(k), text: '', more: i <= len };
  const parts: string[] = [];
  let x = 0;
  let y = 0;
  for (let j = 0; j < k; j++) {
    const wide = y < u.length && (x >= a.length || u[y]! < a[x]!);
    const [o, n] = wide ? [u[y]!, u[y + 1]!] : [a[x]!, a[x + 1]!];
    if (wide) y += 2;
    else x += 2;
    out.o[j] = o;
    out.n[j] = n;
    out.w[j] = wide ? 2 : 1;
    parts.push(wide ? text(b, o, n / 2, 2) : text(b, o, n, 1));
  }
  out.text = parts.join('\n');
  return out;
}
