import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { ENTRIES_MAX, held } from '../core/listing';
import type { ArchiveEntry } from '../core/listing';
import { size } from '../core/model';
import type { Builder } from '../core/model';
import { HDR, memberHeader, memberPad, members } from './ar-members';
import type { Member } from './ar-members';

/** Large math libraries have a little over 10,000 members. */
const MAX_MEMBERS = 20_000;
/** Entries of a symbol or name table that get a field of their own; the rest is one field. */
const SHOWN = 500;
/** Symbol table entries checked against the member headers. */
const CHECKED = 1_000_000;
/** Longer member and symbol names are cut. */
const NAME_MAX = 4096;

const THIN = '!<thin>\n';
/** Any ar archive but a Debian package, which starts with a debian-binary member. */
export const arMatch = (b: Uint8Array) => (at(b, 0, '!<arch>\n') && !at(b, 8, 'debian-binary')) || at(b, 0, THIN);

/** What a member is to the archive: its own tables, or '' for a file. */
type Role = '' | 'gnu' | 'gnu64' | 'coff' | 'names' | 'bsd' | 'bsd64' | 'ec';

interface Item extends Member {
  role: Role;
  /** What a "/<offset>" name stands for; null when it stands for nothing. */
  long?: string | null;
}

interface Archive {
  thin: boolean;
  items: Item[];
  /** Where the members end. */
  end: number;
  /** The member headers go on past MAX_MEMBERS. */
  more: boolean;
}

const latin = (b: Uint8Array, o: number, z: number) => {
  let s = '';
  for (let i = o; i < z && i < o + NAME_MAX && b[i]; i++) s += b[i]! < 32 || b[i] === 127 ? '·' : String.fromCharCode(b[i]!);
  return s;
};

const role = (name: string, second: boolean): Role =>
  name === '/' ? (second ? 'coff' : 'gnu') : name === '/SYM64' ? 'gnu64' : name === '//' ? 'names' : name.startsWith('/<') ? 'ec' : /^__\.SYMDEF( SORTED)?$/.test(name) ? 'bsd' : /^__\.SYMDEF_64( SORTED)?$/.test(name) ? 'bsd64' : '';

function read(b: Uint8Array): Archive {
  const thin = at(b, 0, THIN);
  const r = reader(b, true);
  const all = members(b, MAX_MEMBERS, thin);
  // a size that is no plain number ends the walk: it cannot lead to the next header
  const bad = all.findIndex((m) => !/^ *\d+ *$/.test(r.str(m.o + 48, 10)));
  const ms = bad < 0 ? all : all.slice(0, bad);
  const last = ms.at(-1);
  const end = bad >= 0 ? all[bad]!.o : last ? Math.min(b.length, last.o + HDR + (last.away ? 0 : last.size + (last.size & 1))) : Math.min(8, b.length);
  const names = ms.find((m) => m.name === '//');
  const long = (off: number) => {
    if (!names || off >= names.n) return null;
    const a = names.d + off;
    let z = a;
    while (z < names.d + names.n && z < a + NAME_MAX && b[z] && b[z] !== 10) z++;
    // GNU ends a name with "/" and a newline, Microsoft with a zero byte
    return r.utf(a, z - a - (b[z] === 10 && b[z - 1] === 0x2f ? 1 : 0)) || null;
  };
  let first = true;
  const items = ms.map((m): Item => {
    const rl = role(m.name, !first);
    if (rl === 'gnu') first = false;
    // old GNU thin archives add ":<offset>" for a member of another archive
    const ref = /^\/(\d+)(:\d+)?$/.exec(m.name);
    if (!ref) return { ...m, role: rl };
    const name = long(Number(ref[1]));
    return { ...m, role: rl, long: name, name: name ?? m.name };
  });
  return { thin, items, end, more: bad < 0 && ms.length === MAX_MEMBERS && end + HDR <= b.length };
}

/** The files in the archive for the Contents tree; its symbol and name tables are not files. */
export function arEntries(b: Uint8Array): ArchiveEntry[] {
  return read(b).items.filter((m) => !m.role).slice(0, ENTRIES_MAX).map((m) => {
    const n = m.away ? m.size : m.o + HDR + m.size - m.d;
    return { path: m.name, size: n, o: m.o, dir: false, ...(m.away ? { no: 'away' } : held(b, 'stored', [[m.d, n]], n)) };
  });
}

/** Machine numbers of object files: ELF e_machine, Mach-O cputype, COFF Machine. */
const ARCH: [name: string, elf: number, macho: number, coff: number][] = [
  ['x86', 3, 7, 0x14c], ['x86-64', 62, 0x01000007, 0x8664], ['ARM', 40, 12, 0x1c4], ['ARM64', 183, 0x0100000c, 0xaa64], ['ARM64EC', -1, -1, 0xa641], ['ARM64_32', -1, 0x0200000c, -1],
  ['RISC-V', 243, -1, 0x5064], ['PowerPC', 20, 18, -1], ['PowerPC64', 21, 0x01000012, -1], ['MIPS', 8, -1, -1], ['S/390', 22, -1, -1], ['LoongArch', 258, -1, 0x6264],
];
const arch = (col: 1 | 2 | 3, id: number) => ARCH.find((a) => a[col] === id)?.[0];
const on = (name: string | undefined) => (name ? ' · ' + name : '');

/** What a member's data is, by its first bytes. */
function what(b: Uint8Array, m: Member, t: T): string {
  const s = b.subarray(m.d, m.d + m.n);
  const le = reader(s, true);
  const be = reader(s, false);
  if (at(s, 0, '\x7fELF') && m.n >= 20) return t('ELF object', 'ELF nesne dosyası') + on(arch(1, s[5] === 2 ? be.u16(18) : le.u16(18)));
  if ((at(s, 0, '\xcf\xfa\xed\xfe') || at(s, 0, '\xce\xfa\xed\xfe')) && m.n >= 8) return t('Mach-O object', 'Mach-O nesne dosyası') + on(arch(2, le.u32(4)));
  if ((at(s, 0, '\xfe\xed\xfa\xcf') || at(s, 0, '\xfe\xed\xfa\xce')) && m.n >= 8) return t('Mach-O object', 'Mach-O nesne dosyası') + on(arch(2, be.u32(4)));
  if (at(s, 0, 'BC\xc0\xde') || at(s, 0, '\xde\xc0\x17\x0b')) return 'LLVM bitcode';
  if (at(s, 0, '\0asm')) return t('WebAssembly object', 'WebAssembly nesne dosyası');
  if (at(s, 0, '\0\0\xff\xff') && m.n >= 20) {
    const cpu = on(arch(3, le.u16(6)));
    if (le.u16(4)) return t('COFF object, extended header', 'COFF nesne dosyası, genişletilmiş başlık') + cpu;
    const sym = latin(s, 20, m.n);
    const dll = latin(s, 20 + sym.length + 1, m.n);
    return t(`import record · ${sym} from ${dll}`, `içe aktarma kaydı · ${dll} içinden ${sym}`) + cpu;
  }
  // COFF has no signature: a known machine, some sections, no optional header and a symbol table inside the member
  if (m.n >= 20 && arch(3, le.u16(0)) && le.u16(2) && !le.u16(16) && le.u32(8) <= m.n) return t('COFF object', 'COFF nesne dosyası') + on(arch(3, le.u16(0)));
  if (at(s, 0, 'go object ')) return t('Go object', 'Go nesne dosyası');
  if (at(s, 0, 'rust\0\0\0')) return t('Rust metadata', 'Rust meta verisi');
  if (at(s, 0, '!<arch>\n')) return t('ar archive', 'ar arşivi');
  return '';
}

/** A symbol table read whatever its layout: where each entry is, its symbol and the header offset it gives. */
interface Table {
  le: boolean;
  /** Bytes of an offset. */
  w: number;
  /** Entries declared, and those whose bytes are here. */
  n: number;
  got: number;
  /** Where the entries start, and the bytes of each. */
  o: number;
  each: number;
  /** Where the names are, and how many bytes. */
  so: number;
  sn: number;
  names: string[];
  off: (i: number) => number;
  /** Second linker member: the member offsets come first, declared and present. */
  list?: { n: number; got: number };
}

function table(b: Uint8Array, m: Item): Table | null {
  const { role: k, d } = m;
  const z = d + m.n;
  const w = k === 'gnu64' || k === 'bsd64' ? 8 : 4;
  const word = (le: boolean) => {
    const r = reader(b, le);
    return (o: number) => (o + w > z ? -1 : w === 8 ? Number(r.big(o)) : r.u32(o));
  };
  const fit = (n: number, o: number, each: number) => Math.max(0, Math.min(n, Math.floor((z - o) / each)));
  // names stand one after another, each closed by a zero byte
  const listed = (so: number, n: number) => {
    const out: string[] = [];
    for (let q = so; out.length < Math.min(n, SHOWN) && q < z; q++) {
      const e = b.indexOf(0, q);
      out.push(latin(b, q, z));
      q = e < 0 ? z : e;
    }
    return out;
  };
  if (k === 'gnu' || k === 'gnu64') {
    const get = word(false);
    const n = get(d);
    if (n < 0) return null;
    const o = d + w;
    const so = Math.min(z, o + n * w);
    return { le: false, w, n, got: fit(n, o, w), o, each: w, so, sn: z - so, names: listed(so, n), off: (i) => get(o + i * w) };
  }
  if (k === 'bsd' || k === 'bsd64') {
    // the table is in the byte order of the computer that made it: the order whose first size is whole entries that fit
    const whole = (x: number) => x >= 0 && x % (2 * w) === 0 && x + 2 * w <= m.o + HDR + m.size - d;
    const le = whole(word(true)(d)) || !whole(word(false)(d));
    const get = word(le);
    const bytes = get(d);
    if (bytes < 0) return null;
    const o = d + w;
    const n = Math.floor(bytes / (2 * w));
    const so = Math.min(z, o + bytes + w);
    const got = fit(n, o, 2 * w);
    const names = Array.from({ length: Math.min(got, SHOWN) }, (_, i) => latin(b, so + get(o + i * 2 * w), z));
    return { le, w, n, got, o, each: 2 * w, so, sn: Math.max(0, Math.min(z - so, get(o + bytes))), names, off: (i) => get(o + i * 2 * w + w) };
  }
  if (k !== 'coff') return null;
  const get = word(true);
  const count = get(d);
  if (count < 0) return null;
  const q = d + 4 + count * 4;
  const n = Math.max(0, get(q));
  const o = Math.min(z, q + 4);
  const so = Math.min(z, o + n * 2);
  // an index counts the member offsets from 1
  const off = (i: number) => {
    const x = b[o + i * 2]! | (b[o + i * 2 + 1]! << 8);
    return x && x <= count ? get(d + x * 4) : -1;
  };
  return { le: true, w: 4, n, got: fit(n, o, 2), o, each: 2, so, sn: z - so, names: listed(so, n), off, list: { n: count, got: fit(count, d + 4, 4) } };
}

function symbols(b: Uint8Array, B: Builder, m: Item, tb: Table, heads: Map<number, string>, whole: boolean) {
  const { t } = B;
  const z = m.d + m.n;
  // past MAX_MEMBERS the headers are not known, only their closing bytes
  const known = (off: number) => heads.has(off) || (!whole && at(b, off + 58, '`\n'));
  const target = (off: number) => (off < 0 ? '?' : known(off) ? `${heads.get(off) ?? '…'} @ ${hx(off)}` : hx(off) + (off >= b.length ? t(' · past end of file', ' · dosya sonunu aşıyor') : t(' · no member header there', ' · orada üye başlığı yok')));
  const mark = (off: number) => {
    if (off >= b.length) B.bad(true);
    else if (!known(off)) B.bad('error');
  };
  /** One field per entry, then one for the rest, which are checked too. */
  const rows = (got: number, o: number, each: number, off: (i: number) => number, name: (i: number) => string, val: (i: number) => string, desc: string) => {
    for (let i = 0; i < Math.min(got, SHOWN); i++) {
      B.add(o + i * each, each, 'len', name(i), val(i) + target(off(i)), i ? '' : desc);
      mark(off(i));
    }
    if (got <= SHOWN) return;
    let bad = 0;
    let far = 0;
    for (let i = SHOWN; i < Math.min(got, CHECKED); i++) {
      const x = off(i);
      if (x >= b.length) far++;
      else if (!known(x)) bad++;
    }
    const n = got - SHOWN;
    B.add(o + SHOWN * each, n * each, 'len', t('More entries', 'Diğer kayıtlar'), t(`${n} entries`, `${n} kayıt`) + (bad + far ? t(` · ${bad + far} point at no member header`, ` · ${bad + far} tanesi bir üye başlığını göstermiyor`) : t(' · all point at a member header', ' · hepsi bir üye başlığını gösteriyor')), t(`The first ${SHOWN} entries have a field each; these are read and checked in the same way.`, `İlk ${SHOWN} kaydın ayrı birer alanı var; bunlar da aynı biçimde okunup denetlendi.`));
    if (far) B.bad(true);
    else if (bad) B.bad('error');
  };
  const order = tb.le ? 'little-endian' : 'big-endian';
  const bsd = m.role === 'bsd' || m.role === 'bsd64';
  const full = (n: number, got: number) => {
    if (n > got && m.o + HDR + m.size <= b.length) B.bad('error');
  };
  if (tb.list) {
    const { n, got } = tb.list;
    B.add(m.d, 4, 'len', t('Number of members', 'Üye sayısı'), n, t('32-bit little-endian count of the member offsets that follow.', 'Ardından gelen üye ofsetlerinin 32 bit little-endian sayısı.'));
    full(n, got);
    const off = (i: number) => reader(b, true).u32(m.d + 4 + i * 4);
    rows(got, m.d + 4, 4, off, (i) => t(`Member ${i + 1}`, `Üye ${i + 1}`), () => '', t('File offset of a member’s header, 32 bits, little-endian. Symbols name members by their place in this list, counted from 1.', 'Bir üye başlığının dosyadaki ofseti, 32 bit, little-endian. Semboller üyeleri bu listedeki sırasıyla gösterir; saymaya 1’den başlanır.'));
  }
  const c = bsd ? m.d : tb.o - tb.w;
  if (c + tb.w <= z) {
    if (bsd) B.add(c, tb.w, 'len', t('Size of the entries', 'Kayıtların boyutu'), by(tb.n * tb.each) + t(` · ${tb.n} symbols, ${order}`, ` · ${tb.n} sembol, ${order}`), t('Length of the entries that follow. The table is in the byte order of the computer that made the archive.', 'Ardından gelen kayıtların uzunluğu. Tablo, arşivi oluşturan bilgisayarın byte sırasındadır.'));
    else B.add(c, tb.w, 'len', t('Number of symbols', 'Sembol sayısı'), tb.n, t(`${tb.w * 8}-bit ${order} count of the entries that follow.`, `Ardından gelen kayıtların ${tb.w * 8} bit ${order} sayısı.`));
    full(tb.n, tb.got);
  }
  const desc = tb.list
    ? t('16-bit index of the member that defines the symbol, counted from 1. The symbols are sorted by name, so a linker can search them in halves.', 'Sembolü tanımlayan üyenin 16 bit sıra numarası; saymaya 1’den başlanır. Semboller ada göre sıralıdır; bağlayıcı ikiye bölerek arayabilir.')
    : bsd
      ? t('Offset of the symbol’s name in the name table, then the file offset of the header of the member that defines it.', 'Sembol adının ad tablosundaki ofseti, ardından onu tanımlayan üyenin başlığının dosyadaki ofseti.')
      : t('File offset of the header of the member that defines the symbol. The names stand after the offsets in the same order.', 'Sembolü tanımlayan üyenin başlığının dosyadaki ofseti. Adlar ofsetlerden sonra aynı sırayla durur.');
  rows(tb.got, tb.o, tb.each, tb.off, (i) => t(`Symbol ${i}`, `Sembol ${i}`), (i) => (label(tb.names[i] ?? '') || t('(no name)', '(adı yok)')) + ' → ', desc);
  if (bsd && tb.so <= z && tb.so - tb.w >= tb.o) {
    B.add(tb.so - tb.w, tb.w, 'len', t('Size of the names', 'Adların boyutu'), by(tb.sn));
  }
  if (tb.sn) B.add(tb.so, tb.sn, 'str', t('Symbol names', 'Sembol adları'), by(tb.sn), t('Names closed by a zero byte. Mach-O and 32-bit Windows names start with the “_” the compiler adds.', 'Her biri bir sıfır byte’ıyla kapanan adlar. Mach-O ve 32 bit Windows adları, derleyicinin eklediği “_” ile başlar.'));
  if (tb.so + tb.sn < z) B.add(tb.so + tb.sn, z - tb.so - tb.sn, 'dat', t('Padding', 'Dolgu'), by(z - tb.so - tb.sn));
}

/** The names of a "//" member, one field each. */
function names(b: Uint8Array, B: Builder, m: Item) {
  const { t } = B;
  const z = m.d + m.n;
  let p = m.d;
  for (let i = 0; i < SHOWN && p < z; i++) {
    let e = p;
    while (e < z && b[e] && b[e] !== 10) e++;
    // extra newlines after the last name fill the table up
    if (e === p) break;
    B.add(p, Math.min(e + 1, z) - p, 'str', t(`Name at ${p - m.d}`, `${p - m.d} ofsetindeki ad`), latin(b, p, e).replace(/\/$/, ''), i ? '' : t('A member whose name does not fit in 16 characters has “/” and this offset as its name. GNU closes each name with “/” and a newline, Microsoft with a zero byte.', 'Adı 16 karaktere sığmayan üyenin başlığında “/” ve bu ofset yazar. GNU her adı “/” ve satır sonuyla, Microsoft bir sıfır byte’ıyla kapatır.'));
    p = Math.min(e + 1, z);
  }
  if (p < z) B.add(p, z - p, 'str', b.subarray(p, z).some((x) => x && x !== 10) ? t('More names', 'Diğer adlar') : t('Padding', 'Dolgu'), by(z - p));
}

/** C++ and Rust names run to thousands of characters; the member they lead to has to stay in view. */
const label = (s: string) => (s.length > 90 ? s.slice(0, 90) + '…' : s);

const TITLE = (t: T): Record<Exclude<Role, ''>, string> => ({
  gnu: t('Symbol table', 'Sembol tablosu'),
  gnu64: t('Symbol table (64-bit)', 'Sembol tablosu (64 bit)'),
  coff: t('Second linker member', 'İkinci bağlayıcı üyesi'),
  names: t('Long name table', 'Uzun ad tablosu'),
  bsd: t('Symbol table', 'Sembol tablosu'),
  bsd64: t('Symbol table (64-bit)', 'Sembol tablosu (64 bit)'),
  ec: t('Linker table', 'Bağlayıcı tablosu'),
});

export function ar(b: Uint8Array, B: Builder) {
  const { t } = B;
  const a = read(b);
  const len = b.length;
  B.group(t('ar header', 'ar başlığı'));
  B.add(0, 8, 'sig', t('Signature', 'İmza'), a.thin ? '!<thin>\\n' : '!<arch>\\n', a.thin
    ? t('A thin archive: it lists its members and their symbols, but their data stays in the files it names.', 'İnce (thin) arşiv: üyelerini ve sembollerini listeler, ama verileri adını verdiği dosyalarda kalır.')
    : t('Unix ar archive signature. Static libraries (.a, .lib, .rlib) are ar archives of object files.', 'Unix ar arşivi imzası. Statik kütüphaneler (.a, .lib, .rlib) nesne dosyalarından oluşan ar arşivleridir.'));
  const heads = new Map(a.items.map((m) => [m.o, m.name]));
  const owner = t('Decimal user id; 0 when the archive was made without the details of the computer.', 'Onluk kullanıcı kimliği; arşiv, bilgisayarın ayrıntıları olmadan oluşturulduysa 0.');
  const title = TITLE(t);
  const tables = new Map<Item, Table>();
  for (const m of a.items) {
    B.group(m.role ? `${title[m.role]} · ${m.name}` : m.name || t('Member', 'Üye'));
    memberHeader(b, B, m, owner, m.long, 'error');
    const tb = m.role ? table(b, m) : null;
    if (tb) {
      tables.set(m, tb);
      symbols(b, B, m, tb, heads, !a.more);
    } else if (m.role === 'names') names(b, B, m);
    else if (m.n) {
      const kind = m.role ? '' : what(b, m, t);
      B.add(m.d, m.n, 'dat', t('Member data', 'Üye verisi'), by(m.n) + (kind ? ' · ' + kind : ''), m.role === 'ec'
        ? t('A table for Windows linkers. /<ECSYMBOLS>/ and /<HYBRIDMAP>/ are about ARM64EC code; /<XFGHASHMAP>/ holds the hashes Extended Flow Guard checks calls with.', 'Windows bağlayıcıları için bir tablo. /<ECSYMBOLS>/ ve /<HYBRIDMAP>/ ARM64EC koduyla ilgilidir; /<XFGHASHMAP>/, Extended Flow Guard’ın çağrıları denetlediği hash’leri tutar.')
        : m.role ? '' : t('The file as it was added; Open in the Contents tab shows it on its own.', 'Eklendiği hâliyle dosya; İçerik sekmesindeki Aç düğmesi onu tek başına gösterir.'));
    }
    memberPad(b, B, m);
  }
  rest(b, B, a);
  tour(b, B, a, tables);
  if (a.more) B.partial(t(`Only the first ${MAX_MEMBERS.toLocaleString('en')} members are mapped.`, `Yalnızca ilk ${MAX_MEMBERS.toLocaleString('tr')} üye eşlendi.`));
  else if (len < 8) B.short(len);
}

/** How the bytes after the last member read: a header cut by the end of the file, a header with no usable size, fill or other data; '' when there are none. */
function after(b: Uint8Array, a: Archive): '' | 'cut' | 'size' | 'fill' | 'other' {
  const n = b.length - a.end;
  if (n <= 0 || a.more) return '';
  if (n >= HDR && at(b, a.end + 58, '`\n')) return 'size';
  if (b.subarray(a.end).every((x) => !x || x === 10)) return 'fill';
  return n < HDR && /^[\x20-\x7e]{1,16}[-\d ]*`?$/.test(latin(b, a.end, b.length)) ? 'cut' : 'other';
}

function rest(b: Uint8Array, B: Builder, a: Archive) {
  const { t } = B;
  const p = a.end;
  const n = b.length - p;
  const how = after(b, a);
  if (!how) return;
  B.group(t('After the last member', 'Son üyeden sonra'));
  if (how === 'cut') {
    B.add(p, n, 'hdr', t('Cut member header', 'Yarım kalmış üye başlığı'), t(`${n} of 60 bytes`, `60 byte’ın ${n} tanesi`));
    B.short(b.length);
  } else if (how === 'size') {
    B.add(p, HDR, 'hdr', t('Member header', 'Üye başlığı'), t('its size is not a number: ', 'boyutu bir sayı değil: ') + latin(b, p + 48, p + 58).trim(), t('Without the size, the header of the next member cannot be found.', 'Boyut olmadan sonraki üyenin başlığı bulunamaz.'));
    B.bad('error');
    if (n > HDR) B.add(p + HDR, n - HDR, 'dat', t('Data no header describes', 'Hiçbir başlığın tanımlamadığı veri'), by(n - HDR));
  } else {
    B.add(p, n, 'dat', t('Trailing data', 'Sondaki veri'), by(n), t('Bytes after the last member that are not a member header.', 'Son üyeden sonra gelen ve üye başlığı olmayan byte’lar.'));
    if (how === 'other') B.bad('warn');
    B.trailing();
  }
}

/** How a linker reads the archive: the symbol table, the header an entry points at, the member there, then the way to the next one. */
function tour(b: Uint8Array, B: Builder, a: Archive, tables: Map<Item, Table>) {
  const { t } = B;
  const len = b.length;
  B.step(0, Math.min(8, len), a.thin
    ? t('Check the signature !<thin>\\n in the first 8 bytes: a thin archive, whose members are files that stay outside it. The first member header is at 0x8.', 'İlk 8 byte’taki !<thin>\\n imzasını denetle: üyeleri kendi dışındaki dosyalarda kalan ince bir arşiv. İlk üye başlığı 0x8 konumunda.')
    : t('Check the signature !<arch>\\n in the first 8 bytes. Members follow one another, each behind a 60-byte text header; the first one is at 0x8.', 'İlk 8 byte’taki !<arch>\\n imzasını denetle. Üyeler art arda gelir ve her birinin önünde 60 byte’lık bir metin başlığı bulunur; ilki 0x8 konumunda.'));
  const files = a.items.filter((m) => !m.role);
  let m = files[0];
  for (const x of a.items) {
    const tb = tables.get(x);
    if (tb) {
      const n = tb.n.toLocaleString('en');
      const trn = tb.n.toLocaleString('tr');
      B.step(x.o, x.d - x.o + x.n, x.role === 'coff'
        ? t(`Windows linkers read the second member named “/” instead: the same symbols, sorted by name and little-endian, ${n} in all.`, `Windows bağlayıcıları bunun yerine “/” adlı ikinci üyeyi okur: aynı semboller, ada göre sıralı ve little-endian; toplam ${trn}.`)
        : t(`The member “${x.name}” is no file but the symbol table: ${n} symbol${tb.n === 1 ? '' : 's'} with the offset of the member that defines each. A linker reads it so it does not have to open every member.`, `“${x.name}” üyesi bir dosya değil, sembol tablosu: ${trn} sembol ve her birini tanımlayan üyenin ofseti. Bağlayıcı bunu okur; böylece bütün üyeleri açması gerekmez.`));
      const off = tb.got && tb.names[0] ? tb.off(0) : -1;
      const to = a.items.find((y) => y.o === off);
      if (off >= 0) B.step(tb.o, tb.each, to
        ? t(`Look up a symbol: entry 0 is “${label(tb.names[0]!)}”, and it leads to the member header at ${hx(off)}, “${to.name}”.`, `Bir sembol ara: 0 numaralı kayıt “${label(tb.names[0]!)}”; ${hx(off)} konumundaki üye başlığına, “${to.name}” üyesine götürüyor.`)
        : t(`Look up a symbol: entry 0 is “${label(tb.names[0]!)}”, but no member header is at the offset it gives, ${hx(off)}. A linker stops here.`, `Bir sembol ara: 0 numaralı kayıt “${label(tb.names[0]!)}”, ama verdiği ${hx(off)} ofsetinde üye başlığı yok. Bağlayıcı burada durur.`));
      if (to && !to.role) m = to;
    } else if (x.role === 'names')
      B.step(x.o, x.d - x.o + x.n, t(`Keep the member “//” at hand: its ${size(t, x.size)} hold the names that do not fit in the 16 characters of a header.`, `“//” üyesini el altında tut: ${size(t, x.size)}’lık verisi, başlıktaki 16 karaktere sığmayan adları taşır.`));
  }
  if (!m) return;
  B.step(m.o, HDR, t(`Read the member header at ${hx(m.o)}: the name is “${m.name}” and the size ${size(t, m.size)}.`, `${hx(m.o)} konumundaki üye başlığını oku: ad “${m.name}”, boyut ${size(t, m.size)}.`));
  if (m.away) B.step(m.o, 16, t(`No data follows. Open the file “${m.name}”, a path counted from the folder of the archive.`, `Ardından veri gelmez. “${m.name}” dosyasını aç; yol, arşivin bulunduğu klasöre göredir.`));
  else if (m.n) {
    const kind = what(b, m, t);
    B.step(m.d, m.n, (kind ? t(`The data at ${hx(m.d)} is: ${kind}. `, `${hx(m.d)} konumundaki veri: ${kind}. `) : t(`The data is at ${hx(m.d)}. `, `Veri ${hx(m.d)} konumunda. `)) + (m.o + HDR + m.size > len
      ? t(`The file ends at ${hx(len)}, before the member does: it is cut.`, `Dosya, üye bitmeden ${hx(len)} konumunda sona eriyor: yarıda kesilmiş.`)
      : t('A linker takes this member whole and goes back to the symbol table for the next name it needs.', 'Bağlayıcı bu üyeyi bütünüyle alır ve gereken sonraki ad için sembol tablosuna döner.')));
  }
  const step = m.away ? 0 : m.size + (m.size & 1);
  const next = m.o + HDR + step;
  if (next > len) return;
  const sum = `${hx(m.o)} + 60${m.away ? '' : ` + ${m.size}${m.size & 1 ? ' + 1' : ''}`} = ${hx(next)}`;
  const how = after(b, a);
  const where = Math.min(next, len - 1);
  B.step(where, Math.min(HDR, len - where), next === len
    ? t(`To list the members instead, go from header to header. This one is the last: ${sum}, the end of the file.`, `Üyeleri listelemek içinse başlıktan başlığa git. Bu sonuncusu: ${sum}, dosyanın sonu.`)
    : t(`To list the members instead, go from header to header: the next is at ${sum}.`, `Üyeleri listelemek içinse başlıktan başlığa git: sonraki ${sum} konumunda.`));
  if (how) B.step(a.end, len - a.end, how === 'cut'
    ? t(`At ${hx(a.end)} only ${size(t, len - a.end)} are left, too few for a member header: the file is cut.`, `${hx(a.end)} konumunda yalnızca ${size(t, len - a.end)} kaldı; bir üye başlığına yetmez: dosya yarıda kesilmiş.`)
    : how === 'size'
      ? t(`The member header at ${hx(a.end)} has no usable size, so the way to the next one is lost and a reader stops.`, `${hx(a.end)} konumundaki üye başlığında kullanılabilir bir boyut yok; sonraki başlığa giden yol kaybolur ve okuyucu durur.`)
      : t(`The ${size(t, len - a.end)} from ${hx(a.end)} on are not a member header: they belong to no member.`, `${hx(a.end)} konumundan sonraki ${size(t, len - a.end)}, üye başlığı değil: hiçbir üyeye ait değil.`));
}
