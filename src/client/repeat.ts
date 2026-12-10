// Small on-device models can fall into a loop and print the same paragraph again and again.
// This finds the point where the answer starts repeating itself, so the stream can be cut there.

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Length of `text` to keep when it ends in a repeat (a paragraph twice, or a sentence three times); -1 otherwise. */
export function repeatCut(text: string): number {
  // paragraphs: the last finished one equals the one before it
  const paras = [...text.matchAll(/[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g)];
  if (paras.length >= 3) {
    const [a, b] = [paras[paras.length - 3]!, paras[paras.length - 2]!];
    if (norm(a[0]).length >= 20 && norm(a[0]) === norm(b[0])) return b.index!;
  }
  // sentences: one of 20+ characters seen three times
  const seen = new Map<string, number>();
  for (const s of text.matchAll(/[^.!?\n]{20,}[.!?]/g)) {
    const k = norm(s[0]);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n === 3) return s.index!;
  }
  return -1;
}
