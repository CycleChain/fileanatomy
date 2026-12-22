import { at, badAt, badFloat, by, float, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size, type Builder } from '../core/model';
import { nums } from './bmp';

const MAX_VIEWS = 10_000;
const JSON_CHUNK = 0x4e4f534a;
/** JSON bytes searched for the asset member, which may stand anywhere in the object. */
const MAX_ASSET_SCAN = 16 << 20;

/** GLB (binary glTF) magic with container version 2 or 1, or a JSON .gltf whose top-level object has asset.version. */
export function gltfMatch(b: Uint8Array) {
  if (at(b, 0, 'glTF')) return b.length >= 12 && (b[4] === 2 || (b[4] === 1 && !b[5] && !b[6] && !b[7]));
  const text = (o: number, e: number) => new TextDecoder().decode(b.subarray(o, e));
  if (!/^\s*\{/.test(text(0, 256))) return false;
  const z = Math.min(b.length, MAX_ASSET_SCAN);
  // the plain search is far cheaper than the walk, and most JSON files end here
  if (!text(0, z).includes('"asset"')) return false;
  const asset = members(b, 0, z)?.list.find((m) => m.key === 'asset');
  const version = asset && members(b, asset.o, asset.e)?.list.find((m) => m.key === 'version');
  return !!version && /^"version"\s*:\s*"[12]\./.test(text(version.o, version.e));
}

interface Member {
  key: string;
  o: number;
  e: number;
}

/** Top-level members of the JSON object in [p, z): each from its key to just before the next key. */
function members(b: Uint8Array, p: number, z: number): { open: number; list: Member[]; close: number } | null {
  while (p < z && b[p] !== 0x7b) p++;
  if (p >= z) return null;
  const open = p;
  const list: Member[] = [];
  let depth = 0;
  let close = -1;
  for (let i = p; i < z; i++) {
    const c = b[i]!;
    if (c === 0x22) {
      const s = i;
      for (i++; i < z && b[i] !== 0x22; i++) if (b[i] === 0x5c) i++;
      if (depth === 1) {
        // a string at depth 1 followed by a colon is a key
        let k = i + 1;
        while (k < z && (b[k] === 0x20 || b[k] === 0x0a || b[k] === 0x0d || b[k] === 0x09)) k++;
        if (b[k] === 0x3a) {
          if (list.length) list[list.length - 1]!.e = s;
          list.push({ key: new TextDecoder().decode(b.subarray(s + 1, i)), o: s, e: z });
        }
      }
    } else if (c === 0x7b || c === 0x5b) depth++;
    else if (c === 0x7d || c === 0x5d) {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) return { open, list, close: z };
  if (list.length) list[list.length - 1]!.e = close;
  return { open, list, close };
}

const TOP = (t: T): Record<string, string> => ({
  asset: t('Asset: glTF version, generator and copyright.', 'Varlık: glTF sürümü, üretici ve telif bilgisi.'),
  scene: t('Index of the scene to show by default.', 'Varsayılan olarak gösterilecek sahnenin dizini.'),
  scenes: t('Scenes: lists of root node indexes.', 'Sahneler: kök düğüm dizinlerinin listeleri.'),
  nodes: t('Nodes: the hierarchy, with transforms and the mesh, camera or skin each one carries.', 'Düğümler: dönüşümleri ve her birinin taşıdığı ağ, kamera ya da deriyle hiyerarşi.'),
  meshes: t('Meshes: primitives with attribute accessors (POSITION, NORMAL, TEXCOORD_0...), indices and material.', 'Ağlar: öznitelik erişimcileri (POSITION, NORMAL, TEXCOORD_0...), dizinleri ve malzemesiyle ilkeller.'),
  materials: t('Materials: PBR metallic-roughness parameters and textures.', 'Malzemeler: PBR metal-pürüzlülük parametreleri ve dokular.'),
  accessors: t('Accessors: typed views of buffer data (component type, count, VEC3...), with min and max.', 'Erişimciler: arabellek verisinin türlü görünümleri (bileşen türü, sayı, VEC3...), en küçük ve en büyük değerlerle.'),
  bufferViews: t('Buffer views: byte ranges of a buffer, with stride and target (vertex or index data).', 'Arabellek görünümleri: bir arabelleğin byte aralıkları, adım ve hedef (köşe ya da dizin verisi) ile.'),
  buffers: t('Buffers: binary data; in a GLB the first buffer is the BIN chunk.', 'Arabellekler: ikili veri; GLB’de ilk arabellek BIN bloğudur.'),
  textures: t('Textures: an image and a sampler.', 'Dokular: bir görsel ve bir örnekleyici.'),
  images: t('Images: PNG or JPEG by URI or by buffer view.', 'Görseller: URI ya da arabellek görünümüyle PNG veya JPEG.'),
  samplers: t('Samplers: filtering and wrapping modes.', 'Örnekleyiciler: filtreleme ve sarma kipleri.'),
  animations: t('Animations: channels and samplers that drive node properties.', 'Animasyonlar: düğüm özelliklerini süren kanallar ve örnekleyiciler.'),
  skins: t('Skins: joints and inverse bind matrices.', 'Deriler: eklemler ve ters bağlama matrisleri.'),
  cameras: t('Cameras: perspective or orthographic projection.', 'Kameralar: perspektif ya da ortografik izdüşüm.'),
  extensionsUsed: t('Extensions this file uses.', 'Bu dosyanın kullandığı uzantılar.'),
});
/** glTF 1.0: what differs from 2.0, where members refer to each other by index. */
const TOP1 = (t: T): Record<string, string> => ({
  ...TOP(t),
  scene: t('ID of the scene to show by default.', 'Varsayılan olarak gösterilecek sahnenin kimliği.'),
  scenes: t('Scenes: lists of root node IDs. In glTF 1.0 the top-level collections are dictionaries, and objects refer to each other by ID, not by index.', 'Sahneler: kök düğüm kimliklerinin listeleri. glTF 1.0’da üst düzey koleksiyonlar sözlüktür; nesneler birbirini dizinle değil, kimlikle gösterir.'),
  nodes: t('Nodes: the hierarchy, with transforms and the meshes, camera or skin each one carries.', 'Düğümler: dönüşümleri ve her birinin taşıdığı ağlar, kamera ya da deriyle hiyerarşi.'),
  materials: t('Materials: the technique each one uses and the values for its parameters.', 'Malzemeler: her birinin kullandığı teknik ve parametrelerine verdiği değerler.'),
  techniques: t('Techniques: how a material is drawn, with a shader program, its parameters, attributes and uniforms, and the GL states.', 'Teknikler: bir malzemenin nasıl çizildiği; gölgelendirici programı, parametreleri, öznitelikleri ve uniform’ları, GL durumlarıyla.'),
  programs: t('Programs: a vertex shader and a fragment shader used together.', 'Programlar: birlikte kullanılan bir köşe ve bir parça gölgelendiricisi.'),
  shaders: t('Shaders: GLSL source, by URI or, in a binary file, by buffer view.', 'Gölgelendiriciler: URI ile ya da ikili dosyada arabellek görünümüyle verilen GLSL kaynağı.'),
  images: t('Images: by URI or, in a binary file, by buffer view.', 'Görseller: URI ile ya da ikili dosyada arabellek görünümüyle.'),
  buffers: t('Buffers: binary data. In a binary file, the buffer with the ID binary_glTF is the body after the JSON.', 'Arabellekler: ikili veri. İkili dosyada kimliği binary_glTF olan arabellek, JSON’dan sonraki gövdedir.'),
});
/** Top-level members of glTF 1.0 that are dictionaries of ID to object. */
const DICT = ['accessors', 'animations', 'buffers', 'bufferViews', 'cameras', 'images', 'materials', 'meshes', 'nodes', 'programs', 'samplers', 'scenes', 'shaders', 'skins', 'techniques', 'textures'];
const COMPONENT: Record<number, string> = { 5120: 'byte', 5121: 'ubyte', 5122: 'short', 5123: 'ushort', 5125: 'uint', 5126: 'float' };

/** The JSON object in [p, z), one field per top-level member; returns the parsed JSON when it is valid. A faulty text is marked unless it is only `cut` short. In a `v1` container asset is optional. */
function json(b: Uint8Array, p: number, z: number, B: Builder, cut: boolean, v1 = false) {
  const { t } = B;
  const m = members(b, p, z);
  let doc: Record<string, unknown> | null = null;
  let q = z;
  while (q > p && (b[q - 1] === 0 || b[q - 1] === 0x20)) q--;
  try {
    doc = JSON.parse(new TextDecoder().decode(b.subarray(p, q)));
  } catch {
    // invalid or cut JSON: members are still mapped, without summaries
  }
  const wrong = cut ? '' : !m || !doc ? t(' · not a valid JSON object', ' · geçerli bir JSON nesnesi değil') : typeof obj(doc.asset).version !== 'string' && !(v1 && doc.asset === undefined) ? t(' · no asset.version', ' · asset.version yok') : '';
  if (!m) {
    B.add(p, z - p, 'str', 'JSON', by(z - p) + wrong);
    if (wrong) B.bad('error');
    return doc;
  }
  if (m.open > p) B.add(p, m.open - p, 'str', t('Whitespace', 'Boşluk'), by(m.open - p));
  B.add(m.open, (m.list[0]?.o ?? m.close) - m.open, 'str', t('Object start', 'Nesne başlangıcı'), '{' + wrong);
  if (wrong) B.bad('error');
  const one = v1 || isV1(doc);
  const D = one ? TOP1(t) : TOP(t);
  for (const x of m.list) {
    const v = doc?.[x.key];
    const ids = one && DICT.includes(x.key) && !Array.isArray(v) ? Object.keys(obj(v)) : null;
    const val = ids ? t(`${ids.length} item${ids.length === 1 ? '' : 's'}`, `${ids.length} öğe`) + (ids.length ? `: ${ids.slice(0, 20).join(', ')}` : '') : Array.isArray(v) ? t(`${v.length} item${v.length === 1 ? '' : 's'}`, `${v.length} öğe`) : v && typeof v === 'object' ? Object.entries(v).map(([k, w]) => `${k}: ${word(t, w, '…')}`).join(', ') : v === undefined ? '' : word(t, v, 'null');
    B.add(x.o, x.e - x.o, 'str', x.key, val, Object.hasOwn(D, x.key) ? D[x.key] : '');
  }
  if (m.close < z) B.add(m.close, z - m.close, 'str', t('Object end', 'Nesne sonu'), '}' + (z - m.close > 1 ? t(' and padding', ' ve dolgu') : ''));
  return doc;
}

export function gltf(b: Uint8Array, B: Builder) {
  const { t } = B;
  if (!at(b, 0, 'glTF')) {
    B.group('JSON');
    // the top-level object never closes: the text was cut
    const cut = members(b, 0, b.length)?.close === b.length;
    walk(b, 0, b.length, json(b, 0, b.length, B, cut), null, 0, B);
    if (cut) B.short(b.length);
    return;
  }
  const r = reader(b, true);
  B.group(t('GLB header', 'GLB başlığı'));
  B.add(0, 4, 'sig', t('Magic', 'Sihirli değer'), 'glTF');
  if (b.length < 12) return;
  if (r.u32(4) === 1) return glb1(b, B);
  B.add(4, 4, 'hdr', t('Version', 'Sürüm'), r.u32(4));
  const len = r.u32(8);
  B.add(8, 4, 'len', t('Length', 'Uzunluk'), by(len) + (len !== b.length ? t(' · file is ' + b.length, ' · dosya ' + b.length) : ''), t('Total length of the file, header and chunks included.', 'Başlık ve bloklar dahil dosyanın toplam uzunluğu.'));
  // shorter than the file: the rest is appended data; longer: the file was cut
  if (len > b.length) B.bad(true);
  // no room for a chunk header, so no JSON, which every GLB needs
  else if (len < 12 || (len < 20 && b.length >= 20)) B.bad('error');
  if (b.length < 20) B.short(b.length);
  const stop = len >= 12 && len < b.length ? len : b.length;
  let doc: Record<string, unknown> | null = null;
  let doc0: Record<string, unknown> | null = null;
  let p = 12;
  for (let n = 0; p + 8 <= stop && n < 64; n++) {
    const cl = r.u32(p);
    const ty = r.u32(p + 4);
    const name = ty === JSON_CHUNK ? 'JSON' : ty === 0x004e4942 ? 'BIN' : hx(ty);
    B.group(t(`${name} chunk`, `${name} bloğu`));
    B.add(p, 4, 'len', t('Chunk length', 'Blok uzunluğu'), by(cl), t('Length of the chunk data, a multiple of 4.', 'Blok verisinin uzunluğu, 4’ün katı.'));
    if (p + 8 + cl > b.length) B.bad(true);
    else if (p + 8 + cl > stop || (n === 0 && !cl && ty === JSON_CHUNK)) B.bad('error');
    else if (cl % 4) B.bad('warn');
    B.add(p + 4, 4, 'sig', t('Chunk type', 'Blok türü'), name, t('JSON (0x4E4F534A) holds the scene description; BIN (0x004E4942) the binary buffer.', 'JSON (0x4E4F534A) sahne tanımını, BIN (0x004E4942) ikili arabelleği taşır.'));
    if (n === 0 && ty !== JSON_CHUNK) B.bad('error');
    const d = p + 8;
    const e = Math.min(d + cl, stop);
    if (name === 'JSON') doc = e > d ? json(b, d, e, B, e < d + cl) : null;
    else if (name === 'BIN') bin(b, d, e, doc, B);
    else if (e > d) B.add(d, e - d, 'dat', t('Chunk data', 'Blok verisi'), by(cl));
    if (n === 0) doc0 = doc;
    p = d + cl;
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p));
    B.trailing?.();
  }
  glbTour(b, doc0, B);
}

/** glTF 1.0 in its container of the KHR_binary_glTF extension: a 20-byte header, the JSON, then the body that buffer “binary_glTF” stands for. */
function glb1(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = r.u32(8);
  B.add(4, 4, 'hdr', t('Version', 'Sürüm'), 1, t('Version 1 of the container: the KHR_binary_glTF extension of glTF 1.0. It has no chunks.', 'Kabın 1. sürümü: glTF 1.0’ın KHR_binary_glTF uzantısı. Blokları yoktur.'));
  B.add(8, 4, 'len', t('Length', 'Uzunluk'), by(len) + (len !== b.length ? t(' · file is ' + b.length, ' · dosya ' + b.length) : ''), t('Total length of the file: header, JSON content and binary body.', 'Dosyanın toplam uzunluğu: başlık, JSON içeriği ve ikili gövde.'));
  if (len > b.length) B.bad(true);
  else if (len < 20) B.bad('error');
  if (b.length < 20) {
    B.short(b.length);
    glb1Tour(b, null, B);
    return;
  }
  const stop = len >= 20 && len < b.length ? len : b.length;
  const cl = r.u32(12);
  const de = 20 + cl;
  const e = Math.min(de, stop);
  B.add(12, 4, 'len', t('Content length', 'İçerik uzunluğu'), by(cl), t('Length of the JSON that follows the header, more than 0. Spaces at its end bring the body to a multiple of 4.', 'Başlıktan sonraki JSON’un uzunluğu, 0’dan büyük. Sonundaki boşluklar gövdeyi 4’ün katına getirir.'));
  if (de > b.length) B.bad(true);
  else if (!cl || de > stop) B.bad('error');
  else if (de < stop && cl % 4) B.bad('warn');
  const fmt = r.u32(16);
  B.add(16, 4, 'hdr', t('Content format', 'İçerik biçimi'), fmt === 0 ? '0 · JSON' : fmt, t('0 = JSON, the only one defined.', '0 = JSON, tanımlı tek değer.'));
  if (fmt) B.bad('error');
  let doc: Obj | null = null;
  if (e > 20) {
    B.group(t('JSON content', 'JSON içeriği'));
    if (fmt) B.add(20, e - 20, 'dat', t('Content', 'İçerik'), by(e - 20));
    else doc = json(b, 20, e, B, e < de, true);
  }
  if (e < stop) {
    B.group(t('Binary body', 'İkili gövde'));
    bin(b, e, stop, doc, B, true);
  }
  if (stop < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(stop, b.length - stop, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - stop));
    B.trailing?.();
  }
  glb1Tour(b, doc, B);
}

/** A JSON value in a few words: `or` stands for one that is missing or an object, and 1e999 reads as infinite. */
const word = (t: T, v: unknown, or: string) => (v === undefined || v === null || typeof v === 'object' ? or : typeof v === 'number' ? float(t, v) : String(v));

/** The binary buffer, a BIN chunk or a `v1` body: each buffer view in it named by what reads it. Collections are arrays in 2.0 and dictionaries in 1.0; both are read by key. */
function bin(b: Uint8Array, d: number, e: number, doc: Obj | null, B: Builder, v1 = false) {
  const { t } = B;
  const col = (v: unknown): [string, Obj][] => (v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => [k, obj(x)]) : []);
  const views = col(doc?.bufferViews).filter(([, v]) => (v1 ? v.buffer === 'binary_glTF' : (v.buffer ?? 0) === 0) && uint(v.byteOffset) >= 0 && uint(v.byteLength) > 0) as [string, { byteOffset?: number; byteLength: number }][];
  const accessors = new Map(col(doc?.accessors));
  const label = new Map<string, string[]>();
  const tag = (view: unknown, what: string) => {
    const l = label.get(String(view)) ?? [];
    l.push(what);
    label.set(String(view), l);
  };
  const use = (acc: unknown, what: string) => {
    const a = acc === undefined ? undefined : accessors.get(String(acc));
    if (a?.bufferView !== undefined) tag(a.bufferView, `${what} (${word(t, a.count, '?')} × ${word(t, a.type, '?')} ${COMPONENT[a.componentType as number] ?? '?'})`);
  };
  for (const [id, m] of col(doc?.meshes))
    for (const pr of list(m.primitives).map(obj)) {
      for (const [k, v] of Object.entries(obj(pr.attributes))) use(v, `${word(t, m.name, 'mesh ' + id)} · ${k}`);
      use(pr.indices, `${word(t, m.name, 'mesh ' + id)} · ${t('indices', 'dizinler')}`);
    }
  const code = new Set<string>();
  if (v1) {
    for (const [id, x] of col(doc?.animations)) for (const [k, v] of Object.entries(obj(x.parameters))) use(v, `${id} · ${k}`);
    for (const [id, x] of col(doc?.skins)) use(x.inverseBindMatrices, `${id} · inverseBindMatrices`);
    const ext = (x: Obj) => obj(obj(x.extensions).KHR_binary_glTF);
    for (const [id, x] of col(doc?.shaders)) {
      if (ext(x).bufferView === undefined) continue;
      tag(ext(x).bufferView, `${id} · ${stage(x.type, t)}`);
      code.add(String(ext(x).bufferView));
    }
    for (const [id, x] of col(doc?.images)) if (ext(x).bufferView !== undefined) tag(ext(x).bufferView, `${id} · ${word(t, ext(x).mimeType, t('image', 'görsel'))}`);
  }
  // glTF 1.0 does not rule such values out
  const bad = v1 ? [] : badFloats(b, d, e, doc, new Map(views));
  let first = true;
  for (const [id, v] of views.slice(0, MAX_VIEWS)) {
    const o = d + (v.byteOffset ?? 0);
    if (o < d || o >= e) continue;
    const mine = bad.filter(([, x]) => x >= o && x < o + v.byteLength).map(([acc, x]) => t(`accessor ${acc}: `, `erişimci ${acc}: `) + badAt(t, x));
    B.add(o, Math.min(v.byteLength, e - o), code.has(id) ? 'str' : 'dat', t(`Buffer view ${id}`, `Arabellek görünümü ${id}`), [...mine, ...(label.get(id) ?? [by(v.byteLength)])].join(', '), !first ? '' : v1 ? t('Bytes one buffer view covers, named by the meshes, animations, skins, shaders and images that read them.', 'Bir arabellek görünümünün kapsadığı byte’lar; onları okuyan ağlar, animasyonlar, deriler, gölgelendiriciler ve görsellerle adlandırılır.') : t('Bytes one buffer view covers, named by the accessors and mesh attributes that read them.', 'Bir arabellek görünümünün kapsadığı byte’lar; onları okuyan erişimciler ve ağ öznitelikleriyle adlandırılır.'));
    if (mine.length) B.bad('warn');
    first = false;
  }
  // the builder fills what no view covers (padding, unused bytes) only as gaps, so map them here
  const cover = views.map(([, v]) => [d + (v.byteOffset ?? 0), d + (v.byteOffset ?? 0) + v.byteLength] as const).sort((x, y) => x[0] - y[0]);
  let p = d;
  for (const [o, z] of cover) {
    if (o > p) B.add(p, Math.min(o, e) - p, 'dat', t('Buffer data', 'Arabellek verisi'), by(Math.min(o, e) - p));
    p = Math.max(p, Math.min(z, e));
  }
  if (p < e) B.add(p, e - p, 'dat', t('Buffer data', 'Arabellek verisi'), by(e - p));
}
const PARTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
/** Float accessors listed at most as holding a bad value; more of them say nothing new. */
const MAX_BAD = 1000;

/** The float accessors of a glTF 2.0 buffer in [d, e) that hold an infinite or NaN value, which the specification forbids in attribute, morph, skin and animation data, each with the place of its first one. */
function badFloats(b: Uint8Array, d: number, e: number, doc: Obj | null, views: Map<string, Obj>) {
  const out: [number, number][] = [];
  // accessors may share bytes, so a hostile file could make this read the buffer once for each of them
  let left = 4 * (e - d);
  // only the matrices of a skin's joints are bound by the rule, not the ones after them; of skins that share an accessor the one with the most joints counts
  const joints = new Map(list(doc?.skins).map(obj).map((s) => [s.inverseBindMatrices, list(s.joints).length] as const).sort((x, y) => x[1] - y[1]));
  list(doc?.accessors).map(obj).forEach((a, i) => {
    const w = (PARTS[a.type as string] ?? 0) * 4;
    const scan = (view: unknown, at: unknown, count: unknown, packed: boolean) => {
      const v = views.get(String(view));
      const n = Math.min(uint(count), joints.get(i) ?? Infinity);
      if (!v || a.componentType !== 5126 || !w || uint(at) < 0) return false;
      const o = d + uint(v.byteOffset);
      const z = Math.min(e, o + uint(v.byteLength));
      const step = packed ? w : Math.max(w, uint(v.byteStride));
      for (let k = 0, p = o + uint(at); k < n && p + w <= z && left > 0; k++, p += step, left -= w) {
        const x = badFloat(b, p, p + w);
        if (x >= 0) return out.push([i, x]) > 0;
      }
      return false;
    };
    if (out.length >= MAX_BAD || scan(a.bufferView, a.byteOffset, a.count, false)) return;
    const s = obj(a.sparse);
    if (a.sparse) scan(obj(s.values).bufferView, obj(s.values).byteOffset, s.count, true);
  });
  return out;
}

/** The two shader stages glTF 1.0 allows, by their GL constants. */
const stage = (type: unknown, t: T) => (type === 35633 ? t('vertex shader', 'köşe gölgelendiricisi') : type === 35632 ? t('fragment shader', 'parça gölgelendiricisi') : t('shader', 'gölgelendirici'));

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isV1 = (doc: Obj | null) => /^1\./.test(String(obj(doc?.asset).version));
const isIdx = (v: unknown, n: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
/** A byte offset from the JSON: absent is 0, anything but a whole number from 0 up is -1. */
const uint = (v: unknown) => (v === undefined ? 0 : Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : -1);
/** A value as JSON, where a number too large for a float64 (1e999) is said in words: JSON.stringify makes it null. */
const text = (t: T, v: unknown) => (JSON.stringify(v, (_, x) => (x === Infinity || x === -Infinity ? '\0∞' : x)) ?? String(v)).replaceAll('"\\u0000∞"', float(t, Infinity));
const clip = (s: string) => (s.length > 60 ? s.slice(0, 60) + '…' : s);
const F_EN = new Intl.NumberFormat('en', { maximumSignificantDigits: 7 });
const F_TR = new Intl.NumberFormat('tr', { maximumSignificantDigits: 7 });
const coord = (t: T, x: number) => float(t, x, '', (y) => t(F_EN.format(y), F_TR.format(y)).replace('-', '−'));

interface Bin {
  d: number;
  cl: number;
  stop: number;
}

/** The GLB read order: header, the JSON chunk header, the BIN chunk header, then the JSON from the scene down to the first vertex. */
function glbTour(b: Uint8Array, doc: Obj | null, B: Builder) {
  const { t } = B;
  const num = nums(t);
  const r = reader(b, true);
  const len = b.length;
  const ver = r.u32(4);
  const total = r.u32(8);
  B.step(0, 8, ver === 2
    ? t('Check the magic “glTF” and the container version: 2, the only one the format defines.', '“glTF” sihirli değerini ve kap sürümünü denetle: 2, biçimin tanımladığı tek sürüm.')
    : t(`Check the magic “glTF” and the container version: ${num(ver)}. The format defines only version 2, so a reader has no layout to follow and stops.`, `“glTF” sihirli değerini ve kap sürümünü denetle: ${num(ver)}. Biçim yalnızca 2. sürümü tanımlar; okuyucunun izleyeceği bir düzen yok, durur.`));
  if (ver !== 2) return;
  const stop = total >= 12 && total < len ? total : len;
  B.step(8, 4, total === len
    ? t(`Read the total length: ${size(t, total)}, the same as the file.`, `Toplam uzunluğu oku: ${size(t, total)}; dosyayla aynı.`)
    : total > len
      ? t(`Read the total length: ${size(t, total)}, but the file has ${size(t, len)}: it was cut, and ${size(t, total - len)} ${total - len === 1 ? 'is' : 'are'} missing.`, `Toplam uzunluğu oku: ${size(t, total)}, ama dosya ${size(t, len)}: dosya kesilmiş, ${size(t, total - len)} eksik.`)
      : total < 12
        ? t(`Read the total length: ${size(t, total)}, less than the 12-byte header itself, so the value is wrong. Read on to the end of the file.`, `Toplam uzunluğu oku: ${size(t, total)}; 12 byte’lık başlığın kendisinden bile kısa, yani değer yanlış. Dosyanın sonuna kadar oku.`)
        : t(`Read the total length: ${size(t, total)}, less than the file’s ${size(t, len)}. The GLB ends at ${hx(total)}; the ${size(t, len - total)} after it ${len - total === 1 ? 'is' : 'are'} not part of it.`, `Toplam uzunluğu oku: ${size(t, total)}; dosyanın ${size(t, len)} uzunluğundan kısa. GLB ${hx(total)} konumunda biter; sonraki ${size(t, len - total)} ona ait değil.`));
  if (stop < 20) {
    B.step(Math.min(12, len - 1), Math.max(1, stop - 12), t(`The GLB ends at ${hx(stop)}, before chunk 0’s 8-byte header: there is no JSON, so a reader stops.`, `GLB ${hx(stop)} konumunda, 0. bloğun 8 byte’lık başlığından önce bitiyor: JSON yok, okuyucu durur.`));
    return;
  }
  const cl = r.u32(12);
  const isJson = r.u32(16) === JSON_CHUNK;
  const de = 20 + cl;
  B.step(12, 8, t(`Read chunk 0’s header: length ${num(cl)}, type ${isJson ? 'JSON' : hx(r.u32(16))}.`, `0. bloğun başlığını oku: uzunluk ${num(cl)}, tür ${isJson ? 'JSON' : hx(r.u32(16))}.`) + (!isJson
    ? t(' The format requires chunk 0 to be JSON, so a reader stops.', ' Biçim 0. bloğun JSON olmasını ister; okuyucu durur.')
    : t(` The text runs from 0x14 to 0x14 + ${num(cl)} = ${hx(de)}`, ` Metin 0x14 konumundan başlar, 0x14 + ${num(cl)} = ${hx(de)} konumunda biter`)
      + (de > stop ? t(`, but the GLB ends at ${hx(stop)}: the JSON is cut.`, `; ama GLB ${hx(stop)} konumunda bitiyor: JSON kesilmiş.`) : '.')
      + (cl % 4 ? t(` The format requires chunk lengths in multiples of 4, and ${num(cl)} is not one.`, ` Biçim blok uzunluklarının 4’ün katı olmasını ister; ${num(cl)} değil.`) : '')));
  if (!isJson) return;
  let bin: Bin | null = null;
  if (de < stop && de + 8 > stop) B.step(de, stop - de, t(`Look for chunk 1 at ${hx(de)}: only ${size(t, stop - de)} of its 8-byte header ${stop - de === 1 ? 'is' : 'are'} here, so there is no BIN chunk.`, `1. bloğu ${hx(de)} konumunda ara: 8 byte’lık başlığının yalnızca ${size(t, stop - de)} burada; BIN bloğu yok.`));
  else if (de < stop) {
    const bl = r.u32(de);
    const isBin = r.u32(de + 4) === 0x004e4942;
    const bd = de + 8;
    const bde = bd + bl;
    B.step(de, 8, t(`Skip the JSON to chunk 1 at ${hx(de)}: length ${num(bl)}, type ${isBin ? 'BIN' : hx(r.u32(de + 4))}.`, `JSON’u atlayıp ${hx(de)} konumundaki 1. bloğa geç: uzunluk ${num(bl)}, tür ${isBin ? 'BIN' : hx(r.u32(de + 4))}.`) + (!isBin
      ? t(' The format says readers ignore chunks of unknown type, and only chunk 1 can be BIN, so this file has no BIN chunk.', ' Biçime göre okuyucular bilinmeyen türdeki blokları yok sayar ve BIN yalnızca 1. blok olabilir; bu dosyada BIN bloğu yok.')
      : t(` Its data runs from ${hx(bd)} to ${hx(bd)} + ${num(bl)} = ${hx(bde)}`, ` Verisi ${hx(bd)} konumundan başlar, ${hx(bd)} + ${num(bl)} = ${hx(bde)} konumunda biter`)
        + (bde > stop ? t(`, but the GLB ends at ${hx(stop)}: the chunk is cut.`, `; ama GLB ${hx(stop)} konumunda bitiyor: blok kesilmiş.`) : bde === len ? t(', the end of the file.', '; bu, dosyanın sonu.') : '.')));
    if (isBin) bin = { d: bd, cl: bl, stop };
  }
  if (Math.min(de, stop) <= 20) {
    B.step(12, 8, t('No byte of chunk 0’s JSON text is in the file, so a reader has nothing to parse and stops.', '0. bloğun JSON metninden dosyada tek byte yok; okuyucunun ayrıştıracağı bir şey kalmaz, durur.'));
    return;
  }
  walk(b, 20, Math.min(de, stop), doc, bin, 2, B);
}

/** The read order of the 1.0 container: the 20-byte header, then the JSON and what it points to in the body. */
function glb1Tour(b: Uint8Array, doc: Obj | null, B: Builder) {
  const { t } = B;
  const num = nums(t);
  const r = reader(b, true);
  const len = b.length;
  const total = r.u32(8);
  B.step(0, 8, t('Check the magic “glTF” and the container version: 1, the KHR_binary_glTF extension of glTF 1.0. glTF 2.0 replaced it with a chunked container, version 2.', '“glTF” sihirli değerini ve kap sürümünü denetle: 1, glTF 1.0’ın KHR_binary_glTF uzantısı. glTF 2.0 onun yerine bloklu bir kap, 2. sürümü getirdi.'));
  B.step(8, 4, t(`Read the total length: ${size(t, total)}; the file has ${size(t, len)}.`, `Toplam uzunluğu oku: ${size(t, total)}; dosya ${size(t, len)}.`) + (total > len ? t(' The file was cut.', ' Dosya kesilmiş.') : total < 20 ? t(' That is less than the 20-byte header, so the value is wrong.', ' Bu, 20 byte’lık başlıktan bile kısa; değer yanlış.') : total < len ? t(` The bytes from ${hx(total)} on are not part of the asset.`, ` ${hx(total)} konumundan sonrası varlığa ait değil.`) : ''));
  if (len < 20) return;
  const cl = r.u32(12);
  const fmt = r.u32(16);
  const stop = total >= 20 && total < len ? total : len;
  const de = 20 + cl;
  B.step(12, 8, t(`Read the content length, ${num(cl)}, and the content format, ${num(fmt)}${fmt ? '. Only 0, JSON, is defined, so a reader stops.' : `: JSON. It runs from 0x14 to 0x14 + ${num(cl)} = ${hx(de)}`}`, `İçerik uzunluğunu, ${num(cl)}, ve içerik biçimini, ${num(fmt)}, oku${fmt ? '. Yalnızca 0, yani JSON tanımlı; okuyucu durur.' : `: JSON. 0x14 konumundan başlar, 0x14 + ${num(cl)} = ${hx(de)} konumunda biter`}`)
    + (fmt ? '' : de > stop ? t(`, but the asset ends at ${hx(stop)}.`, `; ama varlık ${hx(stop)} konumunda bitiyor.`) : de < stop ? t(`; the binary body takes the ${size(t, stop - de)} after it.`, `; sonraki ${size(t, stop - de)} ikili gövdedir.`) : t('; there is no binary body.', '; ikili gövde yok.')));
  if (fmt || Math.min(de, stop) <= 20) return;
  walk(b, 20, Math.min(de, stop), doc, de < stop ? { d: de, cl: stop - de, stop } : null, 1, B);
}

/** The JSON a reader parses, then the lookups from the default scene to the first POSITION vertex, which it reads from `bin` when the buffer is there. */
function walk(b: Uint8Array, p: number, z: number, doc: Obj | null, bin: Bin | null, glb: 0 | 1 | 2, B: Builder) {
  const { t } = B;
  const num = nums(t);
  const m = members(b, p, z);
  const ok = !!doc && typeof doc === 'object' && !Array.isArray(doc) && !!m;
  let pad = 0;
  while (z - pad > p && b[z - pad - 1] === 0x20) pad++;
  B.step(p, z - p, (glb
    ? t(`Parse the JSON ${glb === 1 ? 'content' : 'chunk'}: ${size(t, z - p)} of UTF-8 text`, `JSON ${glb === 1 ? 'içeriğini' : 'bloğunu'} ayrıştır: ${size(t, z - p)} UTF-8 metin`) + (pad && pad < 4 && (z - p) % 4 === 0
      ? t(`, ending in ${num(pad)} space${pad === 1 ? ' that pads' : 's that pad'} it to a multiple of 4.`, `; sonundaki ${num(pad)} boşluk onu 4’ün katına tamamlar.`)
      : pad ? t(`, ending in ${num(pad)} spaces.`, `; sonunda ${num(pad)} boşluk var.`) : '.')
    : t(`Parse the whole file as JSON: ${size(t, z - p)} of text, with no GLB header or chunks.`, `Dosyanın tamamını JSON olarak ayrıştır: ${size(t, z - p)} metin; GLB başlığı ya da blok yok.`))
    + (ok ? '' : t(' It does not parse as a JSON object, so a reader stops here.', ' Bir JSON nesnesi olarak ayrıştırılamıyor; okuyucu burada durur.')));
  if (!ok) return;
  const top = doc!;
  const step = (key: string, en: string, tr?: string) => {
    let x: Member | undefined;
    for (const y of m!.list) if (y.key === key) x = y;
    B.step(x ? x.o : m!.open, x ? x.e - x.o : 1, tr === undefined ? en : t(en, tr));
  };
  const show = (v: unknown) => (v === undefined ? t('missing', 'yok') : typeof v === 'number' ? float(t, v) : clip(text(t, v)));
  const name = (v: unknown) => (typeof obj(v).name === 'string' ? ` (“${clip(obj(v).name as string)}”)` : '');

  const asset = obj(top.asset);
  const ver = asset.version;
  if (glb === 1 || (!glb && isV1(top))) return walk1(b, top, bin, step, B);
  if (typeof ver !== 'string') return step('asset', 'asset.version is missing or not a string, and the format requires it, so a reader stops.', 'asset.version yok ya da metin değil; biçim bunu zorunlu tutar, okuyucu durur.');
  const gen = typeof asset.generator === 'string' ? clip(asset.generator) : '';
  const v2 = /^2\./.test(ver);
  step('asset', t(`Read asset.version: “${clip(ver)}”${gen ? `, written by “${gen}”` : ''}. `, `asset.version’ı oku: “${clip(ver)}”${gen ? `; yazan: “${gen}”` : ''}. `) + (v2
    ? t('A glTF 2.0 reader takes major version 2.', 'glTF 2.0 okuyucusu ana sürüm 2’yi kabul eder.')
    : t('A glTF 2.0 reader takes only major version 2, so it stops.', 'glTF 2.0 okuyucusu yalnızca ana sürüm 2’yi kabul eder; durur.')));
  if (!v2) return;

  const scenes = list(top.scenes);
  const nodes = list(top.nodes);
  const meshes = list(top.meshes);
  const accessors = list(top.accessors);
  const views = list(top.bufferViews);
  const buffers = list(top.buffers);
  let mi = 0;
  const si = top.scene ?? 0;
  if (!isIdx(si, scenes.length)) step(top.scene === undefined ? 'scenes' : 'scene', top.scene === undefined
    ? 'There is no scene member and no scene in scenes: nothing is set to show. Go to mesh 0 directly.'
    : `scene is ${show(top.scene)}, but there ${scenes.length === 1 ? 'is 1 scene' : `are ${scenes.length} scenes`}: the index points at none. Go to mesh 0 directly.`, top.scene === undefined
    ? 'scene üyesi yok, scenes içinde de sahne yok: gösterilmek üzere bir şey belirlenmemiş. Doğrudan 0 numaralı ağa geç.'
    : `scene ${show(top.scene)}, ama ${scenes.length} sahne var: dizin hiçbirini göstermiyor. Doğrudan 0 numaralı ağa geç.`);
  else {
    const roots = list(obj(scenes[si]).nodes);
    const shown = roots.slice(0, 8).map(show).join(', ') + (roots.length > 8 ? ` … (${num(roots.length)})` : '');
    step('scenes', t(top.scene === undefined ? `There is no scene member, and the format leaves the choice to the reader: take scenes[0] of ${num(scenes.length)}. ` : `scene is ${si}: take scenes[${si}] of ${num(scenes.length)}. `, top.scene === undefined ? `scene üyesi yok; biçim seçimi okuyucuya bırakır: ${num(scenes.length)} sahneden scenes[0] sahnesini al. ` : `scene ${si}: ${num(scenes.length)} sahneden scenes[${si}] sahnesini al. `)
      + (roots.length ? t(`Its root nodes: ${shown}.`, `Kök düğümleri: ${shown}.`) : t('It has no root nodes. Go to mesh 0 directly.', 'Kök düğümü yok. Doğrudan 0 numaralı ağa geç.')));
    const root = roots[0];
    if (roots.length && !isIdx(root, nodes.length)) step('nodes', `Root node ${show(root)} is not among the ${num(nodes.length)} nodes, so this tour takes mesh 0.`, `${show(root)} kök düğümü ${num(nodes.length)} düğüm arasında yok; bu tur 0 numaralı ağı alır.`);
    else if (roots.length) {
      const mesh = obj(nodes[root as number]).mesh;
      if (isIdx(mesh, meshes.length)) mi = mesh;
      step('nodes', isIdx(mesh, meshes.length)
        ? `Node ${root}${name(nodes[root as number])} carries mesh ${mesh}.`
        : `Node ${root}${name(nodes[root as number])} carries no mesh of its own, so this tour takes mesh 0.`, isIdx(mesh, meshes.length)
        ? `${root} numaralı düğüm${name(nodes[root as number])} ${mesh} numaralı ağı taşır.`
        : `${root} numaralı düğüm${name(nodes[root as number])} kendi ağını taşımıyor; bu tur 0 numaralı ağı alır.`);
    }
  }

  if (!meshes.length) return step('meshes', 'There are no meshes: the file holds no geometry to follow, and the tour ends here.', 'Ağ yok: dosyada izlenecek geometri yok; tur burada biter.');
  const prims = list(obj(meshes[mi]).primitives);
  const pos = obj(obj(prims[0]).attributes).POSITION;
  if (!prims.length) return step('meshes', `Mesh ${mi}${name(meshes[mi])} has no primitives: there is nothing to draw.`, `${mi} numaralı ağın${name(meshes[mi])} ilkeli yok: çizilecek bir şey yok.`);
  if (!isIdx(pos, accessors.length)) return step('meshes', `The first primitive of mesh ${mi}${name(meshes[mi])} has POSITION ${show(pos)}, which names none of the ${num(accessors.length)} accessors: there are no vertices to follow.`, `${mi} numaralı ağın${name(meshes[mi])} ilk ilkelinde POSITION ${show(pos)}; ${num(accessors.length)} erişimciden hiçbirini göstermiyor: izlenecek köşe yok.`);
  step('meshes', `Mesh ${mi}${name(meshes[mi])} has ${num(prims.length)} primitive${prims.length === 1 ? '' : 's'}; the first reads POSITION from accessor ${pos}.`, `${mi} numaralı ağ${name(meshes[mi])} ${num(prims.length)} ilkel taşır; ilki POSITION’ı ${pos} numaralı erişimciden okur.`);

  const a = obj(accessors[pos]);
  const count = a.count;
  const ao = uint(a.byteOffset);
  if (a.componentType !== 5126 || a.type !== 'VEC3') return step('accessors', `Accessor ${pos} is type ${show(a.type)}, component type ${show(a.componentType)}, not FLOAT (5126) VEC3, so this tour does not decode it.`, `${pos} numaralı erişimcinin türü ${show(a.type)}, bileşen türü ${show(a.componentType)}; FLOAT (5126) VEC3 değil, bu tur onu çözmez.`);
  if (!Number.isSafeInteger(count) || (count as number) < 1) return step('accessors', `Accessor ${pos} has count ${show(count)}: the format requires a whole number from 1 up, so a reader stops.`, `${pos} numaralı erişimcinin count değeri ${show(count)}: biçim 1 ya da daha büyük bir tam sayı ister; okuyucu durur.`);
  const n = count as number;
  if (a.bufferView === undefined) return step('accessors', `Accessor ${pos} (${num(n)} × VEC3 float) has no bufferView: the format fills it with zeros${a.sparse !== undefined ? ', then its sparse values replace some of them' : ''}, so there are no vertex bytes to jump to.`, `${pos} numaralı erişimcinin (${num(n)} × VEC3 float) bufferView’u yok: biçim onu sıfırlarla doldurur${a.sparse !== undefined ? ', sonra sparse değerleri bazılarının yerine geçer' : ''}; atlanacak köşe byte’ı yok.`);
  if (ao < 0) return step('accessors', `Accessor ${pos} has byteOffset ${show(a.byteOffset)}: the format requires a whole number from 0 up, so a reader stops.`, `${pos} numaralı erişimcinin byteOffset değeri ${show(a.byteOffset)}: biçim 0 ya da daha büyük bir tam sayı ister; okuyucu durur.`);
  if (!isIdx(a.bufferView, views.length)) return step('accessors', `Accessor ${pos} names buffer view ${show(a.bufferView)}, which is none of the ${num(views.length)} views, so a reader stops.`, `${pos} numaralı erişimci ${show(a.bufferView)} arabellek görünümünü gösteriyor; ${num(views.length)} görünümden hiçbiri değil, okuyucu durur.`);
  const vi = a.bufferView;
  step('accessors', `Accessor ${pos}: ${num(n)} × VEC3 float, in buffer view ${vi} at byteOffset ${num(ao)}.`, `${pos} numaralı erişimci: ${num(n)} × VEC3 float; ${vi} numaralı arabellek görünümünde, byteOffset ${num(ao)}.`);

  const v = obj(views[vi]);
  const vo = uint(v.byteOffset);
  const vl = v.byteLength;
  const st = v.byteStride;
  const bi = v.buffer;
  const head = t(`Buffer view ${vi}: buffer ${show(bi)}, byteOffset ${show(v.byteOffset ?? 0)}, byteLength ${show(vl)}${st !== undefined ? `, byteStride ${show(st)}` : ''}.`, `${vi} numaralı arabellek görünümü: buffer ${show(bi)}, byteOffset ${show(v.byteOffset ?? 0)}, byteLength ${show(vl)}${st !== undefined ? `, byteStride ${show(st)}` : ''}.`);
  if (!isIdx(bi, buffers.length) || vo < 0 || !Number.isSafeInteger(vl) || (vl as number) < 1 || (st !== undefined && !(Number.isInteger(st) && (st as number) >= 4 && (st as number) <= 252 && (st as number) % 4 === 0)))
    return step('bufferViews', head + t(` These are not valid: the format requires an existing buffer, a whole byteOffset, a byteLength from 1 up and a byteStride that is a multiple of 4 from 4 to 252. A reader stops.`, ` Bunlar geçersiz: biçim var olan bir arabellek, tam sayı bir byteOffset, 1 ya da daha büyük bir byteLength ve 4 ile 252 arasında 4’ün katı bir byteStride ister. Okuyucu durur.`));
  const stride = (st as number | undefined) ?? 12;
  // BigInt: a huge count times the stride runs past 2^53, where a number would print a rounded sum
  const needB = BigInt(ao) + BigInt(n - 1) * BigInt(stride) + 12n;
  const need = Number(needB);
  const needS = t(`${needB.toLocaleString('en')} bytes`, `${needB.toLocaleString('tr')} byte`);
  const sum = st === undefined ? `${num(ao)} + ${num(n)} × 12` : `${num(ao)} + (${num(n)} − 1) × ${stride} + 12`;
  step('bufferViews', head + (needB <= BigInt(vl as number)
    ? t(` ${num(n)} vertices of 12 bytes need ${sum} = ${needS} of its ${num(vl as number)}.`, ` 12 byte’lık ${num(n)} köşe ${sum} = ${needS} tutar; görünümün ${num(vl as number)} byte’ı içinde kalır.`)
    : t(` ${num(n)} vertices of 12 bytes need ${sum} = ${needS}, more than its ${num(vl as number)}: the format forbids an accessor that runs past its view, so a reader stops.`, ` 12 byte’lık ${num(n)} köşe ${sum} = ${needS} tutar; görünümün ${num(vl as number)} byte’ını aşar: biçim görünümünü aşan erişimciyi yasaklar, okuyucu durur.`)));
  if (needB > BigInt(vl as number)) return;

  const buf = obj(buffers[bi]);
  const uri = buf.uri;
  if (typeof uri === 'string') return step('buffers', uri.startsWith('data:')
    ? `buffers[${bi}] is a data: URI: base64 text inside the JSON that a reader decodes, byteLength ${show(buf.byteLength)}. This tour does not decode it, so the vertex has no offset in this file and the tour ends in the JSON.`
    : `buffers[${bi}] points at the separate file “${clip(uri)}”: the vertex bytes are not in this one, so the tour ends here.`, uri.startsWith('data:')
    ? `buffers[${bi}] bir data: URI’si: JSON’un içinde, okuyucunun çözdüğü base64 metin; byteLength ${show(buf.byteLength)}. Bu tur onu çözmez; köşenin bu dosyada bir konumu yok, tur JSON’da biter.`
    : `buffers[${bi}] ayrı bir dosyayı gösteriyor: “${clip(uri)}”. Köşe byte’ları bu dosyada değil; tur burada biter.`);
  if (!glb) return step('buffers', `buffers[${bi}] has no uri, and outside a GLB there is no BIN chunk to stand in for it: the format does not say where its bytes are.`, `buffers[${bi}] için uri yok; GLB dışında onun yerini tutacak bir BIN bloğu da yok: biçim byte’larının nerede olduğunu söylemez.`);
  if (bi !== 0) return step('buffers', `buffers[${bi}] has no uri, but only buffer 0 can be the BIN chunk: the format leaves such a buffer undefined, so a reader has no bytes for it.`, `buffers[${bi}] için uri yok, ama yalnızca 0 numaralı arabellek BIN bloğu olabilir: biçim böyle bir arabelleği tanımsız bırakır, okuyucunun elinde byte’ları yok.`);
  if (!bin) return step('buffers', 'buffers[0] has no uri, so its bytes are the BIN chunk, but this file has none: the vertices are missing.', 'buffers[0] için uri yok, yani byte’ları BIN bloğudur; ama bu dosyada BIN bloğu yok: köşeler eksik.');
  const bl = buf.byteLength;
  const extra = Number.isSafeInteger(bl) ? bin.cl - (bl as number) : NaN;
  step('buffers', t(`buffers[0] has no uri, so it is the BIN chunk: byteLength ${show(bl)}, chunk length ${num(bin.cl)}`, `buffers[0] için uri yok, yani BIN bloğudur: byteLength ${show(bl)}, blok uzunluğu ${num(bin.cl)}`) + (extra === 0
    ? '.'
    : extra > 0 && extra < 4
      ? t(`; the last ${size(t, extra)} of the chunk are padding to a multiple of 4.`, `; bloğun son ${size(t, extra)} 4’ün katına tamamlayan dolgu.`)
      : t('. The published glTF 2.0.1 text expects the chunk to be as long as the buffer or up to 3 bytes longer, for padding, and these lengths do not fit that.', '. Yayımlanmış glTF 2.0.1 metnine göre blok arabellekle aynı uzunlukta ya da dolgu için ondan en çok 3 byte uzun olmalıdır; bu uzunluklar buna uymuyor.')));

  const oB = BigInt(bin.d) + BigInt(vo) + BigInt(ao);
  const sumO = `${hx(bin.d)} + ${num(vo)} + ${num(ao)} = 0x${oB.toString(16).toUpperCase()}`;
  const ce = bin.d + bin.cl;
  if (oB + 12n > BigInt(Math.min(ce, bin.stop))) {
    const vEnd = `0x${(oB + 12n).toString(16).toUpperCase()}`;
    B.step(bin.d - 8, 8, ce <= bin.stop
      ? t(`Jump to the BIN data start plus the view’s and the accessor’s byteOffset: ${sumO}. The first vertex would end at ${vEnd}, past the chunk’s end at ${hx(ce)}, so a reader cannot read it.`, `BIN verisinin başına görünümün ve erişimcinin byteOffset’ini ekle: ${sumO}. İlk köşe ${vEnd} konumunda biterdi; bu, bloğun ${hx(ce)} konumundaki sonunu aşıyor, okuyucu köşeyi okuyamaz.`)
      : t(`Jump to the BIN data start plus the view’s and the accessor’s byteOffset: ${sumO}. The first vertex would end at ${vEnd}, but the GLB ends at ${hx(bin.stop)}: it was cut.`, `BIN verisinin başına görünümün ve erişimcinin byteOffset’ini ekle: ${sumO}. İlk köşe ${vEnd} konumunda biterdi, ama GLB ${hx(bin.stop)} konumunda bitiyor: dosya kesilmiş.`));
    return;
  }
  const o = Number(oB);
  const dv = new DataView(b.buffer, b.byteOffset);
  const [x, y, w] = [0, 4, 8].map((k) => coord(t, dv.getFloat32(o + k, true)));
  const end = bin.d + vo + need;
  B.step(o, 12, t(`Jump to the BIN data start plus the view’s and the accessor’s byteOffset: ${sumO}. Read the first vertex as three float32 LE: x ${x}, y ${y}, z ${w}.`, `BIN verisinin başına görünümün ve erişimcinin byteOffset’ini ekleyip atla: ${sumO}. İlk köşeyi üç float32 LE olarak oku: x ${x}, y ${y}, z ${w}.`)
    + (n > 1 ? t(` The other ${n === 2 ? 'one follows' : `${num(n - 1)} follow`} ${stride} bytes apart, up to ${hx(end)}`, ` Kalan ${num(n - 1)} köşe ${stride} byte arayla ${hx(end)} konumuna kadar sürer`)
      + (end <= Math.min(ce, bin.stop) ? '.' : ce <= bin.stop
        ? t(`, past the chunk’s end at ${hx(ce)}.`, `; bu, bloğun ${hx(ce)} konumundaki sonunu aşar.`)
        : t(`, but the GLB ends at ${hx(bin.stop)}: the rest is cut.`, `; ama GLB ${hx(bin.stop)} konumunda bitiyor: gerisi kesilmiş.`)) : ''));
}

/** glTF 1.0 from the asset to the first POSITION vertex and the shaders of its material; every lookup is by ID in a dictionary. */
function walk1(b: Uint8Array, top: Obj, bin: Bin | null, step: (key: string, en: string, tr?: string) => void, B: Builder) {
  const { t } = B;
  const num = nums(t);
  const q = (v: unknown) => (v === undefined ? t('missing', 'yok') : v === Infinity || v === -Infinity ? float(t, v) : `“${clip(typeof v === 'string' ? v : text(t, v))}”`);
  /** The object with this ID in a top-level dictionary, or null. */
  const get = (key: string, id: unknown): Obj | null => (typeof id === 'string' && Object.hasOwn(obj(top[key]), id) ? obj(obj(top[key])[id]) : null);
  const none = (key: string, id: unknown) => step(key, `${key} has no object with the ID ${q(id)}, so the lookup ends here.`, `${key} içinde kimliği ${q(id)} olan bir nesne yok; arama burada biter.`);

  const { version, generator, profile } = obj(top.asset);
  const api = obj(profile).api;
  step('asset', t(version === undefined ? 'There is no asset.version; glTF 1.0 lets asset out.' : `Read asset.version: ${q(version)}${typeof generator === 'string' ? `, written by ${q(generator)}` : ''}${typeof api === 'string' ? `, for ${q(api)}` : ''}.`, version === undefined ? 'asset.version yok; glTF 1.0’da asset zorunlu değildir.' : `asset.version’ı oku: ${q(version)}${typeof generator === 'string' ? `; yazan: ${q(generator)}` : ''}${typeof api === 'string' ? `; hedef: ${q(api)}` : ''}.`)
    + t(' In glTF 1.0 objects refer to each other by ID, a key in a top-level dictionary, not by index.', ' glTF 1.0’da nesneler birbirini dizinle değil, üst düzey bir sözlükteki anahtar olan kimlikle gösterir.'));

  const si = top.scene ?? Object.keys(obj(top.scenes))[0];
  const scene = get('scenes', si);
  if (!scene) return step('scenes', 'There is no scene to show, so the tour ends here.', 'Gösterilecek bir sahne yok; tur burada biter.');
  const roots = list(scene.nodes);
  step('scenes', `Take scene ${q(si)}: ${num(roots.length)} root node${roots.length === 1 ? '' : 's'}${roots.length ? `, ${roots.slice(0, 4).map(q).join(', ')}${roots.length > 4 ? ', …' : ''}` : ''}.`, `${q(si)} sahnesini al: ${num(roots.length)} kök düğüm${roots.length ? `, ${roots.slice(0, 4).map(q).join(', ')}${roots.length > 4 ? ', …' : ''}` : ''}.`);
  // depth first, as a reader draws the scene, to the first node with a mesh
  const todo = [...roots].reverse();
  const seen = new Set<unknown>();
  let mesh: Obj | null = null;
  let mi: unknown;
  while (todo.length && !mesh) {
    const id = todo.pop();
    const n = seen.has(id) ? null : get('nodes', id);
    seen.add(id);
    if (!n) continue;
    mi = list(n.meshes)[0];
    mesh = get('meshes', mi);
    if (mesh) step('nodes', `Node ${q(id)}, ${seen.size === 1 ? 'the first root' : 'reached through the child nodes'}, carries mesh ${q(mi)}.`, `${seen.size === 1 ? 'İlk kök olan' : 'Alt düğümlerden ulaşılan'} ${q(id)} düğümü ${q(mi)} ağını taşır.`);
    else for (const c of [...list(n.children)].reverse()) todo.push(c);
  }
  if (!mesh) return step('nodes', 'No node of the scene carries a mesh, so there is no geometry to follow.', 'Sahnenin hiçbir düğümü ağ taşımıyor; izlenecek geometri yok.');
  const prim = obj(list(mesh.primitives)[0]);
  const pos = obj(prim.attributes).POSITION;
  step('meshes', `The first primitive of mesh ${q(mi)} reads POSITION from accessor ${q(pos)} and uses material ${q(prim.material)}.`, `${q(mi)} ağının ilk ilkeli POSITION’ı ${q(pos)} erişimcisinden okur ve ${q(prim.material)} malzemesini kullanır.`);

  const mat = get('materials', prim.material);
  const tech = mat && get('techniques', mat.technique);
  const prog = tech && get('programs', tech.program);
  if (tech) step('techniques', `Material ${q(prim.material)} uses technique ${q(mat.technique)}: ${num(Object.keys(obj(tech.parameters)).length)} parameters and the program ${q(tech.program)}.`, `${q(prim.material)} malzemesi ${q(mat.technique)} tekniğini kullanır: ${num(Object.keys(obj(tech.parameters)).length)} parametre ve ${q(tech.program)} programı.`);
  if (prog) {
    step('programs', `Program ${q(tech.program)} joins vertex shader ${q(prog.vertexShader)} and fragment shader ${q(prog.fragmentShader)}.`, `${q(tech.program)} programı ${q(prog.vertexShader)} köşe ve ${q(prog.fragmentShader)} parça gölgelendiricisini birleştirir.`);
    for (const id of [prog.vertexShader, prog.fragmentShader]) {
      const view = get('bufferViews', obj(obj(get('shaders', id)?.extensions).KHR_binary_glTF).bufferView);
      const o = bin && view?.buffer === 'binary_glTF' ? bin.d + uint(view.byteOffset) : -1;
      const n = Number(view?.byteLength);
      if (!bin || o < bin.d || !(n > 0) || o + n > bin.stop) continue;
      B.step(o, n, t(`The GLSL source of ${q(id)} is in the body at ${hx(o)}: ${size(t, n)} of text.`, `${q(id)} gölgelendiricisinin GLSL kaynağı gövdede, ${hx(o)} konumunda: ${size(t, n)} metin.`));
    }
  }

  const a = get('accessors', pos);
  if (!a) return none('accessors', pos);
  const n = a.count as number;
  const ao = uint(a.byteOffset);
  if (a.componentType !== 5126 || a.type !== 'VEC3' || !Number.isSafeInteger(n) || n < 1 || ao < 0) return step('accessors', `Accessor ${q(pos)} is not a list of FLOAT (5126) VEC3 values, so this tour does not decode it.`, `${q(pos)} erişimcisi FLOAT (5126) VEC3 değerlerinden oluşan bir liste değil; bu tur onu çözmez.`);
  // byteStride 0 means the values are packed
  const stride = uint(a.byteStride) > 0 ? uint(a.byteStride) : 12;
  step('accessors', `Accessor ${q(pos)}: ${num(n)} × VEC3 float in buffer view ${q(a.bufferView)}, from byteOffset ${num(ao)}, ${num(stride)} bytes apart.`, `${q(pos)} erişimcisi: ${q(a.bufferView)} arabellek görünümünde, byteOffset ${num(ao)} konumundan başlayan ve ${num(stride)} byte arayla duran ${num(n)} × VEC3 float.`);
  const v = get('bufferViews', a.bufferView);
  if (!v) return none('bufferViews', a.bufferView);
  const vo = uint(v.byteOffset);
  step('bufferViews', `Buffer view ${q(a.bufferView)}: buffer ${q(v.buffer)}, byteOffset ${num(Math.max(vo, 0))}, byteLength ${num(uint(v.byteLength))}.`, `${q(a.bufferView)} arabellek görünümü: ${q(v.buffer)} arabelleği, byteOffset ${num(Math.max(vo, 0))}, byteLength ${num(uint(v.byteLength))}.`);
  if (!bin || v.buffer !== 'binary_glTF') {
    const uri = get('buffers', v.buffer)?.uri;
    return typeof uri !== 'string' ? none('buffers', v.buffer) : step('buffers', uri.startsWith('data:')
      ? `Buffer ${q(v.buffer)} is a data: URI: base64 text inside the JSON that a reader decodes. The vertex has no offset of its own in this file, so the tour ends here.`
      : `Buffer ${q(v.buffer)} is the separate file ${q(uri)}: the vertex bytes are not in this one, so the tour ends here.`, uri.startsWith('data:')
      ? `${q(v.buffer)} arabelleği bir data: URI’si: JSON’un içinde, okuyucunun çözdüğü base64 metin. Köşenin bu dosyada kendi konumu yok; tur burada biter.`
      : `${q(v.buffer)} arabelleği ayrı bir dosya: ${q(uri)}. Köşe byte’ları bu dosyada değil; tur burada biter.`);
  }
  const o = bin.d + vo + ao;
  if (vo < 0 || o + 12 > bin.stop) return step('buffers', `Buffer “binary_glTF” is the body, but the first vertex would end past ${hx(bin.stop)}, where the body ends.`, `“binary_glTF” arabelleği gövdedir, ama ilk köşe gövdenin bittiği ${hx(bin.stop)} konumunu aşardı.`);
  const dv = new DataView(b.buffer, b.byteOffset);
  const [x, y, w] = [0, 4, 8].map((k) => coord(t, dv.getFloat32(o + k, true)));
  B.step(o, 12, t(`Buffer “binary_glTF” is the body, so jump to its start plus both offsets: ${hx(bin.d)} + ${num(vo)} + ${num(ao)} = ${hx(o)}. Read the first vertex as three float32 LE: x ${x}, y ${y}, z ${w}.`, `“binary_glTF” arabelleği gövdedir; başlangıcına iki konumu da ekleyip atla: ${hx(bin.d)} + ${num(vo)} + ${num(ao)} = ${hx(o)}. İlk köşeyi üç float32 LE olarak oku: x ${x}, y ${y}, z ${w}.`));
}
