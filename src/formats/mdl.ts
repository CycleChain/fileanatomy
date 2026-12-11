import { at, by, hx } from '../core/bytes';
import type { Bit, Builder, Kind } from '../core/model';

const HDR = 84;
/** Rows mapped one by one per table (texture coordinates, triangles, frame vertices); the rest of a longer table is one field. */
const MAX_ROWS = 4096;

/** 'IDPO', version 6, a positive frame count, non-negative counts and sync type 0 or 1. */
export function mdlMatch(b: Uint8Array) {
  if (b.length < HDR || !at(b, 0, 'IDPO')) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const i = (o: number) => v.getInt32(o, true);
  return i(4) === 6 && i(48) >= 0 && i(52) >= 0 && i(56) >= 0 && i(60) >= 0 && i(64) >= 0 && i(68) >= 1 && (i(72) === 0 || i(72) === 1);
}

const fl = (x: number) => String(+x.toPrecision(6));

export function mdl(b: Uint8Array, B: Builder) {
  const { t } = B;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const fits = (o: number, n: number) => o + n <= b.length;
  const i32 = (o: number) => v.getInt32(o, true);
  const f32 = (o: number) => v.getFloat32(o, true);
  const vec = (o: number) => `(${fl(f32(o))}, ${fl(f32(o + 4))}, ${fl(f32(o + 8))})`;
  const units = t('units', 'birim');
  /** Adds a field whose value is read only when the whole field is in the file; false (and the file marked short) when it is cut. */
  const put = (o: number, n: number, k: Kind, name: string, val: () => string, desc: string) => {
    if (fits(o, n)) {
      B.add(o, n, k, name, val(), desc);
      return true;
    }
    if (o < b.length) B.add(o, n, k, name, t('cut', 'kesik'), desc);
    B.short(b.length);
    return false;
  };
  /** A count read as a signed 32-bit integer; negative counts are marked and read as 0. */
  const count = (o: number, name: string, desc: string, k: Kind = 'len', unit = '') => {
    if (!put(o, 4, k, name, () => `${i32(o)}${unit}`, desc)) return -1;
    const n = i32(o);
    if (n < 0) B.bad();
    return Math.max(0, n);
  };
  const ffront = t('faces front', 'önü');

  // Header
  B.group(t('Header', 'Başlık'));
  if (!put(0, 4, 'sig', t('Magic', 'Sihirli sayı'), () => String.fromCharCode(...b.subarray(0, 4)), t('The ASCII letters IDPO (“id polygon”): a Quake 1 alias model.', 'ASCII IDPO harfleri (“id polygon”): bir Quake 1 alias modeli.'))) return;
  if (!put(4, 4, 'hdr', t('Version', 'Sürüm'), () => String(i32(4)), t('ALIAS_VERSION, 6 for every model Quake ships; the engine refuses any other value.', 'ALIAS_VERSION; Quake ile gelen her model için 6; motor başka bir değeri reddeder.'))) return;
  if (i32(4) !== 6) B.bad();
  if (!put(8, 12, 'hdr', t('Scale', 'Ölçek'), () => vec(8), t('Three floats: the size of one vertex step on x, y and z. A stored vertex coordinate (0-255) is multiplied by this…', 'Üç float: x, y ve z’de bir köşe adımının boyutu. Saklanan köşe koordinatı (0-255) bununla çarpılır…'))) return;
  if (!put(20, 12, 'hdr', t('Origin', 'Orijin'), () => `${vec(20)} ${units}`, t('…and this translation is added, giving the position in Quake units.', '…ve bu öteleme eklenir; sonuç Quake birimi cinsinden konumdur.'))) return;
  if (!put(32, 4, 'hdr', t('Bounding radius', 'Sınır yarıçapı'), () => `${fl(f32(32))} ${units}`, t('Radius of a sphere around the model origin that holds every vertex of every frame.', 'Model orijini çevresinde her karenin her köşesini içeren kürenin yarıçapı.'))) return;
  if (!put(36, 12, 'hdr', t('Eye position', 'Göz konumu'), () => `${vec(36)} ${units}`, t('Where the eyes are, relative to the model origin. Quake reads it but uses a fixed view height instead.', 'Gözlerin model orijinine göre konumu. Quake bunu okur ama yerine sabit bir bakış yüksekliği kullanır.'))) return;
  const nSkins = count(48, t('Skin count', 'Kaplama sayısı'), t('How many skins (textures) follow the header; each is a single image or a group of animated images.', 'Başlığı izleyen kaplama (doku) sayısı; her biri tek bir görüntü ya da canlandırılan görüntü grubudur.'));
  if (nSkins < 0) return;
  const sw = count(52, t('Skin width', 'Kaplama genişliği'), t('Width of every skin in pixels. The engine wants a multiple of 4.', 'Her kaplamanın piksel cinsinden genişliği. Motor 4’ün katı ister.'), 'hdr', ' px');
  if (sw < 0) return;
  const sh = count(56, t('Skin height', 'Kaplama yüksekliği'), t('Height of every skin in pixels.', 'Her kaplamanın piksel cinsinden yüksekliği.'), 'hdr', ' px');
  if (sh < 0) return;
  const nVerts = count(60, t('Vertex count', 'Köşe sayısı'), t('Vertices per frame; also the number of texture coordinates.', 'Kare başına köşe sayısı; doku koordinatlarının sayısı da budur.'));
  if (nVerts < 0) return;
  const nTris = count(64, t('Triangle count', 'Üçgen sayısı'), t('Triangles in the mesh; every frame shares them.', 'Ağdaki üçgen sayısı; her kare bunları paylaşır.'));
  if (nTris < 0) return;
  const nFrames = count(68, t('Frame count', 'Kare sayısı'), t('Frames that follow the triangles; each is a single pose or a group of timed poses.', 'Üçgenlerden sonra gelen kare sayısı; her biri tek bir poz ya da zamanlanmış pozlardan oluşan bir gruptur.'));
  if (nFrames < 0) return;
  if (!put(72, 4, 'hdr', t('Sync type', 'Eşzamanlama türü'), () => `${i32(72)} · ${i32(72) === 0 ? t('synchronized', 'eşzamanlı') : i32(72) === 1 ? t('random', 'rastgele') : t('unknown', 'bilinmiyor')}`, t('0 (ST_SYNC): every copy of the model animates its frame groups in step; 1 (ST_RAND): each starts at a random time.', '0 (ST_SYNC): modelin her kopyası kare gruplarını aynı anda oynatır; 1 (ST_RAND): her biri rastgele bir anda başlar.'))) return;
  if (i32(72) !== 0 && i32(72) !== 1) B.bad();
  const FLAGS = [
    [t('rocket', 'roket'), t('Leaves a rocket trail (EF_ROCKET).', 'Arkasında roket izi bırakır (EF_ROCKET).')],
    [t('grenade', 'el bombası'), t('Leaves a grenade smoke trail (EF_GRENADE).', 'Arkasında el bombası dumanı bırakır (EF_GRENADE).')],
    [t('gib', 'parça'), t('Leaves a blood trail (EF_GIB).', 'Arkasında kan izi bırakır (EF_GIB).')],
    [t('rotate', 'döner'), t('Spins in place, like pickups (EF_ROTATE).', 'Toplanabilir eşyalar gibi yerinde döner (EF_ROTATE).')],
    [t('tracer', 'iz'), t('Green tracer trail (EF_TRACER).', 'Yeşil iz (EF_TRACER).')],
    [t('zombie gib', 'zombi parçası'), t('Small blood trail (EF_ZOMGIB).', 'Küçük kan izi (EF_ZOMGIB).')],
    [t('tracer 2', 'iz 2'), t('Orange tracer trail (EF_TRACER2).', 'Turuncu iz (EF_TRACER2).')],
    [t('tracer 3', 'iz 3'), t('Purple tracer trail (EF_TRACER3).', 'Mor iz (EF_TRACER3).')],
  ];
  if (!put(76, 4, 'hdr', t('Flags', 'Bayraklar'), () => {
    const f = i32(76) >>> 0;
    const on = FLAGS.filter((_, k) => f & (1 << k)).map(([n]) => n);
    return `${hx(f)}${on.length ? ' · ' + on.join(', ') : ''}`;
  }, t('Trail and rotation effects the engine draws for every entity using this model.', 'Motorun bu modeli kullanan her varlık için çizdiği iz ve dönme efektleri.'))) return;
  B.bits(FLAGS.map(([name, desc], k): Bit => ({ at: k, name: name!, desc })), true);
  if (!put(80, 4, 'hdr', t('Size', 'Boyut'), () => fl(f32(80)), t('Average triangle size, written by the model compiler; Quake’s software renderer uses it to decide when a distant model can switch to its faster drawing path.', 'Model derleyicisinin yazdığı ortalama üçgen boyutu; Quake’in yazılım çizicisi, uzaktaki bir modelin daha hızlı çizim yoluna ne zaman geçeceğine bununla karar verir.'))) return;

  let p = HDR;
  const pix = sw * sh;
  const pixVal = `${sw} × ${sh} · ${by(pix)}`;
  const pixDesc = t('One byte per pixel, row by row from the top: indexes into the 256-colour Quake palette, which lives in gfx/palette.lmp, not in the model.', 'Piksel başına bir byte, en üst satırdan başlayarak: 256 renkli Quake paletine dizinler; palet modelde değil gfx/palette.lmp içindedir.');
  /** Timing floats of a skin or frame group; false when cut. */
  const intervals = (n: number) => {
    for (let k = 0; k < n; k++, p += 4) if (!put(p, 4, 'hdr', `${t('Interval', 'Aralık')} ${k}`, () => `${fl(f32(p))} s`, t('When this image or pose ends, in seconds from the start of the group’s cycle.', 'Bu görüntü ya da pozun grubun döngüsünün başından itibaren saniye cinsinden bittiği an.'))) return false;
    return true;
  };

  // Skins
  for (let s = 0; s < nSkins && p < b.length; s++) {
    B.group(`${t('Skin', 'Kaplama')} ${s}`);
    if (!put(p, 4, 'hdr', t('Skin type', 'Kaplama türü'), () => `${i32(p)} · ${i32(p) === 0 ? t('single', 'tek') : t('group', 'grup')}`, t('0: one image follows; any other value: a group of images that the engine cycles through.', '0: tek bir görüntü gelir; başka her değer: motorun sırayla gösterdiği bir görüntü grubu.'))) return;
    const group = i32(p) !== 0;
    p += 4;
    if (!group) {
      if (pix && !put(p, pix, 'dat', t('Pixels', 'Pikseller'), () => pixVal, pixDesc)) return;
      p += pix;
      continue;
    }
    const n = count(p, t('Skins in group', 'Gruptaki kaplamalar'), t('Images in this skin group.', 'Bu kaplama grubundaki görüntü sayısı.'));
    if (n < 0) return;
    p += 4;
    if (!intervals(Math.min(n, (b.length - p) / 4 + 1))) return;
    for (let k = 0; k < n && pix && p < b.length; k++, p += pix) if (!put(p, pix, 'dat', `${t('Pixels', 'Pikseller')} ${k}`, () => pixVal, pixDesc)) return;
  }

  /** A table of `n` rows of `size` bytes: the first MAX_ROWS row by row through `row`, the rest as one field. */
  const table = (n: number, size: number, name: string, row: (o: number, k: number) => void) => {
    const fit = Math.min(n, Math.floor((b.length - p) / size));
    for (let k = 0; k < Math.min(fit, MAX_ROWS); k++) row(p + k * size, k);
    if (fit > MAX_ROWS) B.add(p + MAX_ROWS * size, (fit - MAX_ROWS) * size, 'dat', t('More rows', 'Diğer satırlar'), `${fit - MAX_ROWS} ${name}`, t(`Only the first ${MAX_ROWS} rows are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} satır tek tek gösterilir.`));
    p += fit * size;
    if (fit < n) {
      if (p < b.length) B.add(p, b.length - p, 'dat', name, t('cut', 'kesik'));
      B.short(b.length);
      return false;
    }
    return true;
  };

  // Texture coordinates
  if (nVerts && p < b.length) {
    B.group(t('Texture coordinates', 'Doku koordinatları'));
    const ok = table(nVerts, 12, t('texture coordinates', 'doku koordinatı'), (o, k) => {
      const seam = i32(o);
      B.add(o, 4, 'hdr', `${t('Vertex', 'Köşe')} ${k} ${t('on seam', 'dikişte')}`, seam ? `${hx(seam >>> 0)} · ${t('yes', 'evet')}` : `0 · ${t('no', 'hayır')}`, t('Non-zero (0x20 in id models) when the vertex lies on the seam between the front and back halves of the skin: back-facing triangles shift its s by half the skin width.', 'Köşe kaplamanın ön ve arka yarıları arasındaki dikişteyse sıfırdan farklı (id modellerinde 0x20): arkaya bakan üçgenler s değerini kaplama genişliğinin yarısı kadar kaydırır.'));
      B.add(o + 4, 4, 'hdr', `${t('Vertex', 'Köşe')} ${k} s`, `${i32(o + 4)} px`, t('Horizontal position on the skin, in pixels from the left edge.', 'Kaplama üzerindeki yatay konum; sol kenardan piksel cinsinden.'));
      B.add(o + 8, 4, 'hdr', `${t('Vertex', 'Köşe')} ${k} t`, `${i32(o + 8)} px`, t('Vertical position on the skin, in pixels from the top edge.', 'Kaplama üzerindeki dikey konum; üst kenardan piksel cinsinden.'));
    });
    if (!ok) return;
  }

  // Triangles
  if (nTris && p < b.length) {
    B.group(t('Triangles', 'Üçgenler'));
    const ok = table(nTris, 16, t('triangles', 'üçgen'), (o, k) => {
      const ff = i32(o);
      B.add(o, 4, 'hdr', `${t('Triangle', 'Üçgen')} ${k} ${ffront}`, `${ff} · ${ff ? t('front', 'ön') : t('back', 'arka')}`, t('1 when the triangle maps to the front half of the skin; 0 when it maps to the back half, so seam vertices are shifted.', 'Üçgen kaplamanın ön yarısına eşleniyorsa 1; arka yarısına eşleniyorsa 0, böylece dikişteki köşeler kaydırılır.'));
      const ix = [i32(o + 4), i32(o + 8), i32(o + 12)];
      B.add(o + 4, 12, 'hdr', `${t('Triangle', 'Üçgen')} ${k} ${t('vertices', 'köşeleri')}`, ix.join(', '), t('Three vertex indexes, each pointing at a texture coordinate and at that vertex in every frame.', 'Üç köşe dizini; her biri bir doku koordinatına ve her karede o köşeye işaret eder.'));
      if (ix.some((x) => x < 0 || x >= nVerts)) B.bad();
    });
    if (!ok) return;
  }

  // Frames
  const [sx, sy, sz, ox, oy, oz] = [8, 12, 16, 20, 24, 28].map(f32);
  const tv = (o: number) => `(${b[o]}, ${b[o + 1]}, ${b[o + 2]})`;
  const bbox = (o: number) => {
    if (!put(o, 4, 'hdr', t('Bounding box min', 'Sınır kutusu en küçük'), () => tv(o), t('Smallest packed x, y, z of the vertices (trivertx_t; the fourth byte is a normal index).', 'Köşelerin paketlenmiş en küçük x, y, z değeri (trivertx_t; dördüncü byte normal dizinidir).'))) return false;
    return put(o + 4, 4, 'hdr', t('Bounding box max', 'Sınır kutusu en büyük'), () => tv(o + 4), t('Largest packed x, y, z of the vertices.', 'Köşelerin paketlenmiş en büyük x, y, z değeri.'));
  };
  /** One pose: bounding box, 16-byte name and the vertices; false when cut. */
  const pose = () => {
    if (!bbox(p)) return false;
    p += 8;
    if (!put(p, 16, 'str', t('Frame name', 'Kare adı'), () => {
      const s = b.subarray(p, p + 16);
      const z = s.indexOf(0);
      return String.fromCharCode(...s.subarray(0, z < 0 ? 16 : z));
    }, t('NUL-padded name of the pose, such as run1 or death3; QuakeC code refers to frames by number, the name is for tools.', 'Pozun NUL ile doldurulmuş adı, run1 ya da death3 gibi; QuakeC kodu karelere numarayla başvurur, ad araçlar içindir.'))) return false;
    p += 16;
    return table(nVerts, 4, t('vertices', 'köşe'), (o, k) => {
      const pos = `(${fl(b[o]! * sx! + ox!)}, ${fl(b[o + 1]! * sy! + oy!)}, ${fl(b[o + 2]! * sz! + oz!)})`;
      B.add(o, 4, 'dat', `${t('Frame vertex', 'Kare köşesi')} ${k}`, `${tv(o)} → ${pos} · ${t('normal', 'normal')} ${b[o + 3]}`, t('Packed x, y, z (one byte each, scaled by the header’s scale and origin into Quake units) and an index into the 162 precomputed normals used for lighting.', 'Paketlenmiş x, y, z (her biri bir byte; başlıktaki ölçek ve orijinle Quake birimine çevrilir) ve aydınlatmada kullanılan 162 hazır normale bir dizin.'));
    });
  };
  for (let f = 0; f < nFrames && p < b.length; f++) {
    const group = fits(p, 4) && i32(p) !== 0;
    B.group(`${group ? t('Frame group', 'Kare grubu') : t('Frame', 'Kare')} ${f}`);
    if (!put(p, 4, 'hdr', t('Frame type', 'Kare türü'), () => `${i32(p)} · ${group ? t('group', 'grup') : t('single', 'tek')}`, t('0: one pose follows; any other value: a group of poses played in a loop, like a flame or a pickup’s idle animation.', '0: tek bir poz gelir; başka her değer: alev ya da bir eşyanın bekleme animasyonu gibi döngüyle oynatılan poz grubu.'))) return;
    p += 4;
    if (!group) {
      if (!pose()) return;
      continue;
    }
    const n = count(p, t('Frames in group', 'Gruptaki kareler'), t('Poses in this frame group.', 'Bu kare grubundaki poz sayısı.'));
    if (n < 0) return;
    p += 4;
    if (!bbox(p)) return;
    p += 8;
    if (!intervals(Math.min(n, (b.length - p) / 4 + 1))) return;
    for (let k = 0; k < n && p < b.length; k++) {
      B.group(`${t('Frame', 'Kare')} ${f}.${k}`);
      if (!pose()) return;
    }
  }

  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last frame; the model does not point to them.', 'Son kareden sonraki byte’lar; model onlara işaret etmez.'));
    B.trailing();
  }
}
