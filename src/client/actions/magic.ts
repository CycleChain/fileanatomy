// Blog demo: names a file's format from its first bytes, using the same matchers as the viewer.
// The file is read in the page and never uploaded.
import type { Context } from 'cyclewire';
import { pathOf } from '../../site/paths';
import type { Lang } from '../../core/i18n';

const HEAD = 16;
/** Cache that hands a picked file to the format page the demo links to. */
export const HANDOFF = 'handoff';
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
const tr = (en: string, t: string) => (lang() === 'tr' ? t : en);
const hex = (b: Uint8Array) => [...b.subarray(0, HEAD)].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join(' ');
const text = (b: Uint8Array) => [...b.subarray(0, HEAD)].map((v) => (v >= 32 && v < 127 ? String.fromCharCode(v) : '.')).join('');

async function show(el: Element, b: Uint8Array, label: string, file?: File) {
  const out = el.closest('.demo')?.querySelector('output');
  if (!out) return;
  const { detectIn, KINDS } = await import('../../formats/kinds');
  const { name, format } = detectIn(KINDS, b);
  out.replaceChildren();
  const line = (k: string, v: string) => {
    const p = document.createElement('div');
    p.append(k + ' ');
    const s = document.createElement('b');
    s.textContent = v;
    p.append(s);
    out.append(p);
  };
  line(tr('Bytes', 'Byte’lar'), hex(b) || '—');
  line('ASCII', text(b) || '—');
  line(tr('Format', 'Format'), name === '?' ? tr('not recognised', 'tanınmadı') : name);
  if (format) {
    const a = document.createElement('a');
    a.href = (document.body.dataset.root ?? '/') + pathOf(lang(), format.key) + (file ? '#open' : '');
    // the format page opens the picked file instead of its sample; it stays on this device
    if (file) await caches.open(HANDOFF).then((c) => c.put('/handoff', new Response(file, { headers: { 'x-name': encodeURIComponent(file.name) } }))).catch(() => {});
    a.textContent = tr(`See every field of ${format.name}`, `${format.name} alanlarının tamamını gör`);
    out.append(a);
  } else if (label) out.append(tr('No parser matched these bytes.', 'Bu byte’larla eşleşen ayrıştırıcı yok.'));
}

/** A file picked in the demo; read whole, since some matchers (ZIP, x509) look past the first bytes. */
export async function file({ element }: Context) {
  const f = (element as HTMLInputElement).files?.[0];
  if (f) await show(element, new Uint8Array(await f.arrayBuffer()), f.name, f);
}

/** Hex typed by hand, e.g. "89 50 4E 47". */
export async function typed({ element }: Context) {
  const digits = (element as HTMLInputElement).value.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  const b = new Uint8Array(digits.length >> 1);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);
  await show(element, b, digits);
}
