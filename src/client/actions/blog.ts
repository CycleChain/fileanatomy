// Blog list: grid or list, remembered on this device.
import type { Context } from 'cyclewire';

export function view({ element }: Context) {
  const v = (element as HTMLElement).dataset.v === 'list' ? 'list' : 'grid';
  apply(v);
  try {
    localStorage.setItem('bview', v);
  } catch {
    // storage blocked: this page only
  }
}

export function apply(v: string) {
  const box = document.getElementById('posts');
  if (!box) return;
  box.dataset.view = v;
  for (const b of document.querySelectorAll<HTMLElement>('.pview [data-v]')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
}
