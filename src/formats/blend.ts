import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

const MAX_BLOCKS = 50_000;

/** Uncompressed .blend: "BLENDER" then the old 12-byte header (-/_, v/V, 3 digits) or the 17-byte one ("17-01v" and 4 digits). */
export function blendMatch(b: Uint8Array) {
  if (!at(b, 0, 'BLENDER') || b.length < 12) return false;
  const h = String.fromCharCode(...b.subarray(7, 17));
  return /^[_-][vV]\d{3}/.test(h) || /^17-01v\d{4}$/.test(h);
}

interface Dna {
  structs: { type: string; fields: { type: string; name: string }[] }[];
  /** Byte offset of ID.name inside every struct whose first field is an ID. */
  idName: Map<number, number>;
}

/** The SDNA catalogue in a DNA1 block: names, types, type lengths, structs. */
function sdna(b: Uint8Array, p: number, z: number, le: boolean, ptr: number): Dna | null {
  try {
    const r = reader(b.subarray(0, z), le);
    const str = (q: number) => {
      const e = b.indexOf(0, q);
      return [String.fromCharCode(...b.subarray(q, e)), e + 1] as const;
    };
    const al = (q: number) => p + ((q - p + 3) & ~3); // aligned from the block data start
    if (!at(b, p, 'SDNANAME')) return null;
    let q = p + 8;
    const names: string[] = [];
    for (let i = 0, n = r.u32(q), _ = (q += 4); i < n; i++) [names[i], q] = str(q);
    q = al(q);
    if (!at(b, q, 'TYPE')) return null;
    q += 4;
    const types: string[] = [];
    for (let i = 0, n = r.u32(q), _ = (q += 4); i < n; i++) [types[i], q] = str(q);
    q = al(q);
    if (!at(b, q, 'TLEN')) return null;
    q += 4;
    const tlen = types.map((_, i) => r.u16(q + 2 * i));
    q = al(q + 2 * types.length);
    if (!at(b, q, 'STRC')) return null;
    const count = r.u32(q + 4);
    q += 8;
    const structs: Dna['structs'] = [];
    for (let i = 0; i < count; i++) {
      const t = r.u16(q);
      const nf = r.u16(q + 2);
      q += 4;
      const fields = [];
      for (let f = 0; f < nf; f++, q += 4) fields.push({ type: types[r.u16(q)]!, name: names[r.u16(q + 2)]! });
      structs.push({ type: types[t]!, fields });
    }
    const size = (f: { type: string; name: string }) => {
      const dims = [...f.name.matchAll(/\[(\d+)\]/g)].reduce((a, m) => a * Number(m[1]), 1);
      return (f.name.startsWith('*') || f.name.startsWith('(*') ? ptr : tlen[types.indexOf(f.type)] ?? 0) * dims;
    };
    const id = structs.find((s) => s.type === 'ID');
    let off = -1;
    if (id) {
      let o = 0;
      for (const f of id.fields) {
        if (f.name.startsWith('name[')) {
          off = o;
          break;
        }
        o += size(f);
      }
    }
    const idName = new Map<number, number>();
    if (off >= 0) structs.forEach((s, i) => s.fields[0]?.type === 'ID' && idName.set(i, off));
    return { structs, idName };
  } catch {
    return null;
  }
}

const CODE: Record<string, string> = {
  GLOB: 'Global: the current scene, window manager and file flags.',
  REND: 'Render info: frame range and scene name, readable without the DNA.',
  TEST: 'Thumbnail: width, height and RGBA pixels.',
  DATA: 'Data owned by the datablock before it: arrays, sub-structs, lists.',
  DNA1: 'SDNA: the names, types, sizes and struct layouts every other block is decoded with.',
  ENDB: 'End of file.',
  USER: 'User preferences (only in userpref.blend).',
};

/** Blender file: a header, then file blocks (a block header and data), the DNA1 catalogue and ENDB. */
export function blend(b: Uint8Array, B: Builder) {
  const { t } = B;
  if (b.length < 12) return;
  const big = at(b, 7, '17-01v');
  const ptr = big || b[7] === 0x2d ? 8 : 4;
  const le = big || b[8] === 0x76;
  const hs = big ? 17 : 12;
  const r = reader(b, le);
  B.group(t('Header', 'Başlık'));
  B.add(0, 7, 'sig', t('Magic', 'Sihirli değer'), 'BLENDER');
  if (big) {
    B.add(7, 2, 'hdr', t('Header size', 'Başlık boyutu'), '17', t('Blender 4.1 and later write a 17-byte header and 64-bit block lengths.', 'Blender 4.1 ve sonrası 17 byte’lık başlık ve 64 bit blok uzunlukları yazar.'));
    B.add(9, 1, 'hdr', t('Separator', 'Ayırıcı'), '-');
    B.add(10, 2, 'hdr', t('File format version', 'Dosya formatı sürümü'), String.fromCharCode(b[10]!, b[11]!));
    B.add(12, 1, 'hdr', t('Endianness', 'Bayt sırası'), 'v · little-endian');
    if (b.length >= 17) B.add(13, 4, 'hdr', t('Blender version', 'Blender sürümü'), (() => {
      const v = String.fromCharCode(...b.subarray(13, 17));
      return /^\d{4}$/.test(v) ? `${v} · ${+v.slice(0, 2)}.${+v.slice(2)}` : v;
    })());
  } else {
    B.add(7, 1, 'hdr', t('Pointer size', 'İşaretçi boyutu'), b[7] === 0x2d ? t('- · 8 bytes', '- · 8 byte') : t('_ · 4 bytes', '_ · 4 byte'));
    B.add(8, 1, 'hdr', t('Endianness', 'Bayt sırası'), le ? 'v · little-endian' : 'V · big-endian');
    B.add(9, 3, 'hdr', t('Blender version', 'Blender sürümü'), String.fromCharCode(b[9]!, b[10]!, b[11]!).replace(/^(\d)(\d\d)$/, '$1.$2'));
  }
  // block header: code, then (big) SDNA index, old address, u64 length, u64 count; (old) u32 length, address, SDNA index, count
  const bh = big ? 32 : 16 + ptr;
  const heads: { p: number; code: string; len: number; sdna: number; nr: number }[] = [];
  let p = hs;
  while (p + bh <= b.length && heads.length < MAX_BLOCKS) {
    const code = String.fromCharCode(...b.subarray(p, p + 4)).replace(/\0+$/, '');
    const len = big ? Number(r.big(p + 16)) : r.u32(p + 4);
    const sd = big ? r.u32(p + 4) : r.u32(p + 8 + ptr);
    const nr = big ? Number(r.big(p + 24)) : r.u32(p + 12 + ptr);
    heads.push({ p, code, len, sdna: sd, nr });
    if (code === 'ENDB') {
      p += bh;
      break;
    }
    if (len < 0 || p + bh + len > b.length) {
      p += bh;
      break;
    }
    p += bh + len;
  }
  // every .blend closes with an ENDB block; without it the file was cut
  if (heads.length < MAX_BLOCKS && heads[heads.length - 1]?.code !== 'ENDB') B.short(p);
  const dnaHead = heads.find((h) => h.code === 'DNA1');
  const dna = dnaHead && dnaHead.p + bh + dnaHead.len <= b.length ? sdna(b, dnaHead.p + bh, dnaHead.p + bh + dnaHead.len, le, ptr) : null;
  const seen = new Set<string>();
  let owner = '';
  for (const h of heads) {
    const s = dna?.structs[h.sdna];
    const d = h.p + bh;
    const e = Math.min(d + h.len, b.length);
    let idn = '';
    const off = dna?.idName.get(h.sdna);
    if (off !== undefined && h.code !== 'DATA' && d + off < e) {
      const z = b.indexOf(0, d + off);
      idn = new TextDecoder().decode(b.subarray(d + off, z < 0 || z > e ? e : z));
    }
    if (h.code !== 'DATA') {
      owner = idn || h.code;
      B.group(idn ? `${h.code} · ${idn.slice(2) || idn}` : h.code);
    } else if (!seen.has('DATA:' + owner)) B.group(`${owner} · DATA`);
    seen.add('DATA:' + owner);
    const first = !seen.has(h.code);
    seen.add(h.code);
    const desc = first ? t(CODE[h.code] ?? 'A datablock; the two-letter code names its ID type (OB object, ME mesh, MA material, SC scene...).', CODE[h.code] ? '' : 'Bir veri bloğu; iki harfli kod ID türünü adlandırır (OB nesne, ME ağ, MA malzeme, SC sahne...).') : '';
    B.add(h.p, 4, 'sig', t('Block code', 'Blok kodu'), h.code, desc);
    if (big) {
      B.add(h.p + 4, 4, 'hdr', t('SDNA index', 'SDNA dizini'), `${h.sdna}${s ? ' · ' + s.type : ''}`);
      B.add(h.p + 8, 8, 'hdr', t('Old address', 'Eski adres'), hx(Number(r.big(h.p + 8) & 0xffffffffffffn)), first && h.code === 'GLOB' ? t('The block’s memory address when saved; pointers in other blocks refer to it.', 'Bloğun kaydedildiği andaki bellek adresi; diğer bloklardaki işaretçiler buna başvurur.') : '');
      B.add(h.p + 16, 8, 'len', t('Length', 'Uzunluk'), by(h.len));
      B.add(h.p + 24, 8, 'len', t('Count', 'Sayı'), h.nr);
    } else {
      B.add(h.p + 4, 4, 'len', t('Length', 'Uzunluk'), by(h.len));
      B.add(h.p + 8, ptr, 'hdr', t('Old address', 'Eski adres'), ptr === 8 ? hx(Number(r.big(h.p + 8) & 0xffffffffffffn)) : hx(r.u32(h.p + 8)));
      B.add(h.p + 8 + ptr, 4, 'hdr', t('SDNA index', 'SDNA dizini'), `${h.sdna}${s ? ' · ' + s.type : ''}`);
      B.add(h.p + 12 + ptr, 4, 'len', t('Count', 'Sayı'), h.nr);
    }
    if (e > d) {
      const what = h.code === 'DNA1' ? (dna ? t(`${dna.structs.length} structs`, `${dna.structs.length} yapı`) : by(h.len)) : h.code === 'REND' ? (() => {
        const z = b.indexOf(0, d + 8);
        return `${r.u32(d)}–${r.u32(d + 4)} · ${new TextDecoder().decode(b.subarray(d + 8, z < 0 || z > e ? e : z))}`;
      })() : h.code === 'TEST' && e - d >= 8 ? `${r.u32(d)} × ${r.u32(d + 4)} RGBA` : `${s ? (h.nr > 1 ? `${s.type}[${h.nr}]` : s.type) : by(h.len)}${idn ? ' · ' + idn : ''}`;
      B.add(d, e - d, h.code === 'DNA1' ? 'hdr' : 'dat', t('Block data', 'Blok verisi'), what);
    }
  }
  if (p < b.length) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(p, b.length - p, 'dat', heads.length >= MAX_BLOCKS ? t('More blocks', 'Diğer bloklar') : t('Trailing data', 'Sondaki veri'), by(b.length - p));
    if (heads.length < MAX_BLOCKS) B.trailing?.();
  }
}
