// The definitions block: tabs between ImHex and Kaitai Struct, and copying the code shown.
import type { Context } from 'cyclewire';

export function tab({ element }: Context) {
  for (const b of element.parentElement!.querySelectorAll('[role=tab]')) {
    const on = b === element;
    b.setAttribute('aria-selected', String(on));
    document.getElementById(b.getAttribute('aria-controls')!)!.hidden = !on;
  }
}

export async function copy({ element }: Context) {
  const code = element.closest('.code')?.querySelector('pre')?.textContent ?? '';
  const label = element.textContent;
  const tr = document.documentElement.lang === 'tr';
  try {
    await navigator.clipboard.writeText(code);
    element.textContent = tr ? 'Kopyalandı' : 'Copied';
  } catch {
    element.textContent = tr ? 'Kopyalanamadı' : 'Could not copy';
  }
  setTimeout(() => (element.textContent = label), 1600);
}
