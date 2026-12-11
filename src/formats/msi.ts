import { at, by, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/archive';
import { ENTRIES_MAX } from '../core/archive';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

// Windows Installer packages are Compound File Binary (CFB) files: a little FAT file system of
// sectors, with a directory of storages and streams. MSI tables live in streams whose names are
// packed two characters per UTF-16 unit.

const SIG = '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1';
const FREE = 0xffffffff;
const EOC = 0xfffffffe;
const MAX_CHAIN = 1 << 20;
const MAX_ENTRIES = 50_000;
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
  const chain = (start: number) => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let s = start; valid(s) && !seen.has(s) && out.length < MAX_CHAIN; s = fat(s)) {
      seen.add(s);
      out.push(s);
    }
    return out;
  };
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
  const container = dirs[0]?.type === 5 ? chain(dirs[0].start) : [];
  /** File offsets of a stream's bytes as [offset, length] runs, from the FAT or the mini FAT. */
  const runs = (d: Dir): [number, number][] => {
    const out: [number, number][] = [];
    let left = d.size;
    const push = (o: number, n: number) => {
      const last = out[out.length - 1];
      if (last && last[0] + last[1] === o) last[1] += n;
      else out.push([o, n]);
    };
    if (d.type === 5 || d.size >= cutoff) {
      for (const s of chain(d.start)) {
        if (left <= 0) break;
        push(at_(s), Math.min(ss, left));
        left -= ss;
      }
    } else {
      const seen = new Set<number>();
      for (let m = d.start; m < 0xfffffffa && !seen.has(m) && left > 0 && seen.size < MAX_CHAIN; m = miniFat(m)) {
        seen.add(m);
        const s = container[Math.floor((m * mss) / ss)];
        if (s === undefined) break;
        push(at_(s) + ((m * mss) % ss), Math.min(mss, left));
        left -= mss;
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
  return { r, ss, mss, cutoff, at_, valid, fat, chain, fatSectors, difatSectors, dirSectors, miniFatSectors, container, dirs, runs, read, paths };
}

export const msiMatch = (b: Uint8Array) => {
  if (b.length < 1024 || !at(b, 0, SIG)) return false;
  const shift = b[30]! | (b[31]! << 8);
  if (shift !== 9 && shift !== 12) return false;
  const o = ((b[48]! | (b[49]! << 8) | (b[50]! << 16) | (b[51]! << 24)) + 1) << shift;
  return o + 128 <= b.length && b[o + 66] === 5 && CLSID_MSI.includes(guid(b, o + 80));
};

/** SummaryInformation property set: the properties as "name: value". */
function summary(s: Uint8Array) {
  const r = reader(s, true);
  if (s.length < 48 || r.u16(0) !== 0xfffe) return '';
  const so = r.u32(44);
  const n = Math.min(r.u32(so + 4), 64);
  const NAMES: Record<number, string> = { 2: 'Title', 3: 'Subject', 4: 'Author', 5: 'Keywords', 6: 'Comments', 7: 'Template', 8: 'Last saved by', 9: 'Revision (package code)', 12: 'Created', 13: 'Saved', 14: 'Schema', 15: 'Source flags', 18: 'Application', 19: 'Security' };
  const out: string[] = [];
  for (let i = 0; i < n && so + 8 + 8 * i + 8 <= s.length; i++) {
    const id = r.u32(so + 8 + 8 * i);
    const p = so + r.u32(so + 12 + 8 * i);
    if (!NAMES[id] || p + 8 > s.length) continue;
    const vt = r.u16(p);
    const v = vt === 30 ? new TextDecoder('latin1').decode(s.subarray(p + 8, p + 8 + Math.max(0, Math.min(r.u32(p + 4), s.length - p - 8) - 1))) : vt === 3 ? String(r.u32(p + 4) | 0) : vt === 2 ? String(r.u16(p + 4)) : vt === 64 ? 'FILETIME' : '';
    if (v) out.push(`${NAMES[id]}: ${v}`);
  }
  return out.join(' · ');
}

/** _StringPool (code page, then length and reference count per string) with _StringData: the strings in order. */
function strings(pool: Uint8Array, data: Uint8Array) {
  const r = reader(pool, true);
  const out: string[] = ['']; // string 0 is the null string
  const dec = new TextDecoder();
  let p = 0;
  for (let o = 4; o + 4 <= pool.length && out.length < 10_000; o += 4) {
    let len = r.u16(o);
    if (len === 0 && r.u16(o + 2) && o + 8 <= pool.length) {
      // a zero length with a reference count means the next entry holds a 32-bit length
      len = r.u32(o + 4);
      o += 4;
    }
    out.push(dec.decode(data.subarray(p, p + len)));
    p += len;
  }
  return out;
}

export function msi(b: Uint8Array, B: Builder) {
  const { t } = B;
  B.group(t('Header', 'Başlık'));
  if (b.length < 8) return;
  B.add(0, 8, 'sig', t('Signature', 'İmza'), 'D0 CF 11 E0 A1 B1 1A E1', t('Compound File Binary signature, read as "DOCFILE".', '"DOCFILE" diye okunan Compound File Binary imzası.'));
  let F: ReturnType<typeof cfb>;
  try {
    F = cfb(b);
  } catch {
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
    B.add(o + 100, 16, 'hdr', t('Created and modified', 'Oluşturma ve değişiklik'), r.big(o + 100) || r.big(o + 108) ? 'FILETIME' : t('not set', 'ayarlanmamış'));
    B.add(o + 116, 4, 'hdr', t('Start sector', 'Başlangıç sektörü'), d.type === 2 && d.size < F.cutoff ? t(`mini sector ${d.start}`, `mini sektör ${d.start}`) : sid(d.start));
    B.add(o + 120, 8, 'len', t('Stream size', 'Akış boyutu'), by(d.size));
  }

  // Streams; the root entry's stream is the mini stream container
  const named = (d: Dir) => F.paths.get(d.i) ?? msiName(d.name);
  const pool = F.dirs.find((d) => named(d) === '!_StringPool');
  const sdata = F.dirs.find((d) => named(d) === '!_StringData');
  const strs = pool && sdata ? strings(F.read(pool), F.read(sdata)) : [];
  const value = (d: Dir) => {
    const n = named(d);
    if (n === '[5]SummaryInformation') return summary(F.read(d)) || by(d.size);
    if (n === '!_StringData') return strs.slice(1, 12).map((s) => JSON.stringify(s)).join(', ') + (strs.length > 12 ? ' …' : '');
    if (n === '!_StringPool') return t(`${strs.length - 1} strings`, `${strs.length - 1} dize`);
    if (n === '!_Tables') {
      const x = F.read(d);
      return Array.from({ length: x.length >> 1 }, (_, i) => strs[x[2 * i]! | (x[2 * i + 1]! << 8)] ?? '?').join(', ');
    }
    if (n === '!Property') {
      // two string columns stored one after the other: Property ids, then Value ids
      const x = F.read(d);
      const rows = x.length >> 2;
      const id = (i: number) => strs[x[2 * i]! | (x[2 * i + 1]! << 8)] ?? '?';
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
  for (const d of F.dirs) {
    if (d.type !== 2 || !d.size) continue;
    const n = named(d);
    const rs = F.runs(d);
    // a stream whose sector chain ends before its size: its sectors are past the end of the file
    if (rs.reduce((a, [, n]) => a + n, 0) < d.size) B.short(b.length);
    if (d.size >= F.cutoff) for (const s of F.chain(d.start)) used.add(s);
    B.group(t(`Stream ${n}`, `Akış ${n}`));
    rs.forEach(([o, len], i) => B.add(o, len, 'dat', i ? t('Stream data (continued)', 'Akış verisi (devam)') : n, i ? by(len) : value(d), i ? '' : DESC[n] ?? (n.startsWith('!') ? t('An MSI table, stored column by column; string columns hold string pool indexes.', 'Sütun sütun saklanan bir MSI tablosu; dize sütunları dize havuzu dizinlerini tutar.') : '')));
    const tail = rs[rs.length - 1];
    if (d.size >= F.cutoff && tail) {
      const end = Math.min(Math.ceil((tail[0] + tail[1]) / ss) * ss, b.length);
      if (end > tail[0] + tail[1]) B.add(tail[0] + tail[1], end - tail[0] - tail[1], 'dat', t('Sector padding', 'Sektör dolgusu'), by(end - tail[0] - tail[1]), t('The rest of the stream’s last sector.', 'Akışın son sektörünün kalanı.'));
    }
    if (d.size < F.cutoff) for (const [o, len] of rs) {
      const end = Math.ceil((o + len) / F.mss) * F.mss;
      if (end > o + len) B.add(o + len, end - o - len, 'hdr', t('Mini sector padding', 'Mini sektör dolgusu'), by(end - o - len));
      cov.push([o, end]);
    }
  }
  const root = F.dirs[0];
  if (root?.type === 5) {
    B.group(t('Mini stream container', 'Mini akış kapsayıcısı'));
    // the root entry's stream holds the mini sectors; the parts no small stream uses are mapped here
    cov.sort((x, y) => x[0] - y[0]);
    let first = true;
    for (const s of F.container) {
      used.add(s);
      const a = F.at_(s);
      let p = a;
      for (const [o, e] of cov) {
        if (e <= p || o >= a + ss) continue;
        if (o > p) B.add(p, o - p, 'dat', t('Unused mini sectors', 'Kullanılmayan mini sektörler'), by(o - p), first ? t('Mini sectors of the root entry’s stream that no small stream uses.', 'Kök kaydın akışında hiçbir küçük akışın kullanmadığı mini sektörler.') : '');
        first = false;
        p = Math.max(p, e);
      }
      if (p < a + ss) B.add(p, a + ss - p, 'dat', t('Unused mini sectors', 'Kullanılmayan mini sektörler'), by(a + ss - p));
    }
  }
  // sectors of big streams are mapped above; the rest are free or unreferenced
  B.group(t('Other sectors', 'Diğer sektörler'));
  for (let s = 0; F.at_(s) < b.length; s++) {
    if (used.has(s)) continue;
    const o = F.at_(s);
    const next = s < (F.fatSectors.length * ss) / 4 ? F.fat(s) : FREE;
    B.add(o, Math.min(ss, b.length - o), 'dat', next === FREE ? t('Free sector', 'Boş sektör') : t('Sector', 'Sektör'), t(`sector ${s}`, `sektör ${s}`));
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
      if (d.type === 1 || d.type === 2) out.push({ path, size: d.type === 2 ? d.size : -1, o: d.o, dir: d.type === 1 });
    }
    return out;
  } catch {
    return [];
  }
}
