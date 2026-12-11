// The glossary decoders: the page shows the first result from the build; this runs the same code on input.
import type { Context } from 'cyclewire';
import { decode } from '../../site/decode';
import type { Demo } from '../../site/glossary';

export function run({ element }: Context) {
  const box = element.closest<HTMLElement>('.demo[data-demo]');
  const out = box?.querySelector('output');
  if (!box || !out) return;
  out.textContent = decode(box.dataset.demo as Demo, (element as HTMLInputElement).value, document.documentElement.lang === 'tr').join('\n');
}
