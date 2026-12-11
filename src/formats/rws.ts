import { by, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { Bit, Builder } from '../core/model';
import type { T } from '../core/i18n';

const HDR = 12;
const MAX_DEPTH = 32;
/** Top-level chunks the matcher accepts: Clump, World, Texture Dictionary, Anim Animation, Platform Independent Texture Dictionary, UV Animation Dictionary. */
const TOP = new Set([0x10, 0x0b, 0x16, 0x1b, 0x23, 0x2b]);
/** Chunks whose body is a sequence of chunks. */
const CONTAINER = new Set([0x03, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0e, 0x0f, 0x10, 0x12, 0x14, 0x15, 0x16, 0x1a]);

const NAMES = (t: T): Record<number, string> => ({
  0x01: t('Struct', 'Yapı'),
  0x02: t('String', 'Dize'),
  0x03: t('Extension', 'Uzantı'),
  0x05: t('Camera', 'Kamera'),
  0x06: t('Texture', 'Doku'),
  0x07: t('Material', 'Malzeme'),
  0x08: t('Material List', 'Malzeme listesi'),
  0x09: 'Atomic Section',
  0x0a: 'Plane Section',
  0x0b: t('World', 'Dünya'),
  0x0c: 'Spline',
  0x0d: t('Matrix', 'Matris'),
  0x0e: t('Frame List', 'Çerçeve listesi'),
  0x0f: t('Geometry', 'Geometri'),
  0x10: 'Clump',
  0x12: t('Light', 'Işık'),
  0x13: t('Unicode String', 'Unicode dize'),
  0x14: 'Atomic',
  0x15: t('Texture Native', 'Yerel doku'),
  0x16: t('Texture Dictionary', 'Doku sözlüğü'),
  0x17: 'Animation Database',
  0x18: t('Image', 'Görüntü'),
  0x19: 'Skin Animation',
  0x1a: t('Geometry List', 'Geometri listesi'),
  0x1b: 'Anim Animation',
  0x1c: 'Team',
  0x1d: 'Crowd',
  0x1e: 'Delta Morph Animation',
  0x1f: 'Right To Render',
  0x20: 'MultiTexture Effect Native',
  0x21: 'MultiTexture Effect Dictionary',
  0x22: 'Team Dictionary',
  0x23: 'Platform Independent Texture Dictionary',
  0x24: 'Table of Contents',
  0x25: 'Particle Standard Global Data',
  0x26: 'AltPipe',
  0x27: 'Platform Independent Peds',
  0x28: 'Patch Mesh',
  0x29: 'Chunk Group Start',
  0x2a: 'Chunk Group End',
  0x2b: 'UV Animation Dictionary',
  0x2c: 'Coll Tree',
  0x0116: 'Skin PLG',
  0x011e: 'HAnim PLG',
  0x0120: 'Material Effects PLG',
  0x050e: 'Bin Mesh PLG',
  0x0510: 'Native Data PLG',
});

/** The RenderWare version a library ID stamp encodes, as 0x3MRBB (3.M.R.BB), or null when the stamp is implausible. */
export function rwVersion(id: number) {
  if (id & 0xffff0000) {
    const v = (((id >>> 14) & 0x3ff00) + 0x30000) | ((id >>> 16) & 0x3f);
    return v < 0x40000 ? { v, build: id & 0xffff } : null;
  }
  // before 3.1.0.1 the stamp is the version shifted right by 8, with no build
  return id >= 0x300 && id < 0x400 ? { v: id << 8, build: -1 } : null;
}
const vstr = (v: number) => `${v >>> 16}.${(v >>> 12) & 15}.${(v >>> 8) & 15}.${v & 255}`;

/** A known top-level chunk with a plausible stamp, either one chunk filling the file or a chain of such chunks covering it exactly. */
export function rwsMatch(b: Uint8Array) {
  if (b.length < HDR) return false;
  const r = reader(b, true);
  let p = 0;
  for (let i = 0; i < 64 && p + HDR <= b.length; i++) {
    if (!TOP.has(r.u32(p)) || !rwVersion(r.u32(p + 8))) return false;
    p += HDR + r.u32(p + 4);
    if (p === b.length) return true;
  }
  return false;
}

const GEO_BITS = (t: T): Bit[] => [
  { at: 0, name: t('Triangle strip', 'Üçgen şeridi'), desc: t('Triangles form strips rather than a list.', 'Üçgenler liste yerine şerit oluşturur.') },
  { at: 1, name: t('Positions', 'Konumlar'), desc: t('Morph targets carry vertex positions.', 'Morph hedefleri köşe konumlarını taşır.') },
  { at: 2, name: t('Textured', 'Dokulu'), desc: t('One set of texture coordinates.', 'Bir doku koordinatı kümesi.') },
  { at: 3, name: t('Prelit', 'Önceden aydınlatılmış'), desc: t('Per-vertex RGBA colours follow the header.', 'Başlıktan sonra köşe başına RGBA renkler gelir.') },
  { at: 4, name: t('Normals', 'Normaller'), desc: t('Morph targets carry vertex normals.', 'Morph hedefleri köşe normallerini taşır.') },
  { at: 5, name: t('Light', 'Işık'), desc: t('The geometry is lit.', 'Geometri aydınlatılır.') },
  { at: 6, name: t('Modulate material colour', 'Malzeme rengini kat'), desc: t('Material colours multiply the texture.', 'Malzeme renkleri dokuyla çarpılır.') },
  { at: 7, name: t('Textured 2', 'Dokulu 2'), desc: t('Two sets of texture coordinates.', 'İki doku koordinatı kümesi.') },
  { at: 16, w: 8, name: t('Texture coordinate sets', 'Doku koordinatı kümeleri'), desc: t('Number of UV sets; when 0 the Textured flags decide.', 'UV kümesi sayısı; 0 ise Dokulu bayrakları belirler.') },
  { at: 24, name: t('Native', 'Yerel'), desc: t('Vertex data is in a platform-specific form inside the Native Data plugin.', 'Köşe verisi Native Data eklentisinde platforma özgü biçimdedir.') },
];

export function rws(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const names = NAMES(t);
  const nm = (x: number) => names[x] ?? `${t('Unknown chunk', 'Bilinmeyen parça')} ${hx(x)}`;
  const f32 = (o: number) => +new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true).toFixed(4);
  const i32 = (o: number) => r.u32(o) | 0;

  /** Adds the header words that fit before `lim` (the parent's end, clamped to the file); returns the chunk's type, size and version, or null when the header is cut. */
  const header = (p: number, lim: number, parentEnd: number, v: number) => {
    const parts: [string, string][] = [
      [t('Chunk type', 'Parça türü'), t('Which chunk this is; the body layout depends on it.', 'Bunun hangi parça olduğu; gövde düzeni buna bağlıdır.')],
      [t('Chunk size', 'Parça boyutu'), t('Length of the body in bytes, not counting this 12-byte header.', 'Bu 12 byte’lık başlık hariç gövdenin byte cinsinden uzunluğu.')],
      [t('Library ID', 'Kütüphane kimliği'), t('The RenderWare version and build that wrote the chunk. From 3.1.0.1 on: bits 30-31 hold the major version minus 3, 26-29 the minor, 22-25 the revision, 16-21 the binary version and 0-15 the build; older stamps hold the version shifted right by 8.', 'Parçayı yazan RenderWare sürümü ve derlemesi. 3.1.0.1’den itibaren: 30-31. bitler ana sürüm eksi 3, 26-29 alt sürüm, 22-25 revizyon, 16-21 ikili sürüm, 0-15 derleme; eski damgalar sürümün 8 bit sağa kaydırılmış hâlidir.')],
    ];
    for (let i = 0; i < 3; i++) {
      const o = p + i * 4;
      if (o + 4 > lim) {
        if (o < lim) B.add(o, lim - o, i ? 'len' : 'hdr', parts[i]![0], t('cut', 'kesik'));
        if (lim >= b.length) B.short(b.length);
        return null;
      }
    }
    const type = r.u32(p);
    const size = r.u32(p + 4);
    const id = r.u32(p + 8);
    B.add(p, 4, 'hdr', parts[0]![0], `${hx(type)} · ${nm(type)}`, parts[0]![1]);
    B.add(p + 4, 4, 'len', parts[1]![0], by(size), parts[1]![1]);
    const declared = p + HDR + size;
    if (declared > b.length) (B.bad(true), B.short(b.length));
    else if (declared > parentEnd) B.bad();
    const ver = rwVersion(id);
    B.add(p + 8, 4, 'hdr', parts[2]![0], ver ? `${hx(id)} · RenderWare ${vstr(ver.v)}${ver.build >= 0 ? ` · ${t('build', 'derleme')} ${hx(ver.build)}` : ''}` : `${hx(id)} · ${t('not a RenderWare stamp', 'RenderWare damgası değil')}`, parts[2]![1]);
    if (!ver) B.bad();
    else if (ver.build >= 0)
      B.bits([
        { at: 0, w: 16, name: t('Build', 'Derleme') },
        { at: 16, w: 6, name: t('Binary version', 'İkili sürüm') },
        { at: 22, w: 4, name: t('Revision', 'Revizyon') },
        { at: 26, w: 4, name: t('Minor version', 'Alt sürüm') },
        { at: 30, w: 2, name: t('Major version − 3', 'Ana sürüm − 3') },
      ]);
    return { type, size, v: ver?.v ?? v };
  };

  /** Struct body decoders by parent chunk type; each adds fields from p up to z and returns where it stopped. */
  const struct = (parent: number, p: number, z: number, v: number): number => {
    const fit = (n: number) => p + n <= z;
    const u = (name: string, val: string, desc = '', k: 'len' | 'hdr' | 'dat' = 'len') => (B.add(p, 4, k, name, val, desc), (p += 4));
    switch (parent) {
      case 0x10: {
        const n = v > 0x33000 ? 3 : 1;
        const labels = [
          [t('Atomic count', 'Atomic sayısı'), t('Atomic chunks that follow the geometry list; each binds a frame to a geometry.', 'Geometri listesinden sonra gelen Atomic parçaları; her biri bir çerçeveyi bir geometriye bağlar.')],
          [t('Light count', 'Işık sayısı'), t('Light chunks in the clump (after RenderWare 3.3.0.0).', 'Clump’taki Işık parçaları (RenderWare 3.3.0.0 sonrası).')],
          [t('Camera count', 'Kamera sayısı'), t('Camera chunks in the clump (after RenderWare 3.3.0.0).', 'Clump’taki Kamera parçaları (RenderWare 3.3.0.0 sonrası).')],
        ];
        for (let i = 0; i < n && fit(4); i++) u(labels[i]![0]!, String(r.u32(p)), labels[i]![1]);
        return p;
      }
      case 0x1a:
        if (fit(4)) u(t('Geometry count', 'Geometri sayısı'), String(r.u32(p)), t('Geometry chunks that follow this struct.', 'Bu yapıdan sonra gelen Geometri parçaları.'));
        return p;
      case 0x16:
        if (fit(4)) {
          B.add(p, 2, 'len', t('Texture count', 'Doku sayısı'), String(r.u16(p)), t('Texture Native chunks that follow.', 'Ardından gelen Yerel doku parçaları.'));
          const d = r.u16(p + 2);
          const dev: Record<number, string> = { 1: 'Direct3D 8', 2: 'Direct3D 9', 6: 'PlayStation 2', 8: 'Xbox' };
          B.add(p + 2, 2, 'hdr', t('Device ID', 'Aygıt kimliği'), `${d}${dev[d] ? ` · ${dev[d]}` : ''}`, t('The platform the native textures were built for; 0 when unset.', 'Yerel dokuların hazırlandığı platform; ayarlanmadıysa 0.'));
          p += 4;
        }
        return p;
      case 0x14:
        if (fit(4)) u(t('Frame index', 'Çerçeve indeksi'), String(r.u32(p)), t('Index into the clump’s frame list: where the atomic sits.', 'Clump’ın çerçeve listesindeki indeks: atomic’in konumu.'));
        if (fit(4)) u(t('Geometry index', 'Geometri indeksi'), String(r.u32(p)), t('Index into the clump’s geometry list: what the atomic draws.', 'Clump’ın geometri listesindeki indeks: atomic’in çizdiği şey.'));
        if (fit(4)) {
          u(t('Atomic flags', 'Atomic bayrakları'), hx(r.u32(p)), '', 'hdr');
          B.bits([
            { at: 0, name: t('Collision test', 'Çarpışma testi'), desc: t('The atomic takes part in intersection tests.', 'Atomic kesişim testlerine katılır.') },
            { at: 2, name: t('Render', 'Çiz'), desc: t('The atomic is drawn.', 'Atomic çizilir.') },
          ]);
        }
        if (fit(4)) u(t('Unused', 'Kullanılmıyor'), hx(r.u32(p)), t('Always 0 in written files.', 'Yazılan dosyalarda hep 0.'), 'dat');
        return p;
      case 0x0e: {
        if (!fit(4)) return p;
        const n = r.u32(p);
        u(t('Frame count', 'Çerçeve sayısı'), String(n), t('Frames in the hierarchy; each is 56 bytes here.', 'Hiyerarşideki çerçeveler; her biri burada 56 byte.'));
        for (let i = 0; i < n && fit(56); i++) {
          const m = Array.from({ length: 9 }, (_, k) => f32(p + k * 4));
          B.add(p, 36, 'dat', `${t('Frame', 'Çerçeve')} ${i} ${t('rotation', 'dönüşü')}`, `[${m.slice(0, 3).join(', ')}] [${m.slice(3, 6).join(', ')}] [${m.slice(6).join(', ')}]`, t('3×3 rotation matrix as nine 32-bit floats: right, up and at vectors.', '9 adet 32 bit kayan noktalı sayı olarak 3×3 dönüş matrisi: sağ, yukarı ve ileri vektörleri.'));
          B.add(p + 36, 12, 'dat', `${t('Frame', 'Çerçeve')} ${i} ${t('position', 'konumu')}`, `${f32(p + 36)}, ${f32(p + 40)}, ${f32(p + 44)}`, t('Translation relative to the parent frame.', 'Üst çerçeveye göre öteleme.'));
          const par = i32(p + 48);
          B.add(p + 48, 4, 'len', `${t('Frame', 'Çerçeve')} ${i} ${t('parent', 'üst öğesi')}`, par < 0 ? `${par} · ${t('root', 'kök')}` : String(par), t('Index of the parent frame; −1 for the root.', 'Üst çerçevenin indeksi; kök için −1.'));
          B.add(p + 52, 4, 'hdr', `${t('Frame', 'Çerçeve')} ${i} ${t('matrix flags', 'matris bayrakları')}`, hx(r.u32(p + 52)), t('Matrix creation flags; written as 0 or 0x20003 by most exporters.', 'Matris oluşturma bayrakları; çoğu dışa aktarıcı 0 ya da 0x20003 yazar.'));
          p += 56;
        }
        return p;
      }
      case 0x08: {
        if (!fit(4)) return p;
        const n = r.u32(p);
        u(t('Material count', 'Malzeme sayısı'), String(n), t('Materials the geometry’s triangles index.', 'Geometrinin üçgenlerinin işaret ettiği malzemeler.'));
        for (let i = 0; i < n && fit(4); i++) {
          const x = i32(p);
          u(`${t('Material', 'Malzeme')} ${i} ${t('index', 'indeksi')}`, x < 0 ? `${x} · ${t('new material', 'yeni malzeme')}` : `${x} · ${t('copy of material', 'malzeme kopyası')} ${x}`, t('−1 means a Material chunk follows; otherwise it reuses an earlier material.', '−1 bir Malzeme parçasının geldiği anlamına gelir; aksi hâlde önceki bir malzeme yeniden kullanılır.'));
        }
        return p;
      }
      case 0x07:
        if (fit(4)) u(t('Material flags', 'Malzeme bayrakları'), hx(r.u32(p)), t('Unused; 0.', 'Kullanılmıyor; 0.'), 'hdr');
        if (fit(4)) u(t('Colour', 'Renk'), `RGBA ${b[p]}, ${b[p + 1]}, ${b[p + 2]}, ${b[p + 3]}`, t('Material colour, one byte per channel.', 'Malzeme rengi, kanal başına bir byte.'), 'dat');
        if (fit(4)) u(t('Unused', 'Kullanılmıyor'), hx(r.u32(p)), '', 'dat');
        if (fit(4)) u(t('Textured', 'Dokulu'), r.u32(p) ? t('yes', 'evet') : t('no', 'hayır'), t('Non-zero when a Texture chunk follows.', 'Ardından Doku parçası geliyorsa sıfır değil.'));
        if (v >= 0x30400 && fit(12)) {
          B.add(p, 12, 'dat', t('Lighting', 'Aydınlatma'), `${t('ambient', 'ortam')} ${f32(p)} · ${t('specular', 'yansıma')} ${f32(p + 4)} · ${t('diffuse', 'dağınık')} ${f32(p + 8)}`, t('Surface coefficients as three 32-bit floats.', 'Üç adet 32 bit kayan noktalı sayı olarak yüzey katsayıları.'));
          p += 12;
        }
        return p;
      case 0x0f: {
        if (!fit(16)) return p;
        const flags = r.u32(p);
        const nt = r.u32(p + 4);
        const nv = r.u32(p + 8);
        const morphs = r.u32(p + 12);
        u(t('Geometry format', 'Geometri biçimi'), hx(flags), t('Flags for what the vertex data holds, the UV set count in byte 2 and the native bit.', 'Köşe verisinin ne tuttuğunu söyleyen bayraklar, 2. byte’ta UV kümesi sayısı ve yerel bit.'), 'hdr');
        B.bits(GEO_BITS(t));
        u(t('Triangle count', 'Üçgen sayısı'), String(nt));
        u(t('Vertex count', 'Köşe sayısı'), String(nv));
        u(t('Morph target count', 'Morph hedefi sayısı'), String(morphs), t('Sets of positions and normals; 1 for a static mesh.', 'Konum ve normal kümeleri; durağan bir ağ için 1.'));
        if (v < 0x34000 && fit(12)) {
          B.add(p, 12, 'dat', t('Lighting', 'Aydınlatma'), `${t('ambient', 'ortam')} ${f32(p)} · ${t('specular', 'yansıma')} ${f32(p + 4)} · ${t('diffuse', 'dağınık')} ${f32(p + 8)}`, t('Surface coefficients before RenderWare 3.4; later versions keep them in the material.', 'RenderWare 3.4 öncesi yüzey katsayıları; sonraki sürümler bunları malzemede tutar.'));
          p += 12;
        }
        if (flags & 0x01000000) return p;
        const add = (n: number, name: string, desc: string) => {
          if (!n) return;
          const m = Math.max(0, Math.min(n, z - p));
          if (m > 0) B.add(p, m, 'dat', name, by(n), desc);
          if (m > 0 && m < n) B.bad(z >= b.length);
          p += m;
        };
        if (flags & 0x08) add(nv * 4, t('Prelit colours', 'Önceden aydınlatma renkleri'), t('One RGBA colour per vertex.', 'Köşe başına bir RGBA renk.'));
        const uvs = (flags >>> 16) & 0xff || (flags & 0x80 ? 2 : flags & 0x04 ? 1 : 0);
        for (let s = 0; s < uvs; s++) add(nv * 8, `${t('Texture coordinates', 'Doku koordinatları')} ${s}`, t('Two 32-bit floats (u, v) per vertex.', 'Köşe başına iki 32 bit kayan noktalı sayı (u, v).'));
        for (let i = 0; i < nt && fit(8); i++) {
          B.add(p, 8, 'dat', `${t('Triangle', 'Üçgen')} ${i}`, `${t('vertices', 'köşeler')} ${r.u16(p + 2)}, ${r.u16(p)}, ${r.u16(p + 6)} · ${t('material', 'malzeme')} ${r.u16(p + 4)}`, t('Four 16-bit values in file order: vertex 2, vertex 1, material index, vertex 3.', 'Dosya sırasıyla dört 16 bit değer: köşe 2, köşe 1, malzeme indeksi, köşe 3.'));
          p += 8;
        }
        for (let i = 0; i < morphs && fit(24); i++) {
          B.add(p, 16, 'dat', `${t('Morph target', 'Morph hedefi')} ${i} ${t('bounding sphere', 'sınırlayıcı küresi')}`, `${t('centre', 'merkez')} ${f32(p)}, ${f32(p + 4)}, ${f32(p + 8)} · ${t('radius', 'yarıçap')} ${f32(p + 12)}`, t('Centre and radius as four 32-bit floats.', 'Dört 32 bit kayan noktalı sayı olarak merkez ve yarıçap.'));
          p += 16;
          const hv = r.u32(p);
          const hn = r.u32(p + 4);
          u(`${t('Morph target', 'Morph hedefi')} ${i} ${t('has positions', 'konum var')}`, hv ? t('yes', 'evet') : t('no', 'hayır'));
          u(`${t('Morph target', 'Morph hedefi')} ${i} ${t('has normals', 'normal var')}`, hn ? t('yes', 'evet') : t('no', 'hayır'));
          if (hv) add(nv * 12, `${t('Morph target', 'Morph hedefi')} ${i} ${t('positions', 'konumları')}`, t('Three 32-bit floats (x, y, z) per vertex.', 'Köşe başına üç 32 bit kayan noktalı sayı (x, y, z).'));
          if (hn) add(nv * 12, `${t('Morph target', 'Morph hedefi')} ${i} ${t('normals', 'normalleri')}`, t('Three 32-bit floats per vertex.', 'Köşe başına üç 32 bit kayan noktalı sayı.'));
        }
        return p;
      }
    }
    return p;
  };

  /** Maps one chunk at p, inside a parent that ends at parentEnd; returns where the next chunk starts. */
  const chunk = (p: number, parentEnd: number, parent: number, v: number, depth: number): number => {
    const lim = Math.min(parentEnd, b.length);
    const type = p + 4 <= lim ? r.u32(p) : -1;
    const name = type === 0x01 ? `${nm(parent)} ${t('struct', 'yapısı')}` : type < 0 ? t('Chunk', 'Parça') : nm(type);
    B.group(name);
    const h = header(p, lim, parentEnd, v);
    if (!h) return lim;
    const body = p + HDR;
    const end = Math.min(body + h.size, lim);
    if (h.type === 0x01) {
      const q = struct(parent, body, end, h.v);
      if (q < end) B.add(q, end - q, 'dat', t('Struct data', 'Yapı verisi'), by(end - q), t('Fields of this struct the viewer does not split further.', 'Bu yapının görüntüleyicinin ayrıca bölmediği alanları.'));
    } else if (h.type === 0x02 && end > body) {
      const s = b.subarray(body, end);
      const zi = s.indexOf(0);
      B.add(body, end - body, 'str', t('String', 'Dize'), JSON.stringify(String.fromCharCode(...s.subarray(0, Math.min(zi < 0 ? s.length : zi, 80)))), t('ASCII text ended by NUL and padded to a multiple of 4 bytes.', 'NUL ile biten ve 4 byte’ın katına doldurulmuş ASCII metin.'));
    } else if (CONTAINER.has(h.type) && depth < MAX_DEPTH) {
      let q = body;
      while (q < end) {
        if (end - q < HDR) {
          B.group(name);
          B.add(q, end - q, 'dat', t('Chunk data', 'Parça verisi'), by(end - q), t('Bytes too short for a chunk header.', 'Parça başlığı için çok kısa byte’lar.'));
          B.bad();
          break;
        }
        q = chunk(q, end, h.type, h.v, depth + 1);
      }
    } else if (end > body) {
      B.add(body, end - body, 'dat', t('Chunk data', 'Parça verisi'), by(end - body), t('Body of a chunk this viewer does not decode: a plugin or platform-specific data.', 'Bu görüntüleyicinin çözmediği bir parçanın gövdesi: eklenti ya da platforma özgü veri.'));
    }
    return Math.max(end, p + HDR);
  };

  if (!b.length) return;
  let p = chunk(0, b.length, 0, 0x36003, 0);
  // further top-level chunks of a chain, then anything else as trailing data
  while (p + HDR <= b.length && TOP.has(r.u32(p)) && rwVersion(r.u32(p + 8))) p = chunk(p, b.length, 0, 0x36003, 0);
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last top-level chunk.', 'Son üst düzey parçadan sonraki byte’lar.'));
    B.trailing();
  }
}
