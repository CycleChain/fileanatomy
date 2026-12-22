import { at, by, hx, reader } from '../core/bytes';
import type { ArchiveEntry, Runs } from '../core/listing';
import { ENTRIES_MAX, held } from '../core/listing';
import type { T } from '../core/i18n';
import type { Bit, Builder } from '../core/model';
import { size } from '../core/model';

const S = 2048;
const MAX_VD = 64;
const MAX_RECORDS = 50_000;
const MAX_DEPTH = 32;
/** Descriptor sets after the first, one per later session of the disc. */
const MAX_SETS = 16;

export const isoMatch = (b: Uint8Array) => at(b, 16 * S + 1, 'CD001');

const VD = (t: T): Record<number, string> => ({
  0: t('Boot record', 'Önyükleme kaydı'), 1: t('Primary volume descriptor', 'Birincil birim tanımlayıcısı'),
  2: t('Supplementary volume descriptor', 'Ek birim tanımlayıcısı'), 3: t('Volume partition descriptor', 'Birim bölümü tanımlayıcısı'),
  255: t('Volume descriptor set terminator', 'Birim tanımlayıcı kümesi sonlandırıcı'),
});
const SUSP: Record<string, string> = {
  SP: 'SUSP indicator', CE: 'Continuation area', ER: 'Extensions reference', ST: 'SUSP terminator', PD: 'Padding',
  RR: 'Rock Ridge flags', PX: 'POSIX attributes', PN: 'Device number', SL: 'Symbolic link', NM: 'Alternate name',
  CL: 'Child link', PL: 'Parent link', RE: 'Relocated directory', TF: 'Timestamps', SF: 'Sparse file', AA: 'Apple extension',
};

/** Volume recognition sectors (ECMA-167 part 2): they announce UDF next to or in place of ISO 9660. */
const VRS = ['BEA01', 'BOOT2', 'NSR02', 'NSR03', 'TEA01'];
const vrs = (b: Uint8Array, o: number) => (b[o] === 0 && b[o + 6] === 1 ? VRS.find((x) => at(b, o + 1, x)) : undefined);

/** UDF structures by the number in their descriptor tag (ECMA-167 parts 3 and 4). */
const UDF = (t: T): Record<number, string> => ({
  1: t('Primary volume descriptor', 'Birincil birim tanımlayıcısı'), 2: t('Anchor volume descriptor pointer', 'Çapa birim tanımlayıcı işaretçisi'),
  3: t('Volume descriptor pointer', 'Birim tanımlayıcı işaretçisi'), 4: t('Implementation use volume descriptor', 'Uygulama kullanımı birim tanımlayıcısı'),
  5: t('Partition descriptor', 'Bölüm tanımlayıcısı'), 6: t('Logical volume descriptor', 'Mantıksal birim tanımlayıcısı'),
  7: t('Unallocated space descriptor', 'Ayrılmamış alan tanımlayıcısı'), 8: t('Terminating descriptor', 'Sonlandırıcı tanımlayıcı'),
  9: t('Logical volume integrity descriptor', 'Mantıksal birim bütünlük tanımlayıcısı'), 256: t('File set descriptor', 'Dosya kümesi tanımlayıcısı'),
  257: t('File identifier descriptors', 'Dosya kimlik tanımlayıcıları'), 258: t('Allocation extent descriptor', 'Ayırma kapsamı tanımlayıcısı'),
  259: t('Indirect entry', 'Dolaylı kayıt'), 260: t('Terminal entry', 'Uç kayıt'), 261: t('File entry', 'Dosya kaydı'),
  262: t('Extended attribute header', 'Genişletilmiş öznitelik başlığı'), 263: t('Unallocated space entry', 'Ayrılmamış alan kaydı'),
  264: t('Space bitmap descriptor', 'Alan bit eşlemi tanımlayıcısı'), 265: t('Partition integrity entry', 'Bölüm bütünlük kaydı'), 266: t('Extended file entry', 'Genişletilmiş dosya kaydı'),
});

/** Bytes of the UDF file identifier descriptor at o: 38, its implementation use and its name, padded to 4. */
const fidSize = (b: Uint8Array, o: number) => (38 + b[o + 19]! + reader(b, true).u16(o + 36) + 3) & ~3;

/** The number in the UDF descriptor tag at o, or 0 when its checksum or its CRC does not match. */
function udfTag(b: Uint8Array, o: number) {
  if (o + 16 > b.length) return 0;
  const r = reader(b, true);
  const id = r.u16(o);
  let sum = 0;
  for (let i = 0; i < 16; i++) if (i !== 4) sum += b[o + i]!;
  const n = r.u16(o + 10);
  // a file identifier descriptor covers itself only; without that limit the CRCs of a long directory overlap
  const max = id === 257 && o + 38 <= b.length ? fidSize(b, o) : S;
  if (!((id >= 1 && id <= 9) || (id >= 256 && id <= 266)) || (sum & 255) !== b[o + 4] || n > max - 16 || o + 16 + n > b.length) return 0;
  let crc = 0; // CRC-16 with the polynomial 0x1021
  for (let i = o + 16; i < o + 16 + n; i++) {
    let x = (crc >> 8) ^ b[i]!;
    x ^= x >> 4;
    crc = ((crc << 8) ^ (x << 12) ^ (x << 5) ^ x) & 0xffff;
  }
  return crc === r.u16(o + 8) ? id : 0;
}

/** The end of the text a mastering program leaves in the sector at o, or 0: printable characters, then zeros to the end of the sector. Some versions of mkisofs put a value in the last two bytes, after “MKI ”. */
function note(b: Uint8Array, o: number) {
  if (o + S > b.length) return 0;
  let z = o;
  while (z < o + S && ((b[z]! >= 32 && b[z]! < 127) || b[z] === 10)) z++;
  if (z - o < 4) return 0;
  for (let p = z; p < o + S - (at(b, o, 'MKI ') ? 2 : 0); p++) if (b[p]) return 0;
  return z;
}

const PLAT: Record<number, string> = { 0: '80x86', 1: 'PowerPC', 2: 'Mac', 0xef: 'EFI' };
const MEDIA: [string, string, number][] = [['no emulation', 'öykünmesiz', 0], ['1.2 MB floppy', '1.2 MB disket', 1_228_800], ['1.44 MB floppy', '1.44 MB disket', 1_474_560], ['2.88 MB floppy', '2.88 MB disket', 2_949_120], ['hard disk', 'sabit disk', 0]];

/** An entry of an El Torito boot catalog: 'default' and 'entry' name a boot image, of n bytes at img. */
interface Boot { o: number; kind: 'check' | 'default' | 'header' | 'entry' | 'more'; platform: number; img: number; n: number }

/** The entries of the boot catalog at c, or none when its validation entry is wrong. A catalog longer than one sector is read up to the end of that sector. */
function bootCatalog(b: Uint8Array, c: number): Boot[] {
  if (c + 64 > b.length) return [];
  const r = reader(b, true);
  let sum = 0;
  for (let i = 0; i < 32; i += 2) sum = (sum + r.u16(c + i)) & 0xffff;
  if (b[c] !== 1 || b[c + 30] !== 0x55 || b[c + 31] !== 0xaa || sum) return [];
  const boot = (o: number, kind: Boot['kind'], platform: number): Boot => {
    const img = r.u32(o + 8) * S;
    const media = b[o + 1]! & 15;
    let n = MEDIA[media]?.[2] || r.u16(o + 6) * 512;
    // a hard disk image is as long as its partition table says; the count covers only what is loaded
    if (media === 4 && img + 512 <= b.length && b[img + 510] === 0x55 && b[img + 511] === 0xaa) for (let q = img + 446; q < img + 510; q += 16) if (b[q + 4]) n = Math.max(n, (r.u32(q + 8) + r.u32(q + 12)) * 512);
    return { o, kind, platform, img, n };
  };
  const out: Boot[] = [{ o: c, kind: 'check', platform: b[c + 1]!, img: 0, n: 0 }, boot(c + 32, 'default', b[c + 1]!)];
  const z = Math.min(c + S, b.length) - 31;
  let left = 0;
  let platform = 0;
  let last = false;
  for (let o = c + 64; o < z; o += 32) {
    const id = b[o]!;
    if (left && id === 0x44) out.push({ o, kind: 'more', platform: 0, img: 0, n: 0 });
    else if (left) {
      out.push(boot(o, 'entry', platform));
      left--;
    } else if (!last && (id === 0x90 || id === 0x91)) {
      platform = b[o + 1]!;
      out.push({ o, kind: 'header', platform, img: 0, n: 0 });
      left = r.u16(o + 2);
      last = id === 0x91;
    } else if (id !== 0x44) break;
    else out.push({ o, kind: 'more', platform: 0, img: 0, n: 0 });
  }
  return out;
}

/** 7-byte directory record time: years since 1900, month, day, hour, minute, second, GMT offset in 15-minute units. */
const time7 = (b: Uint8Array, o: number) => {
  const tz = ((b[o + 6]! << 24) >> 24) * 15;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${1900 + b[o]!}-${p(b[o + 1]!)}-${p(b[o + 2]!)} ${p(b[o + 3]!)}:${p(b[o + 4]!)}:${p(b[o + 5]!)} ${tz < 0 ? '-' : '+'}${p(Math.floor(Math.abs(tz) / 60))}${p(Math.abs(tz) % 60)}`;
};
/** 17-byte volume descriptor time: "YYYYMMDDHHMMSScc" in ASCII and a GMT offset byte; all zeros means not set. */
const time17 = (b: Uint8Array, o: number, t: T) => {
  const s = String.fromCharCode(...b.subarray(o, o + 16));
  if (!/^\d{16}$/.test(s) || /^0+$/.test(s)) return t('not set', 'ayarlanmamış');
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`;
};
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n)).replace(/[\0 ]+$/, '');
const ucs2 = (b: Uint8Array, o: number, n: number) => {
  let s = '';
  for (let i = 0; i + 1 < n; i += 2) s += String.fromCharCode((b[o + i]! << 8) | b[o + i + 1]!);
  return s.replace(/[\0 ]+$/, '');
};

interface Volume {
  joliet: boolean;
  root: number;
  rootLen: number;
  /** Volume space size in sectors. */
  space: number;
}

/** Volume descriptors from sector `from` up to the terminator. */
function volumes(b: Uint8Array, from = 16) {
  const r = reader(b, true);
  const out: Volume[] = [];
  let end = from;
  let term = false;
  for (let s = from; s < from + MAX_VD && (s + 1) * S <= b.length && at(b, s * S + 1, 'CD001'); s++) {
    end = s + 1;
    const o = s * S;
    const type = b[o]!;
    if (type === 1 || type === 2) {
      const esc = ascii(b, o + 88, 32);
      out.push({ joliet: type === 2 && /^%\/[@CE]/.test(esc), root: r.u32(o + 156 + 2), rootLen: r.u32(o + 156 + 10), space: r.u32(o + 80) });
    }
    if ((term = type === 255)) break;
  }
  return { vols: out, end, term };
}

/** The directories that were read, by their first sector, and how many records may still be read. */
const walked = (left = MAX_RECORDS) => ({ seen: new Set<number>(), left });

/** Walks one directory tree; visit gets each record with its path, and may map it. Trees walked with one `done` read a directory once and share its limit. */
function walkTree(b: Uint8Array, v: Volume, visit: (o: number, path: string, dir: boolean, extent: number, len: number) => void, onDir?: (o: number, z: number, path: string) => void, done = walked()) {
  const r = reader(b, true);
  const { seen } = done;
  const dir = (extent: number, len: number, path: string, depth: number) => {
    const o = extent * S;
    if (depth > MAX_DEPTH || seen.has(extent) || o >= b.length || !len) return;
    seen.add(extent);
    const z = Math.min(o + len, b.length);
    onDir?.(o, z, path);
    const kids: [number, number, string][] = [];
    for (let p = o; p < z && done.left > 0; ) {
      const n = b[p]!;
      if (n === 0) {
        p = (Math.floor(p / S) + 1) * S; // records never cross a sector; zeros pad to its end
        continue;
      }
      if (n < 34 || p + n > z) break;
      done.left--;
      const nl = b[p + 32]!;
      const id = b.subarray(p + 33, p + 33 + nl);
      const isDir = (b[p + 25]! & 2) !== 0;
      const self = nl === 1 && id[0]! <= 1; // . and ..
      let name = v.joliet ? ucs2(b, p + 33, nl).replace(/;\d+$/, '') : ascii(b, p + 33, nl).replace(/;\d+$/, '').replace(/\.$/, '');
      const nm = rrName(b, p, n, nl);
      if (nm) name = nm;
      const full = self ? path : path ? path + '/' + name : name;
      visit(p, full, isDir, r.u32(p + 2), r.u32(p + 10));
      if (isDir && !self) kids.push([r.u32(p + 2), r.u32(p + 10), full]);
      p += n;
    }
    for (const [e, l, pth] of kids) dir(e, l, pth, depth + 1);
  };
  dir(v.root, v.rootLen, '', 0);
}

/** Continuation areas followed from one record; a real chain has one or two. */
const MAX_CE = 8;

/** The system use areas of a record as [start, end]: the one in it, from q to z, then those its CE entries point to (block, offset and length). An area ends with its sector at the latest, as Linux reads it; without that, every record could point at the whole file. */
function suspAreas(b: Uint8Array, q: number, z: number) {
  const r = reader(b, true);
  const out: [number, number][] = [[q, z]];
  for (let i = 0; i < out.length && out.length <= MAX_CE; i++) {
    let [p, e] = out[i]!;
    while (p + 4 <= e) {
      const len = b[p + 2]!;
      if (len < 4 || p + len > e) break;
      if (b[p] === 0x43 && b[p + 1] === 0x45 && len >= 28) {
        const o = r.u32(p + 4) * S + r.u32(p + 12);
        const n = r.u32(p + 20);
        if (n && o >= 16 * S && o < b.length && !out.some((x) => x[0] === o)) out.push([o, Math.min(o + n, (Math.floor(o / S) + 1) * S, b.length)]);
      }
      p += len;
    }
  }
  return out;
}

/** Where the system use area of the record at p starts: after the name and its padding byte. */
const suspStart = (p: number, nl: number) => p + 33 + nl + (nl % 2 === 0 ? 1 : 0);

/** Rock Ridge NM entries of a record, joined, if any. */
function rrName(b: Uint8Array, p: number, n: number, nl: number) {
  let name = '';
  for (let [q, z] of suspAreas(b, suspStart(p, nl), p + n)) while (q + 4 <= z) {
    const len = b[q + 2]!;
    if (len < 4 || q + len > z) break;
    if (b[q] === 0x4e && b[q + 1] === 0x4d && !(b[q + 4]! & 6)) name += ascii(b, q + 5, len - 5);
    q += len;
  }
  return name;
}

export function iso(b: Uint8Array, B0: Builder) {
  const { t } = B0;
  let top = 0; // end of the last mapped byte
  const used: [number, number][] = []; // mapped byte ranges, as [start, end]
  const B: Builder = {
    ...B0,
    add: (o, n, ...x) => {
      top = Math.max(top, o + n);
      const u = used.at(-1);
      if (u && u[1] === o) u[1] = o + n;
      else if (n > 0) used.push([o, o + n]);
      return B0.add(o, n, ...x);
    },
  };
  /** Runs of whole sectors that nothing maps so far, as [first, end). */
  const holes = () => {
    const out: [number, number][] = [];
    let s = 0;
    for (const [o, z] of used.sort((x, y) => x[0] - y[0])) {
      if (Math.floor(o / S) > s) out.push([s, Math.floor(o / S)]);
      s = Math.max(s, Math.ceil(z / S));
    }
    if (Math.floor(b.length / S) > s) out.push([s, Math.floor(b.length / S)]);
    return out;
  };
  const r = reader(b, true);
  const be = reader(b, false);
  const D = VD(t);
  B.group(t('System area', 'Sistem alanı'));
  const sys = Math.min(16 * S, b.length);
  const mbr = b.length >= 512 && b[510] === 0x55 && b[511] === 0xaa;
  const empty = b.subarray(0, sys).every((x) => !x);
  B.add(0, sys, 'dat', t('System area', 'Sistem alanı'), empty ? t('zeros', 'sıfırlar') : mbr ? t('MBR boot code (hybrid ISO)', 'MBR önyükleme kodu (hibrit ISO)') : by(sys), t('Sectors 0 to 15, 32 KiB the ISO 9660 standard leaves to the system: zeros, or an MBR and partition table on hybrid images that also boot from USB.', '0-15. sektörler; ISO 9660 standardının sisteme bıraktığı 32 KiB: sıfırlar ya da USB’den de önyüklenen hibrit kalıplarda MBR ve bölüm tablosu.'));
  const { vols, end, term } = volumes(b);
  // the descriptor set must end with a terminator; a file cut inside it has none
  if (!term) B.short(Math.min(end * S, b.length));
  // ECMA-119 9.1.6; bits 5 and 6 are reserved
  const FILE_FLAGS: Bit[] = [
    { at: 0, name: t('Hidden', 'Gizli'), desc: t('Existence bit: the file need not be shown to the user.', 'Varlık biti: dosyanın kullanıcıya gösterilmesi gerekmez.') },
    { at: 1, name: t('Directory', 'Dizin'), desc: t('The record describes a directory.', 'Kayıt bir dizini tanımlar.') },
    { at: 2, name: t('Associated file', 'İlişkili dosya'), desc: t('An associated file, such as a Mac resource fork.', 'Mac kaynak çatalı gibi ilişkili bir dosya.') },
    { at: 3, name: t('Record format', 'Kayıt biçimi'), desc: t('The extended attribute record gives the record format.', 'Kayıt biçimini genişletilmiş öznitelik kaydı verir.') },
    { at: 4, name: t('Protection', 'Koruma'), desc: t('Owner, group and permissions are in the extended attribute record.', 'Sahip, grup ve izinler genişletilmiş öznitelik kaydındadır.') },
    { at: 7, name: t('Multi-extent', 'Çok kapsamlı'), desc: t('Not the last record of the file: it continues in the next extent.', 'Dosyanın son kaydı değil: sonraki kapsamda devam eder.') },
  ];
  const both = (o: number, n: number, name: string, fmt: (v: number) => unknown = (v) => v, desc = '') =>
    B.add(o, 2 * n, 'len', name, fmt(n === 4 ? r.u32(o) : r.u16(o)), desc || t('Stored twice: little-endian, then big-endian.', 'İki kez saklanır: önce little-endian, sonra big-endian.'));
  /** SUSP entries (Rock Ridge, Apple) of signature, length, version and data between q and z. */
  const susp = (q: number, z: number) => {
    while (q + 4 <= z) {
      const len = b[q + 2]!;
      if (len < 4 || q + len > z) break;
      const sig = String.fromCharCode(b[q]!, b[q + 1]!);
      const val = sig === 'NM' ? ascii(b, q + 5, len - 5) : sig === 'PX' ? '0' + r.u32(q + 4).toString(8) : sig === 'ER' ? ascii(b, q + 8, b[q + 4]!)
        : sig === 'CE' && len >= 28 ? t(`sector ${r.u32(q + 4)}, offset ${r.u32(q + 12)}, ${by(r.u32(q + 20))}`, `sektör ${r.u32(q + 4)}, ofset ${r.u32(q + 12)}, ${by(r.u32(q + 20))}`) : by(len);
      B.add(q, len, 'hdr', `${sig} · ${SUSP[sig] ?? t('System use entry', 'Sistem kullanım kaydı')}`, val, t('System Use Sharing Protocol entry: 2-letter signature, length, version, data. Rock Ridge adds POSIX modes (PX), long names (NM) and times (TF).', 'System Use Sharing Protocol kaydı: 2 harfli imza, uzunluk, sürüm, veri. Rock Ridge POSIX kiplerini (PX), uzun adları (NM) ve zamanları (TF) ekler.'));
      q += len;
    }
    if (q < z) B.add(q, z - q, 'dat', t('System use', 'Sistem kullanımı'), by(z - q));
  };
  /** Continuation areas by their start; several records can share one. */
  const more = new Map<number, number>();
  const record = (p: number, joliet: boolean) => {
    const n = b[p]!;
    const nl = b[p + 32]!;
    B.add(p, 1, 'len', t('Record length', 'Kayıt uzunluğu'), by(n));
    B.add(p + 1, 1, 'len', t('Extended attribute length', 'Genişletilmiş öznitelik uzunluğu'), b[p + 1]);
    both(p + 2, 4, t('Extent location', 'Kapsam konumu'), (v) => t(`sector ${v} (${hx(v * S)})`, `sektör ${v} (${hx(v * S)})`));
    both(p + 10, 4, t('Data length', 'Veri uzunluğu'), by);
    B.add(p + 18, 7, 'hdr', t('Recording time', 'Kayıt zamanı'), time7(b, p + 18));
    const f = b[p + 25]!;
    B.add(p + 25, 1, 'hdr', t('File flags', 'Dosya bayrakları'), hx(f) + [f & 1 ? ' hidden' : '', f & 2 ? ' directory' : '', f & 4 ? ' associated' : '', f & 0x80 ? ' multi-extent' : ''].join(''));
    B.bits(FILE_FLAGS);
    B.add(p + 26, 2, 'hdr', t('Interleave unit and gap', 'Serpiştirme birimi ve aralığı'), `${b[p + 26]}, ${b[p + 27]}`);
    both(p + 28, 2, t('Volume sequence number', 'Birim sıra numarası'));
    B.add(p + 32, 1, 'len', t('Name length', 'Ad uzunluğu'), nl);
    const raw = nl === 1 && b[p + 33]! <= 1 ? (b[p + 33] ? '..' : '.') : joliet ? ucs2(b, p + 33, nl) : ascii(b, p + 33, nl);
    if (nl) B.add(p + 33, nl, 'str', t('File identifier', 'Dosya tanımlayıcısı'), raw, joliet ? t('Joliet: UCS-2 big-endian, up to 64 characters. Some programs end file names in ;1 here too.', 'Joliet: UCS-2 big-endian, en fazla 64 karakter. Bazı programlar burada da dosya adlarını ;1 ile bitirir.') : t('ISO 9660 name; files end in ;1, the version number.', 'ISO 9660 adı; dosyalar ;1 sürüm numarasıyla biter.'));
    if (nl % 2 === 0) B.add(p + 33 + nl, 1, 'hdr', t('Padding', 'Dolgu'), '1 byte');
    const q = suspStart(p, nl);
    susp(q, p + n);
    for (const [o, z] of suspAreas(b, q, p + n).slice(1)) if (!more.has(o)) more.set(o, z);
  };

  const boots: Boot[] = [];
  const files = new Set<number>();
  /** One limit for all trees: an ISO 9660 and a Joliet tree of full size. */
  const done = walked(2 * MAX_RECORDS);
  /** Maps a descriptor set in the sectors from `from` to `end`, the path tables it points at and its trees. */
  const mapSet = (from: number, end: number, vols: Volume[], tag = '') => {
    // Volume descriptors
    const pathTables: [number, number, boolean, boolean][] = [];
    for (let s = from; s < end; s++) {
      const o = s * S;
      const type = b[o]!;
      B.group(`${D[type] ?? t('Volume descriptor', 'Birim tanımlayıcısı')}${vols.length && type === 2 && vols.find((v) => v.joliet) ? ' (Joliet)' : ''}${tag}`);
      B.add(o, 1, 'sig', t('Descriptor type', 'Tanımlayıcı türü'), `${type} · ${D[type] ?? '?'}`);
      B.add(o + 1, 5, 'sig', t('Standard identifier', 'Standart tanımlayıcı'), 'CD001');
      B.add(o + 6, 1, 'hdr', t('Version', 'Sürüm'), b[o + 6]);
      if (o + S > b.length) break;
      if (type === 1 || type === 2) {
        const joliet = type === 2 && /^%\/[@CE]/.test(ascii(b, o + 88, 32));
        const str = (q: number, n: number) => (joliet ? ucs2(b, q, n) : ascii(b, q, n));
        B.add(o + 7, 1, 'hdr', t('Volume flags', 'Birim bayrakları'), b[o + 7]);
        // ECMA-119 8.5.3: only the supplementary descriptor defines this byte; in the primary one it is unused
        if (type === 2) B.bits([{ at: 0, name: t('Unregistered escape sequences', 'Kayıtsız kaçış dizileri'), desc: t('At least one escape sequence is not registered under ISO 2375.', 'En az bir kaçış dizisi ISO 2375’e göre kayıtlı değil.') }]);
        B.add(o + 8, 32, 'str', t('System identifier', 'Sistem tanımlayıcısı'), str(o + 8, 32));
        B.add(o + 40, 32, 'str', t('Volume identifier', 'Birim tanımlayıcısı'), str(o + 40, 32), t('The name of the volume. Windows and macOS usually give the disc this name.', 'Birimin adı. Windows ve macOS diske genellikle bu adı verir.'));
        B.add(o + 72, 8, 'hdr', t('Unused', 'Kullanılmıyor'), '8 byte');
        both(o + 80, 4, t('Volume space size', 'Birim alanı boyutu'), (v) => t(`${v} sectors (${by(v * S)})`, `${v} sektör (${by(v * S)})`));
        // the volume is larger than the file: the image was cut
        if (r.u32(o + 80) * S > b.length) B.bad(true);
        B.add(o + 88, 32, 'hdr', t('Escape sequences', 'Kaçış dizileri'), joliet ? ascii(b, o + 88, 3) + ' · Joliet' : t('none', 'yok'), t('%/@, %/C or %/E mark a Joliet descriptor with UCS-2 names (levels 1 to 3).', '%/@, %/C ya da %/E, UCS-2 adlı bir Joliet tanımlayıcısını işaretler (seviye 1-3).'));
        both(o + 120, 2, t('Volume set size', 'Birim kümesi boyutu'));
        both(o + 124, 2, t('Volume sequence number', 'Birim sıra numarası'));
        both(o + 128, 2, t('Logical block size', 'Mantıksal blok boyutu'), by);
        both(o + 132, 4, t('Path table size', 'Yol tablosu boyutu'), by);
        const pts = r.u32(o + 132);
        B.add(o + 140, 4, 'hdr', t('L path table', 'L yol tablosu'), t(`sector ${r.u32(o + 140)}`, `sektör ${r.u32(o + 140)}`), t('Little-endian path table.', 'Little-endian yol tablosu.'));
        B.add(o + 144, 4, 'hdr', t('Optional L path table', 'İsteğe bağlı L yol tablosu'), r.u32(o + 144));
        B.add(o + 148, 4, 'hdr', t('M path table', 'M yol tablosu'), t(`sector ${be.u32(o + 148)}`, `sektör ${be.u32(o + 148)}`), t('Big-endian path table.', 'Big-endian yol tablosu.'));
        B.add(o + 152, 4, 'hdr', t('Optional M path table', 'İsteğe bağlı M yol tablosu'), be.u32(o + 152));
        pathTables.push([r.u32(o + 140), pts, true, joliet], [be.u32(o + 148), pts, false, joliet]);
        record(o + 156, joliet);
        const ids: [number, number, string][] = [
          [190, 128, t('Volume set identifier', 'Birim kümesi tanımlayıcısı')], [318, 128, t('Publisher', 'Yayıncı')],
          [446, 128, t('Data preparer', 'Veri hazırlayıcı')], [574, 128, t('Application', 'Uygulama')],
          [702, 37, t('Copyright file', 'Telif dosyası')], [739, 37, t('Abstract file', 'Özet dosyası')], [776, 37, t('Bibliographic file', 'Kaynakça dosyası')],
        ];
        for (const [q, n, name] of ids) B.add(o + q, n, 'str', name, str(o + q, n));
        const dates: [number, string][] = [[813, t('Creation time', 'Oluşturma zamanı')], [830, t('Modification time', 'Değişiklik zamanı')], [847, t('Expiration time', 'Son kullanma zamanı')], [864, t('Effective time', 'Geçerlilik zamanı')]];
        for (const [q, name] of dates) B.add(o + q, 17, 'hdr', name, time17(b, o + q, t));
        B.add(o + 881, 1, 'hdr', t('File structure version', 'Dosya yapısı sürümü'), b[o + 881]);
        B.add(o + 882, 1, 'hdr', t('Reserved', 'Ayrılmış'), b[o + 882]);
        B.add(o + 883, 512, 'dat', t('Application use', 'Uygulama kullanımı'), by(512));
        B.add(o + 1395, 653, 'dat', t('Reserved', 'Ayrılmış'), by(653));
      } else if (type === 0) {
        const sysId = ascii(b, o + 7, 32);
        B.add(o + 7, 32, 'str', t('Boot system identifier', 'Önyükleme sistem tanımlayıcısı'), sysId);
        B.add(o + 39, 32, 'str', t('Boot identifier', 'Önyükleme tanımlayıcısı'), ascii(b, o + 39, 32));
        if (sysId.startsWith('EL TORITO')) {
          const cat = r.u32(o + 71);
          B.add(o + 71, 4, 'hdr', t('Boot catalog', 'Önyükleme kataloğu'), t(`sector ${cat}`, `sektör ${cat}`), t('El Torito: where the boot catalog with the boot image entries is.', 'El Torito: önyükleme kalıbı kayıtlarını taşıyan önyükleme kataloğunun yeri.'));
          if (cat >= end && (cat + 1) * S <= b.length) {
            B.group(t('Boot catalog', 'Önyükleme kataloğu'));
            const list = bootCatalog(b, cat * S);
            boots.push(...list);
            for (const e of list) {
              const pl = `${e.platform} (${PLAT[e.platform] ?? t('unknown', 'bilinmiyor')})`;
              const md = MEDIA[b[e.o + 1]! & 15];
              if (e.kind === 'check') B.add(e.o, 32, 'hdr', t('Validation entry', 'Doğrulama kaydı'), t(`platform ${pl}`, `platform ${pl}`), t('Header ID 1, the platform, the name of the maker, a checksum and the key bytes 55 AA.', 'Başlık kimliği 1, platform, üreticinin adı, bir sağlama toplamı ve 55 AA anahtar byte’ları.'));
              else if (e.kind === 'header') B.add(e.o, 32, 'hdr', t('Section header', 'Bölüm başlığı'), t(`platform ${pl} · entries: ${r.u16(e.o + 2)}`, `platform ${pl} · kayıt: ${r.u16(e.o + 2)}`), t('Starts the boot entries for one platform; 0x91 marks the last section, 0x90 says that another follows.', 'Bir platformun önyükleme kayıtlarını başlatır; 0x91 son bölümü gösterir, 0x90 ardından bir bölüm daha geldiğini söyler.'));
              else if (e.kind === 'more') B.add(e.o, 32, 'hdr', t('Section entry extension', 'Bölüm kaydı uzantısı'), hx(b[e.o]!), t('More selection criteria for the entry before it.', 'Önceki kayıt için ek seçim ölçütleri.'));
              else B.add(e.o, 32, 'hdr', e.kind === 'default' ? t('Default entry', 'Varsayılan kayıt') : t('Section entry', 'Bölüm kaydı'), t(`${b[e.o] === 0x88 ? 'bootable' : 'not bootable'} · ${md?.[0] ?? '?'} · ${r.u16(e.o + 6)} × 512 · sector ${r.u32(e.o + 8)}`, `${b[e.o] === 0x88 ? 'önyüklenebilir' : 'önyüklenemez'} · ${md?.[1] ?? '?'} · ${r.u16(e.o + 6)} × 512 · sektör ${r.u32(e.o + 8)}`), t('Boot indicator, media type, load segment, the number of 512-byte sectors to load, and the sector where the boot image starts.', 'Önyükleme göstergesi, ortam türü, yükleme segmenti, yüklenecek 512 byte’lık sektör sayısı ve önyükleme kalıbının başladığı sektör.'));
            }
            const c = list.length ? list.at(-1)!.o + 32 : cat * S;
            if (c < (cat + 1) * S) B.add(c, (cat + 1) * S - c, 'dat', list.length ? t('Sector padding', 'Sektör dolgusu') : t('Boot catalog', 'Önyükleme kataloğu'), by((cat + 1) * S - c), list.length ? '' : t('The validation entry is wrong, so its entries are not read.', 'Doğrulama kaydı yanlış; bu yüzden kayıtları okunmaz.'));
          }
        }
        // El Torito puts the catalog sector in the first 4 bytes of the boot system use area
        const u = sysId.startsWith('EL TORITO') ? 75 : 71;
        B.add(o + u, S - u, 'dat', t('Boot system use', 'Önyükleme sistem kullanımı'), by(S - u));
      } else B.add(o + 7, S - 7, 'dat', t('Reserved', 'Ayrılmış'), by(S - 7));
    }

    // Path tables: one record per directory, the same tree as a flat list
    for (const [sector, size, le, joliet] of pathTables) {
      const o = sector * S;
      if (!sector || o >= b.length || o < end * S) continue;
      const z = Math.min(o + size, b.length);
      B.group(`${le ? t('L path table', 'L yol tablosu') : t('M path table', 'M yol tablosu')}${joliet ? ' (Joliet)' : ''}${tag}`);
      const rr = le ? r : be;
      for (let p = o, i = 1; p + 8 <= z && i <= MAX_RECORDS; i++) {
        const nl = b[p]!;
        const n = 8 + nl + (nl & 1);
        const nm = nl === 1 && !b[p + 8] ? t('(root)', '(kök)') : joliet ? ucs2(b, p + 8, nl) : ascii(b, p + 8, nl);
        B.add(p, Math.min(n, z - p), 'hdr', t(`Directory ${i}`, `Dizin ${i}`), t(`${nm} · sector ${rr.u32(p + 2)} · parent ${rr.u16(p + 6)}`, `${nm} · sektör ${rr.u32(p + 2)} · üst ${rr.u16(p + 6)}`), i === 1 ? t('Name length, extended attribute length, extent location, parent directory number, name.', 'Ad uzunluğu, genişletilmiş öznitelik uzunluğu, kapsam konumu, üst dizin numarası, ad.') : '');
        p += n;
      }
      const pad = Math.min(Math.ceil(z / S) * S, b.length);
      if (pad > z) B.add(z, pad - z, 'dat', t('Sector padding', 'Sektör dolgusu'), by(pad - z));
    }

    // Directory trees and file data; Joliet trees point at the same file extents, mapped once
    for (const v of vols) {
      try {
        tree(v);
      } catch {
        // a record that points past the end of the file: the rest stays unmapped
      }
    }
  };
  mapSet(16, end, vols);

  // Each later session of a disc writes a descriptor set of its own, 16 sectors after its start. Its sector numbers count from the start of the disc.
  const spaces = [vols.find((v) => !v.joliet)?.space ?? 0];
  const sets: number[] = [];
  for (const [from, to] of holes()) {
    for (let s = from; s < to && sets.length < MAX_SETS; s++) {
      if (!at(b, s * S + 1, 'CD001') || b[s * S + 6] !== 1 || b[s * S]! > 3) continue;
      const next = volumes(b, s);
      // a root whose first record does not name its own sector belongs to numbers counted from elsewhere
      const own = next.vols.filter((v) => v.root && (v.root + 1) * S <= b.length && b[v.root * S]! >= 34 && b[v.root * S + 32] === 1 && !b[v.root * S + 33] && r.u32(v.root * S + 2) === v.root);
      const tag = t(` · set ${sets.length + 2}`, ` · küme ${sets.length + 2}`);
      if (s - 16 >= from && b.subarray((s - 16) * S, s * S).every((x) => !x)) {
        B.group(t('System area', 'Sistem alanı') + tag);
        B.add((s - 16) * S, 16 * S, 'dat', t('System area', 'Sistem alanı'), t('zeros', 'sıfırlar'), t('The first 16 sectors of a further session.', 'Sonraki bir oturumun ilk 16 sektörü.'));
      }
      sets.push(s);
      mapSet(s, next.end, own, tag);
      spaces.push(own.find((v) => !v.joliet)?.space ?? 0);
      s = next.end - 1;
    }
  }
  if (more.size) B.group(t('Continuation area', 'Devam alanı'));
  for (const [o, z] of more) susp(o, z);
  // Boot images that no directory lists. One that runs into mapped bytes ends there.
  const free = boots.some((e) => e.n) ? holes() : [];
  for (const e of boots) {
    const h = e.n ? free.find(([f, z]) => e.img >= f * S && e.img < z * S) : undefined;
    if (!h) continue;
    const z = Math.min(e.img + e.n, h[1] * S === Math.floor(b.length / S) * S ? b.length : h[1] * S);
    const cut = e.img + e.n > b.length && z === b.length;
    B.group(t('Boot image', 'Önyükleme kalıbı') + ` · ${PLAT[e.platform] ?? e.platform}`);
    B.add(e.img, z - e.img, 'dat', t('Boot image', 'Önyükleme kalıbı'), by(cut ? e.n : z - e.img) + (cut ? t(' · TRUNCATED', ' · KESİK') : ''), t('The image a boot catalog entry points at: a small file system or a boot program. This site does not read into it.', 'Bir önyükleme kataloğu kaydının gösterdiği kalıp: küçük bir dosya sistemi ya da önyükleme programı. Bu site içini okumaz.'));
    if (cut) B.bad(true);
    const pad = Math.min(Math.ceil(z / S) * S, b.length);
    if (pad > z) B.add(z, pad - z, 'dat', t('Sector padding', 'Sektör dolgusu'), by(pad - z));
    h[0] = Math.ceil(z / S);
  }

  // What stands next to the ISO 9660 volume: the note of the mastering program, and UDF, which is named but not read
  let udf = -1;
  const names = UDF(t);
  for (const [from, to] of holes()) {
    for (let s = from; s < to; s++) {
      const o = s * S;
      const id = vrs(b, o);
      const text = s === end ? note(b, o) : 0;
      if (text) {
        B.group(t('Mastering note', 'Hazırlama notu'));
        B.add(o, text - o, 'str', t('Mastering note', 'Hazırlama notu'), ascii(b, o, text - o).replaceAll('\n', ' · '), t('Text that the program which made the image left after the descriptors: its version, the time or its options. ISO 9660 does not define this sector.', 'Kalıbı yapan programın tanımlayıcıların ardına bıraktığı metin: sürümü, zaman ya da seçenekleri. ISO 9660 bu sektörü tanımlamaz.'));
        const last = text <= o + S - 2 && (b[o + S - 2] || b[o + S - 1]) ? 2 : 0;
        if (text < o + S - last) B.add(text, o + S - last - text, 'dat', t('Sector padding', 'Sektör dolgusu'), by(o + S - last - text));
        if (last) B.add(o + S - 2, 2, 'hdr', t('End value of the note', 'Notun son değeri'), hx(be.u16(o + S - 2)), t('Some versions of mkisofs and genisoimage put a value here. Readers do not use it.', 'mkisofs ve genisoimage programlarının bazı sürümleri buraya bir değer koyar. Okuyucular kullanmaz.'));
      } else if (id) {
        B.group(t('UDF volume recognition', 'UDF birim tanıma'));
        B.add(o, S, 'sig', t('Volume recognition descriptor', 'Birim tanıma tanımlayıcısı'), id, t('BEA01 opens and TEA01 closes this area; NSR02 or NSR03 between them says that the disc also holds a UDF file system.', 'Bu alanı BEA01 açar, TEA01 kapatır; aradaki NSR02 ya da NSR03 diskin bir UDF dosya sistemi de taşıdığını söyler.'));
        if (id.startsWith('NSR') && udf < 0) udf = o;
      } else if (udf >= 0) {
        const kind = udfTag(b, o);
        if (!kind) continue;
        let z = o + S;
        if (kind === 257) {
          // a directory: its entries follow each other, each with a tag of its own, and can cross sectors
          let p = o;
          while (p < to * S && udfTag(b, p) === 257 && p + 38 <= b.length) p += fidSize(b, p);
          z = Math.min(Math.ceil(p / S), to) * S;
        } else while (z < to * S && udfTag(b, z) === kind) z += S;
        B.group(t('UDF file system', 'UDF dosya sistemi'));
        B.add(o, z - o, 'hdr', names[kind]!, `${kind} · ${by(z - o)}`, t('A UDF structure, known by its descriptor tag, whose checksum and CRC match. On a disc that also has ISO 9660, this site names the UDF structures but does not read them.', 'Tanımlayıcı etiketinden tanınan bir UDF yapısı; etiketin sağlaması ve CRC’si tutuyor. ISO 9660 da taşıyan bir diskte bu site UDF yapılarını adlandırır ama okumaz.'));
        s = z / S - 1;
      }
    }
  }
  // the zeros up to the end the volume size gives belong to the volume; mkisofs writes 150 sectors of them
  const z = Math.min(Math.max(...spaces) * S, b.length);
  if (top < z && b.subarray(top, z).every((x) => !x)) {
    B.group(t('Volume padding', 'Birim dolgusu'));
    B.add(top, z - top, 'dat', t('Volume padding', 'Birim dolgusu'), by(z - top), t('Zeros up to the end of the volume that the volume space size gives.', 'Birim alanı boyutunun verdiği birim sonuna kadar sıfırlar.'));
  }
  function tree(v: Volume) {
    walkTree(
      b,
      v,
      (p, path, dir, extent, len) => {
        record(p, v.joliet);
        if (dir || files.has(extent) || !len) return;
        files.add(extent);
        const o = extent * S;
        if (o < end * S || o >= b.length) return;
        B.group(t(`File ${path}`, `Dosya ${path}`));
        const z = Math.min(o + len, b.length);
        B.add(o, z - o, 'dat', t('File data', 'Dosya verisi'), by(len) + (o + len > b.length ? t(' · TRUNCATED', ' · KESİK') : ''));
        if (o + len > b.length) B.bad(true);
        const pad = Math.min(Math.ceil(z / S) * S, b.length);
        if (pad > z) B.add(z, pad - z, 'dat', t('Sector padding', 'Sektör dolgusu'), by(pad - z));
      },
      (o, z, path) => {
        B.group(t(`Directory /${path}`, `Dizin /${path}`) + (v.joliet ? ' (Joliet)' : ''));
        // zero bytes after the last record of each sector of the directory
        for (let s = o; s < z; s += S) {
          let p = s;
          while (p < Math.min(s + S, z) && b[p]) p += b[p]!;
          const e = Math.min(s + S, b.length);
          if (p < e) B.add(p, e - p, 'dat', t('Sector padding', 'Sektör dolgusu'), by(e - p));
        }
      },
      done,
    );
  }
  tour(b, B, empty, { sets, udf, note: end * S < b.length ? note(b, end * S) : 0, end });
}

// toLocaleString builds a formatter per call, which costs more than the rest of the tour
const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');
/** Root directory records the tour names one by one before it sums up the rest. */
const TOUR_RECORDS = 8;

/** Records how a reader mounts the image: the descriptors from sector 16, the boot catalog, the root directory, its first file, the path tables, the volume end. */
function tour(b: Uint8Array, B: Builder, empty: boolean, more: { sets: number[]; udf: number; note: number; end: number }) {
  const { t } = B;
  const r = reader(b, true);
  const be = reader(b, false);
  const len = b.length;
  const D = VD(t);
  const num = (x: number) => t(EN.format(x), TR.format(x));
  const sec = (x: number) => `${num(x)} × 2048 = ${hx(x * S)}`;
  const many = (x: number, w: string) => `${EN.format(x)} ${w}${x === 1 ? '' : 's'}`;
  const clean = (s: string) => (s.length > 60 ? s.slice(0, 60) + '…' : s).replace(/[\0-\x1f\x7f]/g, '·');

  const sys = Math.min(16 * S, len);
  const mbr = len >= 512 && b[510] === 0x55 && b[511] === 0xaa;
  B.step(0, sys, t('Skip sectors 0 to 15, the 32 KiB system area: ISO 9660 leaves it to the system and reads nothing there.', '0-15. sektörleri, 32 KiB’lık sistem alanını geç: ISO 9660 burayı sisteme bırakır ve buradan hiçbir şey okumaz.') + (empty
    ? t(' Here it is all zeros.', ' Burada hepsi sıfır.')
    : mbr ? t(' Here its first 512 bytes end with 55 AA at 0x1FE: an MBR boot signature, as on hybrid images that also boot from USB.', ' Burada ilk 512 byte’ı 0x1FE konumunda 55 AA ile bitiyor: USB’den de önyüklenen hibrit kalıplardaki gibi bir MBR önyükleme imzası.') : t(' Here it holds data the volume does not describe.', ' Burada birimin tanımlamadığı veriler var.'))
    + (len < 16 * S + 7 ? t(` The file ends at ${hx(len)}, before the first descriptor at sector 16 (0x8000) is whole: there is no volume to read.`, ` Dosya ${hx(len)} konumunda, 16. sektördeki (0x8000) ilk tanımlayıcı tamamlanmadan bitiyor: okunacak birim yok.`) : ''));
  if (len < 16 * S + 7) return;

  // Volume descriptors, one per sector, up to the terminator
  let pvd = -1;
  let svd = -1;
  let boot = -1;
  let skipped = 0;
  let cut = false;
  for (let s = 16; s < 16 + MAX_VD; s++) {
    const o = s * S;
    if (o >= len) {
      cut = true;
      B.step(o - S, S, t(`The file ends at ${hx(len)}, after sector ${s - 1}: the descriptor set has no terminator, so the image is cut.`, `Dosya ${hx(len)} konumunda, ${s - 1}. sektörden sonra bitiyor: tanımlayıcı kümesinin sonlandırıcısı yok; kalıp yarıda kesilmiş.`));
      break;
    }
    if (o + S > len) {
      cut = true;
      B.step(o, len - o, t(`The descriptor at sector ${s}, ${hx(o)}, needs 2048 bytes, but only ${size(t, len - o)} are left: the image is cut inside the descriptor set.`, `${s}. sektördeki (${hx(o)}) tanımlayıcı 2048 byte ister, ama yalnızca ${size(t, len - o)} kaldı: kalıp tanımlayıcı kümesinin içinde kesilmiş.`));
      break;
    }
    if (!at(b, o + 1, 'CD001')) {
      B.step(o, 6, t(`Sector ${s} at ${hx(o)} has no “CD001” at ${hx(o + 1)}: it is not a volume descriptor, and the set ended without a terminator.`, `${s}. sektörde (${hx(o)}) ${hx(o + 1)} konumunda “CD001” yok: bir birim tanımlayıcısı değil; küme sonlandırıcı olmadan bitmiş.`));
      break;
    }
    const type = b[o]!;
    const head = t(`Read sector ${s} at ${hx(o)}: type ${type} (${D[type] ?? 'unknown'}), “CD001”, version ${b[o + 6]}.`, `${hx(o)} konumundaki ${s}. sektörü oku: tür ${type} (${D[type] ?? 'bilinmiyor'}), “CD001”, sürüm ${b[o + 6]}.`);
    if (type === 255) {
      B.step(o, 7, head + t(` The descriptor set ends here.${skipped ? ` This walk skipped ${many(skipped, 'descriptor')} before it.` : ''}`, ` Tanımlayıcı kümesi burada biter.${skipped ? ` Bu gezinti ondan önce ${num(skipped)} tanımlayıcıyı atladı.` : ''}`));
      break;
    }
    if (type === 1 && pvd < 0) {
      pvd = s;
      B.step(o, 7, head + t(' The primary descriptor: the volume and its directory tree start here.', ' Birincil tanımlayıcı: birim ve dizin ağacı buradan başlar.'));
      B.step(o + 40, 32, t(`Read the volume identifier at ${hx(o + 40)}: “${clean(ascii(b, o + 40, 32))}”, the name that Windows and macOS usually give the disc.`, `${hx(o + 40)} konumundaki birim tanımlayıcısını oku: “${clean(ascii(b, o + 40, 32))}”; Windows ve macOS diske genellikle bu adı verir.`));
      const n = r.u32(o + 80);
      const m = be.u32(o + 84);
      B.step(o + 80, 8, t(`Read the volume space size at ${hx(o + 80)}: ${many(n, 'sector')}. It is stored twice, little-endian then big-endian at ${hx(o + 84)}, so a reader on either kind of machine uses one copy`, `${hx(o + 80)} konumundaki birim alanı boyutunu oku: ${num(n)} sektör. İki kez saklanır, önce little-endian, sonra ${hx(o + 84)} konumunda big-endian; böylece her iki tür makinedeki okuyucu da kopyalardan birini kullanır`) + (n === m ? t('; the two agree.', '; ikisi aynı.') : t(`; here the big-endian copy says ${num(m)}, so they disagree.`, `; burada big-endian kopya ${num(m)} diyor, ikisi uyuşmuyor.`)));
      const bs = r.u16(o + 128);
      B.step(o + 128, 4, bs === S
        ? t(`Read the logical block size at ${hx(o + 128)}: 2048, so block N starts at N × 2048.`, `${hx(o + 128)} konumundaki mantıksal blok boyutunu oku: 2048; N. blok N × 2048 konumunda başlar.`)
        : t(`Read the logical block size at ${hx(o + 128)}: ${num(bs)}, not 2048. Extent numbers then count ${num(bs)}-byte blocks, but this walk reads them as 2048-byte sectors.`, `${hx(o + 128)} konumundaki mantıksal blok boyutunu oku: ${num(bs)}; 2048 değil. Kapsam numaraları o zaman ${num(bs)} byte’lık blokları sayar, ama bu gezinti onları 2048 byte’lık sektör olarak okur.`));
      const f = b[o + 181]!;
      B.step(o + 156, 34, t(`Read the root directory record at ${hx(o + 156)}: extent sector ${num(r.u32(o + 158))}, data length ${size(t, r.u32(o + 166))}, flags ${hx(f)}${f & 2 ? ', a directory' : ', without the directory bit'}.`, `${hx(o + 156)} konumundaki kök dizin kaydını oku: kapsam sektörü ${num(r.u32(o + 158))}, veri uzunluğu ${size(t, r.u32(o + 166))}, bayraklar ${hx(f)}${f & 2 ? ', yani bir dizin' : ', dizin biti yok'}.`));
    } else if (type === 2 && svd < 0) {
      svd = s;
      B.step(o, 7, head);
      const esc = ascii(b, o + 88, 32);
      const lv = /^%\/[@CE]/.test(esc) ? ({ '@': 1, C: 2, E: 3 } as Record<string, number>)[esc[2]!] : 0;
      B.step(o + 88, 32, lv
        ? t(`Read the escape sequences at ${hx(o + 88)}: “${esc.slice(0, 3)}”, Joliet level ${lv}, names in UCS-2 big-endian. Its root record at ${hx(o + 156)} points at sector ${num(r.u32(o + 158))}: a second directory tree, for readers that want long Unicode names.`, `${hx(o + 88)} konumundaki kaçış dizilerini oku: “${esc.slice(0, 3)}”, Joliet seviye ${lv}; adlar UCS-2 big-endian. ${hx(o + 156)} konumundaki kök kaydı ${num(r.u32(o + 158))}. sektörü gösterir: uzun Unicode adlar isteyen okuyucular için ikinci bir dizin ağacı.`)
        : t(`Read the escape sequences at ${hx(o + 88)}: no Joliet sequence (%/@, %/C or %/E), so its names use a character set this walk does not read.`, `${hx(o + 88)} konumundaki kaçış dizilerini oku: Joliet dizisi (%/@, %/C ya da %/E) yok; adları bu gezintinin okumadığı bir karakter kümesinde.`));
    } else if (type === 0 && boot < 0) {
      boot = s;
      const id = ascii(b, o + 7, 32);
      const el = id.startsWith('EL TORITO');
      B.step(o, 39, head + t(` The boot system identifier at ${hx(o + 7)} is “${clean(id)}”`, ` ${hx(o + 7)} konumundaki önyükleme sistem tanımlayıcısı “${clean(id)}”`) + (!el
        ? t(': not El Torito, so this walk skips it.', ': El Torito değil; bu gezinti onu atlar.')
        : s === 17 ? t(': El Torito, which requires this record at sector 17.', ': El Torito; bu kaydın 17. sektörde olmasını şart koşar.') : t(`: El Torito, which requires this record at sector 17, not ${s}.`, `: El Torito; bu kaydın ${s}. sektörde değil, 17. sektörde olmasını şart koşar.`)));
      if (el) catalog(o);
    } else {
      if (!skipped) B.step(o, 7, head + t(' This walk skips it.', ' Bu gezinti onu atlar.'));
      skipped++;
    }
    if (s === 15 + MAX_VD) B.step(o, 7, t(`After ${MAX_VD} descriptors there is still no terminator: this walk stops looking at sector ${s}.`, `${MAX_VD} tanımlayıcıdan sonra hâlâ sonlandırıcı yok: bu gezinti ${s}. sektörde aramayı bırakır.`));
  }

  /** The El Torito boot catalog: validation entry, initial entry, boot image. */
  function catalog(o: number) {
    const cat = r.u32(o + 71);
    const c = cat * S;
    const past = c + 64 > len;
    B.step(o + 71, 4, t(`Firmware that boots the disc reads the catalog pointer at ${hx(o + 71)} next: sector ${sec(cat)}.`, `Diski önyükleyen ürün yazılımı sonra ${hx(o + 71)} konumundaki katalog işaretçisini okur: sektör ${sec(cat)}.`) + (past ? t(` The file ends at ${hx(len)}, before the catalog’s first two entries: there is no catalog to read.`, ` Dosya ${hx(len)} konumunda, kataloğun ilk iki kaydından önce bitiyor: okunacak katalog yok.`) : ''));
    if (past) return;
    let sum = 0;
    for (let i = 0; i < 32; i += 2) sum = (sum + r.u16(c + i)) & 0xffff;
    const pl = b[c + 1]!;
    const ok = b[c] === 1 && b[c + 30] === 0x55 && b[c + 31] === 0xaa && !sum;
    B.step(c, 32, t(`Check the validation entry at ${hx(c)}: header ID ${b[c]} (must be 1), platform ${pl} (${PLAT[pl] ?? 'unknown'}), key ${hx(b[c + 30]!)} ${hx(b[c + 31]!)} at ${hx(c + 30)} (must be 0x55 0xAA), and its 16 words add up to ${hx(sum)} (must be 0x0): `, `${hx(c)} konumundaki doğrulama kaydını denetle: başlık kimliği ${b[c]} (1 olmalı), platform ${pl} (${PLAT[pl] ?? 'bilinmiyor'}), ${hx(c + 30)} konumundaki anahtar ${hx(b[c + 30]!)} ${hx(b[c + 31]!)} (0x55 0xAA olmalı), 16 sözcüğün toplamı ${hx(sum)} (0x0 olmalı): `) + (ok ? t('the catalog is valid.', 'katalog geçerli.') : t('the catalog is not valid, so its entries cannot be trusted.', 'katalog geçerli değil; kayıtlarına güvenilemez.')));
    if (!ok) return;
    const e = c + 32;
    const ind = b[e]!;
    const media = b[e + 1]! & 15;
    const seg = r.u16(e + 2);
    const count = r.u16(e + 6);
    const rba = r.u32(e + 8);
    const md = MEDIA[media];
    const img = rba * S;
    B.step(e, 32, t(`Read the initial entry at ${hx(e)}: boot indicator ${hx(ind)} (${ind === 0x88 ? 'bootable' : ind ? 'not a valid indicator' : 'not bootable'}), media ${media} (${md ? md[0] : 'unknown'}), load segment ${seg ? hx(seg) : '0, which means the default 0x7C0'}, ${many(count, 'sector')} of 512 bytes to load, image at sector ${sec(rba)}.`, `${hx(e)} konumundaki ilk kaydı oku: önyükleme göstergesi ${hx(ind)} (${ind === 0x88 ? 'önyüklenebilir' : ind ? 'geçerli bir gösterge değil' : 'önyüklenemez'}), ortam ${media} (${md ? md[1] : 'bilinmiyor'}), yükleme segmenti ${seg ? hx(seg) : '0, yani varsayılan 0x7C0'}, yüklenecek ${num(count)} adet 512 byte’lık sektör, kalıp sektör ${sec(rba)} konumunda.`) + (ind === 0x88 && img >= len ? t(` That is past the end of the file at ${hx(len)}: the boot image is missing.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: önyükleme kalıbı yok.`) : ''));
    sections(c);
    if (ind !== 0x88 || img >= len) return;
    // no emulation and hard disk load the sector count; a floppy image is the whole floppy
    const n = md?.[2] || count * 512;
    B.step(img, Math.max(n, 1), (md?.[2]
      ? t(`The boot image at ${hx(img)} is a whole ${md[0]}, ${size(t, n)}, which firmware presents as the boot drive.`, `${hx(img)} konumundaki önyükleme kalıbı tam bir ${md[1]} (${size(t, n)}); ürün yazılımı onu önyükleme sürücüsü olarak sunar.`)
      : t(`Load the boot image at ${hx(img)}: ${num(count)} × 512 = ${size(t, n)}.`, `${hx(img)} konumundaki önyükleme kalıbını yükle: ${num(count)} × 512 = ${size(t, n)}.`)) + (img + n > len ? t(` The file ends at ${hx(len)}, so only ${size(t, len - img)} of it are here.`, ` Dosya ${hx(len)} konumunda bitiyor; kalıbın yalnızca ${size(t, len - img)} kadarı burada.`) : ''));
  }

  /** The sections after the initial entry: the images for other platforms, such as EFI. */
  function sections(c: number) {
    const list = bootCatalog(b, c).filter((e) => e.kind === 'entry');
    const e = list[0];
    if (e) B.step(e.o, 32, t(`The catalog goes on after the initial entry: ${many(list.length, 'section entry').replace('entrys', 'entries')}. The first, at ${hx(e.o)}, is for platform ${e.platform} (${PLAT[e.platform] ?? 'unknown'}) and puts its image at sector ${sec(r.u32(e.o + 8))}; firmware of that platform boots it instead.`, `Katalog ilk kayıttan sonra sürüyor: ${num(list.length)} bölüm kaydı var. ${hx(e.o)} konumundaki ilki platform ${e.platform} (${PLAT[e.platform] ?? 'bilinmiyor'}) içindir ve kalıbını sektör ${sec(r.u32(e.o + 8))} konumuna koyar; o platformun ürün yazılımı bunun yerine onu önyükler.`));
  }

  if (more.note) B.step(more.end * S, more.note - more.end * S, t(`Sector ${more.end} holds text, not a descriptor: “${clean(ascii(b, more.end * S, more.note - more.end * S))}”. The program that made the image left it there; readers skip it.`, `${more.end}. sektörde tanımlayıcı değil metin var: “${clean(ascii(b, more.end * S, more.note - more.end * S))}”. Kalıbı yapan program bırakmış; okuyucular atlar.`));
  if (more.udf >= 0) B.step(more.udf, 6, t(`“${ascii(b, more.udf + 1, 5)}” at ${hx(more.udf + 1)} says that the disc also holds a UDF file system. A reader that knows UDF can use that one instead; this walk goes on with ISO 9660.`, `${hx(more.udf + 1)} konumundaki “${ascii(b, more.udf + 1, 5)}” diskin bir UDF dosya sistemi de taşıdığını söyler. UDF bilen bir okuyucu onu kullanabilir; bu gezinti ISO 9660 ile sürer.`));

  if (pvd < 0) {
    B.step(16 * S, 7, cut
      ? t('The file ends before a whole primary volume descriptor is read: there is no directory tree to read.', 'Dosya, tam bir birincil birim tanımlayıcısı okunmadan bitiyor: okunacak dizin ağacı yok.')
      : t('There is no primary volume descriptor in the set: there is no directory tree to read.', 'Kümede birincil birim tanımlayıcısı yok: okunacak dizin ağacı yok.'));
    return;
  }

  // The root directory of the primary tree, record by record
  const po = pvd * S;
  const root = r.u32(po + 158);
  const rlen = r.u32(po + 166);
  const d = root * S;
  if (!rlen || d >= len) {
    B.step(po + 156, 34, !rlen
      ? t('The root record gives a data length of 0: there is no root directory to read.', 'Kök kaydı veri uzunluğu olarak 0 veriyor: okunacak kök dizin yok.')
      : t(`The root directory at sector ${sec(root)} is past the end of the file at ${hx(len)}: the tree is missing.`, `Sektör ${sec(root)} konumundaki kök dizin, dosyanın ${hx(len)} konumundaki sonunu aşıyor: ağaç yok.`));
  } else {
    B.step(d, rlen, t(`Go to the root directory: sector ${sec(root)}, ${size(t, rlen)} of records.`, `Kök dizine git: sektör ${sec(root)}; ${size(t, rlen)}’lık kayıt verisi.`) + (d + rlen > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya ${hx(len)} konumunda, onun içinde bitiyor.`) : ''));
    const z = Math.min(d + rlen, len);
    let k = 0;
    let more = 0;
    let moreAt = 0;
    let moreEnd = 0;
    let file = -1;
    let sub = -1;
    let dirs = 0;
    let broke = false;
    const rest = () => more && B.step(moreAt, moreEnd - moreAt, t(`${many(more, 'more record')} ${more === 1 ? 'follows' : 'follow'}, up to ${hx(moreEnd)}; each is read the same way.`, `${hx(moreEnd)} konumuna kadar ${num(more)} kayıt daha gelir; her biri aynı biçimde okunur.`));
    for (let p = d; p < z && k + more < MAX_RECORDS; ) {
      const n = b[p]!;
      if (!n) {
        p = (Math.floor(p / S) + 1) * S; // records never cross a sector; zeros pad to its end
        continue;
      }
      if (n < 34 || p + n > z) {
        rest();
        broke = true;
        more = 0;
        B.step(p, z - p, n < 34
          ? t(`The record at ${hx(p)} gives a length of ${n}, under the 34-byte minimum: the directory is damaged, and its records end here.`, `${hx(p)} konumundaki kayıt ${n} uzunluk veriyor; 34 byte’lık alt sınırın altında: dizin bozuk, kayıtları burada biter.`)
          : t(`The record at ${hx(p)} needs ${size(t, n)}, past the end of the directory data at ${hx(z)}: it is cut, and the records end here.`, `${hx(p)} konumundaki kayıt ${size(t, n)} ister; ${hx(z)} konumundaki dizin verisi sonunu aşıyor: kayıt kesik, kayıtlar burada biter.`));
        break;
      }
      const nl = b[p + 32]!;
      const f = b[p + 25]!;
      const dir = (f & 2) !== 0;
      const self = nl === 1 && b[p + 33]! <= 1;
      if (!self && !dir && file < 0) file = p;
      if (!self && dir && !dirs++) sub = p;
      if (k < TOUR_RECORDS) record(p, ++k, self);
      else {
        if (!more) moreAt = p;
        more++;
        moreEnd = p + n;
      }
      p += n;
    }
    rest();

    if (file >= 0) {
      const ext = r.u32(file + 2);
      const n = r.u32(file + 10);
      const o = ext * S;
      const name = clean(rrName(b, file, b[file]!, b[file + 32]!) || ascii(b, file + 33, b[file + 32]!).replace(/;\d+$/, '').replace(/\.$/, ''));
      if (!n) B.step(file + 10, 8, t(`The first file, “${name}”, has a data length of 0: there is nothing to read.`, `İlk dosya “${name}” 0 veri uzunluğuna sahip: okunacak bir şey yok.`));
      else if (o >= len) B.step(file + 2, 8, t(`Follow the first file, “${name}”, to sector ${sec(ext)}: that is past the end of the file at ${hx(len)}, so its data is missing.`, `İlk dosya “${name}” için sektör ${sec(ext)} konumuna git: bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor; verisi yok.`));
      else B.step(o, n, t(`Follow the first file, “${name}”, to sector ${sec(ext)} and read its ${size(t, n)}.`, `İlk dosya “${name}” için sektör ${sec(ext)} konumuna git ve ${size(t, n)}’lık verisini oku.`)
        + (o + n > len ? t(` The file ends at ${hx(len)}: only ${size(t, len - o)} of it are here.`, ` Dosya ${hx(len)} konumunda bitiyor: yalnızca ${size(t, len - o)} kadarı burada.`) : '')
        + (b[file + 25]! & 0x80 ? t(' Its flags have bit 7 set: the file continues in the extent of the next record.', ' Bayraklarında 7. bit dolu: dosya sonraki kaydın kapsamında devam eder.') : ''));
    } else if (sub >= 0) {
      const ext = r.u32(sub + 2);
      const name = clean(rrName(b, sub, b[sub]!, b[sub + 32]!) || ascii(b, sub + 33, b[sub + 32]!));
      const o = ext * S;
      B.step(o < len ? o : sub + 2, o < len ? r.u32(sub + 10) || 1 : 8, t(`${broke ? 'No file record comes before the damage' : 'The root holds no files'}, only ${num(dirs)} ${dirs === 1 ? 'directory' : 'directories'}. Open the first, “${name}”, at sector ${sec(ext)}, and read its records the same way`, `${broke ? 'Bozulmadan önce hiç dosya kaydı yok' : 'Kökte dosya yok'}, yalnızca ${num(dirs)} dizin var. İlki “${name}” dizinini sektör ${sec(ext)} konumunda aç ve kayıtlarını aynı biçimde oku`) + (o < len ? '.' : t(`; but that is past the end of the file at ${hx(len)}.`, `; ama bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor.`)));
    } else if (!broke) B.step(d, rlen, t('The root holds only “.” and “..”: there is no file or directory to follow.', 'Kökte yalnızca “.” ve “..” var: izlenecek dosya ya da dizin yok.'));
  }

  /** One directory record: its length, name, flags, extent and size. */
  function record(p: number, i: number, self: boolean) {
    const n = b[p]!;
    const nl = b[p + 32]!;
    const f = b[p + 25]!;
    const ext = r.u32(p + 2);
    const sz = r.u32(p + 10);
    const raw = clean(ascii(b, p + 33, nl));
    const nm = rrName(b, p, n, nl);
    const what = !self
      ? t(`name “${raw}”${/;\d+$/.test(raw) ? ', where “;' + raw.split(';').pop() + '” is the version number' : ''}${nm ? `, and the Rock Ridge NM entry gives “${clean(nm)}”` : ''}`, `ad “${raw}”${/;\d+$/.test(raw) ? ', burada “;' + raw.split(';').pop() + '” sürüm numarası' : ''}${nm ? `; Rock Ridge NM kaydı “${clean(nm)}” adını verir` : ''}`)
      : b[p + 33] ? t('name byte 01, “..”, the parent', 'ad byte’ı 01, yani “..”: üst dizin') : t('name byte 00, “.”, this directory itself', 'ad byte’ı 00, yani “.”: dizinin kendisi');
    const parent = self && b[p + 33] ? (ext === root ? t('; in the root it points at the root again', '; kökte yine kökü gösterir') : t(`; in the root it should point at the root, sector ${num(root)}`, `; kökte kökü, yani ${num(root)}. sektörü göstermeli`)) : '';
    // SUSP (IEEE P1281) is announced by an SP entry in the first record of the root
    let susp = '';
    if (i === 1 && self && b[p + 34] === 0x53 && b[p + 35] === 0x50) {
      let er = '';
      let far = -1;
      for (const [a, z] of suspAreas(b, p + 34, p + n)) for (let q = a; q + 8 <= z; ) {
        const l = b[q + 2]!;
        if (l < 4 || q + l > z) break;
        if (b[q] === 0x45 && b[q + 1] === 0x52) [er, far] = [clean(ascii(b, q + 8, Math.min(b[q + 4]!, l - 8))), a === p + 34 ? -1 : a];
        q += l;
      }
      susp = t(` Its system use area at ${hx(p + 34)} starts with SP: SUSP entries follow the names in this tree${er ? `, and the ER entry${far < 0 ? '' : `, in the continuation area at ${hx(far)} that a CE entry points to,`} names the extension “${er}”` : ''}.`, ` ${hx(p + 34)} konumundaki sistem kullanım alanı SP ile başlıyor: bu ağaçta adların ardından SUSP kayıtları gelir${er ? `; ${far < 0 ? '' : `bir CE kaydının gösterdiği ${hx(far)} konumundaki devam alanında duran `}ER kaydı uzantıyı “${er}” olarak adlandırır` : ''}.`);
    }
    B.step(p, n, t(`Record ${i} at ${hx(p)}, ${size(t, n)}: ${what}${parent}. Flags ${hx(f)} (${f & 2 ? 'directory' : 'file'}), extent sector ${num(ext)}, ${size(t, sz)}.`, `${hx(p)} konumundaki ${i}. kayıt, ${size(t, n)}: ${what}${parent}. Bayraklar ${hx(f)} (${f & 2 ? 'dizin' : 'dosya'}), kapsam sektörü ${num(ext)}, ${size(t, sz)}.`) + susp);
  }

  // Path tables: every directory again as a flat list, little-endian (L) and big-endian (M)
  const pts = r.u32(po + 132);
  for (const [q, le] of [[po + 140, true], [po + 148, false]] as const) {
    const rr = le ? r : be;
    const s = rr.u32(q);
    const o = s * S;
    const L = le ? 'L' : 'M';
    if (!s || o >= len) {
      B.step(q, 4, t(`The ${L} path table location at ${hx(q)} is sector ${num(s)}: ${s ? `past the end of the file at ${hx(len)}` : 'none is recorded'}.`, `${hx(q)} konumundaki ${L} yol tablosu konumu sektör ${num(s)}: ${s ? `dosyanın ${hx(len)} konumundaki sonunu aşıyor` : 'kayıtlı tablo yok'}.`));
      continue;
    }
    const z = Math.min(o + pts, len);
    let count = 0;
    for (let p = o; p + 8 <= z && count < MAX_RECORDS; count++) p += 8 + b[p]! + (b[p]! & 1);
    const first = count ? rr.u32(o + 2) : -1;
    const head = le
      ? t(`The L path table at sector ${sec(s)} holds ${size(t, pts)}: ${num(count)} ${count === 1 ? 'directory' : 'directories'} in one flat list with little-endian numbers, so a reader can reach any directory without walking the tree.`, `Sektör ${sec(s)} konumundaki L yol tablosu ${size(t, pts)} tutar: little-endian sayılarla tek düz listede ${num(count)} dizin; böylece okuyucu ağacı gezmeden her dizine ulaşabilir.`)
      : t(`The M path table at sector ${sec(s)} holds ${size(t, pts)} too: the list again, with big-endian numbers, ${num(count)} ${count === 1 ? 'directory' : 'directories'}.`, `Sektör ${sec(s)} konumundaki M yol tablosu da ${size(t, pts)} tutar: aynı liste bu kez big-endian sayılarla, ${num(count)} dizin.`);
    B.step(o, pts || 1, head + (first < 0 ? '' : first === root
      ? t(` Entry 1 is the root, at sector ${num(first)}, as in the root record.`, ` 1. girdi kök; kök kaydındaki gibi ${num(first)}. sektörde.`)
      : t(` Entry 1 should be the root, but it gives sector ${num(first)}, not ${num(root)} as the root record does.`, ` 1. girdi kök olmalı, ama kök kaydındaki ${num(root)} yerine ${num(first)}. sektörü veriyor.`))
      + (o + pts > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya ${hx(len)} konumunda, onun içinde bitiyor.`) : ''));
  }

  if (more.sets.length) {
    const s = more.sets[0]!;
    B.step(s * S, 7, t(`Another descriptor set starts at sector ${sec(s)}${more.sets.length > 1 ? `, and ${num(more.sets.length - 1)} more ${more.sets.length > 2 ? 'follow' : 'follows'}` : ''}. Discs written in several sessions have one per session, and a drive tells the reader to start from the last. This walk read the first.`, `Sektör ${sec(s)} konumunda bir tanımlayıcı kümesi daha başlıyor${more.sets.length > 1 ? `; ardından ${num(more.sets.length - 1)} küme daha geliyor` : ''}. Birkaç oturumda yazılan disklerde her oturumun bir kümesi olur ve sürücü, okuyucuya sonuncudan başlamasını söyler. Bu gezinti ilkini okudu.`));
  }

  // The volume end the primary descriptor gives, against the file size
  const space = r.u32(po + 80);
  const end = space * S;
  if (!space) B.step(po + 80, 8, t('The volume space size is 0 sectors: the descriptor gives no volume end to check the file against.', 'Birim alanı boyutu 0 sektör: tanımlayıcı, dosyanın karşılaştırılacağı bir birim sonu vermiyor.'));
  else if (end === len) B.step(end - S, S, t(`The volume space size puts the end of the volume at ${sec(space)}: exactly the end of the file.`, `Birim alanı boyutu birimin sonunu ${sec(space)} konumuna koyar: tam olarak dosyanın sonu.`));
  else if (end < len) B.step(end, len - end, t(`The volume space size puts the end of the volume at ${sec(space)}; the ${size(t, len - end)} after it are not part of the volume.`, `Birim alanı boyutu birimin sonunu ${sec(space)} konumuna koyar; ardından gelen ${size(t, len - end)} birime ait değil.`));
  else {
    const last = Math.floor((len - 1) / S) * S;
    B.step(last, len - last, t(`The volume space size puts the end of the volume at ${sec(space)}, but the file ends at ${hx(len)}: ${size(t, end - len)} are missing, so the image is cut.`, `Birim alanı boyutu birimin sonunu ${sec(space)} konumuna koyar, ama dosya ${hx(len)} konumunda bitiyor: ${size(t, end - len)} eksik; kalıp yarıda kesilmiş.`));
  }
}

/** The file tree, from the Joliet descriptor when there is one (full names), else the primary one. */
export function isoEntries(b: Uint8Array): ArchiveEntry[] {
  if (!isoMatch(b)) return [];
  const { vols } = volumes(b);
  const v = vols.find((x) => x.joliet) ?? vols[0];
  if (!v) return [];
  const out: ArchiveEntry[] = [];
  const runs: Runs[] = [];
  const split = new Set<number>(); // interleaved files, stored in units with gaps between them
  let goesOn = false;
  try {
    walkTree(b, v, (p, path, dir, extent, len) => {
      const n = b[p + 32]!;
      if (n === 1 && b[p + 33]! <= 1) return;
      // a file larger than one extent has a record per extent; bit 7 says that the next record goes on with it
      const part = goesOn && !dir && out.at(-1)?.path === path;
      goesOn = !dir && (b[p + 25]! & 0x80) !== 0;
      if (part) out.at(-1)!.size += len;
      else if (out.length < ENTRIES_MAX) runs[out.push({ path, size: dir ? -1 : len, o: p, dir }) - 1] = [];
      else return;
      // byte 1 is the length in blocks of the extended attributes, which come before the data
      runs.at(-1)!.push([(extent + b[p + 1]!) * S, len]);
      if (b[p + 26]) split.add(out.length - 1);
    });
  } catch {
    // a record past the end of the file: keep what was listed
  }
  return out.map((e, i) => (e.dir ? e : { ...e, ...(split.has(i) ? { no: 'split' } : held(b, 'stored', runs[i]!, e.size)) }));
}
