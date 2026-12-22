import { at, badFloat, by, float, hx } from '../core/bytes';
import type { Bit, Builder, Kind } from '../core/model';
import { size } from '../core/model';
import { nums } from './bmp';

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
  tour(b, B);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const fits = (o: number, n: number) => o + n <= b.length;
  const i32 = (o: number) => v.getInt32(o, true);
  const f32 = (o: number) => v.getFloat32(o, true);
  const num = (x: number, unit = '') => float(t, x, unit, fl);
  const vec = (o: number) => `(${num(f32(o))}, ${num(f32(o + 4))}, ${num(f32(o + 8))})`;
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
  /** As `put`, for floats: one that is infinite or not a number is suspicious. */
  const floats = (...a: Parameters<typeof put>) => {
    if (!put(...a)) return false;
    if (badFloat(b, a[0], a[0] + a[1]) >= 0) B.bad('warn');
    return true;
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
  if (!floats(8, 12, 'hdr', t('Scale', 'Ölçek'), () => vec(8), t('Three floats: the size of one vertex step on x, y and z. A stored vertex coordinate (0-255) is multiplied by this…', 'Üç float: x, y ve z’de bir köşe adımının boyutu. Saklanan köşe koordinatı (0-255) bununla çarpılır…'))) return;
  if (!floats(20, 12, 'hdr', t('Origin', 'Orijin'), () => `${vec(20)} ${units}`, t('…and this translation is added, giving the position in Quake units.', '…ve bu öteleme eklenir; sonuç Quake birimi cinsinden konumdur.'))) return;
  if (!floats(32, 4, 'hdr', t('Bounding radius', 'Sınır yarıçapı'), () => num(f32(32), ` ${units}`), t('Radius of a sphere around the model origin that holds every vertex of every frame.', 'Model orijini çevresinde her karenin her köşesini içeren kürenin yarıçapı.'))) return;
  if (!floats(36, 12, 'hdr', t('Eye position', 'Göz konumu'), () => `${vec(36)} ${units}`, t('Where the eyes are, relative to the model origin. Quake reads it but uses a fixed view height instead.', 'Gözlerin model orijinine göre konumu. Quake bunu okur ama yerine sabit bir bakış yüksekliği kullanır.'))) return;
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
  if (!floats(80, 4, 'hdr', t('Size', 'Boyut'), () => num(f32(80)), t('Average triangle size, written by the model compiler; Quake’s software renderer uses it to decide when a distant model can switch to its faster drawing path.', 'Model derleyicisinin yazdığı ortalama üçgen boyutu; Quake’in yazılım çizicisi, uzaktaki bir modelin daha hızlı çizim yoluna ne zaman geçeceğine bununla karar verir.'))) return;

  let p = HDR;
  const pix = sw * sh;
  const pixVal = `${sw} × ${sh} · ${by(pix)}`;
  const pixDesc = t('One byte per pixel, row by row from the top: indexes into the 256-colour Quake palette, which lives in gfx/palette.lmp, not in the model.', 'Piksel başına bir byte, en üst satırdan başlayarak: 256 renkli Quake paletine dizinler; palet modelde değil gfx/palette.lmp içindedir.');
  /** Timing floats of a skin or frame group; false when cut. */
  const intervals = (n: number) => {
    for (let k = 0; k < n; k++, p += 4) if (!floats(p, 4, 'hdr', `${t('Interval', 'Aralık')} ${k}`, () => num(f32(p), ' s'), t('When this image or pose ends, in seconds from the start of the group’s cycle.', 'Bu görüntü ya da pozun grubun döngüsünün başından itibaren saniye cinsinden bittiği an.'))) return false;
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
      const pos = `(${num(b[o]! * sx! + ox!)}, ${num(b[o + 1]! * sy! + oy!)}, ${num(b[o + 2]! * sz! + oz!)})`;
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

const EF = ['EF_ROCKET', 'EF_GRENADE', 'EF_GIB', 'EF_ROTATE', 'EF_TRACER', 'EF_ZOMGIB', 'EF_TRACER2', 'EF_TRACER3'];

/** The read-order tour, in the order Quake's Mod_LoadAliasModel works: the header, then skins, texture coordinates, triangles and frames, each found by adding up the sizes before it. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const num = nums(t);
  let told = false;
  let said = false;
  /** B.step, noting that the end was told only when the step lands inside the file and is kept. */
  const step = (o: number, n: number, say: string) => {
    if (said && o < len) told = true;
    said = false;
    B.step(o, n, say);
  };
  if (len < HDR) return step(0, len, t(`The file is only ${size(t, len)} long; the header needs 84, so there is nothing more to read.`, `Dosya yalnızca ${size(t, len)}; başlık 84 byte gerektirir, okunacak başka bir şey yok.`));
  const v = new DataView(b.buffer, b.byteOffset, len);
  const i32 = (o: number) => v.getInt32(o, true);
  const fr = (x: number, unit = '') => float(t, x, unit, (y) => t(fl(y), fl(y).replace('.', ',')));
  const vec = (o: number) => `(${[0, 4, 8].map((k) => fr(v.getFloat32(o + k, true))).join(t(', ', '; '))})`;
  /** Says so when a section would run past the end of the file. */
  const ends = (e: number) => {
    if (!(e > len)) return '';
    said = true;
    return t(` The file ends at ${hx(len)}, inside it.`, ` Dosya onun içinde, ${hx(len)} konumunda bitiyor.`);
  };
  const fin = (e: number) => e === len ? t(', the end of the file.', '; dosyanın sonu da orası.') : '.';
  /** Up to four interval floats of a group, and Quake's rule on them. */
  const ivs = (o: number, n: number, img: boolean) => {
    const xs: number[] = [];
    for (let k = 0; k < Math.min(n, 4) && o + 4 * k + 4 <= len; k++) xs.push(v.getFloat32(o + 4 * k, true));
    const list = xs.length ? ': ' + xs.map((x) => fr(x, t(' s', ' sn'))).join(t(', ', '; ')) + (n > xs.length ? t(', …', '; …') : '') : '';
    return t(`Read the ${num(n)} interval float${n === 1 ? '' : 's'}${list}; each is when its ${img ? 'image' : 'pose'} ends, in seconds from the start of the cycle.`, `${num(n)} aralık float’unu oku${list}; her biri ${img ? 'görüntüsünün' : 'pozunun'} döngü başından itibaren saniye cinsinden bittiği andır.`)
      + (xs.some((x) => x <= 0) ? t(' Quake’s loader stops on an interval of 0 or less.', ' Quake’in yükleyicisi 0 ya da daha küçük bir aralıkta durur.') : '') + ends(o + 4 * n);
  };

  const magic = String.fromCharCode(...b.subarray(0, 4)).replace(/[^\x20-\x7e]/g, '.');
  const idpo = magic === 'IDPO';
  step(0, 4, t(`Read the 84-byte header from the start. The magic is “${magic}”`, `84 byte’lık başlığı baştan oku. Sihirli sayı “${magic}”`)
    + (idpo ? t(': a Quake 1 alias model.', ': bir Quake 1 alias modeli.') : t(', not IDPO: this is not a Quake 1 alias model.', '; IDPO değil: bu bir Quake 1 alias modeli değil.')));
  if (!idpo) return;
  const ver = i32(4);
  step(4, 4, t(`Version ${ver}`, `Sürüm ${ver}`) + (ver === 6 ? t(', the only version Quake loads.', '; Quake’in yüklediği tek sürüm.') : t(': Quake’s loader stops on any version but 6.', ': Quake’in yükleyicisi 6 dışındaki her sürümde durur.')));
  step(8, 24, t(`Scale ${vec(8)} and origin ${vec(20)}: every packed vertex byte becomes byte × scale + origin, in Quake units.`, `Ölçek ${vec(8)} ve orijin ${vec(20)}: paketlenmiş her köşe byte’ı byte × ölçek + orijin olur, Quake birimi cinsinden.`));

  const [rS, sw, sh, rV, rT, rF] = [48, 52, 56, 60, 64, 68].map(i32) as [number, number, number, number, number, number];
  const [S, V, T, F] = [rS, rV, rT, rF].map((x) => Math.max(0, x)) as [number, number, number, number];
  const pix = Math.max(0, sw) * Math.max(0, sh);
  const stop: string[] = [];
  if (rS < 1) stop.push(t('fewer than 1 skin', '1’den az kaplama'));
  if (sw & 3) stop.push(t(`a skin width of ${num(sw)}, not a multiple of 4`, `4’ün katı olmayan kaplama genişliği (${num(sw)})`));
  if (rV <= 0) stop.push(t('no vertices', 'köşe yok'));
  if (rT <= 0) stop.push(t('no triangles', 'üçgen yok'));
  if (rF < 1) stop.push(t('fewer than 1 frame', '1’den az kare'));
  step(48, 24, t(`Note the counts: ${num(rS)} skin${rS === 1 ? '' : 's'} of ${num(sw)} × ${num(sh)} pixels, ${num(rV)} ${rV === 1 ? 'vertex' : 'vertices'}, ${num(rT)} triangle${rT === 1 ? '' : 's'}, ${num(rF)} frame${rF === 1 ? '' : 's'}. The file holds no offsets: each section starts where the one before ends, so a reader computes every size to find the next.`,
    `Sayıları not et: ${num(sw)} × ${num(sh)} piksellik ${num(rS)} kaplama, ${num(rV)} köşe, ${num(rT)} üçgen, ${num(rF)} kare. Dosyada ofset yok: her bölüm bir öncekinin bittiği yerde başlar; okuyucu sonrakini bulmak için her boyutu hesaplar.`)
    + (stop.length ? t(` Quake’s loader stops on ${stop.join(', ')}.`, ` Quake’in yükleyicisi şunlarda durur: ${stop.join(', ')}.`) : ''));
  const sy = i32(72);
  const f = i32(76) >>> 0;
  const on = EF.filter((_, k) => f & (1 << k));
  step(72, 8, t(`Sync type ${sy}`, `Eşzamanlama türü ${sy}`)
    + (sy === 0 ? t(': every copy plays its skin and frame groups in step', ': her kopya kaplama ve kare gruplarını aynı anda oynatır') : sy === 1 ? t(': each copy starts its skin and frame groups at a random time', ': her kopya kaplama ve kare gruplarına rastgele bir anda başlar') : t(', which Quake does not define (0 or 1)', '; Quake bunu tanımlamaz (0 ya da 1)'))
    + t(`; flags ${hx(f)}`, `; bayraklar ${hx(f)}`) + (on.length ? `: ${on.join(', ')}.` : t(', no effects.', ', efekt yok.')));

  // Skins: only the first is shown step by step, the rest are walked to find where they end.
  let p = HDR;
  let s = 0;
  let first = 0;
  for (; s < S && p + 4 <= len; s++) {
    const ty = i32(p);
    const q = p;
    if (!ty) {
      p += 4 + pix;
      if (!s) step(q, 4 + pix, t(`Skin 0 at ${hx(q)}: type 0, one image of ${num(sw)} × ${num(sh)} = ${size(t, pix)}, a palette index per pixel. It ends at ${hx(q)} + 4 + ${num(pix)} = ${hx(p)}.`, `${hx(q)} konumundaki kaplama 0: tür 0, ${num(sw)} × ${num(sh)} = ${size(t, pix)} tutan tek görüntü; piksel başına bir palet dizini. ${hx(q)} + 4 + ${num(pix)} = ${hx(p)} konumunda biter.`) + ends(p));
    } else {
      const n = p + 8 <= len ? Math.max(0, i32(p + 4)) : 0;
      p += 8 + n * (4 + pix);
      if (!s) {
        step(q, 8, (q + 8 > len ? t(`Skin 0 at ${hx(q)}: type ${ty}, a group.`, `${hx(q)} konumundaki kaplama 0: tür ${ty}, bir grup.`) : t(`Skin 0 at ${hx(q)}: type ${ty}, a group of ${num(n)} image${n === 1 ? '' : 's'}.`, `${hx(q)} konumundaki kaplama 0: tür ${ty}, ${num(n)} görüntülük bir grup.`)) + ends(q + 8));
        if (n) step(q + 8, 4 * n, ivs(q + 8, n, true));
        const im = q + 8 + 4 * n;
        if (n && pix) step(im, n * pix, t(`The ${num(n)} images of ${size(t, pix)} follow at ${hx(im)}; the group ends at ${hx(im)} + ${num(n)} × ${num(pix)} = ${hx(p)}.`, `${size(t, pix)} tutan ${num(n)} görüntü ${hx(im)} konumundan başlar; grup ${hx(im)} + ${num(n)} × ${num(pix)} = ${hx(p)} konumunda biter.`) + ends(p));
      }
    }
    if (!s) first = p;
  }
  const cut = s < S || p > len;
  if (S > 1 && s > 1) step(first, Math.min(p, len) - first, cut
    ? t(`Walk the other skins the same way, each sized by its type: the file ends at ${hx(len)}, before skin ${num(s - +(p > len))} is complete.`, `Diğer kaplamaları da türlerine göre boyutlandırarak aynı yoldan geç: dosya ${hx(len)} konumunda, kaplama ${num(s - +(p > len))} tamamlanmadan bitiyor.`)
    : t(`Walk skins 1 to ${num(S - 1)} the same way, each sized by its type; they end at ${hx(p)}.`, `Kalan ${num(S - 1)} kaplamayı da türlerine göre boyutlandırarak aynı yoldan geç; ${hx(p)} konumunda biterler.`));
  else if (cut && !told) step(Math.min(p, len - 1), 1, p > len ? t(`The file ends at ${hx(len)}, inside skin ${num(s - 1)}.`, `Dosya kaplama ${num(s - 1)} içinde, ${hx(len)} konumunda bitiyor.`) : t(`The file ends at ${hx(len)}, before skin ${num(s)} is read.`, `Dosya kaplama ${num(s)} okunmadan, ${hx(len)} konumunda bitiyor.`));
  if (cut) return;

  /** The file stops exactly where the next section should start. */
  const gone = (en: string, tr: string) => {
    told = true;
    step(len - 1, 1, t(`The file ends at ${hx(len)}, before the ${en}.`, `Dosya ${tr} önce, ${hx(len)} konumunda bitiyor.`));
  };
  if (V && p >= len) return gone('texture coordinates', 'doku koordinatlarından');
  if (V) {
    const e = p + 12 * V;
    step(p, 12 * V, t(`Texture coordinates start right after the skins, at ${hx(p)}: ${num(V)} × 12 bytes (on-seam flag, s, t) = ${size(t, 12 * V)}, up to ${hx(e)}.`, `Doku koordinatları kaplamaların hemen ardından, ${hx(p)} konumunda başlar: ${num(V)} × 12 byte (dikiş bayrağı, s, t) = ${size(t, 12 * V)}, ${hx(e)} konumuna kadar.`)
      + (p + 12 <= len ? t(` Vertex 0 sits at s ${num(i32(p + 4))}, t ${num(i32(p + 8))}${i32(p) ? ', on the seam' : ''}.`, ` Köşe 0 s ${num(i32(p + 4))}, t ${num(i32(p + 8))} noktasında${i32(p) ? ', dikişte' : ''}.`) : '') + ends(e));
    p = e;
    if (p > len) return;
  }
  if (T && p >= len) return gone('triangles', 'üçgenlerden');
  if (T) {
    const e = p + 16 * T;
    let tri = '';
    if (p + 16 <= len) {
      const ix = [i32(p + 4), i32(p + 8), i32(p + 12)];
      const out = ix.filter((x) => x < 0 || x >= V);
      tri = t(` Triangle 0 ${i32(p) ? 'faces front' : 'faces back'} and joins vertices ${ix.map(num).join(', ')}`, ` Üçgen 0 ${i32(p) ? 'öne' : 'arkaya'} bakar ve ${ix.map(num).join(', ')} köşelerini birleştirir`)
        + (out.length ? t(`; ${out.map(num).join(', ')} is not below the vertex count ${num(V)} or is negative.`, `; ${out.map(num).join(', ')} köşe sayısı ${num(V)} değerinden küçük değil ya da negatif.`) : '.');
    }
    step(p, 16 * T, t(`Triangles follow at ${hx(p)}: ${num(T)} × 16 bytes (faces-front flag, three vertex indexes) = ${size(t, 16 * T)}, up to ${hx(e)}.`, `Üçgenler ${hx(p)} konumunda gelir: ${num(T)} × 16 byte (öne bakma bayrağı, üç köşe dizini) = ${size(t, 16 * T)}, ${hx(e)} konumuna kadar.`) + tri + ends(e));
    p = e;
    if (p > len) return;
  }

  const pose = 24 + 4 * V;
  /** The first pose at `q`: its name, its vertices and the first vertex decoded. */
  const firstPose = (q: number, e: number, sum: string) => {
    const z = b.subarray(q + 8, q + 24);
    const k = z.indexOf(0);
    const name = String.fromCharCode(...z.subarray(0, k < 0 ? z.length : k)).replace(/[^\x20-\x7e]/g, '.');
    step(q, 24, t(`The pose starts with its bounding box (two packed vertices, 8 bytes) and a 16-byte name`, `Poz sınır kutusuyla (iki paketli köşe, 8 byte) ve 16 byte’lık adıyla başlar`) + (q + 24 > len ? '.' : name ? `: “${name}”.` : t(', empty.', '; ad boş.')) + ends(q + 24));
    if (q + 24 === len && V) gone('vertices', 'köşelerden');
    if (q + 24 >= len || !V) return;
    const o = q + 24;
    if (o + 4 <= len) {
      const ax = [0, 1, 2].map((k) => `${b[o + k]} × ${fr(v.getFloat32(8 + 4 * k, true))} + ${fr(v.getFloat32(20 + 4 * k, true))} = ${fr(b[o + k]! * v.getFloat32(8 + 4 * k, true) + v.getFloat32(20 + 4 * k, true))}`);
      const nrm = b[o + 3]!;
      const fine = [0, 1, 2, 3, 4, 5].every((k) => Number.isFinite(v.getFloat32(8 + 4 * k, true)));
      step(o, 4, (fine ? t(`Decode vertex 0 as byte × scale + origin: x ${ax[0]}, y ${ax[1]}, z ${ax[2]}.`, `Köşe 0’ı byte × ölçek + orijin olarak çöz: x ${ax[0]}, y ${ax[1]}, z ${ax[2]}.`)
        : t('Read vertex 0. A scale or origin is not a usable number, so its position cannot be computed.', 'Köşe 0’ı oku. Bir ölçek ya da orijin değeri kullanılabilir bir sayı değil; konumu hesaplanamaz.'))
        + t(` Its fourth byte, ${nrm}, `, ` Dördüncü byte’ı, ${nrm}, `)
        + (nrm < 162 ? t('picks one of the 162 precomputed normals for lighting.', 'aydınlatma için 162 hazır normalden birini seçer.') : t('is past the 162 precomputed normals.', '162 hazır normalin ötesinde.')));
    }
    step(o, 4 * V, t(`The ${num(V)} ${V === 1 ? 'vertex takes' : 'vertices take'} 4 bytes each (x, y, z, normal index), so the pose ends at ${sum} = ${hx(e)}`, `${num(V)} köşenin her biri 4 byte (x, y, z, normal dizini); poz ${sum} = ${hx(e)} konumunda biter`) + (e > len ? '.' + ends(e) : fin(e)));
  };

  let fi = 0;
  first = p;
  for (; fi < F && p + 4 <= len; fi++) {
    const q = p;
    const ty = i32(p);
    if (!ty) {
      p += 4 + pose;
      if (!fi) {
        step(q, 4, t(`Frames follow at ${hx(q)}. Frame 0: type 0, a single pose.`, `Kareler ${hx(q)} konumunda gelir. Kare 0: tür 0, tek bir poz.`));
        firstPose(q + 4, p, `${hx(q)} + 4 + 24 + ${num(V)} × 4`);
      }
    } else {
      const n = p + 8 <= len ? Math.max(0, i32(p + 4)) : 0;
      p += 16 + n * (4 + pose);
      if (!fi) {
        step(q, 16, (q + 8 > len ? t(`Frames follow at ${hx(q)}. Frame 0: type ${ty}, a group.`, `Kareler ${hx(q)} konumunda gelir. Kare 0: tür ${ty}, bir grup.`) : t(`Frames follow at ${hx(q)}. Frame 0: type ${ty}, a group of ${num(n)} pose${n === 1 ? '' : 's'}, then the group’s bounding box.`, `Kareler ${hx(q)} konumunda gelir. Kare 0: tür ${ty}, ${num(n)} pozluk bir grup; ardından grubun sınır kutusu.`)) + ends(q + 16));
        if (n) step(q + 16, 4 * n, ivs(q + 16, n, false));
        const p0 = q + 16 + 4 * n;
        if (n && p0 < len) firstPose(p0, p0 + pose, `${hx(p0)} + 24 + ${num(V)} × 4`);
        if (n > 1 && p0 + pose < len) step(p0 + pose, (n - 1) * pose, t(`The other ${n === 2 ? 'pose' : `${num(n - 1)} poses`} follow${n === 2 ? 's' : ''} the same way, ${num(pose)} bytes per pose; the group ends at ${hx(p0 + pose)} + ${num(n - 1)} × ${num(pose)} = ${hx(p)}`, `Kalan ${num(n - 1)} poz da aynı düzende, poz başına ${num(pose)} byte; grup ${hx(p0 + pose)} + ${num(n - 1)} × ${num(pose)} = ${hx(p)} konumunda biter`) + (p > len ? '.' + ends(p) : fin(p)));
      }
    }
    if (!fi) first = p;
  }
  const short = fi < F || p > len;
  if (F > 1 && fi > 1) step(first, Math.min(p, len) - first, short
    ? t(`Walk the other frames the same way, each sized by its type: the file ends at ${hx(len)}, before frame ${num(fi - +(p > len))} is complete.`, `Diğer kareleri de türlerine göre boyutlandırarak aynı yoldan geç: dosya ${hx(len)} konumunda, kare ${num(fi - +(p > len))} tamamlanmadan bitiyor.`)
    : t(`Walk frames 1 to ${num(F - 1)} the same way, each sized by its type; the last ends at ${hx(p)}`, `Kalan ${num(F - 1)} kareyi de türlerine göre boyutlandırarak aynı yoldan geç; sonuncusu ${hx(p)} konumunda biter`) + fin(p));
  else if (short && !told) step(Math.min(p, len - 1), 1, p > len ? t(`The file ends at ${hx(len)}, inside frame ${num(fi - 1)}.`, `Dosya kare ${num(fi - 1)} içinde, ${hx(len)} konumunda bitiyor.`) : t(`The file ends at ${hx(len)}, before frame ${num(fi)} is read.`, `Dosya kare ${num(fi)} okunmadan, ${hx(len)} konumunda bitiyor.`));
  if (!short && p < len) step(p, len - p, t(`The model ends at ${hx(p)}; the ${size(t, len - p)} after it belong to no section and nothing points to them.`, `Model ${hx(p)} konumunda biter; ardından gelen ${size(t, len - p)} hiçbir bölüme ait değil ve onlara hiçbir şey işaret etmiyor.`));
}
