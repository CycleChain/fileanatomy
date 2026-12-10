// HTML for every panel of the viewer. Runs at build time (static pages) and in the
// browser (after a file is opened), so both produce the same markup.
import { by, esc, H2, hx } from '../core/bytes';
import { locale, translator } from '../core/i18n';
import type { Lang } from '../core/i18n';
import { KIND_ORDER, kindLabel } from '../core/model';
import type { Model } from '../core/model';

/** Bytes in one hex window: 1024 rows. */
export const windowSize = (cols: number) => cols * 1024;
// shortcut: the field list stops at this many rows; huge archives need paging later
export const LIST_MAX = 3000;

/** Index of the field that holds byte `o` (fields are sorted and contiguous). */
export function fieldAt(m: Model, o: number): number {
  let a = 0;
  let z = m.fields.length - 1;
  while (a < z) {
    const mid = (a + z + 1) >> 1;
    if (m.fields[mid]!.o <= o) a = mid;
    else z = mid - 1;
  }
  return a;
}

export const legend = (lang: Lang) => {
  const t = translator(lang);
  return KIND_ORDER.map((k) => `<span><span class="dot k-${k}"></span>${kindLabel(k, t)}</span>`).join('');
};

export function readout(m: Model, name: string, size: number, lang: Lang, note = '') {
  const t = translator(lang);
  const count = m.fields.filter((f) => f.k !== 'gap').length;
  return `<b>${esc(name)}</b><span>${esc(m.fmt)}</span><span>${size.toLocaleString(locale(lang))} byte</span><span>${count} ${t('fields', 'alan')} · ${m.groups.length} ${t('regions', 'bölge')}</span>${
    note ? `<span class=note>${esc(note)}</span>` : ''
  }${m.err ? `<span class=warn>${esc(m.err)}</span>` : ''}`;
}

export function ribbon(m: Model, sel = -1) {
  const on = sel >= 0 ? m.fields[sel]!.gi : -1;
  return m.groups
    .map((g, gi) => {
      const bar =
        g.fs.length > 64
          ? `<i class="k-${m.fields[g.fs[0]!]!.k}"></i>`
          : g.fs.map((i) => `<i class="k-${m.fields[i]!.k}" style="flex-grow:${m.fields[i]!.n}"></i>`).join('');
      return `<button class="seg${gi === on ? ' on' : ''}" type=button data-g=${gi} style="flex-grow:${g.n}" title="${esc(g.name)} · ${by(g.n)}"><span class=lb>${esc(g.name)}</span><span class=bar>${bar}</span></button>`;
    })
    .join('');
}

export const ruler = (size: number, lang: Lang) => `<span>0x0</span><span>${hx(size)} · ${size.toLocaleString(locale(lang))} byte</span>`;

export function hexView(m: Model, b: Uint8Array, base: number, cols: number, lang: Lang, sel = -1) {
  const t = translator(lang);
  const end = Math.min(b.length, base + windowSize(cols));
  const s = sel >= 0 ? m.fields[sel]! : null;
  let h = base > 0 ? `<button class=nav type=button data-nav=-1>${t('Previous window', 'Önceki bölüm')}</button>` : '';
  let k = fieldAt(m, base);
  for (let r = base; r < end; r += cols) {
    let a = '';
    let c = '';
    for (let i = r; i < r + cols; i++) {
      if (i >= end) {
        a += '<s></s>';
        c += '<s></s>';
        continue;
      }
      while (m.fields[k]!.o + m.fields[k]!.n <= i) k++;
      const on = s && i >= s.o && i < s.o + s.n ? ' sel' : '';
      const cl = `k-${m.fields[k]!.k}${k & 1 ? ' alt' : ''}${on}`;
      const v = b[i]!;
      a += `<i class="${cl}">${H2[v]}</i>`;
      c += `<b class="${cl}">${v > 32 && v < 127 ? esc(String.fromCharCode(v)) : v === 32 ? '&nbsp;' : '·'}</b>`;
    }
    h += `<div class=r><span class=o>${r.toString(16).padStart(8, '0')}</span><span class=h>${a}</span><span class=a>${c}</span></div>`;
  }
  if (end < b.length) h += `<button class=nav type=button data-nav=1>${t('Next window', 'Sonraki bölüm')}</button>`;
  return h;
}

export function details(m: Model, b: Uint8Array, sel: number, lang: Lang) {
  const t = translator(lang);
  const f = m.fields[sel];
  if (!f) return `<p class=note>${t('Click a byte or a field.', 'Bir byte’a ya da alana tıklayın.')}</p>`;
  const bytes = [...b.subarray(f.o, f.o + Math.min(f.n, 24))].map((v) => H2[v]).join(' ') + (f.n > 24 ? ' …' : '');
  return `<div class=dh><span><span class="dot k-${f.k}"></span>${kindLabel(f.k, t)}</span><button class=cp type=button cw-action="viewer#copy">${t('Copy hex', 'Hex’i kopyala')}</button></div>
<h2>${esc(f.name)}</h2><p class=gn>${esc(m.groups[f.gi]!.name)}</p>
<dl><dt>${t('Offset', 'Ofset')}</dt><dd>${hx(f.o)} · ${f.o}</dd><dt>${t('Size', 'Boyut')}</dt><dd>${by(f.n)}</dd><dt>${t('Value', 'Değer')}</dt><dd>${esc(f.val) || '—'}</dd><dt>${t('Bytes', 'Byte’lar')}</dt><dd>${bytes}</dd></dl>${
    f.desc ? `<p>${esc(f.desc)}</p>` : ''
  }`;
}

export function fieldList(m: Model, lang: Lang, sel = -1) {
  const t = translator(lang);
  let h = '';
  let c = 0;
  for (const g of m.groups) {
    if (c >= LIST_MAX) {
      h += `<tr><td colspan=4 class=note>${t(`First ${LIST_MAX} fields listed; reach the rest from the ribbon or the hex view.`, `İlk ${LIST_MAX} alan listelendi; kalanlara şerit ya da hex görünümünden ulaşın.`)}</td></tr>`;
      break;
    }
    h += `<tr class=gh><th colspan=4>${esc(g.name)} <span>${hx(g.o)} · ${by(g.n)}</span></th></tr>`;
    for (const i of g.fs) {
      const f = m.fields[i]!;
      c++;
      h += `<tr data-f=${i} tabindex=0${i === sel ? ' class=on' : ''}><td class=n>${hx(f.o)}</td><td class=n>${f.n}</td><td><span class="dot k-${f.k}"></span>${esc(f.name)}</td><td class=v>${esc(f.val)}</td></tr>`;
    }
  }
  return h;
}
