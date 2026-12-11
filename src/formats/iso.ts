import { at, by, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/archive';
import { ENTRIES_MAX } from '../core/archive';
import type { T } from '../core/i18n';
import type { Bit, Builder } from '../core/model';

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
      out.push({ joliet: type === 2 && /^%\/[@CE]/.test(esc), root: r.u32(o + 156 + 2), rootLen: r.u32(o + 156 + 10) });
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

/** Rock Ridge NM entry in the system use area of a record, if any. */
function rrName(b: Uint8Array, p: number, n: number, nl: number) {
  let q = p + 33 + nl + (nl % 2 === 0 ? 1 : 0);
  let name = '';
  while (q + 4 <= p + n) {
    const len = b[q + 2]!;
    if (len < 4 || q + len > p + n) break;
    if (b[q] === 0x4e && b[q + 1] === 0x4d && !(b[q + 4]! & 6)) name += ascii(b, q + 5, len - 5);
    q += len;
  }
  return name;
}

export function iso(b: Uint8Array, B: Builder) {
  const { t } = B;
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
    let q = p + 33 + nl;
    if (nl % 2 === 0) q = B.add(q, 1, 'hdr', t('Padding', 'Dolgu'), '1 byte');
    // System use area: SUSP entries (Rock Ridge, Apple) of signature, length, version, data
    while (q + 4 <= p + n) {
      const len = b[q + 2]!;
      if (len < 4 || q + len > p + n) break;
      const sig = String.fromCharCode(b[q]!, b[q + 1]!);
      const val = sig === 'NM' ? ascii(b, q + 5, len - 5) : sig === 'PX' ? '0' + r.u32(q + 4).toString(8) : sig === 'ER' ? ascii(b, q + 8, b[q + 4]!) : by(len);
      B.add(q, len, 'hdr', `${sig} · ${SUSP[sig] ?? t('System use entry', 'Sistem kullanım kaydı')}`, val, t('System Use Sharing Protocol entry: 2-letter signature, length, version, data. Rock Ridge adds POSIX modes (PX), long names (NM) and times (TF).', 'System Use Sharing Protocol kaydı: 2 harfli imza, uzunluk, sürüm, veri. Rock Ridge POSIX kiplerini (PX), uzun adları (NM) ve zamanları (TF) ekler.'));
      q += len;
    }
    if (q < p + n) B.add(q, p + n - q, 'dat', t('System use', 'Sistem kullanımı'), by(p + n - q));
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
      B.add(o + 40, 32, 'str', t('Volume identifier', 'Birim tanımlayıcısı'), str(o + 40, 32), t('The disc label shown when it is mounted.', 'Bağlandığında gösterilen disk etiketi.'));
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
