import { badAt, badFloat, by, float, hx, reader } from '../core/bytes';
import { MAX_STEPS, size } from '../core/model';
import type { Bit, Builder } from '../core/model';

const MAX_CHUNKS = 50_000;
const MAX_LIST = 10_000;
const MAX_WALK = 10_000;

/** 3D Studio mesh: main chunk 4D 4D, then a 10-byte version chunk or an editor chunk; the main length may pass a cut file's end. */
export function max3dsMatch(b: Uint8Array) {
  if (b.length < 16 || b[0] !== 0x4d || b[1] !== 0x4d) return false;
  const r = reader(b, true);
  const len = r.u32(2);
  const sub = r.u16(6);
  const sl = r.u32(8);
  return len >= 16 && ((sub === 0x0002 && sl === 10) || (sub === 0x3d3d && sl >= 6 && sl <= len - 6));
}

/** Chunk names; containers hold only chunks, `name` containers start with a C string. */
const CHUNK: Record<number, [string, 'box' | 'name' | 'faces' | 'leaf']> = {
  0x4d4d: ['Main', 'box'],
  0x0002: ['Version', 'leaf'],
  0x3d3d: ['3D editor', 'box'],
  0x3d3e: ['Mesh version', 'leaf'],
  0x0100: ['Master scale', 'leaf'],
  0x4000: ['Object', 'name'],
  0x4100: ['Triangle mesh', 'box'],
  0x4110: ['Vertices', 'leaf'],
  0x4120: ['Faces', 'faces'],
  0x4130: ['Face material group', 'leaf'],
  0x4140: ['Texture coordinates', 'leaf'],
  0x4150: ['Smoothing groups', 'leaf'],
  0x4160: ['Local matrix', 'leaf'],
  0x4600: ['Light', 'leaf'],
  0x4700: ['Camera', 'leaf'],
  0xafff: ['Material', 'box'],
  0xa000: ['Material name', 'leaf'],
  0xa010: ['Ambient colour', 'box'],
  0xa020: ['Diffuse colour', 'box'],
  0xa030: ['Specular colour', 'box'],
  0xa040: ['Shininess', 'box'],
  0xa200: ['Texture map', 'box'],
  0xa300: ['Map file name', 'leaf'],
  0x0010: ['Colour (float)', 'leaf'],
  0x0011: ['Colour (24-bit)', 'leaf'],
  0x0012: ['Linear colour (24-bit)', 'leaf'],
  0x0013: ['Linear colour (float)', 'leaf'],
  0x0030: ['Percentage (int)', 'leaf'],
  0x0031: ['Percentage (float)', 'leaf'],
  0xb000: ['Keyframer', 'box'],
  0xb002: ['Object node', 'box'],
  0xb008: ['Frames', 'leaf'],
  0xb010: ['Node header', 'leaf'],
};

/** A 3DS file is one tree of chunks: a 2-byte ID, a 4-byte length that includes the 6-byte header, then data or sub-chunks. */
export function max3ds(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const f = (o: number, unit = '') => float(t, dv.getFloat32(o, true), unit, (x) => String(+x.toFixed(4)));
  // the face flags word is the record's last 2 bytes, so its bits sit 48 up in the little-endian record (3dsfile.txt, lib3ds)
  const edge = (at: number, e: string): Bit => ({ at, name: t(`${e} edge visible`, `${e} kenarı görünür`), desc: t(`The ${e} edge is drawn in wireframe views; 3ds Max hides edges shared inside a polygon.`, `${e} kenarı tel kafes görünümlerde çizilir; 3ds Max bir çokgenin içinde paylaşılan kenarları gizler.`) });
  // lib3ds face flags: VIS_AC = 1, VIS_BC = 2, VIS_AB = 4
  const FACE: Bit[] = [edge(0, 'CA'), edge(1, 'BC'), edge(2, 'AB')];
  let n = 0;
  let stopped = -1;
  const cstr = (p: number, z: number) => {
    const e = b.indexOf(0, p);
    return e < 0 || e >= z ? null : ([new TextDecoder().decode(b.subarray(p, e)), e + 1] as const);
  };

  /** Bytes shown only as a size, whose floats run to `e`: one that is infinite or not a number is named and suspicious. */
  const rest = (o: number, z: number, name: string, e: number) => {
    const x = badFloat(b, o, Math.min(e, z));
    B.add(o, z - o, 'dat', name, by(z - o) + (x < 0 ? '' : ' · ' + badAt(t, x)));
    if (x >= 0) B.bad('warn');
  };

  const leaf = (id: number, d: number, z: number) => {
    /** Adds a field of floats. */
    const floats = (o: number, n: number, name: string, val: string) => {
      B.add(o, n, 'dat', name, val);
      if (badFloat(b, o, o + n) >= 0) B.bad('warn');
    };
    // a light starts with its position, a camera with position, target, roll and lens
    const desc = (_?: string) => rest(d, z, t('Data', 'Veri'), d + (id === 0x4600 ? 12 : id === 0x4700 ? 32 : 0));
    const count = d + 2 <= z ? r.u16(d) : 0;
    const list = (size: number, fmt: (o: number) => string, name: string) => {
      B.add(d, 2, 'len', t('Count', 'Sayı'), count);
      let p = d + 2;
      for (let i = 0; i < Math.min(count, MAX_LIST) && p + size <= z; i++, p += size) floats(p, size, `${name} ${i}`, fmt(p));
      if (p < z) rest(p, z, t('More data', 'Diğer veri'), d + 2 + count * size);
    };
    if (id === 0x0002 || id === 0x3d3e) return z - d >= 4 ? B.add(d, 4, 'hdr', t('Version', 'Sürüm'), r.u32(d)) : desc('');
    if (id === 0x0100 || id === 0x0031) return z - d >= 4 ? floats(d, 4, t('Value', 'Değer'), f(d)) : desc('');
    if (id === 0x0030) return z - d >= 2 ? B.add(d, 2, 'dat', t('Value', 'Değer'), r.u16(d) + '%') : desc('');
    if (id === 0x0011 || id === 0x0012) return z - d >= 3 ? B.add(d, 3, 'dat', 'RGB', `${b[d]}, ${b[d + 1]}, ${b[d + 2]} · #${[b[d], b[d + 1], b[d + 2]].map((x) => x!.toString(16).padStart(2, '0')).join('')}`) : desc('');
    if (id === 0x0010 || id === 0x0013) return z - d >= 12 ? floats(d, 12, 'RGB', `${f(d)}, ${f(d + 4)}, ${f(d + 8)}`) : desc('');
    if (id === 0xa000 || id === 0xa300) {
      const s = cstr(d, z);
      return s ? B.add(d, s[1] - d, 'str', t('Name', 'Ad'), s[0]) : desc('');
    }
    if (id === 0x4110) return list(12, (o) => `${f(o)}, ${f(o + 4)}, ${f(o + 8)}`, t('Vertex', 'Köşe'));
    if (id === 0x4140) return list(8, (o) => `${f(o)}, ${f(o + 4)}`, 'UV');
    if (id === 0x4160 && z - d >= 48) {
      for (let i = 0; i < 4; i++) floats(d + 12 * i, 12, i < 3 ? t(`Axis ${'XYZ'[i]}`, `${'XYZ'[i]} ekseni`) : t('Origin', 'Merkez'), `${f(d + 12 * i)}, ${f(d + 12 * i + 4)}, ${f(d + 12 * i + 8)}`);
      return;
    }
    if (id === 0x4130) {
      const s = cstr(d, z);
      if (!s) return desc('');
      B.add(d, s[1] - d, 'str', t('Material name', 'Malzeme adı'), s[0]);
      if (s[1] + 2 > z) return;
      const c = r.u16(s[1]);
      B.add(s[1], 2, 'len', t('Face count', 'Yüz sayısı'), c);
      if (s[1] + 2 < z) B.add(s[1] + 2, z - s[1] - 2, 'dat', t('Face indexes', 'Yüz dizinleri'), Array.from({ length: Math.min(c, 32, (z - s[1] - 2) >> 1) }, (_, i) => r.u16(s[1] + 2 + 2 * i)).join(', ') + (c > 32 ? '…' : ''));
      return;
    }
    if (id === 0x4150) {
      let p = d;
      for (let i = 0; i < MAX_LIST && p + 4 <= z; i++, p += 4) B.add(p, 4, 'dat', `${t('Face', 'Yüz')} ${i}`, hx(r.u32(p)), t('One 32-bit smoothing group mask per face, in face order; there is no count of its own, the face list gives the number.', 'Yüz sırasıyla her yüz için bir 32 bit yumuşatma grubu maskesi; kendi sayacı yoktur, sayıyı yüz listesi verir.'));
      if (p < z) B.add(p, z - p, 'dat', t('More data', 'Diğer veri'), by(z - p));
      return;
    }
    desc();
  };

  const chunks = (p: number, z: number, depth: number) => {
    while (p + 6 <= z) {
      if (n++ >= MAX_CHUNKS || depth > 32) {
        stopped = p;
        return;
      }
      const id = r.u16(p);
      const len = r.u32(p + 2);
      const [name, kind] = CHUNK[id] ?? [t('Unknown chunk', 'Bilinmeyen blok'), 'leaf'];
      const e = len >= 6 && p + len <= z ? p + len : z;
      if ((kind !== 'leaf' && depth <= 2) || id === 0x4000 || id === 0xafff) B.group(`${name}${id === 0x4000 ? ' · ' + (cstr(p + 6, e)?.[0] ?? '') : ''}`);
      B.add(p, 2, 'sig', t('Chunk ID', 'Blok kimliği'), `0x${id.toString(16).toUpperCase().padStart(4, '0')} · ${name}`);
      B.add(p + 2, 4, 'len', t('Chunk length', 'Blok uzunluğu'), by(len) + (len < 6 || p + len > z ? t(' · past its parent', ' · üst bloğun dışına taşıyor') : ''));
      if (len < 6 || p + len > z) B.bad(p + len > b.length);
      let d = p + 6;
      if (kind === 'name') {
        const s = cstr(d, e);
        if (s) {
          B.add(d, s[1] - d, 'str', t('Name', 'Ad'), s[0]);
          d = s[1];
        }
      }
      if (kind === 'faces' && d + 2 <= e) {
        const c = r.u16(d);
        B.add(d, 2, 'len', t('Face count', 'Yüz sayısı'), c);
        let q = d + 2;
        for (let i = 0; i < Math.min(c, MAX_LIST) && q + 8 <= e; i++, q += 8) {
          B.add(q, 6, 'dat', t(`Face ${i}`, `Yüz ${i}`), `${r.u16(q)}, ${r.u16(q + 2)}, ${r.u16(q + 4)}`, t('Indexes of the three vertices A, B, C.', 'Üç köşenin (A, B, C) dizinleri.'));
          B.add(q + 6, 2, 'hdr', t('Face flags', 'Yüz bayrakları'), hx(r.u16(q + 6)));
          B.bits(FACE);
        }
        const end = Math.min(d + 2 + 8 * c, e);
        if (end > q) B.add(q, end - q, 'dat', t('More faces', 'Diğer yüzler'), by(end - q));
        d = Math.max(q, end);
      }
      if (kind === 'leaf') {
        if (e > d) leaf(id, d, e);
      } else chunks(d, e, depth + 1);
      if (stopped >= 0) return;
      p = e;
    }
    if (p < z) B.add(p, z - p, 'dat', t('Trailing bytes', 'Sondaki byte’lar'), by(z - p));
  };
  // the main chunk is the whole model: bytes after its end are appended data, not a sibling chunk
  const main = b.length >= 6 && r.u16(0) === 0x4d4d && r.u32(2) >= 6 ? Math.min(r.u32(2), b.length) : b.length;
  chunks(0, main, 0);
  if (stopped >= 0) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(stopped, main - stopped, 'dat', t('More chunks', 'Diğer bloklar'), by(main - stopped), t('Chunks past the first 50 000 or nested too deep are not mapped one by one.', 'İlk 50 000 bloktan sonrakiler ya da çok derindekiler tek tek eşlenmez.'));
  }

  if (main < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(main, b.length - main, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - main), t('Bytes after the end of the main chunk; no chunk holds them.', 'Ana bloğun sonundan sonraki byte’lar; hiçbir bloğa ait değiller.'));
    B.trailing();
  }

  // The tour walks the tree again in file order, as a reader does, opening only the first chunk of each kind it explains.
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const xyz = (o: number) => `${f(o)}, ${f(o + 4)}, ${f(o + 8)}`;
  const id4 = (id: number) => `0x${id.toString(16).toUpperCase().padStart(4, '0')}`;
  type C = { id: number; p: number; n: number; e: number; end: number };
  const S: [number, number, string][] = [];
  const step = (o: number, k: number, say: string) => void S.push([o, k, say]);
  const done = new Set<number>();
  const objects = new Map<string, number>();
  let mat: [string, number] | undefined;
  let verts = -1;
  let walked = 0;
  let halt = false;
  let ended = false;
  const cut = len >= 6 && r.u32(2) > len;

  /** What a chunk's length says about where it ends: nothing when it fits its parent; a file cut short is told once, by the main chunk. */
  const tail = (c: C) => c.p + c.n > c.end
    ? t(` ${hx(c.p)} + ${num(c.n)} = ${hx(c.p + c.n)} runs past its parent’s end at ${hx(c.end)}: the length is wrong.`, ` ${hx(c.p)} + ${num(c.n)} = ${hx(c.p + c.n)}, üst bloğun ${hx(c.end)} konumundaki sonunu aşıyor: uzunluk yanlış.`)
    : '';
  const head = (c: C, en: string, tr: string) => t(`Chunk ${id4(c.id)} at ${hx(c.p)}, ${en}, ${size(t, c.n)}.`, `${hx(c.p)} konumunda ${id4(c.id)} bloğu, ${tr}, ${size(t, c.n)}.`) + tail(c);
  const label = (id: number) => `${id4(id)} ${CHUNK[id]?.[0] ?? t('unknown', 'bilinmeyen')}`;

  /** Walks the chunks from p to z (the parent's claimed end is `end`); `on` returns the moves for a chunk it explains, or nothing to pass it over. */
  const kids = (p: number, z: number, end: number, on: (c: C) => (() => void) | undefined) => {
    let run: C[] = [];
    const flush = () => {
      if (!run.length) return;
      const a = run[0]!, w = run.at(-1)!, k = run.length;
      const names = run.slice(0, 4).map((c) => label(c.id)).join(', ') + (k > 4 ? t(' and others', ' ve diğerleri') : '');
      step(a.p, w.e - a.p, t(`Then ${k === 1 ? '1 more chunk' : `${num(k)} more chunks`} from ${hx(a.p)} to ${hx(w.e)}: ${names}. Each next chunk starts at start + length.`, `Ardından ${hx(a.p)} ile ${hx(w.e)} arasında ${num(k)} blok daha: ${names}. Her sonraki blok başlangıç + uzunlukta başlar.`) + tail(w));
      run = [];
    };
    while (p < z && !halt) {
      if (p + 6 > z) {
        flush();
        if (cut && z >= len) ended = true;
        step(p, z - p, ended
          ? t(`Only ${size(t, z - p)} remain at ${hx(p)}, too few for a 6-byte chunk header: the file is cut short.`, `${hx(p)} konumunda yalnızca ${size(t, z - p)} kalıyor; 6 byte’lık blok başlığına yetmez: dosya yarıda kesilmiş.`)
          : t(`The ${size(t, z - p)} at ${hx(p)} are too few for a 6-byte chunk header, so they are not a chunk.`, `${hx(p)} konumundaki ${size(t, z - p)}, 6 byte’lık blok başlığına yetmez; yani bir blok değil.`));
        return;
      }
      const c: C = { id: r.u16(p), p, n: r.u32(p + 2), e: 0, end };
      if (++walked > MAX_WALK || c.n < 6) {
        flush();
        halt = true;
        step(p, c.n < 6 ? 6 : z - p, c.n < 6
          ? t(`The chunk at ${hx(p)}, ${label(c.id)}, gives a length of ${num(c.n)}, less than its own 6-byte header: the next chunk cannot be found, so reading stops here.`, `${hx(p)} konumundaki ${label(c.id)} bloğunun uzunluğu ${num(c.n)}, kendi 6 byte’lık başlığından az: sonraki blok bulunamaz, okuma burada durur.`)
          : t(`This tour stops after ${num(MAX_WALK)} chunks; the rest, from ${hx(p)}, is read the same way.`, `Bu tur ${num(MAX_WALK)} bloktan sonra duruyor; ${hx(p)} konumundan sonrası da aynı biçimde okunur.`));
        return;
      }
      c.e = Math.min(p + c.n, z);
      // 13 spare: a first face's 2 steps, then a summary and a short tail at each of the 5 levels above it, then trailing bytes
      const go = S.length < MAX_STEPS - 13 ? on(c) : undefined;
      if (go) {
        flush();
        go();
      } else run.push(c);
      p = c.e;
    }
    flush();
  };
  const once = (c: C, go: () => void) => (done.has(c.id) ? undefined : (done.add(c.id), go));

  const leafVer = (c: C, en: string, tr: string) => step(c.p, c.e - c.p, c.e - c.p >= 10
    ? head(c, en, tr) + t(` It holds the version: ${num(r.u32(c.p + 6))}.`, ` Sürümü tutar: ${num(r.u32(c.p + 6))}.`)
    : head(c, en, tr) + t(' It is too short to hold its 4-byte version.', ' 4 byte’lık sürümü tutamayacak kadar kısa.'));

  const material = (c: C) => {
    step(c.p, 6, head(c, 'a material', 'bir malzeme') + t(` Its subchunks, up to ${hx(c.e)}, hold its name and properties.`, ` ${hx(c.e)} konumuna kadar süren alt blokları adını ve özelliklerini tutar.`));
    kids(c.p + 6, c.e, c.p + c.n, (k) => {
      if (k.id === 0xa000) return once(k, () => {
        const s = cstr(k.p + 6, k.e);
        if (s && !mat) mat = [s[0], c.p];
        step(k.p, k.e - k.p, s ? t(`Its subchunk 0xA000 names it “${s[0]}”.`, `0xA000 alt bloğu ona “${s[0]}” adını verir.`) : t(`Its subchunk 0xA000 at ${hx(k.p)} should hold a NUL-terminated name, but no NUL comes before ${hx(k.e)}.`, `${hx(k.p)} konumundaki 0xA000 alt bloğu NUL ile biten bir ad tutmalı, ama ${hx(k.e)} öncesinde NUL yok.`));
      });
      if (k.id === 0xa200) return once(k, () => {
        let file: string | undefined;
        for (let q = k.p + 6, i = 0; q + 6 <= k.e && i < 64 && r.u32(q + 2) >= 6; q += r.u32(q + 2), i++) if (r.u16(q) === 0xa300) {
          file = cstr(q + 6, Math.min(q + r.u32(q + 2), k.e))?.[0];
          break;
        }
        step(k.p, k.e - k.p, head(k, 'a texture map', 'bir doku haritası') + (file ? t(` Its 0xA300 subchunk names the image file “${file}”.`, ` 0xA300 alt bloğu görüntü dosyasının adını verir: “${file}”.`) : t(' It holds no 0xA300 subchunk with an image file name.', ' Görüntü dosyası adı taşıyan bir 0xA300 alt bloğu yok.')));
      });
      return undefined;
    });
  };

  const mesh = (c: C) => {
    step(c.p, 6, head(c, 'a triangle mesh', 'bir üçgen ağ') + t(` Its subchunks run to ${hx(c.e)}.`, ` Alt blokları ${hx(c.e)} konumuna kadar sürer.`));
    kids(c.p + 6, c.e, c.p + c.n, (k) => {
      const d = k.p + 6;
      const cnt = d + 2 <= k.e ? r.u16(d) : -1;
      const short = t(` It is too short to hold its 2-byte count.`, ` 2 byte’lık sayıyı tutamayacak kadar kısa.`);
      if (k.id === 0x4110) return once(k, () => {
        if (cnt < 0) return step(k.p, k.e - k.p, head(k, 'the vertex list', 'köşe listesi') + short);
        verts = cnt;
        const fit = Math.floor((k.e - d - 2) / 12);
        step(k.p, 8, head(k, 'the vertex list', 'köşe listesi') + t(` Read the count: ${num(cnt)} ${cnt === 1 ? 'vertex' : 'vertices'}, then ${num(cnt)} × 12 = ${size(t, cnt * 12)} of float32 x, y, z.`, ` Sayıyı oku: ${num(cnt)} köşe, ardından ${num(cnt)} × 12 = ${size(t, cnt * 12)} float32 x, y, z.`)
          + (fit < cnt ? t(` Only ${num(fit)} fit before the chunk ends at ${hx(k.e)}.`, ` Blok ${hx(k.e)} konumunda bittiği için yalnızca ${num(fit)} tanesi sığıyor.`) : ''));
        if (cnt && fit) step(d + 2, 12, t(`The first vertex at ${hx(d + 2)}: x, y, z = ${xyz(d + 2)}.`, `${hx(d + 2)} konumundaki ilk köşe: x, y, z = ${xyz(d + 2)}.`));
      });
      if (k.id === 0x4140) return once(k, () => {
        if (cnt < 0) return step(k.p, k.e - k.p, head(k, 'the mapping coordinates', 'doku koordinatları') + short);
        step(k.p, 8, head(k, 'the mapping coordinates', 'doku koordinatları') + t(` Read the count: ${num(cnt)}, then ${num(cnt)} × 8 = ${size(t, cnt * 8)} of float32 u, v, one pair per vertex.`, ` Sayıyı oku: ${num(cnt)}, ardından ${num(cnt)} × 8 = ${size(t, cnt * 8)} float32 u, v; her köşeye bir çift.`)
          + (verts < 0 ? '' : verts === cnt ? t(` That matches the vertex count, ${num(verts)}.`, ` Bu, köşe sayısıyla (${num(verts)}) uyuşuyor.`) : t(` The vertex count is ${num(verts)}, so the counts differ.`, ` Köşe sayısı ise ${num(verts)}; sayılar uyuşmuyor.`)));
      });
      if (k.id === 0x4120) return once(k, () => {
        if (cnt < 0) return step(k.p, k.e - k.p, head(k, 'the face list', 'yüz listesi') + short);
        const fit = Math.min(cnt, Math.floor((k.e - d - 2) / 8));
        const sub = d + 2 + 8 * fit;
        step(k.p, 8, head(k, 'the face list', 'yüz listesi') + t(` Read the count: ${num(cnt)} ${cnt === 1 ? 'face' : 'faces'} of 8 bytes, three u16 vertex indexes and a u16 flags word: ${num(cnt)} × 8 = ${size(t, cnt * 8)}.`, ` Sayıyı oku: 8 byte’lık ${num(cnt)} yüz, üç u16 köşe dizini ve bir u16 bayrak sözcüğü: ${num(cnt)} × 8 = ${size(t, cnt * 8)}.`)
          + (fit < cnt ? t(` Only ${num(fit)} fit before the chunk ends at ${hx(k.e)}.`, ` Blok ${hx(k.e)} konumunda bittiği için yalnızca ${num(fit)} tanesi sığıyor.`) : sub < k.e ? t(` Subchunks follow from ${hx(sub)}.`, ` ${hx(sub)} konumundan sonra alt bloklar gelir.`) : ''));
        if (fit) {
          const v = [r.u16(d + 2), r.u16(d + 4), r.u16(d + 6)];
          const bad = verts >= 0 ? [...new Set(v.filter((x) => x >= verts))] : [];
          step(d + 2, 8, t(`The first face at ${hx(d + 2)}: vertices ${v.join(', ')}, flags ${hx(r.u16(d + 8))}.`, `${hx(d + 2)} konumundaki ilk yüz: ${v.join(', ')} köşeleri, bayraklar ${hx(r.u16(d + 8))}.`)
            + (verts < 0 ? '' : bad.length === 1 ? t(` ${bad[0]} is not below the vertex count ${num(verts)}: no such vertex.`, ` ${bad[0]}, köşe sayısı ${num(verts)} değerinden küçük değil: böyle bir köşe yok.`)
              : bad.length ? t(` ${bad.join(', ')} are not below the vertex count ${num(verts)}: no such vertices.`, ` ${bad.join(', ')}, köşe sayısı ${num(verts)} değerinden küçük değil: böyle köşeler yok.`) : t(` All are below the vertex count ${num(verts)}.`, ` Hepsi köşe sayısı ${num(verts)} değerinden küçük.`)));
        }
        if (fit === cnt) kids(sub, k.e, k.p + k.n, (g) => (g.id === 0x4130 ? once(g, () => {
          const s = cstr(g.p + 6, g.e);
          if (!s) return step(g.p, g.e - g.p, head(g, 'a face material group', 'bir yüz malzeme grubu') + t(` No NUL ends its material name before ${hx(g.e)}.`, ` Malzeme adını bitiren NUL ${hx(g.e)} öncesinde yok.`));
          const n = s[1] + 2 <= g.e ? r.u16(s[1]) : -1;
          step(g.p, g.e - g.p, head(g, 'a face material group', 'bir yüz malzeme grubu') + t(` It gives material “${s[0]}”`, ` “${s[0]}” malzemesini`)
            + (mat?.[0] === s[0] ? t(`, the name of the material at ${hx(mat[1])},`, ` (${hx(mat[1])} konumundaki malzemenin adı)`) : '')
            + (n < 0 ? t(' to faces, but the face count is cut off.', ' yüzlere verir, ama yüz sayısı kesik.') : t(` to ${num(n)} ${n === 1 ? 'face' : 'faces'}, listed by index.`, ` dizinleriyle sıralanan ${num(n)} yüze verir.`)));
        }) : undefined));
      });
      if (k.id === 0x4160) return once(k, () => step(k.p, k.e - k.p, head(k, 'the local matrix', 'yerel matris') + (k.e - d >= 48
        ? t(` Four rows of three float32: the X, Y and Z axes, then the origin, ${xyz(d + 36)}.`, ` Üç float32’lik dört satır: X, Y ve Z eksenleri, ardından merkez, ${xyz(d + 36)}.`)
        : t(' It is too short for its 48 bytes.', ' 48 byte’ını tutamayacak kadar kısa.'))));
      return undefined;
    });
  };

  const object = (c: C) => {
    const s = cstr(c.p + 6, c.e);
    if (!s) return () => step(c.p, c.e - c.p, head(c, 'an object', 'bir nesne') + t(` No NUL ends its name before ${hx(c.e)}, so its subchunks cannot be found.`, ` Adını bitiren NUL ${hx(c.e)} öncesinde yok; alt blokları bulunamaz.`));
    const first = s[1] + 6 <= c.e ? r.u16(s[1]) : -1;
    if (![0x4100, 0x4600, 0x4700].includes(first) || done.has(first)) return undefined;
    return () => {
      objects.set(s[0], c.p);
      step(c.p, s[1] - c.p, head(c, 'an object', 'bir nesne') + t(` First a NUL-terminated name, “${s[0]}”, then its subchunks from ${hx(s[1])}.`, ` Önce NUL ile biten ad, “${s[0]}”, ardından ${hx(s[1])} konumundan başlayan alt blokları.`));
      kids(s[1], c.e, c.p + c.n, (k) => {
        const d = k.p + 6;
        if (k.id === 0x4100) return once(k, () => mesh(k));
        if (k.id === 0x4600) return once(k, () => step(k.p, Math.min(18, k.e - k.p), head(k, 'a light', 'bir ışık') + (k.e - d >= 12
          ? t(` Its first 12 bytes are the position x, y, z = ${xyz(d)}.`, ` İlk 12 byte’ı konumdur: x, y, z = ${xyz(d)}.`) + (k.e > d + 12 ? t(` Its subchunks follow, up to ${hx(k.e)}.`, ` Alt blokları ${hx(k.e)} konumuna kadar ardından gelir.`) : '')
          : t(' It is too short for its 12-byte position.', ' 12 byte’lık konumunu tutamayacak kadar kısa.'))));
        if (k.id === 0x4700) return once(k, () => step(k.p, Math.min(38, k.e - k.p), head(k, 'a camera', 'bir kamera') + (k.e - d >= 32
          ? t(` Read 8 float32: position ${xyz(d)}, target ${xyz(d + 12)}, roll ${f(d + 24, '°')}, lens ${f(d + 28, ' mm')}.`, ` 8 float32 oku: konum ${xyz(d)}, hedef ${xyz(d + 12)}, yuvarlanma ${f(d + 24, '°')}, mercek ${f(d + 28, ' mm')}.`)
          : t(' It is too short for its 32 bytes of position, target, roll and lens.', ' Konum, hedef, yuvarlanma ve mercek için gereken 32 byte’ı tutamayacak kadar kısa.'))));
        return undefined;
      });
    };
  };

  const editor = (c: C) => {
    step(c.p, 6, head(c, 'the 3D editor chunk', '3D editör bloğu') + t(` It holds the scene: materials and objects, up to ${hx(c.e)}.`, ` Sahneyi tutar: ${hx(c.e)} konumuna kadar malzemeler ve nesneler.`));
    kids(c.p + 6, c.e, c.p + c.n, (k) => {
      if (k.id === 0x3d3e) return once(k, () => leafVer(k, 'the mesh version', 'ağ sürümü'));
      if (k.id === 0x0100) return once(k, () => step(k.p, k.e - k.p, head(k, 'the master scale', 'ana ölçek') + (k.e - k.p >= 10 ? t(` It holds one float32: ${f(k.p + 6)}.`, ` Tek bir float32 tutar: ${f(k.p + 6)}.`) : t(' It is too short for its float32.', ' float32 değerini tutamayacak kadar kısa.'))));
      if (k.id === 0xafff) return once(k, () => material(k));
      if (k.id === 0x4000) return object(k);
      return undefined;
    });
  };

  const keyframer = (c: C) => {
    step(c.p, 6, head(c, 'the keyframer', 'anahtar kare bloğu') + t(` It holds the animation, up to ${hx(c.e)}.`, ` Animasyonu tutar: ${hx(c.e)} konumuna kadar.`));
    kids(c.p + 6, c.e, c.p + c.n, (k) => {
      if (k.id === 0xb008) return once(k, () => step(k.p, k.e - k.p, head(k, 'the frame range', 'kare aralığı') + (k.e - k.p >= 14
        ? t(` Frames ${num(r.u32(k.p + 6))} to ${num(r.u32(k.p + 10))}.`, ` ${num(r.u32(k.p + 6))} ile ${num(r.u32(k.p + 10))} arasındaki kareler.`)
        : t(' It is too short for its two u32 frame numbers.', ' İki u32 kare numarasını tutamayacak kadar kısa.'))));
      if (k.id === 0xb002) return once(k, () => {
        step(k.p, 6, head(k, 'an object node', 'bir nesne düğümü'));
        kids(k.p + 6, k.e, k.p + k.n, (h) => (h.id === 0xb010 ? once(h, () => {
          const s = cstr(h.p + 6, h.e);
          const at = s ? objects.get(s[0]) : undefined;
          step(h.p, h.e - h.p, head(h, 'the node header', 'düğüm başlığı') + (!s ? t(` No NUL ends its object name before ${hx(h.e)}.`, ` Nesne adını bitiren NUL ${hx(h.e)} öncesinde yok.`)
            : t(` It names the object “${s[0]}”`, ` “${s[0]}” nesnesini adlandırır`) + (at === undefined ? '' : t(`, the one at ${hx(at)}`, ` (${hx(at)} konumundaki nesne)`)) + (s[1] + 6 > h.e ? t('; its flags and parent are cut off.', '; bayrakları ve üst düğümü kesik.')
              : r.u16(s[1] + 4) === 0xffff ? t('; parent 0xFFFF: it has no parent node.', '; üst düğüm 0xFFFF: üst düğümü yok.') : t(`; its parent is node ${num(r.u16(s[1] + 4))}.`, `; üst düğümü ${num(r.u16(s[1] + 4))} numaralı düğüm.`))));
        }) : undefined));
      });
      return undefined;
    });
  };

  if (len < 6) step(0, len, t(`The file is only ${size(t, len)} long, too short for the 6-byte header of the main chunk.`, `Dosya yalnızca ${size(t, len)}; ana bloğun 6 byte’lık başlığına yetmez.`));
  else if (r.u16(0) !== 0x4d4d) step(0, 6, t(`The first chunk ID is ${id4(r.u16(0))}, not 0x4D4D, the main chunk: this is not a 3DS file.`, `İlk blok kimliği ${id4(r.u16(0))}, ana blok olan 0x4D4D değil: bu bir 3DS dosyası değil.`));
  else {
    const n = r.u32(2);
    step(0, 6, t(`Read the first chunk header: ID 0x4D4D, the main chunk, and a length of ${num(n)}`, `İlk blok başlığını oku: kimlik 0x4D4D, ana blok, uzunluk ${num(n)}`)
      + (n < 6 ? t(', less than its own 6-byte header, so nothing is inside it.', '; bu kendi 6 byte’lık başlığından az, içinde bir şey yok.')
        : n === len ? t(', exactly the file length.', ', dosyanın tam uzunluğu.')
        : n > len ? t(`, but the file has only ${size(t, len)}: it is cut short.`, `; dosya ise yalnızca ${size(t, len)}: yarıda kesilmiş.`)
        : t(`; the file has ${size(t, len)}, so ${size(t, len - n)} lie after the main chunk.`, `; dosya ise ${size(t, len)}, yani ana bloktan sonra ${size(t, len - n)} kalıyor.`))
      + t(' Every chunk is a 2-byte ID and a 4-byte length that counts the 6-byte header, so the next chunk starts at start + length.', ' Her blok 2 byte’lık kimlik ve 6 byte’lık başlığı da sayan 4 byte’lık uzunluktan oluşur; sonraki blok başlangıç + uzunlukta başlar.'));
    if (n >= 6) {
      kids(6, Math.min(n, len), n, (k) => {
        if (k.id === 0x0002) return once(k, () => leafVer(k, 'the file version', 'dosya sürümü'));
        if (k.id === 0x3d3d) return once(k, () => editor(k));
        if (k.id === 0xb000) return once(k, () => keyframer(k));
        return undefined;
      });
      if (n < len && !halt) step(n, len - n, t(`The main chunk ends at ${hx(n)}; the ${size(t, len - n)} after it are outside the chunk tree.`, `Ana blok ${hx(n)} konumunda bitiyor; ardından gelen ${size(t, len - n)} blok ağacının dışında.`));
      else if (n > len && !halt && !ended) S.at(-1)![2] += t(` Reading stops at ${hx(len)}, the end of the file, ${size(t, n - len)} before the main chunk’s end.`, ` Okuma dosyanın sonu olan ${hx(len)} konumunda, ana bloğun sonundan ${size(t, n - len)} önce durur.`);
      else if (n === len && !halt && S.length > 1) S.at(-1)![2] += t(` ${hx(len)} is where the main chunk and the file end.`, ` Ana blok da dosya da ${hx(len)} konumunda biter.`);
    }
  }
  for (const [o, k, say] of S) B.step(o, k, say);
}
