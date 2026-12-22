import { at, by, hx, reader } from '../core/bytes';
import { size, type Builder } from '../core/model';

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
      if (e < 0 || e >= z) throw 0; // a name count past the block would otherwise rescan from 0 billions of times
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
      structs.push({ type: types[t] ?? '', fields });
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
  if (b.length < 12) return cutHeader(b, B, 12);
  const big = at(b, 7, '17-01v');
  const ptr = big || b[7] === 0x2d ? 8 : 4;
  const le = big || b[8] === 0x76;
  const hs = big ? 17 : 12;
  const r = reader(b, le);
  B.group(t('Header', 'Başlık'));
  B.add(0, 7, 'sig', t('Magic', 'Sihirli değer'), 'BLENDER');
  if (big) {
    B.add(7, 2, 'hdr', t('Header size', 'Başlık boyutu'), '17', t('Blender 5.0 and later write a 17-byte header and 64-bit block lengths.', 'Blender 5.0 ve sonrası 17 byte’lık başlık ve 64 bit blok uzunlukları yazar.'));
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
    B.add(9, 3, 'hdr', t('Blender version', 'Blender sürümü'), String.fromCharCode(b[9]!, b[10]!, b[11]!).replace(/^(\d)(\d\d)$/, (_, a, c) => `${a}.${+a < 3 ? c : +c}`));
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
    // index 0 marks raw data: entry 0 of the catalogue is an ordinary struct in most versions and does not describe the block
    const s = h.sdna ? dna?.structs[h.sdna] : undefined;
    const d = h.p + bh;
    const e = Math.min(d + h.len, b.length);
    let idn = '';
    const off = h.sdna ? dna?.idName.get(h.sdna) : undefined;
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
      B.add(h.p + 4, 4, 'hdr', t('SDNA index', 'SDNA dizini'), `${h.sdna}${s ? ' · ' + (s.type || '?') : ''}`);
      B.add(h.p + 8, 8, 'hdr', t('Old address', 'Eski adres'), hx(r.big(h.p + 8)), first && h.code === 'GLOB' ? t('The block’s memory address when saved, or a 64-bit identifier in newer versions; pointers in other blocks refer to it.', 'Bloğun kaydedildiği andaki bellek adresi, yeni sürümlerde 64 bitlik bir kimlik; diğer bloklardaki işaretçiler buna başvurur.') : '');
      B.add(h.p + 16, 8, 'len', t('Length', 'Uzunluk'), by(h.len));
      B.add(h.p + 24, 8, 'len', t('Count', 'Sayı'), h.nr);
    } else {
      B.add(h.p + 4, 4, 'len', t('Length', 'Uzunluk'), by(h.len));
      B.add(h.p + 8, ptr, 'hdr', t('Old address', 'Eski adres'), ptr === 8 ? hx(r.big(h.p + 8)) : hx(r.u32(h.p + 8)));
      B.add(h.p + 8 + ptr, 4, 'hdr', t('SDNA index', 'SDNA dizini'), `${h.sdna}${s ? ' · ' + (s.type || '?') : ''}`);
      B.add(h.p + 12 + ptr, 4, 'len', t('Count', 'Sayı'), h.nr);
    }
    if (e > d) {
      const what = h.code === 'DNA1' ? (dna ? t(`${dna.structs.length} structs`, `${dna.structs.length} yapı`) : by(h.len)) : h.code === 'REND' ? (() => {
        const z = b.indexOf(0, d + 8);
        return `${r.u32(d)}–${r.u32(d + 4)} · ${new TextDecoder().decode(b.subarray(d + 8, z < 0 || z > e ? e : z))}`;
      })() : h.code === 'TEST' && e - d >= 8 ? `${r.u32(d)} × ${r.u32(d + 4)} RGBA` : `${s ? (h.nr > 1 ? `${s.type || '?'}[${h.nr}]` : s.type || '?') : by(h.len)}${idn ? ' · ' + idn : ''}`;
      B.add(d, e - d, h.code === 'DNA1' ? 'hdr' : 'dat', t('Block data', 'Blok verisi'), what);
    }
  }
  if (p < b.length) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(p, b.length - p, 'dat', heads.length >= MAX_BLOCKS ? t('More blocks', 'Diğer bloklar') : t('Trailing data', 'Sondaki veri'), by(b.length - p));
    if (heads.length < MAX_BLOCKS) B.trailing?.();
  }
  tour(b, B, { big, ptr, le, hs, bh, heads, dna, p });
}

const cutHeader = (b: Uint8Array, B: Builder, hs: number) => B.step(0, b.length, B.t(`The file is only ${size(B.t, b.length)} long, but the header needs ${hs}: there is no block to read.`, `Dosya yalnızca ${size(B.t, b.length)}, ama başlık ${hs} byte ister: okunacak blok yok.`));

type Head = { p: number; code: string; len: number; sdna: number; nr: number };

/** The read-order tour: header, block header to block header, the DNA1 catalogue, then ENDB. */
function tour(b: Uint8Array, B: Builder, w: { big: boolean; ptr: number; le: boolean; hs: number; bh: number; heads: Head[]; dna: Dna | null; p: number }) {
  const { t } = B;
  const { big, ptr, le, hs, bh, heads, dna } = w;
  const L = b.length;
  if (L < hs) return cutHeader(b, B, hs);
  const chr = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n)).replace(/[^\x20-\x7e]/g, '·');
  const r = reader(b, le);
  B.step(0, 7, t(`Check the first 7 bytes: “${chr(0, 7)}”, the mark of an uncompressed .blend.`, `İlk 7 byte’ı denetle: “${chr(0, 7)}”, sıkıştırılmamış bir .blend’in işareti.`));
  const fields = big
    ? t(`code, SDNA index, 8-byte old address, 64-bit length and 64-bit count`, `kod, SDNA dizini, 8 byte’lık eski adres, 64 bit uzunluk ve 64 bit sayı`)
    : t(`code, length, ${ptr}-byte old address, SDNA index and count`, `kod, uzunluk, ${ptr} byte’lık eski adres, SDNA dizini ve sayı`);
  if (big) {
    B.step(7, 6, t(`Read “17-01v” at 0x7: a 17-byte header, file format version 01, and “v”, little-endian. In this layout every block header is 32 bytes: ${fields}.`, `0x7 konumundaki “17-01v” değerini oku: 17 byte’lık başlık, 01 dosya formatı sürümü ve “v”, yani little-endian. Bu düzende her blok başlığı 32 byte’tır: ${fields}.`));
  } else {
    const pc = chr(7, 1);
    const ec = chr(8, 1);
    const pw = pc === '-' ? t('8-byte pointers', '8 byte’lık işaretçi') : pc === '_' ? t('4-byte pointers', '4 byte’lık işaretçi') : t('neither “_” nor “-”, so 4-byte pointers are assumed', '“_” de “-” de değil; 4 byte’lık işaretçi varsayılır');
    const ew = ec === 'v' ? 'little-endian' : ec === 'V' ? 'big-endian' : t('not “v”, so big-endian is assumed', '“v” değil; big-endian varsayılır');
    B.step(7, 2, t(
      `Read the pointer size at 0x7, “${pc}”: ${pw}; and the byte order at 0x8, “${ec}”: ${ew}. So every block header is 4 + 4 + ${ptr} + 4 + 4 = ${bh} bytes: ${fields}.`,
      `0x7 konumundaki işaretçi boyutunu oku, “${pc}”: ${pw}; 0x8 konumundaki bayt sırasını oku, “${ec}”: ${ew}. Böylece her blok başlığı 4 + 4 + ${ptr} + 4 + 4 = ${bh} byte’tır: ${fields}.`,
    ));
  }
  const v = chr(hs - (big ? 4 : 3), big ? 4 : 3);
  // 279 is Blender 2.79, 305 is Blender 3.5
  const vn = /^\d+$/.test(v) ? `, Blender ${+v.slice(0, -2)}.${+v >= 300 ? +v.slice(-2) : v.slice(-2)}` : '';
  B.step(hs - v.length, v.length, t(`Read the Blender version at ${hx(hs - v.length)}: ${v}${vn}. The first block header follows at ${hx(hs)}.`, `${hx(hs - v.length)} konumundaki Blender sürümünü oku: ${v}${vn}. İlk blok başlığı ${hx(hs)} konumunda gelir.`));

  const n = heads.length;
  const k = heads.findIndex((h) => h.code === 'DNA1');
  const code = (h: Head) => chr(h.p, 4).replace(/·+$/, '');
  const len = (h: Head) => (big ? r.big(h.p + 16) : h.len);
  const cnt = (h: Head) => (big ? r.big(h.p + 24) : h.nr);
  const one = (i: number) => {
    const h = heads[i]!;
    const d = h.p + bh;
    const z = BigInt(d) + BigInt(len(h));
    const head = t(
      `Read the ${i ? '' : 'first '}block header at ${hx(h.p)}: code ${code(h)}, length ${len(h)}, SDNA index ${h.sdna}, count ${cnt(h)}.`,
      `${hx(h.p)} konumundaki ${i ? '' : 'ilk '}blok başlığını oku: kod ${code(h)}, uzunluk ${len(h)}, SDNA dizini ${h.sdna}, sayı ${cnt(h)}.`,
    );
    const next = h.code === 'ENDB'
      ? t(' ENDB closes the file: the walk stops here.', ' ENDB dosyayı kapatır: tarama burada biter.') + (d < L ? t(` The ${size(t, L - d)} after it belong to no block.`, ` Ardındaki ${size(t, L - d)} hiçbir bloğa ait değil.`) : '')
      : z > BigInt(L)
        ? t(` Its data would run from ${hx(d)} to ${hx(d)} + ${len(h)} = ${hx(z)}, past the end of the file at ${hx(L)}: the file is cut inside this block.`, ` Verisi ${hx(d)} konumundan ${hx(d)} + ${len(h)} = ${hx(z)} konumuna uzanmalı, ama dosya ${hx(L)} konumunda bitiyor: dosya bu bloğun içinde kesilmiş.`)
        : t(` Its data starts at ${hx(d)}, so the next block header is at ${hx(d)} + ${len(h)} = ${hx(z)}.`, ` Verisi ${hx(d)} konumunda başlar; bu yüzden sonraki blok başlığı ${hx(d)} + ${len(h)} = ${hx(z)} konumundadır.`)
        + (i ? '' : t(' A nonzero SDNA index names a struct in the DNA1 catalogue; 0 marks raw data.', ' Sıfır olmayan bir SDNA dizini, DNA1 kataloğundaki bir yapıyı adlandırır; 0 ham veriyi belirtir.'));
    B.step(h.p, bh, head + next + (h === heads[n - 1] && k < 0 && n < MAX_BLOCKS ? t(' The walk met no DNA1 block: without its catalogue no struct in this file can be decoded.', ' Tarama hiçbir DNA1 bloğuna rastlamadı: onun kataloğu olmadan bu dosyadaki hiçbir yapı çözülemez.') : ''));
  };
  const run = (i: number, j: number) => {
    const c = new Map<string, number>();
    for (let q = i; q < j; q++) c.set(code(heads[q]!), (c.get(code(heads[q]!)) ?? 0) + 1);
    const top = [...c].sort((x, y) => y[1] - x[1]);
    const list = top.slice(0, 5).map(([s, m]) => `${s || '“”'} × ${m.toLocaleString(t('en', 'tr'))}`).join(', ') + (top.length > 5 ? t(` and ${top.length - 5} other codes`, ` ve ${top.length - 5} başka kod`) : '');
    const a = heads[i]!.p;
    const e = heads[j]!.p;
    B.step(a, e - a, t(
      `Walk the next ${j - i > 1 ? `${(j - i).toLocaleString('en')} blocks` : 'block'} the same way, header to header, from ${hx(a)} to ${hx(e)}: ${list}.`,
      `Sonraki ${j - i > 1 ? `${(j - i).toLocaleString('tr')} ` : ''}bloğu aynı biçimde, başlıktan başlığa atlayarak geç, ${hx(a)} konumundan ${hx(e)} konumuna: ${list}.`,
    ));
  };

  const feat = [...new Set([0, 1, k, n - 1])].filter((i) => i >= 0 && i < n).sort((x, y) => x - y);
  let prev = -1;
  for (const i of feat) {
    if (i > prev + 1) run(prev + 1, i);
    one(i);
    prev = i;
    if (i !== k) continue;
    const h = heads[k]!;
    const d = h.p + bh;
    if (d + h.len > L) continue;
    B.step(d, h.len, dna
      ? t(
        `Read the catalogue at ${hx(d)}: after the SDNA mark, its NAME, TYPE, TLEN and STRC sections list the field names, type names, type sizes and ${dna.structs.length} struct layouts. Every nonzero SDNA index points into it, so a reader needs DNA1 before it decodes any struct.`,
        `${hx(d)} konumundaki kataloğu oku: SDNA işaretinden sonraki NAME, TYPE, TLEN ve STRC bölümleri alan adlarını, tür adlarını, tür boyutlarını ve ${dna.structs.length} yapı düzenini listeler. Sıfır olmayan her SDNA dizini buraya başvurur; bu yüzden okuyucu herhangi bir yapıyı çözmeden önce DNA1’e gerek duyar.`)
      : t(
        `Read the catalogue at ${hx(d)}: it does not parse as the SDNA mark and NAME, TYPE, TLEN and STRC sections, so no struct in the other blocks can be decoded.`,
        `${hx(d)} konumundaki kataloğu oku: SDNA işareti ile NAME, TYPE, TLEN ve STRC bölümleri olarak çözülmüyor; bu yüzden diğer bloklardaki hiçbir yapı çözülemez.`));
    // SDNA index 0 is raw data (REND, TEST, plain arrays), not a struct
    const g = dna && heads.find((x) => x.sdna && x.len && x.code !== 'DNA1' && x.code !== 'ENDB' && x.p + bh + x.len <= L);
    if (!g) continue;
    const s = dna.structs[g.sdna];
    B.step(g.p + bh, g.len, s?.type
      ? t(
        `Go back to the block at ${hx(g.p)}: SDNA index ${g.sdna} is struct ${s.type} in the catalogue, so its ${size(t, g.len)} at ${hx(g.p + bh)} are read as ${cnt(g)} × ${s.type}.`,
        `${hx(g.p)} konumundaki bloğa geri dön: SDNA dizini ${g.sdna}, katalogdaki ${s.type} yapısıdır; bu yüzden ${hx(g.p + bh)} konumundaki ${size(t, g.len)}, ${cnt(g)} × ${s.type} olarak okunur.`)
      : s ? t(
        `Go back to the block at ${hx(g.p)}: SDNA index ${g.sdna} is a struct whose type number lies past the catalogue’s type list, so its data cannot be decoded.`,
        `${hx(g.p)} konumundaki bloğa geri dön: SDNA dizini ${g.sdna} bir yapıdır, ama tür numarası kataloğun tür listesinin ötesinde; bu yüzden verisi çözülemez.`)
      : t(
        `Go back to the block at ${hx(g.p)}: SDNA index ${g.sdna} is past the ${dna.structs.length} structs in the catalogue, so its data cannot be decoded.`,
        `${hx(g.p)} konumundaki bloğa geri dön: SDNA dizini ${g.sdna}, katalogdaki ${dna.structs.length} yapının ötesinde; bu yüzden verisi çözülemez.`));
  }

  const last = heads[n - 1];
  if (last && (last.code === 'ENDB' || last.p + bh + last.len > L)) return;
  const p = w.p;
  const noDna = n ? '' : t(' No DNA1 block was reached either.', ' DNA1 bloğuna da ulaşılmadı.');
  if (n >= MAX_BLOCKS) B.step(p, L - p, t(`This walk stops after ${n.toLocaleString('en')} blocks; the ${size(t, L - p)} from ${hx(p)} on are not walked.`, `Tarama ${n.toLocaleString('tr')} bloktan sonra durur; ${hx(p)} konumundan başlayan ${size(t, L - p)} okunmaz.`) + (k < 0 ? t(' No DNA1 block came before that point.', ' O noktaya dek DNA1 bloğu gelmedi.') : ''));
  else if (p < L) B.step(p, L - p, t(`The next block header at ${hx(p)} needs ${bh} bytes, but only ${size(t, L - p)} are left: the file is cut, with no ENDB block.`, `${hx(p)} konumundaki sonraki blok başlığı ${bh} byte ister, ama yalnızca ${size(t, L - p)} kaldı: dosya kesilmiş, ENDB bloğu yok.`) + noDna);
  else B.step(last ? last.p : 0, last ? bh : hs, t(`The file ends at ${hx(L)} with no further block header: every .blend closes with an ENDB block, so this one is cut.`, `Dosya ${hx(L)} konumunda başka blok başlığı olmadan bitiyor: her .blend bir ENDB bloğuyla kapanır; bu dosya kesilmiş.`) + noDna);
}
