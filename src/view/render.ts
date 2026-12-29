// HTML for every panel of the viewer. Runs at build time (static pages) and in the
// browser (after a file is opened), so both produce the same markup.
import { by, esc, H2, hx, typed } from '../core/bytes';
import { locale, translator } from '../core/i18n';
import type { Lang, T } from '../core/i18n';
import { KIND_ORDER, kindLabel } from '../core/model';
import type { Hashes, Kind, Model, Trait } from '../core/model';
import type { Strings } from '../core/strings';
import { ENTRIES_MAX, unnamed } from '../core/listing';
import { diagnose } from '../core/diagnose';
import { bitfield, hasBits } from './bits';
import type { ArchiveEntry } from '../core/listing';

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

export function readout(m: Model, name: string, size: number, lang: Lang, note = m.note ?? '') {
  const t = translator(lang);
  const count = m.fields.filter((f) => f.k !== 'gap').length;
  return `<b>${esc(name)}</b><span>${esc(m.fmt)}</span><span>${size.toLocaleString(locale(lang))} byte</span><span>${count} ${t('fields', 'alan')} · ${m.groups.length} ${t('regions', 'bölge')}</span>${
    note ? `<span class=note>${esc(note)}</span>` : ''
  }${m.err ? `<span class=warn>${esc(m.err)}</span>` : ''}${
    m.raw ? `<button type=button class=nav cw-action="report#open">${t('Request this format on GitHub', 'Bu formatı GitHub’da isteyin')}</button>` : ''
  }${m.hashes ? hashList(m.hashes, lang) : ''}`;
}

/** Digests of the whole file, each value selectable in one click for copying. */
export function hashList(h: Hashes, lang: Lang) {
  const t = translator(lang);
  const rows = [['SHA-256', h.sha256], ['SHA-1', h.sha1], ['MD5', h.md5], ['CRC-32', h.crc32]];
  return `<dl class=hashes role=group aria-label="${t('Hashes of the whole file', 'Dosyanın tamamının özetleri')}">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}

/** The diagnosis: a status badge and sentence, then findings that select their field. Healthy files stay one line. */
export function diagnosis(m: Model, b: Uint8Array, lang: Lang) {
  const t = translator(lang);
  const d = diagnose(m, b, t);
  const badge = { healthy: t('Healthy', 'Sağlıklı'), suspicious: t('Suspicious', 'Şüpheli'), broken: t('Broken', 'Bozuk') }[d.status];
  const level = { error: t('Error', 'Hata'), warn: t('Warning', 'Uyarı'), info: t('Note', 'Not') };
  const head = `<b class=dgt>${t('Diagnosis', 'Teşhis')}</b><span class="dgb dg-${d.status}">${badge}</span><span>${esc(d.summary)}</span>`;
  if (!d.findings.length) return `<p class=dgs>${head}</p>`;
  const items = d.findings
    .map((x) => {
      const body = `<span class="dgl dg-${x.level}">${level[x.level]}</span><span class=dgx>${esc(x.title)}${x.detail ? ` <small>${esc(x.detail)}</small>` : ''}</span>`;
      return `<li>${x.f >= 0 ? `<button type=button data-f="${x.f}" title="${t('Select this field', 'Bu alanı seç')}">${body}</button>` : `<div>${body}</div>`}</li>`;
    })
    .join('');
  const more = d.status === 'healthy' ? `<span class=dgn>${d.findings.length} ${t('notes', 'not')}</span>` : '';
  return `<details${d.status === 'healthy' ? '' : ' open'}><summary class=dgs>${head}${more}</summary><ul>${items}</ul></details>`;
}

type TraitKind = Trait['kind'];
const TRAIT_ORDER: TraitKind[] = ['compiler', 'linker', 'language', 'packer', 'installer', 'signature', 'debug', 'embedded', 'overlay'];
/** 16px outline icons, one per kind of finding. */
const TRAIT_ICON: Record<TraitKind, string> = {
  compiler: 'M5 4.5L1.5 8 5 11.5M11 4.5L14.5 8 11 11.5M9.5 3l-3 10',
  linker: 'M6.5 9.5l3-3M7 5l1.5-1.5a2.5 2.5 0 0 1 3.5 3.5L10.5 8.5M9 11l-1.5 1.5A2.5 2.5 0 0 1 4 9l1.5-1.5',
  language: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  packer: 'M2.5 5L8 2.5 13.5 5v6L8 13.5 2.5 11zM2.5 5L8 7.5 13.5 5M8 7.5v6',
  installer: 'M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 11v2.5h11V11',
  signature: 'M8 1.5l5 2v4c0 3-2.2 5.3-5 7-2.8-1.7-5-4-5-7v-4zM5.5 8l2 2 3-3.5',
  debug: 'M5.5 5.5h5v6a2.5 2.5 0 0 1-5 0zM8 5.5v8.5M5.5 8.5h-3M10.5 8.5h3M6 3.5l1 2M10 3.5l-1 2',
  embedded: 'M2.5 2.5h11v11h-11zM5.5 5.5h5v5h-5z',
  overlay: 'M2.5 3.5h11v4h-11zM2.5 9.5h11v3h-11z',
};
const traitLabel = (k: TraitKind, t: (en: string, tr: string) => string) =>
  ({
    compiler: t('Compiler', 'Derleyici'),
    linker: t('Linker', 'Bağlayıcı'),
    language: t('Language', 'Dil'),
    packer: t('Packer', 'Paketleyici'),
    installer: t('Installer', 'Kurulum programı'),
    signature: t('Signature', 'İmza'),
    debug: t('Debug data', 'Hata ayıklama verisi'),
    embedded: t('Embedded file', 'Gömülü dosya'),
    overlay: t('Appended data', 'Eklenmiş veri'),
  })[k];

/** The text of a running full scan for embedded files. */
export function scanProgress(done: number, total: number, lang: Lang) {
  const t = translator(lang);
  const n = (x: number) => x.toLocaleString(locale(lang));
  const p = Math.floor((done / Math.max(1, total)) * 100);
  return t(`Searching the whole file for embedded files: ${n(done)} of ${n(total)} bytes (${p}%).`, `Tüm dosyada gömülü dosya aranıyor: ${n(total)} byte’ın ${n(done)} byte’ı (%${p}).`);
}

/** The note on a search for embedded files that stopped at its cap, with a button for the full scan; with `run`, that scan's progress and a Cancel button, or that it is done. */
function scanNote(m: Model, t: (en: string, tr: string) => string, lang: Lang, run?: { done: number; total: number }) {
  if (run && run.done >= run.total)
    return `<div class=trs role=status><p>${t(`Every byte was searched for embedded files (${run.total.toLocaleString(locale(lang))} bytes).`, `Tüm byte’larda gömülü dosya arandı (${run.total.toLocaleString(locale(lang))} byte).`)}</p></div>`;
  if (run)
    return `<div class=trs><p class=trp>${esc(scanProgress(run.done, run.total, lang))}</p><progress max=${run.total} value=${run.done} aria-label="${t('Scan progress', 'Tarama ilerlemesi')}"></progress><button type=button class=pb data-scan-stop>${t('Cancel', 'İptal')}</button></div>`;
  if (!m.scan) return '';
  const n = (x: number) => x.toLocaleString(locale(lang));
  const { done, total } = m.scan;
  const p = Math.floor((done / Math.max(1, total)) * 100);
  return `<div class=trs><p>${t(
    `The search for embedded files stopped at its work limit after ${n(done)} of ${n(total)} bytes (${p}%), so the page stays responsive. Files that start past that point are not listed.`,
    `Gömülü dosya araması, sayfa yanıt vermeye devam etsin diye iş sınırında durdu: ${n(total)} byte’ın ${n(done)} byte’ı tarandı (%${p}). Bu noktadan sonra başlayan dosyalar listelenmedi.`,
  )}</p><button type=button class=pb data-scan>${t('Scan the whole file', 'Tüm dosyayı tara')}</button></div>`;
}

/** The read-order tour: how a reader walks the file, one button per step; '' when the format records none. */
export function tourPanel(m: Model, lang: Lang) {
  const steps = m.tour ?? [];
  if (!steps.length) return '';
  const t = translator(lang);
  return `<p class="tnote mu">${t(
    'How a reader walks this file, in the order this site’s parser reads it. Select a step to see its bytes; ↑ and ↓ move between steps.',
    'Bir okuyucunun bu dosyada izlediği yol, bu sitenin ayrıştırıcısının okuduğu sırayla. Byte’larını görmek için bir adım seçin; ↑ ve ↓ adımlar arasında gezer.',
  )}</p><ol class=tour role=list>${steps
    .map((s, i) => `<li><button type=button class=tst data-si=${i} data-to=${s.o} data-tn=${s.n}><span class=tsn aria-hidden=true>${i + 1}</span><span class=tsb><span class=tss>${esc(s.say)}</span><span class=tso>${hx(s.o)} · ${by(s.n)}</span></span></button></li>`)
    .join('')}</ol>`;
}

/** The Pixels tab: the image drawn from the file's own bytes (the viewer paints it), linked pixel by pixel to the hex view. */
export function pixelPanel(m: Model, lang: Lang) {
  const r = m.raster;
  if (!r) return '';
  const t = translator(lang);
  const order = r.top ? t('top row first', 'önce üst satır') : t('bottom row first', 'önce alt satır');
  return `<p class="tnote mu">${t(
    `${r.w} × ${r.h} pixels drawn from this file’s bytes (${r.bpp} bit, ${order}). Point at or select a pixel to see its bytes; arrow keys move, Enter selects.`,
    `Bu dosyanın byte’larından çizilen ${r.w} × ${r.h} piksel (${r.bpp} bit, ${order}). Byte’larını görmek için bir pikselin üzerine gelin ya da seçin; ok tuşları gezer, Enter seçer.`,
  )}</p><div class=pxbox id=pxb tabindex=0 role=group style="--ar:${r.w / r.h}" aria-label="${t('Image pixels', 'Görüntü pikselleri')}" aria-describedby=pxr cw-action="pixels#pick" cw-on-pointermove="pixels#hover" cw-on-pointerout="pixels#out" cw-on-keydown="pixels#keys"><canvas role=img aria-label="${t(`${r.w} × ${r.h} image`, `${r.w} × ${r.h} görüntü`)}" width=${r.w} height=${r.h}></canvas><i class="pxc pxh" hidden></i><i class="pxc pxs" hidden></i></div><p class="pxr mu" id=pxr aria-live=polite></p>`;
}

/**
 * The findings about how the file was made, one row each, ordered by kind; each button selects the bytes that prove it. '' when
 * there are none and the search for embedded files went through; `run` is the progress of a full scan (done when done = total).
 */
export function traitsPanel(m: Model, lang: Lang, run?: { done: number; total: number }) {
  const t = translator(lang);
  const all = m.traits ?? [];
  const note = scanNote(m, t, lang, run);
  if (!all.length && !note) return '';
  const rows = TRAIT_ORDER.flatMap((k) => all.flatMap((x, i) => (x.kind === k ? [[x, i] as const] : [])))
    .map(
      ([x, i]) =>
        `<li><p class=trk><svg class=tri viewBox="0 0 16 16" aria-hidden=true><path d="${TRAIT_ICON[x.kind]}"/></svg>${traitLabel(x.kind, t)}</p><p class=trn><b>${esc(x.name)}</b>${x.detail ? ` <span>${esc(x.detail)}</span>` : ''}</p><p class=trw>${esc(x.why)}</p><p class=trb><button type=button class=pb data-to=${x.o} data-tn=${x.n}>${t('Show the evidence', 'Kanıtı göster')} <span>${hx(x.o)} · ${by(x.n)}</span></button>${
          x.kind === 'embedded' ? `<button type=button class=pb data-emb=${i}>${t('Open this embedded file', 'Bu gömülü dosyayı aç')}</button>` : ''
        }</p></li>`,
    )
    .join('');
  const notes = [...new Set(all.flatMap((x) => x.notes ?? []))].join(' ');
  return `<div class=trt-h><h2 class=dgt id=traits-h>${t('Findings', 'Bulgular')} <span class=dgn>${all.length}</span></h2><p class=trh>${t(
    'What the bytes show about how this file was made. Each finding names the bytes that prove it.',
    'Byte’ların bu dosyanın nasıl üretildiği hakkında gösterdikleri. Her bulgu, onu kanıtlayan byte’ları gösterir.',
  )}</p></div>${note}${rows && `<ul class=trl>${rows}</ul>`}${notes && `<p class=trf>${esc(notes)}</p>`}`;
}

/** Rows [a, z) of the Strings tab; `idx` are the strings shown (all, or those matching the filter). */
export function stringRows(s: Strings, list: string[], idx: ArrayLike<number>, a: number, z: number) {
  let h = '';
  for (let r = a; r < z && r < idx.length; r++) {
    const i = idx[r]!;
    const w = s.w[i] === 2;
    h += `<tr data-so=${s.o[i]} data-sn=${s.n[i]} aria-rowindex=${r + 1} tabindex=0><td class=n>${hx(s.o[i]!)}</td><td class=n title="${w ? 'UTF-16LE' : 'ASCII'}">${w ? 'U16' : 'A'}</td><td class=v>${esc(list[i])}</td></tr>`;
  }
  return h;
}

/** Most segments the ribbon draws; past this, neighbouring regions share one segment. */
export const RIBBON_MAX = 400;
/** Regions per ribbon segment. */
export const ribbonStep = (m: Model) => Math.max(1, Math.ceil(m.groups.length / RIBBON_MAX));

/** Colour slices the whole ribbon draws at most; a segment gets 8 to 64 of them. */
const RIBBON_SLICES = 2400;

/** Colour strip for a segment: adjacent same-kind fields merge (regions keep their edges); past `max` parts, each of `max` slices shows its largest kind. */
function strip(parts: { k: Kind; n: number }[], merge: boolean, max: number) {
  const runs: { k: Kind; n: number }[] = [];
  for (const p of parts) {
    const last = runs[runs.length - 1];
    if (merge && last && last.k === p.k) last.n += p.n;
    else runs.push({ k: p.k, n: p.n });
  }
  let out = runs;
  if (runs.length > max) {
    out = [];
    const per = runs.length / max;
    for (let i = 0; i < max; i++) {
      const slice = runs.slice(Math.round(i * per), Math.round((i + 1) * per));
      const top = slice.reduce((a, c) => (c.n > a.n ? c : a));
      out.push({ k: top.k, n: slice.reduce((a, c) => a + c.n, 0) });
    }
  }
  return out.map((p) => `<i class="k-${p.k}" style="flex-grow:${p.n}"></i>`).join('');
}

/** The kind that covers most bytes of a group. */
function dominant(m: Model, gi: number): Kind {
  const by = new Map<Kind, number>();
  for (const i of m.groups[gi]!.fs) by.set(m.fields[i]!.k, (by.get(m.fields[i]!.k) ?? 0) + m.fields[i]!.n);
  return [...by].reduce((a, c) => (c[1] > a[1] ? c : a))[0];
}

export function ribbon(m: Model, sel = -1) {
  const last = m.fields[m.fields.length - 1];
  const size = last ? last.o + last.n : 0;
  const step = ribbonStep(m);
  const on = sel >= 0 ? Math.floor(m.fields[sel]!.gi / step) : -1;
  const pct = (x: number) => ((x / size) * 100).toFixed(5) + '%';
  let h = '';
  let min = size;
  const slices = Math.max(8, Math.min(64, Math.floor(RIBBON_SLICES / Math.ceil(m.groups.length / step))));
  for (let s = 0; s * step < m.groups.length; s++) {
    const first = s * step;
    const end = Math.min(m.groups.length, first + step) - 1;
    const g = m.groups[first]!;
    const n = m.groups[end]!.o + m.groups[end]!.n - g.o;
    if (n < min) min = n;
    const name = g.name + (end > first ? ` +${end - first}` : '');
    const parts = [];
    if (end > first) for (let gi = first; gi <= end; gi++) parts.push({ k: dominant(m, gi), n: m.groups[gi]!.n });
    else for (const i of g.fs) parts.push(m.fields[i]!);
    const bar = strip(parts, end === first, slices);
    h += `<button class="seg${s === on ? ' on' : ''}" type=button data-g=${first} style="left:${pct(g.o)};width:${pct(n)}" title="${esc(name)} · ${by(n)}"${s === on ? ' aria-current=true' : ''}><span class=lb>${esc(name)}</span><span class=bar>${bar}</span></button>`;
  }
  // data-size and data-min let the zoom control work out how far in a reader can usefully go
  return `<div class=rt data-size=${size} data-min=${Math.max(1, min)}>${h}</div>`;
}

export const ruler = (size: number, lang: Lang) => {
  const full = `${hx(size)} · ${size.toLocaleString(locale(lang))} byte`;
  return `<span class=r0>0x0</span><div class=ov aria-hidden=true cw-on-pointerdown="ribbon#scrub"><i></i></div><span class=r1 data-full="${full}">${full}</span>`;
};

/** Zoom buttons and the hint under the ribbon. */
export function zoomControls(lang: Lang) {
  const t = translator(lang);
  const icon = (d: string) => `<svg viewBox="0 0 16 16" aria-hidden=true><path d="${d}" fill=none stroke=currentColor stroke-width=1.75 stroke-linecap=round /></svg>`;
  return `<div class=zoom role=group aria-label="${t('Ribbon zoom', 'Şerit yakınlaştırma')}">
<span class=zh>${t('Pinch or <kbd class=kc>Ctrl</kbd><kbd class=km>⌘ Cmd</kbd> + scroll to zoom, drag to pan', 'İki parmakla ya da <kbd class=kc>Ctrl</kbd><kbd class=km>⌘ Cmd</kbd> + kaydırarak yakınlaştırın, sürükleyerek kaydırın')}</span>
<button class=zb type=button cw-action="ribbon#zoomOut" aria-label="${t('Zoom out', 'Uzaklaştır')}" disabled>${icon('M3.5 8h9')}</button>
<button class="zb zf" type=button cw-action="ribbon#fit" aria-label="${t('Fit the whole file', 'Dosyanın tamamını sığdır')}" disabled><output id=zl>1×</output></button>
<button class=zb type=button cw-action="ribbon#zoomIn" aria-label="${t('Zoom in', 'Yakınlaştır')}">${icon('M3.5 8h9M8 3.5v9')}</button>
</div>`;
}

/** Rows in the hex window that starts at `base`. */
export const hexRowCount = (size: number, base: number, cols: number) => Math.ceil((Math.min(size, base + windowSize(cols)) - base) / cols);

/** The button that pages the hex view to the previous (-1) or next (1) window. */
export function hexNav(step: -1 | 1, lang: Lang) {
  const t = translator(lang);
  return `<button class=nav type=button data-nav=${step}>${step < 0 ? t('Previous window', 'Önceki bölüm') : t('Next window', 'Sonraki bölüm')}</button>`;
}

/** Rows [r0, r1) of the hex window that starts at `base`. */
export function hexRows(m: Model, b: Uint8Array, base: number, cols: number, r0: number, r1: number, sel = -1) {
  const end = Math.min(b.length, base + windowSize(cols));
  const s = sel >= 0 ? m.fields[sel]! : null;
  let h = '';
  const from = base + r0 * cols;
  let k = fieldAt(m, from);
  for (let r = from; r < Math.min(end, base + r1 * cols); r += cols) {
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
  return h;
}

export function hexView(m: Model, b: Uint8Array, base: number, cols: number, lang: Lang, sel = -1) {
  const end = Math.min(b.length, base + windowSize(cols));
  return (base > 0 ? hexNav(-1, lang) : '') + hexRows(m, b, base, cols, 0, hexRowCount(b.length, base, cols), sel) + (end < b.length ? hexNav(1, lang) : '');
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
  }${hasBits(f) ? bitfield(f, b.subarray(f.o, f.o + f.n), b.subarray(f.o, f.o + f.n), lang) : ''}`;
}

/** Numbers a 1–8 byte selection can be read as. */
export function readings(b: Uint8Array, lang: Lang): [string, string][] {
  const n = b.length;
  if (n < 1 || n > 8) return [];
  let le = 0n;
  let be = 0n;
  for (let i = 0; i < n; i++) {
    le |= BigInt(b[i]!) << BigInt(8 * i);
    be = (be << 8n) | BigInt(b[i]!);
  }
  const signed = (v: bigint) => BigInt.asIntN(8 * n, v);
  const out: [string, string][] = [
    [`u${8 * n} LE`, le.toString()],
    [`i${8 * n} LE`, signed(le).toString()],
  ];
  if (n > 1) out.push([`u${8 * n} BE`, be.toString()], [`i${8 * n} BE`, signed(be).toString()]);
  const v = new DataView(b.buffer, b.byteOffset, n);
  if (n === 4) out.push(['f32 LE', typed(translator(lang), v.getFloat32(0, true))]);
  if (n === 8) out.push(['f64 LE', typed(translator(lang), v.getFloat64(0, true))]);
  return out;
}

/** The inspector for a byte range chosen in the hex view: bounds, the fields it crosses, readings and text. */
export function rangeDetails(m: Model, b: Uint8Array, lo: number, hi: number, lang: Lang) {
  const t = translator(lang);
  const n = hi - lo + 1;
  const first = fieldAt(m, lo);
  const last = fieldAt(m, hi);
  const bytes = b.subarray(lo, hi + 1);
  const shown = [...bytes.subarray(0, 24)].map((v) => H2[v]).join(' ') + (n > 24 ? ' …' : '');
  const text = [...bytes.subarray(0, 64)].map((v) => (v >= 32 && v < 127 ? String.fromCharCode(v) : '·')).join('') + (n > 64 ? '…' : '');
  const fields = first === last ? esc(m.fields[first]!.name) : `${last - first + 1} · ${esc(m.fields[first]!.name)} → ${esc(m.fields[last]!.name)}`;
  const rows = readings(bytes, lang).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const region = m.groups.find((g) => g.o === lo && g.n === n);
  return `<div class=dh><span><span class="dot rg"></span>${region ? t('Region', 'Bölge') : t('Byte range', 'Byte aralığı')}</span><button class=cp type=button cw-action="viewer#copy">${t('Copy hex', 'Hex’i kopyala')}</button></div>
<h2>${region ? esc(region.name) : by(n)}</h2><p class=gn>${hx(lo)} – ${hx(hi)}${region ? ' · ' + by(n) : ''}</p>
<dl><dt>${t('Start', 'Başlangıç')}</dt><dd>${hx(lo)} · ${lo}</dd><dt>${t('End', 'Bitiş')}</dt><dd>${hx(hi)} · ${hi}</dd><dt>${t('Fields', 'Alanlar')}</dt><dd>${fields}</dd><dt>${t('Bytes', 'Byte’lar')}</dt><dd>${shown}</dd><dt>${t('Text', 'Metin')}</dt><dd>${esc(text)}</dd>${rows}</dl>
<p class=note>${t('Shift + click or Shift + arrows to change the range, Esc to clear.', 'Aralığı Shift + tıklama ya da Shift + oklarla değiştirin, Esc ile kaldırın.')}</p>`;
}

/** The field list's rows in order: a field index, or ~gi for region gi's header (~groups.length: the "first N listed" note). */
export function listItems(m: Model): number[] {
  const out: number[] = [];
  let c = 0;
  for (const [gi, g] of m.groups.entries()) {
    if (c >= LIST_MAX) {
      out.push(~m.groups.length);
      break;
    }
    out.push(~gi);
    for (const i of g.fs) out.push(i);
    c += g.fs.length;
  }
  return out;
}

/** HTML for rows [a, z) of `items` (from listItems). */
export function listRows(m: Model, items: number[], a: number, z: number, lang: Lang, sel = -1) {
  const t = translator(lang);
  let h = '';
  for (const [r, i] of items.slice(a, z).entries()) {
    // rows are drawn a few blocks at a time, so each says where it sits in the whole list
    const at = ` aria-rowindex=${a + r + 1}`;
    if (i >= 0) {
      const f = m.fields[i]!;
      h += `<tr data-f=${i}${at} tabindex=0${i === sel ? ' class=on aria-current=true' : ''}><td class=n>${hx(f.o)}</td><td class=n>${f.n}</td><td><span class="dot k-${f.k}"></span>${esc(f.name)}</td><td class=v>${esc(f.val)}</td></tr>`;
    } else if (~i === m.groups.length) {
      h += `<tr${at}><td colspan=4 class=note>${t(`First ${LIST_MAX} fields listed; reach the rest from the ribbon or the hex view.`, `İlk ${LIST_MAX} alan listelendi; kalanlara şerit ya da hex görünümünden ulaşın.`)}</td></tr>`;
    } else {
      const g = m.groups[~i]!;
      h += `<tr class=gh${at}><th colspan=4>${esc(g.name)} <span>${hx(g.o)} · ${by(g.n)}</span></th></tr>`;
    }
  }
  return h;
}

/** Fields whose name or value holds `q` (any case), over the whole model, not just the listed rows. */
export function findFields(m: Model, q: string): number[] {
  const s = q.trim().toLowerCase();
  const out: number[] = [];
  if (s) for (const [i, f] of m.fields.entries()) if (f.name.toLowerCase().includes(s) || f.val.toLowerCase().includes(s)) out.push(i);
  return out;
}

export function fieldList(m: Model, lang: Lang, sel = -1) {
  const items = listItems(m);
  return listRows(m, items, 0, items.length, lang, sel);
}

interface TreeNode {
  dirs: Map<string, TreeNode>;
  files: (ArchiveEntry & { i: number })[];
  /** The directory's own header, when the archive has one. */
  self?: ArchiveEntry;
}

type FileKind = 'doc' | 'img' | 'aud' | 'vid' | 'arc' | 'code' | 'exe' | 'model' | 'db' | 'game' | 'file';
const EXT_KIND: [FileKind, string][] = [
  ['doc', 'txt md pdf doc docx odt rtf xls xlsx ods csv ppt pptx odp epub html htm xml json yaml yml toml ini log'],
  ['img', 'png jpg jpeg gif webp bmp svg ico tga dds tif tiff exif avif heic heif heics hif psd psb dcm dicom gbr icc icm ntf nitf nsf pcx pcc dcx pif tim wmf xwd'],
  ['aud', 'mp3 wav wave rf64 bw64 aif aiff aifc caf caff flac ogg opus aac m4a wma'],
  ['vid', 'mp4 mkv webm avi mov m4v wmv flv f4v swf'],
  ['arc', 'zip gz tgz tar xz txz lzma tlz bz2 zst 7z rar iso udf img dmg deb rpm jar apk'],
  ['code', 'js ts jsx tsx c h cpp hpp cs java kt py rb go rs php sh swift css scss sql dex class wasm'],
  ['exe', 'exe dll so dylib msi bin elf o a lib rlib sys'],
  ['model', 'obj fbx gltf glb 3ds blend gr2 stl ply dae'],
  ['db', 'sqlite sqlite3 db dbf mo gmo tsm parquet gguf safetensors pcap pcapng cap'],
  // .dat and .bmp stay generic and image: most files with them are not game data
  ['game', 'wad pak agg pud vol vpp_pc md2 mdl dff txd rws nbt schematic mcstructure mca mcr'],
];
const KIND_OF = new Map(EXT_KIND.flatMap(([k, exts]) => exts.split(' ').map((e) => [e, k] as const)));
const kindOfFile = (name: string): FileKind => KIND_OF.get(name.toLowerCase().split('.').pop() ?? '') ?? 'file';
/** 16px outline icons: a folder, and a page with a type mark. */
const PAGE = 'M4 1.5h5l3 3v10H4z';
const ICON: Record<FileKind | 'dir', string> = {
  dir: 'M1.5 3.5h4.5l1.5 1.5h7v8.5h-13z',
  doc: PAGE + 'M6 8h4M6 10.5h4',
  img: PAGE + 'M5.5 12.5l2-3 1.5 2 1-1 1 2z',
  aud: PAGE + 'M7 12V8l3-1v4M7 12a1 1 0 1 1-1-1M10 11a1 1 0 1 1-1-1',
  vid: PAGE + 'M6.5 8v4l3.5-2z',
  arc: PAGE + 'M8 4.5v1M8 6.5v1M8 8.5v1M7 10.5h2v2H7z',
  code: PAGE + 'M7 8l-1.5 2L7 12M9 8l1.5 2L9 12',
  exe: PAGE + 'M5.5 8.5h5v4h-5zM5.5 10h5',
  model: PAGE + 'M8 7.5l2.5 1.3v2.9L8 13l-2.5-1.3V8.8zM8 10.2v2.8M5.5 8.8L8 10.2l2.5-1.4',
  db: PAGE + 'M5.5 8c0-1 5-1 5 0v3.5c0 1-5 1-5 0zM5.5 8c0 1 5 1 5 0',
  game: PAGE + 'M6 8.5h4a1.5 1.5 0 0 1 0 4H6a1.5 1.5 0 0 1 0-4zM6.5 9.7v1.6M5.7 10.5h1.6M9.5 10.5h.5',
  file: PAGE,
};
const icon = (k: FileKind | 'dir') => `<svg class="ti ti-${k}" viewBox="0 0 16 16" aria-hidden=true><path d="${ICON[k]}"/></svg>`;

/** Why an entry cannot be opened, by the codes of core/listing.ts; anything else there is a compression method. */
const WHY = (t: T): Record<string, string> => ({
  empty: t('no data', 'veri yok'),
  cut: t('its data is not all in this file', 'verisinin tamamı bu dosyada değil'),
  big: t('needs more than 64 MB unpacked', '64 MB’tan fazlasını açmak gerekiyor'),
  memory: t('needs more than 256 MB of memory', '256 MB’tan fazla bellek gerekiyor'),
  encrypted: t('encrypted', 'şifreli'),
  volume: t('split across volumes', 'ciltlere bölünmüş'),
  away: t('data in another file', 'verisi ayrı bir dosyada'),
  external: t('data in a .mcc file', 'verisi bir .mcc dosyasında'),
  split: t('stored in pieces', 'parçalar hâlinde saklanmış'),
  custom: t('custom compression', 'özel sıkıştırma'),
});
const whyNot = (no: string, t: T, why: Record<string, string>) => why[no] ?? (no[0] === '#' ? t(`compression method ${no.slice(1)}`, `${no.slice(1)} numaralı sıkıştırma`) : t(`compressed with ${no}`, `${no} sıkıştırması`));

/** An archive's entries as a folder tree; a click on an entry selects its header bytes, its Open button opens it. `name` is the archive's own, for an entry that has none. */
export function archiveTree(list: ArchiveEntry[], lang: Lang, name = '') {
  const t = translator(lang);
  const why = WHY(t);
  const entries = list.map((e, i) => ({ ...e, i, path: e.path || unnamed(name) || t('unpacked file', 'açılmış dosya') }));
  if (!entries.length) return `<p class="mu tnote">${t('No files to list: the archive is empty, or its file list is encrypted, damaged or packed with a method this page does not undo there.', 'Listelenecek dosya yok: arşiv boş ya da dosya listesi şifreli, bozuk veya bu sayfanın listelerde açmadığı bir yöntemle paketlenmiş.')}</p>`;
  const root: TreeNode = { dirs: new Map(), files: [] };
  for (const e of entries) {
    const parts = e.path.split('/').filter(Boolean);
    let node = root;
    for (const part of e.dir ? parts : parts.slice(0, -1)) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
      node = node.dirs.get(part)!;
    }
    if (e.dir) node.self ??= e;
    else node.files.push(e);
  }
  const size = (n: number) => (n < 0 ? '' : n.toLocaleString(locale(lang)) + ' byte');
  const count = (n: TreeNode): number => n.files.length + [...n.dirs.values()].reduce((a, d) => a + count(d), 0);
  // an .obj in a Windows library is an object file, not a 3D model
  const kindOf = (path: string) => (/\.lib$/i.test(name) && /\.obj$/i.test(path) ? 'exe' : kindOfFile(path));
  const kinds = new Map<FileKind, number>();
  for (const e of entries) if (!e.dir) kinds.set(kindOf(e.path), (kinds.get(kindOf(e.path)) ?? 0) + 1);
  const dirs = (n: TreeNode): number => [...n.dirs.values()].reduce((a, d) => a + 1 + dirs(d), 0);
  const KIND_NAME: Record<FileKind, string> = { doc: t('documents', 'belge'), img: t('images', 'görsel'), aud: t('audio', 'ses'), vid: t('video', 'video'), arc: t('archives', 'arşiv'), code: t('code', 'kod'), exe: t('executables', 'çalıştırılabilir'), model: t('3D models', '3B model'), db: t('databases', 'veritabanı'), game: t('game data files', 'oyun verisi'), file: t('other', 'diğer') };
  const summary = [[icon('dir'), dirs(root), t('folders', 'klasör')] as const, ...[...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => [icon(k), n, KIND_NAME[k]] as const)]
    .filter(([, n]) => n > 0)
    // English singular: drop the plural s (folders, documents, images...); Turkish counts take no plural
    .map(([i, n, name]) => `<span>${i}${n.toLocaleString(locale(lang))} ${n === 1 && lang === 'en' ? name.replace(/s$/, '') : name}</span>`)
    .join('');
  const draw = (n: TreeNode, depth: number): string =>
    [...n.dirs]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([name, d]) =>
          `<li><details${depth < 2 ? ' open' : ''}><summary${d.self ? ` data-o=${d.self.o}` : ''}>${icon('dir')}<span class=td>${esc(name)}/</span><span class=mu>${count(d)}</span></summary><ul>${draw(d, depth + 1)}</ul></details></li>`,
      )
      .join('') +
    n.files
      .slice()
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(
        (f) =>
          `<li class=te><button type=button class=tf data-o=${f.o}>${icon(kindOf(f.path))}<span>${esc(f.path.split('/').pop() ?? f.path)}</span><span class=mu>${size(f.size)}</span></button>${
            f.data ? `<button type=button class=to data-e=${f.i} cw-action="viewer#enter" aria-label="${esc(t(`Open ${f.path}`, `Aç: ${f.path}`))}">${t('Open', 'Aç')}</button>` : `<span class="mu tw">${whyNot(f.no ?? 'cut', t, why)}</span>`
          }</li>`,
      )
      .join('');
  const more = entries.length >= ENTRIES_MAX ? `<p class="mu tnote">${t(`First ${ENTRIES_MAX} entries shown.`, `İlk ${ENTRIES_MAX} kayıt gösteriliyor.`)}</p>` : '';
  return `<p class=tsum>${summary}</p><ul class=tree>${draw(root, 0)}</ul>${more}`;
}
