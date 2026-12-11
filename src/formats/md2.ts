import { at, by, hx } from '../core/bytes';
import type { Builder, Kind } from '../core/model';

const HDR = 68;
/** Rows of one table mapped one by one; the rest of a longer table is one field. */
const MAX_ROWS = 10_000;

/** 'IDP2' and version 8; Quake MDL ('IDPO') and MD3 ('IDP3') differ in the fourth letter. */
export function md2Match(b: Uint8Array) {
  return b.length >= 8 && at(b, 0, 'IDP2') && b[4] === 8 && !b[5] && !b[6] && !b[7];
}

const num = (x: number) => String(+x.toFixed(4));

export function md2(b: Uint8Array, B: Builder) {
  const { t } = B;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const i32 = (o: number) => (o >= 0 && o + 4 <= b.length ? dv.getInt32(o, true) : 0);
  const f32 = (o: number) => (o >= 0 && o + 4 <= b.length ? dv.getFloat32(o, true) : 0);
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
      B.add(p + 12, 12, 'hdr', t('Translate', 'Öteleme'), tr.map(num).join(', '), t('Three 32-bit floats added after scaling: position = byte × scale + translate.', 'Ölçeklemeden sonra eklenen üç 32 bitlik kayan nokta: konum = byte × ölçek + öteleme.'));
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
}
