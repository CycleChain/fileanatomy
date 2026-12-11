// The entropy graph, the byte map's legend and the block size panel as markup; client/actions/viz.ts
// draws them into the viewer and handles pointer and keys.
import { esc, hx } from '../core/bytes';
import type { Lang } from '../core/i18n';
import { locale, translator } from '../core/i18n';
import type { Model } from '../core/model';
import { blockSizes, squarify } from '../core/viz';

/** 512 B, 3.4 KB, 57.7 MB. */
export function size(n: number, lang: Lang) {
  const f = (x: number) => x.toLocaleString(locale(lang), { maximumFractionDigits: 1 });
  return n < 1024 ? n + ' B' : n < 1024 ** 2 ? f(n / 1024) + ' KB' : n < 1024 ** 3 ? f(n / 1024 ** 2) + ' MB' : f(n / 1024 ** 3) + ' GB';
}
/** 29.9% in English, %29,9 in Turkish: the locale places the sign. */
export const pct = (n: number, total: number, lang: Lang) => {
  const x = total ? n / total : 0;
  return x.toLocaleString(locale(lang), { style: 'percent', maximumFractionDigits: x < 0.01 ? 2 : 1 });
};

/** Plot box of the entropy graph inside its viewBox. */
export const ENT = { top: 10, right: 12, bottom: 26, left: 34, h: 220 };

/** Line chart of `ent` (bits per byte, one point per `win` bytes) over the file, `w` units wide, the regions as bands. */
export function entropySvg(m: Model, ent: Float32Array, win: number, len: number, w: number, lang: Lang) {
  const t = translator(lang);
  const pw = w - ENT.left - ENT.right;
  const ph = ENT.h - ENT.top - ENT.bottom;
  const X = (o: number) => ENT.left + (len ? (o / len) * pw : 0);
  const Y = (h: number) => ENT.top + ph - (h / 8) * ph;
  const bands: string[] = [];
  let odd = false;
  for (const g of m.groups) {
    // a region thinner than a pixel and a half would only be a hairline
    if (((g.n / len) * pw) < 1.5) continue;
    odd = !odd;
    bands.push(`<rect class="eb${odd ? 1 : 0}" x="${X(g.o).toFixed(1)}" y="${ENT.top}" width="${((g.n / len) * pw).toFixed(1)}" height="${ph}"><title>${esc(`${g.name} · ${hx(g.o)} · ${size(g.n, lang)}`)}</title></rect>`);
  }
  // one point per window centre; a file of a single window is a flat line across
  const pts = ent.length === 1 ? [[0, ent[0]!], [len, ent[0]!]] : [...ent].map((h, i) => [Math.min(len, (i + 0.5) * win), h]);
  const d = pts.map(([o, h], i) => `${i ? 'L' : 'M'}${X(o!).toFixed(1)} ${Y(h!).toFixed(1)}`).join('');
  const area = d ? `${d}L${X(pts[pts.length - 1]![0]!).toFixed(1)} ${Y(0)}L${X(pts[0]![0]!).toFixed(1)} ${Y(0)}Z` : '';
  const ticks = [0, 2, 4, 6, 8].map((h) => `<line class="eg" x1="${ENT.left}" x2="${w - ENT.right}" y1="${Y(h)}" y2="${Y(h)}"/><text class="et" x="${ENT.left - 6}" y="${Y(h) + 4}" text-anchor="end">${h}</text>`).join('');
  const xs = [0, 0.25, 0.5, 0.75, 1].map((f, i) => `<text class="et" x="${X(f * len).toFixed(1)}" y="${ENT.h - 8}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${hx(Math.round(f * len))}</text>`).join('');
  const max = ent.reduce((a, h) => Math.max(a, h), 0);
  const high = ent.reduce((a, h) => a + (h >= 7.5 ? 1 : 0), 0);
  const label = t(
    `Entropy of ${len} bytes in ${ent.length} windows of ${win} bytes: highest ${max.toFixed(2)} bits per byte, ${high} windows above 7.5 (compressed or encrypted)`,
    `${len} byte’ın ${win} byte’lık ${ent.length} penceredeki entropisi: en yüksek ${max.toFixed(2)} bit/byte, ${high} pencere 7,5’in üstünde (sıkıştırılmış ya da şifreli)`,
  );
  return `<svg class="esvg" viewBox="0 0 ${w} ${ENT.h}" role="img" aria-label="${esc(label)}" data-w="${w}"><g>${bands.join('')}</g>${ticks}` +
    `<line class="e75" x1="${ENT.left}" x2="${w - ENT.right}" y1="${Y(7.5)}" y2="${Y(7.5)}"/><text class="et e75t" x="${w - ENT.right - 4}" y="${Y(7.5) - 4}" text-anchor="end">7.5</text>` +
    `<path class="ea" d="${area}"/><path class="el" d="${d}"/>${xs}<line class="ecur" y1="${ENT.top}" y2="${ENT.top + ph}" visibility="hidden"/></svg>`;
}

/** The byte map's colours, binvis style, by class (Cls order). */
export const CLASS_RGB: [number, number, number][] = [
  [0, 0, 0],
  [255, 255, 255],
  [55, 126, 255],
  [24, 170, 92],
  [230, 54, 70],
];

/** Entropy 0..1 to colour: dark blue, magenta, yellow. */
export function rampRgb(x: number): [number, number, number] {
  const stops: [number, number, number][] = [[13, 8, 135], [204, 71, 120], [240, 249, 33]];
  const p = Math.max(0, Math.min(1, x)) * 2;
  const i = Math.min(1, Math.floor(p));
  const f = p - i;
  const [a, b] = [stops[i]!, stops[i + 1]!];
  return [0, 1, 2].map((c) => Math.round(a[c]! + (b[c]! - a[c]!) * f)) as [number, number, number];
}

export function byteMapLegend(mode: 'cls' | 'ent', lang: Lang) {
  const t = translator(lang);
  if (mode === 'ent')
    return `<span class="eramp"><span>0 ${t('bits', 'bit')}</span><i></i><span>8 ${t('bits', 'bit')}</span></span>`;
  const names = ['0x00', '0xFF', t('Printable ASCII', 'Yazdırılabilir ASCII'), t('Control bytes', 'Kontrol byte’ları'), t('High bytes (0x80–0xFE)', 'Yüksek byte’lar (0x80–0xFE)')];
  return names.map((n, i) => `<span><span class="dot" style="--c:rgb(${CLASS_RGB[i]!.join(' ')})"></span>${n}</span>`).join('');
}

/** Region sizes on a log scale, as bars largest first or as a treemap, with the data vs the rest. */
export function blocksHtml(m: Model, view: 'bars' | 'tree', lang: Lang) {
  const t = translator(lang);
  const { top, other, dat, total } = blockSizes(m);
  const rows = other ? [...top, { name: t(`${other.count} more regions`, `${other.count} bölge daha`), gi: -1, o: 0, n: other.n, k: 'gap' as const, f: other.f }] : top;
  const max = Math.log2(Math.max(1, ...rows.map((r) => r.n)) + 1);
  const tip = (r: (typeof rows)[number]) => `${r.name} · ${size(r.n, lang)} · ${pct(r.n, total, lang)}`;
  let body: string;
  if (view === 'bars') {
    body = `<ol class="bsl">${rows
      .map(
        (r) =>
          `<li><button type="button" class="bsr" data-f="${r.f}" title="${esc(tip(r))}"><span class="bsn">${esc(r.name)}</span><span class="bsb"><i class="k-${r.k}" style="width:${((Math.log2(r.n + 1) / max) * 100).toFixed(2)}%"></i></span><span class="bsv">${size(r.n, lang)}</span><span class="bsv">${pct(r.n, total, lang)}</span></button></li>`,
      )
      .join('')}</ol>`;
  } else {
    // areas on a log scale too, or a 12-byte header beside megabytes of data would have no area at all
    const rs = squarify(rows.map((r) => Math.log2(r.n + 1)), { x: 0, y: 0, w: 100, h: 100 });
    body = `<div class="btm">${rows
      .map((r, i) => {
        const q = rs[i]!;
        return `<button type="button" class="btc k-${r.k}" data-f="${r.f}" title="${esc(tip(r))}" aria-label="${esc(tip(r))}" style="left:${q.x.toFixed(3)}%;top:${q.y.toFixed(3)}%;width:${q.w.toFixed(3)}%;height:${q.h.toFixed(3)}%"><span>${esc(r.name)}</span></button>`;
      })
      .join('')}</div>`;
  }
  const rest = total - dat;
  const summary = `<div class="bsum"><p>${t('Payload (data fields)', 'Yük (veri alanları)')} <b>${size(dat, lang)}</b> ${pct(dat, total, lang)} · ${t('Metadata and structure', 'Meta veri ve yapı')} <b>${size(rest, lang)}</b> ${pct(rest, total, lang)}</p>` +
    `<div class="bsbar" role="img" aria-label="${esc(t(`Payload ${pct(dat, total, lang)}, metadata ${pct(rest, total, lang)}`, `Yük ${pct(dat, total, lang)}, meta veri ${pct(rest, total, lang)}`))}"><i class="k-dat" style="width:${total ? ((dat / total) * 100).toFixed(2) : 0}%"></i><i class="k-hdr"></i></div></div>`;
  const note = `<p class="vnote">${t(`${m.groups.length} regions, sizes on a log scale`, `${m.groups.length} bölge, boyutlar logaritmik ölçekte`)}${other ? t(`; the ${top.length} largest shown`, `; en büyük ${top.length} tanesi gösteriliyor`) : ''}</p>`;
  return summary + body + note;
}
