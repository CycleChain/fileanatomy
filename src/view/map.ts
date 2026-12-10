// Structure map: the file as a left-to-right tree (file → regions → fields) in SVG. Built at build time
// for the sample and in the browser for an opened file; zoom and pan live in client/actions/map.ts.
import { by, esc, hx } from '../core/bytes';
import type { Lang } from '../core/i18n';
import { translator } from '../core/i18n';
import type { Model } from '../core/model';

/** Caps keep a huge file's map to a few thousand nodes; the field list and hex view reach the rest. */
const MAP_GROUPS = 300;
const MAP_PER_GROUP = 40;
const MAP_FIELDS = 2500;

const ROW = 40;
const GAP = 14;
const PAD = 16;
const COL = { root: 0, group: 240, field: 540 };
const W = { root: 190, group: 250, field: 310 };
const H = 32;
const TOTAL_W = COL.field + W.field;

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const edge = (x1: number, y1: number, x2: number, y2: number) => {
  const c = (x2 - x1) / 2;
  return `<path d="M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}"/>`;
};

function node(x: number, y: number, w: number, k: string, title: string, sub: string, attrs: string) {
  return `<g class="mn k-${k}" transform="translate(${x} ${y - H / 2})"${attrs}><rect width="${w}" height="${H}" rx="6"/><rect class="ks" width="4" height="${H}" rx="2"/>` +
    `<text x="12" y="13">${esc(title)}</text><text class="ms" x="12" y="26">${esc(sub)}</text></g>`;
}

export function mapSvg(m: Model, name: string, size: number, lang: Lang) {
  const t = translator(lang);
  const edges: string[] = [];
  const nodes: string[] = [];
  let y = 0;
  let shown = 0;
  const groupYs: number[] = [];
  const groups = m.groups.slice(0, MAP_GROUPS);
  for (const [gi, g] of groups.entries()) {
    if (shown >= MAP_FIELDS) break;
    const fs = g.fs.slice(0, Math.min(MAP_PER_GROUP, MAP_FIELDS - shown));
    const top = y;
    const fieldYs: number[] = [];
    for (const i of fs) {
      const f = m.fields[i]!;
      const fy = y + ROW / 2;
      fieldYs.push(fy);
      nodes.push(node(COL.field, fy, W.field, f.k, cut(f.name, 34), cut(`${hx(f.o)} · ${f.n} B · ${f.val}`, 44), ` data-f="${i}"`));
      y += ROW;
      shown++;
    }
    const more = g.fs.length - fs.length;
    if (more > 0) {
      const fy = y + ROW / 2;
      fieldYs.push(fy);
      nodes.push(node(COL.field, fy, W.field, 'gap', t(`+${more} more fields`, `+${more} alan daha`), t('in the field list and hex view', 'alan listesinde ve hex görünümünde'), ` data-f="${g.fs[fs.length]}"`));
      y += ROW;
    }
    const gy = (top + y) / 2;
    groupYs.push(gy);
    for (const fy of fieldYs) edges.push(edge(COL.group + W.group, gy, COL.field, fy));
    const k = m.fields[g.fs[0]!]?.k ?? 'dat';
    nodes.push(node(COL.group, gy, W.group, k === 'gap' ? 'gap' : 'grp', cut(g.name, 30), `${hx(g.o)} · ${by(g.n)} · ${g.fs.length} ${t('fields', 'alan')}`, ` data-f="${g.fs[0]}" data-g="${gi}"`));
    y += GAP;
  }
  const rest = m.groups.length - groupYs.length;
  if (rest > 0) {
    const gy = y + ROW / 2;
    groupYs.push(gy);
    nodes.push(node(COL.group, gy, W.group, 'gap', t(`+${rest} more regions`, `+${rest} bölge daha`), t('open them from the ribbon', 'şeritten açın'), ''));
    y += ROW;
  }
  const h = Math.max(ROW, y - GAP);
  const ry = groupYs.length ? (groupYs[0]! + groupYs[groupYs.length - 1]!) / 2 : ROW / 2;
  for (const gy of groupYs) edges.push(edge(COL.root + W.root, ry, COL.group, gy));
  nodes.push(node(COL.root, ry, W.root, 'root', cut(name || m.fmt, 24), cut(`${m.fmt} · ${by(size)}`, 28), ''));
  const label = t(`Structure map of ${name || m.fmt}: ${m.groups.length} regions, ${m.fields.length} fields`, `${name || m.fmt} yapı haritası: ${m.groups.length} bölge, ${m.fields.length} alan`);
  return `<svg class="msvg" role="img" aria-label="${esc(label)}" data-w="${TOTAL_W + PAD * 2}" data-h="${h + PAD * 2}"><g class="mz" transform="translate(${PAD} ${PAD})">` +
    `<g class="me">${edges.join('')}</g>${nodes.join('')}</g></svg>`;
}
