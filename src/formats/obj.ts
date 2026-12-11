import { by } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const MAX_LINES = 20_000;
const KEYWORD = /^(?:#.*|(?:v|vt|vn|vp|f|l|p|o|g|s|mtllib|usemtl)(?:[ \t].*)?)$/;

/** Wavefront OBJ: plain text whose first lines are comments or OBJ statements, with at least one vertex. */
export function objMatch(b: Uint8Array) {
  const head = b.subarray(0, 4096);
  if (head.some((x) => x < 9 || (x > 13 && x < 32))) return false;
  const lines = new TextDecoder().decode(head).split(/\r?\n/);
  if (lines.length > 1) lines.pop(); // the last line may be cut at 4 KiB
  const used = lines.map((l) => l.trim()).filter(Boolean);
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

export function obj(b: Uint8Array, B: Builder) {
  const { t } = B;
  const S = STATEMENT(t);
  const dec = new TextDecoder();
  const count: Record<string, number> = {};
  B.group(t('Header', 'Başlık'));
  let p = 0;
  for (let n = 0; p < b.length; n++) {
    let e = b.indexOf(10, p);
    e = e < 0 ? b.length : e + 1;
    if (n >= MAX_LINES) {
      B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
      B.add(p, b.length - p, 'dat', t('More lines', 'Diğer satırlar'), by(b.length - p), t('Lines after the first 20 000 are not mapped one by one.', 'İlk 20 000 satırdan sonrakiler tek tek eşlenmez.'));
      break;
    }
    const line = dec.decode(b.subarray(p, e)).replace(/\r?\n$/, '');
    const word = /^\s*(\S+)/.exec(line)?.[1] ?? '';
    const rest = line.trim().slice(word.length).trim();
    if (word === 'o' || word === 'g') B.group(`${S[word]![0]} · ${rest}`);
    if (!word) B.add(p, e - p, 'str', t('Blank line', 'Boş satır'), '');
    else if (word.startsWith('#')) B.add(p, e - p, 'str', t('Comment', 'Yorum'), line.slice(line.indexOf('#') + 1).trim());
    else {
      const [name, desc] = S[word] ?? [t('Statement', 'İfade'), t('A statement this site does not describe.', 'Bu sitenin açıklamadığı bir ifade.')];
      const k = (count[word] = (count[word] ?? 0) + 1);
      const num = word === 'v' || word === 'vt' || word === 'vn' || word === 'f' ? ` ${k}` : '';
      B.add(p, e - p, word === 'o' || word === 'g' ? 'hdr' : word === 'mtllib' || word === 'usemtl' ? 'str' : 'dat', name + num, rest, k === 1 ? desc : '');
    }
    p = e;
  }
}
