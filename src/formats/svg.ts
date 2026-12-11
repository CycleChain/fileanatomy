import { by } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

/** Tokens past this are left as one trailing field; a 20 000-element drawing still opens quickly. */
const MAX_TOKENS = 20_000;
/** Text decoded for a value; the builder keeps 160 characters. */
const PEEK = 400;
/** How far the matcher looks for the root element past prolog, comments and a doctype. */
const SNIFF = 4096;

const PROLOG = /^(?:\xef\xbb\xbf)?(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>)*<svg[\s>/]/;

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
  for (let k = 0; k < MAX_TOKENS && p < s.length; k++) {
    if (s[p] !== '<') {
      // text between tags
      let e = s.indexOf('<', p);
      if (e < 0) e = s.length;
      const blank = !/\S/.test(s.slice(p, e));
      if (blank) B.add(p, e - p, 'dat', t('Whitespace', 'Boşluk'), by(e - p), t('Line breaks and indentation between tags; kept by XML but not drawn.', 'Etiketler arasındaki satır sonları ve girinti; XML saklar ama çizilmez.'));
      else B.add(p, e - p, 'str', t('Text', 'Metin'), utf(p, e - p).trim(), t('Character data inside the enclosing element.', 'Kapsayan öğenin içindeki karakter verisi.'));
      p = e;
      continue;
    }
    if (s.startsWith('<!--', p)) {
      const e = end(s, p, '-->');
      B.add(p, e - p, 'str', t('Comment', 'Yorum'), utf(p + 4, e - p - 7).trim(), t('XML comment; ignored when the drawing is rendered.', 'XML yorumu; çizim oluşturulurken yok sayılır.'));
      p = e;
      continue;
    }
    if (s.startsWith('<?', p)) {
      const e = end(s, p, '?>');
      const decl = s.startsWith('<?xml', p) && /\s/.test(s[p + 5] ?? '');
      B.add(p, e - p, 'hdr', decl ? t('XML declaration', 'XML bildirimi') : t('Processing instruction', 'İşleme talimatı'), utf(p, e - p),
        decl ? t('XML version and, optionally, the text encoding and standalone flag. It may only appear at the very start.', 'XML sürümü ve isteğe bağlı olarak metin kodlaması ile standalone bayrağı. Yalnızca en başta bulunabilir.') : t('Instruction for an application, such as a linked stylesheet.', 'Bir uygulama için talimat, örneğin bağlı bir stil sayfası.'));
      p = e;
      continue;
    }
    if (s.startsWith('<!DOCTYPE', p)) {
      const sub = s.indexOf('[', p);
      const gt = s.indexOf('>', p);
      const e = sub >= 0 && (gt < 0 || sub < gt) ? end(s, s.indexOf(']', sub) < 0 ? s.length : s.indexOf(']', sub), '>') : end(s, p, '>');
      B.add(p, e - p, 'hdr', t('Document type', 'Belge türü'), utf(p, e - p), t('DOCTYPE pointing at the SVG 1.1 DTD; SVG 2 drops it, and it can declare entities.', 'SVG 1.1 DTD’sine işaret eden DOCTYPE; SVG 2’de kaldırıldı ve varlık (entity) tanımlayabilir.'));
      p = e;
      continue;
    }
    if (s.startsWith('<![CDATA[', p)) {
      const e = end(s, p, ']]>');
      B.add(p, e - p, 'str', 'CDATA', utf(p + 9, e - p - 12), t('Character data taken literally, often used around CSS or script.', 'Olduğu gibi alınan karakter verisi; genellikle CSS ya da betiğin çevresinde kullanılır.'));
      p = e;
      continue;
    }
    if (s[p + 1] === '/') {
      const e = end(s, p, '>');
      const name = s.slice(p + 2, e - 1).trim();
      depth = Math.max(0, depth - 1);
      if (name.replace(/^.*:/, '') === 'svg' && depth === 0) B.group(t('End of document', 'Belge sonu'));
      B.add(p, e - p, 'hdr', t('End tag', 'Kapanış etiketi'), `</${name}>`, name === 'svg' && depth === 0 ? t('Closes the root element; nothing but comments and whitespace may follow.', 'Kök öğeyi kapatır; ardından yalnızca yorum ve boşluk gelebilir.') : '');
      p = e;
      continue;
    }
    // a start tag: quoted attribute values may contain '>'
    const e = tagEnd(s, p);
    const tag = s.slice(p + 1, e - 1);
    const name = /^[^\s/>]+/.exec(tag)?.[0] ?? '';
    const empty = tag.endsWith('/');
    const local = name.replace(/^.*:/, '');
    if (!rootSeen && local === 'svg') {
      rootSeen = true;
      B.group(t('Root <svg> element', 'Kök <svg> öğesi'));
      B.add(p, 1 + name.length, 'sig', t('Root element', 'Kök öğe'), '<' + name, t('Every SVG document has an <svg> root element in the SVG namespace.', 'Her SVG belgesinin SVG ad alanında bir <svg> kök öğesi vardır.'));
      let q = p + 1 + name.length;
      for (const a of tag.slice(name.length).matchAll(/\s*([^\s=/>]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
        const ao = p + 1 + name.length + a.index!;
        const lead = a[0].length - a[0].trimStart().length;
        if (ao + lead > q) B.add(q, ao + lead - q, 'dat', t('Whitespace', 'Boşluk'), by(ao + lead - q));
        const n = a[0].length - lead;
        B.add(ao + lead, n, a[1] === 'viewBox' || a[1] === 'width' || a[1] === 'height' ? 'len' : 'hdr', a[1]!, utf(ao + lead + a[1]!.length, n - a[1]!.length).replace(/^\s*=\s*/, '').slice(1, -1), RA[a[1]!] ?? '');
        q = ao + a[0].length;
      }
      if (q < e) B.add(q, e - q, 'hdr', t('Tag end', 'Etiket sonu'), empty ? '/>' : '>');
    } else {
      if (depth === 1 && rootSeen) B.group(`<${name}>`);
      const attrs = [...tag.slice(name.length).matchAll(/([^\s=/>]+)\s*=\s*("[^"]*"|'[^']*')/g)].map((a) => a[1]).join(' ');
      B.add(p, e - p, 'hdr', `<${name}>`, utf(p, e - p).replace(/\s+/g, ' '), (ED[local] ?? '') + (attrs ? (ED[local] ? ' ' : '') + t(`Attributes: ${attrs}.`, `Öznitelikler: ${attrs}.`) : ''));
    }
    if (!empty) depth++;
    p = e;
  }
  // the text ran out before the root element closed (or before it began): a cut file
  if (p >= b.length && (!rootSeen || depth > 0)) B.short(b.length);
  if (p < b.length) B.add(p, b.length - p, 'dat', t('Rest of the document', 'Belgenin geri kalanı'), by(b.length - p), t(`Only the first ${MAX_TOKENS} tokens are mapped.`, `Yalnızca ilk ${MAX_TOKENS} parça gösterilir.`));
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
