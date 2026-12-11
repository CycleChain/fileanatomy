import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const MAX_VIEWS = 10_000;

/** GLB (binary glTF) magic, or a JSON .gltf whose top-level object has asset.version. */
export function gltfMatch(b: Uint8Array) {
  if (at(b, 0, 'glTF')) return b.length >= 12 && b[4] === 2;
  const head = new TextDecoder().decode(b.subarray(0, 65536)).replace(/^﻿/, '');
  return /^\s*\{/.test(head) && /"asset"\s*:\s*\{[^{}]*"version"\s*:\s*"[12]\./.test(head);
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
const COMPONENT: Record<number, string> = { 5120: 'byte', 5121: 'ubyte', 5122: 'short', 5123: 'ushort', 5125: 'uint', 5126: 'float' };

/** The JSON object in [p, z), one field per top-level member; returns the parsed JSON when it is valid. */
function json(b: Uint8Array, p: number, z: number, B: Builder) {
  const { t } = B;
  const D = TOP(t);
  const m = members(b, p, z);
  let doc: Record<string, unknown> | null = null;
  try {
    doc = JSON.parse(new TextDecoder().decode(b.subarray(p, z)).replace(/[\0 ]+$/, ''));
  } catch {
    // invalid or cut JSON: members are still mapped, without summaries
  }
  if (!m) {
    B.add(p, z - p, 'str', 'JSON', by(z - p));
    return doc;
  }
  if (m.open > p) B.add(p, m.open - p, 'str', t('Whitespace', 'Boşluk'), by(m.open - p));
  B.add(m.open, (m.list[0]?.o ?? m.close) - m.open, 'str', t('Object start', 'Nesne başlangıcı'), '{');
  for (const x of m.list) {
    const v = doc?.[x.key];
    const val = Array.isArray(v) ? t(`${v.length} item${v.length === 1 ? '' : 's'}`, `${v.length} öğe`) : v && typeof v === 'object' ? Object.entries(v).map(([k, w]) => `${k}: ${typeof w === 'object' ? '…' : w}`).join(', ') : v === undefined ? '' : String(v);
    B.add(x.o, x.e - x.o, 'str', x.key, val, D[x.key] ?? '');
  }
  if (m.close < z) B.add(m.close, z - m.close, 'str', t('Object end', 'Nesne sonu'), '}' + (z - m.close > 1 ? t(' and padding', ' ve dolgu') : ''));
  return doc;
}

export function gltf(b: Uint8Array, B: Builder) {
  const { t } = B;
  if (!at(b, 0, 'glTF')) {
    B.group('JSON');
    json(b, 0, b.length, B);
    // the top-level object never closes: the text was cut
    if (members(b, 0, b.length)?.close === b.length) B.short(b.length);
    return;
  }
  const r = reader(b, true);
  B.group(t('GLB header', 'GLB başlığı'));
  B.add(0, 4, 'sig', t('Magic', 'Sihirli değer'), 'glTF');
  if (b.length < 12) return;
  B.add(4, 4, 'hdr', t('Version', 'Sürüm'), r.u32(4));
  const len = r.u32(8);
  B.add(8, 4, 'len', t('Length', 'Uzunluk'), by(len) + (len !== b.length ? t(' · file is ' + b.length, ' · dosya ' + b.length) : ''), t('Total length of the file, header and chunks included.', 'Başlık ve bloklar dahil dosyanın toplam uzunluğu.'));
  // shorter than the file: the rest is appended data; longer: the file was cut
  if (len > b.length) B.bad(true);
  const stop = len >= 12 && len < b.length ? len : b.length;
  let doc: Record<string, unknown> | null = null;
  let p = 12;
  for (let n = 0; p + 8 <= stop && n < 64; n++) {
    const cl = r.u32(p);
    const ty = r.u32(p + 4);
    const name = ty === 0x4e4f534a ? 'JSON' : ty === 0x004e4942 ? 'BIN' : hx(ty);
    B.group(t(`${name} chunk`, `${name} bloğu`));
    B.add(p, 4, 'len', t('Chunk length', 'Blok uzunluğu'), by(cl));
    B.add(p + 4, 4, 'sig', t('Chunk type', 'Blok türü'), name, t('JSON (0x4E4F534A) holds the scene description; BIN (0x004E4942) the binary buffer.', 'JSON (0x4E4F534A) sahne tanımını, BIN (0x004E4942) ikili arabelleği taşır.'));
    const d = p + 8;
    const e = Math.min(d + cl, stop);
    if (name === 'JSON') doc = json(b, d, e, B);
    else if (name === 'BIN') bin(b, d, e, doc, B);
    else if (e > d) B.add(d, e - d, 'dat', t('Chunk data', 'Blok verisi'), by(cl));
    p = d + cl;
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p));
    B.trailing?.();
  }
}

/** The BIN chunk: each buffer view of buffer 0 named by the mesh attributes that read it. */
function bin(b: Uint8Array, d: number, e: number, doc: Record<string, unknown> | null, B: Builder) {
  const { t } = B;
  const views = (Array.isArray(doc?.bufferViews) ? doc!.bufferViews : []) as { buffer?: number; byteOffset?: number; byteLength?: number }[];
  const accessors = (Array.isArray(doc?.accessors) ? doc!.accessors : []) as { bufferView?: number; count?: number; type?: string; componentType?: number }[];
  const label = new Map<number, string[]>();
  const meshes = (Array.isArray(doc?.meshes) ? doc!.meshes : []) as { name?: string; primitives?: { attributes?: Record<string, number>; indices?: number }[] }[];
  const use = (acc: number | undefined, what: string) => {
    const a = acc === undefined ? undefined : accessors[acc];
    if (a?.bufferView === undefined) return;
    const l = label.get(a.bufferView) ?? [];
    l.push(`${what} (${a.count ?? '?'} × ${a.type ?? '?'} ${COMPONENT[a.componentType ?? 0] ?? '?'})`);
    label.set(a.bufferView, l);
  };
  meshes.forEach((m, mi) =>
    (m.primitives ?? []).forEach((pr) => {
      for (const [k, v] of Object.entries(pr.attributes ?? {})) use(v, `${m.name ?? 'mesh ' + mi} · ${k}`);
      use(pr.indices, `${m.name ?? 'mesh ' + mi} · ${t('indices', 'dizinler')}`);
    }),
  );
  let first = true;
  views.slice(0, MAX_VIEWS).forEach((v, i) => {
    if ((v.buffer ?? 0) !== 0 || !v.byteLength) return;
    const o = d + (v.byteOffset ?? 0);
    if (o < d || o >= e) return;
    B.add(o, Math.min(v.byteLength, e - o), 'dat', t(`Buffer view ${i}`, `Arabellek görünümü ${i}`), (label.get(i) ?? [by(v.byteLength)]).join(', '), first ? t('Bytes one buffer view covers, named by the accessors and mesh attributes that read them.', 'Bir arabellek görünümünün kapsadığı byte’lar; onları okuyan erişimciler ve ağ öznitelikleriyle adlandırılır.') : '');
    first = false;
  });
  // the builder fills what no view covers (padding, unused bytes) only as gaps, so map them here
  const cover = views
    .filter((v) => (v.buffer ?? 0) === 0 && v.byteLength)
    .map((v) => [d + (v.byteOffset ?? 0), d + (v.byteOffset ?? 0) + v.byteLength!] as const)
    .sort((x, y) => x[0] - y[0]);
  let p = d;
  for (const [o, z] of cover) {
    if (o > p) B.add(p, Math.min(o, e) - p, 'dat', t('Buffer data', 'Arabellek verisi'), by(Math.min(o, e) - p));
    p = Math.max(p, Math.min(z, e));
  }
  if (p < e) B.add(p, e - p, 'dat', t('Buffer data', 'Arabellek verisi'), by(e - p));
}
