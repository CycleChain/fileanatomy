import { by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

const MAX_LINES = 20_000;
/** Statements of the format, plus two extensions common in files: vw (skin weights) and t (OpenSubdiv tags). */
const KEYWORD = /^(?:#.*|(?:v|vt|vn|vp|vw|t|f|l|p|o|g|s|mtllib|usemtl|cstype|deg|bmat|step|curv2?|surf|parm|trim|hole|scrv|sp|end|con|mg|bevel|c_interp|d_interp|lod|usemap|maplib|shadow_obj|trace_obj|call|csh)(?:[ \t].*)?)$/;

/** Wavefront OBJ: plain text whose first lines are comments or OBJ statements, with at least one vertex. */
export function objMatch(b: Uint8Array) {
  const read = (max: number) => {
    const head = b.subarray(0, max);
    if (head.some((x) => x < 9 || (x > 13 && x < 32))) return [];
    // a backslash at the end of a statement continues it on the next line
    const lines = new TextDecoder().decode(head).replace(/^(?![ \t]*#)(.*)\\\r?\n/gm, '$1 ').split(/\r?\n/);
    if (lines.length > 1) lines.pop(); // the last line may be cut at the limit
    return lines.map((l) => l.trim()).filter(Boolean);
  };
  let used = read(4096);
  if (b.length > 4096 && used.length && used.every((l) => l.startsWith('#'))) used = read(65536);
  return used.length > 1 && used.every((l) => KEYWORD.test(l)) && used.some((l) => /^v[ \t]/.test(l));
}

const STATEMENT = (t: T): Record<string, [string, string]> => ({
  v: [t('Vertex', 'Köşe'), t('Geometric vertex: x y z and an optional w (default 1).', 'Geometrik köşe: x y z ve isteğe bağlı w (varsayılan 1).')],
  vt: [t('Texture coordinate', 'Doku koordinatı'), t('UV coordinate: u and optional v and w, usually 0 to 1.', 'UV koordinatı: u ve isteğe bağlı v ile w, genellikle 0-1 arası.')],
  vn: [t('Normal', 'Normal'), t('Vertex normal: x y z, not necessarily unit length.', 'Köşe normali: x y z, birim uzunlukta olması gerekmez.')],
  vp: [t('Parameter-space vertex', 'Parametre uzayı köşesi'), ''],
  f: [t('Face', 'Yüz'), t('Polygon as vertex/texture/normal index triples; indexes start at 1, negatives count back from the latest.', 'Köşe/doku/normal dizin üçlüleri olarak çokgen; dizinler 1’den başlar, negatifler son eklenenden geriye sayar.')],
  l: [t('Line', 'Çizgi'), ''],
  p: [t('Point', 'Nokta'), ''],
  o: [t('Object name', 'Nesne adı'), t('Starts a named object; the statements after it belong to it.', 'Adlandırılmış bir nesne başlatır; ardından gelen ifadeler ona aittir.')],
  g: [t('Group name', 'Grup adı'), ''],
  s: [t('Smoothing group', 'Yumuşatma grubu'), t('Smoothing group number, or off.', 'Yumuşatma grubu numarası ya da off.')],
  mtllib: [t('Material library', 'Malzeme kütüphanesi'), t('The .mtl file with the material definitions.', 'Malzeme tanımlarını taşıyan .mtl dosyası.')],
  usemtl: [t('Use material', 'Malzeme kullan'), t('Material for the faces that follow, from the .mtl file.', 'Ardından gelen yüzler için .mtl dosyasındaki malzeme.')],
});

/** Statements that end in a name or a command, which may hold “ #”: Blender and three.js take the rest of the line as the name. */
const NAMED = new Set(['o', 'g', 'usemtl', 'mtllib', 'usemap', 'maplib', 'shadow_obj', 'trace_obj', 'call', 'csh']);
/** The arguments of a statement without the comment that may end the line; a # inside a word, as in 1.#IND, is not a comment. */
const bare = (s: string) => {
  const i = (' ' + s).search(/\s#/);
  return i < 0 ? s : s.slice(0, i).trimEnd();
};

export function obj(b: Uint8Array, B: Builder) {
  const { t } = B;
  const S = STATEMENT(t);
  const dec = new TextDecoder();
  // no prototype: a line may start with a word such as “constructor”
  const count: Record<string, number> = Object.create(null);
  const w: Walk = { at: { v: [], vt: [], vn: [] }, first: Object.create(null), heads: [], lines: 0, lf: 0, cr: 0, capped: false, last: 0, next: 0, mtl: false, f: { n: 0, tri: 0, quad: 0, more: 0, bad: 0, fan: 0, end: 0, last: 0 } };
  B.group(t('Header', 'Başlık'));
  let p = 0;
  let prev = '';
  for (let n = 0; p < b.length; n++) {
    let e = b.indexOf(10, p);
    e = e < 0 ? b.length : e + 1;
    if (n >= MAX_LINES) {
      B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
      B.add(p, b.length - p, 'dat', t('More lines', 'Diğer satırlar'), by(b.length - p), t('Lines after the first 20 000 are not mapped one by one.', 'İlk 20 000 satırdan sonrakiler tek tek eşlenmez.'));
      w.capped = true;
      break;
    }
    const parts = [dec.decode(b.subarray(p, e))];
    // a backslash at the end of a statement continues it on the next line; a comment may end in one, e.g. a Windows path
    const comment = /^\s*#/.test(parts[0]!);
    while (!comment && e < b.length && parts.length < MAX_LINES && /\\\r?\n$/.test(parts.at(-1)!)) {
      w.lines++;
      w.lf++;
      if (b[e - 2] === 13) w.cr++;
      const q = e;
      e = b.indexOf(10, q);
      e = e < 0 ? b.length : e + 1;
      parts.push(dec.decode(b.subarray(q, e)));
    }
    const line = parts.map((x, i) => (i < parts.length - 1 ? x.replace(/\\\r?\n$/, ' ') : x)).join('').replace(/\r?\n$/, '');
    const word = /^\s*(\S+)/.exec(line)?.[1] ?? '';
    const args = line.trim().slice(word.length).trim();
    const rest = NAMED.has(word) ? args : bare(args);
    if (word === 'o' || word === 'g') B.group(`${S[word]![0]} · ${rest}`);
    if (!word) B.add(p, e - p, 'str', t('Blank line', 'Boş satır'), '');
    else if (word.startsWith('#')) B.add(p, e - p, 'str', t('Comment', 'Yorum'), line.slice(line.indexOf('#') + 1).trim());
    else {
      const [name, desc] = Object.hasOwn(S, word) ? S[word]! : [t('Statement', 'İfade'), t('A statement this site does not describe.', 'Bu sitenin açıklamadığı bir ifade.')];
      const k = (count[word] = (count[word] ?? 0) + 1);
      const num = word === 'v' || word === 'vt' || word === 'vn' || word === 'f' ? ` ${k}` : '';
      B.add(p, e - p, word === 'o' || word === 'g' ? 'hdr' : word === 'mtllib' || word === 'usemtl' ? 'str' : 'dat', name + num, rest, (k === 1 ? desc : '') + (rest === args ? '' : (k === 1 && desc ? ' ' : '') + t(`Comment on the line: ${clip(args.slice(rest.length).trim().slice(1).trim())}`, `Satırdaki yorum: ${clip(args.slice(rest.length).trim().slice(1).trim())}`)));
    }
    const kind = word.startsWith('#') ? '#' : word;
    see(w, p, e, kind, kind === '#' ? line.slice(line.indexOf('#') + 1).trim() : rest, kind === prev);
    prev = kind;
    w.lines++;
    w.last = p;
    if (b[e - 1] === 10) (w.lf++, b[e - 2] === 13 && e - 2 >= p && w.cr++);
    p = e;
  }
  w.next = p;
  tour(b, B, w, count);
}

interface First { o: number; e: number; end: number; n: number; rest: string; nv: number; nvt: number; nvn: number; mtl: boolean }
interface Walk {
  /** Line spans of every v, vt and vn, so a face index finds its line. */
  at: Record<'v' | 'vt' | 'vn', [number, number][]>;
  /** The first line of each statement, and the run of same statements it opens. */
  first: Record<string, First>;
  /** The first line whose run of same statements is still going. */
  open?: First;
  /** o and g lines after the first, with the vertex count before each. */
  heads: [number, number, string, string, number][];
  lines: number;
  capped: boolean;
  last: number;
  next: number;
  mtl: boolean;
  /** Line breaks read, and how many of them are CR LF. */
  lf: number;
  cr: number;
  f: { n: number; tri: number; quad: number; more: number; bad: number; fan: number; end: number; last: number; o?: number };
}

/** Records one line for the tour: first of its kind, run lengths, line spans, face shapes. */
function see(w: Walk, o: number, e: number, kind: string, rest: string, same: boolean) {
  const f = w.first[kind];
  if (w.open && !(same && w.open === f)) w.open = undefined;
  if (kind === 'v' || kind === 'vt' || kind === 'vn') w.at[kind].push([o, e]);
  if (!f) w.open = w.first[kind] = { o, e, end: e, n: 1, rest, nv: w.at.v.length, nvt: w.at.vt.length, nvn: w.at.vn.length, mtl: w.mtl };
  else if (w.open === f) (f.end = e), f.n++;
  if ((kind === 'o' || kind === 'g') && f && w.heads.length < 8) w.heads.push([o, e, kind, rest, w.at.v.length]);
  if (kind === 'mtllib') w.mtl = true;
  if (kind === 'f') {
    const k = rest ? rest.split(/\s+/).length : 0;
    w.f.n++;
    w.f.o ??= o;
    w.f.end = e;
    w.f.last = o;
    if (k < 3) w.f.bad++;
    else (w.f.fan += k - 2), k === 3 ? w.f.tri++ : k === 4 ? w.f.quad++ : w.f.more++;
  }
}

const clip = (v: string) => (v.length > 60 ? v.slice(0, 60) + '…' : v);

/** The read-order tour: a reader's single pass, line by line, from the comments through the vertex lists and the first face to the last line. */
function tour(b: Uint8Array, B: Builder, w: Walk, count: Record<string, number>) {
  const { t } = B;
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const pl = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
  const dec = new TextDecoder();
  const steps: [number, number, number, () => string][] = [];
  const F = w.first;
  const KIND = { v: ['vertex', 'vertices', 'köşe'], vt: ['UV', 'UVs', 'doku koordinatı'], vn: ['normal', 'normals', 'normal'] } as const;
  /** Steps sort by `key`, the offset of the line the reader is on, so the tour follows the single pass even when a step looks back. */
  let key = 0;
  const add = (o: number, n: number, say: () => string, k = key) => steps.push([k, o, n, say]);

  const c = F['#'];
  key = c?.o ?? 0;
  if (c) add(c.o, c.end - c.o, () => (c.n === 1 ? t(`Skip the comment at ${hx(c.o)}`, `${hx(c.o)} konumundaki yorumu atla`) : t(`Skip the ${num(c.n)} comment lines from ${hx(c.o)}`, `${hx(c.o)} konumundan başlayan ${num(c.n)} yorum satırını atla`))
    + t(': a reader ignores a line that starts with #. ', ': okuyucu # ile başlayan satırı yok sayar. ') + (c.n === 1 ? (c.rest ? t(`It says “${clip(c.rest)}”.`, `Yorum: “${clip(c.rest)}”.`) : t('It is empty.', 'Yorum boş.'))
      : c.rest ? t(`The first says “${clip(c.rest)}”.`, `İlki: “${clip(c.rest)}”.`) : t('The first is empty.', 'İlki boş.')));
  const m = F.mtllib;
  key = m?.o ?? 0;
  // counted by extension, since one name may hold spaces
  if (m) add(m.o, m.e - m.o, () => (m.rest.match(/\.mtl(?=\s|$)/gi)?.length ?? 0) > 1
    ? t(`Note the material libraries “${clip(m.rest)}”: separate .mtl files that hold the materials, searched in this order; they are not inside this file.`, `Malzeme kütüphanelerini not et: “${clip(m.rest)}”, malzemeleri taşıyan ve bu sırayla aranan ayrı .mtl dosyaları; bu dosyanın içinde değiller.`)
    : m.rest ? t(`Note the material library “${clip(m.rest)}”: a separate .mtl file that holds the materials; it is not inside this file.`, `Malzeme kütüphanesini not et: “${clip(m.rest)}”, malzemeleri taşıyan ayrı bir .mtl dosyası; bu dosyanın içinde değil.`)
    : t(`The mtllib line at ${hx(m.o)} names no file.`, `${hx(m.o)} konumundaki mtllib satırı bir dosya adı vermiyor.`));
  const head = (o: number, e: number, kind: string, name: string, nv: number, later: boolean) => add(o, e - o, () => (kind === 'o'
    ? t(`Start ${name ? `object “${clip(name)}”` : 'an unnamed object'} at ${hx(o)}: the statements after it belong to it.`, `${hx(o)} konumunda ${name ? `“${clip(name)}” nesnesini` : 'adsız bir nesne'} başlat: ardından gelen ifadeler ona aittir.`)
    : /\s/.test(name) ? t(`Start groups ${clip(name.split(/\s+/).map((g) => `“${g}”`).join(', '))} at ${hx(o)}: the faces after it belong to all of them.`, `${hx(o)} konumunda ${clip(name.split(/\s+/).map((g) => `“${g}”`).join(', '))} gruplarını başlat: ardından gelen yüzler hepsine aittir.`)
    : t(`Start ${name ? `group “${clip(name)}”` : 'an unnamed group'} at ${hx(o)}: the faces after it belong to it.`, `${hx(o)} konumunda ${name ? `“${clip(name)}” grubunu` : 'adsız bir grup'} başlat: ardından gelen yüzler ona aittir.`))
    + (later && nv ? t(` Vertex numbers do not restart: ${pl(nv, 'vertex comes', 'vertices come')} before it, so the next one is number ${num(nv + 1)}.`, ` Köşe numaraları yeniden başlamaz: önünde ${num(nv)} köşe var, sıradaki köşe ${num(nv + 1)} numaralı olur.`) : ''), o);
  for (const k of ['o', 'g']) if (F[k]) head(F[k]!.o, F[k]!.e, k, F[k]!.rest, 0, false);
  for (const [o, e, k, name, nv] of w.heads) head(o, e, k, name, nv, true);

  for (const k of ['v', 'vt', 'vn'] as const) {
    const f = F[k];
    if (!f) continue;
    const [one, many, tr] = KIND[k];
    const x = f.rest ? f.rest.split(/\s+/) : [];
    const need = k === 'vt' ? 1 : 3;
    key = f.o;
    add(f.o, f.e - f.o, () => x.length < need
      ? t(`${one[0]!.toUpperCase() + one.slice(1)} 1 at ${hx(f.o)} has ${x.length ? `only ${num(x.length)} number${x.length === 1 ? '' : 's'}` : 'no numbers'}: the format requires ${k === 'vt' ? 'at least u' : 'x, y and z'}.`,
        `${hx(f.o)} konumundaki 1. ${tr} satırında ${x.length ? `yalnızca ${num(x.length)} sayı var` : 'hiç sayı yok'}: biçim ${k === 'vt' ? 'en az u' : 'x, y ve z'} ister.`)
      : k === 'vt'
        ? t(`Read UV 1 at ${hx(f.o)}: u ${x[0]}`, `${hx(f.o)} konumundaki 1. doku koordinatını oku: u ${x[0]}`) + (x[1] ? `, v ${x[1]}` : '') + (x[2] ? `, w ${x[2]}` : '') + '.'
        : t(`Read ${one} 1 at ${hx(f.o)}: x ${x[0]}, y ${x[1]}, z ${x[2]}`, `${hx(f.o)} konumundaki 1. ${tr} satırını oku: x ${x[0]}, y ${x[1]}, z ${x[2]}`)
          + (k === 'vn' ? '' : x.length > 4 ? t(`, then ${pl(x.length - 3, 'more number', 'more numbers')}: the format defines only an optional w after z`, `, ardından ${num(x.length - 3)} sayı daha var: biçim z’den sonra yalnızca isteğe bağlı w tanımlar`)
            : x[3] ? `, w ${x[3]}` : t('; there is no w, so w is 1', '; w yok, bu yüzden w 1 olur'))
          + (k === 'vn' && x.length > 3 ? t(`, then ${pl(x.length - 3, 'more number', 'more numbers')} the format does not define`, `, ardından biçimin tanımlamadığı ${num(x.length - 3)} sayı daha var`) : '') + '.');
    const all = count[k] ?? 0;
    if (f.n > 1) add(f.o, f.end - f.o, () => t(`Read the ${num(f.n)} ${k} lines from ${hx(f.o)}: they are ${many} 1 to ${num(f.n)}, numbered in the order they appear.`, `${hx(f.o)} konumundan başlayan ${num(f.n)} ${k} satırını oku: görünme sırasıyla 1 ile ${num(f.n)} arasında numaralanırlar.`)
      + (all === f.n && !w.capped ? t(` These are all the ${many} in the file.`, ` Dosyadaki ${tr} satırlarının hepsi bunlar.`) : w.capped ? t(` The lines read hold ${num(all)}.`, ` Okunan satırlarda ${num(all)} tane var.`) : t(` The file has ${num(all)} in all.`, ` Dosyada toplam ${num(all)} tane var.`)));
  }
  const s = F.s;
  key = s?.o ?? 0;
  if (s) add(s.o, s.e - s.o, () => (!s.rest ? t(`The s line at ${hx(s.o)} gives no smoothing group.`, `${hx(s.o)} konumundaki s satırı bir yumuşatma grubu vermiyor.`)
    : s.rest === 'off' || s.rest === '0' ? t(`Smoothing off at ${hx(s.o)} (s ${s.rest}): the faces that follow belong to no smoothing group.`, `${hx(s.o)} konumunda yumuşatma kapalı (s ${s.rest}): ardından gelen yüzler hiçbir yumuşatma grubunda değil.`)
      : t(`Smoothing group ${clip(s.rest)} at ${hx(s.o)}: shading is smoothed across the edges the faces that follow share within this group.`, `${hx(s.o)} konumunda ${clip(s.rest)} numaralı yumuşatma grubu: ardından gelen yüzlerin bu grupta paylaştığı kenarlarda gölge yumuşatılır.`)));
  const u = F.usemtl;
  key = u?.o ?? 0;
  if (u) add(u.o, u.e - u.o, () => (u.rest ? t(`Use material “${clip(u.rest)}” for the faces that follow`, `Ardından gelen yüzler için “${clip(u.rest)}” malzemesini kullan`) : t(`The usemtl line at ${hx(u.o)} names no material`, `${hx(u.o)} konumundaki usemtl satırı bir malzeme adı vermiyor`))
    + (u.mtl ? t(': a reader looks its definition up in the .mtl library.', ': okuyucu tanımını .mtl kütüphanesinde arar.') : t(': no mtllib comes before it, so there is no library to look it up in.', ': ondan önce mtllib yok, bakılacak bir kütüphane de yok.')));

  const f = F.f;
  if (f) {
    key = f.o;
    const x = f.rest ? f.rest.split(/\s+/) : [];
    const k = x.length;
    const vs = x.map((c) => c.split('/')[0]);
    const fan = Array.from({ length: Math.min(k - 2, 3) }, (_, i) => `(${vs[0]} ${vs[i + 1]} ${vs[i + 2]})`).join(', ') + (k > 5 ? ', …' : '');
    add(f.o, f.e - f.o, () => (k < 3 ? t(`Face 1 at ${hx(f.o)} has ${num(k)} corner${k === 1 ? '' : 's'}: a face needs at least 3.`, `${hx(f.o)} konumundaki 1. yüzün ${num(k)} köşesi var: bir yüz en az 3 köşe ister.`)
      : t(`Read face 1 at ${hx(f.o)}: ${num(k)} corners`, `${hx(f.o)} konumundaki 1. yüzü oku: ${num(k)} köşe`) + (k === 3 ? t(', a triangle.', ', yani bir üçgen.')
        : t(`, a polygon. Split as a fan from the first corner, a common way to triangulate, it makes ${num(k - 2)} triangles: ${fan}.`, `, yani bir çokgen. Yaygın bir üçgenleme yolu olan ilk köşeden yelpaze bölmeyle ${num(k - 2)} üçgen çıkar: ${fan}.`)))
      + (f.rest.includes('/') ? t(' Each corner is vertex/UV/normal, counted from 1.', ' Her köşe köşe/doku/normal üçlüsüdür, dizinler 1’den başlar.') : ''));
    /** A face index: 1-based, or negative to count back from the latest of `n` read so far. */
    const res = (s: string, n: number) => {
      const i = /^[-+]?\d+$/.test(s) ? Number(s) : 0;
      return { i: i < 0 ? n + 1 + i : i, neg: i < 0, ok: i !== 0 && (i < 0 ? n + 1 + i : i) >= 1 && (i < 0 ? n + 1 + i : i) <= n };
    };
    for (const [j, c] of x.slice(0, 4).entries()) {
      const [pv = '', pt, pn] = c.split('/');
      const v = res(pv, f.nv);
      const at = v.ok ? w.at.v[v.i - 1]! : ([f.o, f.e] as const);
      const xyz = v.ok ? clip(bare(dec.decode(b.subarray(at[0], Math.min(at[1], at[0] + 200))).trim().replace(/^v\s+/, ''))) : '';
      const sub = (p: string | undefined, n: number, en: string, tr: string) => {
        if (!p) return '';
        const r = res(p, n);
        return !r.ok ? t(`, ${en} ${p} names none of the ${pl(n, en, en + 's')} read so far`, `, ${tr} ${p} şimdiye dek okunan ${num(n)} taneden hiçbirini göstermiyor`)
          : r.neg ? t(`, ${en} ${p} = ${num(r.i)}`, `, ${tr} ${p} = ${num(r.i)}`) : t(`, ${en} ${num(r.i)}`, `, ${tr} ${num(r.i)}`);
      };
      add(at[0], at[1] - at[0], () => t(`Corner ${j + 1}, “${clip(c)}”: `, `Yüzün ${j + 1}. köşesi, “${clip(c)}”: `)
        + (!/^[-+]?\d+$/.test(pv) || pv === '0' || /^-0+$/.test(pv) ? t(`“${clip(pv)}” is not a vertex index`, `“${clip(pv)}” bir köşe dizini değil`)
          : !v.ok ? t(`vertex ${pv} names none of the ${pl(f.nv, 'vertex', 'vertices')} read so far`, `${pv} dizini şimdiye dek okunan ${num(f.nv)} köşeden hiçbirini göstermiyor`)
            : (v.neg ? t(`vertex ${pv} counts back from the ${num(f.nv)} read so far: ${num(f.nv)} + 1 − ${pv.slice(1)} = ${num(v.i)}, the line at ${hx(at[0])}`, `${pv} dizini okunan ${num(f.nv)} köşeden geriye sayar: ${num(f.nv)} + 1 − ${pv.slice(1)} = ${num(v.i)}, ${hx(at[0])} konumundaki satır`)
              : t(`vertex ${num(v.i)} is the line at ${hx(at[0])}`, `${num(v.i)} numaralı köşe ${hx(at[0])} konumundaki satır`)) + (xyz ? `: ${xyz}` : ''))
        + sub(pt, f.nvt, 'UV', 'doku') + sub(pn, f.nvn, 'normal', 'normal') + '.');
    }
  }
  const fs = w.f;
  key = Infinity;
  if (fs.n > 1) add(fs.o!, fs.end - fs.o!, () => (w.capped ? t(`Read the other faces the same way, up to the last one in the lines read, at ${hx(fs.last)}: ${num(fs.n)} faces there (`, `Diğer yüzleri de aynı şekilde okunan satırlardaki sonuncusuna, ${hx(fs.last)} konumuna kadar oku: orada ${num(fs.n)} yüz var (`)
    : t(`Read the other faces the same way, up to the last one at ${hx(fs.last)}: ${num(fs.n)} faces in all (`, `Diğer yüzleri de aynı şekilde ${hx(fs.last)} konumundaki sonuncusuna kadar oku: toplam ${num(fs.n)} yüz (`))
    + ([[fs.tri, 'triangle', 'triangles', `${num(fs.tri)} üçgen`], [fs.quad, 'quad', 'quads', `${num(fs.quad)} dörtgen`], [fs.more, 'with more corners', 'with more corners', `4’ten çok köşeli ${num(fs.more)} yüz`], [fs.bad, 'with fewer than 3 corners', 'with fewer than 3 corners', `köşesi 3’ten az ${num(fs.bad)} yüz`]] as const)
      .filter(([n]) => n).map(([n, one, many, tr]) => t(pl(n, one, many), tr)).join(', ') + ')'
    + (fs.quad + fs.more ? t(`. As fans they make ${num(fs.fan)} triangles.`, `. Yelpaze bölmeyle ${num(fs.fan)} üçgen çıkar.`) : '.'));

  const counts = () => t(`${pl(count.v ?? 0, 'vertex', 'vertices')}, ${pl(count.vt ?? 0, 'UV', 'UVs')}, ${pl(count.vn ?? 0, 'normal', 'normals')} and ${pl(count.f ?? 0, 'face', 'faces')}`, `${num(count.v ?? 0)} köşe, ${num(count.vt ?? 0)} doku koordinatı, ${num(count.vn ?? 0)} normal ve ${num(count.f ?? 0)} yüz`);
  if (w.capped) add(w.next, len - w.next, () => t(`This page reads only the first ${num(w.lines)} lines: the ${size(t, len - w.next)} from ${hx(w.next)} are not counted, so the ${counts()} cover only those lines.`,
    `Bu sayfa yalnızca ilk ${num(w.lines)} satırı okur: ${hx(w.next)} konumundan başlayan ${size(t, len - w.next)} sayılmaz; ${counts()} sayısı yalnızca o satırlara aittir.`));
  else if (len) add(w.last, len - w.last, () => t(`The last line at ${hx(w.last)} ends the file after ${pl(w.lines, 'line', 'lines')}: ${counts()}.`, `${hx(w.last)} konumundaki son satır dosyayı ${num(w.lines)} satırda bitirir: ${counts()}.`)
    + (b[len - 1] !== 10 ? t(' It has no line break at the end.', ' Sonunda satır sonu yok.') : '')
    + (!w.lf ? '' : w.cr === w.lf ? t(' Lines end with CR LF.', ' Satırlar CR LF ile biter.') : !w.cr ? t(' Lines end with LF.', ' Satırlar LF ile biter.')
      : t(` Line endings are mixed: ${num(w.cr)} of the ${num(w.lf)} line breaks are CR LF, the rest LF.`, ` Satır sonları karışık: ${num(w.lf)} satır sonunun ${num(w.cr)} tanesi CR LF, kalanı LF.`)));
  steps.sort((x, y) => x[0] - y[0]);
  for (const [, o, n, say] of steps) B.step(o, n, say());
}
