// Virtual rows: a scroll box keeps only the blocks of rows near its viewport in the DOM, with a spacer
// above and below standing in for the rest. Rows may differ in height (wrapped list values): a block is
// measured once drawn, blocks never drawn count at the first block's average.

/** First and last block (inclusive) that overlap the span [top, bottom) of the content, from each block's height. */
export function blockRange(heights: ArrayLike<number>, top: number, bottom: number): [number, number] {
  const last = heights.length - 1;
  let y = 0;
  let a = 0;
  while (a < last && y + heights[a]! <= top) y += heights[a++]!;
  let z = a;
  y += heights[z]!;
  while (z < last && y < bottom) y += heights[++z]!;
  return [a, z];
}

const sum = (h: Float64Array, a: number, z: number) => {
  let s = 0;
  for (let i = a; i < z; i++) s += h[i]!;
  return s;
};

export interface VirtualOptions {
  /** The element that scrolls. */
  scroller: HTMLElement;
  /** The element the rows go in: the scroller itself or a tbody inside it. */
  box: HTMLElement;
  n: number;
  /** Rows per block. */
  block: number;
  /** HTML for rows [a, z): one element per row. */
  rows: (a: number, z: number) => string;
  /** An empty element `px` tall with the class vsp; a <tr> in a table, a <div> elsewhere. */
  spacer: (px: number) => string;
  before?: string;
  after?: string;
  /** Runs after every redraw with the first drawn row, to put marks back on the new rows. */
  drawn?: (first: number) => void;
}

export interface Virtual {
  /** The element of row `i` if it is drawn. */
  el(i: number): HTMLElement | null;
  /** Draws row `i` if it is not and returns its element. */
  reveal(i: number): HTMLElement | null;
  /** Draws whatever the viewport now shows. */
  update(): void;
  /** First drawn row. */
  readonly first: number;
}

export function virtual(o: VirtualOptions): Virtual {
  const nb = Math.max(1, Math.ceil(o.n / o.block));
  const heights = new Float64Array(nb);
  const known = new Uint8Array(nb);
  let est = 0;
  let a = -1;
  let z = -1;
  let els: HTMLElement[] = [];
  let top: HTMLElement;

  const draw = (na: number, nz: number) => {
    const sc = o.scroller;
    const viewTop = sc.getBoundingClientRect().top;
    // keep the row at the top of the viewport (and the focused row) where they were
    const anchor = els.findIndex((e) => e.getBoundingClientRect().bottom > viewTop);
    const anchorRow = anchor < 0 ? -1 : a * o.block + anchor;
    const anchorY = anchor < 0 ? 0 : els[anchor]!.getBoundingClientRect().top - viewTop;
    const focused = els.indexOf(document.activeElement as HTMLElement);
    const focusRow = focused < 0 ? -1 : a * o.block + focused;
    for (let b = 0; b < nb; b++) if (!known[b]) heights[b] = est;
    a = na;
    z = nz;
    const r0 = a * o.block;
    o.box.innerHTML = (o.before ?? '') + o.spacer(sum(heights, 0, a)) + o.rows(r0, Math.min(o.n, (z + 1) * o.block)) + o.spacer(sum(heights, z + 1, nb)) + (o.after ?? '');
    const [t, bottom] = o.box.querySelectorAll<HTMLElement>(':scope > .vsp');
    top = t!;
    els = [];
    for (let e = top.nextElementSibling; e && e !== bottom; e = e.nextElementSibling) els.push(e as HTMLElement);
    // a hidden box (a tab not shown) has no layout to measure
    for (let b = a; b <= z && sc.clientHeight; b++) {
      const start = els[(b - a) * o.block];
      const next = els[(b + 1 - a) * o.block] ?? bottom;
      if (start && next) {
        heights[b] = next.offsetTop - start.offsetTop;
        known[b] = 1;
      }
    }
    if (!est && sc.clientHeight) {
      // the first draw sets the estimate for every block not drawn yet
      est = sum(heights, a, z + 1) / (z + 1 - a) || 1;
      for (let b = 0; b < nb; b++) if (!known[b]) heights[b] = est;
      top.style.height = sum(heights, 0, a) + 'px';
      bottom!.style.height = sum(heights, z + 1, nb) + 'px';
    }
    const anchorEl = anchorRow >= r0 ? els[anchorRow - r0] : undefined;
    if (anchorEl) sc.scrollTop += anchorEl.getBoundingClientRect().top - viewTop - anchorY;
    if (focusRow >= r0) els[focusRow - r0]?.focus({ preventScroll: true });
    o.drawn?.(r0);
  };

  const update = () => {
    const sc = o.scroller;
    if (!sc.clientHeight) return;
    const y = sc.getBoundingClientRect().top - (top ? top.getBoundingClientRect().top : 0);
    const margin = sc.clientHeight / 2;
    const [na, nz] = blockRange(heights, y - margin, y + sc.clientHeight + margin);
    if (na < a || nz > z) draw(na, nz);
  };

  draw(0, 0);
  update();
  const v: Virtual = {
    el: (i) => (i >= a * o.block && i < a * o.block + els.length ? els[i - a * o.block]! : null),
    reveal(i) {
      const b = Math.floor(i / o.block);
      if (b < a || b > z) draw(Math.max(0, b - 1), Math.min(nb - 1, b + 1));
      return v.el(i);
    },
    update,
    get first() {
      return a * o.block;
    },
  };
  return v;
}
