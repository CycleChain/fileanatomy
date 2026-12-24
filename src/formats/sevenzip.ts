import { at, by, crc32, hx, reader } from '../core/bytes';
import type { ArchiveEntry, EntryData, Coder as Link, Runs } from '../core/listing';
import { ENTRIES_MAX, held } from '../core/listing';
import { canUncode, isFilter, uncode } from '../core/lzma';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { size } from '../core/model';

const SIG = '7z\xbc\xaf\x27\x1c';
/** Files, folders or streams read from one header; one that says more is not read, as each takes memory. */
const MAX_ITEMS = 500_000;
/** Sections and file properties; real headers have about ten. */
const MAX_MARKS = 1_000;
/** Coders of a folder, and their inputs and outputs together, as 7-Zip limits them. */
const MAX_CODERS = 64;
/** A header behind filters may be this long; 7-Zip writes none, and each filter goes over all of it. */
const FILTERED_MAX = 16 << 20;
/** An encoded header may unpack to another one; 7-Zip never writes that. */
const MAX_DEPTH = 4;

export const sevenZipMatch = (b: Uint8Array) => at(b, 0, SIG);

const CODERS: Record<string, string> = {
  '00': 'Copy', '03': 'Delta', '04': 'x86 BCJ', '05': 'PPC', '06': 'IA64', '07': 'ARM', '08': 'ARMT', '09': 'SPARC', '0a': 'ARM64', '0b': 'RISC-V', '21': 'LZMA2',
  '030101': 'LZMA', '03030103': 'x86 BCJ', '0303011b': 'BCJ2', '03030205': 'PPC', '03030401': 'IA64', '03030501': 'ARM', '03030701': 'ARMT', '03030805': 'SPARC',
  '030401': 'PPMd', '040108': 'Deflate', '040109': 'Deflate64', '040202': 'BZip2', '06f10701': 'AES-256',
  '04f71101': 'Zstandard', '04f71102': 'Brotli', '04f71104': 'LZ4', '04f71105': 'LZ5', '04f71106': 'Lizard',
};
const AES = '06f10701';
const BCJ2 = '0303011b';
const four = (t: T) => t(' BCJ2 unpacks from four streams: the program code, the targets of its calls, the targets of its jumps, and bits that say where a target was taken out.', ' BCJ2 dört akıştan açar: program kodu, çağrıların hedefleri, atlamaların hedefleri ve bir hedefin nereden çıkarıldığını söyleyen bitler.');
const PROP = (t: T): Record<number, string> => ({
  0: t('End', 'Son'), 1: t('Header', 'Başlık'), 2: t('Archive properties', 'Arşiv özellikleri'), 3: t('Additional streams info', 'Ek akış bilgisi'),
  4: t('Main streams info', 'Ana akış bilgisi'), 5: t('Files info', 'Dosya bilgisi'), 6: t('Pack info', 'Paket bilgisi'), 7: t('Unpack info', 'Açma bilgisi'),
  8: t('Substreams info', 'Alt akış bilgisi'), 9: t('Sizes', 'Boyutlar'), 10: 'CRC', 11: t('Folder', 'Klasör'), 12: t('Coder unpack sizes', 'Kodlayıcı açma boyutları'),
  13: t('Unpack stream counts', 'Açılan akış sayıları'), 14: t('Empty streams', 'Boş akışlar'), 15: t('Empty files', 'Boş dosyalar'), 16: 'Anti',
  17: t('Names', 'Adlar'), 18: t('Creation times', 'Oluşturma zamanları'), 19: t('Access times', 'Erişim zamanları'), 20: t('Modification times', 'Değişiklik zamanları'),
  21: t('Attributes', 'Öznitelikler'), 23: t('Encoded header', 'Kodlanmış başlık'), 24: t('Start positions', 'Başlangıç konumları'), 25: t('Padding', 'Dolgu'),
});

interface Coder { id: string; name: string; dict: number }
/** What a coder reads or a folder gives: the output of a coder of the list, or packed stream k as ~k. */
type Graph = { list: Link[]; root: number };
/** One section or file property as read, with the values the read-order tour names. */
interface Mark {
  k: number;
  o: number;
  z: number;
  pos?: number;
  sizes?: number[];
  folders?: Coder[][];
  /** each folder's coders in the order of unpacking, without those that only copy; null when they do not all lead to one output */
  graphs?: (Graph | null)[];
  unpack?: number[];
  /** packed streams each folder takes */
  packs?: number[];
  per?: number[];
  /** CRC-32 of each unpacked stream that has one */
  crcs?: (number | undefined)[];
  crc?: boolean;
  count?: number;
  of?: number;
  first?: string;
  /** values a time or attribute property has room for */
  have?: number;
  /** a FilesInfo property, whose ID may repeat a section ID */
  file?: boolean;
}

interface Parsed {
  names: { name: string; o: number }[];
  emptyStream: boolean[];
  sizes: number[];
  emptyFile: boolean[];
  marks: Mark[];
  /** Start of the last property ID read: where a damaged header stops. */
  last: number;
  err: string;
}
const parsed = (): Parsed => ({ names: [], emptyStream: [], sizes: [], emptyFile: [], marks: [], last: -1, err: '' });

/** FILETIME (100 ns since 1601) as an ISO date. */
const filetime = (x: bigint) => {
  const ms = Number(x / 10_000n) - 11_644_473_600_000;
  const d = new Date(ms);
  return isNaN(d.getTime()) ? String(x) : d.toISOString().replace('.000Z', 'Z');
};

/** The archive's section of kind k: the main streams come after the additional ones, so the last. */
const mark = (h: Parsed, k: number) => h.marks.filter((m) => m.k === k && !m.file).at(-1);

/** Walks a header in [p, z); without B it adds no fields, for the entry listing and for an unpacked header. */
function header(b: Uint8Array, p: number, z: number, B: Builder | null, t: T, out = parsed()): Parsed {
  const P = PROP(t);
  const add = (o: number, n: number, k: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B?.add(o, n, k, name, val, desc);
  const need = (n: number) => {
    if (p + n > z) throw new RangeError('end of header');
  };
  const cap = (n: number) => {
    if (n > MAX_ITEMS) throw new RangeError('too many items');
    return n;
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
    out.last = o;
    const v = num();
    add(o, p - o, v === 0 ? 'hdr' : 'sig', t('Property ID', 'Özellik kimliği'), `${hx(v)} · ${P[v] ?? '?'}`);
    if (expect !== undefined && v !== expect) throw new RangeError('unexpected property');
    return v;
  };
  /** The properties of a section up to its end. Each comes once, but for padding (0x19): a repeated one could be read over and over. */
  function* once() {
    const seen = new Set<number>();
    for (let s = id(); s !== 0; s = id()) {
      if (s !== 25 && seen.has(s)) throw new RangeError('repeated property');
      seen.add(s);
      yield s;
    }
  }
  const flags = (n: number) => {
    const v: boolean[] = [];
    let byte = 0;
    for (let i = 0; i < n; i++) {
      if (i % 8 === 0) byte = u8();
      v.push((byte & (0x80 >> i % 8)) !== 0);
    }
    return v;
  };
  const list = (name: string, n: number, desc = '') => {
    const o = p;
    const v: number[] = [];
    for (let i = 0; i < n; i++) v.push(num());
    add(o, p - o, 'len', name, v.slice(0, 8).join(', ') + (n > 8 ? ' …' : ''), desc);
    return v;
  };
  const digests = (n: number) => {
    const o = p;
    // all defined: check the room first, so a hostile count does not allocate a flag per stream
    if (p < z && b[p]) need(1 + 4 * n);
    cap(n);
    const def = u8() ? Array<boolean>(n).fill(true) : flags(n);
    const c = def.filter(Boolean).length;
    need(4 * c);
    const v = Array.from({ length: c }, (_, i) => reader(b, true).u32(p + 4 * i));
    p += 4 * c;
    add(o, p - o, 'chk', t('CRC-32 values', 'CRC-32 değerleri'), v.slice(0, 4).map(hx).join(', ') + (c > 4 ? ' …' : ''));
    let i = 0;
    return def.map((d) => (d ? v[i++] : undefined));
  };

  let numFolders = 0;
  let outPerFolder: number[] = [];
  // per folder: index of the coder output no bind pair consumes, i.e. the folder's final output
  let mainOut: number[] = [];
  let folderSize: number[] = [];
  let folderCrc: Mark['crcs'];
  const streams = () => {
    numFolders = 0;
    out.sizes = [];
    // sections come once and in this order; repeated ones would be read over and over
    for (let k = id(), prev = 5; k !== 0; prev = k, k = id()) {
      if (k <= prev) throw new RangeError('streams info');
      const o = out.last;
      if (k === 6) {
        const pos = field(t('Pack position', 'Paket konumu'), 'hdr', t('Where the packed streams start, counted from byte 32.', 'Paketli akışların başladığı yer; 32. byte’tan sayılır.'));
        const n = cap(field(t('Pack streams', 'Paket akışları')));
        let sizes: number[] | undefined;
        for (const s of once()) {
          if (s === 9) sizes = list(t('Pack sizes', 'Paket boyutları'), n);
          else if (s === 10) digests(n);
          else throw new RangeError('pack info');
        }
        out.marks.push({ k, o, z: p, pos, sizes, count: n });
      } else if (k === 7) {
        id(11);
        numFolders = cap(field(t('Folders', 'Klasörler'), 'len', t('A folder is one chain of coders that produces one or more files.', 'Klasör, bir ya da daha çok dosya üreten tek bir kodlayıcı zinciridir.')));
        const ext = p;
        if (u8()) throw new RangeError('external');
        add(ext, 1, 'hdr', t('External', 'Harici'), 0);
        outPerFolder = [];
        mainOut = [];
        const folders: Coder[][] = [];
        const graphs: (Graph | null)[] = [];
        // the coder behind each entry of a graph's list, as the sizes come later
        const whose: number[][] = [];
        const packs: number[] = [];
        let told = false; // what BCJ2 is, once
        for (let f = 0; f < numFolders; f++) {
          const o = p;
          const nc = num();
          if (nc > MAX_CODERS) throw new RangeError('lzma');
          const names: string[] = [];
          const coders: Coder[] = [];
          const links: Link[] = [];
          let outs = 0, ins = 0;
          /** the first input of each coder */
          const heads: number[] = [];
          let single = true; // every coder has one output
          for (let c = 0; c < nc; c++) {
            const flag = u8();
            need(flag & 15);
            const cid = Array.from(b.subarray(p, p + (flag & 15)), (x) => x.toString(16).padStart(2, '0')).join('');
            p += flag & 15;
            let ni = 1, no = 1;
            if (flag & 0x10) {
              ni = num();
              no = num();
              single &&= no === 1;
            }
            heads.push(ins);
            ins += ni;
            outs += no;
            if (ins > MAX_CODERS || outs > MAX_CODERS) throw new RangeError('lzma');
            let dict = -1;
            const props: number[] = [];
            if (flag & 0x20) {
              const n = num();
              need(n);
              if (cid === '21' && n === 1) dict = (2 | (b[p]! & 1)) * 2 ** (11 + (b[p]! >> 1)) / 1024;
              if (cid === '030101' && n === 5) dict = reader(b, true).u32(p + 1) / 1024;
              // no coder this page undoes has more than 5
              props.push(...b.subarray(p, p + Math.min(n, 5)));
              p += n;
            }
            links.push([cid, props]);
            coders.push({ id: cid, name: CODERS[cid] ?? cid, dict });
            names.push((CODERS[cid] ?? cid) + (dict >= 0 ? ` (dict ${dict} KB)` : ''));
          }
          // a bind pair: this coder input reads that coder output
          const from = new Map<number, number>();
          for (let i = 0; i < outs - 1; i++) from.set(num(), num());
          const bound = new Set(from.values());
          let main = 0;
          while (bound.has(main)) main++;
          mainOut.push(main);
          // the inputs no bind pair feeds read the packed streams, in this order
          const packed: number[] = [];
          const np = ins - (outs - 1);
          if (np > 1) for (let i = 0; i < np; i++) packed.push(num());
          else for (let i = 0; i < ins && !packed.length; i++) if (!from.has(i)) packed.push(i);
          heads.push(ins);
          const list: Link[] = [];
          const own: number[] = [];
          const seen = new Set<number>();
          let good = single && nc > 0;
          const place = (c: number): number => {
            if (!links[c] || seen.has(c)) return (good = false), ~0;
            seen.add(c);
            const reads: number[] = [];
            for (let i = heads[c]!; i < heads[c + 1]! && good; i++) {
              const k = packed.indexOf(i);
              good &&= from.has(i) || k >= 0;
              reads.push(from.has(i) ? place(from.get(i)!) : ~k);
            }
            if (links[c]![0] === '00' && reads.length === 1) return reads[0]!;
            own.push(c);
            // the coder before it, or the first packed stream, goes without saying
            const [id, props] = links[c]!;
            return list.push(reads.length === 1 && reads[0] === (list.length ? list.length - 1 : ~0) ? [id, props] : [id, props, reads]) - 1;
          };
          const root = place(main);
          graphs.push(good && seen.size === nc ? { list, root } : null);
          whose.push(own);
          outPerFolder.push(outs);
          packs.push(np);
          folders.push(coders);
          const explain: boolean = !told && coders.some((c) => c.id === BCJ2);
          told ||= explain;
          add(o, p - o, 'hdr', t(`Folder ${f}`, `Klasör ${f}`), names.join(' → '), (f ? '' : t('Coder count, then each coder: ID size and flags, method ID, properties (such as the dictionary size), then bind pairs.', 'Kodlayıcı sayısı, ardından her kodlayıcı: kimlik boyutu ve bayraklar, yöntem kimliği, özellikler (sözlük boyutu gibi), sonra bağlama çiftleri.')) + (explain ? four(t) : ''));
        }
        id(12);
        const us = list(t('Unpack sizes', 'Açılmış boyutlar'), cap(outPerFolder.reduce((a, c) => a + c, 0)));
        folderCrc = undefined;
        let base = 0;
        folderSize = outPerFolder.map((n, f) => {
          const all = us[base + mainOut[f]!] ?? 0;
          const g = graphs[f];
          if (g) for (const [i, c] of whose[f]!.entries()) if (us[base + c] !== all) g.list[i] = [g.list[i]![0], g.list[i]![1], g.list[i]![2] ?? [i ? i - 1 : ~0], us[base + c] ?? 0];
          base += n;
          return all;
        });
        for (const s of once()) {
          if (s === 10) folderCrc = digests(numFolders);
          else throw new RangeError('unpack info');
        }
        out.marks.push({ k, o, z: p, folders, graphs, packs, crcs: folderCrc, unpack: folderSize });
      } else if (k === 8) {
        let per = Array<number>(numFolders).fill(1);
        let sized = false;
        let crcs: Mark['crcs'];
        for (const s of once()) {
          if (s === 13) per = list(t('Files per folder', 'Klasör başına dosya'), numFolders);
          else if (s === 9) {
            sized = true;
            out.sizes = [];
            const o = p;
            per.forEach((n, f) => {
              cap(out.sizes.length + n);
              let left = folderSize[f] ?? 0;
              for (let i = 0; i < n - 1; i++) {
                const v = num();
                out.sizes.push(v);
                left -= v;
              }
              if (n) out.sizes.push(left);
            });
            add(o, p - o, 'len', t('File sizes', 'Dosya boyutları'), out.sizes.slice(0, 8).join(', ') + (out.sizes.length > 8 ? ' …' : ''), t('Each folder’s last file size is left out: it is the folder’s unpack size minus the others.', 'Her klasörün son dosya boyutu yazılmaz: klasörün açılmış boyutundan diğerleri çıkarılarak bulunur.'));
          } else if (s === 10) {
            // a folder of one file whose CRC-32 came with the folder has none here
            const own = (n: number, f: number) => n === 1 && folderCrc?.[f] !== undefined;
            const v = digests(per.reduce((a, n, f) => a + (own(n, f) ? 0 : n), 0));
            let i = 0;
            crcs = per.flatMap((n, f) => (own(n, f) ? [folderCrc![f]] : v.slice(i, (i += n))));
          } else throw new RangeError('substreams');
        }
        // left out when no folder has a second file; a folder may also have none
        if (!sized) out.sizes = folderSize.filter((_, f) => per[f] === 1);
        out.marks.push({ k, o, z: p, per, sizes: out.sizes, unpack: folderSize, crc: !!crcs, crcs });
      } else throw new RangeError('streams info');
      if (k === 7) out.sizes = folderSize;
    }
  };

  const top = id();
  if (top === 0x17) {
    streams();
    return out;
  }
  if (top !== 1) throw new RangeError('header');
  for (let k = id(), prev = 1; k !== 0; prev = k, k = id()) {
    if (k <= prev) throw new RangeError('header property');
    const o = out.last;
    if (k === 2) {
      for (let s = u8(); s; s = u8()) p += num();
      out.marks.push({ k, o, z: p });
    } else if (k === 3 || k === 4) {
      out.marks.push({ k, o, z: p });
      streams();
    }
    else if (k === 5) {
      const n = cap(field(t('File count', 'Dosya sayısı')));
      let empties = 0;
      out.marks.push({ k, o, z: p, count: n });
      for (const pt of once()) {
        if (out.marks.length === MAX_MARKS) throw new RangeError('too many items');
        const m: Mark = { k: pt, o: out.last, z: 0, file: true };
        const size = field(t('Property size', 'Özellik boyutu'));
        need(size);
        const o = p;
        const end = p + size;
        // a flag list longer than its property is damage, and reading on would go over the rest of the header again and again
        const bits = (n: number) => {
          if (p + Math.ceil(n / 8) > end) throw new RangeError('property too short');
          return flags(n);
        };
        let val = by(size);
        if (pt === 14) {
          out.emptyStream = bits(n);
          m.count = empties = out.emptyStream.filter(Boolean).length;
          m.of = n;
          val = t(`${empties} of ${n} have no data (folders or empty files)`, `${n} kaydın ${empties} tanesinin verisi yok (klasör ya da boş dosya)`);
        }
        else if (pt === 15 || pt === 16) {
          const e = bits(empties);
          if (pt === 15) out.emptyFile = e;
          m.count = e.filter(Boolean).length;
          m.of = e.length;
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
          m.count = out.names.length;
          val = out.names.slice(0, 5).map((x) => x.name).join(', ') + (out.names.length > 5 ? ' …' : '');
        } else if (pt >= 18 && pt <= 20) {
          // no flag per file when all have a value, as a damaged header may repeat the property
          const def = u8() ? null : bits(n);
          if (u8()) throw new RangeError('external times');
          m.count = def ? def.filter(Boolean).length : n;
          m.have = Math.floor(Math.max(0, end - p) / 8);
          if (m.count && p + 8 <= end) {
            m.first = filetime(reader(b, true).big(p));
            val = `${m.count} × FILETIME · ${m.first}`;
          }
        } else if (pt === 21) {
          const def = u8() ? null : bits(n);
          if (u8()) throw new RangeError('external attributes');
          m.count = def ? def.filter(Boolean).length : n;
          m.have = Math.floor(Math.max(0, end - p) / 4);
          m.of = 0;
          for (let i = 0; i < Math.min(m.count, m.have); i++) if (b[p + 4 * i]! & 0x10) m.of++;
          val = t(`${m.count} values; 0x10 marks a folder`, `${m.count} değer; 0x10 klasörü işaretler`);
        }
        p = end;
        m.z = end;
        out.marks.push(m);
        add(o, size, pt === 17 ? 'str' : 'dat', P[pt] ?? t('Unknown property', 'Bilinmeyen özellik'), val);
      }
    } else throw new RangeError('header property');
  }
  return out;
}

/** Signature header, packed streams and the next header; the plain header is decoded field by field. */
export function sevenZip(b: Uint8Array, B: Builder) {
  const h = parsed();
  layout(b, B, h);
  tour(b, B, h);
}

function layout(b: Uint8Array, B: Builder, h: Parsed) {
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
  let x: Inner | undefined;
  if (ok && hs < b.length) {
    const encoded = b[hs] === 0x17;
    B.group(encoded ? t('Encoded header', 'Kodlanmış başlık') : t('Header', 'Başlık'));
    try {
      header(b, hs, he, B, t, h);
      if (encoded && !B.quick) x = inner(b, h);
    } catch (e) {
      h.err = (e as Error).message;
      // a malformed or unsupported property: the rest of the header stays one field (the builder fills the hole)
    }
    if (encoded) B.add(hs, he - hs, 'dat', t('Header streams info', 'Başlık akış bilgisi'), by(he - hs), t('The real header is compressed into a packed stream described here; 7-Zip does this unless -mhc=off is used.', 'Gerçek başlık burada tanımlanan bir paketli akışa sıkıştırılmıştır; -mhc=off kullanılmadıkça 7-Zip böyle yapar.'));
  }
  const data = (o: number, z: number) => {
    if (z <= o) return;
    B.group(t('Packed streams', 'Paketli akışlar'));
    B.add(o, z - o, 'dat', t('Packed data', 'Paketli veri'), by(z - o), t('Compressed file contents, one packed stream per folder (four with BCJ2), in the order the header lists them.', 'Sıkıştırılmış dosya içerikleri; başlığın listelediği sırayla her klasör için bir paketli akış (BCJ2 ile dört).'));
  };
  const damaged = x && ['cut', 'short', 'crc'].includes(x.no);
  if (x?.n && x.o + x.n <= dataEnd) {
    data(32, x.o);
    B.group(t('Packed header', 'Paketli başlık'));
    const names = x.h?.names.slice(0, 5).map((e) => e.name).join(', ') + (x.h && x.h.names.length > 5 ? ' …' : '.');
    const how = x.no === 'crc' ? t('CRC-32 MISMATCH', 'CRC-32 UYUŞMUYOR') : x.no === 'short' ? t(`damaged, only ${by(x.got)} came out`, `bozuk, yalnızca ${by(x.got)} çıktı`) : x.no === 'encrypted' ? t('encrypted with AES-256', 'AES-256 ile şifreli')
      : x.no === 'shape' || x.no === 'deep' ? t('no file list in it', 'içinde dosya listesi yok') : x.no ? t('not unpacked', 'açılmadı') : x.crc === undefined ? t('no CRC-32', 'CRC-32 yok') : t('CRC-32 valid', 'CRC-32 geçerli');
    B.add(x.o, x.n, 'dat', t('Packed header', 'Paketli başlık'), `${by(x.n)} → ${x.deep > 1 ? '… → ' : ''}${by(x.size)} · ${how}`, t('The header with the file list, packed like the files themselves; the encoded header says how to unpack it.', 'Dosya listesini tutan başlık; dosyalar gibi paketlenmiştir. Nasıl açılacağını kodlanmış başlık söyler.')
      + (x.h ? t(` Unpacked, it lists ${x.h.names.length} ${x.h.names.length === 1 ? 'entry' : 'entries'}`, ` Açılınca ${x.h.names.length} kayıt listeler`) + (x.h.names.length ? `: ${names}` : '.') : ''));
    if (damaged) B.bad();
    else if (x.no === 'shape' || x.no === 'deep') B.bad('warn');
    data(x.o + x.n, dataEnd);
  } else {
    data(32, dataEnd);
    if (damaged) B.short(dataEnd);
  }
  if (he < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(he, b.length - he, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - he));
    B.trailing?.();
  }
}

/** Sections and file properties the tour walks one by one before it sums up the rest. */
const TOUR_MARKS = 24;
/** Folders named one by one in the UnpackInfo step. */
const TOUR_FOLDERS = 3;

/** Records how a 7z reader works: the signature header, a jump to the header at the end, its properties in order, then the packed streams. */
function tour(b: Uint8Array, B: Builder, h: Parsed) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const P = PROP(t);
  const num = (x: number | bigint) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const and = (a: string[]) => (a.length > 1 ? a.slice(0, -1).join(', ') + t(' and ', ' ve ') + a.at(-1) : (a[0] ?? ''));
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const clip = (x: string) => (x.length > 60 ? x.slice(0, 60) + '…' : x).replace(/[\0-\x1f\x7f]/g, '·');
  const coder = (c: Coder) => `${c.name || '?'} (${t('method ID', 'yöntem kimliği')} ${c.id.toUpperCase().match(/../g)?.join(' ') ?? '–'}${c.dict >= 0 && c.dict <= 4 * 1024 * 1024 ? t(`, dictionary ${num(c.dict)} KB`, `, sözlük ${num(c.dict)} KB`) : ''})`;

  B.step(0, 6, t('Check the signature: 37 7A BC AF 27 1C, “7z” followed by four fixed bytes.', 'İmzayı denetle: 37 7A BC AF 27 1C, yani “7z” ve ardından dört sabit byte.'));
  if (len < 32) {
    B.step(len > 6 ? 6 : 0, len > 6 ? len - 6 : len, t(
      `The signature header takes 32 bytes, but the file ends at ${hx(len)}: the offset and size of the header are cut off, so it cannot be found.`,
      `İmza başlığı 32 byte tutar, ama dosya ${hx(len)} konumunda bitiyor: başlığın konumu ve boyutu kesilmiş; başlık bulunamaz.`,
    ));
    return;
  }
  const major = b[6]!;
  B.step(6, 2, t(`Read the format version at 0x6: ${major}.${b[7]}.`, `0x6 konumundaki biçim sürümünü oku: ${major}.${b[7]}.`) + (major === 0
    ? t(' Major version 0 is the only one the format defines.', ' Biçimin tanımladığı tek ana sürüm 0.')
    : t(` Major version ${major} is not 0, the only one the format defines, so the layout that follows is unknown.`, ` Ana sürüm ${major}; biçimin tanımladığı tek ana sürüm olan 0 değil, bu yüzden ardından gelen düzen bilinmiyor.`)));
  if (major !== 0) return;

  const sc = r.u32(8);
  const sv = crc32(b, 12, 32);
  B.step(8, 4, t(
    `Check the start header CRC at 0x8: the CRC-32 of bytes 0xC to 0x1F is ${hx(sv)}, and the field holds ${hx(sc)}: ${sv === sc ? 'they match.' : 'they differ, so the offset and size that follow cannot be trusted.'}`,
    `0x8 konumundaki başlangıç başlığı CRC’sini denetle: 0xC–0x1F byte’larının CRC-32’si ${hx(sv)}, alan ise ${hx(sc)} tutuyor: ${sv === sc ? 'eşleşiyorlar.' : 'eşleşmiyorlar; ardından gelen konuma ve boyuta güvenilemez.'}`,
  ));
  if (sv !== sc) return;

  // the sums are shown in bigint: past 2^53 a Number would print a wrong total
  const offB = r.big(12);
  const nB = r.big(20);
  const hsB = 32n + offB;
  const off = Number(offB);
  const n = Number(nB);
  const hs = 32 + off;
  const he = hs + n;
  const read = t(`Read NextHeaderOffset ${hx(offB)} and NextHeaderSize ${num(nB)}.`, `NextHeaderOffset ${hx(offB)} ve NextHeaderSize ${num(nB)} değerlerini oku.`);
  if (!n) {
    B.step(12, 16, read + (off
      ? t(` A size of 0 means there is no header, and then the offset must be 0 as well; it is ${hx(offB)}, so this is not a valid archive.`, ` Boyut 0 ise başlık yoktur ve konum da 0 olmalıdır; burada ${hx(offB)}, yani bu geçerli bir arşiv değil.`)
      : t(' A size of 0 means there is no header: the archive is empty and holds no files.', ' Boyut 0 ise başlık yoktur: arşiv boştur, hiç dosya içermez.')));
    return;
  }
  B.step(12, 16, read + t(
    ` The header is written last, after the packed data, so jump over it: 0x20 + ${hx(offB)} = ${hx(hsB)}, up to ${hx(hsB)} + ${num(nB)} = ${hx(hsB + nB)}.`,
    ` Başlık en son, paketli verinin ardına yazılır; onu atlayıp başlığa geç: 0x20 + ${hx(offB)} = ${hx(hsB)}, bitişi ${hx(hsB)} + ${num(nB)} = ${hx(hsB + nB)}.`,
  ) + (hs >= len
    ? t(` That is past the end of the file at ${hx(len)}: the archive is cut, and the header with the file list is lost.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: arşiv kesilmiş, dosya listesini taşıyan başlık kaybolmuş.`)
    : he > len ? t(` The file ends before that, at ${hx(len)}: the header is cut short.`, ` Dosya ondan önce, ${hx(len)} konumunda bitiyor: başlık yarıda kesilmiş.`) : ''));
  if (he > len) return;

  const nc = r.u32(28);
  const nv = crc32(b, hs, he);
  B.step(hs, n, t(
    `Jump to ${hx(hs)} and read the header, ${size(t, n)}. Its CRC-32 is ${hx(nv)}, and NextHeaderCRC at 0x1C holds ${hx(nc)}: ${nv === nc ? 'they match.' : 'they differ, so the header is damaged.'}`,
    `${hx(hs)} konumuna atla ve ${size(t, n)} başlığı oku. CRC-32’si ${hx(nv)}, 0x1C konumundaki NextHeaderCRC ise ${hx(nc)} tutuyor: ${nv === nc ? 'eşleşiyorlar.' : 'eşleşmiyorlar; başlık bozuk.'}`,
  ));
  if (nv !== nc) return;

  const top = b[hs]!;
  if (top !== 1 && top !== 0x17) {
    B.step(hs, 1, t(
      `Its first byte, ${hx(top)}, should be property ID 0x01 (Header) or 0x17 (EncodedHeader). It is neither, so this is not a header a reader can follow.`,
      `İlk byte’ı ${hx(top)}; 0x01 (Header) ya da 0x17 (EncodedHeader) özellik kimliği olmalı. İkisi de değil; bu, okuyucunun izleyebileceği bir başlık değil.`,
    ));
    return;
  }
  B.step(hs, 1, top === 1
    ? t('Its first byte is property ID 0x01, Header: the header is stored plain, so read its properties in place.', 'İlk byte’ı 0x01 özellik kimliği, yani Header: başlık düz saklanmış; özelliklerini yerinde oku.')
    : t('Its first byte is property ID 0x17, EncodedHeader: the real header is packed into a stream of its own. What follows only says where that stream is and how to unpack it.', 'İlk byte’ı 0x17 özellik kimliği, yani EncodedHeader: gerçek başlık ayrı bir paketli akışta saklanıyor. Ardından gelenler yalnızca o akışın nerede olduğunu ve nasıl açılacağını söyler.'));

  const say = (m: Mark): string => {
    const k = m.k;
    const label = P[k] ?? t('Unknown property', 'Bilinmeyen özellik');
    const c = num(m.count ?? 0);
    const of = num(m.of ?? 0);
    if (m.file) {
      if (k === 14) return t(`Read ${label} (${hx(k)}): one bit per entry. ${c} of ${of} ${m.count === 1 ? 'has no data and takes' : 'have no data and take'} no packed stream: folders and empty files.`, `${label} (${hx(k)}) özelliğini oku: her kayıt için bir bit. ${of} kaydın ${c} tanesinin verisi yok, paketli akış kullanmıyor: klasörler ve boş dosyalar.`);
      if (k === 15) return t(`Read ${label} (${hx(k)}): one bit for each of those ${of} entries. ${m.count === 1 ? '1 of them is an empty file' : `${c} of them are empty files`}; the rest are folders.`, `${label} (${hx(k)}) özelliğini oku: bu ${of} kaydın her biri için bir bit. ${c} tanesi boş dosya, kalanlar klasör.`);
      if (k === 16) return t(`Read ${label} (${hx(k)}): ${c} of ${of} entries are anti-items, which mark a file to delete rather than one to add.`, `${label} (${hx(k)}) özelliğini oku: ${of} kaydın ${c} tanesi anti-öğe; eklenecek değil, silinecek bir dosyayı işaretler.`);
      if (k === 17) {
        const ns = h.names.filter((x) => x.o >= m.o && x.o < m.z);
        if (!ns.length) return t(`Read ${label} (${hx(k)}): it holds no name.`, `${label} (${hx(k)}) özelliğini oku: hiç ad tutmuyor.`);
        const shown = ns.slice(0, 4).map((x) => `“${clip(x.name)}”`).join(', ');
        let q = ns.at(-1)!.o;
        while (q + 1 < m.z && (b[q] || b[q + 1])) q += 2;
        const list = t(`${shown}${ns.length > 4 ? ` and ${num(ns.length - 4)} more` : ''}.`, `${shown}${ns.length > 4 ? ` ve ${num(ns.length - 4)} ad daha` : ''}.`);
        if (q + 1 >= m.z) return t(`Read ${label} (${hx(k)}): ${num(ns.length)} UTF-16LE name${ns.length === 1 ? '' : 's'}, each of which must end in 00 00, but the property ends before the last one does, so it is cut: `, `${label} (${hx(k)}) özelliğini oku: ${num(ns.length)} UTF-16LE ad; her biri 00 00 ile bitmeli, ama özellik sonuncusu bitmeden sona eriyor, yani son ad kesik: `) + list;
        return t(`Read ${label} (${hx(k)}): ${num(ns.length)} UTF-16LE name${ns.length === 1 ? '' : 's'}, ${ns.length === 1 ? 'ending' : 'each ending'} in 00 00: `, `${label} (${hx(k)}) özelliğini oku: ${ns.length === 1 ? '' : 'her biri '}00 00 ile biten ${num(ns.length)} UTF-16LE ad: `) + list;
      }
      if ((k >= 18 && k <= 21) && m.have! < m.count!) return t(`Read ${label} (${hx(k)}): ${c} entries should have a value here, but its size leaves room for only ${num(m.have!)}, so the property is cut.`, `${label} (${hx(k)}) özelliğini oku: ${c} kaydın burada değeri olmalı, ama boyutu yalnızca ${num(m.have!)} değere yetiyor; özellik kesik.`);
      if (k >= 18 && k <= 20) return t(`Read ${label} (${hx(k)}): ${c} FILETIME value${m.count === 1 ? '' : 's'}, 100 ns ticks since 1601-01-01 UTC`, `${label} (${hx(k)}) özelliğini oku: ${c} FILETIME değeri; 1601-01-01 UTC’den bu yana 100 ns’lik adımlar`) + (m.first ? t(`; the first is ${m.first}.`, `; ilki ${m.first}.`) : '.');
      if (k === 21) return t(`Read ${label} (${hx(k)}): ${c} value${m.count === 1 ? '' : 's'}; ${of} of them ${m.of === 1 ? 'sets' : 'set'} 0x10, the folder bit.`, `${label} (${hx(k)}) özelliğini oku: ${c} değer; ${of} tanesinde klasör biti 0x10 açık.`);
      if (k === 25) return t(`Skip ${label} (${hx(k)}): filler bytes with no value.`, `${label} (${hx(k)}) özelliğini geç: değer taşımayan dolgu byte’ları.`);
      return t(`Skip ${label} (${hx(k)}): this page does not decode it, and its size says where the next property starts.`, `${label} (${hx(k)}) özelliğini geç: bu sayfa onu çözmez; boyutu bir sonraki özelliğin nerede başladığını söyler.`);
    }
    if (k === 2) return t(`Skip ${label} (0x02): ${size(t, m.z - m.o)} of archive-wide properties.`, `${label} (0x02) bölümünü geç: ${size(t, m.z - m.o)} arşiv geneli özellik.`);
    if (k === 3) return t('Read property ID 0x03, AdditionalStreamsInfo: extra packed streams that the header itself refers to.', '0x03 özellik kimliğini oku, yani AdditionalStreamsInfo: başlığın kendisinin başvurduğu ek paketli akışlar.');
    if (k === 4) return t('Read property ID 0x04, MainStreamsInfo: it says where the packed streams are, how to unpack them and how to split them into files.', '0x04 özellik kimliğini oku, yani MainStreamsInfo: paketli akışların nerede olduğunu, nasıl açılacağını ve dosyalara nasıl bölüneceğini söyler.');
    if (k === 5) return t(`Read FilesInfo: ${m.count === 1 ? '1 entry' : `${c} entries`}. Each property that follows is an ID, its size in bytes, then its data, usually a value for each entry that has one; the size lets a reader skip an ID it does not know.`, `FilesInfo bölümünü oku: ${c} kayıt. Ardından gelen her özellik bir kimlik, byte cinsinden boyut ve veriden oluşur; veri genellikle değeri olan her kayıt için bir değer tutar. Boyut, okuyucunun bilmediği bir kimliği atlamasını sağlar.`);
    if (k === 6) {
      const st = 32 + m.pos!;
      const s = m.sizes;
      const tot = s ? sum(s) : 0;
      if (!Number.isSafeInteger(st + tot)) return t(`Read PackInfo: its pack position and sizes point past 2^53 bytes, far beyond the end of the file at ${hx(len)}, so the packed data they describe is not in this file.`, `PackInfo bölümünü oku: paket konumu ve boyutları 2^53 byte’ın ötesini gösteriyor; dosyanın ${hx(len)} konumundaki sonunun çok ötesi. Tanımladıkları paketli veri bu dosyada yok.`);
      const sizes = s && s.length <= 4 ? `${s.map(num).join(' + ')} = ${size(t, tot)}` : t(`${size(t, tot)} in all`, `toplam ${size(t, tot)}`);
      return t(`Read PackInfo: pack position ${hx(m.pos!)}, so the packed streams start at 0x20 + ${hx(m.pos!)} = ${hx(st)}.`, `PackInfo bölümünü oku: paket konumu ${hx(m.pos!)}; paketli akışlar 0x20 + ${hx(m.pos!)} = ${hx(st)} konumunda başlar.`)
        + (!m.count ? t(' It lists no packed stream.', ' Hiç paketli akış listelemiyor.')
          : !s ? t(` It lists ${c} packed streams but not their sizes.`, ` ${c} paketli akış listeliyor ama boyutlarını vermiyor.`)
            : m.count === 1 ? t(` There is 1 packed stream of ${size(t, tot)}, up to ${hx(st + tot)}.`, ` ${size(t, tot)} uzunluğunda tek bir paketli akış var; ${hx(st + tot)} konumuna kadar sürer.`)
              : t(` There are ${c} packed streams, ${sizes}, up to ${hx(st + tot)}.`, ` ${c} paketli akış var: ${sizes}; ${hx(st + tot)} konumuna kadar sürer.`))
        + (st + tot > len ? t(` That runs past the end of the file at ${hx(len)}: the packed data is cut.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: paketli veri kesilmiş.`) : '');
    }
    if (k === 7) {
      const fs = m.folders!;
      if (!fs.length) return t('Read UnpackInfo: no folders, so there is nothing to unpack.', 'UnpackInfo bölümünü oku: hiç klasör yok, açılacak bir şey de yok.');
      const each = fs.slice(0, TOUR_FOLDERS).map((f, i) => t(
        `Folder ${i}: ${f.length ? and(f.map(coder)) : 'no coder'}, ${size(t, m.unpack![i] ?? 0)} unpacked`,
        `Klasör ${i}: ${f.length ? and(f.map(coder)) : 'kodlayıcı yok'}, açılınca ${size(t, m.unpack![i] ?? 0)}`,
      )).join('; ');
      return t(`Read UnpackInfo: ${fs.length === 1 ? '1 folder, a chain of coders' : `${num(fs.length)} folders, each a chain of coders`} that rebuilds one unpacked stream. ${each}${fs.length > TOUR_FOLDERS ? `; and ${num(fs.length - TOUR_FOLDERS)} more` : ''}.`, `UnpackInfo bölümünü oku: ${fs.length === 1 ? '1 klasör, yani ' : `${num(fs.length)} klasör; her biri `}açılmış bir akışı yeniden kuran bir kodlayıcı zinciri. ${each}${fs.length > TOUR_FOLDERS ? `; ve ${num(fs.length - TOUR_FOLDERS)} klasör daha` : ''}.`) + (fs.some((f) => f.some((c) => c.id === BCJ2)) ? four(t) : '');
    }
    // k === 8, SubStreamsInfo
    const per = m.per!;
    const crc = m.crc ? t(' Then come the files’ CRC-32 values, checked after unpacking.', ' Ardından dosyaların CRC-32 değerleri gelir; açıldıktan sonra denetlenir.') : '';
    if (per.length !== 1) return t(`Read SubStreamsInfo: ${num(per.length)} folders hold ${num(sum(per))} files. A folder’s last file size is not stored: it is the folder’s unpacked size minus the others.`, `SubStreamsInfo bölümünü oku: ${num(per.length)} klasörde ${num(sum(per))} dosya var. Bir klasörün son dosya boyutu saklanmaz: klasörün açılmış boyutundan diğerleri çıkarılarak bulunur.`) + crc;
    const f = per[0]!;
    const sz = m.sizes!;
    let more = '';
    if (f >= 2 && sz.length === f) {
      const us = m.unpack![0] ?? 0;
      const kept = sz.slice(0, -1);
      const tot = sum(kept);
      const last = sz.at(-1)!;
      more = (kept.length === 1 ? t(` Only the first size is stored, ${num(tot)}`, ` Yalnızca ilk boyut saklanır: ${num(tot)}`)
        : kept.length <= 4 ? t(` Only the first ${kept.length} sizes are stored, ${kept.map(num).join(' + ')} = ${num(tot)}`, ` Yalnızca ilk ${kept.length} boyut saklanır: ${kept.map(num).join(' + ')} = ${num(tot)}`)
          : t(` Only the first ${num(kept.length)} sizes are stored, ${size(t, tot)} together`, ` Yalnızca ilk ${num(kept.length)} boyut saklanır, toplam ${size(t, tot)}`))
        + (last < 0
          ? t(`; they add up to more than the folder’s ${size(t, us)}, so the sizes are damaged.`, `; bunlar klasörün ${size(t, us)} verisinden fazla tutuyor, yani boyutlar bozuk.`)
          : t(`; the last is what is left of the folder’s ${size(t, us)}: ${num(us)} − ${num(tot)} = ${num(last)}.`, `; sonuncusu klasörün ${size(t, us)} verisinden kalandır: ${num(us)} − ${num(tot)} = ${num(last)}.`));
    }
    return t(`Read SubStreamsInfo: folder 0 holds ${f === 1 ? '1 file' : `${num(f)} files`}.`, `SubStreamsInfo bölümünü oku: klasör 0 içinde ${num(f)} dosya var.`) + more + crc;
  };

  /** What came of unpacking the header. */
  const found = (x: Inner): string => {
    if (x.no === 'encrypted') return t(' The stream is AES-256 encrypted: without the password not even the file names can be read.', ' Akış AES-256 ile şifreli: parola olmadan dosya adları bile okunamaz.');
    if (x.no === 'cut') return t(' The file does not hold all of it, so the file list cannot be read.', ' Dosyada bunun tamamı yok; dosya listesi okunamaz.');
    if (x.no === 'big') return t(' That is more than the 64 MB this page unpacks, so the file names are not shown.', ' Bu, bu sayfanın açtığı en büyük boyut olan 64 MB’tan fazla; dosya adları gösterilmez.');
    if (x.no === 'empty') return t(' That is nothing, so there is no file list.', ' Yani hiçbir şey; dosya listesi yok.');
    const again = x.deep > 1 ? t(` That is another encoded header; unpacking ${x.deep} times in all gives ${size(t, x.got)}.`, ` Bu yine kodlanmış bir başlık; toplam ${x.deep} kez açınca ${size(t, x.got)} çıkar.`) : '';
    if (x.no === 'deep') return again + t(' Yet another one came out, and this page stops here.', ' Yine bir kodlanmış başlık çıktı; bu sayfa burada durur.');
    if (x.no === 'short') return again + t(` Only ${size(t, x.got)} of ${size(t, x.size)} came out: the stream is damaged, and the file list with it.`, ` ${size(t, x.size)} yerine yalnızca ${size(t, x.got)} çıktı: akış bozuk, dosya listesi de öyle.`);
    if (x.no === 'crc') return again + t(` The CRC-32 of what came out is ${hx(x.sum)}, but the streams info holds ${hx(x.crc!)}: the stream is damaged, so its file list cannot be trusted.`, ` Çıkan verinin CRC-32’si ${hx(x.sum)}, ama akış bilgisi ${hx(x.crc!)} tutuyor: akış bozuk, dosya listesine güvenilemez.`);
    const sound = again + (x.crc === undefined ? t(' The streams info has no CRC-32 to check it with.', ' Akış bilgisinde onu denetleyecek bir CRC-32 yok.') : t(` Its CRC-32 is ${hx(x.sum)}, the value the streams info holds.`, ` CRC-32’si ${hx(x.sum)}; akış bilgisindeki değerle aynı.`));
    if (x.no === 'shape') return sound + t(' It is still not a header this page can follow, so no file is listed.', ' Yine de bu sayfanın izleyebildiği bir başlık değil; hiçbir dosya listelenmez.');
    if (!x.h) return again + t(` This page does not unpack a header packed with ${x.no.replace('#', '')}, so the file names and sizes are not shown.`, ` Bu sayfa ${x.no.replace('#', '')} ile paketlenmiş bir başlığı açmaz; dosya adları ve boyutları gösterilmez.`);
    const ns = x.h.names;
    if (!ns.length) return sound + t(' It starts with property ID 0x01, Header, and names no file.', ' 0x01 (Header) özellik kimliğiyle başlar ve hiçbir dosya adı tutmaz.');
    const shown = ns.slice(0, 4).map((e) => `“${clip(e.name)}”`).join(', ');
    return sound + t(` It starts with property ID 0x01, Header, and lists ${ns.length === 1 ? '1 entry' : `${num(ns.length)} entries`}: ${shown}${ns.length > 4 ? ` and ${num(ns.length - 4)} more` : ''}.`, ` 0x01 (Header) özellik kimliğiyle başlar ve ${num(ns.length)} kayıt listeler: ${shown}${ns.length > 4 ? ` ve ${num(ns.length - 4)} kayıt daha` : ''}.`);
  };

  const ms = h.marks;
  for (const m of ms.slice(0, TOUR_MARKS)) B.step(m.o, m.z - m.o, say(m));
  if (ms.length > TOUR_MARKS) {
    const o = ms[TOUR_MARKS]!.o;
    const z = ms.at(-1)!.z;
    B.step(o, z - o, t(`The other ${num(ms.length - TOUR_MARKS)} sections and properties are read the same way, up to ${hx(z)}.`, `Kalan ${num(ms.length - TOUR_MARKS)} bölüm ve özellik aynı biçimde okunur, ${hx(z)} konumuna kadar.`));
  }
  if (h.err) {
    const o = Math.max(h.last, hs);
    if (h.err === 'end of header' && o >= he) {
      B.step(he - 1, 1, t(`The header ends at ${hx(he)}, where NextHeaderSize puts its end, but another property ID must follow, at least the 0x00 (End) that closes it. The header is damaged, so the reader stops here.`, `Başlık, NextHeaderSize’ın gösterdiği ${hx(he)} konumunda bitiyor, ama ardından bir özellik kimliği daha gelmeli; en azından onu kapatan 0x00 (End). Başlık bozuk; okuyucu burada durur.`));
      return;
    }
    B.step(o, he - o, h.err === 'end of header'
      ? t(`At ${hx(o)} the header runs out before this property is complete: NextHeaderSize ends it at ${hx(he)}. The header is damaged, so the reader stops here.`, `${hx(o)} konumunda başlık bu özellik tamamlanmadan bitiyor: NextHeaderSize onu ${hx(he)} konumunda bitiriyor. Başlık bozuk; okuyucu burada durur.`)
      : t(`At ${hx(o)} the header holds what this page cannot follow: an ID not allowed at this point, data kept outside the header, or more than ${num(MAX_ITEMS)} items. The file list stops here.`, `${hx(o)} konumunda başlık bu sayfanın izleyemediği bir şey tutuyor: burada yeri olmayan bir kimlik, başlığın dışında tutulan veri ya da ${num(MAX_ITEMS)} öğeden fazlası. Dosya listesi burada kesilir.`));
    return;
  }

  // the last steps: for an encoded header first its own packed stream, then the files as the header in it lists them
  let list = h;
  if (top === 0x17) {
    const [p, u] = [mark(h, 6), mark(h, 7)];
    if (!p?.sizes?.length || !u?.folders?.length) return;
    const x = inner(b, h);
    if (x.o >= len) {
      B.step(p.o, p.z - p.o, t(`The reader would go to the packed header, but PackInfo puts it past the end of the file at ${hx(len)}: there is nothing to unpack.`, `Okuyucu paketli başlığa giderdi, ama PackInfo onu dosyanın ${hx(len)} konumundaki sonunun ötesine koyuyor: açılacak bir şey yok.`));
      return;
    }
    const how = and([...new Set(u.folders[0]!.map((c) => c.name || '?'))]);
    B.step(x.o, x.n, t(
      `Go to ${hx(x.o)} and unpack the ${size(t, x.n)} there${how && ` with ${how}`} into ${x.deep > 1 ? '' : 'the real header, '}${size(t, u.unpack![0] ?? 0)}.`,
      `${hx(x.o)} konumuna git ve oradaki ${size(t, x.n)} veriyi${how && ` ${how} ile`} aç: ${size(t, u.unpack![0] ?? 0)} ${x.deep > 1 ? 'veri' : 'gerçek başlık'} çıkar.`,
    ) + found(x));
    if (!x.h) return;
    list = x.h;
  }
  const [p, u] = [mark(list, 6), mark(list, 7)];
  if (!p?.sizes?.length || !u?.folders?.length) return;
  const st = 32 + p.pos!;
  const tot = sum(p.sizes);
  if (!Number.isSafeInteger(st + tot) || st >= len) {
    const [o, n] = list === h ? [p.o, p.z - p.o] : [hs, he - hs];
    B.step(o, n, t(`Last, the reader would go to the packed data, but PackInfo puts it past the end of the file at ${hx(len)}: there is nothing to unpack.`, `Son olarak okuyucu paketli veriye gider, ama PackInfo onu dosyanın ${hx(len)} konumundaki sonunun ötesine koyuyor: açılacak bir şey yok.`));
    return;
  }
  const cut = st + tot > len ? t(` The file ends at ${hx(len)}, before the packed data does, so it cannot be unpacked whole.`, ` Dosya, paketli veri bitmeden ${hx(len)} konumunda bitiyor; veri bütün olarak açılamaz.`) : '';
  const fs = u.folders;
  const coders = [...new Set(fs.flat().map((c) => c.name || '?'))];
  const how = coders.length ? t(` with ${and(coders)}`, ` ${and(coders)} ile`) : '';
  const aes = fs.some((f) => f.some((c) => c.id === AES));
  const named = list.names.filter((_, i) => !list.emptyStream[i]);
  const files = named.slice(0, 3).map((x, i) => `“${clip(x.name)}”` + ((list.sizes[i] ?? -1) < 0 ? '' : ` (${size(t, list.sizes[i]!)})`)).join(', ')
    + (named.length > 3 ? t(` and ${num(named.length - 3)} more`, ` ve ${num(named.length - 3)} dosya daha`) : '');
  B.step(st, tot, (fs.length === 1
    ? t(`Last, go to ${hx(st)} and unpack the ${size(t, tot)} of packed data${how} into ${size(t, u.unpack![0] ?? 0)}`, `Son olarak ${hx(st)} konumuna git ve ${size(t, tot)} paketli veriyi${how} ${size(t, u.unpack![0] ?? 0)} olarak aç`)
    : t(`Last, go to ${hx(st)} and unpack the ${num(fs.length)} folders in turn from ${size(t, tot)} of packed data${how}`, `Son olarak ${hx(st)} konumuna git ve ${num(fs.length)} klasörü sırayla ${size(t, tot)} paketli veriden${how} aç`))
    + (files ? t(`, then cut the output into the files in order: ${files}.`, `; sonra çıktıyı sırayla dosyalara böl: ${files}.`) : '.')
    + cut + (aes ? t(' The data is AES-256 encrypted, so it needs the password; this page does not decrypt it.', ' Veri AES-256 ile şifreli; parola ister, bu sayfa şifreyi çözmez.') : ''));
}

/** PPMd fills this much memory at the most: 7-Zip’s strongest preset asks for 192 MB, but an archive may ask for almost 4 GB. */
const PPMD_MAX = 256 << 20;
const namesOf = (ids: string[]) => [...new Set(ids.map((id) => CODERS[id] ?? '#' + id))].join(' + ');
/** How to undo a folder's coders, or why this page does not. */
function codecOf(g: Graph | null | undefined, all: Coder[]): { codec: EntryData['codec']; how: string } | { no: string } {
  if (all.some((c) => c.id === AES)) return { no: 'encrypted' };
  if (g && !g.list.length) return { codec: 'stored', how: '' };
  if (!g || g.root !== g.list.length - 1 || !canUncode(g.list)) return { no: namesOf(all.map((c) => c.id)) || '?' };
  return g.list.some(([id, p]) => id === '030401' && p.length === 5 && reader(Uint8Array.from(p), true).u32(1) > PPMD_MAX) ? { no: 'memory' }
    // the filters say nothing a person needs to hear
    : { codec: 'lzma', how: namesOf(g.list.map(([id]) => id).filter((id) => !isFilter([id, []]))) };
}

/** For each stream of the archive in order, how to unpack it. */
function streamsOf(b: Uint8Array, h: Parsed): Pick<ArchiveEntry, 'data' | 'no'>[] {
  const [pack, fold, sub] = [mark(h, 6), mark(h, 7), mark(h, 8)];
  const out: Pick<ArchiveEntry, 'data' | 'no'>[] = [];
  let at = 32 + (pack?.pos ?? 0);
  let k = 0;
  let s = 0;
  fold?.folders!.forEach((all, f) => {
    const g = fold.graphs![f];
    const how = codecOf(g, all);
    const full = fold.unpack![f]!;
    const runs: Runs = [];
    for (let i = 0; i < fold.packs![f]!; i++) {
      const n = pack?.sizes?.[k++] ?? 0;
      runs.push([at, n]);
      at += n;
    }
    const per = sub?.per?.[f] ?? 1;
    let q = 0;
    for (let i = 0; i < per && s < ENTRIES_MAX; i++, s++) {
      const size = h.sizes[s] ?? -1;
      const crc = sub?.crcs?.[s] ?? (per === 1 ? fold.crcs?.[f] : undefined);
      if ('no' in how) out.push(how);
      else if (size < 0 || !runs.length) out.push({ no: 'cut' });
      else if (how.codec === 'lzma') out.push(held(b, how.codec, runs, size, crc, per > 1 ? [q, size] : undefined, { coders: g!.list, full, how: how.how }));
      else out.push(q + size > runs[0]![1] ? { no: 'cut' } : held(b, how.codec, [[runs[0]![0] + q, size]], size, crc));
      q += size;
    }
  });
  return out;
}

/** What the packed stream of an encoded header holds. */
interface Inner {
  /** The packed stream in the file. */
  o: number;
  n: number;
  /** What it should unpack to, and what came out. */
  size: number;
  got: number;
  /** CRC-32 of what came out, and the one the encoded header has. */
  sum: number;
  crc?: number;
  /** How many encoded headers were unpacked. */
  deep: number;
  /** Why there is no file list: a reason or coder names as in ArchiveEntry; or 'short' or 'crc' for damaged data, 'shape' for what is no header, 'deep' past MAX_DEPTH. */
  no: string;
  /** The header with the file list; its offsets are inside the unpacked bytes. */
  h?: Parsed;
}

/** The parser, the tour and the entry listing need the same header, so the last one is kept and it is unpacked once. */
let memo: { b: Uint8Array; r: Inner } | undefined;

/** Unpacks the header that the encoded header `h` describes, and walks it. */
function inner(b: Uint8Array, h: Parsed): Inner {
  const o = 32 + (mark(h, 6)?.pos ?? 0);
  const n = (mark(h, 6)?.sizes ?? []).slice(0, mark(h, 7)?.packs?.[0] ?? 1).reduce((a, c) => a + c, 0);
  if (memo?.b === b && memo.r.o === o && memo.r.n === n) return memo.r;
  const r: Inner = { o, n, size: mark(h, 7)?.unpack?.[0] ?? 0, got: 0, sum: 0, deep: 1, no: '' };
  for (let e = h; ; r.deep++) {
    const x = streamsOf(b, e)[0] ?? { no: 'empty' };
    if (!x.data) {
      r.no = x.no!;
      break;
    }
    const { codec, coders = [], crc, size, runs } = x.data;
    const s = runs.map(([o, n]) => b.subarray(o, o + n));
    const d = codec === 'stored' ? { out: s[0]!, end: true } : canUncode(coders, false) && (coders.length < 2 || size <= FILTERED_MAX) ? uncode(s, coders, size) : undefined;
    if (!d) {
      // null: Zstandard needs the WebAssembly core; the rest are the decoders that load later, which no known packer uses for a header
      r.no = d === null ? 'Zstandard' : namesOf(coders.map(([id]) => id));
      break;
    }
    Object.assign(r, { size, crc, got: d.out.length, sum: crc32(d.out, 0, d.out.length) });
    r.no = r.got < size || (crc === undefined && !d.end) ? 'short' : crc !== undefined && crc !== r.sum ? 'crc' : '';
    if (r.no) break;
    e = parsed();
    try {
      header(d.out, 0, size, null, (en) => en, e);
    } catch {
      r.no = 'shape';
      break;
    }
    if (d.out[0] === 1) {
      r.h = e;
      break;
    }
    if (r.deep === MAX_DEPTH) {
      r.no = 'deep';
      break;
    }
  }
  memo = { b, r };
  return r;
}

/** File list from the header, unpacked first when it is encoded: names, folder flags and sizes in stream order. */
export function sevenZipEntries(b: Uint8Array): ArchiveEntry[] {
  if (b.length < 32 || !sevenZipMatch(b)) return [];
  const r = reader(b, true);
  const hs = 32 + Number(r.big(12));
  const he = Math.min(hs + Number(r.big(20)), b.length);
  if (hs >= b.length || (b[hs] !== 1 && b[hs] !== 0x17)) return [];
  let h: Parsed;
  let packed = 0;
  try {
    h = header(b, hs, he, null, (en) => en);
    if (b[hs] === 0x17) {
      const x = inner(b, h);
      if (!x.h) return [];
      h = x.h;
      packed = x.o;
    }
  } catch {
    return [];
  }
  const data = streamsOf(b, h);
  let s = 0;
  let e = 0;
  return h.names.slice(0, ENTRIES_MAX).map((x, i) => {
    const empty = h.emptyStream[i] ?? false;
    // an entry with no stream is a folder unless it is marked as an empty file
    const dir = empty && !h.emptyFile[e++];
    const k = empty ? -1 : s++;
    // a name in a packed header has no bytes of its own in the file: the entry points at the packed header
    return { path: x.name.replace(/\\/g, '/'), size: empty ? 0 : (h.sizes[k] ?? -1), o: packed || x.o, dir, ...(dir ? {} : empty ? { no: 'empty' } : (data[k] ?? { no: 'cut' })) };
  });
}
