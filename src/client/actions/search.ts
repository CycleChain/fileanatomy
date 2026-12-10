import type { Context } from 'cyclewire';
import { esc } from '../../core/bytes';
import { rank } from '../../core/search';
import type { Entry } from '../../core/search';

let index: Promise<Entry[]> | undefined;
let active = -1;

const box = () => document.getElementById('q') as HTMLInputElement;
const list = () => document.getElementById('qr') as HTMLUListElement;
const root = () => document.body.dataset.root ?? './';

function load(): Promise<Entry[]> {
  return (index ??= fetch(box().dataset.index!).then((r) => (r.ok ? r.json() : [])).catch(() => {
    index = undefined;
    return [];
  }));
}

function show(open: boolean) {
  list().hidden = !open;
  box().setAttribute('aria-expanded', String(open));
  if (!open) box().removeAttribute('aria-activedescendant');
}

function mark(i: number) {
  const items = list().children;
  if (!items.length) return;
  active = (i + items.length) % items.length;
  for (const [j, li] of [...items].entries()) li.setAttribute('aria-selected', String(j === active));
  box().setAttribute('aria-activedescendant', items[active]!.id);
  items[active]!.scrollIntoView({ block: 'nearest' });
}

export async function input() {
  const q = box().value;
  const hits = rank(await load(), q).slice(0, 8);
  if (q !== box().value) return; // a newer keystroke already rendered
  active = -1;
  const none = document.documentElement.lang === 'tr' ? 'Bu ada ya da uzantıya uyan format yok.' : 'No format matches that name or extension.';
  list().innerHTML = hits.length
    ? hits
        .map(
          (x, i) =>
            `<li role="option" id="qo${i}" aria-selected="false" data-href="${esc(root() + x.p)}"><b>${esc(x.n)}</b><span class="qe">${esc(x.e.map((e) => '.' + e).join(' '))}</span><span class="qc">${esc(x.c)}</span></li>`,
        )
        .join('')
    : `<li class="qn" aria-disabled="true">${none}</li>`;
  show(true);
  if (hits.length && q.trim()) mark(0);
}

export function keys({ event }: Context) {
  const e = event as KeyboardEvent;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (list().hidden) void input();
    else mark(active + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (e.key === 'Enter') {
    const href = (list().children[Math.max(active, 0)] as HTMLElement | undefined)?.dataset.href;
    if (href) {
      e.preventDefault();
      location.href = href;
    }
  } else if (e.key === 'Escape') {
    show(false);
  }
}

export function choose({ event }: Context) {
  const li = (event?.target as Element | null)?.closest<HTMLElement>('li[data-href]');
  if (li) location.href = li.dataset.href!;
}

export const close = () => show(false);
