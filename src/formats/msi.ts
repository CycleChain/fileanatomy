import { at, by, hx, reader } from '../core/bytes';
import { codePage } from '../core/codepage';
import type { ArchiveEntry } from '../core/listing';
import { ENTRIES_MAX, held } from '../core/listing';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

// Windows Installer packages are Compound File Binary (CFB) files: a little FAT file system of
// sectors, with a directory of storages and streams. MSI tables live in streams whose names are
// packed two characters per UTF-16 unit.

const SIG = '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1';
const FREE = 0xffffffff;
const EOC = 0xfffffffe;
const MAX_CHAIN = 1 << 20;
const MAX_ENTRIES = 50_000;
/** Table names and characters of one string shown in a field. */
const MAX_NAMES = 500;
const MAX_CHARS = 1000;
const CLSID_MSI = ['000c1084-0000-0000-c000-000000000046', '000c1086-0000-0000-c000-000000000046', '000c1087-0000-0000-c000-000000000046'];

const guid = (b: Uint8Array, o: number) => {
  const h = (i: number, n: number, rev: boolean) => {
    const x = Array.from(b.subarray(o + i, o + i + n), (v) => v.toString(16).padStart(2, '0'));
    return (rev ? x.reverse() : x).join('');
  };
  return `${h(0, 4, true)}-${h(4, 2, true)}-${h(6, 2, true)}-${h(8, 2, false)}-${h(10, 6, false)}`;
};

/** MSI stream names: 0x3800-0x47FF hold two base-64 characters, 0x4800-0x483F one, 0x4840 marks a table. */
export function msiName(s: string) {
  const A = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._';
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c === 0x4840) out += '!';
    else if (c >= 0x4800 && c < 0x4840) out += A[c - 0x4800];
    else if (c >= 0x3800 && c < 0x4800) out += A[(c - 0x3800) & 63]! + A[((c - 0x3800) >> 6) & 63]!;
    else if (c < 32) out += `[${c}]`;
    else out += ch;
  }
  return out;
}

interface Dir {
  i: number;
  o: number;
  name: string;
  type: number;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}

/** The compound file: sector size, FAT, directory, mini FAT, mini stream container. Throws on a header it cannot use. */
function cfb(b: Uint8Array) {
  const r = reader(b, true);
  if (b.length < 512 || !at(b, 0, SIG)) throw new RangeError('not CFB');
  const shift = r.u16(30);
  if (shift !== 9 && shift !== 12) throw new RangeError('sector size');
  const ss = 1 << shift;
  const mss = 1 << r.u16(32);
  const cutoff = r.u32(56);
  const at_ = (s: number) => (s + 1) * ss;
  const valid = (s: number) => s < 0xfffffffa && at_(s) + ss <= b.length;
  /** The sector starts in the file; some writers leave the padding of the file's last sector out. */
  const begins = (s: number) => s < 0xfffffffa && at_(s) < b.length;
  // DIFAT: 109 entries in the header, then a chain of DIFAT sectors whose last entry links on
  const fatSectors: number[] = [];
  const difatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = r.u32(76 + 4 * i);
    if (valid(s)) fatSectors.push(s);
  }
  for (let s = r.u32(68), n = 0; valid(s) && n < r.u32(72) && n < 4096; n++) {
    difatSectors.push(s);
    const o = at_(s);
    for (let i = 0; i < ss / 4 - 1; i++) {
      const f = r.u32(o + 4 * i);
      if (valid(f)) fatSectors.push(f);
    }
    s = r.u32(o + ss - 4);
  }
  const fat = (s: number) => {
    const k = Math.floor((s * 4) / ss);
    const fs = fatSectors[k];
    return fs === undefined ? EOC : r.u32(at_(fs) + ((s * 4) % ss));
  };
  // no two streams share a sector, so walking every chain a few times stays far below this; crossed chains of a damaged file end here
  let left = 16 * Math.ceil(b.length / 64);
  const chain = (start: number, ok = valid) => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let s = start; ok(s) && !seen.has(s) && out.length < MAX_CHAIN && left > 0; s = fat(s)) {
      left -= ss / 64;
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  /** The chain of a stream, whose last sector may be cut. */
  const streamChain = (start: number) => chain(start, begins);
  const dirSectors = chain(r.u32(48));
  const dirs: Dir[] = [];
  for (const s of dirSectors)
    for (let o = at_(s); o < at_(s) + ss && dirs.length < MAX_ENTRIES; o += 128) {
      const nl = Math.min(r.u16(o + 64), 64);
      const name = new TextDecoder('utf-16le').decode(b.subarray(o, o + Math.max(0, nl - 2)));
      dirs.push({ i: dirs.length, o, name, type: b[o + 66]!, left: r.u32(o + 68), right: r.u32(o + 72), child: r.u32(o + 76), start: r.u32(o + 116), size: shift === 9 ? r.u32(o + 120) : Number(r.big(o + 120)) });
    }
  const miniFatSectors = chain(r.u32(60));
  const miniFat = (m: number) => {
    const s = miniFatSectors[Math.floor((m * 4) / ss)];
    return s === undefined ? EOC : r.u32(at_(s) + ((m * 4) % ss));
  };
  const container = dirs[0]?.type === 5 ? streamChain(dirs[0].start) : [];
  /** File offsets of a stream's bytes as [offset, length] runs, from the FAT or the mini FAT. */
  const runs = (d: Dir): [number, number][] => {
    const out: [number, number][] = [];
    let rest = d.size;
    /** Adds n bytes at o; false when the file ends inside them, so nothing more can follow. */
    const push = (o: number, want: number) => {
      const n = Math.min(want, b.length - o);
      if (n <= 0) return false;
      const last = out[out.length - 1];
      if (last && last[0] + last[1] === o) last[1] += n;
      else out.push([o, n]);
      return n === want;
    };
    if (d.type === 5 || d.size >= cutoff) {
      for (const s of streamChain(d.start)) {
        if (rest <= 0 || !push(at_(s), Math.min(ss, rest))) break;
        rest -= ss;
      }
    } else {
      if (mss < 1) throw new RangeError('mini sector size');
      const seen = new Set<number>();
      for (let m = d.start; m < 0xfffffffa && !seen.has(m) && rest > 0 && seen.size < MAX_CHAIN && left > 0; m = miniFat(m)) {
        left--;
        seen.add(m);
        const s = container[Math.floor((m * mss) / ss)];
        if (s === undefined || !push(at_(s) + ((m * mss) % ss), Math.min(mss, rest))) break;
        rest -= mss;
      }
    }
    return out;
  };
  const read = (d: Dir) => {
    const parts = runs(d);
    const out = new Uint8Array(parts.reduce((a, [, n]) => a + n, 0));
    let p = 0;
    for (const [o, n] of parts) out.set(b.subarray(o, o + n), (p += n) - n);
    return out;
  };
  /** Paths of every stream and storage, walking each storage's red-black tree of children. */
  const paths = new Map<number, string>();
  const walk = (i: number, parent: string, depth: number) => {
    const stack = [i];
    while (stack.length && paths.size < MAX_ENTRIES) {
      const k = stack.pop()!;
      const d = dirs[k];
      if (!d || paths.has(k) || depth > 32) continue;
      paths.set(k, (parent ? parent + '/' : '') + msiName(d.name));
      if (d.left < dirs.length) stack.push(d.left);
      if (d.right < dirs.length) stack.push(d.right);
      if (d.type === 1 && d.child < dirs.length) walk(d.child, paths.get(k)!, depth + 1);
    }
  };
  if (dirs[0] && dirs[0].child < dirs.length) walk(dirs[0].child, '', 0);
  return { r, ss, mss, cutoff, at_, valid, fat, streamChain, fatSectors, difatSectors, dirSectors, miniFatSectors, container, dirs, runs, read, paths };
}

export const msiMatch = (b: Uint8Array) => {
  if (b.length < 1024 || !at(b, 0, SIG)) return false;
  const shift = b[30]! | (b[31]! << 8);
  if (shift !== 9 && shift !== 12) return false;
  const o = ((b[48]! | (b[49]! << 8) | (b[50]! << 16) | (b[51]! << 24)) + 1) << shift;
  return o + 128 <= b.length && b[o + 66] === 5 && CLSID_MSI.includes(guid(b, o + 80));
};

/** FILETIME (100 ns since 1601 UTC) as an ISO date. */
const filetime = (x: bigint) => {
  const d = new Date(Number(x / 10_000n) - 11_644_473_600_000);
  return isNaN(d.getTime()) ? String(x) : d.toISOString().replace('.000Z', 'Z');
};

/** What a code page number says; with `guess`, there is text outside ASCII that it does not help to decode. */
const pageSay = (t: T, cp: number, guess: boolean) =>
  t(`code page ${cp}`, `kod sayfası ${cp}`) + (cp ? '' : t(' (none named)', ' (belirtilmemiş)'))
  + (guess ? (cp ? t(', which this site cannot decode', ', bu site bunu çözemiyor') : '') + t('; text outside ASCII is shown as UTF-8 when it is valid UTF-8, else as Windows-1252', '; ASCII dışındaki metin, geçerli UTF-8 ise UTF-8, değilse Windows-1252 olarak gösterilir') : '');

/** SummaryInformation property set: the properties as "name: value", strings in the code page of property 1. */
function summary(t: T, s: Uint8Array) {
  const r = reader(s, true);
  if (s.length < 48 || r.u16(0) !== 0xfffe) return '';
  const so = r.u32(44);
  if (so + 8 > s.length) return '';
  const n = Math.min(r.u32(so + 4), 64);
  const NAMES: Record<number, string> = { 2: 'Title', 3: 'Subject', 4: 'Author', 5: 'Keywords', 6: 'Comments', 7: 'Template', 8: 'Last saved by', 9: 'Revision (package code)', 12: 'Created', 13: 'Saved', 14: 'Schema', 15: 'Source flags', 18: 'Application', 19: 'Security' };
  const props: [id: number, p: number][] = [];
  for (let i = 0; i < n && so + 8 + 8 * i + 8 <= s.length; i++) {
    const p = so + r.u32(so + 12 + 8 * i);
    if (p + 8 <= s.length) props.push([r.u32(so + 8 + 8 * i), p]);
  }
  const cpAt = props.find(([id, p]) => id === 1 && r.u16(p) === 2)?.[1];
  const cp = cpAt === undefined ? 0 : r.u16(cpAt + 4);
  const page = codePage(cp);
  const out: string[] = [];
  let guessed = false;
  for (const [id, p] of props) {
    if (!NAMES[id]) continue;
    const vt = r.u16(p);
    let v = '';
    if (vt === 30) {
      const x = s.subarray(p + 8, Math.min(s.length, p + 8 + r.u32(p + 4)));
      const z = x.indexOf(0);
      const y = z < 0 ? x : x.subarray(0, z);
      v = page.text(y);
      guessed ||= !!page.assumed(y);
    } else if (vt === 3) v = String(r.u32(p + 4) | 0);
    else if (vt === 2) v = String(r.u16(p + 4));
    else if (vt === 64 && p + 12 <= s.length) v = filetime(r.big(p + 4));
    if (v) out.push(`${NAMES[id]}: ${v}`);
  }
  return out.join(' · ') + (guessed ? ` · ${pageSay(t, cp, true)}` : '');
}

/** The strings of the database, decoded when asked for. */
interface Strings {
  /** Pool entries, unused ones included; string 0, the null string, is not one of them. */
  n: number;
  /** The code page number in the pool's first entry. */
  cp: number;
  /** The code page is not known and there is text outside ASCII. */
  guess: boolean;
  at(i: number): string;
}

/** _StringPool (code page, then length and reference count per string) with _StringData. */
function strings(pool: Uint8Array, data: Uint8Array): Strings {
  const r = reader(pool, true);
  const cp = pool.length < 4 ? 0 : r.u32(0) & 0x7fffffff; // the top bit says how wide string references are
  const page = codePage(cp);
  const ends = new Uint32Array(Math.max(1, pool.length >> 2)); // where string i ends in _StringData
  let n = 0;
  for (let o = 4; o + 4 <= pool.length; o += 4) {
    let len = r.u16(o);
    if (len === 0 && r.u16(o + 2) && o + 8 <= pool.length) {
      // a zero length with a reference count means the next entry holds a 32-bit length
      len = r.u32(o + 4);
      o += 4;
    }
    n++;
    ends[n] = Math.min(ends[n - 1]! + len, data.length);
  }
  const at = (i: number) => {
    if (i === 0) return '';
    if (i > n) return '?';
    const [a, z] = [ends[i - 1]!, ends[i]!];
    return page.text(data.subarray(a, Math.min(z, a + MAX_CHARS))) + (z - a > MAX_CHARS ? '…' : '');
  };
  return { n, cp, guess: !page.known && data.some((x) => x > 127), at };
}

/** String references in a table stream, 2 bytes each, or 3 when the top bit of the string pool's first entry is set. */
export function stringRefs(pool: Uint8Array, x: Uint8Array) {
  const n = (pool[3] ?? 0) & 0x80 ? 3 : 2;
  return Array.from({ length: Math.floor(x.length / n) }, (_, i) => x[n * i]! | (x[n * i + 1]! << 8) | (n === 3 ? x[n * i + 2]! << 16 : 0));
}

export function msi(b: Uint8Array, B: Builder) {
  const { t } = B;
  B.group(t('Header', 'Başlık'));
  const len = b.length;
  B.step(0, 8, len < 8
    ? t(`The file has only ${size(t, len)}; the 8-byte signature D0 CF 11 E0 A1 B1 1A E1 is not all here, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}; 8 byte’lık D0 CF 11 E0 A1 B1 1A E1 imzası tam değil, okunacak bir şey yok.`)
    : at(b, 0, SIG) ? t('Check the first 8 bytes: D0 CF 11 E0 A1 B1 1A E1 marks a compound file, a small FAT file system whose streams hold the MSI tables.', 'İlk 8 byte’ı denetle: D0 CF 11 E0 A1 B1 1A E1 bir bileşik dosyayı belirtir; MSI tablolarını akışlarında tutan küçük bir FAT dosya sistemi.')
    : t('Check the first 8 bytes: they are not D0 CF 11 E0 A1 B1 1A E1, so this is not a compound file and nothing more can be read.', 'İlk 8 byte’ı denetle: D0 CF 11 E0 A1 B1 1A E1 değiller; bu bir bileşik dosya değil, başka bir şey okunamaz.'));
  if (b.length < 8) return;
  B.add(0, 8, 'sig', t('Signature', 'İmza'), 'D0 CF 11 E0 A1 B1 1A E1', t('Compound File Binary signature, read as "DOCFILE".', '"DOCFILE" diye okunan Compound File Binary imzası.'));
  let F: ReturnType<typeof cfb>;
  try {
    F = cfb(b);
  } catch {
    if (!at(b, 0, SIG)) return;
    if (len < 512) B.step(len > 8 ? 8 : 0, len > 8 ? len - 8 : 8, t(`The header is 512 bytes, but the file ends at ${hx(len)}: it is cut, so no sector can be found.`, `Başlık 512 byte, ama dosya ${hx(len)} konumunda bitiyor: başlık yarıda kesilmiş, hiçbir sektör bulunamaz.`));
    else B.step(30, 2, t(`The sector shift is ${b[30]! | (b[31]! << 8)}, but the format allows only 9 (version 3) or 12 (version 4): without a sector size no sector can be found.`, `Sektör kaydırması ${b[30]! | (b[31]! << 8)}, ama biçim yalnızca 9 (sürüm 3) ya da 12 (sürüm 4) kabul eder: sektör boyutu olmadan hiçbir sektör bulunamaz.`));
    return;
  }
  const { r, ss } = F;
  B.add(8, 16, 'hdr', t('Header CLSID', 'Başlık CLSID’si'), t('zero', 'sıfır'));
  B.add(24, 2, 'hdr', t('Minor version', 'Alt sürüm'), hx(r.u16(24)));
  B.add(26, 2, 'hdr', t('Major version', 'Ana sürüm'), r.u16(26), t('3 for 512-byte sectors, 4 for 4096-byte sectors.', '512 byte’lık sektörler için 3, 4096 byte’lık sektörler için 4.'));
  B.add(28, 2, 'hdr', t('Byte order', 'Byte sırası'), 'FFFE · little-endian');
  B.add(30, 2, 'len', t('Sector shift', 'Sektör kaydırması'), t(`${r.u16(30)} · ${ss}-byte sectors`, `${r.u16(30)} · ${ss} byte’lık sektörler`));
  B.add(32, 2, 'len', t('Mini sector shift', 'Mini sektör kaydırması'), t(`${r.u16(32)} · ${F.mss}-byte mini sectors`, `${r.u16(32)} · ${F.mss} byte’lık mini sektörler`));
  B.add(34, 6, 'hdr', t('Reserved', 'Ayrılmış'), '6 byte');
  B.add(40, 4, 'len', t('Directory sectors', 'Dizin sektörleri'), r.u32(40), t('0 for version 3 files.', 'Sürüm 3 dosyalarında 0.'));
  B.add(44, 4, 'len', t('FAT sectors', 'FAT sektörleri'), r.u32(44));
  B.add(48, 4, 'hdr', t('First directory sector', 'İlk dizin sektörü'), r.u32(48));
  B.add(52, 4, 'hdr', t('Transaction signature', 'İşlem imzası'), r.u32(52));
  B.add(56, 4, 'len', t('Mini stream cutoff', 'Mini akış sınırı'), by(F.cutoff), t('Streams smaller than this live in the mini stream, in 64-byte mini sectors.', 'Bundan küçük akışlar 64 byte’lık mini sektörlerle mini akışta durur.'));
  B.add(60, 4, 'hdr', t('First mini FAT sector', 'İlk mini FAT sektörü'), hx(r.u32(60)));
  B.add(64, 4, 'len', t('Mini FAT sectors', 'Mini FAT sektörleri'), r.u32(64));
  B.add(68, 4, 'hdr', t('First DIFAT sector', 'İlk DIFAT sektörü'), hx(r.u32(68)));
  B.add(72, 4, 'len', t('DIFAT sectors', 'DIFAT sektörleri'), r.u32(72));
  B.add(76, 436, 'hdr', t('DIFAT', 'DIFAT'), F.fatSectors.slice(0, 109).join(', ') || t('empty', 'boş'), t('The first 109 FAT sector numbers; FFFFFFFF marks unused slots.', 'İlk 109 FAT sektör numarası; FFFFFFFF kullanılmayan yerleri işaretler.'));
  if (ss > 512 && b.length >= ss) B.add(512, ss - 512, 'hdr', t('Header padding', 'Başlık dolgusu'), by(ss - 512));

  // FAT sectors the header counts but the file does not hold: it was cut
  if (F.fatSectors.length < r.u32(44)) B.short(b.length);
  // so does a directory whose next sector is not whole in the file: the streams it names are lost
  const lastDir = F.dirSectors[F.dirSectors.length - 1];
  const nextDir = lastDir === undefined ? r.u32(48) : F.fat(lastDir);
  if (nextDir < 0xfffffffa && !F.valid(nextDir)) B.short(b.length);
  const used = new Set<number>();
  const sectors = (list: number[], group: string, name: string, val: (s: number) => string, desc = '') => {
    list.forEach((s, i) => {
      if (used.has(s)) return;
      used.add(s);
      B.group(group);
      B.add(F.at_(s), ss, 'hdr', name, val(s), i ? '' : desc);
    });
  };
  const fatUsed = (s: number) => {
    let n = 0;
    for (let i = 0; i < ss / 4; i++) if (r.u32(F.at_(s) + 4 * i) !== FREE) n++;
    return t(`sector ${s} · ${n} of ${ss / 4} entries in use`, `sektör ${s} · ${ss / 4} kaydın ${n} tanesi kullanımda`);
  };
  sectors(F.fatSectors, 'FAT', t('FAT sector', 'FAT sektörü'), fatUsed, t('File allocation table: for each sector, the next sector of its chain; FFFFFFFE ends a chain, FFFFFFFD marks a FAT sector, FFFFFFFF a free one.', 'Dosya ayırma tablosu: her sektör için zincirindeki sonraki sektör; FFFFFFFE zinciri bitirir, FFFFFFFD bir FAT sektörünü, FFFFFFFF boş bir sektörü işaretler.'));
  sectors(F.difatSectors, 'DIFAT', t('DIFAT sector', 'DIFAT sektörü'), (s) => t(`sector ${s}`, `sektör ${s}`));
  sectors(F.miniFatSectors, t('Mini FAT', 'Mini FAT'), t('Mini FAT sector', 'Mini FAT sektörü'), fatUsed, t('The same chains for 64-byte mini sectors inside the mini stream.', 'Mini akış içindeki 64 byte’lık mini sektörler için aynı zincirler.'));

  // Directory: 128-byte entries
  const TYPE: Record<number, string> = { 0: t('unused', 'kullanılmıyor'), 1: t('storage', 'depolama'), 2: t('stream', 'akış'), 5: t('root', 'kök') };
  const time = (x: bigint) => (x ? filetime(x) : t('not set', 'ayarlanmamış'));
  const sid = (v: number) => (v === FREE ? t('none', 'yok') : String(v));
  for (const s of F.dirSectors) used.add(s);
  for (const d of F.dirs) {
    const o = d.o;
    B.group(t('Directory', 'Dizin'));
    if (d.type === 0) {
      B.add(o, 128, 'hdr', t('Unused entry', 'Kullanılmayan kayıt'), '128 byte');
      continue;
    }
    const nl = r.u16(o + 64);
    B.add(o, 64, 'str', t(`Entry ${d.i} name`, `Kayıt ${d.i} adı`), msiName(d.name), d.i === 1 ? t('UTF-16 name; MSI table streams pack two characters per unit, shown decoded.', 'UTF-16 ad; MSI tablo akışları birim başına iki karakter paketler, çözülmüş gösterilir.') : '');
    B.add(o + 64, 2, 'len', t('Name length', 'Ad uzunluğu'), by(nl));
    B.add(o + 66, 1, 'hdr', t('Object type', 'Nesne türü'), `${d.type} · ${TYPE[d.type] ?? '?'}`);
    B.add(o + 67, 1, 'hdr', t('Colour', 'Renk'), b[o + 67] ? t('black', 'siyah') : t('red', 'kırmızı'), t('Node colour in the red-black tree of a storage’s children.', 'Bir depolamanın çocuklarından oluşan kırmızı-siyah ağaçtaki düğüm rengi.'));
    B.add(o + 68, 12, 'hdr', t('Left, right, child', 'Sol, sağ, çocuk'), `${sid(d.left)}, ${sid(d.right)}, ${sid(d.child)}`);
    const clsid = guid(b, o + 80);
    B.add(o + 80, 16, 'hdr', 'CLSID', /^0{8}-/.test(clsid) && /^[0-]+$/.test(clsid) ? t('zero', 'sıfır') : `{${clsid.toUpperCase()}}${CLSID_MSI.includes(clsid) ? ' · Windows Installer' : ''}`);
    B.add(o + 96, 4, 'hdr', t('State bits', 'Durum bitleri'), hx(r.u32(o + 96)));
    B.add(o + 100, 16, 'hdr', t('Created and modified', 'Oluşturma ve değişiklik'), r.big(o + 100) || r.big(o + 108) ? `${time(r.big(o + 100))}, ${time(r.big(o + 108))}` : t('not set', 'ayarlanmamış'), t('Two FILETIME values: 100 ns ticks since 1601-01-01 UTC.', 'İki FILETIME değeri: 1601-01-01 UTC’den bu yana 100 ns’lik adımlar.'));
    B.add(o + 116, 4, 'hdr', t('Start sector', 'Başlangıç sektörü'), d.type === 2 && d.size < F.cutoff ? t(`mini sector ${d.start}`, `mini sektör ${d.start}`) : sid(d.start));
    B.add(o + 120, 8, 'len', t('Stream size', 'Akış boyutu'), by(d.size));
  }

  // Streams; the root entry's stream is the mini stream container
  const named = (d: Dir) => F.paths.get(d.i) ?? msiName(d.name);
  const pool = F.dirs.find((d) => named(d) === '!_StringPool');
  const sdata = F.dirs.find((d) => named(d) === '!_StringData');
  let strs: Strings | undefined;
  // a damaged stream can stop the mapping below; the tour still runs to its last move
  try {
    const poolBytes = pool ? F.read(pool) : new Uint8Array();
    strs = pool && sdata ? strings(poolBytes, F.read(sdata)) : undefined;
    const str = (i: number) => strs?.at(i) ?? '?';
    const value = (d: Dir) => {
      const n = named(d);
      if (n === '[5]SummaryInformation') return summary(t, F.read(d)) || by(d.size);
      if (n === '!_StringData') return strs ? Array.from({ length: Math.min(strs.n, 11) }, (_, i) => JSON.stringify(str(i + 1))).join(', ') + (strs.n > 11 ? ' …' : '') : '';
      if (n === '!_StringPool') return strs ? t(`${strs.n} strings`, `${strs.n} dize`) + ' · ' + pageSay(t, strs.cp, strs.guess) : '';
      if (n === '!_Tables') {
        const x = stringRefs(poolBytes, F.read(d));
        return x.slice(0, MAX_NAMES).map(str).join(', ') + (x.length > MAX_NAMES ? ' …' : '');
      }
      if (n === '!Property') {
        // two string columns stored one after the other: Property ids, then Value ids
        const x = stringRefs(poolBytes, F.read(d));
        const rows = x.length >> 1;
        const id = (i: number) => str(x[i]!);
        return Array.from({ length: Math.min(rows, 20) }, (_, i) => `${id(i)} = ${id(rows + i)}`).join(', ');
      }
      return by(d.size);
    };
    const DESC: Record<string, string> = {
      '[5]SummaryInformation': t('Summary information property set: title, subject, author, template (platform and languages), package code, schema.', 'Özet bilgi özellik kümesi: başlık, konu, yazar, şablon (platform ve diller), paket kodu, şema.'),
      '!_StringPool': t('String pool: code page, then a length and reference count for every string the tables use.', 'Dize havuzu: kod sayfası, ardından tabloların kullandığı her dize için uzunluk ve başvuru sayısı.'),
      '!_StringData': t('The characters of all strings, back to back in pool order.', 'Tüm dizelerin karakterleri, havuz sırasıyla art arda.'),
      '!_Tables': t('The list of tables, as string pool indexes.', 'Tablo listesi; dize havuzu dizinleri olarak.'),
      '!_Columns': t('Column definitions of every table.', 'Her tablonun sütun tanımları.'),
    };
    const cov: [number, number][] = [];
    // some writers leave out the padding of the file's last sector; its bytes that are missing
    const lack = b.length % ss ? ss - (b.length % ss) : 0;
    const noPad = t(`The file ends ${size(t, lack)} before the end of its last sector. All bytes of the stream are here; only the padding is missing.`, `Dosya, son sektörünün bitişinden ${size(t, lack)} önce sona eriyor. Akışın bütün byte’ları burada; yalnızca dolgu eksik.`);
    for (const d of F.dirs) {
      if (d.type !== 2 || !d.size) continue;
      const n = named(d);
      const rs = F.runs(d);
      const big = d.size >= F.cutoff;
      const tail = rs[rs.length - 1];
      // a stream whose sector chain ends before its size: its bytes are past the end of the file
      const whole = rs.reduce((a, [, n]) => a + n, 0) >= d.size;
      if (!whole) B.short(b.length);
      const cutPad = whole && !!tail && Math.ceil((tail[0] + tail[1]) / ss) * ss > b.length;
      if (big) for (const s of F.streamChain(d.start)) used.add(s);
      B.group(t(`Stream ${n}`, `Akış ${n}`));
      rs.forEach(([o, len], i) => B.add(o, len, 'dat', i ? t('Stream data (continued)', 'Akış verisi (devam)') : n, i ? by(len) : value(d), [i ? '' : DESC[n] ?? (n.startsWith('!') ? t('An MSI table, stored column by column; string columns hold string pool indexes.', 'Sütun sütun saklanan bir MSI tablosu; dize sütunları dize havuzu dizinlerini tutar.') : ''), cutPad && i === rs.length - 1 ? noPad : ''].filter(Boolean).join(' ')));
      if (big && tail) {
        const end = Math.min(Math.ceil((tail[0] + tail[1]) / ss) * ss, b.length);
        if (end > tail[0] + tail[1]) B.add(tail[0] + tail[1], end - tail[0] - tail[1], 'dat', t('Sector padding', 'Sektör dolgusu'), by(end - tail[0] - tail[1]), t('The rest of the stream’s last sector.', 'Akışın son sektörünün kalanı.'));
      }
      if (!big) for (const [o, len] of rs) {
        const end = Math.min(Math.ceil((o + len) / F.mss) * F.mss, b.length);
        if (end > o + len) B.add(o + len, end - o - len, 'hdr', t('Mini sector padding', 'Mini sektör dolgusu'), by(end - o - len));
        cov.push([o, end]);
      }
    }
    const root = F.dirs[0];
    if (root?.type === 5) {
      B.group(t('Mini stream container', 'Mini akış kapsayıcısı'));
      // the root entry's stream holds the mini sectors; the parts no small stream uses are mapped here
      let top = 0;
      const taken = cov.sort((x, y) => x[0] - y[0]).filter(([, e]) => e > top && (top = e)); // a piece inside an earlier one adds nothing
      let first = true;
      let k = 0;
      // starts and ends both rise now, as do the sectors, so pieces that end before a sector are left behind for good
      for (const s of [...F.container].sort((x, y) => x - y)) {
        used.add(s);
        const a = F.at_(s);
        const z = Math.min(a + ss, b.length);
        let p = a;
        while (k < taken.length && taken[k]![1] <= a) k++;
        for (let j = k; j < taken.length && taken[j]![0] < z; j++) {
          const [o, e] = taken[j]!;
          if (e <= p) continue;
          if (o > p) B.add(p, o - p, 'dat', t('Unused mini sectors', 'Kullanılmayan mini sektörler'), by(o - p), first ? t('Mini sectors of the root entry’s stream that no small stream uses.', 'Kök kaydın akışında hiçbir küçük akışın kullanmadığı mini sektörler.') : '');
          first = false;
          p = Math.max(p, e);
        }
        if (p < z) B.add(p, z - p, 'dat', t('Unused mini sectors', 'Kullanılmayan mini sektörler'), by(z - p));
      }
    }
    // the last sector is not whole, and a stream is in it: a warning, unless a stream lost bytes above
    if (lack && used.has(Math.floor(b.length / ss) - 1)) B.short(b.length, true);
    // sectors of big streams are mapped above; the rest are free or unreferenced
    B.group(t('Other sectors', 'Diğer sektörler'));
    for (let s = 0; F.at_(s) < b.length; s++) {
      if (used.has(s)) continue;
      const o = F.at_(s);
      const next = s < (F.fatSectors.length * ss) / 4 ? F.fat(s) : FREE;
      B.add(o, Math.min(ss, b.length - o), 'dat', next === FREE ? t('Free sector', 'Boş sektör') : t('Sector', 'Sektör'), t(`sector ${s}`, `sektör ${s}`));
    }
  } finally {
    tour(b, B, F, pool?.type === 2 && F.paths.has(pool.i) ? pool : undefined, strs?.n ?? 0);
  }
}

/** The read-order tour: header, DIFAT, FAT, the directory chain, the root and its tree, then the string pool and the first big stream to their bytes. */
function tour(b: Uint8Array, B: Builder, F: ReturnType<typeof cfb>, pool: Dir | undefined, nStrings: number) {
  const { t } = B;
  const { r, ss, at_, valid } = F;
  const len = b.length;
  const shift = r.u16(30);
  const major = r.u16(26);
  const sec = (s: number) => `(${s} + 1) << ${shift} = ${hx(at_(s))}`;
  const name = (d: Dir) => F.paths.get(d.i) ?? msiName(d.name);
  const bo = r.u16(28);
  B.step(24, 6, t(`Read the versions and byte order: minor ${hx(r.u16(24))}, major ${major}, byte order ${hx(bo)}.`, `Sürümleri ve byte sırasını oku: alt sürüm ${hx(r.u16(24))}, ana sürüm ${major}, byte sırası ${hx(bo)}.`)
    + (bo === 0xfffe ? t(' FFFE means little-endian, as the format requires.', ' FFFE, biçimin gerektirdiği gibi little-endian demek.') : t(' The format requires FFFE (little-endian); this reading goes on as if it were.', ' Biçim FFFE (little-endian) ister; bu okuma öyleymiş gibi sürer.')));
  const ms = r.u16(32);
  B.step(30, 4, t(`Sector shift ${shift}: 1 << ${shift} = ${ss}-byte sectors, and sector n starts at (n + 1) << ${shift}, as the header takes the place of sector −1. `, `Sektör kaydırması ${shift}: 1 << ${shift} = ${ss} byte’lık sektörler; başlık −1. sektörün yerini tuttuğu için n. sektör (n + 1) << ${shift} konumunda başlar. `)
    + ((major === 3 && shift === 9) || (major === 4 && shift === 12) ? '' : t(`The format pairs shift 9 with version 3 and 12 with version 4, but this is version ${major}. `, `Biçim 9 kaydırmasını sürüm 3 ile, 12’yi sürüm 4 ile eşler, ama bu dosya sürüm ${major}. `))
    + (ms === 6 ? t('Mini sector shift 6: 1 << 6 = 64-byte mini sectors.', 'Mini sektör kaydırması 6: 1 << 6 = 64 byte’lık mini sektörler.') : t(`Mini sector shift ${ms}, but the format requires 6 (64-byte mini sectors).`, `Mini sektör kaydırması ${ms}, ama biçim 6 ister (64 byte’lık mini sektörler).`)));

  // DIFAT: the header's 109 slots, then DIFAT sectors
  const nFat = r.u32(44);
  const nDifat = r.u32(72);
  if (!nFat) B.step(44, 4, F.fatSectors.length
    ? t(`The header counts 0 FAT sectors, yet its DIFAT at 0x4C names ${F.fatSectors.length} sector${F.fatSectors.length === 1 ? '' : 's'} in the file; this reading uses ${F.fatSectors.length === 1 ? 'it' : 'them'} as the FAT.`, `Başlık 0 FAT sektörü sayıyor, ama 0x4C konumundaki DIFAT’ı dosyada ${F.fatSectors.length} sektör adlandırıyor; bu okuma ${F.fatSectors.length === 1 ? 'onu' : 'onları'} FAT olarak kullanır.`)
    : t('The header counts 0 FAT sectors: there is no FAT, so no chain can be followed past its first sector.', 'Başlık 0 FAT sektörü sayıyor: FAT yok, hiçbir zincir ilk sektöründen öteye izlenemez.'));
  else {
    B.step(44, 4, t(`The header counts ${nFat} FAT sector${nFat === 1 ? '' : 's'} and ${nDifat} DIFAT sector${nDifat === 1 ? '' : 's'}. `, `Başlık ${nFat} FAT sektörü ve ${nDifat} DIFAT sektörü sayıyor. `) + (nFat <= 109
      ? t('The header itself has 109 slots for FAT sector numbers, from 0x4C, so no DIFAT sector is needed.', 'Başlığın kendisinde 0x4C konumundan başlayan 109 FAT sektör numarası yeri var; DIFAT sektörüne gerek yok.')
      : t(`The header itself lists the first 109 from 0x4C; DIFAT sectors list the other ${nFat - 109}.`, `Başlık ilk 109 tanesini 0x4C konumundan başlayarak kendisi listeler; kalan ${nFat - 109} tanesini DIFAT sektörleri listeler.`)));
    const k = Math.min(nFat, 109);
    const raw = Array.from({ length: k }, (_, i) => r.u32(76 + 4 * i));
    const shown = raw.slice(0, 8).map((v) => (v < 0xfffffffa ? v : hx(v))).join(', ') + (k > 8 ? ' …' : '');
    const inFile = raw.filter(valid).length;
    B.step(76, 4 * k, (k === 1 ? t(`The DIFAT at 0x4C names the one FAT sector: ${shown}.`, `0x4C konumundaki DIFAT tek FAT sektörünü adlandırır: ${shown}.`) : t(`The DIFAT at 0x4C names the ${k} FAT sectors: ${shown}.`, `0x4C konumundaki DIFAT ${k} FAT sektörünü adlandırır: ${shown}.`))
      + (k === 1 && !inFile ? t(` That is not a sector inside the file, which ends at ${hx(len)}.`, ` Bu, ${hx(len)} konumunda biten dosyanın içindeki bir sektör değil.`) : inFile < k ? t(` Only ${inFile} of them name a sector inside the file, which ends at ${hx(len)}.`, ` Bunlardan yalnızca ${inFile} tanesi ${hx(len)} konumunda biten dosyanın içindeki bir sektörü adlandırır.`) : ''));
    const d0 = F.difatSectors[0];
    if (d0 !== undefined) B.step(at_(d0), ss, t(`The DIFAT goes on in sector ${d0}: ${sec(d0)}. Each DIFAT sector holds ${ss / 4 - 1} more FAT sector numbers and links to the next in its last 4 bytes; ${F.difatSectors.length} are read, for ${F.fatSectors.length} FAT sectors in all.`, `DIFAT, sektör ${d0} içinde sürer: ${sec(d0)}. Her DIFAT sektörü ${ss / 4 - 1} FAT sektör numarası daha tutar ve son 4 byte’ında sonrakine bağlanır; ${F.difatSectors.length} tanesi okunur, toplam ${F.fatSectors.length} FAT sektörü.`));
    else if (nDifat && nFat > 109) B.step(68, 8, t(`The first DIFAT sector, ${hx(r.u32(68))}, is not in the file: the FAT sectors past the first 109 cannot be found.`, `İlk DIFAT sektörü (${hx(r.u32(68))}) dosyada yok: ilk 109’dan sonraki FAT sektörleri bulunamaz.`));
  }
  const f0 = F.fatSectors[0];
  if (f0 !== undefined) {
    const k = F.fatSectors.length;
    B.step(at_(f0), ss, t(`Load the FAT, sector ${f0} at ${sec(f0)}. Each of its ${ss / 4} four-byte entries gives the next sector of a chain; ${k} FAT sector${k === 1 ? '' : 's'} cover${k === 1 ? 's' : ''} sectors 0 to ${(k * ss) / 4 - 1}.`, `FAT’ı yükle: sektör ${f0}, ${sec(f0)}. ${ss / 4} adet 4 byte’lık kaydın her biri bir zincirin sonraki sektörünü verir; ${k} FAT sektörü 0 ile ${(k * ss) / 4 - 1} arasındaki sektörleri kapsar.`)
      + (k < nFat ? t(` The header counts ${nFat}, but only ${k} are found in the file.`, ` Başlık ${nFat} sayıyor, ama dosyada yalnızca ${k} tanesi bulunuyor.`) : ''));
  }

  /** Steps onto the FAT entry of chain[i] and says where the chain goes from there. */
  const fatAt = (s: number) => {
    const f = F.fatSectors[Math.floor((s * 4) / ss)];
    return f === undefined ? -1 : at_(f) + ((s * 4) % ss);
  };
  const link = (chain: number[], i: number, extra = '') => {
    const s = chain[i]!;
    const o = fatAt(s);
    if (o < 0) return B.step(at_(s), ss, t(`No FAT sector covers sector ${s}, so a reader cannot tell where the chain goes next and ends it there.`, `Sektör ${s} için FAT kaydı yok; okuyucu zincirin nereye gittiğini bilemez ve onu orada bitirir.`) + extra);
    const v = r.u32(o);
    const head = t(`FAT entry ${s} at ${hx(o)} holds `, `${hx(o)} konumundaki ${s}. FAT kaydı `);
    B.step(o, 4, head + (i + 1 < chain.length ? t(`${v}: the chain goes on in sector ${v}, ${sec(v)}.`, `${v} tutar: zincir sektör ${v} ile sürer, ${sec(v)}.`)
      : v === EOC ? t('FFFFFFFE: the chain ends here.', 'FFFFFFFE tutar: zincir burada biter.')
      : chain.includes(v) ? t(`${v}, a sector already in the chain: it loops, so a reader stops after ${chain.length} sectors.`, `${v} tutar; bu sektör zincirde zaten var: zincir döngüye girer, okuyucu ${chain.length} sektörden sonra durur.`)
      : v < 0xfffffffa && !valid(v) ? t(`${v}, but that sector at ${hx(at_(v))} is not all in the file, which ends at ${hx(len)}.`, `${v} tutar, ama ${hx(at_(v))} konumundaki o sektör ${hx(len)} konumunda biten dosyaya sığmıyor.`)
      : v < 0xfffffffa ? t(`${v}; this walk stops after ${chain.length} sectors.`, `${v} tutar; bu okuma ${chain.length} sektörden sonra durur.`)
      : t(`${hx(v)}, which is not a next sector: the chain is broken here.`, `${hx(v)} tutar; bu bir sonraki sektör değil, zincir burada kopuk.`)) + extra);
  };

  const ds = r.u32(48);
  if (!F.dirSectors.length) return B.step(48, 4, ds >= 0xfffffffa
    ? t(`The first directory sector is ${hx(ds)}, not a sector number: there is no directory, so no stream can be found.`, `İlk dizin sektörü ${hx(ds)}; bu bir sektör numarası değil: dizin yok, hiçbir akış bulunamaz.`)
    : t(`The directory starts at sector ${ds}: ${sec(ds)}, but that sector is not all in the file, which ends at ${hx(len)}. There is no directory to read.`, `Dizin sektör ${ds} ile başlar: ${sec(ds)}; ama o sektör ${hx(len)} konumunda biten dosyaya sığmıyor. Okunacak dizin yok.`));
  B.step(48, 4, t(`The directory starts at sector ${ds}: ${sec(ds)}. Its 128-byte entries name every storage and stream.`, `Dizin sektör ${ds} ile başlar: ${sec(ds)}. 128 byte’lık kayıtları her depolamayı ve akışı adlandırır.`));
  const dn = F.dirSectors.length;
  const sum = t(` The directory is ${dn} sector${dn === 1 ? '' : 's'}: ${F.dirs.length} entries of 128 bytes.`, ` Dizin ${dn} sektör: 128 byte’lık ${F.dirs.length} kayıt.`);
  link(F.dirSectors, 0, dn === 1 ? sum : '');
  if (dn > 1) link(F.dirSectors, dn - 1, dn > 2 ? t(` After ${dn - 2} more link${dn === 3 ? '' : 's'}, this is the last sector.`, ` ${dn - 2} bağlantı daha izlendikten sonra bu son sektör.`) + sum : sum);

  const root = F.dirs[0]!;
  if (root.type !== 5) return B.step(root.o, 128, t(`Entry 0 at ${hx(root.o)} should be the root entry, type 5, but its type is ${root.type}: there is no root, so no stream can be found.`, `${hx(root.o)} konumundaki 0. kayıt tür 5 olan kök kayıt olmalı, ama türü ${root.type}: kök yok, hiçbir akış bulunamaz.`));
  const hasChild = root.child < F.dirs.length;
  B.step(root.o, 128, t(`Read entry 0 at ${hx(root.o)}, the root entry “${root.name}”, type 5. `, `${hx(root.o)} konumundaki 0. kaydı oku: “${root.name}” kök kaydı, tür 5. `)
    + (root.size ? t(`Its own stream, ${size(t, root.size)} from sector ${root.start < 0xfffffffa ? root.start : hx(root.start)}, is the mini stream that holds the small streams. `, `Kendi akışı (sektör ${root.start < 0xfffffffa ? root.start : hx(root.start)} ile başlayan ${size(t, root.size)}) küçük akışları tutan mini akıştır. `) : t('Its own stream, the mini stream for small streams, has size 0. ', 'Küçük akışları tutacak mini akış olan kendi akışının boyutu 0. '))
    + (hasChild ? t(`Its child is entry ${root.child}.`, `Çocuğu ${root.child}. kayıt.`) : root.child === FREE ? t('It has no child, so the package lists no streams.', 'Çocuğu yok; paket hiçbir akış listelemiyor.') : root.child < 0xfffffffa ? t(`Its child is entry ${root.child}, but the directory read here holds only ${F.dirs.length} entries: the streams cannot be found.`, `Çocuğu ${root.child}. kayıt, ama burada okunan dizinde yalnızca ${F.dirs.length} kayıt var: akışlar bulunamaz.`)
      : t(`Its child, ${hx(root.child)}, is not an entry number, so the package lists no streams.`, `Çocuğu ${hx(root.child)}; bu bir kayıt numarası değil, paket hiçbir akış listelemiyor.`)));
  if (!hasChild) return;
  const c = F.dirs[root.child]!;
  const all = [...F.paths.keys()].map((i) => F.dirs[i]!);
  const streams = all.filter((d) => d.type === 2);
  const storages = all.filter((d) => d.type === 1).length;
  const names = streams.slice(0, 6).map((d) => `“${name(d)}”`).join(', ') + (streams.length > 6 ? ' …' : '');
  B.step(c.o, 128, t(`Entry ${c.i} at ${hx(c.o)}, “${name(c)}”, is the top of the root’s red-black tree: left and right lead to its siblings, ordered by name length, then by upper-case name. Walking it, and any storage under it, finds ${streams.length} stream${streams.length === 1 ? '' : 's'} and ${storages} storage${storages === 1 ? '' : 's'}${names ? `: ${names}` : ''}.`, `${hx(c.o)} konumundaki ${c.i}. kayıt (“${name(c)}”) kökün kırmızı-siyah ağacının tepesi: sol ve sağ bağlantılar kardeşlerine gider; sıra önce ad uzunluğuna, sonra büyük harfli ada göre. Ağaç ve altındaki depolamalar gezilince ${streams.length} akış ve ${storages} depolama bulunur${names ? `: ${names}` : ''}.`));

  const big = streams.find((d) => d.size >= F.cutoff);
  const target = pool ?? streams.find((d) => d.size > 0);
  let said = false;
  if (target) follow(target);
  if (big && big !== target) follow(big);

  function follow(d: Dir) {
    const n = name(d);
    const open = d === pool
      ? t(`Find “${n}” in the tree: entry ${d.i}. Tables store their strings as indexes into this pool, so a reader needs it before any table.`, `Ağaçta “${n}” akışını bul: ${d.i}. kayıt. Tablolar dizelerini bu havuzdaki dizinler olarak saklar; okuyucu her tablodan önce ona gerek duyar.`)
      : t(`Follow entry ${d.i}, “${n}”.`, `${d.i}. kaydı (“${n}”) izle.`);
    const small = d.size < F.cutoff;
    const cut = t(`${F.cutoff.toLocaleString('en')}-byte cutoff`, `${F.cutoff.toLocaleString('tr')} byte’lık sınır`);
    const odd = F.cutoff === 4096 || said ? '' : t(' The format requires a cutoff of 4,096.', ' Biçim 4.096 byte’lık bir sınır ister.');
    said = true;
    B.step(d.o + 116, 12, open + (!d.size ? t(' Its size is 0: there is nothing to read.', ' Boyutu 0: okunacak bir şey yok.')
      : small ? t(` Start ${d.start}, size ${size(t, d.size)}: under the ${cut} at 0x38, so it lives in the mini stream, from mini sector ${d.start}.`, ` Başlangıç ${d.start}, boyut ${size(t, d.size)}: 0x38 konumundaki ${cut}ın altında, bu yüzden mini akışta durur; ilk mini sektörü ${d.start}.`) + odd
      : t(` Start ${d.start}, size ${size(t, d.size)}: at least the ${cut} at 0x38, so it lives in regular sectors chained by the FAT, from sector ${d.start}.`, ` Başlangıç ${d.start}, boyut ${size(t, d.size)}: 0x38 konumundaki ${cut}dan küçük değil, bu yüzden FAT ile zincirlenen normal sektörlerde durur; ilk sektörü ${d.start}.`) + odd));
    if (!d.size) return;
    if (small) return mini(d);
    const chain = F.streamChain(d.start);
    if (!chain.length) return B.step(d.o + 116, 4, t(`Sector ${d.start} is not all in the file, which ends at ${hx(len)}: the stream’s bytes are missing.`, `Sektör ${d.start}, ${hx(len)} konumunda biten dosyaya sığmıyor: akışın byte’ları eksik.`));
    const need = Math.ceil(d.size / ss);
    if (chain.length > 1 || need === 1) link(chain, 0);
    B.step(at_(chain[0]!), Math.min(ss, d.size), t(`Sector ${chain[0]} at ${sec(chain[0]!)} holds the first ${size(t, Math.min(ss, d.size))} of the stream.`, `${sec(chain[0]!)} konumundaki sektör ${chain[0]}, akışın ilk ${size(t, Math.min(ss, d.size))}’ını tutar.`));
    if (need < 2) return;
    if (chain.length < need) return link(chain, chain.length - 1, t(` The stream needs ${need} sectors of ${ss}, but its chain gives only ${chain.length}.`, ` Akış ${ss} byte’lık ${need} sektör gerektirir, ama zinciri yalnızca ${chain.length} tane veriyor.`));
    const last = chain[need - 1]!;
    const rest = d.size - (need - 1) * ss;
    B.step(at_(last), rest, t(`The stream takes ${need} sectors; the last, sector ${last} at ${sec(last)}, holds the final ${d.size} − ${need - 1} × ${ss} = ${size(t, rest)}.`, `Akış ${need} sektör kaplar; sonuncusu, ${sec(last)} konumundaki sektör ${last}, son ${d.size} − ${need - 1} × ${ss} = ${size(t, rest)}’ı tutar.`) + cutAt(at_(last), rest));
  }

  /** What the end of the file takes from a sector at `o` whose first `n` bytes belong to the stream. */
  function cutAt(o: number, n: number) {
    if (o + n > len) return t(` But the file ends at ${hx(len)}: ${size(t, o + n - len)} of them are missing.`, ` Ama dosya ${hx(len)} konumunda bitiyor: bunların ${size(t, o + n - len)} kadarı eksik.`);
    return o + ss > len ? t(` The file ends at ${hx(len)}, before the end of that sector; only its padding is missing.`, ` Dosya o sektörün bitişinden önce, ${hx(len)} konumunda sona eriyor; yalnızca dolgusu eksik.`) : '';
  }

  function mini(d: Dir) {
    const mss = F.mss;
    if (ms > shift) return B.step(32, 2, t(`Mini sectors of 1 << ${ms} bytes do not fit in a ${ss}-byte sector, so the mini stream cannot be read.`, `1 << ${ms} byte’lık mini sektörler ${ss} byte’lık bir sektöre sığmaz; mini akış okunamaz.`));
    const m = d.start;
    const need = Math.ceil(d.size / mss);
    const mf = F.miniFatSectors;
    const mo = mf[Math.floor((m * 4) / ss)];
    if (mo === undefined) B.step(60, 8, t(`The first mini FAT sector is ${hx(r.u32(60))}, but the mini FAT in the file has no entry ${m}: the mini sector chain cannot be followed.`, `İlk mini FAT sektörü ${hx(r.u32(60))}, ama dosyadaki mini FAT’ta ${m}. kayıt yok: mini sektör zinciri izlenemez.`));
    else {
      const o = at_(mo) + ((m * 4) % ss);
      const v = r.u32(o);
      B.step(o, 4, t(`The mini FAT starts at sector ${mf[0]}, ${sec(mf[0]!)}. Its entry ${m} at ${hx(o)} holds `, `Mini FAT sektör ${mf[0]} ile başlar, ${sec(mf[0]!)}. ${hx(o)} konumundaki ${m}. kayıt `)
        + (v === EOC ? (need === 1 ? t('FFFFFFFE: one mini sector holds the whole stream.', 'FFFFFFFE tutar: akışın tamamı tek mini sektörde.') : t(`FFFFFFFE, but the stream needs ${need} mini sectors of ${mss}: its chain is cut short.`, `FFFFFFFE tutar, ama akış ${mss} byte’lık ${need} mini sektör gerektirir: zinciri erken bitiyor.`))
        : v < 0xfffffffa && need === 1 ? t(`${v}, but one mini sector already holds the whole stream, so a reader stops here.`, `${v} tutar, ama akışın tamamı zaten tek mini sektörde; okuyucu burada durur.`)
        : v < 0xfffffffa ? t(`${v}: the stream goes on in mini sector ${v}, and needs ${need} of ${mss} bytes in all.`, `${v} tutar: akış mini sektör ${v} ile sürer; toplam ${mss} byte’lık ${need} mini sektör gerektirir.`)
        : t(`${hx(v)}, which is not a next mini sector: the chain is broken.`, `${hx(v)} tutar; bu bir sonraki mini sektör değil, zincir kopuk.`)));
    }
    const cont = F.container;
    if (!cont.length) return B.step(root.o + 116, 4, root.start >= 0xfffffffa ? t(`The root’s stream starts at ${hx(root.start)}, not a sector: there is no mini stream, so small streams cannot be read.`, `Kökün akışı ${hx(root.start)} ile başlar; bu bir sektör değil: mini akış yok, küçük akışlar okunamaz.`) : t(`The root’s stream starts at sector ${root.start}, which is not all in the file: there is no mini stream, so small streams cannot be read.`, `Kökün akışı sektör ${root.start} ile başlar, ama o sektör dosyaya sığmıyor: mini akış yok, küçük akışlar okunamaz.`));
    B.step(at_(cont[0]!), ss, t(`The mini stream is the root’s stream: sector ${cont[0]} at ${sec(cont[0]!)}, ${cont.length} sector${cont.length === 1 ? '' : 's'} in its FAT chain, cut into ${mss}-byte mini sectors.`, `Mini akış kökün akışıdır: ${sec(cont[0]!)} konumundaki sektör ${cont[0]}; FAT zincirinde ${cont.length} sektör, ${mss} byte’lık mini sektörlere bölünür.`));
    const pos = m * mss;
    const k = Math.floor(pos / ss);
    const s = cont[k];
    if (s === undefined) return B.step(root.o + 120, 8, t(`Mini sector ${m} is ${m} × ${mss} = ${pos} bytes into the mini stream, past the ${cont.length * ss} bytes its chain holds: the stream’s bytes are missing.`, `Mini sektör ${m}, mini akışın başından ${m} × ${mss} = ${pos} byte ötede; zincirin tuttuğu ${cont.length * ss} byte’ın dışında: akışın byte’ları eksik.`));
    const o = at_(s) + (pos % ss);
    const n = Math.min(mss, d.size);
    if (o >= len) return B.step(d.o + 116, 12, t(`Mini sector ${m} is ${m} × ${mss} = ${pos} bytes into the mini stream, which puts it at ${hx(o)}, but the file ends at ${hx(len)}: the stream’s bytes are missing.`, `Mini sektör ${m}, mini akışın başından ${m} × ${mss} = ${pos} byte ötede, yani ${hx(o)} konumunda; ama dosya ${hx(len)} konumunda bitiyor: akışın byte’ları eksik.`));
    B.step(o, n, t(`Mini sector ${m} is ${m} × ${mss} = ${pos} bytes into the mini stream: in ${k ? `sector ${s}, number ${k + 1} in its chain` : `its first sector, ${s}`}, at ${hx(at_(s))} + ${hx(pos % ss)} = ${hx(o)}. Read ${size(t, n)}${need > 1 ? ` of ${size(t, d.size)}` : ''}.`, `Mini sektör ${m}, mini akışın başından ${m} × ${mss} = ${pos} byte ötede: ${k ? `zincirinin ${k + 1}. sektörü olan sektör ${s}` : `ilk sektörü olan sektör ${s}`} içinde, ${hx(at_(s))} + ${hx(pos % ss)} = ${hx(o)} konumunda. ${need > 1 ? `${size(t, d.size)} içinden ` : ''}${size(t, n)} oku.`)
      + (o + n > len ? t(` But the file ends at ${hx(len)}: ${size(t, o + n - len)} of them are missing.`, ` Ama dosya ${hx(len)} konumunda bitiyor: bunların ${size(t, o + n - len)} kadarı eksik.`) : '')
      + (d === pool && nStrings > 0 ? t(` The pool starts with a code page, then a length and reference count for each of its ${nStrings} strings.`, ` Havuz bir kod sayfasıyla başlar, ardından ${nStrings} dizesinin her biri için uzunluk ve başvuru sayısı gelir.`) : ''));
  }
}

/** Streams and storages as a file tree. */
export function msiEntries(b: Uint8Array): ArchiveEntry[] {
  try {
    const F = cfb(b);
    const out: ArchiveEntry[] = [];
    for (const [i, path] of F.paths) {
      const d = F.dirs[i]!;
      if (out.length >= ENTRIES_MAX) break;
      if (d.type === 1) out.push({ path, size: -1, o: d.o, dir: true });
      if (d.type !== 2) continue;
      // runs() throws on mini sectors of no size, and stops where the chain or the file ends
      let runs: [number, number][] = [];
      try {
        runs = F.runs(d);
      } catch {}
      const whole = runs.reduce((n, r) => n + r[1], 0) === d.size;
      out.push({ path, size: d.size, o: d.o, dir: false, ...(whole ? held(b, 'stored', runs, d.size) : { no: 'cut' }) });
    }
    return out;
  } catch {
    return [];
  }
}
