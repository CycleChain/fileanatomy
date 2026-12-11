// The hex identify tool on /pattern/: which signatures and byte patterns some bytes contain. Pure, so the
// build renders the first result into the page and the browser runs the same code on what is pasted or dropped.

export interface IdData {
  /** Signatures: hex, offset (negative from the end), name, page path. */
  sigs: { h: string; o: number; n: string; p: string }[];
  /** Patterns: hex variants, name, counts only at offset 0 (byte order marks), page path. */
  pats: { h: string[]; n: string; s: boolean; p: string }[];
}

export interface IdHit {
  kind: 'sig' | 'pat';
  name: string;
  /** First offset. */
  at: number;
  /** Occurrences, for patterns. */
  count: number;
  /** The signature is where its format puts it; false when found elsewhere in the bytes. */
  home: boolean;
  p: string;
}

/** Bytes searched for patterns and stray signatures; past this, only the first part is searched. */
export const ID_MAX = 16 << 20;
const bytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

function find(b: Uint8Array, n: Uint8Array, from: number, end: number) {
  outer: for (let i = b.indexOf(n[0]!, from); i >= 0 && i + n.length <= end; i = b.indexOf(n[0]!, i + 1)) {
    for (let j = 1; j < n.length; j++) if (b[i + j] !== n[j]) continue outer;
    return i;
  }
  return -1;
}

/** `whole` says b is a whole file, so signatures counted from the end are checked too. */
export function identify(b: Uint8Array, d: IdData, whole: boolean): IdHit[] {
  const end = Math.min(b.length, ID_MAX);
  const out: IdHit[] = [];
  for (const s of d.sigs) {
    const n = bytes(s.h);
    const o = s.o < 0 ? (whole ? b.length + s.o : -1) : s.o;
    if (o >= 0 && o + n.length <= b.length && find(b, n, o, o + n.length) === o) out.push({ kind: 'sig', name: s.n, at: o, count: 1, home: true, p: s.p });
    // elsewhere only for signatures long enough not to turn up by chance
    else if (n.length >= 4) {
      const i = find(b, n, 0, end);
      if (i >= 0) out.push({ kind: 'sig', name: s.n, at: i, count: 1, home: false, p: s.p });
    }
  }
  for (const p of d.pats) {
    let first = -1;
    let count = 0;
    for (const h of p.h) {
      const n = bytes(h);
      if (p.s) {
        if (find(b, n, 0, n.length) === 0 && first < 0) (first = 0), (count = 1);
        continue;
      }
      // shortcut: counting stops at 10,000, enough to say a run is common
      for (let i = find(b, n, 0, end); i >= 0 && count < 10_000; i = find(b, n, i + n.length, end)) {
        if (first < 0 || i < first) first = i;
        count++;
      }
    }
    if (first >= 0) out.push({ kind: 'pat', name: p.n, at: first, count, home: true, p: p.p });
  }
  // longest byte order mark wins: FF FE 00 00 is UTF-32, not UTF-16 followed by zeros
  return out.filter((x, _, all) => !(x.kind === 'pat' && x.at === 0 && /UTF-16 LE/.test(x.name) && all.some((y) => /UTF-32 LE/.test(y.name) && y.at === 0)));
}
