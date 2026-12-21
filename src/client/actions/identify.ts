// The identify tool on /pattern/: pasted hex or a picked/dropped file against the signature and pattern
// dictionaries, plus the format detection the viewer uses. Everything runs in the page; nothing is uploaded.
import type { Context } from 'cyclewire';
import { esc } from '../../core/bytes';
import { HALF_BYTE, oddHex, parseHex } from '../../site/decode';
import { ID_COUNT, ID_MAX, identify } from '../../site/identify';
import type { IdData, IdHit } from '../../site/identify';
import { pathOf } from '../../site/paths';
import type { Lang } from '../../core/i18n';

const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
const L = (en: string, tr: string) => (lang() === 'tr' ? tr : en);
const root = () => document.body.dataset.root ?? './';
let data: IdData | null = null;
const load = () => (data ??= JSON.parse(document.getElementById('idata')!.textContent!) as IdData);

/** `format` is set (null or a match) when the bytes came from a file; `odd` when typed hex lost a half byte. */
export function show(hits: IdHit[], size: number, format?: { name: string; key: string } | null, odd = false) {
  const out = document.getElementById('idt-out');
  if (!out) return;
  const li = (h: IdHit) =>
    `<li><a href="${esc(root() + h.p)}">${esc(h.name)}</a> · ${h.kind === 'sig' ? L('signature', 'imza') : L('pattern', 'desen')} · ${L('offset', 'ofset')} ${h.at}${
      h.kind === 'sig' && !h.home ? ' ' + L('(inside the bytes, not where the format puts it)', '(byte’ların içinde, formatın koyduğu yerde değil)') : ''
    }${h.count > 1 ? ` · ${h.count.toLocaleString(lang() === 'tr' ? 'tr-TR' : 'en-US')}${h.count >= ID_COUNT ? '+' : ''} ${L('times', 'kez')}` : ''}</li>`;
  const head = format
    ? `<p>${L('Parser match', 'Ayrıştırıcı eşleşmesi')}: <a href="${esc(root() + pathOf(lang(), format.key))}">${esc(format.name)}</a></p>`
    : '';
  const half = odd ? `<p class="mu">${HALF_BYTE(lang() === 'tr')}</p>` : '';
  const cut = size > ID_MAX ? `<p class="mu">${L(`Only the first ${ID_MAX >> 20} MB was searched.`, `Yalnızca ilk ${ID_MAX >> 20} MB tarandı.`)}</p>` : '';
  out.innerHTML = !size
    ? `<p>${format === undefined ? L('Type some bytes in hex.', 'Hex olarak birkaç byte yazın.') : L('This file is empty.', 'Bu dosya boş.')}</p>`
    : head + half + cut + (hits.length ? `<ul class="idl">${hits.map(li).join('')}</ul>` : `<p>${L('No known signature or pattern in these bytes.', 'Bu byte’larda bilinen bir imza ya da desen yok.')}</p>`);
}

export function typed({ element }: Context) {
  const v = (element as HTMLTextAreaElement).value;
  const b = parseHex(v);
  show(identify(b, load(), false), b.length, undefined, oddHex(v));
}

async function inspect(f: File) {
  const b = new Uint8Array(await f.arrayBuffer());
  const box = document.getElementById('idt-hex') as HTMLTextAreaElement | null;
  if (box) box.value = [...b.subarray(0, 32)].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join(' ');
  const { detectIn, KINDS } = await import('../../formats/kinds');
  const { format } = detectIn(KINDS, b);
  show(identify(b, load(), true), b.length, format ? { name: format.name, key: format.key } : null);
}

export async function file({ element }: Context) {
  const f = (element as HTMLInputElement).files?.[0];
  if (f) await inspect(f);
}

export async function drop({ event }: Context) {
  document.body.classList.remove('drag');
  const f = (event as DragEvent).dataTransfer?.files?.[0];
  if (f) await inspect(f);
}
