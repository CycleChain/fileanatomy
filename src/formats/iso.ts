import { at, by, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/listing';
import { ENTRIES_MAX } from '../core/listing';
import type { T } from '../core/i18n';
import type { Bit, Builder } from '../core/model';
import { size } from '../core/model';

const S = 2048;
const MAX_VD = 64;
const MAX_RECORDS = 50_000;
const MAX_DEPTH = 32;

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

/** Volume descriptors from sector 16 up to the terminator. */
function volumes(b: Uint8Array) {
  const r = reader(b, true);
  const out: Volume[] = [];
  let end = 16;
  let term = false;
  for (let s = 16; s < 16 + MAX_VD && (s + 1) * S <= b.length && at(b, s * S + 1, 'CD001'); s++) {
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

/** Walks one directory tree; visit gets each record with its path, and may map it. */
function walkTree(b: Uint8Array, v: Volume, visit: (o: number, path: string, dir: boolean, extent: number, len: number) => void, onDir?: (o: number, z: number, path: string) => void) {
  const r = reader(b, true);
  const seen = new Set<number>();
  let records = 0;
  const dir = (extent: number, len: number, path: string, depth: number) => {
    const o = extent * S;
    if (depth > MAX_DEPTH || seen.has(extent) || o >= b.length || !len) return;
    seen.add(extent);
    const z = Math.min(o + len, b.length);
    onDir?.(o, z, path);
    const kids: [number, number, string][] = [];
    for (let p = o; p < z && records < MAX_RECORDS; ) {
      const n = b[p]!;
      if (n === 0) {
        p = (Math.floor(p / S) + 1) * S; // records never cross a sector; zeros pad to its end
        continue;
      }
      if (n < 34 || p + n > z) break;
      records++;
      const nl = b[p + 32]!;
      const id = b.subarray(p + 33, p + 33 + nl);
      const isDir = (b[p + 25]! & 2) !== 0;
      const self = nl === 1 && id[0]! <= 1; // . and ..
      let name = v.joliet ? ucs2(b, p + 33, nl) : ascii(b, p + 33, nl).replace(/;\d+$/, '').replace(/\.$/, '');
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
const MAX_CE = 32;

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
  const B: Builder = { ...B0, add: (o, n, ...x) => ((top = Math.max(top, o + n)), B0.add(o, n, ...x)) };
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
    if (nl) B.add(p + 33, nl, 'str', t('File identifier', 'Dosya tanımlayıcısı'), raw, joliet ? t('Joliet: UCS-2 big-endian, up to 64 characters.', 'Joliet: UCS-2 big-endian, en fazla 64 karakter.') : t('ISO 9660 name; files end in ;1, the version number.', 'ISO 9660 adı; dosyalar ;1 sürüm numarasıyla biter.'));
    if (nl % 2 === 0) B.add(p + 33 + nl, 1, 'hdr', t('Padding', 'Dolgu'), '1 byte');
    const q = suspStart(p, nl);
    susp(q, p + n);
    for (const [o, z] of suspAreas(b, q, p + n).slice(1)) if (!more.has(o)) more.set(o, z);
  };

  // Volume descriptors
  const pathTables: [number, number, boolean, boolean][] = [];
  for (let s = 16; s < end; s++) {
    const o = s * S;
    const type = b[o]!;
    B.group(`${D[type] ?? t('Volume descriptor', 'Birim tanımlayıcısı')}${vols.length && type === 2 && vols.find((v) => v.joliet) ? ' (Joliet)' : ''}`);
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
          B.add(cat * S, S, 'dat', t('Boot catalog', 'Önyükleme kataloğu'), by(S), t('Validation entry, then the default and section boot entries (platform, media type, load segment, sector count, image location).', 'Doğrulama kaydı, ardından varsayılan ve bölüm önyükleme kayıtları (platform, ortam türü, yükleme segmenti, sektör sayısı, kalıp konumu).'));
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
    B.group(`${le ? t('L path table', 'L yol tablosu') : t('M path table', 'M yol tablosu')}${joliet ? ' (Joliet)' : ''}`);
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
  const files = new Set<number>();
  for (const v of vols) {
    try {
      tree(v);
    } catch {
      // a record that points past the end of the file: the rest stays unmapped
    }
  }
  if (more.size) B.group(t('Continuation area', 'Devam alanı'));
  for (const [o, z] of more) susp(o, z);
  // the zeros up to the end the volume size gives belong to the volume; mkisofs writes 150 sectors of them
  const z = Math.min((vols.find((v) => !v.joliet)?.space ?? 0) * S, b.length);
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
    );
  }
  tour(b, B, empty);
}

// toLocaleString builds a formatter per call, which costs more than the rest of the tour
const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');
/** Root directory records the tour names one by one before it sums up the rest. */
const TOUR_RECORDS = 8;

/** Records how a reader mounts the image: the descriptors from sector 16, the boot catalog, the root directory, its first file, the path tables, the volume end. */
function tour(b: Uint8Array, B: Builder, empty: boolean) {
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
    const PLAT: Record<number, string> = { 0: '80x86', 1: 'PowerPC', 2: 'Mac', 0xef: 'EFI' };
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
    const MEDIA: [string, string, number][] = [['no emulation', 'öykünmesiz', 0], ['1.2 MB floppy', '1.2 MB disket', 1_228_800], ['1.44 MB floppy', '1.44 MB disket', 1_474_560], ['2.88 MB floppy', '2.88 MB disket', 2_949_120], ['hard disk', 'sabit disk', 0]];
    const md = MEDIA[media];
    const img = rba * S;
    B.step(e, 32, t(`Read the initial entry at ${hx(e)}: boot indicator ${hx(ind)} (${ind === 0x88 ? 'bootable' : ind ? 'not a valid indicator' : 'not bootable'}), media ${media} (${md ? md[0] : 'unknown'}), load segment ${seg ? hx(seg) : '0, which means the default 0x7C0'}, ${many(count, 'sector')} of 512 bytes to load, image at sector ${sec(rba)}.`, `${hx(e)} konumundaki ilk kaydı oku: önyükleme göstergesi ${hx(ind)} (${ind === 0x88 ? 'önyüklenebilir' : ind ? 'geçerli bir gösterge değil' : 'önyüklenemez'}), ortam ${media} (${md ? md[1] : 'bilinmiyor'}), yükleme segmenti ${seg ? hx(seg) : '0, yani varsayılan 0x7C0'}, yüklenecek ${num(count)} adet 512 byte’lık sektör, kalıp sektör ${sec(rba)} konumunda.`) + (ind === 0x88 && img >= len ? t(` That is past the end of the file at ${hx(len)}: the boot image is missing.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: önyükleme kalıbı yok.`) : ''));
    if (ind !== 0x88 || img >= len) return;
    // no emulation and hard disk load the sector count; a floppy image is the whole floppy
    const n = md?.[2] || count * 512;
    B.step(img, Math.max(n, 1), (md?.[2]
      ? t(`The boot image at ${hx(img)} is a whole ${md[0]}, ${size(t, n)}, which firmware presents as the boot drive.`, `${hx(img)} konumundaki önyükleme kalıbı tam bir ${md[1]} (${size(t, n)}); ürün yazılımı onu önyükleme sürücüsü olarak sunar.`)
      : t(`Load the boot image at ${hx(img)}: ${num(count)} × 512 = ${size(t, n)}.`, `${hx(img)} konumundaki önyükleme kalıbını yükle: ${num(count)} × 512 = ${size(t, n)}.`)) + (img + n > len ? t(` The file ends at ${hx(len)}, so only ${size(t, len - img)} of it are here.`, ` Dosya ${hx(len)} konumunda bitiyor; kalıbın yalnızca ${size(t, len - img)} kadarı burada.`) : ''));
  }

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
  try {
    walkTree(b, v, (p, path, dir, _extent, len) => {
      const n = b[p + 32]!;
      if ((n === 1 && b[p + 33]! <= 1) || out.length >= ENTRIES_MAX) return;
      out.push({ path, size: dir ? -1 : len, o: p, dir });
    });
  } catch {
    // a record past the end of the file: keep what was listed
  }
  return out;
}
