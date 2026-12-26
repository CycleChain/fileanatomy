import { by, float, hx } from '../core/bytes';
import { size } from '../core/model';
import type { Bit, Builder } from '../core/model';

const HEAD = 84;
/** Words writers put in the free 80-byte header. */
const NAMED = /stl|solid|color=/i;
const REC = 50;
/** Triangles with fields of their own; the rest are one field, but still counted, measured and checked. */
const MAX_TRI = 5000;
/** Binary triangles and bytes of text that are read at all. */
const MAX_SCAN = 5_000_000;
const MAX_TEXT = 64 << 20;

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** The 12 floats of the triangle at `o`: normal, then three vertices. */
const triangle = (v: DataView, o: number) => {
  const q: number[] = [];
  for (let z = o + 48; o < z; o += 4) q.push(v.getFloat32(o, true));
  return q;
};

type Verdict = 'ok' | 'zero' | 'len' | 'off' | 'flip' | 'thin' | 'point' | 'nan';

/** Compares a stored normal with the one that follows from the vertices, counter-clockwise from outside. */
function check(q: number[]): Verdict {
  if (!q.every(Number.isFinite)) return 'nan';
  const [nx, ny, nz, ax, ay, az, bx, by, bz, cx, cy, cz] = q as [number, number, number, number, number, number, number, number, number, number, number, number];
  const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
  const edge = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(cx - bx, cy - by, cz - bz));
  if (!edge) return 'point';
  const c = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
  const area = Math.hypot(...c);
  const n = Math.hypot(nx, ny, nz);
  if (!n) return 'zero';
  // a triangle this narrow takes its direction from the rounding of its coordinates
  if (area / edge <= 1e-5 * Math.max(...q.slice(3).map(Math.abs))) return 'thin';
  const cos = (nx * c[0] + ny * c[1] + nz * c[2]) / (n * area);
  return cos < -0.9 ? 'flip' : cos < 0.98 ? 'off' : Math.abs(n - 1) > 0.02 ? 'len' : 'ok';
}

/** Coordinates a model can have: zero or neither tiny nor huge, and not all zero. Small integers read as floats are tiny. */
const sane = (q: number[]) => q.every((x) => x === 0 || (Math.abs(x) > 1e-15 && Math.abs(x) < 1e15)) && q.slice(3).some((x) => x !== 0);

/** The bytes from `o` on are triangles: sane numbers whose normals follow from the vertices; `named` when the header speaks of STL, so zero normals will do. */
function triangles(b: Uint8Array, o: number, named = false) {
  const v = view(b);
  let good = 0;
  for (let i = 0; i < 8 && o + 50 <= b.length; i++, o += REC) {
    const q = triangle(v, o);
    const c = check(q);
    const n = Math.hypot(q[0]!, q[1]!, q[2]!);
    // stored normals have length 1, or 0 when they are left out
    if (!sane(q) || c === 'off' || (n && Math.abs(n - 1) > 0.02)) return false;
    if (c === 'ok' || c === 'flip' || (named && c === 'zero')) good++;
  }
  return good > 0;
}

/** Text that starts with “solid” and holds no control characters in its first 4 KiB. */
const text = (b: Uint8Array) => {
  const head = b.subarray(0, 4096);
  if (head.some((x) => x < 9 || (x > 13 && x < 32))) return '';
  const s = new TextDecoder().decode(head);
  return /^\s*solid(?:\s|$)/i.test(s) ? s : '';
};

/** Binary STL whose size is exactly what its triangle count asks for. */
const exact = (b: Uint8Array) => {
  if (b.length < HEAD) return false;
  const v = view(b);
  const n = v.getUint32(80, true);
  if (HEAD + REC * n !== b.length) return false;
  // an empty model has nothing to check but its header, which must then name the format: a cut file can be 84 bytes too
  if (!n) return NAMED.test(String.fromCharCode(...b.subarray(0, 80)));
  for (let i = 0; i < Math.min(n, 8); i++) if (sane(triangle(v, HEAD + REC * i))) return true;
  return false;
};

/**
 * STL has no magic number. Binary: 84 + 50 × count is the file size, also when the header starts with “solid”; when it is
 * not (a cut file, appended bytes, a wrong count), the first triangles must have normals that fit their vertices.
 * ASCII: “solid”, then a facet or endsolid.
 */
export function stlMatch(b: Uint8Array) {
  if (exact(b)) return true;
  const s = text(b);
  if (s) return /\s(?:facet\s+normal|endsolid)\b/i.test(s);
  return b.length >= HEAD + REC && triangles(b, HEAD, NAMED.test(String.fromCharCode(...b.subarray(0, 80))));
}

const show = (x: number) => String(+x.toPrecision(6));

/** What is counted over all triangles, those without fields too. */
class Stats {
  n = 0;
  min = [Infinity, Infinity, Infinity];
  max = [-Infinity, -Infinity, -Infinity];
  tally: Record<Verdict, number> = { ok: 0, zero: 0, len: 0, off: 0, flip: 0, thin: 0, point: 0, nan: 0 };
  add(q: number[]) {
    this.n++;
    const c = check(q);
    this.tally[c]++;
    if (c !== 'nan') {
      for (let i = 3; i < 12; i++) {
        const x = q[i]!, a = i % 3;
        if (x < this.min[a]!) this.min[a] = x;
        if (x > this.max[a]!) this.max[a] = x;
      }
    }
    return c;
  }
}
const WRONG = ['nan', 'point', 'flip', 'off', 'len'] as const;

export function stl(b: Uint8Array, B: Builder) {
  if (!exact(b) && text(b)) ascii(b, B);
  else binary(b, B);
}

function words(B: Builder) {
  const { t } = B;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const xyz = (q: number[], i: number) => q.slice(i, i + 3).map((x) => float(t, x, '', show)).join(', ');
  const tri = (n: number) => t(`${num(n)} triangle${n === 1 ? '' : 's'}`, `${num(n)} üçgen`);
  const said: Record<Verdict, string> = {
    ok: t('matches the vertices', 'köşelerle uyuşuyor'),
    zero: t('left out, to be computed from the vertices', 'boş bırakılmış, köşelerden hesaplanır'),
    len: t('right direction, but its length is not 1', 'yönü doğru, ama uzunluğu 1 değil'),
    off: t('does not match the vertices', 'köşelerle uyuşmuyor'),
    flip: t('points the other way than the vertex order says', 'köşe sırasının gösterdiği yönün tersine bakıyor'),
    thin: t('not compared, the triangle has almost no area', 'karşılaştırılmadı, üçgenin alanı neredeyse sıfır'),
    point: t('the three vertices are one point', 'üç köşe aynı nokta'),
    nan: t('not compared, a number is unusable', 'karşılaştırılmadı, kullanılamayan bir sayı var'),
  };
  /** What is wrong with the triangles counted in `y` but not in `x`, in words. */
  const wrong = (y: Stats['tally'], x?: Stats['tally']) => WRONG.map((k) => [k, y[k] - (x?.[k] ?? 0)] as const).filter(([, n]) => n > 0).map(([k, n]) => `${num(n)} × ${said[k]}`).join('; ');
  const dims = (s: Stats) => [0, 1, 2].map((i) => show(s.max[i]! - s.min[i]!)).join(' × ');
  const known = (s: Stats) => s.max[0]! >= s.min[0]!;
  const box = (s: Stats) => (known(s)
    ? t(`Bounding box: ${dims(s)}, from (${s.min.map(show).join(', ')}) to (${s.max.map(show).join(', ')}). STL does not store the unit; 3D printing programs usually take millimetres.`,
      `Sınırlayıcı kutu: ${dims(s)}; (${s.min.map(show).join(', ')}) noktasından (${s.max.map(show).join(', ')}) noktasına. STL birimi saklamaz; 3D baskı programları genellikle milimetre kabul eder.`)
    : t('No triangle has usable coordinates, so there is no bounding box.', 'Kullanılabilir koordinatı olan üçgen yok, bu yüzden sınırlayıcı kutu da yok.'));
  const title = (s: Stats) => t('Triangles', 'Üçgenler') + (s.n ? ` · ${num(s.n)}` : '') + (known(s) ? ` · ${dims(s)}` : '');
  return { num, xyz, tri, said, wrong, box, title };
}

/** `Header` text, and the object colour and material that Materialise Magics keeps in it. */
function header(b: Uint8Array, B: Builder) {
  const { t } = B;
  const s = String.fromCharCode(...b.subarray(0, 80));
  const c = s.indexOf('COLOR=');
  const magics = c >= 0 && c + 10 <= Math.min(80, b.length);
  const rgba = (o: number) => `#${[0, 1, 2].map((i) => b[o + i]!.toString(16).padStart(2, '0')).join('')} · ${t('alpha', 'alfa')} ${b[o + 3]}`;
  const label = (o: number, z: number) => new TextDecoder().decode(b.subarray(o, z)).replace(/[\0\s]+$/, '');
  B.group(t('Header', 'Başlık'));
  const say = t('80 bytes for any text; readers ignore them. There is no signature.', 'Herhangi bir metin için 80 byte; okuyucular bunu yok sayar. İmza yoktur.')
    + (/^\s*solid/i.test(s) ? t(' This text starts with “solid”, as an ASCII STL does, so programs that look only at the first word take this binary file for text.', ' Bu metin, ASCII STL gibi “solid” ile başlıyor; yalnızca ilk sözcüğe bakan programlar bu ikili dosyayı metin sanır.') : '');
  const end = magics ? c : 80;
  if (end) B.add(0, end, 'str', t('Header', 'Başlık'), label(0, end) || t('empty', 'boş'), say);
  if (!magics) return false;
  let p = B.add(c, 10, 'hdr', t('Object colour', 'Nesne rengi'), rgba(c + 6), t('COLOR= and four bytes: red, green, blue, alpha. An extension of Materialise Magics, not part of STL.', 'COLOR= ve dört byte: kırmızı, yeşil, mavi, alfa. Materialise Magics eklentisidir, STL’in parçası değildir.'));
  if (s.startsWith(',MATERIAL=', p) && p + 22 <= 80 && p + 22 <= b.length) {
    p = B.add(p, 22, 'hdr', t('Material', 'Malzeme'), [0, 1, 2].map((i) => rgba(p + 10 + 4 * i)).join(', '), t('Diffuse, specular and ambient colour, four bytes each (Materialise Magics).', 'Dağınık, parlama ve ortam rengi; her biri dört byte (Materialise Magics).'));
  }
  if (p < 80) B.add(p, 80 - p, 'str', t('Rest of the header', 'Başlığın kalanı'), label(p, 80) || t('empty', 'boş'));
  return true;
}

function binary(b: Uint8Array, B: Builder) {
  const { t } = B;
  const W = words(B);
  const v = view(b);
  const magics = header(b, B);
  if (b.length < HEAD) {
    if (b.length > 80) B.add(80, 4, 'len', t('Triangle count', 'Üçgen sayısı'), t('cut', 'kesik'));
    return B.short(b.length);
  }
  const count = v.getUint32(80, true);
  const want = HEAD + REC * count;
  const whole = Math.min(count, Math.floor((b.length - HEAD) / REC));
  const scan = Math.min(whole, MAX_SCAN);
  const listed = Math.min(whole, MAX_TRI);
  const stats = new Stats();
  const checks: Verdict[] = [];
  let colours = 0;
  let before = { ...stats.tally };
  for (let i = 0, o = HEAD; i < scan; i++, o += REC) {
    const c = stats.add(triangle(v, o));
    if (i < listed) checks.push(c);
    if (i === listed - 1) before = { ...stats.tally };
    const a = v.getUint16(o + 48, true);
    if (magics ? !(a & 0x8000) : a & 0x8000) colours++;
  }
  const end = HEAD + REC * whole;
  const left = b.length - end;
  /** Whole triangles after the last counted one. */
  const extra = whole === count && left >= REC && triangles(b, end) ? Math.floor(left / REC) : 0;

  const sizes = `84 + 50 × ${W.num(count)} = ${W.num(want)}`;
  B.add(80, 4, 'len', t('Triangle count', 'Üçgen sayısı'), W.num(count) + ' · ' + (want === b.length ? (count ? t('matches the file size', 'dosya boyutuyla uyuşuyor') : t('an empty model', 'boş bir model'))
    : want > b.length ? t(`the file holds only ${W.num(whole)}`, `dosyada yalnızca ${W.num(whole)} tane var`)
      : extra ? t(`the file holds ${W.num(whole + extra)}`, `dosyada ${W.num(whole + extra)} tane var`) : t(`${size(t, left)} follow the last triangle`, `son üçgenden sonra ${size(t, left)} var`)),
  t(`The only check a binary STL offers is its size: ${sizes}. `, `İkili STL’in sunduğu tek denetim boyutudur: ${sizes}. `) + W.box(stats));
  if (want > b.length) B.bad(true);
  else if (want < b.length || !count) B.bad('warn');

  B.step(0, 80, t('Skip the 80-byte header: it is free text without a signature, so only the numbers after it can say that this is STL.', '80 byte’lık başlığı atla: imzası olmayan serbest metindir; dosyanın STL olduğunu ancak ardından gelen sayılar söyleyebilir.'));
  B.step(80, 4, t(`Read the triangle count at ${hx(80)}: ${W.num(count)}. ${sizes} bytes; the file has ${W.num(b.length)}${want === b.length ? ', so the count is right and the file is binary STL' : want > b.length ? ', so the end is missing' : ', so something follows the triangles'}.`,
    `${hx(80)} konumundaki üçgen sayısını oku: ${W.num(count)}. ${sizes} byte; dosyada ${W.num(b.length)} byte var${want === b.length ? ', demek ki sayı doğru ve dosya ikili STL' : want > b.length ? ', demek ki dosyanın sonu eksik' : ', demek ki üçgenlerden sonra başka veri var'}.`));

  const COLOUR = (five: [string, string, string]): Bit[] => [...five.map((name, i) => ({ at: 5 * i, w: 5, name })), { at: 15, name: magics ? t('Uses the object colour', 'Nesne rengini kullanır') : t('Colour is valid', 'Renk geçerli') }];
  const [red, green, blue] = [t('Red', 'Kırmızı'), t('Green', 'Yeşil'), t('Blue', 'Mavi')];
  const bits = COLOUR(magics ? [red, green, blue] : [blue, green, red]);
  const five = (x: number) => Math.round(((x & 31) * 255) / 31).toString(16).padStart(2, '0');
  const attribute = (a: number) => {
    if (magics) return a & 0x8000 ? `${hx(a)} · ${t('the object colour', 'nesne rengi')}` : `${hx(a)} · #${five(a)}${five(a >> 5)}${five(a >> 10)}`;
    return !a ? '0' : a & 0x8000 ? `${hx(a)} · #${five(a >> 10)}${five(a >> 5)}${five(a)}` : `${hx(a)} · ${t('not zero, and not marked as a colour', 'sıfır değil, renk olarak da işaretlenmemiş')}`;
  };
  const attrSay = magics
    ? t('Materialise Magics colour: 5 bits each of red, green and blue from the lowest bit up; bit 15 set means that the triangle has the colour of the object. An extension, not part of STL.', 'Materialise Magics rengi: en düşük bitten başlayarak kırmızı, yeşil ve mavi için beşer bit; bit 15 açıksa üçgen nesnenin rengini taşır. Eklentidir, STL’in parçası değildir.')
    : t('Attribute byte count, zero in standard STL. VisCAM and SolidView keep a colour here: bit 15 set, then 5 bits each of blue, green and red from the lowest bit up.', 'Öznitelik byte sayısı, standart STL’de sıfırdır. VisCAM ve SolidView burada renk tutar: bit 15 açıktır, en düşük bitten başlayarak mavi, yeşil ve kırmızı için beşer bit.');
  const normalSay = t('Normal: three float32, a vector of length 1 that points out of the solid. This page compares it with the vertices, which run counter-clockwise when seen from outside.', 'Normal: üç float32; katının dışına bakan, uzunluğu 1 olan vektör. Bu sayfa onu, dışarıdan bakınca saat yönünün tersine dizilen köşelerle karşılaştırır.');
  const vertexSay = t('Vertex: x, y and z as float32. A corner shared by several triangles is stored again in each.', 'Köşe: float32 olarak x, y ve z. Birkaç üçgenin paylaştığı köşe her birinde yeniden yazılır.');

  B.group(W.title(stats));
  for (let i = 0, o = HEAD; i < listed; i++, o += REC) {
    const q = triangle(v, o);
    const c = checks[i]!;
    const name = t(`Triangle ${i + 1}`, `Üçgen ${i + 1}`);
    B.add(o, 12, 'dat', `${name} · normal`, `${W.xyz(q, 0)} · ${W.said[c]}`, normalSay);
    if (c === 'len' || c === 'off' || c === 'flip' || c === 'point' || !q.slice(0, 3).every(Number.isFinite)) B.bad('warn');
    for (let k = 1; k <= 3; k++) {
      B.add(o + 12 * k, 12, 'dat', `${name} · ${t(`vertex ${k}`, `köşe ${k}`)}`, W.xyz(q, 3 * k), vertexSay);
      if (!q.slice(3 * k, 3 * k + 3).every(Number.isFinite)) B.bad('warn');
    }
    const a = v.getUint16(o + 48, true);
    B.add(o + 48, 2, 'hdr', `${name} · ${t('attribute', 'öznitelik')}`, attribute(a), attrSay);
    if (a || magics) B.bits(bits);
  }
  if (whole > listed) {
    const o = HEAD + REC * listed;
    const w = W.wrong(stats.tally, before);
    B.add(o, end - o, 'dat', t('More triangles', 'Diğer üçgenler'), W.tri(whole - listed) + (w ? ' · ' + w : ''), t(`The first ${W.num(MAX_TRI)} triangles have fields of their own. The others are read and checked too, but shown as one block.`, `İlk ${W.num(MAX_TRI)} üçgenin kendi alanları vardır. Diğerleri de okunur ve denetlenir, ama tek blok olarak gösterilir.`));
    if (w) B.bad('warn');
  }
  if (scan < whole) B.partial(t(`Only the first ${W.num(MAX_SCAN)} of ${W.num(whole)} triangles were checked and measured.`, `${W.num(whole)} üçgenin yalnızca ilk ${W.num(MAX_SCAN)} tanesi denetlendi ve ölçüldü.`));
  if (whole) {
    const q = triangle(v, HEAD);
    B.step(HEAD, 12, t(`Read the normal of the first triangle at ${hx(HEAD)}: ${W.xyz(q, 0)}; ${W.said[checks[0]!]}.`, `${hx(HEAD)} konumundaki ilk üçgenin normalini oku: ${W.xyz(q, 0)}; ${W.said[checks[0]!]}.`));
    B.step(HEAD + 12, 36, t(`Read its three vertices: (${W.xyz(q, 3)}), (${W.xyz(q, 6)}) and (${W.xyz(q, 9)}).`, `Üç köşesini oku: (${W.xyz(q, 3)}), (${W.xyz(q, 6)}) ve (${W.xyz(q, 9)}).`));
    B.step(HEAD + 48, 2, t(`Read the attribute word: ${attribute(v.getUint16(HEAD + 48, true))}. The next triangle starts right after it, 50 bytes after this one.`, `Öznitelik sözcüğünü oku: ${attribute(v.getUint16(HEAD + 48, true))}. Sonraki üçgen hemen ardından, bundan 50 byte sonra başlar.`));
    const w = W.wrong(stats.tally);
    B.step(HEAD, end - HEAD, t(`Read every triangle the same way, ${W.num(stats.n)} in all. `, `Her üçgeni aynı biçimde oku, toplam ${W.num(stats.n)}. `) + W.box(stats)
      + (colours ? t(` Colour is set on ${W.tri(colours)}.`, ` ${W.num(colours)} üçgenin kendi rengi var.`) : '') + (w ? t(` Found: ${w}.`, ` Bulunan: ${w}.`) : ''));
  }
  if (!left) return;
  if (whole < count) {
    B.add(end, REC, 'dat', t(`Triangle ${whole + 1}, cut`, `Üçgen ${whole + 1}, kesik`), t(`${left} of 50 bytes`, `50 byte’ın ${left} byte’ı`));
    B.step(end, left, t(`Only ${size(t, left)} of the next triangle are here: the file is cut short.`, `Sonraki üçgenin yalnızca ${size(t, left)} kadarı var: dosya yarıda kesilmiş.`));
    return;
  }
  B.group(t('Trailing data', 'Sondaki veri'));
  B.add(end, left, 'dat', extra ? t('Triangles not counted', 'Sayılmayan üçgenler') : t('Trailing data', 'Sondaki veri'), by(left) + (extra ? ` · ${W.tri(extra)}` : ''), extra
    ? t('These bytes read as triangles, but the count in the header leaves them out: a reader that trusts the count drops them.', 'Bu byte’lar üçgen olarak okunuyor, ama başlıktaki sayı onları kapsamıyor: sayıya güvenen okuyucu bunları atlar.')
    : t('Bytes after the last triangle; STL has no place for them. Readers that recognise binary STL by its size may refuse the file.', 'Son üçgenden sonraki byte’lar; STL’de bunların yeri yoktur. İkili STL’i boyutundan tanıyan okuyucular dosyayı reddedebilir.'));
  if (!extra) B.trailing();
  B.step(end, left, extra ? t(`${W.tri(extra)} more follow that the count leaves out.`, `Ardından sayının kapsamadığı ${W.tri(extra)} daha geliyor.`) : t(`${size(t, left)} follow the last triangle: they are not part of the model.`, `Son üçgenden sonra ${size(t, left)} var: bunlar modelin parçası değil.`));
}

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
/** Three numbers of a statement as float32; what is missing or not a number is NaN. */
const three = (s: string) => {
  const x = s.trim().split(/\s+/);
  return [0, 1, 2].map((i) => (x[i] && NUMBER.test(x[i]!) ? Math.fround(Number(x[i])) : NaN));
};
/** Where a new statement starts inside a line, for files that put several on one. */
const INNER = /\s(?=facet\s+normal\b|outer\s+loop\b|vertex\s+[-+.\d]|end(?:loop|facet|solid)\b)/gi;

function ascii(b: Uint8Array, B: Builder) {
  const { t } = B;
  const W = words(B);
  const z = Math.min(b.length, MAX_TEXT);
  // one character per byte, so that positions in the text are offsets in the file
  const src = new TextDecoder('latin1').decode(b.subarray(0, z));
  const nl = src.includes('\n') ? '\n' : '\r';
  const stats = new Stats();
  const utf = (o: number, e: number) => new TextDecoder().decode(b.subarray(o, e)).trim();
  let q: number[] = [];
  let corners = -1; // vertices of the open facet, -1 outside of one
  let solids = 0;
  let open = false;
  let line = 0;
  let capAt = -1;
  let odd = 0; // lines with a problem, after the cap
  let tail = -1;
  let first: [number, number, number] | undefined; // facet line, first vertex line, end of the third
  let ended = -1;
  const add = (o: number, e: number, k: 'hdr' | 'dat' | 'str', name: string, val: string, desc = '', bad = false) => {
    if (capAt >= 0) return void (odd += bad ? 1 : 0);
    B.add(o, e - o, k, name, val, desc);
    if (bad) B.bad('warn');
  };
  const statement = (o: number, e: number) => {
    const s = src.slice(o, e).trim();
    const [word = ''] = s.toLowerCase().split(/\s/, 1);
    const at = o + src.slice(o, e).search(/\S|$/);
    if (!open && solids && word && word !== 'solid') {
      tail = o;
      return;
    }
    if (capAt < 0 && line >= MAX_TRI * 7) {
      capAt = o;
    }
    line++;
    const facet = t(`Facet ${stats.n + 1}`, `Yüz ${stats.n + 1}`);
    if (!word) return add(o, e, 'str', t('Blank line', 'Boş satır'), '');
    if (word === 'solid') {
      const name = utf(at + 5, e);
      const nested = open;
      open = true;
      solids++;
      if (capAt < 0) B.group(`solid${name ? ' · ' + name.slice(0, 60) : ''}`);
      return add(o, e, 'hdr', t('Start of the solid', 'Katının başlangıcı'), name || t('no name', 'adsız'), t('An ASCII STL starts with “solid” and an optional name. A file may hold several solids, one after another.', 'ASCII STL “solid” sözcüğü ve isteğe bağlı bir adla başlar. Bir dosyada art arda birkaç katı bulunabilir.') + (nested ? t(' The solid before it has no endsolid.', ' Önceki katının endsolid satırı yok.') : ''), nested);
    }
    if (word === 'endsolid') {
      open = false;
      ended = o;
      const cut = corners >= 0;
      corners = -1;
      return add(o, e, 'hdr', t('End of the solid', 'Katının sonu'), utf(at + 8, e) || t('no name', 'adsız'), t('Closes the solid; the name is repeated.', 'Katıyı kapatır; ad yinelenir.'), cut);
    }
    if (word === 'facet') {
      const n = three(s.replace(/^facet(\s+normal)?/i, ''));
      const nested = corners >= 0;
      q = n;
      corners = 0;
      first ??= [o, 0, 0];
      return add(o, e, 'dat', `${facet} · normal`, W.xyz(n, 0), t('A triangle starts with its normal, a vector of length 1 that points out of the solid. The result of the comparison with the vertices is on the endfacet line.', 'Üçgen, katının dışına bakan ve uzunluğu 1 olan normaliyle başlar. Köşelerle karşılaştırmanın sonucu endfacet satırındadır.'), nested || !n.every(Number.isFinite));
    }
    if (word === 'vertex') {
      const x = three(s.slice(6));
      const extra = corners < 0 || corners >= 3;
      if (!extra) q.push(...x);
      if (corners >= 0) corners++;
      if (stats.n === 0 && first) corners === 1 ? (first[1] = o) : corners === 3 ? (first[2] = e) : 0;
      return add(o, e, 'dat', `${facet} · ${t(`vertex ${Math.max(corners, 1)}`, `köşe ${Math.max(corners, 1)}`)}`, W.xyz(x, 0), t('Vertex: x, y and z as decimal text. The three run counter-clockwise when seen from outside.', 'Köşe: ondalık metin olarak x, y ve z. Üç köşe, dışarıdan bakınca saat yönünün tersine dizilir.'), extra || !x.every(Number.isFinite));
    }
    if (word === 'endfacet') {
      const n = corners;
      corners = -1;
      if (n !== 3) return add(o, e, 'hdr', `${facet} · ${t('end', 'son')}`, n < 0 ? t('no facet is open', 'açık bir yüz yok') : t(`${W.num(n)} ${n === 1 ? 'vertex' : 'vertices'}, a triangle needs 3`, `${W.num(n)} köşe var, üçgene 3 köşe gerekir`), '', true);
      const c = stats.add(q);
      return add(o, e, 'hdr', `${facet} · ${t('end', 'son')}`, t('normal ', 'normal ') + W.said[c], t('Closes the triangle. This page compares its normal with the vertices.', 'Üçgeni kapatır. Bu sayfa normali köşelerle karşılaştırır.'), c === 'len' || c === 'off' || c === 'flip' || c === 'point');
    }
    if (/^outer\s+loop$/i.test(s)) return add(o, e, 'hdr', t('Start of the vertices', 'Köşelerin başlangıcı'), 'outer loop');
    if (word === 'endloop') return add(o, e, 'hdr', t('End of the vertices', 'Köşelerin sonu'), 'endloop');
    add(o, e, 'dat', t('Unknown statement', 'Bilinmeyen ifade'), utf(o, Math.min(e, o + 400)), t('Not a word of ASCII STL.', 'ASCII STL sözcüklerinden biri değil.'), true);
  };
  const bom = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  if (bom) {
    B.group(t('Header', 'Başlık'));
    B.add(0, 3, 'sig', t('Byte order mark', 'Byte sırası işareti'), 'UTF-8');
  }
  for (let p = bom; p < z && tail < 0; ) {
    const e = src.indexOf(nl, p) + 1 || z;
    const s = src.slice(p, e);
    let from = p;
    for (const m of s.matchAll(INNER)) {
      const o = p + m.index + 1;
      // spaces at the start of a line belong to its first statement
      if (!src.slice(from, o).trim()) continue;
      statement(from, o);
      if (tail >= 0) break;
      from = o;
    }
    if (tail < 0) statement(from, e);
    p = e;
  }
  const end = tail < 0 ? b.length : tail;
  const wrong = odd ? t(`${W.num(odd)} ${odd === 1 ? 'line' : 'lines'} with a problem`, `${W.num(odd)} sorunlu satır`) : '';
  if (capAt >= 0) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(capAt, end - capAt, 'dat', t('More lines', 'Diğer satırlar'), by(end - capAt) + (wrong ? ' · ' + wrong : ''), t(`The first ${W.num(MAX_TRI * 7)} lines have fields of their own. The others are read and checked too, but shown as one block.`, `İlk ${W.num(MAX_TRI * 7)} satırın kendi alanları vardır. Diğerleri de okunur ve denetlenir, ama tek blok olarak gösterilir.`));
    if (wrong) B.bad('warn');
  }
  if (tail >= 0) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(tail, b.length - tail, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - tail), t('Bytes after endsolid that do not start another solid.', 'endsolid satırından sonra gelen ve yeni bir katı başlatmayan byte’lar.'));
    B.bad('warn');
    B.trailing();
  }
  if (z < b.length) B.partial(t(`Only the first ${size(t, z)} of the text were read, so the triangle count and the bounding box cover that part.`, `Metnin yalnızca ilk ${size(t, z)} kadarı okundu; üçgen sayısı ve sınırlayıcı kutu bu kısma aittir.`));
  else if (open || !solids) B.short(b.length);

  const l0 = src.indexOf(nl) + 1 || z;
  B.step(0, l0, t('Read the first word, “solid”: together with the facets after it, it says that this STL is text, not binary.', 'İlk sözcüğü oku, “solid”: ardından gelen yüzlerle birlikte, bu STL’in ikili değil metin olduğunu söyler.'));
  if (first) {
    const [o, v1, v3] = first;
    B.step(o, (src.indexOf(nl, o) + 1 || z) - o, t(`Read the first facet at ${hx(o)}: its line gives the normal.`, `${hx(o)} konumundaki ilk yüzü oku: satırı normali verir.`));
    if (v3 > v1) B.step(v1, v3 - v1, t('Read its three vertices between outer loop and endloop. Each number is text, so a triangle takes far more than the 50 bytes of binary STL.', 'outer loop ile endloop arasındaki üç köşesini oku. Her sayı metindir; bu yüzden bir üçgen, ikili STL’deki 50 byte’tan çok daha fazla yer tutar.'));
    const w = W.wrong(stats.tally);
    B.step(o, end - o, t(`Read the other facets up to the end. The file stores no count; there are ${W.tri(stats.n)}. `, `Diğer yüzleri sona kadar oku. Dosya sayı saklamaz; içinde ${W.tri(stats.n)} var. `) + W.box(stats) + (w ? t(` Found: ${w}.`, ` Bulunan: ${w}.`) : ''));
  }
  if (z < b.length) return;
  if (open || ended < 0) B.step(b.length - 1, 1, t('The text ends without endsolid: the file is cut short.', 'Metin endsolid olmadan bitiyor: dosya yarıda kesilmiş.'));
  else B.step(ended, end - ended, t('endsolid closes the model.', 'endsolid modeli kapatır.') + (solids > 1 ? t(` The file holds ${W.num(solids)} solids.`, ` Dosyada ${W.num(solids)} katı var.`) : ''));
}
