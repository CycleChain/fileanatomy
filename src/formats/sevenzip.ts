import { at, by, crc32, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/archive';
import { ENTRIES_MAX } from '../core/archive';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const SIG = '7z\xbc\xaf\x27\x1c';
const MAX_ITEMS = 100_000;
const MAX_FOLDERS = 1_000;

export const sevenZipMatch = (b: Uint8Array) => at(b, 0, SIG);

const CODERS: Record<string, string> = {
  '00': 'Copy', '03': 'Delta', '04': 'x86 BCJ', '05': 'PPC', '06': 'IA64', '07': 'ARM', '08': 'ARMT', '09': 'SPARC', '0a': 'ARM64', '21': 'LZMA2',
  '030101': 'LZMA', '03030103': 'x86 BCJ', '0303011b': 'BCJ2', '030401': 'PPMd', '040108': 'Deflate', '040109': 'Deflate64', '040202': 'BZip2', '06f10701': 'AES-256',
  '04f71101': 'Zstandard',
};
const PROP = (t: T): Record<number, string> => ({
  0: t('End', 'Son'), 1: t('Header', 'Başlık'), 2: t('Archive properties', 'Arşiv özellikleri'), 3: t('Additional streams info', 'Ek akış bilgisi'),
  4: t('Main streams info', 'Ana akış bilgisi'), 5: t('Files info', 'Dosya bilgisi'), 6: t('Pack info', 'Paket bilgisi'), 7: t('Unpack info', 'Açma bilgisi'),
  8: t('Substreams info', 'Alt akış bilgisi'), 9: t('Sizes', 'Boyutlar'), 10: 'CRC', 11: t('Folder', 'Klasör'), 12: t('Coder unpack sizes', 'Kodlayıcı açma boyutları'),
  13: t('Unpack stream counts', 'Açılan akış sayıları'), 14: t('Empty streams', 'Boş akışlar'), 15: t('Empty files', 'Boş dosyalar'), 16: 'Anti',
  17: t('Names', 'Adlar'), 18: t('Creation times', 'Oluşturma zamanları'), 19: t('Access times', 'Erişim zamanları'), 20: t('Modification times', 'Değişiklik zamanları'),
  21: t('Attributes', 'Öznitelikler'), 23: t('Encoded header', 'Kodlanmış başlık'), 24: t('Start positions', 'Başlangıç konumları'), 25: t('Padding', 'Dolgu'),
});

interface Parsed {
  names: { name: string; o: number }[];
  dirs: boolean[];
  emptyStream: boolean[];
  sizes: number[];
  emptyFile: boolean[];
}

/** FILETIME (100 ns since 1601) as an ISO date. */
const filetime = (x: bigint) => {
  const ms = Number(x / 10_000n) - 11_644_473_600_000;
  const d = new Date(ms);
  return isNaN(d.getTime()) ? String(x) : d.toISOString().replace('.000Z', 'Z');
};

/** Walks the plain header in [p, z); B is optional so the entry listing can reuse it. */
function header(b: Uint8Array, p: number, z: number, B: Builder | null, t: T): Parsed {
  const P = PROP(t);
  const out: Parsed = { names: [], dirs: [], emptyStream: [], sizes: [], emptyFile: [] };
  const add = (o: number, n: number, k: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B?.add(o, n, k, name, val, desc);
  const need = (n: number) => {
    if (p + n > z) throw new RangeError('end of header');
  };
  const u8 = () => (need(1), b[p++]!);
  /** 7z NUMBER: the leading 1 bits of the first byte say how many little-endian bytes follow. */
  const num = (): number => {
    const first = u8();
    let mask = 0x80;
    let v = 0;
    for (let i = 0; i < 8; i++) {
      if (!(first & mask)) return v + (first & (mask - 1)) * 2 ** (8 * i);
      v += u8() * 2 ** (8 * i);
      mask >>= 1;
    }
    return v;
  };
  const field = (name: string, k: Parameters<Builder['add']>[2] = 'len', desc = '') => {
    const o = p;
    const v = num();
    add(o, p - o, k, name, v, desc);
    return v;
  };
  const id = (expect?: number) => {
    const o = p;
    const v = num();
    add(o, p - o, v === 0 ? 'hdr' : 'sig', t('Property ID', 'Özellik kimliği'), `${hx(v)} · ${P[v] ?? '?'}`);
    if (expect !== undefined && v !== expect) throw new RangeError('unexpected property');
    return v;
  };
  const bits = (n: number) => {
    const v: boolean[] = [];
    let byte = 0;
    for (let i = 0; i < n; i++) {
      if (i % 8 === 0) byte = u8();
      v.push((byte & (0x80 >> i % 8)) !== 0);
    }
    return v;
  };
  const defined = (n: number) => (u8() ? Array<boolean>(n).fill(true) : bits(n));
  const list = (name: string, n: number, desc = '') => {
    const o = p;
    const v: number[] = [];
    for (let i = 0; i < n; i++) v.push(num());
    add(o, p - o, 'len', name, v.slice(0, 8).join(', ') + (n > 8 ? ' …' : ''), desc);
    return v;
  };
  const digests = (n: number) => {
    const o = p;
    const def = defined(n);
    const c = def.filter(Boolean).length;
    need(4 * c);
    const v = Array.from({ length: c }, (_, i) => hx(reader(b, true).u32(p + 4 * i)));
    p += 4 * c;
    add(o, p - o, 'chk', t('CRC-32 values', 'CRC-32 değerleri'), v.slice(0, 4).join(', ') + (c > 4 ? ' …' : ''));
  };

  let numFolders = 0;
  let outPerFolder: number[] = [];
  // per folder: index of the coder output no bind pair consumes, i.e. the folder's final output
  let mainOut: number[] = [];
  let folderSize: number[] = [];
  const streams = () => {
    for (;;) {
      const k = id();
      if (k === 0) return;
      if (k === 6) {
        field(t('Pack position', 'Paket konumu'), 'hdr', t('Where the packed streams start, counted from byte 32.', 'Paketli akışların başladığı yer; 32. byte’tan sayılır.'));
        const n = Math.min(field(t('Pack streams', 'Paket akışları')), MAX_ITEMS);
        for (let s = id(); s !== 0; s = id()) {
          if (s === 9) list(t('Pack sizes', 'Paket boyutları'), n);
          else if (s === 10) digests(n);
          else throw new RangeError('pack info');
        }
      } else if (k === 7) {
        id(11);
        numFolders = Math.min(field(t('Folders', 'Klasörler'), 'len', t('A folder is one chain of coders that produces one or more files.', 'Klasör, bir ya da daha çok dosya üreten tek bir kodlayıcı zinciridir.')), MAX_FOLDERS);
        const ext = p;
        if (u8()) throw new RangeError('external');
        add(ext, 1, 'hdr', t('External', 'Harici'), 0);
        outPerFolder = [];
        mainOut = [];
        for (let f = 0; f < numFolders; f++) {
          const o = p;
          const nc = Math.min(num(), 64);
          const names: string[] = [];
          let outs = 0, ins = 0;
          for (let c = 0; c < nc; c++) {
            const flag = u8();
            need(flag & 15);
            const cid = Array.from(b.subarray(p, p + (flag & 15)), (x) => x.toString(16).padStart(2, '0')).join('');
            p += flag & 15;
            let ni = 1, no = 1;
            if (flag & 0x10) {
              ni = num();
              no = num();
            }
            ins += ni;
            outs += no;
            let prop = '';
            if (flag & 0x20) {
              const n = num();
              need(n);
              if (cid === '21' && n === 1) prop = ` (dict ${(2 | (b[p]! & 1)) * 2 ** (11 + (b[p]! >> 1)) / 1024} KB)`;
              if (cid === '030101' && n === 5) prop = ` (dict ${reader(b, true).u32(p + 1) / 1024} KB)`;
              p += n;
            }
            names.push((CODERS[cid] ?? cid) + prop);
          }
          const bound = new Set<number>();
          for (let i = 0; i < outs - 1; i++) {
            num();
            bound.add(num());
          }
          let main = 0;
          while (bound.has(main)) main++;
          mainOut.push(main);
          if (ins - (outs - 1) > 1) for (let i = 0; i < ins - (outs - 1); i++) num();
          outPerFolder.push(outs);
          add(o, p - o, 'hdr', t(`Folder ${f}`, `Klasör ${f}`), names.join(' → '), f ? '' : t('Coder count, then each coder: ID size and flags, method ID, properties (such as the dictionary size), then bind pairs.', 'Kodlayıcı sayısı, ardından her kodlayıcı: kimlik boyutu ve bayraklar, yöntem kimliği, özellikler (sözlük boyutu gibi), sonra bağlama çiftleri.'));
        }
        id(12);
        const us = list(t('Unpack sizes', 'Açılmış boyutlar'), outPerFolder.reduce((a, c) => a + c, 0));
        let base = 0;
        folderSize = outPerFolder.map((n, f) => ((base += n), us[base - n + mainOut[f]!] ?? 0));
        for (let s = id(); s !== 0; s = id()) {
          if (s === 10) digests(numFolders);
          else throw new RangeError('unpack info');
        }
      } else if (k === 8) {
        let per = Array<number>(numFolders).fill(1);
        for (let s = id(); s !== 0; s = id()) {
          if (s === 13) per = list(t('Files per folder', 'Klasör başına dosya'), numFolders).map((x) => Math.min(x, MAX_ITEMS));
          else if (s === 9) {
            const o = p;
            per.forEach((n, f) => {
              let left = folderSize[f] ?? 0;
              for (let i = 0; i < n - 1; i++) {
                const v = num();
                out.sizes.push(v);
                left -= v;
              }
              if (n) out.sizes.push(left);
            });
            add(o, p - o, 'len', t('File sizes', 'Dosya boyutları'), out.sizes.slice(0, 8).join(', ') + (out.sizes.length > 8 ? ' …' : ''), t('Each folder’s last file size is left out: it is the folder’s unpack size minus the others.', 'Her klasörün son dosya boyutu yazılmaz: klasörün açılmış boyutundan diğerleri çıkarılarak bulunur.'));
          } else if (s === 10) digests(per.reduce((a, c) => a + c, 0));
          else throw new RangeError('substreams');
        }
      } else throw new RangeError('streams info');
    }
  };

  const finishSizes = () => {
    if (!out.sizes.length) out.sizes = folderSize.slice();
  };
  const top = id();
  if (top === 0x17) {
    streams();
    return out;
  }
  if (top !== 1) throw new RangeError('header');
  for (let k = id(); k !== 0; k = id()) {
    if (k === 2) {
      for (let s = u8(); s; s = u8()) p += num();
    } else if (k === 3 || k === 4) {
      streams();
      finishSizes();
    }
    else if (k === 5) {
      const n = Math.min(field(t('File count', 'Dosya sayısı')), MAX_ITEMS);
      for (let pt = id(); pt !== 0; pt = id()) {
        const size = field(t('Property size', 'Özellik boyutu'));
        need(size);
        const o = p;
        const end = p + size;
        let val = by(size);
        if (pt === 14) {
          out.emptyStream = bits(n);
          val = t(`${out.emptyStream.filter(Boolean).length} of ${n} have no data (folders or empty files)`, `${n} kaydın ${out.emptyStream.filter(Boolean).length} tanesinin verisi yok (klasör ya da boş dosya)`);
        }
        else if (pt === 15 || pt === 16) {
          const e = bits(out.emptyStream.filter(Boolean).length);
          if (pt === 15) out.emptyFile = e;
          val = `${e.filter(Boolean).length} / ${e.length}`;
        }
        else if (pt === 17) {
          if (u8()) throw new RangeError('external names');
          const dec = new TextDecoder('utf-16le');
          for (let i = 0; i < n && p < end; i++) {
            const s = p;
            while (p + 1 < end && (b[p] || b[p + 1])) p += 2;
            out.names.push({ name: dec.decode(b.subarray(s, p)), o: s });
            p += 2;
          }
          val = out.names.slice(0, 5).map((x) => x.name).join(', ') + (out.names.length > 5 ? ' …' : '');
        } else if (pt >= 18 && pt <= 20) {
          const def = defined(n);
          if (u8()) throw new RangeError('external times');
          const first = def.indexOf(true);
          if (first >= 0 && p + 8 <= end) val = `${def.filter(Boolean).length} × FILETIME · ${filetime(reader(b, true).big(p))}`;
        } else if (pt === 21) {
          const def = defined(n);
          if (u8()) throw new RangeError('external attributes');
          const r = reader(b, true);
          let q = p;
          out.dirs = def.map((d) => {
            if (!d || q + 4 > end) return false;
            const a = r.u32(q);
            q += 4;
            return (a & 0x10) !== 0;
          });
          val = t(`${def.filter(Boolean).length} values; 0x10 marks a folder`, `${def.filter(Boolean).length} değer; 0x10 klasörü işaretler`);
        }
        p = end;
        add(o, size, pt === 17 ? 'str' : 'dat', P[pt] ?? t('Unknown property', 'Bilinmeyen özellik'), val);
      }
    } else throw new RangeError('header property');
  }
  return out;
}

/** Signature header, packed streams and the next header; the plain header is decoded field by field. */
export function sevenZip(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  B.group(t('Signature header', 'İmza başlığı'));
  if (b.length < 6) return;
  B.add(0, 6, 'sig', t('Signature', 'İmza'), '37 7A BC AF 27 1C', t('"7z" followed by BC AF 27 1C.', '"7z" ve ardından BC AF 27 1C.'));
  if (b.length < 32) return;
  B.add(6, 2, 'hdr', t('Format version', 'Biçim sürümü'), `${b[6]}.${b[7]}`, t('Major and minor version; 0.4 for files made by current 7-Zip.', 'Ana ve alt sürüm; güncel 7-Zip’in yaptığı dosyalarda 0.4.'));
  const sc = r.u32(8);
  const sOk = crc32(b, 12, 32) === sc;
  B.add(8, 4, 'chk', t('Start header CRC', 'Başlangıç başlığı CRC’si'), `${hx(sc)} · ${sOk ? t('valid', 'geçerli') : t('mismatch', 'uyuşmuyor')}`, t('CRC-32 of the next 20 bytes.', 'Sonraki 20 byte’ın CRC-32’si.'));
  if (!sOk) B.bad();
  const off = Number(r.big(12));
  const size = Number(r.big(20));
  const nc = r.u32(28);
  B.add(12, 8, 'hdr', t('Next header offset', 'Sonraki başlık konumu'), hx(off), t('Counted from byte 32; the header sits at the end so the archive can be written in one pass.', '32. byte’tan sayılır; başlık sonda durur, böylece arşiv tek geçişte yazılabilir.'));
  B.add(20, 8, 'len', t('Next header size', 'Sonraki başlık boyutu'), by(size));
  const hs = 32 + off;
  // the header is written last, so a cut archive loses it first
  if (hs + size > b.length) B.bad(true);
  const he = Math.min(hs + size, b.length);
  const ok = hs <= b.length && size > 0;
  const nOk = !(ok && he === hs + size) || crc32(b, hs, he) === nc;
  B.add(28, 4, 'chk', t('Next header CRC', 'Sonraki başlık CRC’si'), `${hx(nc)}${ok && he === hs + size ? ' · ' + (nOk ? t('valid', 'geçerli') : t('mismatch', 'uyuşmuyor')) : ''}`);
  if (!nOk) B.bad();
  const dataEnd = ok ? Math.min(hs, b.length) : b.length;
  if (dataEnd > 32) {
    B.group(t('Packed streams', 'Paketli akışlar'));
    B.add(32, dataEnd - 32, 'dat', t('Packed data', 'Paketli veri'), by(dataEnd - 32), t('Compressed file contents, one packed stream per folder, in the order the header lists them.', 'Sıkıştırılmış dosya içerikleri; başlığın listelediği sırayla her klasör için bir paketli akış.'));
  }
  if (!ok || hs >= b.length) return;
  B.group(b[hs] === 0x17 ? t('Encoded header', 'Kodlanmış başlık') : t('Header', 'Başlık'));
  try {
    header(b, hs, he, B, t);
  } catch {
    // a malformed or unsupported property: the rest of the header stays one field (the builder fills the hole)
  }
  if (b[hs] === 0x17) B.add(hs, he - hs, 'dat', t('Header streams info', 'Başlık akış bilgisi'), by(he - hs), t('The real header is compressed into a packed stream described here; 7-Zip does this unless -mhc=off is used.', 'Gerçek başlık burada tanımlanan bir paketli akışa sıkıştırılmıştır; -mhc=off kullanılmadıkça 7-Zip böyle yapar.'));
  if (he < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(he, b.length - he, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - he));
    B.trailing?.();
  }
}

/** File list from a plain header: names, folder flags and sizes in stream order. */
export function sevenZipEntries(b: Uint8Array): ArchiveEntry[] {
  if (b.length < 32 || !sevenZipMatch(b)) return [];
  const r = reader(b, true);
  const hs = 32 + Number(r.big(12));
  const he = Math.min(hs + Number(r.big(20)), b.length);
  if (hs >= b.length || b[hs] !== 1) return [];
  let h: Parsed;
  try {
    h = header(b, hs, he, null, (en) => en);
  } catch {
    return [];
  }
  let s = 0;
  let e = 0;
  return h.names.slice(0, ENTRIES_MAX).map((x, i) => {
    const empty = h.emptyStream[i] ?? false;
    // with no attributes, an empty stream that is not an empty file is a folder
    const dir = h.dirs[i] ?? (empty && !h.emptyFile[e]);
    if (empty) e++;
    return { path: x.name.replace(/\\/g, '/'), size: empty ? 0 : (h.sizes[s++] ?? -1), o: x.o, dir };
  });
}
