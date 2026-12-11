// HTML for the compare page: per-file line, summary, the difference table and a side-by-side hex window.
import { by, esc, H2, hx } from '../core/bytes';
import type { BlockChange, Diff } from '../core/diff';
import { locale, translator } from '../core/i18n';
import type { Lang } from '../core/i18n';
import type { Field, Model } from '../core/model';

/** Rows the table lists per kind; the summary still counts them all. */
export const ROWS_MAX = 2000;
const COLS = 16;
const ROWS = 16;

const num = (x: number, lang: Lang) => x.toLocaleString(locale(lang));

export function fileLine(m: Model, name: string, size: number, lang: Lang) {
  const t = translator(lang);
  const count = m.fields.filter((f) => f.k !== 'gap').length;
  return `<b>${esc(name)}</b><span>${esc(m.fmt)}</span><span>${num(size, lang)} byte</span><span>${num(count, lang)} ${t('fields', 'alan')}</span>${m.err ? `<span class=warn>${esc(m.err)}</span>` : ''}`;
}

export function summary(d: Diff, lang: Lang) {
  const t = translator(lang);
  const same = d.sizeA === d.sizeB && d.bytes === 0;
  const fmt = d.sameFormat ? t('Same format', 'Aynı format') : t('Different formats', 'Farklı formatlar');
  const size = d.sizeA === d.sizeB ? t('same size', 'aynı boyut') : `${num(d.sizeA, lang)} → ${num(d.sizeB, lang)} byte`;
  if (same) return `<p class=csum><b>${t('The files are identical.', 'Dosyalar aynı.')}</b><span>${fmt}</span><span>${size}</span></p>`;
  return `<p class=csum><b>${fmt}</b><span>${size}</span><span>${num(d.fields.length, lang)} ${t('changed fields', 'değişen alan')}</span><span>${num(d.bytes, lang)} ${t('changed bytes', 'değişen byte')} · ${num(d.ranges.length / 2 + d.more, lang)} ${t('ranges', 'aralık')}</span></p>`;
}

const at = (f: Field | null) => (f ? `${hx(f.o)}` : '—');
const val = (f: Field | null, t: ReturnType<typeof translator>) => (f ? esc(f.val) || '—' : `<em>${t('absent', 'yok')}</em>`);

/** Rows for changed fields, then changed byte ranges; every row carries the offsets the hex window opens at. */
export function rows(d: Diff, lang: Lang) {
  const t = translator(lang);
  let h = '';
  for (const c of d.fields.slice(0, ROWS_MAX)) {
    const oa = c.a?.o ?? c.b!.o;
    const ob = c.b?.o ?? c.a!.o;
    const n = Math.max(c.a?.n ?? 0, c.b?.n ?? 0);
    h += `<tr tabindex=-1 data-a=${oa} data-b=${ob} data-n=${n}><td>${esc(c.group)}</td><td>${esc(c.name)}</td><td class=v>${val(c.a, t)}</td><td class=v>${val(c.b, t)}</td><td class=n>${at(c.a)}</td><td class=n>${at(c.b)}</td></tr>`;
  }
  if (d.fields.length > ROWS_MAX) h += more(d.fields.length - ROWS_MAX, lang);
  if (d.ranges.length) h += `<tr class=gh><th colspan=6>${t('Changed byte ranges', 'Değişen byte aralıkları')}</th></tr>`;
  for (let i = 0; i < Math.min(d.ranges.length / 2, ROWS_MAX); i++) {
    const s = d.ranges[2 * i]!;
    const e = d.ranges[2 * i + 1]!;
    h += `<tr tabindex=-1 data-a=${s} data-b=${s} data-n=${e - s}><td colspan=4>${hx(s)} – ${hx(e - 1)}</td><td class=n colspan=2>${by(e - s)}</td></tr>`;
  }
  const rest = Math.max(0, d.ranges.length / 2 - ROWS_MAX) + d.more;
  if (rest) h += more(rest, lang);
  return h;
}

const more = (n: number, lang: Lang) => `<tr><td colspan=6 class=note>${translator(lang)(`${num(n, lang)} more not listed`, `${num(n, lang)} tane daha listelenmedi`)}</td></tr>`;

/** One side of the hex window: `ROWS` rows from `start`, bytes in [o, o+n) selected, bytes unlike the other side's at the same place marked. */
function side(x: Uint8Array, y: Uint8Array, start: number, other: number, o: number, n: number) {
  let h = '';
  for (let r = start; r < start + ROWS * COLS && r < Math.max(x.length, 1); r += COLS) {
    let a = '';
    for (let i = r; i < r + COLS; i++) {
      if (i >= x.length) {
        a += '<s></s>';
        continue;
      }
      const j = other + (i - start);
      const cl = (x[i] !== y[j] ? 'cd' : '') + (i >= o && i < o + n ? ' cs' : '');
      a += `<i${cl ? ` class="${cl.trim()}"` : ''}>${H2[x[i]!]}</i>`;
    }
    h += `<div class=r><span class=o>${r.toString(16).padStart(8, '0')}</span><span class=h>${a}</span></div>`;
  }
  return h;
}

/** Window start: the row holding `o`, with a few rows above it. */
const startOf = (o: number) => Math.max(0, Math.floor(o / COLS) * COLS - 4 * COLS);

export function hexPair(a: Uint8Array, b: Uint8Array, oa: number, ob: number, n: number, lang: Lang) {
  const t = translator(lang);
  const sa = startOf(oa);
  const sb = startOf(ob);
  return `<div class=chx><h3>${t('File A', 'Dosya A')} · ${hx(oa)}</h3>${side(a, b, sa, sb, oa, n)}</div><div class=chx><h3>${t('File B', 'Dosya B')} · ${hx(ob)}</h3>${side(b, a, sb, sa, ob, n)}</div>`;
}

const KIND = (t: ReturnType<typeof translator>): Record<BlockChange['kind'], string> => ({
  same: t('same', 'aynı'),
  changed: t('changed', 'değişti'),
  resized: t('size changed', 'boyutu değişti'),
  added: t('only in B', 'yalnızca B’de'),
  removed: t('only in A', 'yalnızca A’da'),
});

/** File A's regions above file B's on one scale; blocks that differ are coloured by kind, so added and removed ones stand out. */
export function blockStrips(blocks: BlockChange[], sizeA: number, sizeB: number, lang: Lang) {
  const t = translator(lang);
  const k = KIND(t);
  const scale = Math.max(sizeA, sizeB, 1);
  const pct = (x: number) => ((100 * x) / scale).toFixed(3) + '%';
  const count = (kind: BlockChange['kind']) => blocks.filter((c) => c.kind === kind).length;
  const strip = (side: 'a' | 'b', size: number) => {
    let h = '';
    for (const c of blocks.slice(0, ROWS_MAX)) {
      const x = c[side];
      if (x && c.kind !== 'same') h += `<i class="bk-${c.kind}" style="left:${pct(x.o)};width:${pct(x.n)}" title="${esc(c.name)} · ${k[c.kind]}"></i>`;
    }
    return `<div class=cst><span>${side.toUpperCase()}</span><div class=csw><div class=csb style="width:${pct(size)}">${h}</div></div></div>`;
  };
  const label = t(
    `Blocks of file A above file B: ${count('removed')} only in A, ${count('added')} only in B, ${count('resized')} with a new size, ${count('changed')} changed, ${count('same')} the same`,
    `A dosyasının blokları B’nin üstünde: ${count('removed')} yalnızca A’da, ${count('added')} yalnızca B’de, ${count('resized')} boyutu değişen, ${count('changed')} değişen, ${count('same')} aynı`,
  );
  const legend = (['removed', 'added', 'resized', 'changed', 'same'] as const).map((x) => `<span><i class="bk-${x}"></i>${k[x]}</span>`).join('');
  return `<div class=cstrips role=img aria-label="${esc(label)}">${strip('a', sizeA)}${strip('b', sizeB)}</div><p class=cleg aria-hidden=true>${legend}</p>`;
}

/** The block list: name, kind and size on each side; a block's button opens both files at it. */
export function blockRows(blocks: BlockChange[], lang: Lang) {
  const t = translator(lang);
  const k = KIND(t);
  const size = (x: BlockChange['a']) => (x ? by(x.n) : '—');
  let h = '';
  for (const c of blocks.slice(0, ROWS_MAX)) {
    const oa = c.a?.o ?? c.b!.o;
    const ob = c.b?.o ?? c.a!.o;
    const n = Math.max(c.a?.n ?? 0, c.b?.n ?? 0);
    h += `<tr class="bk-${c.kind}"><td><button type=button class=lk data-a=${oa} data-b=${ob} data-n=${n}>${esc(c.name)}</button></td><td><i class="bk-${c.kind}"></i>${k[c.kind]}</td><td class=n>${size(c.a)}</td><td class=n>${size(c.b)}</td></tr>`;
  }
  if (blocks.length > ROWS_MAX) h += more(blocks.length - ROWS_MAX, lang);
  return h;
}
