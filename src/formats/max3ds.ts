import { by, hx, reader } from '../core/bytes';
import type { Bit, Builder } from '../core/model';

const MAX_CHUNKS = 50_000;
const MAX_LIST = 10_000;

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
  const f = (o: number) => +dv.getFloat32(o, true).toFixed(4);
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

  const leaf = (id: number, d: number, z: number) => {
    const desc = (_?: string) => B.add(d, z - d, 'dat', t('Data', 'Veri'), by(z - d));
    const count = d + 2 <= z ? r.u16(d) : 0;
    const list = (size: number, fmt: (o: number) => string, name: string) => {
      B.add(d, 2, 'len', t('Count', 'Sayı'), count);
      let p = d + 2;
      for (let i = 0; i < Math.min(count, MAX_LIST) && p + size <= z; i++, p += size) B.add(p, size, 'dat', `${name} ${i}`, fmt(p));
      if (p < z) B.add(p, z - p, 'dat', t('More data', 'Diğer veri'), by(z - p));
    };
    if (id === 0x0002 || id === 0x3d3e) return z - d >= 4 ? B.add(d, 4, 'hdr', t('Version', 'Sürüm'), r.u32(d)) : desc('');
    if (id === 0x0100 || id === 0x0031) return z - d >= 4 ? B.add(d, 4, 'dat', t('Value', 'Değer'), f(d)) : desc('');
    if (id === 0x0030) return z - d >= 2 ? B.add(d, 2, 'dat', t('Value', 'Değer'), r.u16(d) + '%') : desc('');
    if (id === 0x0011 || id === 0x0012) return z - d >= 3 ? B.add(d, 3, 'dat', 'RGB', `${b[d]}, ${b[d + 1]}, ${b[d + 2]} · #${[b[d], b[d + 1], b[d + 2]].map((x) => x!.toString(16).padStart(2, '0')).join('')}`) : desc('');
    if (id === 0x0010 || id === 0x0013) return z - d >= 12 ? B.add(d, 12, 'dat', 'RGB', `${f(d)}, ${f(d + 4)}, ${f(d + 8)}`) : desc('');
    if (id === 0xa000 || id === 0xa300) {
      const s = cstr(d, z);
      return s ? B.add(d, s[1] - d, 'str', t('Name', 'Ad'), s[0]) : desc('');
    }
    if (id === 0x4110) return list(12, (o) => `${f(o)}, ${f(o + 4)}, ${f(o + 8)}`, t('Vertex', 'Köşe'));
    if (id === 0x4140) return list(8, (o) => `${f(o)}, ${f(o + 4)}`, 'UV');
    if (id === 0x4160 && z - d >= 48) {
      for (let i = 0; i < 4; i++) B.add(d + 12 * i, 12, 'dat', i < 3 ? t(`Axis ${'XYZ'[i]}`, `${'XYZ'[i]} ekseni`) : t('Origin', 'Merkez'), `${f(d + 12 * i)}, ${f(d + 12 * i + 4)}, ${f(d + 12 * i + 8)}`);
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
    if (id === 0x4150) return list(4, (o) => hx(r.u32(o)), t('Face', 'Yüz'));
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
  chunks(0, b.length, 0);
  if (stopped >= 0) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(stopped, b.length - stopped, 'dat', t('More chunks', 'Diğer bloklar'), by(b.length - stopped), t('Chunks past the first 50 000 or nested too deep are not mapped one by one.', 'İlk 50 000 bloktan sonrakiler ya da çok derindekiler tek tek eşlenmez.'));
  }
}
