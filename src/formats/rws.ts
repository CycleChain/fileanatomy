import { badAt, badFloat, by, float, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { Bit, Builder } from '../core/model';
import { size } from '../core/model';
import type { T } from '../core/i18n';

const HDR = 12;
const MAX_DEPTH = 32;
/** Top-level chunks the matcher accepts: Clump, World, Texture Dictionary, Anim Animation, Platform Independent Texture Dictionary, UV Animation Dictionary. */
const TOP = new Set([0x10, 0x0b, 0x16, 0x1b, 0x23, 0x2b]);
/** Chunks whose body is a sequence of chunks. */
const CONTAINER = new Set([0x03, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0e, 0x0f, 0x10, 0x12, 0x14, 0x15, 0x16, 0x1a]);

const DEVICES: Record<number, string> = { 1: 'Direct3D 8', 2: 'Direct3D 9', 6: 'PlayStation 2', 8: 'Xbox' };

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
  const f32 = (o: number) => float(t, new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true), '', (x) => String(+x.toFixed(4)));
  const i32 = (o: number) => r.u32(o) | 0;
  /** Adds a field of floats; one that is infinite or not a number is suspicious. */
  const floats = (o: number, n: number, name: string, val: string, desc: string) => {
    B.add(o, n, 'dat', name, val, desc);
    if (badFloat(b, o, o + n) >= 0) B.bad('warn');
  };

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
        // one 32-bit count before RenderWare 3.6, 16-bit count and device ID from it on (gtamods.com, Texture Dictionary)
        if (v < 0x36000 && fit(4)) u(t('Texture count', 'Doku sayısı'), String(r.u32(p)), t('Texture Native chunks that follow; 32 bits before RenderWare 3.6.', 'Ardından gelen Yerel doku parçaları; RenderWare 3.6 öncesinde 32 bit.'));
        else if (fit(4)) {
          B.add(p, 2, 'len', t('Texture count', 'Doku sayısı'), String(r.u16(p)), t('Texture Native chunks that follow.', 'Ardından gelen Yerel doku parçaları.'));
          const d = r.u16(p + 2);
          B.add(p + 2, 2, 'hdr', t('Device ID', 'Aygıt kimliği'), `${d}${DEVICES[d] ? ` · ${DEVICES[d]}` : ''}`, t('The platform the native textures were built for; 0 when unset.', 'Yerel dokuların hazırlandığı platform; ayarlanmadıysa 0.'));
          p += 4;
        }
        return p;
      case 0x14:
        if (fit(4)) u(t('Frame index', 'Çerçeve indeksi'), String(r.u32(p)), t('Index into the clump’s frame list: where the atomic sits.', 'Clump’ın çerçeve listesindeki indeks: atomic’in konumu.'));
        // before 3.0.4.0 the Geometry is a child of the Atomic and has no index (gtamods.com, Clump)
        if (v >= 0x30400 && fit(4)) u(t('Geometry index', 'Geometri indeksi'), String(r.u32(p)), t('Index into the clump’s geometry list: what the atomic draws.', 'Clump’ın geometri listesindeki indeks: atomic’in çizdiği şey.'));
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
          floats(p, 36, `${t('Frame', 'Çerçeve')} ${i} ${t('rotation', 'dönüşü')}`, `[${m.slice(0, 3).join(', ')}] [${m.slice(3, 6).join(', ')}] [${m.slice(6).join(', ')}]`, t('3×3 rotation matrix as nine 32-bit floats: right, up and at vectors.', '9 adet 32 bit kayan noktalı sayı olarak 3×3 dönüş matrisi: sağ, yukarı ve ileri vektörleri.'));
          floats(p + 36, 12, `${t('Frame', 'Çerçeve')} ${i} ${t('position', 'konumu')}`, `${f32(p + 36)}, ${f32(p + 40)}, ${f32(p + 44)}`, t('Translation relative to the parent frame.', 'Üst çerçeveye göre öteleme.'));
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
          floats(p, 12, t('Lighting', 'Aydınlatma'), `${t('ambient', 'ortam')} ${f32(p)} · ${t('specular', 'yansıma')} ${f32(p + 4)} · ${t('diffuse', 'dağınık')} ${f32(p + 8)}`, t('Surface coefficients as three 32-bit floats.', 'Üç adet 32 bit kayan noktalı sayı olarak yüzey katsayıları.'));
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
          floats(p, 12, t('Lighting', 'Aydınlatma'), `${t('ambient', 'ortam')} ${f32(p)} · ${t('specular', 'yansıma')} ${f32(p + 4)} · ${t('diffuse', 'dağınık')} ${f32(p + 8)}`, t('Surface coefficients before RenderWare 3.4; later versions keep them in the material.', 'RenderWare 3.4 öncesi yüzey katsayıları; sonraki sürümler bunları malzemede tutar.'));
          p += 12;
        }
        if (flags & 0x01000000) return p;
        const add = (n: number, name: string, desc: string, real = true) => {
          if (!n) return;
          const m = Math.max(0, Math.min(n, z - p));
          const x = real ? badFloat(b, p, p + m) : -1;
          if (m > 0) B.add(p, m, 'dat', name, by(n) + (x < 0 ? '' : ' · ' + badAt(t, x)), desc);
          if (m > 0 && m < n) B.bad(z >= b.length);
          else if (x >= 0) B.bad('warn');
          p += m;
        };
        if (flags & 0x08) add(nv * 4, t('Prelit colours', 'Önceden aydınlatma renkleri'), t('One RGBA colour per vertex.', 'Köşe başına bir RGBA renk.'), false);
        const uvs = (flags >>> 16) & 0xff || (flags & 0x80 ? 2 : flags & 0x04 ? 1 : 0);
        for (let s = 0; s < uvs; s++) add(nv * 8, `${t('Texture coordinates', 'Doku koordinatları')} ${s}`, t('Two 32-bit floats (u, v) per vertex.', 'Köşe başına iki 32 bit kayan noktalı sayı (u, v).'));
        for (let i = 0; i < nt && fit(8); i++) {
          B.add(p, 8, 'dat', `${t('Triangle', 'Üçgen')} ${i}`, `${t('vertices', 'köşeler')} ${r.u16(p + 2)}, ${r.u16(p)}, ${r.u16(p + 6)} · ${t('material', 'malzeme')} ${r.u16(p + 4)}`, t('Four 16-bit values in file order: vertex 2, vertex 1, material index, vertex 3.', 'Dosya sırasıyla dört 16 bit değer: köşe 2, köşe 1, malzeme indeksi, köşe 3.'));
          p += 8;
        }
        for (let i = 0; i < morphs && fit(24); i++) {
          floats(p, 16, `${t('Morph target', 'Morph hedefi')} ${i} ${t('bounding sphere', 'sınırlayıcı küresi')}`, `${t('centre', 'merkez')} ${f32(p)}, ${f32(p + 4)}, ${f32(p + 8)} · ${t('radius', 'yarıçap')} ${f32(p + 12)}`, t('Centre and radius as four 32-bit floats.', 'Dört 32 bit kayan noktalı sayı olarak merkez ve yarıçap.'));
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

  tour(b, B, nm);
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

/** Steps the tour walks chunk by chunk; the closing steps (the rest of the top chunk, a chain, trailing data) come on top. */
const TOUR_STEPS = 36;

/** The read-order tour: the chunk tree as a stream reader opens it, header by header, with each struct's own fields. The first chunk of each type in a container is walked; later ones of that type are summed up. */
function tour(b: Uint8Array, B: Builder, nm: (x: number) => string) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  if (!len) return;
  let steps = 0;
  let lost = false;
  const step = (o: number, n: number, say: string, force = false) => {
    if (steps >= TOUR_STEPS && !force) return void (lost = true);
    steps++;
    B.step(o, n, say);
  };
  const f32 = (o: number) => {
    const x = new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true);
    return Number.isFinite(x) ? String(+x.toFixed(4)) : t(`${hx(r.u32(o))} (not a finite float)`, `${hx(r.u32(o))} (sonlu bir kayan noktalı sayı değil)`);
  };
  const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const stamp = (o: number) => {
    const id = r.u32(o);
    const ver = rwVersion(id);
    if (!ver) return step(o, 4, t(`The library ID ${hx(id)} is not a RenderWare 3 stamp, so the version is unknown; the rest is read as RenderWare 3.6.0.3 lays it out.`, `${hx(id)} kütüphane kimliği bir RenderWare 3 damgası değil, sürüm bilinmiyor; geri kalanı RenderWare 3.6.0.3 düzenine göre okunur.`));
    if (ver.build < 0) return step(o, 4, t(`The library ID ${hx(id)} fits in the low 16 bits, the form before RenderWare 3.1.0.1: the version is ${hx(id)} << 8 = ${hx(ver.v)}, so RenderWare ${vstr(ver.v)}, with no build number.`, `${hx(id)} kütüphane kimliği alt 16 bite sığıyor; bu RenderWare 3.1.0.1 öncesi biçim: sürüm ${hx(id)} << 8 = ${hx(ver.v)}, yani derleme numarası olmayan RenderWare ${vstr(ver.v)}.`));
    const f = [id >>> 30, (id >>> 26) & 15, (id >>> 22) & 15, (id >>> 16) & 63];
    step(o, 4, t(`The library ID ${hx(id)} uses its high 16 bits, the form from RenderWare 3.1.0.1 on: major 3 + ${f[0]} from bits 30-31, minor ${f[1]} from bits 26-29, revision ${f[2]} from bits 22-25, binary version ${f[3]} from bits 16-21 and build ${hx(id & 0xffff)} from bits 0-15. So this is RenderWare ${vstr(ver.v)}.`, `${hx(id)} kütüphane kimliği üst 16 bitini kullanıyor; bu RenderWare 3.1.0.1’den itibaren kullanılan biçim: 30-31. bitlerden ana sürüm 3 + ${f[0]}, 26-29. bitlerden alt sürüm ${f[1]}, 22-25. bitlerden revizyon ${f[2]}, 16-21. bitlerden ikili sürüm ${f[3]}, 0-15. bitlerden derleme ${hx(id & 0xffff)}. Yani bu RenderWare ${vstr(ver.v)}.`));
  };

  /** The fields of a Struct chunk at p, by the type of the chunk that holds it. */
  const struct = (parent: number, p: number, body: number, end: number, sz: number, v: number, cut: string) => {
    const have = end - body;
    const short = (n: number) => step(p, end - p, t(`The ${nm(parent)} struct at ${hx(p)} has only ${size(t, have)} of body, short of the ${n} bytes its fields need.`, `${hx(p)} konumundaki ${nm(parent)} yapısının gövdesi yalnızca ${size(t, have)}; alanları için gereken ${n} byte’tan kısa.`) + cut);
    switch (parent) {
      case 0x10: {
        const k = v > 0x33000 ? 3 : 1;
        if (have < 4 * k) return short(4 * k);
        const na = r.u32(body);
        const [nl, nc] = k === 3 ? [r.u32(body + 4), r.u32(body + 8)] : [0, 0];
        return step(body, 4 * k, t(`Read the clump struct at ${hx(body)}: ${pl(na, 'atomic', 'atomics')}${k === 3 ? `, ${pl(nl, 'light', 'lights')} and ${pl(nc, 'camera', 'cameras')}` : ''}. RenderWare ${vstr(v)} is ${k === 3 ? 'after 3.3.0.0, so light and camera counts follow the atomic count' : 'not after 3.3.0.0, so the atomic count is the only one'}.`, `${hx(body)} konumundaki clump yapısını oku: ${na} atomic${k === 3 ? `, ${nl} ışık ve ${nc} kamera` : ''}. Sürüm RenderWare ${vstr(v)}, yani 3.3.0.0’dan ${k === 3 ? 'sonra; bu yüzden atomic sayısını ışık ve kamera sayıları izler' : 'sonra değil; bu yüzden tek sayı atomic sayısı'}.`) + cut);
      }
      case 0x0e: {
        if (have < 4) return short(4);
        const n = r.u32(body);
        const fe = body + 4 + n * 56;
        const over = fe > end ? t(`, past the struct’s end at ${hx(end)}`, `; bu, ${hx(end)} konumundaki yapı sonunu aşıyor`) : '';
        step(body, 4, t(`Read the frame list struct at ${hx(body)}: ${pl(n, 'frame', 'frames')}, 56 bytes each, ending at ${hx(body + 4)} + ${n} × 56 = ${hx(fe)}${over}. The format puts one Extension chunk per frame after the struct.`, `${hx(body)} konumundaki çerçeve listesi yapısını oku: her biri 56 byte’lık ${n} çerçeve, ${hx(body + 4)} + ${n} × 56 = ${hx(fe)} konumunda biter${over}. Biçim, yapıdan sonra çerçeve başına bir Uzantı parçası koyar.`) + cut);
        if (!n || have < 60) return;
        const o = body + 4;
        const par = r.u32(o + 48) | 0;
        return step(o, 56, t(`Frame 0 at ${hx(o)}: a 3×3 rotation in nine floats, the position ${f32(o + 36)}, ${f32(o + 40)}, ${f32(o + 44)} at ${hx(o + 36)}, and parent ${par < 0 ? `${par}, so it is the root` : `frame ${par}`}.`, `${hx(o)} konumundaki 0. çerçeve: dokuz kayan noktalı sayıda 3×3 dönüş, ${hx(o + 36)} konumunda ${f32(o + 36)}, ${f32(o + 40)}, ${f32(o + 44)} konumu ve üst öğe ${par < 0 ? `${par}, yani kök çerçeve` : `${par}. çerçeve`}.`));
      }
      case 0x1a: {
        if (have < 4) return short(4);
        const n = r.u32(body);
        return step(body, 4, t(`Read the geometry list struct at ${hx(body)}: ${pl(n, 'geometry', 'geometries')}; the format puts that many Geometry chunks after it.`, `${hx(body)} konumundaki geometri listesi yapısını oku: ${n} geometri; biçim, ardından bu sayıda Geometri parçası koyar.`) + cut);
      }
      case 0x0f: {
        if (have < 16) return short(16);
        const [flags, nt, nv, m] = [r.u32(body), r.u32(body + 4), r.u32(body + 8), r.u32(body + 12)];
        const native = flags & 0x01000000;
        const light = v < 0x34000 ? 12 : 0;
        const pre = flags & 0x08 ? nv * 4 : 0;
        const uvs = (flags >>> 16) & 0xff || (flags & 0x80 ? 2 : flags & 0x04 ? 1 : 0);
        step(body, 16, t(`Read the geometry struct at ${hx(body)}: format ${hx(flags)}, ${pl(nt, 'triangle', 'triangles')}, ${pl(nv, 'vertex', 'vertices')}, ${pl(m, 'morph target', 'morph targets')}.`, `${hx(body)} konumundaki geometri yapısını oku: biçim ${hx(flags)}, ${nt} üçgen, ${nv} köşe, ${m} morph hedefi.`)
          + (native ? t(' Bit 24 of the format is set: the vertex data is native, in the Native Data plugin, not in this struct.', ' Biçimin 24. biti açık: köşe verisi yerel, bu yapıda değil Native Data eklentisinde.')
            : t(` The format asks for ${pl(uvs, 'texture coordinate set', 'texture coordinate sets')}${pre ? ' and prelit colours' : ''}${light ? '; before RenderWare 3.4, 12 bytes of lighting come first' : ''}.`, ` Biçim ${uvs} doku koordinatı kümesi${pre ? ' ve önceden aydınlatma renkleri' : ''} ister${light ? '; RenderWare 3.4 öncesinde önce 12 byte aydınlatma gelir' : ''}.`)) + cut);
        if (native) return;
        const tri = body + 16 + light + pre + uvs * nv * 8;
        const arith = `${hx(body)} + 16${light ? ' + 12' : ''}${pre ? ` + ${nv} × 4` : ''}${uvs ? ` + ${uvs} × ${nv} × 8` : ''} = ${hx(tri)}`;
        const mo = tri + nt * 8;
        if (nt) {
          if (tri + 8 > end) return step(p, end - p, t(`The triangles would start at ${arith}, but the struct ends at ${hx(end)}: they are missing.`, `Üçgenler ${arith} konumunda başlardı, ama yapı ${hx(end)} konumunda bitiyor: üçgenler eksik.`));
          step(tri, nt * 8, t(`The triangles start at ${arith}: ${nt} × 8 = ${size(t, nt * 8)}, four 16-bit values each. The first names vertices ${r.u16(tri + 2)}, ${r.u16(tri)}, ${r.u16(tri + 6)} and material ${r.u16(tri + 4)}${mo > end ? `; but the struct ends at ${hx(end)}, before the list does` : ''}.`, `Üçgenler ${arith} konumunda başlar: ${nt} × 8 = ${size(t, nt * 8)}, her biri dört 16 bit değer. İlki ${r.u16(tri + 2)}, ${r.u16(tri)}, ${r.u16(tri + 6)} köşelerini ve ${r.u16(tri + 4)}. malzemeyi gösterir${mo > end ? `; ama yapı liste bitmeden ${hx(end)} konumunda bitiyor` : ''}.`));
        }
        if (!m) return;
        const at = nt ? `${hx(tri)} + ${nt} × 8 = ${hx(mo)}` : arith;
        if (mo + 24 > end) return step(p, end - p, t(`Morph target 0 would start at ${at}, but the struct ends at ${hx(end)}: it is missing.`, `0. morph hedefi ${at} konumunda başlardı, ama yapı ${hx(end)} konumunda bitiyor: hedef eksik.`));
        const hv = r.u32(mo + 16);
        const hn = r.u32(mo + 20);
        const k = (hv ? 1 : 0) + (hn ? 1 : 0);
        const what = t(hv && hn ? 'positions and normals' : hv ? 'positions' : 'normals', hv && hn ? 'konum ve normal verisi' : hv ? 'konum verisi' : 'normal verisi');
        const past = mo + 24 + k * nv * 12 > end ? t(` But the struct ends at ${hx(end)}, before they do.`, ` Ama yapı bunlar bitmeden ${hx(end)} konumunda bitiyor.`) : '';
        return step(mo, 24, t(`Morph target 0 starts at ${at}: a bounding sphere of radius ${f32(mo + 12)}, then positions: ${hv ? 'yes' : 'no'}, normals: ${hn ? 'yes' : 'no'}; so ${k ? `${k} × ${nv} × 12 = ${size(t, k * nv * 12)} of ${what} follow` : 'no vertex data follows'}${m > 1 ? `; ${pl(m - 1, 'more morph target comes', 'more morph targets come')} after it` : ''}.`, `0. morph hedefi ${at} konumunda başlar: ${f32(mo + 12)} yarıçaplı bir sınırlayıcı küre, ardından konum: ${hv ? 'evet' : 'hayır'}, normal: ${hn ? 'evet' : 'hayır'}; bu yüzden ${k ? `${k} × ${nv} × 12 = ${size(t, k * nv * 12)} ${what} gelir` : 'köşe verisi gelmez'}${m > 1 ? `; ondan sonra ${m - 1} morph hedefi daha gelir` : ''}.`) + past);
      }
      case 0x08: {
        if (have < 4) return short(4);
        const n = r.u32(body);
        const first = n && have >= 8 ? r.u32(body + 4) | 0 : null;
        return step(body, Math.min(4 + n * 4, have), t(`Read the material list struct at ${hx(body)}: ${pl(n, 'material', 'materials')}, then one index each; a negative index means a Material chunk follows, any other reuses an earlier material.${first === null ? '' : ` The first index is ${first}${first < 0 ? ', so a Material chunk follows' : ''}.`}`, `${hx(body)} konumundaki malzeme listesi yapısını oku: ${n} malzeme, ardından her biri için bir indeks; negatif indeks bir Malzeme parçasının geldiğini, başka bir değer önceki bir malzemenin yeniden kullanıldığını gösterir.${first === null ? '' : ` İlk indeks ${first}${first < 0 ? ', yani bir Malzeme parçası gelir' : ''}.`}`) + cut);
      }
      case 0x07: {
        if (have < 16) return short(16);
        const tex = r.u32(body + 12);
        const lit = v >= 0x30400 && have >= 28;
        const rgba = `${b[body + 4]}, ${b[body + 5]}, ${b[body + 6]}, ${b[body + 7]}`;
        return step(body, lit ? 28 : 16, t(`Read the material struct at ${hx(body)}: colour RGBA ${rgba} at ${hx(body + 4)}, textured ${tex ? 'yes, so a Texture chunk follows' : 'no'}${lit ? `, then ambient ${f32(body + 16)}, specular ${f32(body + 20)} and diffuse ${f32(body + 24)}` : ''}.`, `${hx(body)} konumundaki malzeme yapısını oku: ${hx(body + 4)} konumunda RGBA ${rgba} rengi, dokulu ${tex ? 'evet, yani bir Doku parçası gelir' : 'hayır'}${lit ? `, ardından ortam ${f32(body + 16)}, yansıma ${f32(body + 20)} ve dağınık ${f32(body + 24)}` : ''}.`)
          + (v >= 0x30400 && !lit ? t(` RenderWare ${vstr(v)} puts 12 bytes of lighting after these, but the struct ends at ${hx(end)}: they are missing.`, ` RenderWare ${vstr(v)} bunlardan sonra 12 byte aydınlatma koyar, ama yapı ${hx(end)} konumunda bitiyor: aydınlatma eksik.`) : '') + cut);
      }
      case 0x14: {
        if (v < 0x30400) {
          if (have < 12) return short(12);
          const fi = r.u32(body);
          return step(body, 12, t(`Read the atomic struct at ${hx(body)}: frame index ${fi}, so this atomic sits at frame ${fi} of the frame list, then flags and an unused word. Before RenderWare 3.0.4.0 there is no geometry index: the Geometry chunk follows inside this Atomic.`, `${hx(body)} konumundaki atomic yapısını oku: çerçeve indeksi ${fi}, yani bu atomic çerçeve listesindeki ${fi}. çerçevede durur; ardından bayraklar ve kullanılmayan bir word gelir. RenderWare 3.0.4.0’dan önce geometri indeksi yoktur: Geometri parçası bu Atomic’in içinde gelir.`) + cut);
        }
        if (have < 8) return short(8);
        const [fi, gi] = [r.u32(body), r.u32(body + 4)];
        return step(body, 8, t(`Read the atomic struct at ${hx(body)}: frame index ${fi} and geometry index ${gi}, so this atomic draws geometry ${gi} of the geometry list at frame ${fi} of the frame list.`, `${hx(body)} konumundaki atomic yapısını oku: çerçeve indeksi ${fi}, geometri indeksi ${gi}; bu atomic, geometri listesindeki ${gi}. geometriyi çerçeve listesindeki ${fi}. çerçevede çizer.`) + cut);
      }
      case 0x16: {
        if (have < 4) return short(4);
        const old = v < 0x36000;
        const [n, d] = old ? [r.u32(body), 0] : [r.u16(body), r.u16(body + 2)];
        const dev = DEVICES[d] ? ` (${DEVICES[d]})` : '';
        return step(body, 4, t(`Read the texture dictionary struct at ${hx(body)}: ${pl(n, 'texture', 'textures')} in ${old ? '32 bits; the device ID field exists only from RenderWare 3.6 on' : `16 bits, then device ID ${d}${dev} in 16 bits`}. ${n ? `${n} Texture Native ${n === 1 ? 'chunk follows' : 'chunks follow'}` : 'No Texture Native chunk follows'}.`, `${hx(body)} konumundaki doku sözlüğü yapısını oku: ${old ? `32 bitte ${n} doku; aygıt kimliği alanı yalnızca RenderWare 3.6’dan itibaren vardır` : `16 bitte ${n} doku, ardından 16 bitte ${d}${dev} aygıt kimliği`}. ${n ? `Ardından ${n} Yerel doku parçası gelir` : 'Ardından Yerel doku parçası gelmez'}.`) + cut);
      }
    }
    step(p, end - p, t(`The ${nm(parent)} struct at ${hx(p)} holds ${size(t, sz)}; this walk does not read its fields.`, `${hx(p)} konumundaki ${nm(parent)} yapısı ${size(t, sz)} tutar; bu okuma alanlarına bakmaz.`) + cut);
  };

  /** Walks the chunk at p inside a chunk of type `parent` that ends at pe; returns where the next sibling starts. */
  const visit = (p: number, pe: number, parent: number, v: number, depth: number, force = false): number => {
    const lim = Math.min(pe, len);
    if (lim - p < HDR) {
      const n = lim - p;
      step(p, n, lim === len
        ? t(`Only ${size(t, n)} ${n === 1 ? 'remains' : 'remain'} at ${hx(p)} before the file ends; a chunk header needs 12, so the file is cut here.`, `${hx(p)} konumunda dosya bitmeden önce yalnızca ${size(t, n)} kalıyor; bir parça başlığı 12 byte gerektirir, dosya burada kesik.`)
        : t(`Only ${size(t, n)} ${n === 1 ? 'remains' : 'remain'} at ${hx(p)} before the ${nm(parent)} ends at ${hx(lim)}; a chunk header needs 12, so they are not a chunk.`, `${hx(p)} konumunda, ${hx(lim)} konumunda biten ${nm(parent)} bitmeden önce yalnızca ${size(t, n)} kalıyor; bir parça başlığı 12 byte gerektirir, bunlar bir parça değil.`), force);
      return lim;
    }
    const type = r.u32(p);
    const sz = r.u32(p + 4);
    const cv = rwVersion(r.u32(p + 8))?.v ?? v;
    const body = p + HDR;
    const want = body + sz;
    const end = Math.min(want, lim);
    const cut = want > len ? t(` But the file ends at ${hx(len)}: the chunk is cut.`, ` Ama dosya ${hx(len)} konumunda bitiyor: parça kesik.`)
      : want > pe ? t(` But the ${nm(parent)} that holds it ends at ${hx(pe)}: the chunk overruns it.`, ` Ama onu içeren ${nm(parent)} ${hx(pe)} konumunda bitiyor: parça onu aşıyor.`) : '';
    if (type === 0x01) return (struct(parent, p, body, end, sz, cv, cut), end);
    if (type === 0x02) {
      const s = b.subarray(body, Math.min(end, body + 41));
      const z = s.indexOf(0);
      const text = JSON.stringify(String.fromCharCode(...s.subarray(0, Math.min(z < 0 ? s.length : z, 40))));
      const more = z < 0 && end - body > 40;
      step(p, end - p, t(`The String at ${hx(p)} holds ${text}${more ? ' and more' : ''} in ${size(t, sz)}${z < 0 ? '' : ', ended by a zero byte'}.`, `${hx(p)} konumundaki Dize ${size(t, sz)} içinde ${text}${more ? ' ve devamını' : ''} tutar${z < 0 ? '' : '; sıfır byte’la biter'}.`) + cut);
      return end;
    }
    if (type === 0x03) {
      const kids: string[] = [];
      let k = 0;
      for (let q = body; q + HDR <= end; q += HDR + r.u32(q + 4)) if (k++ < 3) kids.push(`${hx(r.u32(q))} ${nm(r.u32(q))}`);
      const list = k ? `: ${kids.join(', ')}${k > 3 ? t(` and ${k - 3} more`, ` ve ${k - 3} tane daha`) : ''}` : '';
      // in a Frame List the Extensions belong to the frames, one each in order; the walk only reaches the first
      const owner = parent === 0x0e ? t('frame 0', '0. çerçeve') : t(`this ${nm(parent)}`, `bu ${nm(parent)}`);
      step(p, end - p, (!sz ? t(`The Extension at ${hx(p)} is empty: a body of 0 bytes, so ${owner} has no plugin data.`, `${hx(p)} konumundaki Uzantı boş: gövde 0 byte, yani ${owner} için eklenti verisi yok.`)
        : t(`The Extension at ${hx(p)} holds ${size(t, sz)} of plugin data in ${pl(k, 'chunk', 'chunks')}${list}. Each belongs to the plugin registered for its type; this walk does not decode them.`, `${hx(p)} konumundaki Uzantı ${k} parçada ${size(t, sz)} eklenti verisi tutar${list}. Her biri kendi türü için kayıtlı eklentiye aittir; bu okuma onları çözmez.`)) + cut);
      return end;
    }
    const head = t(`Read the ${depth ? '' : '12-byte '}chunk header at ${hx(p)}: type ${hx(type)}, ${nm(type)}, with a body of ${size(t, sz)}`, `${hx(p)} konumundaki ${depth ? '' : '12 byte’lık '}parça başlığını oku: tür ${hx(type)}, ${nm(type)}, gövde ${size(t, sz)}`);
    if (!CONTAINER.has(type) || depth >= MAX_DEPTH) {
      step(p, HDR, head + (CONTAINER.has(type)
        ? t(`; it is nested ${depth} levels deep, past what this walk follows, so skip it to ${hx(body)} + ${sz} = ${hx(want)}.`, `; ${depth} düzey derinde, bu okumanın izlediğinden derin; ${hx(body)} + ${sz} = ${hx(want)} konumuna atla.`)
        : t(`; this walk does not decode its body, so skip it to ${hx(body)} + ${sz} = ${hx(want)}.`, `; bu okuma gövdesini çözmez, ${hx(body)} + ${sz} = ${hx(want)} konumuna atla.`)) + cut);
      if (!depth) stamp(p + 8);
      return end;
    }
    step(p, HDR, head + t(`, so its chunks run from ${hx(body)} to ${hx(body)} + ${sz} = ${hx(want)}.`, `; alt parçaları ${hx(body)} ile ${hx(body)} + ${sz} = ${hx(want)} arasında.`) + cut);
    if (!depth) stamp(p + 8);
    const seen = new Set<number>();
    let q = body;
    let runN = 0;
    let runAt = 0;
    let runT = 0;
    let lastAt = -1;
    let lastT = 0;
    const flush = () => {
      if (runN) step(runAt, HDR, runN === 1
        ? t(`One more ${nm(runT)} chunk follows at ${hx(runAt)}; it is read the same way.`, `${hx(runAt)} konumunda bir ${nm(runT)} parçası daha gelir; aynı şekilde okunur.`)
        : t(`${runN} more ${nm(runT)} chunks follow, each where the one before ends; the last starts at ${hx(runAt)}.`, `Her biri öncekinin bittiği yerde başlayan ${runN} ${nm(runT)} parçası daha gelir; sonuncusu ${hx(runAt)} konumunda başlar.`));
      runN = 0;
    };
    while (q < end) {
      if (end - q < HDR) {
        flush();
        visit(q, end, type, cv, depth + 1, !depth);
        lastAt = -1;
        break;
      }
      const ct = r.u32(q);
      lastAt = q;
      lastT = ct;
      if (steps >= TOUR_STEPS || seen.has(ct)) {
        if (steps >= TOUR_STEPS) lost = true;
        else {
          if (runN && runT !== ct) flush();
          runN++;
          runAt = q;
          runT = ct;
        }
        q = Math.min(q + HDR + r.u32(q + 4), end);
        continue;
      }
      flush();
      seen.add(ct);
      q = visit(q, end, type, cv, depth + 1);
    }
    flush();
    const le = lastAt < 0 ? 0 : lastAt + HDR + r.u32(lastAt + 4);
    if (!depth && lost && lastAt >= 0) step(lastAt, HDR, le > end
      ? t(`Follow the sizes through the rest of the ${nm(type)}: its last chunk, ${nm(lastT)} at ${hx(lastAt)}, asks to end at ${hx(le)}, past the ${hx(end)} where the walk stops.`, `${nm(type)} içindeki kalan parçaları boyutlarıyla izle: son parça, ${hx(lastAt)} konumundaki ${nm(lastT)}, ${hx(le)} konumunda bitmek istiyor; bu, okumanın durduğu ${hx(end)} konumunu aşıyor.`)
      : t(`Follow the sizes through the rest of the ${nm(type)}: its last chunk, ${nm(lastT)} at ${hx(lastAt)}, ends at ${hx(end)}.`, `${nm(type)} içindeki kalan parçaları boyutlarıyla izle: son parça, ${hx(lastAt)} konumundaki ${nm(lastT)}, ${hx(end)} konumunda biter.`), true);
    return end;
  };

  let p = visit(0, len, 0, 0x36003, 0, true);
  let n = 0;
  let last = 0;
  let want = 0;
  for (; p + HDR <= len && TOP.has(r.u32(p)) && rwVersion(r.u32(p + 8)); n++) p = Math.min((want = (last = p) + HDR + r.u32(p + 4)), len);
  const cut = want > len ? t(` But the file ends at ${hx(len)}: the chunk is cut.`, ` Ama dosya ${hx(len)} konumunda bitiyor: parça kesik.`) : '';
  if (n) step(last, HDR, (n === 1
    ? t(`Another top-level chunk follows at ${hx(last)}: ${nm(r.u32(last))}, read the same way from its own header; it ${cut ? 'would end' : 'ends'} at ${hx(want)}.`, `${hx(last)} konumunda bir üst düzey parça daha gelir: ${nm(r.u32(last))}; kendi başlığından aynı şekilde okunur ve ${hx(want)} konumunda ${cut ? 'biterdi' : 'biter'}.`)
    : t(`${n} more top-level chunks follow, each where the one before ends; the last, ${nm(r.u32(last))} at ${hx(last)}, ${cut ? 'would end' : 'ends'} at ${hx(want)}.`, `Her biri öncekinin bittiği yerde başlayan ${n} üst düzey parça daha gelir; sonuncusu, ${hx(last)} konumundaki ${nm(r.u32(last))}, ${hx(want)} konumunda ${cut ? 'biterdi' : 'biter'}.`)) + cut, true);
  if (p < len) step(p, len - p, t(`The ${size(t, len - p)} from ${hx(p)} to the end do not start another top-level chunk: they are trailing data.`, `${hx(p)} konumundan sona kadarki ${size(t, len - p)} yeni bir üst düzey parça başlatmıyor: bunlar sondaki veri.`), true);
}
