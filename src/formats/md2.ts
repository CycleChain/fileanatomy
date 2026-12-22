import { at, badFloat, by, float, hx } from '../core/bytes';
import { size } from '../core/model';
import type { Builder, Kind } from '../core/model';
import { nums } from './bmp';

const HDR = 68;
/** Rows of one table mapped one by one; the rest of a longer table is one field. */
const MAX_ROWS = 10_000;

/** 'IDP2' and version 8; Quake MDL ('IDPO') and MD3 ('IDP3') differ in the fourth letter. */
export function md2Match(b: Uint8Array) {
  return b.length >= 8 && at(b, 0, 'IDP2') && b[4] === 8 && !b[5] && !b[6] && !b[7];
}


export function md2(b: Uint8Array, B: Builder) {
  const { t } = B;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const i32 = (o: number) => (o >= 0 && o + 4 <= b.length ? dv.getInt32(o, true) : 0);
  const f32 = (o: number) => (o >= 0 && o + 4 <= b.length ? dv.getFloat32(o, true) : 0);
  const num = (x: number) => float(t, x, '', (y) => String(+y.toFixed(4)));
  const u16 = (o: number) => (o >= 0 && o + 2 <= b.length ? dv.getUint16(o, true) : 0);
  const s16 = (o: number) => (o >= 0 && o + 2 <= b.length ? dv.getInt16(o, true) : 0);
  const cstr = (o: number, n: number) => {
    const s = b.subarray(o, Math.min(o + n, b.length));
    const z = s.indexOf(0);
    return String.fromCharCode(...s.subarray(0, z < 0 ? s.length : z));
  };

  B.group(t('Header', 'Başlık'));
  if (!b.length) return;
  B.add(0, 4, 'sig', t('Magic', 'Sihirli sayı'), String.fromCharCode(...b.subarray(0, 4)), t('The ASCII letters IDP2 ("id polygon 2"), which mark a Quake II model.', 'Quake II modelini işaretleyen ASCII IDP2 ("id polygon 2") harfleri.'));
  const [ver = 0, sw = 0, sh = 0, fs = 0, nSkin = 0, nXyz = 0, nSt = 0, nTri = 0, nGl = 0, nFr = 0, oSkin = 0, oSt = 0, oTri = 0, oFr = 0, oGl = 0, oEnd = 0] = Array.from({ length: 16 }, (_, i) => i32(4 + 4 * i));
  const cnt = (x: number) => String(x);
  /** How a lump offset is wrong: past the end ('eof') or inside the header ('value'). */
  const lump = (o: number, n: number, size: number) => (n <= 0 ? '' : o >= b.length || o + n * size > b.length ? 'eof' : o < HDR ? 'value' : '');
  const neg = (x: number) => (x < 0 ? 'value' : '');
  const H: [Kind, string, string, string, string][] = [
    ['hdr', t('Version', 'Sürüm'), cnt(ver), t('Always 8 for Quake II models.', 'Quake II modellerinde her zaman 8.'), ver !== 8 ? 'value' : ''],
    ['hdr', t('Skin width', 'Kaplama genişliği'), `${sw} px`, t('Width of the skin image; texture coordinates are pixels and are divided by it.', 'Kaplama görüntüsünün genişliği; doku koordinatları pikseldir ve buna bölünür.'), ''],
    ['hdr', t('Skin height', 'Kaplama yüksekliği'), `${sh} px`, t('Height of the skin image; texture coordinates are divided by it.', 'Kaplama görüntüsünün yüksekliği; doku koordinatları buna bölünür.'), ''],
    ['len', t('Frame size', 'Kare boyutu'), by(fs), t('Bytes per frame: 40 bytes of scale, translate and name plus 4 bytes per vertex.', 'Kare başına byte: ölçek, öteleme ve ad için 40 byte artı köşe başına 4 byte.'), nFr > 0 && fs < 40 + 4 * Math.max(nXyz, 0) ? 'value' : ''],
    ['len', t('Skin count', 'Kaplama sayısı'), cnt(nSkin), t('Number of 64-byte skin names.', '64 byte’lık kaplama adlarının sayısı.'), neg(nSkin)],
    ['len', t('Vertex count', 'Köşe sayısı'), cnt(nXyz), t('Vertices in every frame.', 'Her karedeki köşe sayısı.'), neg(nXyz)],
    ['len', t('Texture coordinate count', 'Doku koordinatı sayısı'), cnt(nSt), t('Number of 4-byte s, t pairs.', '4 byte’lık s, t çiftlerinin sayısı.'), neg(nSt)],
    ['len', t('Triangle count', 'Üçgen sayısı'), cnt(nTri), t('Number of 12-byte triangles.', '12 byte’lık üçgenlerin sayısı.'), neg(nTri)],
    ['len', t('GL command count', 'GL komut sayısı'), `${nGl} · ${by(nGl * 4)}`, t('Length of the GL command list in 32-bit words.', 'GL komut listesinin 32 bitlik sözcük cinsinden uzunluğu.'), neg(nGl)],
    ['len', t('Frame count', 'Kare sayısı'), cnt(nFr), t('Number of animation frames.', 'Animasyon karelerinin sayısı.'), neg(nFr)],
    ['len', t('Skins offset', 'Kaplamalar ofseti'), hx(oSkin), t('Where the skin names start, from the start of the file.', 'Kaplama adlarının dosya başından itibaren başladığı yer.'), lump(oSkin, nSkin, 64)],
    ['len', t('Texture coordinates offset', 'Doku koordinatları ofseti'), hx(oSt), t('Where the texture coordinates start.', 'Doku koordinatlarının başladığı yer.'), lump(oSt, nSt, 4)],
    ['len', t('Triangles offset', 'Üçgenler ofseti'), hx(oTri), t('Where the triangles start.', 'Üçgenlerin başladığı yer.'), lump(oTri, nTri, 12)],
    ['len', t('Frames offset', 'Kareler ofseti'), hx(oFr), t('Where the frames start.', 'Karelerin başladığı yer.'), lump(oFr, nFr, fs)],
    ['len', t('GL commands offset', 'GL komutları ofseti'), hx(oGl), t('Where the GL command list starts.', 'GL komut listesinin başladığı yer.'), lump(oGl, nGl, 4)],
    ['len', t('End offset', 'Bitiş ofseti'), hx(oEnd), t('Where the model ends; equals the file size.', 'Modelin bittiği yer; dosya boyutuna eşittir.'), oEnd > b.length ? 'eof' : oEnd < HDR ? 'value' : ''],
  ];
  H.forEach(([k, name, val, desc, bad], i) => {
    const o = 4 + 4 * i;
    if (o >= b.length) return;
    B.add(o, 4, k, name, o + 4 <= b.length ? val : t('cut', 'kesik'), desc);
    if (bad && b.length >= HDR) B.bad(bad === 'eof');
  });
  tour();
  if (b.length < HDR) return B.short(HDR);
  const spans: [number, number][] = [[0, HDR]];

  /** A table of n rows of `size` bytes at o, clamped to the file; returns how many rows fit. */
  const table = (group: string, o: number, n: number, size: number, row: (p: number, i: number) => void) => {
    if (n <= 0 || o < HDR || o >= b.length) return 0;
    const fit = Math.min(n, Math.floor((b.length - o) / size));
    B.group(group);
    for (let i = 0; i < Math.min(fit, MAX_ROWS); i++) row(o + i * size, i);
    if (fit > MAX_ROWS) B.add(o + MAX_ROWS * size, (fit - MAX_ROWS) * size, 'dat', t('More rows', 'Diğer satırlar'), String(fit - MAX_ROWS), t(`Only the first ${MAX_ROWS} rows are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} satır tek tek gösterilir.`));
    if (fit < n) {
      const p = o + fit * size;
      if (p < b.length) B.add(p, b.length - p, 'dat', t('Cut row', 'Kesik satır'), t('cut', 'kesik'));
      B.short(o + n * size);
    }
    spans.push([o, Math.min(o + n * size, b.length)]);
    return fit;
  };

  table(t('Skins', 'Kaplamalar'), oSkin, nSkin, 64, (p, i) =>
    B.add(p, 64, 'str', `${t('Skin', 'Kaplama')} ${i}`, cstr(p, 64), t('Path of a skin image (usually PCX) in the game’s file system, padded with NUL bytes to 64.', 'Oyunun dosya sisteminde bir kaplama görüntüsünün (genelde PCX) yolu, 64 byte’a NUL byte’larıyla doldurulmuş.')),
  );
  table(t('Texture coordinates', 'Doku koordinatları'), oSt, nSt, 4, (p, i) => {
    const s = s16(p), tt = s16(p + 2);
    B.add(p, 4, 'dat', `${t('Texture coordinate', 'Doku koordinatı')} ${i}`, `s ${s}, t ${tt} · (${sw ? +(s / sw).toFixed(3) : 0}, ${sh ? +(tt / sh).toFixed(3) : 0})`, t('Two signed 16-bit pixel positions on the skin; divided by the skin width and height they give the 0-1 coordinates in brackets.', 'Kaplama üzerinde işaretli iki 16 bitlik piksel konumu; kaplama genişliği ve yüksekliğine bölünce parantezdeki 0-1 koordinatlarını verir.'));
  });
  table(t('Triangles', 'Üçgenler'), oTri, nTri, 12, (p, i) => {
    B.add(p, 12, 'dat', `${t('Triangle', 'Üçgen')} ${i}`, `${t('vertices', 'köşeler')} ${u16(p)}, ${u16(p + 2)}, ${u16(p + 4)} · ${t('texture coordinates', 'doku koordinatları')} ${u16(p + 6)}, ${u16(p + 8)}, ${u16(p + 10)}`, t('Three 16-bit vertex indexes into each frame, then three 16-bit indexes into the texture coordinates.', 'Her karedeki köşelere üç 16 bitlik dizin, ardından doku koordinatlarına üç 16 bitlik dizin.'));
    if ([0, 2, 4].some((k) => u16(p + k) >= nXyz) || [6, 8, 10].some((k) => u16(p + k) >= nSt)) B.bad();
  });

  // frames: each its own group, named by its frame name
  if (nFr > 0 && fs >= 40 && oFr >= HDR && oFr < b.length) {
    const fit = Math.min(nFr, Math.floor((b.length - oFr) / fs) + 1);
    const nv = Math.max(0, Math.min(nXyz, Math.floor((fs - 40) / 4)));
    for (let i = 0; i < Math.min(fit, MAX_ROWS); i++) {
      const p = oFr + i * fs;
      if (p >= b.length) break;
      B.group(`${t('Frame', 'Kare')} ${i} · ${cstr(p + 24, 16)}`);
      const sc = [f32(p), f32(p + 4), f32(p + 8)];
      const tr = [f32(p + 12), f32(p + 16), f32(p + 20)];
      B.add(p, 12, 'hdr', t('Scale', 'Ölçek'), sc.map(num).join(', '), t('Three 32-bit floats: each stored vertex byte is multiplied by these.', 'Üç 32 bitlik kayan nokta: saklanan her köşe byte’ı bunlarla çarpılır.'));
      if (badFloat(b, p, p + 12) >= 0) B.bad('warn');
      B.add(p + 12, 12, 'hdr', t('Translate', 'Öteleme'), tr.map(num).join(', '), t('Three 32-bit floats added after scaling: position = byte × scale + translate.', 'Ölçeklemeden sonra eklenen üç 32 bitlik kayan nokta: konum = byte × ölçek + öteleme.'));
      if (badFloat(b, p + 12, p + 24) >= 0) B.bad('warn');
      B.add(p + 24, 16, 'str', t('Frame name', 'Kare adı'), cstr(p + 24, 16), t('Name of the frame, padded with NUL bytes to 16; animations are named runs such as stand01, stand02.', 'Karenin adı, 16 byte’a NUL byte’larıyla doldurulmuş; animasyonlar stand01, stand02 gibi adlandırılmış dizilerdir.'));
      for (let k = 0; k < Math.min(nv, MAX_ROWS); k++) {
        const q = p + 40 + 4 * k;
        if (q >= b.length) break;
        const v = [b[q] ?? 0, b[q + 1] ?? 0, b[q + 2] ?? 0];
        B.add(q, 4, 'dat', `${t('Vertex', 'Köşe')} ${k}`, `${v.join(', ')} · ${t('normal', 'normal')} ${b[q + 3] ?? 0} · (${v.map((x, j) => num(x * sc[j]! + tr[j]!)).join(', ')})`, t('X, y and z as unsigned bytes, then an index into the 162 precomputed normals used for lighting; the decoded position is in brackets.', 'Unsigned byte olarak x, y ve z, ardından aydınlatmada kullanılan 162 hazır normale bir dizin; çözülmüş konum parantez içindedir.'));
        if ((b[q + 3] ?? 0) > 161) B.bad();
      }
      const rest = p + 40 + 4 * Math.min(nv, MAX_ROWS);
      if (rest < p + fs) B.add(rest, p + fs - rest, 'dat', t('Other frame bytes', 'Diğer kare byte’ları'), by(p + fs - rest), t('Frame bytes past the mapped vertices.', 'Gösterilen köşelerden sonraki kare byte’ları.'));
    }
    spans.push([oFr, Math.min(oFr + nFr * fs, b.length)]);
    if (oFr + nFr * fs > b.length) B.short(oFr + nFr * fs);
  }

  // GL commands: a signed vertex count (positive strip, negative fan), then s, t floats and a vertex index per vertex
  if (nGl > 0 && oGl >= HDR && oGl < b.length) {
    B.group(t('GL commands', 'GL komutları'));
    const z = Math.min(oGl + nGl * 4, b.length);
    let p = oGl;
    let c = 0;
    let rows = 0;
    while (p + 4 <= z && rows < MAX_ROWS) {
      const n = i32(p);
      if (!n) {
        B.add(p, 4, 'len', t('End of commands', 'Komutların sonu'), '0', t('A zero count ends the list.', 'Sıfır sayısı listeyi bitirir.'));
        p += 4;
        break;
      }
      const m = Math.abs(n);
      B.add(p, 4, 'len', `${t('Command', 'Komut')} ${c}`, `${n > 0 ? t('triangle strip', 'üçgen şeridi') : t('triangle fan', 'üçgen yelpazesi')} · ${t(`${m} vertices`, `${m} köşe`)}`, t('Signed 32-bit vertex count: positive draws a triangle strip, negative a triangle fan.', 'İşaretli 32 bitlik köşe sayısı: pozitif üçgen şeridi, negatif üçgen yelpazesi çizer.'));
      p += 4;
      rows++;
      for (let k = 0; k < m && p < z && rows < MAX_ROWS; k++, rows++) {
        B.add(p, 12, 'dat', `${t('Command', 'Komut')} ${c} ${t('vertex', 'köşesi')} ${k}`, `s ${num(f32(p))}, t ${num(f32(p + 4))} · ${t('vertex', 'köşe')} ${i32(p + 8)}`, t('Texture s and t as 32-bit floats in 0-1, then a 32-bit index into the frame’s vertices.', '0-1 aralığında 32 bitlik kayan nokta olarak doku s ve t, ardından karenin köşelerine 32 bitlik dizin.'));
        if (p + 12 > z) B.bad(p + 12 > b.length);
        else if (badFloat(b, p, p + 8) >= 0) B.bad('warn');
        p += 12;
      }
      c++;
    }
    if (p < z) B.add(p, z - p, 'dat', t('Other command words', 'Diğer komut sözcükleri'), by(z - p), t('Words of the GL command list after the end marker or past the mapped commands.', 'GL komut listesinde son işaretinden ya da gösterilen komutlardan sonraki sözcükler.'));
    spans.push([oGl, Math.max(z, p)]);
    if (oGl + nGl * 4 > b.length) B.short(oGl + nGl * 4);
  }

  // bytes no lump covers, then anything past the end offset
  spans.sort((a, c) => a[0] - c[0]);
  const end = oEnd >= HDR && oEnd < b.length ? oEnd : b.length;
  let p = 0;
  B.group(t('Unreferenced bytes', 'Başvurulmayan byte’lar'));
  for (const [o, z] of spans) {
    if (o > p && p < end) B.add(p, Math.min(o, end) - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(Math.min(o, end) - p), t('Bytes between the lumps that no header offset points to.', 'Hiçbir başlık ofsetinin işaret etmediği, bölümler arasındaki byte’lar.'));
    p = Math.max(p, z);
  }
  if (p < end) B.add(p, end - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(end - p), t('Bytes between the lumps that no header offset points to.', 'Hiçbir başlık ofsetinin işaret etmediği, bölümler arasındaki byte’lar.'));
  const tail = Math.max(p, end);
  if (tail < b.length) {
    B.add(tail, b.length - tail, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - tail), t('Bytes after the end offset; the game ignores them.', 'Bitiş ofsetinden sonraki byte’lar; oyun bunları yok sayar.'));
    B.trailing();
  }

  /** The read-order tour, in the order Quake II's GL renderer (Mod_LoadAliasModel) loads a model: header, texture coordinates, triangles, frames, GL commands, skins. */
  function tour() {
    const len = b.length;
    const n = nums(t);
    const fl = (x: number) => float(t, x, '', (y) => {
      const s = String(+y.toPrecision(6));
      return t(s, s.replace('.', ',')).replace(/-/g, '−');
    });
    const pl = (x: number, en: string, ens = en + 's') => `${n(x)} ${x === 1 ? en : ens}`;
    /** An offset as hex; a negative one as a signed number, since it points before the file. */
    const off = (o: number) => (o < 0 ? n(o) : hx(o));
    const text = (o: number, k: number) => cstr(o, k).replace(/[\0-\x1f\x7f-\uffff]/g, '·');
    if (len < HDR) return B.step(0, len, t(
      `Check the magic IDP2 and the version. The file is only ${size(t, len)} long; the header needs 68, so no lump can be found.`,
      `IDP2 sihirli sayısını ve sürümü denetle. Dosya yalnızca ${size(t, len)}; başlık 68 byte ister, bu yüzden hiçbir bölüm bulunamaz.`,
    ));
    if (ver !== 8) return B.step(0, 8, t(
      `Check the magic IDP2 and the version: ${n(ver)}, not 8. Quake II refuses the model with a wrong version number error.`,
      `IDP2 sihirli sayısını ve sürümü denetle: sürüm ${n(ver)}, 8 değil. Quake II modeli yanlış sürüm numarası hatasıyla reddeder.`,
    ));
    B.step(0, 8, t(
      'Check the magic IDP2 and the version, 8: a Quake II model. The header is 17 little-endian 32-bit integers, 68 bytes.',
      'IDP2 sihirli sayısını ve 8 sürümünü denetle: bu bir Quake II modeli. Başlık 17 little-endian 32 bitlik tamsayıdır, 68 byte.',
    ));
    B.step(8, 8, t(`Read the skin size: ${n(sw)} × ${n(sh)} pixels. Texture coordinates are pixel positions on it.`, `Kaplama boyutunu oku: ${n(sw)} × ${n(sh)} piksel. Doku koordinatları bunun üzerindeki piksel konumlarıdır.`)
      + (sh > 480 ? t(' Quake II’s GL renderer refuses skins taller than 480.', ' Quake II’nin GL çizicisi 480’den yüksek kaplamaları reddeder.') : ''));
    const none = ([[nXyz, 'vertices', 'köşe'], [nSt, 'texture coordinates', 'doku koordinatı'], [nTri, 'triangles', 'üçgen'], [nFr, 'frames', 'kare']] as const).filter(([x]) => x <= 0);
    B.step(20, 24, t(
      `Read the counts: ${pl(nSkin, 'skin')}, ${pl(nXyz, 'vertex', 'vertices')}, ${pl(nSt, 'texture coordinate')}, ${pl(nTri, 'triangle')}, ${pl(nGl, 'GL command word')}, ${pl(nFr, 'frame')}.`,
      `Sayıları oku: ${n(nSkin)} kaplama, ${n(nXyz)} köşe, ${n(nSt)} doku koordinatı, ${n(nTri)} üçgen, ${n(nGl)} GL komut sözcüğü, ${n(nFr)} kare.`,
    ) + (none.length
      ? t(` Quake II refuses a model with no ${none.map((x) => x[1]).join(' or ')}.`, ` Quake II ${none.map((x) => x[2]).join(' ya da ')} içermeyen bir modeli reddeder.`)
      : nXyz > 2048 ? t(' Quake II refuses a model with more than 2048 vertices.', ' Quake II 2048’den fazla köşeli bir modeli reddeder.') : ''));
    const need = 40 + 4 * nXyz;
    if (nXyz < 0) B.step(16, 4, t(`Read the frame size, ${size(t, fs)}. With ${pl(nXyz, 'vertex', 'vertices')} there is no size to check it against.`, `Kare boyutunu oku: ${size(t, fs)}. ${n(nXyz)} köşeyle karşılaştırılacak bir boyut yok.`));
    else B.step(16, 4, t(`Check the frame size, ${n(fs)} bytes, against 40 + 4 × ${pl(nXyz, 'vertex', 'vertices')} = ${n(need)}: `, `${n(fs)} byte olan kare boyutunu 40 + 4 × ${n(nXyz)} köşe = ${n(need)} ile karşılaştır: `)
      + (fs === need ? t('they match. Each frame holds 40 bytes of scale, translate and name, then 4 bytes per vertex.', 'eşleşiyorlar. Her karede ölçek, öteleme ve ad için 40 byte, ardından köşe başına 4 byte bulunur.')
        : fs > need ? t(`each frame has ${size(t, fs - need)} past its vertices, which the reader skips.`, `her karede köşelerden sonra ${size(t, fs - need)} var; okuyucu bunları geçer.`)
          : t('the frame size is too small, so each frame’s vertices run past its end.', 'kare boyutu çok küçük; her karenin köşeleri karenin sonunu aşar.')));
    B.step(44, 20, t(
      `Read the lump offsets: skins ${off(oSkin)}, texture coordinates ${off(oSt)}, triangles ${off(oTri)}, frames ${off(oFr)}, GL commands ${off(oGl)}. The reader jumps to each one; they need not be in file order.`,
      `Bölüm ofsetlerini oku: kaplamalar ${off(oSkin)}, doku koordinatları ${off(oSt)}, üçgenler ${off(oTri)}, kareler ${off(oFr)}, GL komutları ${off(oGl)}. Okuyucu her birine atlar; dosya sırasında olmaları gerekmez.`,
    ));

    /** Whole rows of a lump in the file, or -1 after saying why the lump cannot be read. */
    const rows = (field: number, o: number, k: number, w: number, en: string, tr: string) => {
      if (k <= 0) return -1;
      if (o >= HDR && o < len) return Math.min(k, Math.floor((len - o) / w));
      B.step(field, 4, t(
        `The ${en} offset, ${off(o)}, points ${o < 0 ? 'before the start of the file' : o < HDR ? 'inside the 68-byte header' : `past the end of the file at ${hx(len)}`}, so there are no ${en} to read.`,
        `${tr[0]!.toUpperCase() + tr.slice(1)} ofseti, ${off(o)}, ${o < 0 ? 'dosyanın başından öncesini' : o < HDR ? '68 byte’lık başlığın içini' : `dosyanın ${hx(len)} konumundaki sonunun ötesini`} gösteriyor; okunacak ${tr} yok.`,
      ));
      return -1;
    };
    const cut = (o: number, k: number, w: number, fit: number) => (fit < k ? t(
      ` They should end at ${hx(o + k * w)}, but the file ends at ${hx(len)}: only ${n(fit)} whole are here.`,
      ` ${hx(o + k * w)} konumunda bitmeleri gerekir, ama dosya ${hx(len)} konumunda bitiyor: yalnızca ${n(fit)} tanesi tam.`,
    ) : '');

    const st = rows(48, oSt, nSt, 4, 'texture coordinates', 'doku koordinatları');
    if (st >= 0) {
      const s = s16(oSt), tt = s16(oSt + 2);
      const div = sw && sh ? t(`; divided by ${n(sw)} and ${n(sh)} that is (${fl(s / sw)}, ${fl(tt / sh)})`, `; ${n(sw)} ve ${n(sh)} ile bölününce (${fl(s / sw)}, ${fl(tt / sh)})`) : t('; a zero skin size leaves nothing to divide by', '; sıfır kaplama boyutuyla bölünemez');
      B.step(oSt, nSt * 4, t(`Read ${pl(nSt, 'texture coordinate')} at ${hx(oSt)}, two signed 16-bit pixel positions each.`, `${hx(oSt)} konumundaki ${n(nSt)} doku koordinatını oku; her biri işaretli iki 16 bitlik piksel konumu.`)
        + (st ? t(` The first is s ${n(s)}, t ${n(tt)}`, ` İlki s ${n(s)}, t ${n(tt)}`) + div + '.' : '') + cut(oSt, nSt, 4, st)
        + t(' Quake II’s GL renderer keeps them but draws with the s, t in the GL commands.', ' Quake II’nin GL çizicisi bunları saklar ama GL komutlarındaki s, t ile çizer.'));
    }

    const tri = rows(52, oTri, nTri, 12, 'triangles', 'üçgenler');
    if (tri >= 0) {
      const v = [0, 2, 4].map((k) => u16(oTri + k)), c = [6, 8, 10].map((k) => u16(oTri + k));
      const bad = v.some((x) => x >= nXyz) || c.some((x) => x >= nSt);
      B.step(oTri, nTri * 12, t(`Read ${pl(nTri, 'triangle')} at ${hx(oTri)}, 12 bytes each: three 16-bit vertex indexes, then three texture coordinate indexes.`, `${hx(oTri)} konumundaki ${n(nTri)} üçgeni oku; her biri 12 byte: üç 16 bitlik köşe dizini, ardından üç doku koordinatı dizini.`)
        + (tri ? t(` The first joins vertices ${v.map(n).join(', ')} with texture coordinates ${c.map(n).join(', ')}`, ` İlki ${v.map(n).join(', ')} köşelerini ${c.map(n).join(', ')} doku koordinatlarıyla birleştirir`)
          + (bad ? t(`, but an index is past the ${pl(nXyz, 'vertex', 'vertices')} or ${pl(nSt, 'texture coordinate')}.`, `, ama bir dizin ${n(nXyz)} köşenin ya da ${n(nSt)} doku koordinatının ötesinde.`) : '.') : '') + cut(oTri, nTri, 12, tri));
    }

    if (fs < 40 && nFr > 0) B.step(16, 4, t(`A frame needs at least 40 bytes for scale, translate and name, but the frame size is ${n(fs)}, so the frames cannot be read.`, `Bir kare ölçek, öteleme ve ad için en az 40 byte ister, ama kare boyutu ${n(fs)}; bu yüzden kareler okunamaz.`));
    else if (rows(56, oFr, nFr, fs, 'frames', 'kareler') >= 0) {
      const fit = Math.min(nFr, Math.floor((len - oFr) / fs));
      const head = (p: number) => {
        const sc = [f32(p), f32(p + 4), f32(p + 8)], tr = [f32(p + 12), f32(p + 16), f32(p + 20)];
        return { sc, tr, say: t(`scale ${sc.map(fl).join(', ')}, translate ${tr.map(fl).join(', ')}`, `ölçek ${sc.map(fl).join(', ')}, öteleme ${tr.map(fl).join(', ')}`) };
      };
      const f0 = head(oFr);
      if (oFr + 40 > len) B.step(oFr, len - oFr, t(`Frame 0 starts at ${hx(oFr)}, but the file ends at ${hx(len)}, inside its 40-byte header.`, `Kare 0 ${hx(oFr)} konumunda başlar, ama dosya ${hx(len)} konumunda, 40 byte’lık başlığının içinde bitiyor.`));
      else {
        B.step(oFr, 24, t(`Go to frame 0 at ${hx(oFr)}. Read six 32-bit floats: ${f0.say}.`, `${hx(oFr)} konumundaki kare 0’a git. Altı 32 bitlik kayan noktayı oku: ${f0.say}.`));
        B.step(oFr + 24, 16, t(`Read the frame name: “${text(oFr + 24, 16)}”.`, `Kare adını oku: “${text(oFr + 24, 16)}”.`));
        const q = oFr + 40;
        if (nXyz > 0 && fs >= 44) {
          if (q + 4 > len) B.step(q, len - q, t(`The vertices start at ${hx(q)}, but the file ends at ${hx(len)} before the first whole one.`, `Köşeler ${hx(q)} konumunda başlar, ama dosya ilk tam köşeden önce ${hx(len)} konumunda bitiyor.`));
          else {
            const v = [b[q]!, b[q + 1]!, b[q + 2]!], nm = b[q + 3]!;
            const ok = [...f0.sc, ...f0.tr].every(Number.isFinite);
            const sum = (i: number) => `${n(v[i]!)} × ${fl(f0.sc[i]!)} ${f0.tr[i]! < 0 ? '−' : '+'} ${fl(Math.abs(f0.tr[i]!))} = ${fl(v[i]! * f0.sc[i]! + f0.tr[i]!)}`;
            B.step(q, 4, t(`Decode vertex 0: bytes ${v.map(n).join(', ')}, normal index ${n(nm)}.`, `Köşe 0’ı çöz: byte’lar ${v.map(n).join(', ')}, normal dizini ${n(nm)}.`)
              + (ok ? t(` Position = byte × scale + translate: x ${sum(0)}, y ${sum(1)}, z ${sum(2)}.`, ` Konum = byte × ölçek + öteleme: x ${sum(0)}, y ${sum(1)}, z ${sum(2)}.`)
                : t(' A scale or translate is not a finite number, so the position cannot be computed.', ' Bir ölçek ya da öteleme sonlu bir sayı değil; konum hesaplanamaz.'))
              + (nm > 161 ? t(' The normal index is past the 162 precomputed normals.', ' Normal dizini 162 hazır normalin ötesinde.') : ''));
          }
        }
      }
      if (fit < nFr) B.step(oFr, len - oFr, t(`The ${pl(nFr, 'frame')} of ${n(fs)} bytes should end at ${hx(oFr + nFr * fs)}, but the file ends at ${hx(len)}: only ${n(fit)} whole ${fit === 1 ? 'frame is' : 'frames are'} here.`, `${n(fs)} byte’lık ${n(nFr)} karenin ${hx(oFr + nFr * fs)} konumunda bitmesi gerekir, ama dosya ${hx(len)} konumunda bitiyor: yalnızca ${n(fit)} kare tam.`));
      else if (nFr > 1) {
        const k = nFr - 1, p = oFr + k * fs, fk = head(p);
        B.step(p, 40, t(`The other frames follow every ${n(fs)} bytes. The last, frame ${n(k)} at ${hx(oFr)} + ${n(k)} × ${n(fs)} = ${hx(p)}, is “${text(p + 24, 16)}”: ${fk.say}.`, `Diğer kareler ${n(fs)} byte arayla gelir. Sonuncusu, ${hx(oFr)} + ${n(k)} × ${n(fs)} = ${hx(p)} konumundaki kare ${n(k)}, “${text(p + 24, 16)}”: ${fk.say}.`));
      }
    }

    if (rows(60, oGl, nGl, 4, 'GL commands', 'GL komutları') >= 0) {
      const z = Math.min(oGl + nGl * 4, len);
      let p = oGl, cmds = 0, strips = 0, verts = 0, end = -1;
      // every command moves p on by at least 16 bytes, so this ends within z
      while (p + 4 <= z) {
        const c = i32(p);
        if (!c) { end = p; break; }
        const m = Math.abs(c);
        if (!cmds) {
          B.step(p, 4, t(`Read the first command’s count at ${hx(p)}: ${n(c)}, ${c > 0 ? 'positive, so a triangle strip' : 'negative, so a triangle fan'} of ${pl(m, 'vertex', 'vertices')} follows.`, `${hx(p)} konumundaki ilk komutun sayısını oku: ${n(c)}; ${c > 0 ? 'pozitif' : 'negatif'}, yani ardından ${n(m)} köşeli bir üçgen ${c > 0 ? 'şeridi' : 'yelpazesi'} gelir.`));
          const fs0 = f32(p + 4), ft0 = f32(p + 8), ix = i32(p + 12);
          const st0 = `s ${fl(fs0)}, t ${fl(ft0)}`;
          if (p + 16 <= z) B.step(p + 4, 12 * m, t(`Each vertex is s and t as floats, then a 32-bit vertex index. The first is ${st0}, vertex ${n(ix)}`, `Her köşe kayan nokta olarak s ve t, ardından 32 bitlik bir köşe dizinidir. İlki ${st0}, köşe ${n(ix)}`)
            + (ix < 0 || ix >= nXyz ? t(`, which is not one of the ${pl(nXyz, 'vertex', 'vertices')}.`, `; bu, ${n(nXyz)} köşeden biri değil.`) : t(': its position comes from the frame being drawn.', ': konumu çizilen kareden gelir.')));
        }
        cmds++;
        if (c > 0) strips++;
        verts += m;
        p += 4 + 12 * m;
      }
      const words = oGl + nGl * 4;
      const tally = t(`${pl(cmds, 'command')} (${pl(strips, 'strip')}, ${pl(cmds - strips, 'fan')}, ${pl(verts, 'vertex', 'vertices')})`, `${n(cmds)} komuttan (${n(strips)} şerit, ${n(cmds - strips)} yelpaze, ${n(verts)} köşe)`);
      if (end >= 0) B.step(end, 4, t(`After ${tally}, the 0 at ${hx(end)} ends the list`, `${tally} sonra ${hx(end)} konumundaki 0 listeyi bitirir`)
        + (end + 4 === words ? t(`: it is the last of the ${pl(nGl, 'word')}.`, `: ${n(nGl)} sözcüğün sonuncusu.`)
          : t(`; the count of ${pl(nGl, 'word')} reaches ${hx(words)}.`, `; ${n(nGl)} sözcüklük sayı ${hx(words)} konumuna ulaşır.`)));
      else B.step(oGl, z - oGl, t(`After ${tally}, no 0 ends the list inside its ${pl(nGl, 'word')}, up to ${hx(words)}`, `${tally} sonra ${n(nGl)} sözcüğün içinde, ${hx(words)} konumuna dek listeyi bitiren 0 yok`)
        + (words > len ? t(`; the file ends at ${hx(len)}.`, `; dosya ${hx(len)} konumunda bitiyor.`) : '.'));
    }

    if (nSkin <= 0) B.step(20, 4, t(`Load the skins last. The skin count is ${n(nSkin)}, so the file names no skin image.`, `Kaplamaları en son yükle. Kaplama sayısı ${n(nSkin)}; dosya hiçbir kaplama görüntüsü adlandırmıyor.`));
    else {
      const sk = rows(44, oSkin, nSkin, 64, 'skins', 'kaplamalar');
      if (sk >= 0) B.step(oSkin, nSkin * 64, t(`Load the skins last: ${pl(nSkin, '64-byte name')} at ${hx(oSkin)}, each the path of an image in the game’s file system.`, `Kaplamaları en son yükle: ${hx(oSkin)} konumunda 64 byte’lık ${n(nSkin)} yol; her biri oyunun dosya sistemindeki bir görüntü.`)
        + (sk ? t(` The first is “${text(oSkin, 64)}”.`, ` İlki “${text(oSkin, 64)}”.`) : '') + cut(oSkin, nSkin, 64, sk));
    }

    B.step(64, 4, t(`Check the end offset, ${off(oEnd)}, against the file size, ${size(t, len)}: `, `${off(oEnd)} olan bitiş ofsetini ${size(t, len)} tutan dosya boyutuyla karşılaştır: `)
      + (oEnd === len ? t('they match, so the model ends where the file does.', 'eşleşiyorlar; model dosyayla birlikte biter.')
        : oEnd > len ? t(`the model should end ${size(t, oEnd - len)} past the end of the file, so the file is cut.`, `model dosyanın sonundan ${size(t, oEnd - len)} sonra bitmeli; dosya kesik.`)
          : oEnd < HDR ? t('it points before the end of the 68-byte header, so it cannot be where the model ends.', '68 byte’lık başlığın sonundan öncesini gösteriyor; model orada bitemez.')
            : t(`the ${size(t, len - oEnd)} after it are not part of the model.`, `ondan sonraki ${size(t, len - oEnd)} modele ait değil.`)));
  }
}
