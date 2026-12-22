import { at, by, hx, pad, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { ArchiveEntry, Runs } from '../core/listing';
import { ENTRIES_MAX, held } from '../core/listing';
import type { Bit, Builder, Kind } from '../core/model';
import { size } from '../core/model';

/** Where the volume recognition sequence starts, whatever the sector size (ECMA-167 2/8.3). */
const VRA = 32768;
/** Sector sizes tried, the one of optical discs first. The recognition sequence does not give the size; only the anchor in sector 256 does. */
const SECTORS = [2048, 512, 4096, 1024];
const NONE = 0xffffffff;
const MAX_DEPTH = 64;
/** Extents of descriptor sequences followed one after another. */
const MAX_HOPS = 16;
/** Up to this many fields every file entry is spelled out; after that an entry is one field. */
const DETAIL = 60_000;
/** Fields after which no further file is read; the rest is for naming the space between them. */
const FULL = 160_000;
/** Steps through allocation tables; a real volume needs a few per file. */
const MAX_WORK = 4_000_000;
/** Bytes allocation descriptors of each form take: short, long, extended. */
const AD_SIZE = [8, 16, 20];

const VSD = ['BEA01', 'BOOT2', 'NSR02', 'NSR03', 'TEA01', 'CD001', 'CDW02'];
const vsd = (b: Uint8Array, o: number) => VSD.find((x) => at(b, o + 1, x));

/** The CRC of a descriptor (ECMA-167 3/7.2.6): polynomial 0x1021, start value 0. */
let table: Uint16Array | undefined;
function crc16(b: Uint8Array, o: number, n: number) {
  table ??= Uint16Array.from({ length: 256 }, (_, i) => {
    let x = i << 8;
    for (let k = 0; k < 8; k++) x = x & 0x8000 ? (x << 1) ^ 0x1021 : x << 1;
    return x;
  });
  let c = 0;
  for (let i = o; i < o + n; i++) c = ((c << 8) & 0xffff) ^ table[(c >> 8) ^ b[i]!]!;
  return c;
}
/** The checksum of the descriptor tag at o: the sum of its other 15 bytes. */
function tagSum(b: Uint8Array, o: number) {
  let s = 0;
  for (let i = o; i < o + 16; i++) if (i !== o + 4) s += b[i]!;
  return s & 255;
}

/** True when sector s holds an anchor that names its own sector, with a right checksum and CRC. */
function anchorAt(b: Uint8Array, S: number, s: number) {
  const o = s * S;
  if (s < 0 || o + 512 > b.length || b[o] !== 2 || b[o + 1]) return false;
  const r = reader(b, true);
  const n = r.u16(o + 10);
  return r.u32(o + 12) === s && tagSum(b, o) === b[o + 4] && n <= 496 && crc16(b, o + 16, n) === r.u16(o + 8);
}

/** The recognition sequence of a volume that starts with UDF, not with ISO 9660, or without one an anchor in sector 256. */
export function udfMatch(b: Uint8Array) {
  if (at(b, VRA + 1, 'BEA01')) for (let o = VRA + 2048; o < VRA + 16 * 2048; o += 2048) if (at(b, o + 1, 'NSR02') || at(b, o + 1, 'NSR03')) return true;
  return SECTORS.some((S) => anchorAt(b, S, 256));
}

/** The anchor to start from: sector 256, the last sector, the one 256 before it, or 512 on a disc left open. */
function findAnchor(b: Uint8Array): { S: number; s: number } | undefined {
  for (const S of SECTORS) if (anchorAt(b, S, 256)) return { S, s: 256 };
  for (const S of SECTORS) {
    const n = Math.floor(b.length / S) - 1;
    for (const s of [n, n - 256, 512]) if (anchorAt(b, S, s)) return { S, s };
  }
}

/** Descriptors by the number in their tag (ECMA-167 3/7.2.1 and 4/7.2.1). */
const TAGS = (t: T): Record<number, string> => ({
  1: t('Primary volume descriptor', 'Birincil birim tanımlayıcısı'), 2: t('Anchor volume descriptor pointer', 'Çapa birim tanımlayıcı işaretçisi'),
  3: t('Volume descriptor pointer', 'Birim tanımlayıcı işaretçisi'), 4: t('Implementation use volume descriptor', 'Uygulama kullanımı birim tanımlayıcısı'),
  5: t('Partition descriptor', 'Bölüm tanımlayıcısı'), 6: t('Logical volume descriptor', 'Mantıksal birim tanımlayıcısı'),
  7: t('Unallocated space descriptor', 'Ayrılmamış alan tanımlayıcısı'), 8: t('Terminating descriptor', 'Sonlandırıcı tanımlayıcı'),
  9: t('Logical volume integrity descriptor', 'Mantıksal birim bütünlük tanımlayıcısı'), 256: t('File set descriptor', 'Dosya kümesi tanımlayıcısı'),
  257: t('File identifier descriptor', 'Dosya kimlik tanımlayıcısı'), 258: t('Allocation extent descriptor', 'Ayırma kapsamı tanımlayıcısı'),
  259: t('Indirect entry', 'Dolaylı kayıt'), 260: t('Terminal entry', 'Uç kayıt'), 261: t('File entry', 'Dosya kaydı'),
  262: t('Extended attribute header', 'Genişletilmiş öznitelik başlığı'), 263: t('Unallocated space entry', 'Ayrılmamış alan kaydı'),
  264: t('Space bitmap descriptor', 'Alan bit eşlemi tanımlayıcısı'), 265: t('Partition integrity entry', 'Bölüm bütünlük kaydı'), 266: t('Extended file entry', 'Genişletilmiş dosya kaydı'),
});
const FILE_TYPES = (t: T): Record<number, string> => ({
  0: t('not specified', 'belirtilmemiş'), 1: t('unallocated space entry', 'ayrılmamış alan kaydı'), 3: t('indirect entry', 'dolaylı kayıt'), 4: t('directory', 'dizin'), 5: t('file', 'dosya'),
  6: t('block device', 'blok aygıtı'), 7: t('character device', 'karakter aygıtı'), 8: t('extended attributes', 'genişletilmiş öznitelikler'), 9: 'FIFO', 10: t('socket', 'soket'),
  11: t('terminal entry', 'uç kayıt'), 12: t('symbolic link', 'sembolik bağ'), 13: t('stream directory', 'akış dizini'),
  248: t('virtual allocation table', 'sanal ayırma tablosu'), 249: t('real-time file', 'gerçek zamanlı dosya'), 250: t('metadata file', 'meta veri dosyası'), 251: t('metadata mirror file', 'meta veri ayna dosyası'), 252: t('metadata bitmap file', 'meta veri bit eşlemi dosyası'),
});
/** Extended attribute types (ECMA-167 4/14.10). */
const ATTRS = (t: T): Record<number, string> => ({
  1: t('Character set information', 'Karakter kümesi bilgisi'), 3: t('Alternate permissions', 'Alternatif izinler'), 5: t('File times', 'Dosya zamanları'), 6: t('Information times', 'Bilgi zamanları'),
  12: t('Device specification', 'Aygıt belirtimi'), 2048: t('Implementation use attribute', 'Uygulama kullanımı özniteliği'), 65536: t('Application use attribute', 'Program kullanımı özniteliği'),
});

/** OSTA compressed Unicode: 8 or 16 bits a character after the byte that says which. IDs 254 and 255 mark the names of deleted files. */
function cs0(b: Uint8Array, o: number, n: number) {
  const id = b[o];
  let s = '';
  if (id === 8) for (let i = o + 1; i < o + n; i++) s += String.fromCharCode(b[i]!);
  else if (id === 16) for (let i = o + 1; i + 1 < o + n; i += 2) s += String.fromCharCode((b[i]! << 8) | b[i + 1]!);
  return s;
}
/** A d-string: a fixed field whose last byte gives the bytes used. */
const dstr = (b: Uint8Array, o: number, n: number) => cs0(b, o, Math.min(b[o + n - 1]!, n - 1));
const plain = (s: string) => s.replace(/[\0-\x1f\x7f]/g, '·');

/** The parts of the sorted ranges that lie in [o, z). */
function within(list: Runs, o: number, z: number) {
  let [a, y] = [0, list.length];
  while (a < y) {
    const m = (a + y) >> 1;
    if (list[m]![1] <= o) a = m + 1;
    else y = m;
  }
  const out: Runs = [];
  for (; a < list.length && list[a]![0] < z; a++) out.push([Math.max(o, list[a]![0]), Math.min(z, list[a]![1])]);
  return out;
}

interface Ad { type: number; n: number; lbn: number; part: number }
interface Part {
  num: number;
  kind: '1' | 'virtual' | 'sparable' | 'metadata' | '?';
  /** First byte and size in logical blocks of the partition on the volume. */
  o: number;
  blocks: number;
  /** The partition a virtual or metadata one lies in. */
  base?: Part;
  vat?: number[];
  packet?: number;
  /** First block of a spared packet, and the sector that replaces it. */
  spared?: Map<number, number>;
  /** Blocks of the metadata file: the first block of each run, where it is and its bytes. */
  runs?: { first: number; o: number; n: number }[];
  bitmap?: { o: number; bits: number };
}
interface Entry { o: number; ext: boolean; type: number; form: number; size: number; ea: [number, number]; ads: [number, number]; streams?: Ad }
interface Fid { o: number; n: number; name: string; ch: number; to: number; icb: Ad }
interface Vds { pvd: number; lvd: number; iuvd: number; pds: Map<number, number>; end: number }
/** What the read-order tour tells about, in the order it was met. */
interface Tour {
  vrs: { o: number; id: string }[];
  S: number;
  blk: number;
  anchor: number;
  main?: Vds;
  lvid: number;
  parts: Part[];
  meta: number;
  vat: number;
  fsd: number;
  root: number;
  rootRuns: Runs;
  fids: Fid[];
  file?: { path: string; o: number; size: number; runs: Runs; inside: boolean };
  others: number[];
}

export function udf(b: Uint8Array, B: Builder) {
  read(b, B);
}

/** The file tree, each entry at its file identifier descriptor. */
export function udfEntries(b: Uint8Array): ArchiveEntry[] {
  const out: ArchiveEntry[] = [];
  const none = () => {};
  const mute: Builder = { t: (en) => en, group: none, add: (o, n) => o + n, bad: none, bits: none, trailing: none, short: none, partial: none, trait: none, step: none };
  if (udfMatch(b)) read(b, mute, (e) => out.length < ENTRIES_MAX && out.push(e));
  return out;
}

function read(b: Uint8Array, B0: Builder, list?: (e: ArchiveEntry) => void) {
  const { t } = B0;
  const len = b.length;
  const r = reader(b, true);
  const names = TAGS(t);
  const types = FILE_TYPES(t);
  const attrs = ATTRS(t);

  let count = 0;
  let used: Runs = []; // mapped byte ranges as [start, end]
  const B: Builder = {
    ...B0,
    add: (o, n, ...x) => {
      count++;
      const u = used.at(-1);
      if (u && u[1] === o) u[1] = o + n;
      else if (n > 0) used.push([o, o + n]);
      return B0.add(o, n, ...x);
    },
  };
  /** Byte ranges nothing maps so far, as [start, end]. */
  const holes = () => {
    const out: Runs = [];
    const merged: Runs = [];
    let p = 0;
    for (const [o, z] of used.sort((x, y) => x[0] - y[0])) {
      if (o >= len) break;
      if (o > p) out.push([p, o]);
      const m = merged.at(-1);
      if (m && o <= m[1]) m[1] = Math.max(m[1], z);
      else merged.push([o, z]);
      p = Math.max(p, z);
    }
    if (p < len) out.push([p, len]);
    used = merged;
    return out;
  };
  let work = MAX_WORK;
  let crcLeft = 4 * len + 65536;
  let dirLeft = len;
  // extents may overlap, so the bytes looked at for zeros and free blocks are counted
  let scanLeft = 8 * len;
  let stopped = false;
  const stop = () => {
    if (!stopped) B.partial(t('The volume holds more files than this page maps; the first ones are shown.', 'Birimde bu sayfanın eşlediğinden çok dosya var; ilkleri gösteriliyor.'));
    stopped = true;
  };

  // ---- values

  const zero = (o: number, z: number) => {
    if ((scanLeft -= z - o) < 0) return false;
    for (let i = o; i < z; i++) if (b[i]) return false;
    return true;
  };
  const space = (o: number, z: number) => by(z - o) + (zero(o, z) ? t(' · zeros', ' · sıfır') : '');
  const latin = (o: number, n: number) => r.str(o, n).replace(/[\0 ]+$/, '');
  const rev = (x: number) => (x >> 8) + '.' + hx(x & 255).slice(2).padStart(2, '0');
  const time = (o: number) => {
    const z = r.u16(o);
    const year = r.u16(o + 2);
    if (!year && !b[o + 4]) return t('not set', 'ayarlanmamış');
    const m = ((z & 0xfff) << 20) >> 20;
    const a = Math.abs(m);
    return `${year}-${pad(b[o + 4]!)}-${pad(b[o + 5]!)} ${pad(b[o + 6]!)}:${pad(b[o + 7]!)}:${pad(b[o + 8]!)}` + (z >> 12 === 1 && a <= 1440 ? ` ${m < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}${pad(a % 60)}` : '');
  };
  /** An entity identifier with the revision or system its suffix gives (UDF 2.1.5.3). */
  const regid = (o: number) => {
    const id = plain(latin(o + 1, 23));
    if (!id) return t('none', 'yok');
    if (/^\*(OSTA )?UDF /.test(id)) return `${id} · UDF ${rev(r.u16(o + 24))}`;
    const os = ['', 'DOS', 'OS/2', 'Mac OS', 'UNIX', 'Windows 9x', 'Windows NT', 'OS/400', 'BeOS', 'Windows CE'][b[o + 24]!];
    return id[0] === '*' && os ? `${id} · ${os}` : id;
  };
  const charset = (o: number) => `CS${b[o]} · ${latin(o + 1, 63)}`;
  const extent = (o: number) => (r.u32(o) ? t(`${by(r.u32(o))} at sector ${r.u32(o + 4)}`, `${r.u32(o + 4)}. sektörde ${by(r.u32(o))}`) : t('none', 'yok'));
  const AD_TYPES = ['', t('allocated, not recorded', 'ayrılmış, yazılmamış'), t('not allocated', 'ayrılmamış'), t('more descriptors', 'tanımlayıcıların devamı')];
  const adText = (a: Ad) => (a.n ? t(`${by(a.n)} at block ${a.lbn}, partition ${a.part}`, `${a.part}. bölüm, ${a.lbn}. blokta ${by(a.n)}`) + (a.type ? ` · ${AD_TYPES[a.type]}` : '') : t('none', 'yok'));
  const longAd = (o: number, v = r): Ad => ({ type: v.u32(o) >>> 30, n: v.u32(o) & 0x3fffffff, lbn: v.u32(o + 4), part: v.u16(o + 8) });

  // ---- records

  /** Fields one after another from o: size, kind, name, value at an offset and description. */
  type F = [number, Kind, string, ((o: number) => unknown)?, string?, Bit[]?];
  const rec = (o: number, fs: F[]) => {
    for (const [n, k, name, val, desc, bits] of fs) {
      if (o >= len) break;
      const v = o + n > len ? by(n) : val ? val(o) : n === 1 ? b[o] : n === 2 ? r.u16(o) : n === 4 ? r.u32(o) : n === 8 ? r.big(o) : by(n);
      B.add(o, n, k, name, v, desc);
      if (bits) B.bits(bits);
      o += n;
    }
    return o;
  };
  const RES = t('Reserved', 'Ayrılmış');
  const res = (n: number): F => [n, 'dat', RES, () => by(n)];
  const seqNo: F = [4, 'hdr', t('Volume descriptor sequence number', 'Birim tanımlayıcı sıra numarası'), undefined, t('Of two descriptors of the same kind, the one with the higher number prevails.', 'Aynı türden iki tanımlayıcıdan numarası büyük olan geçerlidir.')];

  /** Whether the CRC in the tag at o matches; undefined when too much was already checked. */
  const crcOk = (o: number, max = len) => {
    const n = r.u16(o + 10);
    if (n > max - 16 || o + 16 + n > len) return false;
    if ((crcLeft -= n) < 0) return undefined;
    return crc16(b, o + 16, n) === r.u16(o + 8);
  };
  const verdict = (ok: boolean | undefined) => (ok === undefined ? '' : ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR'));
  /** The 16-byte descriptor tag at o; `where` is the sector or block it should name. */
  const tag = (o: number, where: number, max?: number) => {
    if (o + 16 > len) return B.add(o, 16, 'sig', t('Descriptor tag', 'Tanımlayıcı etiketi'), by(16));
    const id = r.u16(o);
    B.add(o, 2, 'sig', t('Tag identifier', 'Etiket kimliği'), `${id} · ${names[id] ?? t('Sparing table', 'Yedekleme tablosu')}`, t('The number that says which descriptor this is.', 'Bunun hangi tanımlayıcı olduğunu söyleyen sayı.'));
    B.add(o + 2, 2, 'hdr', t('Descriptor version', 'Tanımlayıcı sürümü'), r.u16(o + 2), t('2 on volumes with NSR02, 3 on volumes with NSR03.', 'NSR02 taşıyan birimlerde 2, NSR03 taşıyanlarda 3.'));
    const sum = tagSum(b, o) === b[o + 4];
    B.add(o + 4, 1, 'chk', t('Tag checksum', 'Etiket sağlaması'), hx(b[o + 4]!) + verdict(sum), t('Sum of the other 15 bytes of the tag, modulo 256.', 'Etiketin öteki 15 byte’ının toplamı, mod 256.'));
    if (!sum) B.bad();
    B.add(o + 5, 1, 'hdr', RES, b[o + 5]);
    B.add(o + 6, 2, 'hdr', t('Tag serial number', 'Etiket seri numarası'), r.u16(o + 6), t('Tells the descriptors of this formatting from those an earlier one left behind.', 'Bu biçimlendirmenin tanımlayıcılarını öncekinden kalanlardan ayırır.'));
    const ok = crcOk(o, max);
    B.add(o + 8, 2, 'chk', t('Descriptor CRC', 'Tanımlayıcı CRC’si'), hx(r.u16(o + 8)) + verdict(ok), t('CRC-16 with the polynomial 0x1021 over the bytes after the tag.', 'Etiketten sonraki byte’ların 0x1021 polinomlu CRC-16 değeri.'));
    if (ok === false) B.bad();
    B.add(o + 10, 2, 'len', t('CRC length', 'CRC uzunluğu'), by(r.u16(o + 10)));
    const loc = r.u32(o + 12);
    B.add(o + 12, 4, 'len', t('Tag location', 'Etiket konumu'), loc, t('The sector, or inside a partition the logical block, this descriptor is in. A copy found elsewhere is not valid.', 'Bu tanımlayıcının bulunduğu sektör; bölüm içindeyse mantıksal blok. Başka yerde bulunan bir kopya geçerli değildir.'));
    if (loc !== where) B.bad();
    return o + 16;
  };
  /** Zeros or leftovers from o to the end of its sector or block. */
  const padTo = (o: number, unit: number, from: number, name = t('Sector padding', 'Sektör dolgusu')) => {
    const z = Math.min(from + Math.ceil((o - from) / unit) * unit, len);
    if (z > o) B.add(o, z - o, 'dat', name, space(o, z));
    return z;
  };
  /** True when a descriptor of this number starts at o; a tag with a wrong checksum counts when it names its own place. */
  const isTag = (o: number, ids: (id: number) => boolean, where?: number) => o >= 0 && o + 16 <= len && ids(r.u16(o)) && (tagSum(b, o) === b[o + 4] || r.u32(o + 12) === where);
  /** Marks the block at o, where another descriptor puts a structure that does not stand there. */
  const missing = (o: number, unit: number, name: string) => {
    if (o < 0 || o >= len) return;
    B.group(name);
    B.add(o, Math.min(unit, len - o), 'dat', name, t('not found', 'bulunamadı'), t('Another descriptor puts this structure here, but no descriptor of that kind stands here.', 'Bir başka tanımlayıcı bu yapının burada olduğunu söylüyor, ama burada bu türden bir tanımlayıcı yok.'));
    B.bad('warn');
  };

  // ---- the volume

  const boot = Math.min(VRA, len);
  B.group(t('System area', 'Sistem alanı'));
  B.add(0, boot, 'dat', t('System area', 'Sistem alanı'), space(0, boot), t('The first 32,768 bytes. The volume recognition sequence starts after them, and UDF does not say what they hold.', 'İlk 32.768 byte. Birim tanıma dizisi bunlardan sonra başlar; UDF burada ne olduğunu söylemez.'));

  const found = findAnchor(b);
  const S = found?.S ?? 2048;
  const T: Tour = { vrs: [], S, blk: S, anchor: found ? found.s * S : -1, lvid: -1, parts: [], meta: -1, vat: -1, fsd: -1, root: -1, rootRuns: [], fids: [], others: [] };

  const vsz = Math.max(S, 2048);
  for (let o = VRA, i = 0; i < 64; i++, o += vsz) {
    // without an anchor the sector size is not known; a sequence with 4096-byte sectors leaves every other 2048 bytes empty
    if (!vsd(b, o) && !found && vsd(b, o + 2048)) o += 2048;
    const id = vsd(b, o);
    if (!id) break;
    T.vrs.push({ o, id });
    B.group(t('Volume recognition sequence', 'Birim tanıma dizisi'));
    rec(o, [
      [1, 'hdr', t('Structure type', 'Yapı türü')],
      [5, 'sig', t('Standard identifier', 'Standart tanımlayıcı'), () => id, ({
        BEA01: t('Opens the extended area of the recognition sequence.', 'Tanıma dizisinin genişletilmiş alanını açar.'),
        NSR02: t('The volume follows part 3 of ECMA-167, second edition: UDF 1.02 and 1.50.', 'Birim ECMA-167’nin ikinci baskısının 3. kısmına uyar: UDF 1.02 ve 1.50.'),
        NSR03: t('The volume follows part 3 of ECMA-167, third edition: UDF 2.00 and later.', 'Birim ECMA-167’nin üçüncü baskısının 3. kısmına uyar: UDF 2.00 ve sonrası.'),
        TEA01: t('Closes the extended area.', 'Genişletilmiş alanı kapatır.'),
        BOOT2: t('Boot descriptor: where a boot loader is.', 'Önyükleme tanımlayıcısı: bir önyükleyicinin yeri.'),
      } as Record<string, string>)[id]],
      [1, 'hdr', t('Structure version', 'Yapı sürümü')],
      [2041, 'dat', t('Structure data', 'Yapı verisi'), (p) => space(p, p + 2041)],
    ]);
    padTo(o + 2048, vsz, o);
  }
  if (!found) {
    const p = Math.min(T.vrs.length ? T.vrs.at(-1)!.o + 2048 : boot, len);
    if (len < 257 * 2048) B.short(len);
    if (p < len) {
      B.group(t('Unread volume', 'Okunmayan birim'));
      B.add(p, len - p, 'dat', t('Volume without an anchor', 'Çapası olmayan birim'), t(`${by(len - p)} · no anchor found`, `${by(len - p)} · çapa bulunamadı`), t('No valid anchor volume descriptor pointer stands in sector 256, in the last sector or 256 sectors before it, for sectors of 512 to 4096 bytes. Without one nothing says where the volume is described.', '512-4096 byte’lık sektörler için 256. sektörde, son sektörde ya da ondan 256 sektör önce geçerli bir çapa birim tanımlayıcı işaretçisi yok. O olmadan birimin nerede tanımlandığı bilinemez.'));
      B.bad();
    }
    tour(b, B, T);
    return;
  }

  const anchor = (s: number) => {
    const o = s * S;
    B.group(`${names[2]} · ${t(`sector ${s}`, `sektör ${s}`)}`);
    tag(o, s, S);
    const past = (p: number) => r.u32(p) > 0 && r.u32(p + 4) * S + r.u32(p) > len && B.bad(true);
    rec(o + 16, [[8, 'len', t('Main volume descriptor sequence', 'Ana birim tanımlayıcı dizisi'), extent, t('Length in bytes and first sector.', 'Byte olarak uzunluk ve ilk sektör.')]]);
    past(o + 16);
    rec(o + 24, [[8, 'len', t('Reserve volume descriptor sequence', 'Yedek birim tanımlayıcı dizisi'), extent, t('A second copy of the same descriptors, for when the main one cannot be read.', 'Ana dizi okunamadığında kullanılan, aynı tanımlayıcıların ikinci kopyası.')]]);
    past(o + 24);
    padTo(rec(o + 32, [res(480)]), S, o);
  };
  anchor(found.s);

  const vol = (o: number, id: number) => {
    const ident: F = [32, 'str', t('Implementation identifier', 'Uygulama tanımlayıcısı'), regid, t('The program that wrote this descriptor.', 'Bu tanımlayıcıyı yazan program.')];
    const cset = (name: string): F => [64, 'str', name, charset];
    if (id === 1)
      return rec(o, [
        seqNo, [4, 'hdr', t('Primary volume descriptor number', 'Birincil birim tanımlayıcı numarası')],
        [32, 'str', t('Volume identifier', 'Birim tanımlayıcısı'), (p) => dstr(b, p, 32), t('The name of the volume.', 'Birimin adı.')],
        [2, 'hdr', t('Volume sequence number', 'Birim sıra numarası')], [2, 'hdr', t('Maximum volume sequence number', 'En büyük birim sıra numarası')],
        [2, 'hdr', t('Interchange level', 'Değişim düzeyi')], [2, 'hdr', t('Maximum interchange level', 'En yüksek değişim düzeyi')],
        [4, 'hdr', t('Character set list', 'Karakter kümesi listesi'), (p) => hx(r.u32(p))], [4, 'hdr', t('Maximum character set list', 'En geniş karakter kümesi listesi'), (p) => hx(r.u32(p))],
        [128, 'str', t('Volume set identifier', 'Birim kümesi tanımlayıcısı'), (p) => plain(dstr(b, p, 128)), t('Names the set of volumes this one belongs to; UDF asks for a value that no other set has.', 'Bu birimin ait olduğu birim kümesini adlandırır; UDF başka hiçbir kümede olmayan bir değer ister.')],
        cset(t('Descriptor character set', 'Tanımlayıcı karakter kümesi')), cset(t('Explanatory character set', 'Açıklama karakter kümesi')),
        [8, 'len', t('Volume abstract', 'Birim özeti'), extent], [8, 'len', t('Volume copyright notice', 'Birim telif bildirimi'), extent],
        [32, 'str', t('Application identifier', 'Program tanımlayıcısı'), regid], [12, 'hdr', t('Recording time', 'Kayıt zamanı'), time], ident,
        [64, 'dat', t('Implementation use', 'Uygulama kullanımı')], [4, 'len', t('Predecessor sequence location', 'Önceki dizinin konumu')],
        [2, 'hdr', t('Flags', 'Bayraklar'), (p) => hx(r.u16(p)), '', [{ at: 0, name: t('Common volume set identifier', 'Ortak birim kümesi tanımlayıcısı') }]], res(22),
      ]);
    if (id === 4)
      return rec(o, [
        seqNo, [32, 'str', t('Implementation identifier', 'Uygulama tanımlayıcısı'), regid, t('*UDF LV Info: the rest is the information UDF defines about the logical volume.', '*UDF LV Info: kalanı, UDF’nin mantıksal birim için tanımladığı bilgidir.')],
        ...(at(b, o + 5, '*UDF LV Info')
          ? ([cset(t('Character set', 'Karakter kümesi')), [128, 'str', t('Logical volume identifier', 'Mantıksal birim tanımlayıcısı'), (p) => dstr(b, p, 128)],
              ...[1, 2, 3].map((i): F => [36, 'str', t(`Volume information ${i}`, `Birim bilgisi ${i}`), (p) => dstr(b, p, 36), t('Free text, such as the owner or a contact.', 'Sahip ya da iletişim bilgisi gibi serbest metin.')]),
              ident, [128, 'dat', t('Implementation use', 'Uygulama kullanımı')]] as F[])
          : ([[460, 'dat', t('Implementation use', 'Uygulama kullanımı')]] as F[])),
      ]);
    if (id === 5) {
      const p = rec(o, [
        seqNo, [2, 'hdr', t('Partition flags', 'Bölüm bayrakları'), (p) => hx(r.u16(p)), '', [{ at: 0, name: t('Volume space allocated', 'Birim alanı ayrılmış') }]],
        [2, 'hdr', t('Partition number', 'Bölüm numarası'), undefined, t('The partition maps of the logical volume refer to the partition by this number.', 'Mantıksal birimin bölüm eşlemeleri bölümü bu numarayla anar.')],
        [32, 'str', t('Partition contents', 'Bölüm içeriği'), (p) => plain(latin(p + 1, 23)), t('+NSR02 or +NSR03: the partition holds an ECMA-167 file system.', '+NSR02 ya da +NSR03: bölüm bir ECMA-167 dosya sistemi taşır.')],
        // the partition header descriptor (ECMA-167 4/14.3): five short allocation descriptors
        ...[t('Unallocated space table', 'Ayrılmamış alan tablosu'), t('Unallocated space bitmap', 'Ayrılmamış alan bit eşlemi'), t('Partition integrity table', 'Bölüm bütünlük tablosu'), t('Freed space table', 'Boşaltılmış alan tablosu'), t('Freed space bitmap', 'Boşaltılmış alan bit eşlemi')]
          .map((name): F => [8, 'len', name, (p) => (r.u32(p) ? t(`${by(r.u32(p) & 0x3fffffff)} at block ${r.u32(p + 4)}`, `${r.u32(p + 4)}. blokta ${by(r.u32(p) & 0x3fffffff)}`) : t('none', 'yok'))]),
        res(88),
        [4, 'hdr', t('Access type', 'Erişim türü'), (p) => `${r.u32(p)} · ${[t('not specified', 'belirtilmemiş'), t('read only', 'salt okunur'), t('write once', 'bir kez yazılır'), t('rewritable', 'yeniden yazılabilir'), t('overwritable', 'üzerine yazılabilir')][r.u32(p)] ?? '?'}`],
        [4, 'len', t('Partition starting location', 'Bölümün başlangıç konumu'), (p) => t(`sector ${r.u32(p)} (${hx(r.u32(p) * S)})`, `sektör ${r.u32(p)} (${hx(r.u32(p) * S)})`), t('Block 0 of the partition is here. Block numbers in the file system count from it.', 'Bölümün 0. bloğu buradadır. Dosya sistemindeki blok numaraları buradan sayılır.')],
      ]);
      const n = p + 4 <= len ? r.u32(p) : 0;
      const past = p + 4 <= len && (r.u32(p - 4) + n) * S > len;
      // on a write-once disc the partition is the whole blank disc, and the image ends where writing stopped
      const once = r.u32(o + 168) === 2;
      B.add(p, 4, 'len', t('Partition length', 'Bölüm uzunluğu'), t(`${n} sectors (${by(n * S)})`, `${n} sektör (${by(n * S)})`), past && once ? t('A write-once disc: the partition covers the whole disc, and the image ends at the last block written.', 'Bir kez yazılan disk: bölüm diskin tamamını kapsar, kalıp ise yazılan son blokta biter.') : '');
      if (past && !once) B.bad(true);
      return rec(p + 4, [ident, [128, 'dat', t('Implementation use', 'Uygulama kullanımı')], res(156)]);
    }
    if (id === 6) {
      let p = rec(o, [
        seqNo, cset(t('Descriptor character set', 'Tanımlayıcı karakter kümesi')),
        [128, 'str', t('Logical volume identifier', 'Mantıksal birim tanımlayıcısı'), (p) => dstr(b, p, 128), t('The name that systems show for the volume.', 'Sistemlerin birim için gösterdiği ad.')],
        [4, 'len', t('Logical block size', 'Mantıksal blok boyutu'), (p) => by(r.u32(p))],
        [32, 'str', t('Domain identifier', 'Alan tanımlayıcısı'), regid, t('*OSTA UDF Compliant, with the UDF revision in its suffix.', '*OSTA UDF Compliant ve ekinde UDF sürümü.')],
        [16, 'len', t('File set descriptor location', 'Dosya kümesi tanımlayıcısının konumu'), (p) => adText(longAd(p)), t('Where the file system starts: a partition map number and a block in that partition.', 'Dosya sisteminin başladığı yer: bir bölüm eşlemesi numarası ve o bölümdeki blok.')],
        [4, 'len', t('Map table length', 'Eşleme tablosu uzunluğu'), (p) => by(r.u32(p))], [4, 'len', t('Number of partition maps', 'Bölüm eşlemesi sayısı')], ident,
        [128, 'dat', t('Implementation use', 'Uygulama kullanımı')], [8, 'len', t('Integrity sequence', 'Bütünlük dizisi'), extent, t('Where the logical volume integrity descriptors are.', 'Mantıksal birim bütünlük tanımlayıcılarının yeri.')],
      ]);
      for (const [q, n] of mapsOf(o - 16)) {
        const id = latin(q + 5, 23);
        if (b[q] === 1 && n === 6) p = rec(q, [[1, 'hdr', t('Partition map type', 'Bölüm eşlemesi türü'), () => t('1 · physical partition', '1 · fiziksel bölüm')], [1, 'len', t('Partition map length', 'Bölüm eşlemesi uzunluğu')], [2, 'hdr', t('Volume sequence number', 'Birim sıra numarası')], [2, 'hdr', t('Partition number', 'Bölüm numarası')]]);
        else if (b[q] === 2 && n === 64)
          p = rec(q, [
            [1, 'hdr', t('Partition map type', 'Bölüm eşlemesi türü'), () => t('2 · identified by name', '2 · adıyla tanınır')], [1, 'len', t('Partition map length', 'Bölüm eşlemesi uzunluğu')], res(2),
            [32, 'str', t('Partition type identifier', 'Bölüm türü tanımlayıcısı'), regid, t('*UDF Virtual, Sparable or Metadata Partition: block numbers go through a table before they lead to a sector.', '*UDF Virtual, Sparable ya da Metadata Partition: blok numaraları bir sektöre ulaşmadan önce bir tablodan geçer.')],
            [2, 'hdr', t('Volume sequence number', 'Birim sıra numarası')], [2, 'hdr', t('Partition number', 'Bölüm numarası')],
            ...(id.startsWith('*UDF Sparable')
              ? ([[2, 'len', t('Packet length', 'Paket uzunluğu'), (p) => t(`${r.u16(p)} blocks`, `${r.u16(p)} blok`)], [1, 'len', t('Number of sparing tables', 'Yedekleme tablosu sayısı')], res(1), [4, 'len', t('Size of each sparing table', 'Her yedekleme tablosunun boyutu'), (p) => by(r.u32(p))], [16, 'len', t('Locations of sparing tables', 'Yedekleme tablolarının konumları'), (p) => [0, 4, 8, 12].map((i) => r.u32(p + i)).slice(0, Math.min(4, b[p - 6]!)).join(', ')]] as F[])
              : id.startsWith('*UDF Metadata')
                ? ([[4, 'len', t('Metadata file location', 'Meta veri dosyasının konumu'), (p) => t(`block ${r.u32(p)}`, `blok ${r.u32(p)}`)], [4, 'len', t('Metadata mirror file location', 'Meta veri ayna dosyasının konumu'), (p) => t(`block ${r.u32(p)}`, `blok ${r.u32(p)}`)], [4, 'len', t('Metadata bitmap file location', 'Meta veri bit eşlemi dosyasının konumu'), (p) => (r.u32(p) === NONE ? t('none', 'yok') : t(`block ${r.u32(p)}`, `blok ${r.u32(p)}`))], [4, 'len', t('Allocation unit size', 'Ayırma birimi boyutu'), (p) => t(`${r.u32(p)} blocks`, `${r.u32(p)} blok`)], [2, 'len', t('Alignment unit size', 'Hizalama birimi boyutu'), (p) => t(`${r.u16(p)} blocks`, `${r.u16(p)} blok`)], [1, 'hdr', t('Metadata flags', 'Meta veri bayrakları'), (p) => hx(b[p]!), '', [{ at: 0, name: t('Duplicate metadata', 'Kopyalı meta veri'), desc: t('The mirror file has blocks of its own instead of sharing those of the metadata file.', 'Ayna dosyasının blokları meta veri dosyasıyla ortak değil, kendine aittir.') }]], res(5)] as F[])
                : [res(24)]),
          ]);
        else B.add(q, n, 'dat', t('Partition map', 'Bölüm eşlemesi'), t(`type ${b[q]}, ${by(n)}`, `tür ${b[q]}, ${by(n)}`)), (p = q + n);
      }
      return p;
    }
    if (id === 7) {
      const p = rec(o, [seqNo, [4, 'len', t('Number of allocation descriptors', 'Ayırma tanımlayıcısı sayısı')]]);
      const n = Math.min(p <= len ? r.u32(p - 4) : 0, Math.floor((S * 128) / 8), Math.max(0, Math.floor((len - p) / 8)));
      for (let i = 0; i < n; i++) B.add(p + i * 8, 8, 'len', t(`Unallocated extent ${i + 1}`, `Ayrılmamış kapsam ${i + 1}`), extent(p + i * 8), i ? '' : t('Sectors that belong to no partition and are free to use.', 'Hiçbir bölüme ait olmayan, kullanıma açık sektörler.'));
      return p + n * 8;
    }
    if (id === 3) return rec(o, [seqNo, [8, 'len', t('Next sequence extent', 'Sonraki dizi kapsamı'), extent], res(484)]);
    if (id === 9) {
      const p = rec(o, [
        [12, 'hdr', t('Recording time', 'Kayıt zamanı'), time],
        [4, 'hdr', t('Integrity type', 'Bütünlük türü'), (p) => `${r.u32(p)} · ${r.u32(p) === 1 ? t('close', 'kapalı') : r.u32(p) ? '?' : t('open', 'açık')}`, t('Close: the last writer finished and left the volume in order. Open: it was in use, or the disc is still open for writing.', 'Kapalı: son yazan işini bitirmiş ve birimi düzenli bırakmış. Açık: birim kullanımdaymış ya da disk hâlâ yazmaya açık.')],
        [8, 'len', t('Next integrity extent', 'Sonraki bütünlük kapsamı'), extent], [8, 'hdr', t('Next unique ID', 'Sonraki benzersiz kimlik'), undefined, t('The number the next new file or directory gets.', 'Bir sonraki yeni dosyanın ya da dizinin alacağı numara.')], res(24),
        [4, 'len', t('Number of partitions', 'Bölüm sayısı')], [4, 'len', t('Length of implementation use', 'Uygulama kullanımının uzunluğu'), (p) => by(r.u32(p))],
      ]);
      const n = Math.min(p <= len ? r.u32(p - 8) : 0, Math.floor((S - 80) / 8));
      const u = p <= len ? Math.min(r.u32(p - 4), S - 80 - n * 8) : 0;
      const each = (name: (i: number) => string, desc: string) => Array.from({ length: n }, (_, i): F => [4, 'len', name(i), (p) => (r.u32(p) === NONE ? t('not specified', 'belirtilmemiş') : t(`${r.u32(p)} blocks`, `${r.u32(p)} blok`)), i ? '' : desc]);
      return rec(p, [
        ...each((i) => t(`Free space of partition ${i}`, `${i}. bölümün boş alanı`), t('Blocks free when the volume was last closed.', 'Birim en son kapatıldığında boş olan bloklar.')),
        ...each((i) => t(`Size of partition ${i}`, `${i}. bölümün boyutu`), ''),
        ...(u >= 46 ? ([[32, 'str', t('Implementation identifier', 'Uygulama tanımlayıcısı'), regid], [4, 'len', t('Number of files', 'Dosya sayısı')], [4, 'len', t('Number of directories', 'Dizin sayısı')], ...[t('Minimum UDF read revision', 'Okumak için en düşük UDF sürümü'), t('Minimum UDF write revision', 'Yazmak için en düşük UDF sürümü'), t('Maximum UDF write revision', 'Yazılan en yüksek UDF sürümü')].map((name): F => [2, 'hdr', name, (p) => rev(r.u16(p))]), ...(u > 46 ? [[u - 46, 'dat', t('Implementation use', 'Uygulama kullanımı')] as F] : [])] as F[]) : u ? ([[u, 'dat', t('Implementation use', 'Uygulama kullanımı')]] as F[]) : []),
      ]);
    }
    return rec(o, [res(496)]);
  };
  /** The partition maps of the logical volume descriptor at o, as [offset, length]. */
  function mapsOf(o: number) {
    const out: Runs = [];
    if (o + 440 > len) return out;
    const z = Math.min(o + 440 + r.u32(o + 264), o + 65536, len);
    for (let p = o + 440, i = Math.min(r.u32(o + 268), 256); i > 0 && p + 2 <= z && b[p + 1]! >= 2 && p + b[p + 1]! <= z; i--) {
      out.push([p, b[p + 1]!]);
      p += b[p + 1]!;
    }
    return out;
  }

  /** Descriptors 1 to 9 of a sequence, extent after extent, each at the start of a sector. */
  const seen = new Set<number>([found.s]);
  /** What sequences leave after their last descriptor, as [start, end, a required descriptor is missing]. */
  const idle: [number, number, boolean][] = [];
  /** Names those sectors once all else is read: some programs give an extent that runs into the partition. */
  const leftovers = () => {
    for (const [a, y, lost] of idle) for (const [o, z] of within(holes(), a, y)) {
      B.group(t('Unused descriptor sectors', 'Kullanılmayan tanımlayıcı sektörleri'));
      B.add(o, z - o, 'dat', t('Unused descriptor sectors', 'Kullanılmayan tanımlayıcı sektörleri'), space(o, z), t('Sectors of the sequence after its last descriptor, kept free for new ones.', 'Dizinin son tanımlayıcısından sonra gelen, yenileri için boş tutulan sektörler.'));
      if (lost) B.bad('warn');
    }
  };
  const sequence = (loc: number, n: number, name: string, lacks = (_: Vds) => false): Vds => {
    const v: Vds = { pvd: -1, lvd: -1, iuvd: -1, pds: new Map(), end: -1 };
    const newer = (o: number, old: number | undefined) => old === undefined || old < 0 || r.u32(o + 16) >= r.u32(old + 16);
    for (let hop = 0; n && hop < MAX_HOPS; hop++) {
      const z = loc + Math.ceil(n / S);
      let next: [number, number] | undefined;
      let s = loc;
      let done = false;
      while (s < z && !done && !seen.has(s) && isTag(s * S, (x) => x >= 1 && x <= 9 && x !== 2, s)) {
        const o = s * S;
        const id = r.u16(o);
        seen.add(s);
        B.group(`${names[id]} · ${name}`);
        tag(o, s);
        const p = vol(o + 16, id);
        s = Math.max(s + 1, Math.ceil(padTo(p, S, o) / S));
        if (o + 512 > len) continue;
        if (id === 1 && newer(o, v.pvd)) v.pvd = o;
        if (id === 6 && newer(o, v.lvd)) v.lvd = o;
        if (id === 4) v.iuvd = o;
        if (id === 5 && newer(o, v.pds.get(r.u16(o + 22)))) v.pds.set(r.u16(o + 22), o);
        if (id === 9) {
          T.lvid = o;
          if (r.u32(o + 32)) next = [r.u32(o + 36), r.u32(o + 32)];
        }
        if (id === 3) [next, done] = [[r.u32(o + 24), r.u32(o + 20)], true];
        if (id === 8) [v.end, done] = [o, true];
      }
      if (s < z && s * S < len && !seen.has(s)) idle.push([s * S, Math.min(z * S, len), !next && lacks(v)]);
      if (!next) break;
      [loc, n] = next;
    }
    return v;
  };
  const ao = found.s * S;
  const partial = (v: Vds) => v.pvd < 0 || v.lvd < 0 || !v.pds.size;
  const main = sequence(r.u32(ao + 20), r.u32(ao + 16), t('main sequence', 'ana dizi'), partial);
  const spare = sequence(r.u32(ao + 28), r.u32(ao + 24), t('reserve sequence', 'yedek dizi'), partial);
  const v = main.lvd >= 0 && main.pds.size ? main : spare;
  T.main = v;
  if (v.lvd < 0 || !v.pds.size) {
    B.group(t('Unread volume', 'Okunmayan birim'));
    if (r.u32(ao + 20) * S >= len) B.short(len);
    leftovers();
    copies([]);
    for (const [o, z] of holes()) {
      B.add(o, z - o, 'dat', t('Volume without a description', 'Tanımı olmayan birim'), space(o, z), t('Neither descriptor sequence gives both a partition and a logical volume, so the file system cannot be found.', 'Tanımlayıcı dizilerinin hiçbiri hem bir bölüm hem bir mantıksal birim vermiyor; dosya sistemi bulunamaz.'));
      B.bad();
    }
    tour(b, B, T);
    return;
  }

  const lo = v.lvd;
  const lbs = r.u32(lo + 212);
  const blk = lbs >= 512 && lbs <= 65536 && !(lbs & (lbs - 1)) ? lbs : S;
  T.blk = blk;
  sequence(r.u32(lo + 436), r.u32(lo + 432), t('integrity sequence', 'bütünlük dizisi'));

  // ---- partitions

  const physical = (num: number): Part => {
    const p = v.pds.get(num);
    return { num, kind: p === undefined ? '?' : '1', o: p === undefined ? 0 : r.u32(p + 188) * S, blocks: p === undefined ? 0 : Math.floor((r.u32(p + 192) * S) / blk) };
  };
  const parts = T.parts;
  const later: [Part, number][] = [];
  for (const [q, n] of mapsOf(lo)) {
    if (b[q] === 1 && n === 6) parts.push(physical(r.u16(q + 4)));
    else if (b[q] === 2 && n === 64) {
      const id = latin(q + 5, 23);
      const p = physical(r.u16(q + 38));
      if (id.startsWith('*UDF Sparable')) {
        p.kind = 'sparable';
        p.packet = r.u16(q + 40) || 32;
        p.spared = new Map();
        for (let i = 0; i < Math.min(4, b[q + 42]!); i++) sparing(p, r.u32(q + 48 + i * 4), r.u32(q + 44), i);
      } else if (id.startsWith('*UDF Virtual')) p.kind = 'virtual';
      else if (id.startsWith('*UDF Metadata')) p.kind = 'metadata';
      else p.kind = '?';
      if (p.kind === 'virtual' || p.kind === 'metadata') later.push([p, q]);
      parts.push(p);
    } else parts.push({ num: -1, kind: '?', o: 0, blocks: 0 });
  }
  for (const [p] of later) p.base = parts.find((x) => (x.kind === '1' || x.kind === 'sparable') && x.num === p.num) ?? physical(p.num);
  const ground = [...v.pds.keys()].map((num) => parts.find((x) => (x.kind === '1' || x.kind === 'sparable') && x.num === num) ?? physical(num));

  /** Where block n of a partition is, and how many blocks from there on lie in a row; undefined when it is nowhere. */
  function place(p: Part, n: number): [number, number] | undefined {
    if (p.kind === '?') return;
    if (p.kind === 'virtual') {
      const x = p.vat?.[n];
      const w = x === undefined || x === NONE ? undefined : place(p.base!, x);
      return w && [w[0], 1];
    }
    if (p.kind === 'metadata') {
      const runs = p.runs ?? [];
      let [a, z] = [0, runs.length];
      while (a < z) {
        const m = (a + z) >> 1;
        if (runs[m]!.first <= n) a = m + 1;
        else z = m;
      }
      const x = runs[a - 1];
      const skip = x ? (n - x.first) * blk : 0;
      return x && skip < x.n ? [x.o + skip, Math.ceil((x.n - skip) / blk)] : undefined;
    }
    if (n >= p.blocks) return;
    if (p.packet && p.spared!.size) {
      const k = n - (n % p.packet);
      const to = p.spared!.get(k);
      return [to === undefined ? p.o + n * blk : to * S + (n - k) * blk, p.packet - (n - k)];
    }
    return [p.o + n * blk, p.blocks - n];
  }
  /** The bytes of an extent, in runs; `whole` is false when a part of it is nowhere. */
  const runsOf = (a: Ad): { runs: Runs; whole: boolean } => {
    const runs: Runs = [];
    const p = parts[a.part];
    let { n, lbn } = a;
    while (p && n > 0 && work-- > 0) {
      const w = place(p, lbn);
      if (!w) break;
      const k = Math.min(n, w[1] * blk);
      const u = runs.at(-1);
      if (u && u[0] + u[1] === w[0]) u[1] += k;
      else runs.push([w[0], k]);
      n -= k;
      lbn += w[1];
    }
    if (work <= 0) stop();
    return { runs, whole: n <= 0 };
  };
  const first = (a: Ad) => (parts[a.part] ? place(parts[a.part]!, a.lbn)?.[0] ?? -1 : -1);

  /** A sparing table (UDF 2.2.12): packets that were moved, and the sectors that replace them. */
  function sparing(p: Part, s: number, n: number, i: number) {
    const o = s * S;
    const name = t(`Sparing table ${i + 1}`, `Yedekleme tablosu ${i + 1}`);
    if (o + 56 > len || !at(b, o + 17, '*UDF Sparing Table')) return missing(o, S, name);
    B.group(name);
    tag(o, s);
    let q = rec(o + 16, [[32, 'str', t('Sparing identifier', 'Yedekleme tanımlayıcısı'), regid], [2, 'len', t('Reallocation table length', 'Yeniden ayırma tablosu uzunluğu')], res(2), [4, 'hdr', t('Sequence number', 'Sıra numarası')]]);
    const z = Math.min(q + r.u16(o + 48) * 8, o + Math.max(n, 56), len);
    for (let k = 1; q + 8 <= z; q += 8, k++) {
      const from = r.u32(q);
      if (from < 0xfffffff0 && !p.spared!.has(from)) p.spared!.set(from, r.u32(q + 4));
      B.add(q, 8, 'len', t(`Map entry ${k}`, `Eşleme kaydı ${k}`), from === NONE ? t(`free, sector ${r.u32(q + 4)}`, `boş, sektör ${r.u32(q + 4)}`) : from >= 0xfffffff0 ? t(`defective, sector ${r.u32(q + 4)}`, `kusurlu, sektör ${r.u32(q + 4)}`) : t(`block ${from} is at sector ${r.u32(q + 4)}`, `blok ${from}, ${r.u32(q + 4)}. sektörde`), k === 1 ? t('First block of a packet and the sector of its replacement.', 'Bir paketin ilk bloğu ve onun yerini alan sektör.') : '');
    }
    padTo(q, S, o);
  }

  // ---- file entries

  const isEntry = (id: number) => id === 261 || id === 266;
  const entryAt = (o: number, where?: number): Entry | undefined => {
    if (!isTag(o, isEntry, where) || o + 216 > len) return;
    const ext = r.u16(o) === 266;
    const h = o + (ext ? 216 : 176);
    const z = Math.min(o + blk, len);
    const ea = Math.min(h + r.u32(h - 8), z);
    return { o, ext, type: b[o + 27]!, form: r.u16(o + 34) & 7, size: Number(r.big(o + 56)), ea: [h, ea], ads: [ea, Math.min(ea + r.u32(h - 4), z)], ...(ext && r.u32(o + 152) ? { streams: longAd(o + 152) } : {}) };
  };
  const chained = new Set<number>();
  const known = new Map<number, Ad[]>();
  /** The extents of a file, through the descriptors that continue its list elsewhere. */
  const extents = (e: Entry, part: number): Ad[] => {
    const old = known.get(e.o);
    if (old) return old;
    const out: Ad[] = [];
    known.set(e.o, out);
    const w = AD_SIZE[e.form];
    if (!w) return out;
    let [p, z] = e.ads;
    while (p + w <= z && work-- > 0) {
      const a = w === 8 ? { ...longAd(p), part } : longAd(w === 20 ? p + 8 : p);
      if (w === 20) [a.type, a.n] = [r.u32(p) >>> 30, r.u32(p) & 0x3fffffff];
      if (!a.n) break;
      p += w;
      if (a.type !== 3) {
        out.push(a);
        continue;
      }
      const o = first(a);
      if (chained.has(o) || !isTag(o, (x) => x === 258) || o + 24 > len) break;
      chained.add(o);
      B.group(names[258]!);
      tag(o, a.lbn, blk);
      const q = rec(o + 16, [[4, 'len', t('Previous allocation extent', 'Önceki ayırma kapsamı')], [4, 'len', t('Length of allocation descriptors', 'Ayırma tanımlayıcılarının uzunluğu'), (p) => by(r.u32(p))]]);
      [p, z] = [q, Math.min(q + r.u32(q - 4), o + blk, len)];
      mapAds(p, z, w, part);
      padTo(z, blk, o, t('Block padding', 'Blok dolgusu'));
    }
    return out;
  };
  /** One field for each allocation descriptor from p to z. */
  function mapAds(p: number, z: number, w: number, part: number) {
    for (let i = 1; p + w <= z; p += w, i++) {
      const a = w === 8 ? { ...longAd(p), part } : longAd(w === 20 ? p + 8 : p);
      if (w === 20) [a.type, a.n] = [r.u32(p) >>> 30, r.u32(p) & 0x3fffffff];
      B.add(p, w, 'len', t(`Allocation descriptor ${i}`, `Ayırma tanımlayıcısı ${i}`), adText(a), i > 1 ? '' : [t('Short form: length and block in this partition.', 'Kısa biçim: uzunluk ve bu bölümdeki blok.'), t('Long form: length, block, partition and 6 bytes for the program that wrote it.', 'Uzun biçim: uzunluk, blok, bölüm ve yazan programa ayrılmış 6 byte.'), t('Extended form: length, recorded length, information length, block and partition.', 'Genişletilmiş biçim: uzunluk, yazılan uzunluk, bilgi uzunluğu, blok ve bölüm.')][AD_SIZE.indexOf(w)]);
      if (!a.n || a.type === 2) continue;
      const { runs, whole } = runsOf(a);
      if (runs.some(([o, n]) => o + n > len)) B.bad(true);
      else if (!whole && !stopped) B.bad();
    }
    if (p < z) B.add(p, z - p, 'dat', t('Rest of the descriptors', 'Tanımlayıcıların kalanı'), space(p, z));
  }

  const PERMS: Bit[] = [t('Other', 'Diğer'), t('Group', 'Grup'), t('Owner', 'Sahip')].flatMap((who, i) => [t('execute', 'çalıştırma'), t('write', 'yazma'), t('read', 'okuma'), t('change attributes', 'öznitelik değiştirme'), t('delete', 'silme')].map((what, k) => ({ at: i * 5 + k, name: `${who}: ${what}` })));
  const ICB_FLAGS: Bit[] = [
    { at: 0, w: 3, name: t('Allocation descriptor form', 'Ayırma tanımlayıcısı biçimi'), vals: { 0: t('short', 'kısa'), 1: t('long', 'uzun'), 2: t('extended', 'genişletilmiş'), 3: t('data is embedded here', 'veri burada gömülü') } },
    { at: 3, name: t('Sorted directory', 'Sıralı dizin') }, { at: 4, name: t('Not relocatable', 'Taşınamaz') }, { at: 5, name: t('Archive', 'Arşiv') }, { at: 6, name: 'Setuid' }, { at: 7, name: 'Setgid' }, { at: 8, name: t('Sticky', 'Sabit') },
    { at: 9, name: t('Contiguous', 'Bitişik') }, { at: 10, name: t('System', 'Sistem') }, { at: 11, name: t('Transformed', 'Dönüştürülmüş') }, { at: 12, name: t('Multi-versions', 'Çok sürümlü') }, { at: 13, name: t('Stream', 'Akış') },
  ];
  const icbTag: F[] = [
    [4, 'hdr', t('Prior direct entries', 'Önceki doğrudan kayıtlar')], [2, 'hdr', t('Strategy type', 'Strateji türü'), undefined, t('4: one entry in the block. 4096: a chain of entries, for media written once.', '4: blokta tek kayıt. 4096: bir kez yazılan ortamlar için kayıt zinciri.')], [2, 'hdr', t('Strategy parameter', 'Strateji parametresi')], [2, 'hdr', t('Maximum number of entries', 'En fazla kayıt sayısı')], [1, 'hdr', RES],
    [1, 'hdr', t('File type', 'Dosya türü'), (p) => `${b[p]} · ${types[b[p]!] ?? '?'}`], [6, 'len', t('Parent ICB location', 'Üst ICB konumu'), (p) => t(`block ${r.u32(p)}, partition ${r.u16(p + 4)}`, `${r.u16(p + 4)}. bölüm, ${r.u32(p)}. blok`)],
    [2, 'hdr', t('ICB flags', 'ICB bayrakları'), (p) => hx(r.u16(p)), t('The lowest three bits say how the data is found: a list of extents, or the data right here.', 'En düşük üç bit verinin nasıl bulunacağını söyler: bir kapsam listesi ya da doğrudan buradaki veri.'), ICB_FLAGS],
  ];

  /** Maps the file entry e, which stands in block lbn of a partition. */
  const mapEntry = (e: Entry, path: string, lbn: number, part: number) => {
    const { o, ext } = e;
    B.group(t(`File entry of ${path}`, `Dosya kaydı: ${path}`));
    const z = Math.min(o + blk, len);
    const inside = e.form === 3;
    if (count > DETAIL) {
      const sum = tagSum(b, o) === b[o + 4];
      const ok = crcOk(o, blk);
      B.add(o, inside ? e.ads[0] - o : z - o, 'hdr', names[ext ? 266 : 261]!, `${types[e.type] ?? '?'} · ${by(e.size)}${verdict(sum && ok)}`);
      if (!sum || ok === false) B.bad('error');
      else if (extents(e, part).some((a) => a.type !== 2 && runsOf(a).runs.some(([o, n]) => o + n > len))) B.bad(true);
      return;
    }
    tag(o, lbn, blk);
    rec(o + 16, [
      ...icbTag,
      [4, 'hdr', t('User ID', 'Kullanıcı kimliği'), (p) => (r.u32(p) === NONE ? t('not specified', 'belirtilmemiş') : r.u32(p))], [4, 'hdr', t('Group ID', 'Grup kimliği'), (p) => (r.u32(p) === NONE ? t('not specified', 'belirtilmemiş') : r.u32(p))],
      [4, 'hdr', t('Permissions', 'İzinler'), (p) => hx(r.u32(p)), t('Five bits each for others, the group and the owner.', 'Diğerleri, grup ve sahip için beşer bit.'), PERMS], [2, 'hdr', t('File link count', 'Dosya bağ sayısı')],
      [1, 'hdr', t('Record format', 'Kayıt biçimi')], [1, 'hdr', t('Record display attributes', 'Kayıt görüntüleme öznitelikleri')], [4, 'len', t('Record length', 'Kayıt uzunluğu')],
      [8, 'len', t('Information length', 'Bilgi uzunluğu'), (p) => by(r.big(p)), t('Size of the file in bytes.', 'Dosyanın byte olarak boyutu.')],
      ...(ext ? ([[8, 'len', t('Object size', 'Nesne boyutu'), (p) => by(r.big(p)), t('Size of the file with all its named streams.', 'Dosyanın bütün adlandırılmış akışlarıyla boyutu.')]] as F[]) : []),
      [8, 'len', t('Logical blocks recorded', 'Yazılan mantıksal blok sayısı')],
      [12, 'hdr', t('Access time', 'Erişim zamanı'), time], [12, 'hdr', t('Modification time', 'Değişiklik zamanı'), time], ...(ext ? ([[12, 'hdr', t('Creation time', 'Oluşturma zamanı'), time]] as F[]) : []), [12, 'hdr', t('Attribute time', 'Öznitelik zamanı'), time],
      [4, 'hdr', t('Checkpoint', 'Denetim noktası')], ...(ext ? [res(4)] : []), [16, 'len', t('Extended attribute ICB', 'Genişletilmiş öznitelik ICB’si'), (p) => adText(longAd(p))],
      ...(ext ? ([[16, 'len', t('Stream directory ICB', 'Akış dizini ICB’si'), (p) => adText(longAd(p)), t('Leads to the named streams of the file.', 'Dosyanın adlandırılmış akışlarına götürür.')]] as F[]) : []),
      [32, 'str', t('Implementation identifier', 'Uygulama tanımlayıcısı'), regid], [8, 'hdr', t('Unique ID', 'Benzersiz kimlik')],
      [4, 'len', t('Length of extended attributes', 'Genişletilmiş özniteliklerin uzunluğu'), (p) => by(r.u32(p))], [4, 'len', t('Length of allocation descriptors', 'Ayırma tanımlayıcılarının uzunluğu'), (p) => by(r.u32(p))],
    ]);
    let [p, q] = e.ea;
    if (q - p >= 24 && r.u16(p) === 262) {
      B.add(p, 24, 'hdr', names[262]!, tagSum(b, p) === b[p + 4] ? t(`${by(q - p)} of attributes`, `${by(q - p)} öznitelik`) : t('checksum MISMATCH', 'sağlama UYUŞMUYOR'), t('A descriptor tag, then where the attributes of the implementation and of applications start.', 'Bir tanımlayıcı etiketi, ardından uygulama ve program özniteliklerinin başladığı yerler.'));
      for (p += 24; p + 12 <= q; ) {
        const n = r.u32(p + 8);
        if (n < 12 || p + n > q) break;
        const type = r.u32(p);
        B.add(p, n, 'dat', attrs[type] ?? t('Extended attribute', 'Genişletilmiş öznitelik'), (type === 2048 || type === 65536) && n >= 48 ? `${regid(p + 16)} · ${by(n)}` : by(n));
        p += n;
      }
    }
    if (p < q) B.add(p, q - p, 'dat', t('Extended attributes', 'Genişletilmiş öznitelikler'), space(p, q));
    if (inside) return;
    const w = AD_SIZE[e.form];
    if (w) mapAds(e.ads[0], e.ads[1], w, part);
    else B.add(e.ads[0], e.ads[1] - e.ads[0], 'dat', t('Allocation descriptors', 'Ayırma tanımlayıcıları'), by(e.ads[1] - e.ads[0]));
    padTo(e.ads[1], blk, o, t('Block padding', 'Blok dolgusu'));
  };

  /** The recorded bytes of a file up to its size; `tail` gets what its extents hold past that. */
  const dataOf = (e: Entry, part: number, tail?: (o: number, z: number, type: number) => void) => {
    if (e.form === 3) return { runs: (e.ads[1] > e.ads[0] ? [[e.ads[0], e.ads[1] - e.ads[0]]] : []) as Runs, sparse: false };
    const out: Runs = [];
    let sparse = false;
    let left = e.size;
    for (const a of extents(e, part)) {
      if (!a.type) for (const [o, n] of runsOf(a).runs) {
        const k = Math.min(n, left);
        if (k > 0) out.push([o, k]);
        const z = o + Math.ceil(n / blk) * blk;
        if (o + k < z) tail?.(o + k, z, 0);
        left -= k;
      } else {
        sparse = true;
        if (a.type === 1) for (const [o, n] of runsOf(a).runs) tail?.(o, o + n, 1);
        left -= a.n;
      }
    }
    return { runs: out, sparse };
  };
  /** The bytes of a file from its first to its last, with a hole for each extent that is not recorded; null when a part of it is nowhere. */
  const pieces = (e: Entry, part: number): Runs | null => {
    const out: Runs = [];
    let left = e.size;
    const push = (o: number, n: number) => {
      out.push([o, Math.min(n, left)]);
      left -= Math.min(n, left);
    };
    if (e.form === 3) push(e.ads[0], e.ads[1] - e.ads[0]);
    else for (const a of extents(e, part)) {
      if (left <= 0) break;
      if (a.type) {
        push(-1, a.n);
        continue;
      }
      const { runs, whole } = runsOf(a);
      for (const [o, n] of runs) if (left > 0) push(o, n);
      if (!whole && left > 0) return null;
    }
    return left > 0 ? null : out;
  };
  const tails = (o: number, z: number, type: number) => {
    if (o < len && z > o) B.add(o, z - o, 'dat', type ? t('Allocated, not recorded', 'Ayrılmış, yazılmamış') : z - o < blk ? t('Block padding', 'Blok dolgusu') : t('Allocated past the end of the file', 'Dosyanın sonundan sonra ayrılmış'), space(o, Math.min(z, len)), type ? t('Blocks the file holds but never wrote; they read as zeros.', 'Dosyanın elinde tuttuğu ama hiç yazmadığı bloklar; sıfır olarak okunur.') : '');
  };
  /** What a symbolic link points to: path components of type, length, version and name (ECMA-167 4/14.16). */
  const linkOf = (o: number, n: number) => {
    const out: string[] = [];
    let root = false;
    // the value shows 160 characters at most, which the first 4,096 bytes always give
    for (let p = o, z = Math.min(o + Math.min(n, 4096), len); p + 4 <= z; p += 4 + b[p + 1]!) {
      if (b[p] === 1 || b[p] === 2) root = !out.length;
      else out.push(b[p] === 3 ? '..' : b[p] === 4 ? '.' : cs0(b, p + 4, Math.min(b[p + 1]!, z - p - 4)));
    }
    return (root ? '/' : '') + out.join('/');
  };
  const content = (e: Entry, path: string, part: number, name: string, desc = '') => {
    const { runs, sparse } = dataOf(e, part, tails);
    B.group(t(`File ${path}`, `Dosya ${path}`));
    runs.forEach(([o, n], i) => {
      const cut = o + n > len;
      B.add(o, n, 'dat', name, by(n) + (runs.length > 1 ? t(` · part ${i + 1} of ${runs.length}`, ` · ${runs.length} parçadan ${i + 1}.`) : '') + (e.type === 12 && !i ? ` → ${plain(linkOf(o, n))}` : '') + (cut ? t(' · TRUNCATED', ' · KESİK') : ''), desc || (sparse && !i ? t('The file has holes: extents with no recorded data, which read as zeros.', 'Dosyada boşluklar var: yazılmış verisi olmayan, sıfır olarak okunan kapsamlar.') : ''));
      if (cut) B.bad(true);
    });
    if (e.form === 3) padTo(e.ads[1], blk, e.o, t('Block padding', 'Blok dolgusu'));
    return runs;
  };

  // ---- directories

  const visited = new Set<number>();
  const queue: { icb: Ad; path: string; depth: number; stream: boolean; fid?: Fid }[] = [];
  const CHARS: Bit[] = [
    { at: 0, name: t('Hidden', 'Gizli') }, { at: 1, name: t('Directory', 'Dizin') }, { at: 2, name: t('Deleted', 'Silinmiş'), desc: t('The entry stays in the directory, but the file is gone.', 'Kayıt dizinde durur ama dosya silinmiştir.') },
    { at: 3, name: t('Parent', 'Üst dizin'), desc: t('The entry leads to the parent directory and has no name.', 'Kayıt üst dizine götürür ve adı yoktur.') }, { at: 4, name: t('Metadata', 'Meta veri') },
  ];
  /** Reads the file identifier descriptors in the data of a directory and queues what they name. */
  const directory = (runs: Runs, path: string, depth: number, stream: boolean) => {
    const inFile = runs.filter(([o]) => o < len).map(([o, n]): [number, number] => [o, Math.min(n, len - o)]);
    const total = inFile.reduce((n, x) => n + x[1], 0);
    if ((dirLeft -= total) < 0) return stop(), [];
    let d = b.subarray(0, 0);
    if (inFile.length === 1) d = b.subarray(inFile[0]![0], inFile[0]![0] + total);
    else if (inFile.length) {
      d = new Uint8Array(total);
      let p = 0;
      for (const [o, n] of inFile) d.set(b.subarray(o, o + n), p), (p += n);
    }
    const v = reader(d, true);
    const out: Fid[] = [];
    // position in the directory where the run at index i starts
    let i = 0;
    let base = 0;
    const seek = (p: number) => {
      while (i + 1 < inFile.length && p >= base + inFile[i]![1]) base += inFile[i++]![1];
      return inFile[i]![0] + p - base;
    };
    /** Maps bytes [p, p + n) of the directory as one field, or one for each run they lie in. */
    const split = (p: number, n: number, k: Kind, name: string, val: string) => {
      for (const z = p + n; p < z; ) {
        const o = seek(p);
        const m = Math.min(z - p, base + inFile[i]![1] - p);
        B.add(o, m, k, name, val);
        p += m;
      }
    };
    B.group(t(`Directory /${path}`, `Dizin /${path}`));
    for (let p = 0; p < total; ) {
      const n = p + 38 <= total ? (38 + d[p + 19]! + v.u16(p + 36) + 3) & ~3 : 0;
      if (!n || v.u16(p) !== 257 || p + n > total) {
        const blank = d.subarray(p).every((x) => !x);
        split(p, total - p, 'dat', blank ? t('Directory padding', 'Dizin dolgusu') : t('Unread directory data', 'Okunmayan dizin verisi'), by(total - p));
        if (!blank) B.bad();
        break;
      }
      if (count > FULL) return stop(), out;
      const o = seek(p);
      const whole = p + n <= base + inFile[i]![1];
      const iu = v.u16(p + 36);
      const nl = d[p + 19]!;
      const ch = d[p + 18]!;
      const icb = longAd(p + 20, v);
      const name = ch & 8 ? '..' : cs0(d, p + 38 + iu, nl) || t('(no name)', '(adsız)');
      const ok = tagSum(d, p) === d[p + 4] && ((crcLeft -= v.u16(p + 10)) < 0 || (v.u16(p + 10) <= n - 16 && crc16(d, p + 16, v.u16(p + 10)) === v.u16(p + 8)));
      const to = ch & 4 ? -1 : first(icb);
      const lost = !(ch & 4) && icb.n > 0 && (to >= len ? true : !isTag(to, isEntry) ? 'error' : false);
      if (whole && count <= DETAIL) {
        B.add(o, 16, 'chk', t('Descriptor tag', 'Tanımlayıcı etiketi'), `257 · ${names[257]}${verdict(ok)}`, t('Number, version, checksum, serial number, CRC and place of the descriptor.', 'Tanımlayıcının numarası, sürümü, sağlaması, seri numarası, CRC’si ve yeri.'));
        if (!ok) B.bad();
        B.add(o + 16, 2, 'hdr', t('File version number', 'Dosya sürüm numarası'), v.u16(p + 16));
        B.add(o + 18, 1, 'hdr', t('File characteristics', 'Dosya nitelikleri'), hx(ch));
        B.bits(CHARS);
        B.add(o + 19, 1, 'len', t('Length of file identifier', 'Dosya tanımlayıcısının uzunluğu'), by(nl));
        B.add(o + 20, 16, 'len', 'ICB', adText(icb), t('Where the file entry is.', 'Dosya kaydının yeri.'));
        if (lost) B.bad(lost);
        B.add(o + 36, 2, 'len', t('Length of implementation use', 'Uygulama kullanımının uzunluğu'), by(iu));
        if (iu) B.add(o + 38, iu, 'dat', t('Implementation use', 'Uygulama kullanımı'), by(iu));
        if (nl) B.add(o + 38 + iu, nl, 'str', t('File identifier', 'Dosya tanımlayıcısı'), plain(name), t('The name, after one byte that says 8 or 16 bits a character.', 'Karakter başına 8 ya da 16 bit olduğunu söyleyen bir byte’tan sonra ad.'));
        const e = 38 + iu + nl;
        if (e < n) B.add(o + e, n - e, 'dat', t('Padding', 'Dolgu'), by(n - e));
      } else {
        split(p, n, 'hdr', names[257]!, `${plain(name)} · ${adText(icb)}${ok ? '' : verdict(false)}`);
        if (!ok) B.bad('error');
        else if (lost) B.bad(lost);
      }
      const fid = { o, n: whole ? n : 38, name: plain(name), ch, to, icb };
      out.push(fid);
      if (!(ch & 12)) queue.push({ icb, path: path ? `${path}/${name}` : name, depth: depth + 1, stream, fid });
      p += n;
    }
    return out;
  };

  /** Reads one queued entry: its file entry, then its data or, for a directory, its entries. */
  const visit = ({ icb, path, depth, stream, fid }: (typeof queue)[number]) => {
    const o = first(icb);
    const e = entryAt(o);
    if (fid && list && !stream) {
      const dir = e ? e.type === 4 : (fid.ch & 2) !== 0;
      const runs = e && !dir ? pieces(e, icb.part) : null;
      list({ path, size: dir || !e ? -1 : e.size, o: fid.o, dir, ...(dir ? {} : runs ? held(b, 'stored', runs, e!.size) : { no: 'cut' }) });
    }
    if (!e || visited.has(o)) return;
    if (count > FULL) return stop();
    visited.add(o);
    mapEntry(e, path || '/', icb.lbn, icb.part);
    if (e.type === 4 || e.type === 13) {
      if (depth > MAX_DEPTH) return stop();
      const { runs } = dataOf(e, icb.part, tails);
      const fids = directory(runs, path, depth, stream || e.type === 13);
      if (e.form === 3) padTo(e.ads[1], blk, e.o, t('Block padding', 'Blok dolgusu'));
      if (!path && !stream) [T.root, T.rootRuns, T.fids] = [o, runs, fids];
    } else {
      const runs = content(e, path, icb.part, t('File data', 'Dosya verisi'));
      if (!T.file && !stream && (e.type === 5 || e.type === 0) && fid && !(fid.ch & 2)) T.file = { path: plain(path), o, size: e.size, runs, inside: e.form === 3 };
    }
    if (e.streams) queue.push({ icb: e.streams, path: `${path}:`, depth: depth + 1, stream: true });
  };

  // ---- tables that come before the file system

  /** A space bitmap: a tag, the number of bits and of bytes, then one bit for each block, set when the block is free. */
  const bitmap = (o: number, z: number, where: number, p: Part, name: string) => {
    if (!isTag(o, (x) => x === 264, where) || o + 24 > len) return missing(o, blk, name);
    B.group(name);
    tag(o, where);
    rec(o + 16, [[4, 'len', t('Number of bits', 'Bit sayısı')], [4, 'len', t('Number of bytes', 'Byte sayısı')]]);
    const n = Math.max(0, Math.min(r.u32(o + 20), z - o - 24, len - o - 24));
    if ((scanLeft -= n) < 0) return;
    const bits = Math.min(r.u32(o + 16), n * 8);
    let free = 0;
    for (let i = 0; i < bits >> 3; i++) for (let x = b[o + 24 + i]!; x; x &= x - 1) free++;
    for (let i = bits & ~7; i < bits; i++) free += (b[o + 24 + (i >> 3)]! >> (i & 7)) & 1;
    if (n) B.add(o + 24, n, 'dat', t('Bitmap', 'Bit eşlemi'), t(`${free} of ${bits} blocks free`, `${bits} bloktan ${free} tanesi boş`), t('One bit for each block of the partition, the lowest bit first; 1 means free.', 'Bölümün her bloğu için, en düşük bitten başlayarak bir bit; 1 boş demektir.'));
    padTo(o + 24 + n, blk, o, t('Block padding', 'Blok dolgusu'));
    p.bitmap = { o: o + 24, bits };
  };
  // extents in the partition header count blocks of the partition itself, whatever maps lie over it
  const spaces = (p: Part) => {
    const h = v.pds.get(p.num)! + 56;
    for (const [q, name] of [[h + 8, t('Unallocated space bitmap', 'Ayrılmamış alan bit eşlemi')], [h + 32, t('Freed space bitmap', 'Boşaltılmış alan bit eşlemi')]] as const) {
      const n = r.u32(q) & 0x3fffffff;
      const w = n ? place(p, r.u32(q + 4)) : undefined;
      if (w) bitmap(w[0], w[0] + n, r.u32(q + 4), p, name);
    }
    for (const q of [h, h + 24]) {
      const n = r.u32(q) & 0x3fffffff;
      const w = n ? place(p, r.u32(q + 4)) : undefined;
      if (!w || !isTag(w[0], (x) => x === 263) || w[0] + 40 > len) continue;
      B.group(names[263]!);
      tag(w[0], r.u32(q + 4), blk);
      const a = rec(w[0] + 16, [...icbTag, [4, 'len', t('Length of allocation descriptors', 'Ayırma tanımlayıcılarının uzunluğu'), (x) => by(r.u32(x))]]);
      const z = Math.min(a + r.u32(a - 4), w[0] + blk, len);
      B.add(a, z - a, 'len', t('Free extents', 'Boş kapsamlar'), by(z - a));
      padTo(z, blk, w[0], t('Block padding', 'Blok dolgusu'));
    }
  };
  for (const p of ground) if (p.kind !== '?') spaces(p);

  for (const [p, q] of later) {
    const base = parts.indexOf(p.base!) >= 0 ? parts.indexOf(p.base!) : parts.push(p.base!) - 1;
    // one table of each kind is read: hundreds of maps to the same table would only repeat the work
    if (p.kind === 'virtual') T.vat < 0 && virtual(p, base);
    else if (T.meta < 0) metadata(p, base, q);
  }
  /** The virtual allocation table: its file entry is the last block written, so it is looked for from the end. */
  function virtual(p: Part, base: number) {
    const from = p.base!.o;
    for (let s = Math.floor((len - from) / blk) - 1; s >= 0; s--) {
      const o = from + s * blk;
      if (!isEntry(r.u16(o)) || (b[o + 27] !== 248 && b[o + 27] !== 0)) continue;
      const e = entryAt(o);
      if (!e || r.u32(o + 12) !== s) continue;
      const { runs } = dataOf(e, base);
      const total = runs.reduce((n, x) => n + x[1], 0);
      if (total !== e.size || total > len || runs.some(([a, n]) => a + n > len) || (work -= total >> 4) < 0) continue;
      const d = new Uint8Array(total);
      let k = 0;
      for (const [a, n] of runs) d.set(b.subarray(a, a + n), k), (k += n);
      const x = reader(d, true);
      // UDF 1.50 ends the table with an identifier and the previous table; 2.00 and later start it with a header
      const old = e.type === 0;
      if (old ? total < 36 || !at(d, total - 35, '*UDF Virtual Alloc Tbl') : total < 152) continue;
      const [a, z] = old ? [0, total - 36] : [x.u16(0), total];
      p.vat = [];
      for (let i = a; i + 4 <= z; i += 4) p.vat.push(x.u32(i));
      T.vat = o;
      visited.add(o);
      mapEntry(e, t('the virtual allocation table', 'sanal ayırma tablosu'), s, base);
      const name = t('Virtual allocation table', 'Sanal ayırma tablosu');
      const desc = t('One 32-bit number for each virtual block: the block of the partition where it is now. A disc that is written once gets a new table when a block moves.', 'Her sanal blok için 32 bitlik bir sayı: bloğun şimdi bulunduğu bölüm bloğu. Bir kez yazılan diske, bir blok taşındığında yeni bir tablo yazılır.');
      if (runs.length === 1 && p.vat.length <= 4096) {
        B.group(name);
        const g = runs[0]![0];
        if (!old)
          rec(g, [
            [2, 'len', t('Length of header', 'Başlık uzunluğu'), (q) => by(r.u16(q))], [2, 'len', t('Length of implementation use', 'Uygulama kullanımının uzunluğu'), (q) => by(r.u16(q))], [128, 'str', t('Logical volume identifier', 'Mantıksal birim tanımlayıcısı'), (q) => dstr(b, q, 128)],
            [4, 'len', t('Previous table', 'Önceki tablo'), (q) => (r.u32(q) === NONE ? t('none', 'yok') : t(`block ${r.u32(q)}`, `blok ${r.u32(q)}`))], [4, 'len', t('Number of files', 'Dosya sayısı')], [4, 'len', t('Number of directories', 'Dizin sayısı')],
            [2, 'hdr', t('Minimum UDF read revision', 'Okumak için en düşük UDF sürümü'), (q) => rev(r.u16(q))], [2, 'hdr', t('Minimum UDF write revision', 'Yazmak için en düşük UDF sürümü'), (q) => rev(r.u16(q))], [2, 'hdr', t('Maximum UDF write revision', 'Yazılan en yüksek UDF sürümü'), (q) => rev(r.u16(q))], res(2),
            ...(a > 152 ? [[a - 152, 'dat', t('Implementation use', 'Uygulama kullanımı')] as F] : []),
          ]);
        p.vat.forEach((y, i) => B.add(g + a + i * 4, 4, 'len', t(`Virtual block ${i}`, `Sanal blok ${i}`), y === NONE ? t('unused', 'kullanılmıyor') : t(`block ${y}`, `blok ${y}`), i ? '' : desc));
        if (old) rec(g + z, [[32, 'str', t('Table identifier', 'Tablo tanımlayıcısı'), regid], [4, 'len', t('Previous table', 'Önceki tablo'), (q) => (r.u32(q) === NONE ? t('none', 'yok') : t(`block ${r.u32(q)}`, `blok ${r.u32(q)}`))]]);
        dataOf(e, base, tails);
        if (e.form === 3) padTo(e.ads[1], blk, e.o, t('Block padding', 'Blok dolgusu'));
      } else content(e, t('of the virtual allocation table', 'sanal ayırma tablosu'), base, name, desc);
      return;
    }
  }
  /** The metadata file, whose blocks are the blocks of the metadata partition, its mirror and its bitmap. */
  function metadata(p: Part, base: number, q: number) {
    const files = [0, 4, 8].map((i) => r.u32(q + 40 + i)).map((lbn): [number, Entry | undefined] => [lbn, lbn === NONE ? undefined : entryAt(place(p.base!, lbn)?.[0] ?? -1, lbn)]);
    const runs = (e: Entry | undefined) => (e ? dataOf(e, base).runs : []);
    const [main, copy] = [runs(files[0]![1]), runs(files[1]![1])];
    p.runs = [];
    let n = 0;
    for (const [o, k] of main.length ? main : copy) p.runs.push({ first: n / blk, o, n: k }), (n += k);
    T.meta = files[main.length ? 0 : 1]![1]?.o ?? -1;
    const label = [t('the metadata file', 'meta veri dosyası'), t('the metadata mirror file', 'meta veri ayna dosyası'), t('the metadata bitmap file', 'meta veri bit eşlemi dosyası')];
    files.forEach(([lbn, e], i) => {
      if (!e) return lbn === NONE ? undefined : missing(place(p.base!, lbn)?.[0] ?? -1, blk, label[i]!);
      if (visited.has(e.o)) return;
      visited.add(e.o);
      mapEntry(e, label[i]!, lbn, base);
      if (i === 2) {
        const { runs } = dataOf(e, base, tails);
        const w = runs[0];
        if (w) bitmap(w[0], w[0] + w[1], e.form === 3 ? 0 : (w[0] - p.base!.o) / blk, p, t('Metadata bitmap', 'Meta veri bit eşlemi'));
        for (const [o, n] of w && p.bitmap ? runs.slice(1) : runs) B.add(o, n, 'dat', t('Bitmap', 'Bit eşlemi'), by(n));
      } else if (i === 1 && main.length && copy.length && copy[0]![0] !== main[0]![0]) {
        B.group(t('Metadata mirror', 'Meta veri aynası'));
        copy.forEach(([o, n]) => B.add(o, n, 'dat', t('Copy of the metadata file', 'Meta veri dosyasının kopyası'), by(n), t('The duplicate metadata flag is set: these blocks repeat the metadata file, for when it cannot be read.', 'Kopyalı meta veri bayrağı dolu: bu bloklar, okunamadığında kullanılmak üzere meta veri dosyasını yineler.')));
      }
      if (e.form === 3) padTo(e.ads[1], blk, e.o, t('Block padding', 'Blok dolgusu'));
    });
  }

  // ---- the file set and the tree

  const icbField = (name: string, desc = ''): F => [16, 'len', name, (p) => adText(longAd(p)), desc];
  const where = longAd(lo + 248);
  const fsds = runsOf(where).runs;
  let lbn = where.lbn;
  let next = 0;
  for (const [o, n] of fsds)
    // some programs leave the terminating descriptor just after the extent they give
    for (let p = o; p + 16 <= len && (p < o + n ? isTag(p, (x) => x === 256 || x === 8, lbn) : isTag(p, (x) => x === 8) && r.u32(p + 12) === lbn); p += blk, lbn++) {
      const id = r.u16(p);
      B.group(names[id]! + (id === 8 ? ` · ${names[256]}` : next++ ? ` ${next}` : ''));
      tag(p, lbn, blk);
      if (id === 8) {
        padTo(rec(p + 16, [res(496)]), blk, p, t('Block padding', 'Blok dolgusu'));
        break;
      }
      const str = (n: number, name: string): F => [n, 'str', name, (q) => dstr(b, q, n)];
      rec(p + 16, [
        [12, 'hdr', t('Recording time', 'Kayıt zamanı'), time], [2, 'hdr', t('Interchange level', 'Değişim düzeyi')], [2, 'hdr', t('Maximum interchange level', 'En yüksek değişim düzeyi')],
        [4, 'hdr', t('Character set list', 'Karakter kümesi listesi'), (q) => hx(r.u32(q))], [4, 'hdr', t('Maximum character set list', 'En geniş karakter kümesi listesi'), (q) => hx(r.u32(q))], [4, 'hdr', t('File set number', 'Dosya kümesi numarası')], [4, 'hdr', t('File set descriptor number', 'Dosya kümesi tanımlayıcı numarası')],
        [64, 'str', t('Logical volume identifier character set', 'Mantıksal birim tanımlayıcısının karakter kümesi'), charset], str(128, t('Logical volume identifier', 'Mantıksal birim tanımlayıcısı')), [64, 'str', t('File set character set', 'Dosya kümesi karakter kümesi'), charset],
        str(32, t('File set identifier', 'Dosya kümesi tanımlayıcısı')), str(32, t('Copyright file', 'Telif dosyası')), str(32, t('Abstract file', 'Özet dosyası')),
        icbField(t('Root directory ICB', 'Kök dizin ICB’si'), t('Where the file entry of the root directory is.', 'Kök dizinin dosya kaydının yeri.')), [32, 'str', t('Domain identifier', 'Alan tanımlayıcısı'), regid], icbField(t('Next extent', 'Sonraki kapsam')),
        icbField(t('System stream directory ICB', 'Sistem akış dizini ICB’si'), t('Streams that belong to the whole volume; UDF 2.00 added them.', 'Birimin tamamına ait akışlar; UDF 2.00 ile eklendi.')), res(32),
      ]);
      padTo(p + 512, blk, p, t('Block padding', 'Blok dolgusu'));
      // every set but the last recorded is an earlier state of a write-once disc
      if (p + 512 <= len) T.fsd = p;
    }
  if (T.fsd >= 0) {
    queue.push({ icb: longAd(T.fsd + 400), path: '', depth: 0, stream: false });
    if (r.u32(T.fsd + 464)) queue.push({ icb: longAd(T.fsd + 464), path: ':', depth: 0, stream: true });
  }
  for (let i = 0; i < queue.length && !stopped; i++) visit(queue[i]!);

  // ---- what no structure points to

  if (list) return;
  const FREE = t('Free space', 'Boş alan');
  if (T.root < 0) {
    B.group(t('Unread volume', 'Okunmayan birim'));
    const p = first(where);
    if (p >= len || (T.vat < 0 && later.some(([x]) => x.kind === 'virtual')) || (T.fsd >= 0 && first(longAd(T.fsd + 400)) >= len)) B.short(len);
  }
  leftovers();
  const gaps = holes();
  for (const p of parts) for (const x of p.runs ?? []) for (const [o, z] of within(gaps, x.o, x.o + x.n)) {
    B.group(t('Free metadata blocks', 'Boş meta veri blokları'));
    B.add(o, z - o, 'dat', t('Free metadata blocks', 'Boş meta veri blokları'), space(o, z), t('Blocks of the metadata file that no file entry or directory uses.', 'Meta veri dosyasının hiçbir dosya kaydının ya da dizinin kullanmadığı blokları.'));
  }
  copies(ground);
  for (const p of ground) {
    const damaged = T.root < 0 && !stopped;
    for (const [o, z] of p.kind === '?' ? [] : within(holes(), p.o, p.o + p.blocks * blk)) {
      const set = (k: number) => (damaged ? -1 : p.spared?.has(k - (k % p.packet!)) ? 2 : !p.bitmap || k >= p.bitmap.bits ? -1 : (b[p.bitmap.o + (k >> 3)]! >> (k & 7)) & 1);
      for (let a = o; a < z; ) {
        let k = Math.floor((a - p.o) / blk);
        const s = set(k);
        if (count < FULL + 30_000) while (p.o + ++k * blk < z && set(k) === s);
        else k = Infinity;
        const e = Math.min(z, p.o + k * blk);
        const name = damaged ? t('Unread partition data', 'Okunmayan bölüm verisi') : s === 1 ? FREE : s === 2 ? t('Replaced packet', 'Yeri değiştirilen paket') : s ? t('Unused blocks', 'Kullanılmayan bloklar') : t('Allocated blocks', 'Ayrılmış bloklar');
        B.group(name);
        B.add(a, e - a, 'dat', name, space(a, e), damaged ? t('The root directory cannot be read, so nothing says what these blocks hold.', 'Kök dizin okunamıyor; bu blokların ne taşıdığı bilinmiyor.')
          : s === 1 ? t('Blocks the space bitmap marks as free. What deleted files left may still be here.', 'Alan bit eşleminin boş gösterdiği bloklar. Silinen dosyalardan kalanlar hâlâ burada olabilir.')
          : s === 2 ? t('The sparing table gives these blocks a new place, so a reader never looks here.', 'Yedekleme tablosu bu bloklara yeni bir yer verir; okuyucu buraya hiç bakmaz.')
          : s ? t('Blocks of the partition that no structure points to; the volume has no bitmap for them.', 'Bölümün hiçbir yapının göstermediği blokları; birimde bunlar için bit eşlemi yok.')
          : t('Blocks the space bitmap marks as used, though none of the structures read here points to them.', 'Alan bit eşleminin dolu gösterdiği, ama burada okunan yapıların hiçbirinin göstermediği bloklar.'));
        if (damaged) B.bad();
        a = e;
      }
    }
  }
  rest(ground);
  // UDF asks for two anchors at least; a disc still open for writing may have one
  const n = Math.floor(len / S) - 1;
  if (T.lvid >= 0 && r.u32(T.lvid + 28) === 1 && !T.others.length && ![256, 512, n, n - 256].some((s) => s !== found.s && anchorAt(b, S, s))) B.short(len, true);
  tour(b, B, T);

  /** Names the further anchors in what nothing maps so far; in a partition with a bitmap they are leftovers. */
  function copies(ps: Part[]) {
    for (const [o, z] of holes()) for (let s = Math.ceil(o / S); (s + 1) * S <= z; s++) if (b[s * S] === 2 && r.u16(s * S) === 2 && r.u32(s * S + 12) === s && count < FULL && !ps.some((p) => p.bitmap && s * S >= p.o && s * S < p.o + p.blocks * blk)) {
      anchor(s);
      if (anchorAt(b, S, s)) T.others.push(s * S);
    }
    if (T.others.some((o) => r.u32(o + 20) !== r.u32(ao + 20))) B.partial(t('Another anchor leads to other volume descriptors, such as those of a later session; only the first volume is read.', 'Bir başka çapa, sonraki bir oturumunki gibi başka birim tanımlayıcılarına götürüyor; yalnızca ilk birim okunuyor.'));
  }
  /** Names the sectors outside the partitions: unused space and what follows the volume. */
  function rest(ps: Part[]) {
    let end = Math.max(0, ...ps.map((p) => p.o + p.blocks * blk), ...T.others.map((o) => o + S));
    for (const [o, z] of holes()) end = z === len && o >= end ? Math.max(end, o) : end;
    for (const [o, z] of holes()) {
      const tail = z === len && o >= end && !zero(o, z);
      const name = tail ? t('Data after the volume', 'Birimden sonraki veri') : t('Unused sectors', 'Kullanılmayan sektörler');
      B.group(name);
      B.add(o, z - o, 'dat', name, space(o, z), tail ? t('Bytes after the last structure of the volume.', 'Birimin son yapısından sonra gelen byte’lar.') : t('Sectors outside the partition that no descriptor points to.', 'Bölümün dışında, hiçbir tanımlayıcının göstermediği sektörler.'));
      if (tail) B.trailing();
    }
  }
}

const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');
/** Root directory entries the tour names one by one before it sums up the rest. */
const TOUR_FIDS = 8;

/** Records how a reader mounts the volume: recognition sequence, anchor, descriptor sequence, file set, root directory, first file. */
function tour(b: Uint8Array, B: Builder, T: Tour) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = (x: number) => t(EN.format(x), TR.format(x));
  const clean = (s: string) => plain(s.length > 60 ? s.slice(0, 60) + '…' : s);
  const { S, blk, main: v } = T;
  const sec = (x: number) => `${num(x)} × ${S} = ${hx(x * S)}`;

  B.step(0, Math.min(VRA, len), t('Skip the first 32,768 bytes, the system area: UDF leaves them to other uses.', 'İlk 32.768 byte’ı, yani sistem alanını geç: UDF burayı başka kullanımlara bırakır.'));
  const nsr = T.vrs.find((x) => x.id.startsWith('NSR'));
  if (T.vrs.length) {
    const last = T.vrs.at(-1)!.o;
    B.step(VRA, last + 7 - VRA, t(`Read the volume recognition sequence at 0x8000, one descriptor in each sector or in each 2048 bytes of smaller sectors: ${T.vrs.map((x) => `“${x.id}”`).join(', ')}.`, `0x8000 konumundaki birim tanıma dizisini oku; her sektörde, sektör küçükse her 2048 byte’ta bir tanımlayıcı var: ${T.vrs.map((x) => `“${x.id}”`).join(', ')}.`)
      + (nsr ? t(` ${nsr.id} says that a UDF file system follows, on the ${nsr.id === 'NSR02' ? 'second' : 'third'} edition of ECMA-167.`, ` ${nsr.id}, ECMA-167’nin ${nsr.id === 'NSR02' ? 'ikinci' : 'üçüncü'} baskısına dayanan bir UDF dosya sistemi geldiğini söyler.`) : ''));
  } else if (len > VRA) B.step(VRA, Math.min(7, len - VRA), t('Look for a volume recognition sequence at 0x8000: there is none, so only the anchor shows that this is UDF.', '0x8000 konumunda birim tanıma dizisi ara: yok; bunun UDF olduğunu yalnızca çapa gösterir.'));
  if (T.anchor < 0) {
    const p = T.vrs.length ? T.vrs.at(-1)!.o : 0;
    return B.step(p, len - p, t(`No sector where an anchor may stand holds a valid one, and the file ends at ${hx(len)}: the volume cannot be read any further.`, `Çapanın durabileceği sektörlerin hiçbirinde geçerli bir çapa yok ve dosya ${hx(len)} konumunda bitiyor: birim daha fazla okunamaz.`));
  }

  const a = T.anchor;
  const seq = (o: number) => t(`${size(t, r.u32(o))} from sector ${sec(r.u32(o + 4))}`, `${sec(r.u32(o + 4))} sektöründen başlayan ${size(t, r.u32(o))}`);
  B.step(a, 16, t(`Try the sector sizes: with ${num(S)}-byte sectors, sector ${num(a / S)} at ${hx(a)} starts with tag 2, an anchor volume descriptor pointer. Its checksum and CRC match and it names sector ${num(r.u32(a + 12))}, its own, so the sector size is right too.`, `Sektör boyutlarını dene: ${num(S)} byte’lık sektörlerle, ${hx(a)} konumundaki ${num(a / S)}. sektör 2 etiketiyle, yani bir çapa birim tanımlayıcı işaretçisiyle başlar. Sağlaması ve CRC’si tutuyor, kendi sektörünü (${num(r.u32(a + 12))}) gösteriyor; demek ki sektör boyutu da doğru.`));
  B.step(a + 16, 16, t(`The anchor gives two copies of the volume descriptors: the main sequence, ${seq(a + 16)}, and the reserve, ${seq(a + 24)}.`, `Çapa, birim tanımlayıcılarının iki kopyasını verir: ${seq(a + 16)} ana dizi, ${seq(a + 24)} yedek dizi.`));

  if (v && v.pvd >= 0) B.step(v.pvd, 56, t(`Read the primary volume descriptor at ${hx(v.pvd)}: the volume is named “${clean(dstr(b, v.pvd + 24, 32))}”.`, `${hx(v.pvd)} konumundaki birincil birim tanımlayıcısını oku: birimin adı “${clean(dstr(b, v.pvd + 24, 32))}”.`));
  for (const [n, p] of [...(v?.pds ?? [])].slice(0, 3)) B.step(p + 188, 8, t(`Read the partition descriptor at ${hx(p)}: partition ${n} starts at sector ${sec(r.u32(p + 188))} and has ${num(r.u32(p + 192))} sectors. Blocks are counted from there.`, `${hx(p)} konumundaki bölüm tanımlayıcısını oku: ${n} numaralı bölüm ${sec(r.u32(p + 188))} sektöründe başlar ve ${num(r.u32(p + 192))} sektördür. Bloklar buradan sayılır.`)
    + ((r.u32(p + 188) + r.u32(p + 192)) * S <= len ? ''
      : r.u32(p + 184) === 2 ? t(` The file ends before that, at ${hx(len)}: this is a write-once disc, and the image holds only what was written.`, ` Dosya bundan önce, ${hx(len)} konumunda bitiyor: bu bir kez yazılan bir disk ve kalıp yalnızca yazılanı taşıyor.`)
      : t(` That is past the end of the file at ${hx(len)}: the image is cut.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: kalıp kesik.`)));
  if (!v || v.lvd < 0 || !v.pds.size) return B.step(a, 32, t('Neither sequence gives both a partition and a logical volume: there is no file system to read.', 'Dizilerin hiçbiri hem bir bölüm hem bir mantıksal birim vermiyor: okunacak dosya sistemi yok.'));
  const lo = v.lvd;
  const map = { '1': t('physical', 'fiziksel'), virtual: t('virtual', 'sanal'), sparable: t('sparable', 'yedeklenebilir'), metadata: t('metadata', 'meta veri'), '?': t('unknown', 'bilinmeyen') };
  const maps = T.parts.slice(0, r.u32(lo + 268)).slice(0, 4).map((p, i) => `${i} ${map[p.kind]}`).join(', ');
  B.step(lo + 84, 132, t(`Read the logical volume descriptor at ${hx(lo)}: the volume “${clean(dstr(b, lo + 84, 128))}” with blocks of ${num(blk)} bytes.`, `${hx(lo)} konumundaki mantıksal birim tanımlayıcısını oku: “${clean(dstr(b, lo + 84, 128))}” birimi, ${num(blk)} byte’lık bloklarla.`));
  B.step(lo + 248, 16, t(`The same descriptor numbers the partitions (${maps}) and puts the file set descriptor at block ${num(r.u32(lo + 252))} of partition ${r.u16(lo + 256)}.`, `Aynı tanımlayıcı bölümleri numaralandırır (${maps}) ve dosya kümesi tanımlayıcısını ${r.u16(lo + 256)}. bölümün ${num(r.u32(lo + 252))}. bloğuna koyar.`));
  if (T.lvid >= 0) {
    const kind = r.u32(T.lvid + 28);
    B.step(T.lvid + 28, 4, t(`Check the integrity descriptor at ${hx(T.lvid)}: type ${kind}, ${kind === 1 ? 'closed, so the last writer left the volume in order' : 'open, so the volume was in use or can still be written to'}.`, `${hx(T.lvid)} konumundaki bütünlük tanımlayıcısını denetle: tür ${kind}, ${kind === 1 ? 'kapalı; son yazan birimi düzenli bırakmış' : 'açık; birim kullanımdaymış ya da hâlâ yazılabilir'}.`));
  }
  for (const p of T.parts) {
    if (p.kind === 'metadata' && p.runs?.length && T.meta >= 0) B.step(T.meta, 16, t(`Partition ${T.parts.indexOf(p)} is a file: read the entry of the metadata file at ${hx(T.meta)}. Its data starts at ${hx(p.runs[0]!.o)}, and block 0 of the partition is there.`, `${T.parts.indexOf(p)}. bölüm bir dosyadır: ${hx(T.meta)} konumundaki meta veri dosyasının kaydını oku. Verisi ${hx(p.runs[0]!.o)} konumunda başlar; bölümün 0. bloğu oradadır.`));
    if (p.kind === 'virtual' && p.vat && T.vat >= 0) B.step(T.vat, 16, t(`Partition ${T.parts.indexOf(p)} is virtual: from the end of the image back, the last file entry of the right type is the virtual allocation table, at ${hx(T.vat)}. It moves ${num(p.vat.length)} block numbers to their real blocks.`, `${T.parts.indexOf(p)}. bölüm sanaldır: kalıbın sonundan geriye doğru, türü uyan son dosya kaydı ${hx(T.vat)} konumundaki sanal ayırma tablosudur. ${num(p.vat.length)} blok numarasını gerçek bloklarına götürür.`));
    if (p.kind === 'sparable') B.step(lo + 440, 64, t(`Partition ${T.parts.indexOf(p)} is sparable: its sparing table moves ${num(p.spared?.size ?? 0)} packet${p.spared?.size === 1 ? '' : 's'} of ${num(p.packet ?? 0)} blocks away from worn sectors.`, `${T.parts.indexOf(p)}. bölüm yedeklenebilir: yedekleme tablosu, ${num(p.packet ?? 0)} blokluk ${num(p.spared?.size ?? 0)} paketi yıpranmış sektörlerden başka yere taşır.`));
  }

  if (T.fsd < 0) return B.step(lo + 248, 16, t('There is no file set descriptor where that points: the file system cannot be read.', 'Gösterilen yerde dosya kümesi tanımlayıcısı yok: dosya sistemi okunamaz.'));
  B.step(T.fsd + 400, 16, t(`Read the file set descriptor at ${hx(T.fsd)}: the entry of the root directory is in block ${num(r.u32(T.fsd + 404))} of partition ${r.u16(T.fsd + 408)}.`, `${hx(T.fsd)} konumundaki dosya kümesi tanımlayıcısını oku: kök dizinin kaydı ${r.u16(T.fsd + 408)}. bölümün ${num(r.u32(T.fsd + 404))}. bloğundadır.`));
  if (T.root < 0) return B.step(T.fsd + 400, 16, t('That block holds no file entry: the directory tree cannot be read.', 'O blokta dosya kaydı yok: dizin ağacı okunamaz.'));
  const form = (o: number) => r.u16(o + 34) & 7;
  const data = (o: number, runs: Runs) => (form(o) === 3 ? t('embedded in the entry itself', 'kaydın kendi içinde') : runs.length ? t(`at ${hx(runs[0]![0])}${runs.length > 1 ? `, in ${num(runs.length)} parts` : ''}`, `${hx(runs[0]![0])} konumunda${runs.length > 1 ? `, ${num(runs.length)} parça hâlinde` : ''}`) : t('not recorded', 'yazılmamış'));
  B.step(T.root, 176, t(`Read the file entry of the root directory at ${hx(T.root)}: ${size(t, Number(r.big(T.root + 56)))} of data, ${data(T.root, T.rootRuns)}.`, `${hx(T.root)} konumundaki kök dizin kaydını oku: ${size(t, Number(r.big(T.root + 56)))} veri, ${data(T.root, T.rootRuns)}.`));
  T.fids.slice(0, TOUR_FIDS).forEach((f, i) => {
    const what = f.ch & 8 ? t('the parent, which in the root is the root itself', 'üst dizin; kökte bu, kökün kendisidir') : `“${clean(f.name)}”` + (f.ch & 4 ? t(', deleted', ', silinmiş') : f.ch & 2 ? t(', a directory', ', bir dizin') : t(', a file', ', bir dosya'));
    B.step(f.o, f.n, t(`Entry ${i + 1} at ${hx(f.o)}: ${what}. Its file entry is in block ${num(f.icb.lbn)} of partition ${f.icb.part}.`, `${hx(f.o)} konumundaki ${i + 1}. kayıt: ${what}. Dosya kaydı ${f.icb.part}. bölümün ${num(f.icb.lbn)}. bloğunda.`));
  });
  const more = T.fids.slice(TOUR_FIDS);
  if (more.length) B.step(more[0]!.o, more[0]!.n, t(`${num(more.length)} more ${more.length === 1 ? 'entry follows and is' : 'entries follow and are'} read the same way.`, `${num(more.length)} kayıt daha gelir; aynı biçimde okunur.`));
  if (!T.fids.length) B.step(T.root, 176, t('The root directory has no entries.', 'Kök dizinde kayıt yok.'));

  const f = T.file;
  if (f) {
    B.step(f.o, 176, t(`Read the file entry of the first file, “${clean(f.path)}”, at ${hx(f.o)}: ${size(t, f.size)}, ${data(f.o, f.runs)}.`, `İlk dosya “${clean(f.path)}” için ${hx(f.o)} konumundaki kaydı oku: ${size(t, f.size)}, ${data(f.o, f.runs)}.`));
    const [o, n] = f.runs[0] ?? [len, 0];
    if (o < len) B.step(o, n, t(`Read the data at ${hx(o)}: ${size(t, n)}${f.runs.length > 1 ? `, the first of ${num(f.runs.length)} parts` : ''}.`, `${hx(o)} konumundaki veriyi oku: ${size(t, n)}${f.runs.length > 1 ? `; ${num(f.runs.length)} parçanın ilki` : ''}.`) + (o + n > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya ${hx(len)} konumunda, onun içinde bitiyor.`) : ''));
  } else B.step(T.root, 176, t('The volume holds no file to follow.', 'Birimde izlenecek dosya yok.'));
  const other = T.others[0];
  if (other !== undefined) B.step(other, 16, r.u32(other + 20) === r.u32(a + 20)
    ? t(`Another anchor stands in sector ${sec(other / S)}: a reader that cannot use the first one starts from here.`, `${sec(other / S)} sektöründe bir çapa daha var: ilkini kullanamayan okuyucu buradan başlar.`)
    : t(`Another anchor stands in sector ${sec(other / S)}. It leads to other volume descriptors, from sector ${num(r.u32(other + 20))}.`, `${sec(other / S)} sektöründe bir çapa daha var. Başka birim tanımlayıcılarına götürür: ${num(r.u32(other + 20))}. sektörden başlayanlara.`));
}
