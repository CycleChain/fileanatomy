import { by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

/** Tokens past this are left as one trailing field; a 20 000-element drawing still opens quickly. */
const MAX_TOKENS = 20_000;
/** Text decoded for a value; the builder keeps 160 characters. */
const PEEK = 400;
/** How far the matcher looks for the root element past prolog, comments and a doctype. */
const SNIFF = 4096;

// no part can run past its own end marker: with a lazy [\s\S]*? every split of n comments is tried, 2^n steps
const PROLOG = /^(?:\xef\xbb\xbf)?(?:\s|<\?(?:(?!\?>)[\s\S])*\?>|<!--(?:(?!-->)[\s\S])*-->|<!DOCTYPE[^>[]*(?:\[(?:(?!\]\s*>)[\s\S])*\]\s*)?>)*<svg[\s>/]/;

/** One attribute: name and quoted value. A name is taken whole from its first character, so long data without quotes costs one pass, not one per character. */
const ATTR = /(?<![^\s=/<>"'?])(?=([^\s=/<>"'?]+))\1\s*=\s*("[^"]*"|'[^']*')/g;

const latin1 = (b: Uint8Array, n = b.length) => {
  let s = '';
  for (let i = 0; i < Math.min(n, b.length); i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(n, b.length, i + 8192)));
  return s;
};

/** SVG is XML text: an optional prolog, then an <svg> root element. */
export const svgMatch = (b: Uint8Array) => PROLOG.test(latin1(b, SNIFF));

const rootAttr = (t: T): Record<string, string> => ({
  xmlns: t('Namespace of SVG elements; required for a standalone SVG file.', 'SVG öğelerinin ad alanı; tek başına bir SVG dosyasında zorunludur.'),
  'xmlns:xlink': t('Namespace of the older xlink:href attribute.', 'Eski xlink:href özniteliğinin ad alanı.'),
  width: t('Intrinsic width; without a unit it is in CSS pixels.', 'Doğal genişlik; birim yoksa CSS pikselidir.'),
  height: t('Intrinsic height; without a unit it is in CSS pixels.', 'Doğal yükseklik; birim yoksa CSS pikselidir.'),
  viewBox: t('min-x, min-y, width and height of the user coordinate system that is scaled into the viewport.', 'Görüntü alanına ölçeklenen kullanıcı koordinat sisteminin min-x, min-y, genişlik ve yüksekliği.'),
  preserveAspectRatio: t('How the viewBox is fitted when its aspect ratio differs from the viewport.', 'En boy oranı görüntü alanından farklıysa viewBox’ın nasıl sığdırılacağı.'),
  version: t('SVG version; ignored by browsers, which follow SVG 2.', 'SVG sürümü; SVG 2’yi izleyen tarayıcılar bunu yok sayar.'),
});

const elementDesc = (t: T): Record<string, string> => ({
  defs: t('Definitions used by reference (gradients, patterns, symbols); not drawn by themselves.', 'Başvuruyla kullanılan tanımlar (gradyanlar, desenler, semboller); kendi başlarına çizilmez.'),
  g: t('Group: shares transforms and styles with its children.', 'Grup: dönüşümleri ve stilleri alt öğeleriyle paylaşır.'),
  title: t('Accessible name of the drawing or element.', 'Çizimin ya da öğenin erişilebilir adı.'),
  desc: t('Longer accessible description.', 'Daha uzun erişilebilir açıklama.'),
  path: t('Path drawn from the commands in its d attribute.', 'd özniteliğindeki komutlarla çizilen yol.'),
  rect: t('Rectangle.', 'Dikdörtgen.'),
  circle: t('Circle.', 'Daire.'),
  ellipse: t('Ellipse.', 'Elips.'),
  line: t('Straight line.', 'Düz çizgi.'),
  polyline: t('Open shape made of straight segments.', 'Düz parçalardan oluşan açık şekil.'),
  polygon: t('Closed shape made of straight segments.', 'Düz parçalardan oluşan kapalı şekil.'),
  text: t('Text drawn with the current font.', 'Geçerli yazı tipiyle çizilen metin.'),
  use: t('Draws a copy of another element by reference.', 'Başka bir öğenin kopyasını başvuruyla çizer.'),
  linearGradient: t('Gradient along a line, referenced as a fill or stroke.', 'Bir çizgi boyunca gradyan; dolgu ya da kontur olarak başvurulur.'),
  radialGradient: t('Gradient around a centre, referenced as a fill or stroke.', 'Bir merkez etrafında gradyan; dolgu ya da kontur olarak başvurulur.'),
  stop: t('A colour stop of a gradient.', 'Bir gradyanın renk durağı.'),
  style: t('CSS for the drawing.', 'Çizim için CSS.'),
  script: t('Script; runs only when the SVG is opened as a document, not through <img>.', 'Betik; SVG <img> ile değil, belge olarak açıldığında çalışır.'),
  image: t('Embedded or linked raster image.', 'Gömülü ya da bağlantılı raster görsel.'),
  symbol: t('Template drawn only through <use>.', 'Yalnızca <use> ile çizilen şablon.'),
  clipPath: t('Clipping outline referenced by clip-path.', 'clip-path ile başvurulan kırpma çizgisi.'),
  mask: t('Luminance or alpha mask referenced by mask.', 'mask ile başvurulan parlaklık ya da alfa maskesi.'),
  filter: t('Filter effects referenced by filter.', 'filter ile başvurulan filtre efektleri.'),
  metadata: t('Machine-readable metadata, often RDF from editors.', 'Makinece okunabilir meta veri; genellikle düzenleyicilerin yazdığı RDF.'),
});

export function svg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const s = latin1(b);
  const dec = new TextDecoder();
  const utf = (o: number, n: number) => dec.decode(b.subarray(o, o + Math.min(n, PEEK)));
  const RA = rootAttr(t);
  const ED = elementDesc(t);
  let p = 0;

  B.group(t('Prolog', 'Giriş'));
  if (s.startsWith('\xef\xbb\xbf')) p = B.add(0, 3, 'sig', t('Byte order mark', 'Bayt sırası işareti'), 'EF BB BF', t('UTF-8 byte order mark; optional, and the text is UTF-8 either way.', 'UTF-8 bayt sırası işareti; isteğe bağlıdır, metin her durumda UTF-8’dir.'));

  let depth = 0;
  let rootSeen = false;
  const w: Walk = { bom: p, notes: [], els: [], ids: new Map(), last: 0, open: [] };
  const stack = w.open;
  let extra = false;
  /** Marks the first field after the closed root that is not whitespace, a comment or a processing instruction: a fatal XML error. */
  const after = (closed: boolean) => {
    if (closed && !extra) B.bad();
    extra ||= closed;
  };
  for (let k = 0; k < MAX_TOKENS && p < s.length; k++) {
    w.last = p;
    const closed = rootSeen && !stack.length;
    if (s[p] !== '<') {
      // text between tags
      let e = s.indexOf('<', p);
      if (e < 0) e = s.length;
      const blank = !/\S/.test(s.slice(p, e));
      const cap = stack.at(-1)?.leaf;
      if (!blank && cap && !cap.text && TEXT.has(cap.local)) cap.text = utf(p, e - p).trim();
      if (blank) B.add(p, e - p, 'dat', t('Whitespace', 'Boşluk'), by(e - p), t('Line breaks and indentation between tags; kept by XML but not drawn.', 'Etiketler arasındaki satır sonları ve girinti; XML saklar ama çizilmez.'));
      else B.add(p, e - p, 'str', t('Text', 'Metin'), utf(p, e - p).trim(), t('Character data inside the enclosing element.', 'Kapsayan öğenin içindeki karakter verisi.'));
      after(closed && !blank);
      p = e;
      continue;
    }
    if (s.startsWith('<!--', p)) {
      const e = end(s, p, '-->');
      if (!rootSeen) w.notes.push([p, e]);
      B.add(p, e - p, 'str', t('Comment', 'Yorum'), utf(p + 4, e - p - 7).trim(), t('XML comment; ignored when the drawing is rendered.', 'XML yorumu; çizim oluşturulurken yok sayılır.'));
      if (!s.startsWith('-->', e - 3)) B.short(b.length);
      p = e;
      continue;
    }
    if (s.startsWith('<?', p)) {
      const e = end(s, p, '?>');
      const decl = s.startsWith('<?xml', p) && /\s/.test(s[p + 5] ?? '');
      if (decl && !w.decl && !rootSeen) w.decl = [p, e];
      else if (!rootSeen) w.notes.push([p, e]);
      B.add(p, e - p, 'hdr', decl ? t('XML declaration', 'XML bildirimi') : t('Processing instruction', 'İşleme talimatı'), utf(p, e - p),
        decl ? t('XML version and, optionally, the text encoding and standalone flag. It may only appear at the very start.', 'XML sürümü ve isteğe bağlı olarak metin kodlaması ile standalone bayrağı. Yalnızca en başta bulunabilir.') : t('Instruction for an application, such as a linked stylesheet.', 'Bir uygulama için talimat, örneğin bağlı bir stil sayfası.'));
      p = e;
      continue;
    }
    if (s.startsWith('<!DOCTYPE', p)) {
      const sub = s.indexOf('[', p);
      const gt = s.indexOf('>', p);
      // a bracket inside an entity value does not close the subset
      const close = /\]\s*>/g;
      close.lastIndex = sub;
      const e = sub >= 0 && (gt < 0 || sub < gt) ? (close.test(s) ? close.lastIndex : s.length) : end(s, p, '>');
      if (!rootSeen) w.doc ??= [p, e];
      B.add(p, e - p, 'hdr', t('Document type', 'Belge türü'), utf(p, e - p), t('The DOCTYPE; in SVG 1.1 files it usually points at the SVG 1.1 DTD. SVG 2 has no DTD. A DOCTYPE can also declare entities.', 'DOCTYPE; SVG 1.1 dosyalarında genellikle SVG 1.1 DTD’sine işaret eder. SVG 2’nin DTD’si yoktur. DOCTYPE varlık (entity) da tanımlayabilir.'));
      p = e;
      continue;
    }
    if (s.startsWith('<![CDATA[', p)) {
      const e = end(s, p, ']]>');
      B.add(p, e - p, 'str', 'CDATA', utf(p + 9, e - p - 12), t('Character data taken literally, often used around CSS or script.', 'Olduğu gibi alınan karakter verisi; genellikle CSS ya da betiğin çevresinde kullanılır.'));
      after(closed);
      p = e;
      continue;
    }
    if (s[p + 1] === '/') {
      const e = end(s, p, '>');
      const whole = s[e - 1] === '>';
      const name = s.slice(p + 2, whole ? e - 1 : e).trim();
      if (!whole) B.short(b.length);
      depth = Math.max(0, depth - 1);
      const top = stack.pop();
      if (top) top.el.end = p;
      // a complete end tag that names another element than the open one is a fatal XML error
      const bad = !!top && !w.bad && whole && name !== top.el.name;
      if (bad) w.bad = { o: p, e, open: top.el };
      if (top && top.el === w.root && whole && !w.bad && !w.close) w.close = [p, e];
      if (name.replace(/^.*:/, '') === 'svg' && depth === 0) B.group(t('End of document', 'Belge sonu'));
      B.add(p, e - p, 'hdr', t('End tag', 'Kapanış etiketi'), `</${name}${whole ? '>' : ''}`, name === 'svg' && depth === 0 ? t('Closes the root element; nothing but comments and whitespace may follow.', 'Kök öğeyi kapatır; ardından yalnızca yorum ve boşluk gelebilir.') : '');
      if (bad) B.bad();
      after(closed);
      p = e;
      continue;
    }
    // a start tag: quoted attribute values may contain '>'
    const e = tagEnd(s, p);
    const tag = s.slice(p + 1, e - 1);
    const name = /^[^\s/>]+/.exec(tag)?.[0] ?? '';
    const empty = tag.endsWith('/');
    const local = name.replace(/^.*:/, '');
    const el: El = { o: p, e, name, local, n: 0, end: -1, text: '', ids: [] };
    const id = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
    if (id && !w.ids.has(id[1] ?? id[2]!)) w.ids.set(id[1] ?? id[2]!, el);
    const host = stack.at(-1);
    let leaf: El | null = null;
    if (!rootSeen && local === 'svg') w.root = el;
    else if (host && !host.leaf) {
      w.els.push(el);
      if (!GROUPS.has(local)) leaf = el;
    } else if (host?.leaf) {
      leaf = host.leaf;
      leaf.n++;
      if (id && leaf.ids.length < 5) leaf.ids.push(id[1] ?? id[2]!);
    }
    if (!empty) stack.push({ el, leaf });
    if (!rootSeen && local === 'svg') {
      rootSeen = true;
      B.group(t('Root <svg> element', 'Kök <svg> öğesi'));
      B.add(p, 1 + name.length, 'sig', t('Root element', 'Kök öğe'), '<' + name, t('Every SVG document has an <svg> root element in the SVG namespace.', 'Her SVG belgesinin SVG ad alanında bir <svg> kök öğesi vardır.'));
      let q = p + 1 + name.length;
      for (const a of tag.slice(name.length).matchAll(ATTR)) {
        const ao = p + 1 + name.length + a.index!;
        if (ao > q) B.add(q, ao - q, 'dat', t('Whitespace', 'Boşluk'), by(ao - q));
        const n = a[0].length;
        B.add(ao, n, a[1] === 'viewBox' || a[1] === 'width' || a[1] === 'height' ? 'len' : 'hdr', a[1]!, utf(ao + a[1]!.length, n - a[1]!.length).replace(/^\s*=\s*/, '').slice(1, -1), RA[a[1]!] ?? '');
        q = ao + n;
      }
      if (q < e) B.add(q, e - q, 'hdr', t('Tag end', 'Etiket sonu'), empty ? '/>' : '>');
    } else {
      if (depth === 1 && rootSeen) B.group(`<${name}>`);
      const attrs = [...tag.slice(name.length).matchAll(ATTR)].map((a) => a[1]).join(' ');
      B.add(p, e - p, 'hdr', `<${name}>`, utf(p, e - p).replace(/\s+/g, ' '), (ED[local] ?? '') + (attrs ? (ED[local] ? ' ' : '') + t(`Attributes: ${attrs}.`, `Öznitelikler: ${attrs}.`) : ''));
    }
    after(closed);
    if (!empty) depth++;
    p = e;
  }
  // the text ran out before the root element closed (or before it began): a cut file
  if (p >= b.length && (!rootSeen || depth > 0)) B.short(b.length);
  if (p < b.length) B.add(p, b.length - p, 'dat', t('Rest of the document', 'Belgenin geri kalanı'), by(b.length - p), t(`Only the first ${MAX_TOKENS} tokens are mapped.`, `Yalnızca ilk ${MAX_TOKENS} parça gösterilir.`));
  if (p < b.length) {
    w.cut = p;
    B.partial(t(`Only the first ${MAX_TOKENS.toLocaleString('en')} tokens are mapped; the rest of the document was not read.`, `Yalnızca ilk ${MAX_TOKENS.toLocaleString('tr')} parça eşlendi; belgenin kalanı okunmadı.`));
  }
  tour(b, s, B, w);
}

/** Offset just past `close`, or the end of the text when it is missing (a truncated file). */
function end(s: string, p: number, close: string) {
  const i = s.indexOf(close, p + 2);
  return i < 0 ? s.length : i + close.length;
}

/** Offset just past the '>' of a start tag, skipping '>' inside quoted attribute values. */
function tagEnd(s: string, p: number) {
  let q: string | null = null;
  for (let i = p + 1; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '>') return i + 1;
    else if (c === '<') return i; // a broken tag: stop before the next one
  }
  return s.length;
}

/** An element as the walk met it: its start tag [o, e), and for a stepped element what it holds. */
interface El { o: number; e: number; name: string; local: string; n: number; end: number; text: string; ids: string[] }
/** What the token walk saw, for the read-order tour. */
interface Walk {
  bom: number;
  decl?: number[];
  doc?: number[];
  /** Comments and processing instructions before the root. */
  notes: number[][];
  root?: El;
  /** Elements whose ancestors below the root are all groups: each gets a step. */
  els: El[];
  ids: Map<string, El>;
  /** Elements still open, each with the stepped element it belongs to. */
  open: { el: El; leaf: El | null }[];
  close?: number[];
  /** The first end tag that does not match the element it closes. */
  bad?: { o: number; e: number; open: El };
  /** Start of the last token. */
  last: number;
  /** Where the token limit stopped the walk. */
  cut?: number;
}

const SVGNS = 'http://www.w3.org/2000/svg';
/** Containers whose children are drawn as if they sat in the parent. */
const GROUPS = new Set(['g', 'a', 'switch', 'svg']);
/** Elements whose first text the tour quotes. */
const TEXT = new Set(['title', 'desc', 'text']);
const STORED = new Set(['defs', 'symbol', 'clipPath', 'mask', 'pattern', 'marker', 'linearGradient', 'radialGradient', 'filter']);
const GEOM: Record<string, string[]> = {
  rect: ['x', 'y', 'width', 'height'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], line: ['x1', 'y1', 'x2', 'y2'],
  text: ['x', 'y'], image: ['x', 'y', 'width', 'height'], use: ['x', 'y', 'width', 'height'], path: [], polyline: [], polygon: [],
};
/** Built once: a formatter costs far more to make than to use. */
const FMT = {
  en: new Intl.NumberFormat('en'), tr: new Intl.NumberFormat('tr'),
  enDim: new Intl.NumberFormat('en', { maximumSignificantDigits: 6 }), trDim: new Intl.NumberFormat('tr', { maximumSignificantDigits: 6 }),
};
/** Element steps before the tour sums up the rest. */
const TOUR_ELS = 24;
const NUM = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

/** Attributes of the tag at [o, e): the span of `name="value"` and of the value inside its quotes. */
function attrs(s: string, o: number, e: number) {
  const m = new Map<string, { o: number; n: number; vo: number; vn: number }>();
  // a name starts only after a char that cannot be part of one and is taken whole, so a long run costs one pass
  for (const a of s.slice(o, e).matchAll(ATTR)) {
    const ao = o + a.index!;
    if (!m.has(a[1]!)) m.set(a[1]!, { o: ao, n: a[0].length, vo: ao + a[0].length - a[2]!.length + 1, vn: a[2]!.length - 2 });
  }
  return m;
}

/** The read-order tour: an XML parser's pass from the prolog through the root, each drawn or stored element, to </svg>. */
function tour(b: Uint8Array, s: string, B: Builder, w: Walk) {
  const { t } = B;
  const len = b.length;
  const dec = new TextDecoder();
  const num = (x: number) => t(FMT.en.format(x), FMT.tr.format(x));
  const clip = (v: string) => (v.length > 60 ? v.slice(0, 60) + '…' : v);
  const val = (a?: { vo: number; vn: number }) => (a ? clip(dec.decode(b.subarray(a.vo, a.vo + Math.min(a.vn, 200))).trim() + (a.vn > 200 ? '…' : '')) : '');
  /** A measurement: 6 significant digits, so a tiny scale is not shown as 0. */
  const dim = (x: number) => t(FMT.enDim.format(x), FMT.trDim.format(x));
  const pl = (n: number, en: string, tr: string) => t(`${num(n)} ${en}${n === 1 ? '' : 's'}`, `${num(n)} ${tr}`);
  /** Text the walk kept as one char per byte, decoded as UTF-8. */
  const u8 = (x: string) => dec.decode(Uint8Array.from(x.slice(0, 200), (c) => c.charCodeAt(0)));

  if (w.bom) B.step(0, 3, t('Skip the UTF-8 byte order mark EF BB BF: the text after it is read as UTF-8.', 'UTF-8 bayt sırası işaretini (EF BB BF) atla: ardından gelen metin UTF-8 olarak okunur.'));
  if (w.decl) {
    const [o, e] = w.decl as [number, number];
    const a = attrs(s, o, e);
    const [ver, enc, sa] = ['version', 'encoding', 'standalone'].map((k) => val(a.get(k)));
    if (!s.startsWith('?>', e - 2)) B.step(o, e - o, t(`Read the XML declaration at ${hx(o)}: it is cut, as the text ends at ${hx(e)} before its closing ?>.`, `${hx(o)} konumundaki XML bildirimini oku: kesik, metin kapanış ?> işaretinden önce ${hx(e)} konumunda bitiyor.`));
    else B.step(o, e - o, (o !== w.bom ? t(`An XML declaration may only stand at the very start, but this one is at ${hx(o)}. `, `XML bildirimi yalnızca en başta durabilir, ama bu ${hx(o)} konumunda. `) : '')
      + t('Read the XML declaration: ', 'XML bildirimini oku: ') + (ver ? t(`version ${ver}`, `sürüm ${ver}`) : t('no version, which XML requires', 'sürüm yok, oysa XML bunu ister'))
      + (enc ? t(`, encoding ${enc}`, `, kodlama ${enc}`) + (/^utf-?8$/i.test(enc) ? '' : w.bom ? t(', but the byte order mark before it already marks the text as UTF-8: the two disagree', ', ama önündeki bayt sırası işareti metni zaten UTF-8 olarak işaretliyor: ikisi çelişiyor')
          : t(`. A reader decodes the text as ${enc}; this page shows it as UTF-8`, `. Okuyucu metni ${enc} olarak çözer; bu sayfa UTF-8 olarak gösterir`))
        : t(', no encoding, so the text is UTF-8', ', kodlama yok, yani metin UTF-8’dir'))
      + (sa ? t(`, standalone ${sa}`, `, standalone ${sa}`) + (sa === 'no' ? t(': declarations in an external DTD may change the document', ': harici bir DTD’deki bildirimler belgeyi değiştirebilir') : '') : '') + '.');
  }
  if (w.doc) {
    const [o, e] = w.doc as [number, number];
    const d = dec.decode(b.subarray(o, Math.min(e, o + PEEK)));
    const m = /^<!DOCTYPE\s+([^\s[>]+)(?:\s+(?:PUBLIC\s+("[^"]*"|'[^']*')\s+("[^"]*"|'[^']*')|SYSTEM\s+("[^"]*"|'[^']*')))?/.exec(d);
    const pub = m?.[2]?.slice(1, -1);
    const sys = (m?.[3] ?? m?.[4])?.slice(1, -1);
    const subset = !!m && /^\s*\[/.test(d.slice(m[0].length));
    B.step(o, e - o, t(`Read the DOCTYPE at ${hx(o)}`, `${hx(o)} konumundaki DOCTYPE’ı oku`) + (m ? t(`: root ${m[1]}`, `: kök ${m[1]}`) : '')
      + (pub ? t(`, public id “${clip(pub)}”`, `, genel kimlik “${clip(pub)}”`) : '') + (sys ? t(`, system id “${clip(sys)}”`, `, sistem kimliği “${clip(sys)}”`) : '')
      + t('. SVG 2 has no DTD of its own', '. SVG 2’nin kendi DTD’si yoktur') + (sys ? t(', and a parser that does not validate need not read the external DTD.', '; doğrulama yapmayan bir ayrıştırıcının harici DTD’yi okuması gerekmez.') : '.')
      + (subset ? t(' The internal subset in brackets is read: it can declare entities used later in the text.', ' Köşeli parantezdeki iç alt küme okunur: metinde sonra kullanılan varlıkları (entity) tanımlayabilir.') : ''));
  }
  if (w.notes.length) {
    const [o] = w.notes[0]!;
    const e = w.notes.at(-1)![1]!;
    const pis = w.notes.filter(([q]) => s[q! + 1] === '?').length;
    const n = w.notes.length;
    B.step(o!, e - o!, !pis
      ? (n === 1 ? t(`Skip the comment at ${hx(o!)}: comments are not drawn.`, `${hx(o!)} konumundaki yorumu atla: yorumlar çizilmez.`)
        : t(`Skip the ${num(n)} comments between ${hx(o!)} and ${hx(e)}: comments are not drawn.`, `${hx(o!)} ile ${hx(e)} arasındaki ${num(n)} yorumu atla: yorumlar çizilmez.`))
      : n === 1 ? t(`Read the processing instruction at ${hx(o!)}: it is meant for an application, such as xml-stylesheet linking a stylesheet.`, `${hx(o!)} konumundaki işleme talimatını oku: bir uygulamaya yöneliktir, örneğin bir stil sayfası bağlayan xml-stylesheet.`)
      : t(`Pass the ${num(n)} comments and processing instructions between ${hx(o!)} and ${hx(e)}: comments are not drawn, and a processing instruction is meant for an application, such as xml-stylesheet linking a stylesheet.`,
        `${hx(o!)} ile ${hx(e)} arasındaki ${num(n)} yorum ve işleme talimatını geç: yorumlar çizilmez, işleme talimatı ise bir uygulamaya yöneliktir, örneğin bir stil sayfası bağlayan xml-stylesheet.`));
  }

  const r = w.root;
  if (!r) {
    B.step(w.last, len - w.last, w.cut !== undefined
      ? t(`Only the first ${num(MAX_TOKENS)} tokens are walked, and none of them is an <svg> root element.`, `Yalnızca ilk ${num(MAX_TOKENS)} parça okunur ve hiçbiri <svg> kök öğesi değil.`)
      : t(`The text ends at ${hx(len)} without an <svg> root element, so there is nothing to draw.`, `Metin ${hx(len)} konumunda bitiyor ve <svg> kök öğesi yok; çizilecek bir şey yok.`));
    return;
  }
  const a = attrs(s, r.o, r.e);
  const [W, H, V, PAR] = ['width', 'height', 'viewBox', 'preserveAspectRatio'].map((k) => a.get(k));
  const selfClosed = s.startsWith('/>', r.e - 2);
  B.step(r.o, r.e - r.o, (w.decl ? '' : t('No XML declaration, so the text is XML 1.0 in UTF-8. ', 'XML bildirimi yok; metin UTF-8 kodlu XML 1.0’dır. '))
    + t(`Find the root element <${r.name}> at ${hx(r.o)}; everything drawn sits inside it.`, `${hx(r.o)} konumundaki <${r.name}> kök öğesini bul; çizilen her şey onun içinde durur.`)
    + (!W && !H && !V ? t(' It has no width, height or viewBox: user units are CSS pixels, and the size comes from where the drawing is placed.', ' Genişlik, yükseklik ve viewBox yok: kullanıcı birimleri CSS pikselidir, boyut çizimin yerleştirildiği yerden gelir.') : '')
    + (selfClosed ? t(' It closes itself with />, so it holds nothing to draw.', ' Kendini /> ile kapatır; içinde çizilecek bir şey yok.') : ''));
  const nsKey = r.name.includes(':') ? 'xmlns:' + r.name.slice(0, r.name.indexOf(':')) : 'xmlns';
  const ns = a.get(nsKey);
  // the first declaration of an entity wins, as in XML
  const ents = new Map([...(w.doc ? s.slice(w.doc[0], w.doc[1]) : '').matchAll(/<!ENTITY\s+([^\s%"'>]+)\s+("[^"]*"|'[^']*')/g)].map((m) => [m[1]!, m[2]!.slice(1, -1)] as const).reverse());
  /** A namespace value; older Illustrator files give it as one entity. */
  const nsVal = (x?: { vo: number; vn: number }) => {
    const v = val(x);
    return ents.get(/^&([^;]+);$/.exec(v)?.[1] ?? '') ?? v;
  };
  const nv = nsVal(ns);
  const raw = val(ns);
  if (!ns) B.step(r.o, 1 + r.name.length, t(`The root has no ${nsKey} attribute. A standalone SVG file needs ${nsKey}="${SVGNS}"; without it the elements are in no namespace and are not SVG.`, `Kökte ${nsKey} özniteliği yok. Tek başına bir SVG dosyası ${nsKey}="${SVGNS}" ister; o olmadan öğeler hiçbir ad alanında olmaz ve SVG sayılmaz.`));
  else B.step(ns.o, ns.n, nv === SVGNS ? t(`${nsKey} is ${raw === nv ? '' : `${raw}, which the DOCTYPE declares as `}${SVGNS}, the SVG namespace: the elements are read as SVG.`, `${nsKey} değeri ${raw === nv ? '' : `${raw}; DOCTYPE bunu şöyle tanımlar: `}${SVGNS}, yani SVG ad alanı: öğeler SVG olarak okunur.`)
    : t(`${nsKey} is “${nv}”, not ${SVGNS}: the elements are not in the SVG namespace and are not drawn as SVG.`, `${nsKey} değeri “${nv}”, ${SVGNS} değil: öğeler SVG ad alanında değil, SVG olarak çizilmez.`));

  // SVG lengths and numbers are single-precision floats: past that range they are not valid
  const fin = (x: number) => Number.isFinite(Math.fround(x));
  const px = (v: string) => (/^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*(?:px)?\s*$/i.test(v) && fin(parseFloat(v)) ? parseFloat(v) : NaN);
  const [wv, hv] = [val(W), val(H)];
  const [wn, hn] = [px(wv), px(hv)];
  const sized = wn > 0 && hn > 0;
  if (W || H) {
    const o = Math.min(W?.o ?? len, H?.o ?? len);
    const e = Math.max(W ? W.o + W.n : 0, H ? H.o + H.n : 0);
    const miss = t('missing (auto)', 'yok (auto)');
    B.step(o, e - o, t(`Read the size: width ${W ? wv : miss}, height ${H ? hv : miss}`, `Boyutu oku: genişlik ${W ? wv : miss}, yükseklik ${H ? hv : miss}`)
      + (sized ? t(`, so the drawing is ${dim(wn)} × ${dim(hn)} CSS pixels.`, `; çizim ${dim(wn)} × ${dim(hn)} CSS pikselidir.`) : '.')
      + (V ? '' : t(' With no viewBox, one user unit is one CSS pixel.', ' viewBox olmadığından bir kullanıcı birimi bir CSS pikselidir.')));
  }
  if (V) {
    const v = val(V);
    const raw = s.slice(V.vo, V.vo + V.vn);
    const n = (raw.match(NUM) ?? []).map(Number);
    const four = n.length === 4 && n.every(fin) && /^[\s,]*(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[\s,]*){4}$/i.test(raw);
    const [x, y, vw, vh] = n as [number, number, number, number];
    let say: string;
    if (!four) say = t(`viewBox “${v}” is not four valid numbers, so it is in error and ignored.`, `viewBox “${v}” dört geçerli sayı değil; hatalıdır ve yok sayılır.`);
    else if (vw < 0 || vh < 0) say = t(`viewBox “${v}” has a negative width or height, which is an error: the viewBox is ignored.`, `viewBox “${v}” negatif bir genişlik ya da yükseklik taşıyor; bu bir hatadır ve viewBox yok sayılır.`);
    else if (!vw || !vh) say = t(`viewBox “${v}” has a width or height of 0, which disables drawing the element.`, `viewBox “${v}” sıfır genişlik ya da yükseklik taşıyor; bu, öğenin çizimini kapatır.`);
    else {
      const [sx, sy] = [wn / vw, hn / vh];
      const scaled = [sx, sy].every((k) => Number.isFinite(k) && k > 0);
      say = t(`viewBox ${v}: user units run from x ${dim(x)} to ${dim(x + vw)} and y ${dim(y)} to ${dim(y + vh)}.`, `viewBox ${v}: kullanıcı birimleri x için ${dim(x)} ile ${dim(x + vw)}, y için ${dim(y)} ile ${dim(y + vh)} arasında.`)
        + (!W && !H ? t(` With no width or height, the viewBox gives only the aspect ratio, ${dim(vw)} : ${dim(vh)}; the size comes from where the drawing is placed.`, ` Genişlik ve yükseklik olmadığından viewBox yalnızca en boy oranını verir, ${dim(vw)} : ${dim(vh)}; boyut çizimin yerleştirildiği yerden gelir.`)
        : !W || !H ? t(` With only a ${W ? 'width' : 'height'}, the other side follows from the viewBox aspect ratio, ${dim(vw)} : ${dim(vh)}.`, ` Yalnızca ${W ? 'genişlik' : 'yükseklik'} verildiğinden diğer kenar viewBox’ın en boy oranından çıkar, ${dim(vw)} : ${dim(vh)}.`)
        : !sized ? t(' The width and height are not plain pixel numbers, so the scale is not worked out here.', ' Genişlik ve yükseklik düz piksel sayıları değil; ölçek burada hesaplanmaz.')
        : !scaled ? ''
        : Math.abs(sx - sy) < 1e-9 * sx ? t(` Scaled into ${dim(wn)} × ${dim(hn)}, one user unit is ${dim(wn)} / ${dim(vw)} = ${dim(sx)} CSS pixel${sx === 1 ? '' : 's'}.`, ` ${dim(wn)} × ${dim(hn)} alana ölçeklenince bir kullanıcı birimi ${dim(wn)} / ${dim(vw)} = ${dim(sx)} CSS pikseli olur.`)
        : t(` Into ${dim(wn)} × ${dim(hn)} that is ${dim(wn)} / ${dim(vw)} = ${dim(sx)} across and ${dim(hn)} / ${dim(vh)} = ${dim(sy)} down; `, ` ${dim(wn)} × ${dim(hn)} alanda bu, yatayda ${dim(wn)} / ${dim(vw)} = ${dim(sx)}, dikeyde ${dim(hn)} / ${dim(vh)} = ${dim(sy)} eder; `)
          + (PAR ? t(`preserveAspectRatio “${val(PAR)}” decides the fit.`, `sığdırmayı preserveAspectRatio “${val(PAR)}” belirler.`)
            : t(`with the default preserveAspectRatio, xMidYMid meet, the smaller, ${dim(Math.min(sx, sy))}, applies and the drawing is centred.`, `varsayılan preserveAspectRatio (xMidYMid meet) küçük olanı, ${dim(Math.min(sx, sy))}, kullanır ve çizimi ortalar.`)));
    }
    B.step(V.o, V.n, say);
  }

  /** Whether an element's name is in the SVG namespace, by its own declarations or the root's. */
  const inSvg = (name: string, ea: Map<string, { vo: number; vn: number }>) => {
    const k = name.includes(':') ? 'xmlns:' + name.slice(0, name.indexOf(':')) : 'xmlns';
    return nsVal(ea.get(k) ?? a.get(k)) === SVGNS;
  };
  // a reader stops at the first mismatched end tag: nothing after it is read
  const els = w.bad ? w.els.filter((x) => x.o < w.bad!.o) : w.els;
  let used = 0;
  let first = true;
  let i = 0;
  for (; i < els.length && used < TOUR_ELS; i++) {
    const el = els[i]!;
    const L = el.local;
    const at = hx(el.o);
    const ea = attrs(s, el.o, el.e);
    const step = (say: string) => (used++, B.step(el.o, el.e - el.o, say));
    if (!inSvg(el.name, ea)) step(t(`Pass <${el.name}> at ${at}: it is not in the SVG namespace, so it is not drawn as SVG.`, `${at} konumundaki <${el.name}> öğesini geç: SVG ad alanında değil, SVG olarak çizilmez.`));
    else if (L === 'svg') step(t(`Enter the nested <${el.name}> at ${at}: it sets up its own viewport for the elements inside.`, `${at} konumundaki iç <${el.name}> öğesine gir: içindeki öğeler için kendi görüntü alanını kurar.`));
    else if (L === 'switch') step(t(`Enter <${el.name}> at ${at}: only the first child whose tests pass is drawn.`, `${at} konumundaki <${el.name}> öğesine gir: yalnızca testleri geçen ilk alt öğe çizilir.`));
    else if (GROUPS.has(L)) {
      const names = [...ea.keys()].filter((k) => k !== 'id' && !k.startsWith('xmlns')).slice(0, 6).join(', ');
      step(t(`Enter <${el.name}> at ${at}: the elements inside are drawn in order`, `${at} konumundaki <${el.name}> öğesine gir: içindeki öğeler sırayla çizilir`)
        + (names ? t(`; its attributes: ${names}.`, `; öznitelikleri: ${names}.`) : '.'));
    } else if (STORED.has(L)) {
      const own = val(ea.get('id'));
      const all = [...(own ? [own] : []), ...el.ids.map(u8)];
      const ids = all.slice(0, 4).map((x) => '#' + clip(x)).join(', ') + (all.length > 4 ? ', …' : '');
      const parts = [...(el.n ? [t(`${pl(el.n, 'element', 'öğe')} inside`, `içinde ${pl(el.n, 'element', 'öğe')}`)] : []),
        ...(all.length ? [t(`defines ${ids}`, `tanımladığı ${all.length === 1 ? 'kimlik' : 'kimlikler'}: ${ids}`)] : [])];
      step(t(`Read <${el.name}> at ${at}`, `${at} konumundaki <${el.name}> öğesini oku`) + (parts.length ? ` (${parts.join(', ')})` : '')
        + t(': it is kept for reference and not drawn by itself.', ': başvuru için saklanır, kendi başına çizilmez.'));
    } else if (L === 'style') {
      const n = el.end >= 0 ? el.end - el.e : 0;
      step(t(`Read the CSS in <${el.name}> at ${at}`, `${at} konumundaki <${el.name}> içindeki CSS’i oku`) + (n ? ` (${size(t, n)})` : '') + t(': it applies to the whole drawing.', ': tüm çizime uygulanır.'));
    } else if (L === 'script') step(t(`A <${el.name}> sits at ${at}: it runs only when the SVG is opened as a document, not through <img>, and this page does not run it.`, `${at} konumunda bir <${el.name}> var: yalnızca SVG belge olarak açıldığında çalışır, <img> ile değil; bu sayfa onu çalıştırmaz.`));
    else if (L === 'title' || L === 'desc') step(t(`Read <${el.name}> at ${at}`, `${at} konumundaki <${el.name}> öğesini oku`) + (el.text ? `: “${clip(el.text)}”` : '')
      + (L === 'title' ? t(', an accessible name that is not drawn.', '; çizilmeyen, erişilebilir bir ad.') : t(', a description that is not drawn.', '; çizilmeyen bir açıklama.')));
    else if (L === 'metadata') step(t(`Skip <${el.name}> at ${at}: machine-readable data, not drawn.`, `${at} konumundaki <${el.name}> öğesini atla: makinece okunabilir veri, çizilmez.`));
    else if (GEOM[L]) {
      const parts = GEOM[L]!.filter((k) => ea.has(k)).map((k) => `${k} ${val(ea.get(k))}`);
      if (L === 'polyline' || L === 'polygon') {
        const pts = ea.get('points');
        parts.push(pl(Math.floor((s.slice(pts?.vo ?? 0, pts ? pts.vo + pts.vn : 0).match(NUM)?.length ?? 0) / 2), 'point', 'nokta'));
      }
      if (L === 'text' && el.text) parts.push(t(`text “${clip(el.text)}”`, `metin “${clip(el.text)}”`));
      if (L === 'image' && ea.has('href')) parts.push(`href “${val(ea.get('href'))}”`);
      let more = '';
      if (L === 'path') {
        const d = ea.get('d');
        const raw = d ? s.slice(d.vo, d.vo + d.vn) : '';
        // e and E belong to a number's exponent, not to a command
        const m = /^\s*([A-Za-z])([^A-DF-Za-df-z]*)/.exec(raw.slice(0, 200));
        const xy = (m?.[2]?.match(NUM) ?? []).slice(0, 2);
        const cmds = raw.match(/[MLHVCSQTAZ]/gi)?.length ?? 0;
        more = !/\S/.test(raw) ? t(' It has no path data, so nothing is drawn.', ' Yol verisi yok; hiçbir şey çizilmez.')
          : !m || !/[Mm]/.test(m[1]!) ? t(` Its d starts with “${val(d).slice(0, 12)}”, not a moveto (M or m), so the path data is in error and nothing is drawn.`, ` Yolun d özniteliği moveto (M ya da m) yerine “${val(d).slice(0, 12)}” ile başlıyor; yol verisi hatalıdır, hiçbir şey çizilmez.`)
          : xy.length < 2 ? t(` Its d starts with ${m[1]} but lacks the x and y after it, so nothing is drawn.`, ` Yolun d özniteliği ${m[1]} ile başlıyor ama ardındaki x ve y eksik; hiçbir şey çizilmez.`)
          : t(` Its d holds ${pl(cmds, 'command letter', 'komut harfi')} and starts with ${m[1]} ${xy[0]} ${xy[1]}: move to (${xy[0]}, ${xy[1]})`, ` Yolun d özniteliği ${pl(cmds, 'command letter', 'komut harfi')} içerir ve ${m[1]} ${xy[0]} ${xy[1]} ile başlar: (${xy[0]}, ${xy[1]}) noktasına git`)
            + (m[1] === 'm' ? t(', since a relative move at the start counts as absolute.', '; baştaki göreli taşıma mutlak sayılır.') : '.');
      }
      let jump: El | undefined;
      let id = '';
      if (L === 'use') {
        const href = ea.get('href') ?? ea.get('xlink:href');
        const v = val(href);
        // ids are kept as the walk saw them, one char per byte
        const key = href ? s.slice(href.vo, href.vo + href.vn).trim() : '';
        id = v.slice(1);
        jump = key.startsWith('#') ? w.ids.get(key.slice(1)) : undefined;
        more = !href ? t(' It has no href, so it draws nothing.', ' href’i yok; hiçbir şey çizmez.')
          : !key.startsWith('#') ? t(` It points at “${v}”, outside this file; this walk does not follow it.`, ` Bu dosyanın dışındaki “${v}” adresine işaret eder; bu okuma onu izlemez.`)
          : jump ? t(` It points at #${id}, defined at ${hx(jump.o)}.`, ` #${id} kimliğine işaret eder; tanımı ${hx(jump.o)} konumunda.`)
          : w.cut !== undefined ? t(` It points at #${id}, but no element in the walked text has that id.`, ` #${id} kimliğine işaret eder, ama okunan metinde bu kimlikte öğe yok.`)
          : t(` It points at #${id}, but no element in the file has that id, so it draws nothing.`, ` #${id} kimliğine işaret eder, ama dosyada bu kimlikte öğe yok; hiçbir şey çizmez.`);
      }
      step(t(`Draw <${el.name}> at ${at}`, `${at} konumundaki <${el.name}> öğesini çiz`) + (parts.length ? ': ' + parts.join(', ') : '') + '.' + more
        + (first ? t(' It is the first graphic element: shapes are painted in document order, later ones on top.', ' İlk grafik öğe bu: şekiller belge sırasıyla boyanır, sonrakiler üstte kalır.') : ''));
      first = false;
      if (jump) {
        used++;
        B.step(jump.o, jump.e - jump.o, t(`Jump to #${id} at ${hx(jump.o)}, a <${jump.name}>: the <use> draws a copy of it in its place.`, `#${id} kimlikli <${jump.name}> öğesine atla (${hx(jump.o)}): <use> onun bir kopyasını kendi yerinde çizer.`));
      }
    } else step(t(`Pass <${el.name}> at ${at}: this tour does not describe it.`, `${at} konumundaki <${el.name}> öğesini geç: bu okuma onu açıklamaz.`));
  }
  const stop = w.bad?.o ?? w.close?.[0] ?? w.cut ?? len;
  if (i < els.length) {
    const o = els[i]!.o;
    const n = els.length - i;
    B.step(o, stop - o, t(`${pl(n, 'more element', 'öğe daha')} follow up to ${hx(stop)}; they are read the same way, in document order.`, `${hx(stop)} konumuna kadar ${pl(n, 'element', 'öğe daha')} gelir; aynı şekilde, belge sırasıyla okunur.`));
  }
  if (w.bad) {
    const { o, e, open } = w.bad;
    return B.step(o, e - o, t(`The end tag at ${hx(o)} does not match the open <${open.name}> from ${hx(open.o)}: a mismatched end tag is a fatal XML error, so the document is not well-formed and reading stops here.`,
      `${hx(o)} konumundaki kapanış etiketi ${hx(open.o)} konumunda açılan <${open.name}> ile eşleşmiyor: eşleşmeyen kapanış etiketi XML’de ölümcül bir hatadır, belge iyi biçimli değildir ve okuma burada durur.`));
  }

  if (w.cut !== undefined) return B.step(w.cut, len - w.cut, t(`Only the first ${num(MAX_TOKENS)} tokens are walked; the remaining ${size(t, len - w.cut)} from ${hx(w.cut)} are not.`, `Yalnızca ilk ${num(MAX_TOKENS)} parça okunur; ${hx(w.cut)} konumundan sonraki ${size(t, len - w.cut)} okunmaz.`));
  const c = w.close ?? (selfClosed ? [r.o, r.e] : undefined);
  if (!c) {
    const open = w.open.length;
    return B.step(w.last, len - w.last, t(`The text ends at ${hx(len)} without the </svg> end tag that closes the root`, `Metin ${hx(len)} konumunda bitiyor ve kökü kapatan </svg> etiketi yok`)
      + (open ? t(`; ${pl(open, 'element', 'öğe')} ${open === 1 ? 'is' : 'are'} still open, the innermost <${w.open.at(-1)!.el.name}>`, `; ${pl(open, 'element', 'öğe')} hâlâ açık, en içteki <${w.open.at(-1)!.el.name}>`) : '')
      + t(': a missing end tag is a fatal XML error, so the document is not well-formed.', ': eksik kapanış etiketi XML’de ölümcül bir hatadır, belge iyi biçimli değildir.'));
  }
  const ce = c[1]!;
  if (w.close) B.step(c[0]!, ce - c[0]!, t(`The end tag </${r.name}> at ${hx(c[0]!)} closes the root: nothing after it is drawn.`, `${hx(c[0]!)} konumundaki </${r.name}> kapanış etiketi kökü kapatır: ardından gelen hiçbir şey çizilmez.`)
    + (ce === len ? t(' The file ends right after it.', ' Dosya hemen ardından biter.') : ''));
  if (ce < len) {
    // after the root XML allows only its whitespace (space, tab, CR, LF), comments, and processing instructions not named xml
    let k = ce;
    let misc = false;
    let other = false;
    while (k < len) {
      if (' \t\r\n'.includes(s[k]!)) { k++; continue; }
      const cm = s.startsWith('<!--', k);
      const pi = !cm && s.startsWith('<?', k) && !/^<\?xml[\s?]/i.test(s.slice(k, k + 6));
      const z = cm ? s.indexOf('-->', k + 4) : pi ? s.indexOf('?>', k + 2) : -1;
      if (z < 0) { other = true; break; }
      misc = true;
      k = z + (cm ? 3 : 2);
    }
    B.step(ce, len - ce, other ? t(`What follows, ${size(t, len - ce)}, is other content, which XML does not allow after the root element.`, `Ardından ${size(t, len - ce)} başka içerik geliyor; XML kök öğeden sonra buna izin vermez.`)
      : !misc ? t(`The file ends with ${size(t, len - ce)} of whitespace; XML allows only whitespace, comments and processing instructions after the root.`, `Dosyanın sonunda ${size(t, len - ce)} boşluk var; XML kökten sonra yalnızca boşluk, yorum ve işleme talimatına izin verir.`)
      : t(`What follows, ${size(t, len - ce)}, is only whitespace, comments and processing instructions, which XML allows.`, `Ardından gelen ${size(t, len - ce)} yalnızca boşluk, yorum ve işleme talimatı içerir; XML buna izin verir.`));
  }
}
