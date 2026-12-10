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

export type MapDir = 'h' | 'v';

interface Item {
  f?: number;
  k: string;
  title: string;
  sub: string;
}
interface Branch {
  g: Item & { gi?: number };
  fields: Item[];
}

/** The regions and fields to draw, after the caps. */
function branches(m: Model, lang: Lang): Branch[] {
  const t = translator(lang);
  const out: Branch[] = [];
  let shown = 0;
  for (const [gi, g] of m.groups.slice(0, MAP_GROUPS).entries()) {
    if (shown >= MAP_FIELDS) break;
    const fs = g.fs.slice(0, Math.min(MAP_PER_GROUP, MAP_FIELDS - shown));
    shown += fs.length;
    const fields: Item[] = fs.map((i) => {
      const f = m.fields[i]!;
      return { f: i, k: f.k, title: cut(f.name, 34), sub: cut(`${hx(f.o)} · ${f.n} B · ${f.val}`, 44) };
    });
    const more = g.fs.length - fs.length;
    if (more > 0) fields.push({ f: g.fs[fs.length], k: 'gap', title: t(`+${more} more fields`, `+${more} alan daha`), sub: t('in the field list and hex view', 'alan listesinde ve hex görünümünde') });
    const k = m.fields[g.fs[0]!]?.k ?? 'dat';
    out.push({ g: { f: g.fs[0], gi, k: k === 'gap' ? 'gap' : 'grp', title: cut(g.name, 30), sub: `${hx(g.o)} · ${by(g.n)} · ${g.fs.length} ${t('fields', 'alan')}` }, fields });
  }
  const rest = m.groups.length - out.length;
  if (rest > 0) out.push({ g: { k: 'gap', title: t(`+${rest} more regions`, `+${rest} bölge daha`), sub: t('open them from the ribbon', 'şeritten açın') }, fields: [] });
  return out;
}

const attrs = (x: Item & { gi?: number }) => (x.f !== undefined ? ` data-f="${x.f}"` : '') + (x.gi !== undefined ? ` data-g="${x.gi}"` : '');

/** Horizontal: file → regions → fields, left to right. Vertical: regions side by side, fields listed under each. */
export function mapSvg(m: Model, name: string, size: number, lang: Lang, dir: MapDir = 'h') {
  const t = translator(lang);
  const bs = branches(m, lang);
  const edges: string[] = [];
  const nodes: string[] = [];
  const rootTitle = cut(name || m.fmt, 24);
  const rootSub = cut(`${m.fmt} · ${by(size)}`, 28);
  let w: number;
  let h: number;
  if (dir === 'h') {
    let y = 0;
    const gys: number[] = [];
    for (const b of bs) {
      const top = y;
      const fys = b.fields.map((it) => {
        const fy = y + ROW / 2;
        nodes.push(node(COL.field, fy, W.field, it.k, it.title, it.sub, attrs(it)));
        y += ROW;
        return fy;
      });
      if (!fys.length) y += ROW;
      const gy = (top + y) / 2;
      gys.push(gy);
      for (const fy of fys) edges.push(edge(COL.group + W.group, gy, COL.field, fy));
      nodes.push(node(COL.group, gy, W.group, b.g.k, b.g.title, b.g.sub, attrs(b.g)));
      y += GAP;
    }
    h = Math.max(ROW, y - GAP);
    const ry = gys.length ? (gys[0]! + gys[gys.length - 1]!) / 2 : ROW / 2;
    for (const gy of gys) edges.push(edge(COL.root + W.root, ry, COL.group, gy));
    nodes.push(node(COL.root, ry, W.root, 'root', rootTitle, rootSub, ''));
    w = TOTAL_W;
  } else {
    const CW = W.field + 30; // column width
    const GY = H / 2 + 90; // region row, below the file node
    w = Math.max(W.root, bs.length * CW - 30);
    let deepest = GY;
    for (const [i, b] of bs.entries()) {
      const x = i * CW;
      nodes.push(node(x, GY, W.field, b.g.k, b.g.title, b.g.sub, attrs(b.g)));
      // a file-tree trunk down the column's left side, one elbow per field
      const tx = x + 14;
      b.fields.forEach((it, j) => {
        const fy = GY + (j + 1) * ROW + 8;
        nodes.push(node(x + 28, fy, W.field - 28, it.k, it.title, it.sub, attrs(it)));
        edges.push(`<path d="M${tx} ${GY + H / 2}V${fy}H${x + 28}"/>`);
        deepest = Math.max(deepest, fy);
      });
    }
    const rx = (w - W.root) / 2;
    nodes.push(node(rx, H / 2, W.root, 'root', rootTitle, rootSub, ''));
    for (const i of bs.keys()) {
      const gx = i * CW + W.field / 2;
      const c = 45;
      edges.push(`<path d="M${rx + W.root / 2} ${H}C${rx + W.root / 2} ${H + c} ${gx} ${GY - H / 2 - c} ${gx} ${GY - H / 2}"/>`);
    }
    h = deepest + H / 2;
  }
  const label = t(`Structure map of ${name || m.fmt}: ${m.groups.length} regions, ${m.fields.length} fields`, `${name || m.fmt} yapı haritası: ${m.groups.length} bölge, ${m.fields.length} alan`);
  return `<svg class="msvg" role="img" aria-label="${esc(label)}" data-dir="${dir}" data-name="${esc(name)}" data-w="${w + PAD * 2}" data-h="${h + PAD * 2}"><g class="mz" transform="translate(${PAD} ${PAD})">` +
    `<g class="me">${edges.join('')}</g>${nodes.join('')}</g></svg>`;
}
