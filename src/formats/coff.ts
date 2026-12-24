import { by, crc32, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Bit, Builder } from '../core/model';
import { FILE_FLAGS, fileBits, flags, MACHINE, named, SEC_FLAGS, secBits } from './pe';
import { richTool, TOOL_NAME } from './pe-traits';
import { markers, rustLibrary, toolchain } from './toolchain';

/** Processors object files are made for. Machine 0 (any processor) is left out: a file that starts with zeros would do. */
const TARGETS = [0x14c, 0x8664, 0xaa64, 0x1c4, 0xa641, 0xa64e, 0x1c0, 0x1c2, 0x200, 0xebc, 0x5032, 0x5064, 0x6232, 0x6264, 0x166, 0x266, 0x366, 0x466, 0x184, 0x1f0, 0x1f1, 0x1a2, 0x1a6, 0x1a8];
const [ARM64, ARM] = [0xaa64, 0x1c4];

/** Sections, symbols, relocations, line numbers and strings that get fields of their own; the rest of a table is one field. */
const MAX_SECTIONS = 5000;
const MAX_SYMBOLS = 8000;
const MAX_RELOCS = 15_000;
const MAX_LINES = 2500;
const MAX_STRINGS = 5000;
/** Section headers read to find overlaps and names. */
const READ_SECTIONS = 200_000;
/** Section headers the matcher looks at. */
const MATCH_SECTIONS = 64;
const NAME_MAX = 256;

/** Class ids of anonymous objects, as they are stored. */
const BIGOBJ = 'c7a1bad1eebaa94baf20faf66aa4dcb8';
const GLOBJ = '38feb30ca5d9ab4dac9bd6b6222653c2';

interface Head {
  big: boolean;
  machine: number;
  /** Sections and symbols declared, where the symbol table is, and where the section headers start. */
  nsec: number;
  nsym: number;
  symptr: number;
  st: number;
  /** Bytes of a symbol record. */
  each: number;
}

const hex = (b: Uint8Array, o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).padStart(2, '0')).join('');
const anon = (b: Uint8Array) => b[0] === 0 && b[1] === 0 && b[2] === 0xff && b[3] === 0xff;

function head(b: Uint8Array): Head | null {
  const r = reader(b, true);
  if (anon(b)) {
    if (b.length < 56 || r.u16(4) < 2 || hex(b, 12, 16) !== BIGOBJ) return null;
    return { big: true, machine: r.u16(6), nsec: r.u32(44), symptr: r.u32(48), nsym: r.u32(52), st: 56, each: 20 };
  }
  if (b.length < 20) return null;
  return { big: false, machine: r.u16(0), nsec: r.u16(2), symptr: r.u32(8), nsym: r.u32(12), st: 20 + r.u16(16), each: 18 };
}

/** End of the zero-terminated name at `o`, or -1 when it is empty or holds a control character before `z`. */
const nameEnd = (b: Uint8Array, o: number, z: number) => {
  let e = o;
  while (e < z && b[e]! >= 0x20 && b[e] !== 0x7f) e++;
  return e > o && b[e] === 0 && e < z ? e : -1;
};

/** COFF has no signature: a known processor, tables that lie inside the file and section headers that make sense. */
export function coffMatch(b: Uint8Array) {
  if (b.length < 20) return false;
  const r = reader(b, true);
  const L = b.length;
  if (anon(b)) {
    const v = r.u16(4);
    if (!TARGETS.includes(r.u16(6))) return v > 0 && b.length >= 32 && [BIGOBJ, GLOBJ].includes(hex(b, 12, 16));
    // an import record: the names of the symbol and of its DLL
    if (v === 0) {
      const e = r.u16(18) < 0x20 ? nameEnd(b, 20, Math.min(L, 20 + 0x10000)) : -1;
      return e > 0 && nameEnd(b, e + 1, Math.min(L, e + 1 + 1024)) > 0;
    }
    return v <= 2 && L >= 32;
  }
  const h = head(b)!;
  // an image, a system file or a DLL is no object, and the bit 0x40 is reserved
  const opt = h.st - 20;
  // Visual C++ 6 left an empty optional header in the objects of its import libraries
  if (!TARGETS.includes(h.machine) || (opt && (opt !== 224 || r.u16(20) !== 0x10b)) || r.u16(18) & 0x3042 || h.nsec > 0xfeff) return false;
  const end = h.st + h.nsec * 40;
  if (h.symptr ? h.symptr < end : h.nsym) return false;
  const all = end <= L && h.symptr + h.nsym * 18 <= L;
  if (!h.nsec) return all && h.nsym > 0 && h.symptr === h.st;
  let seen = 0;
  let whole = all;
  const heads: number[] = [];
  for (let q = h.st; seen < Math.min(h.nsec, MATCH_SECTIONS) && q + 40 <= L; q += 40, seen++) {
    let n = 0;
    while (n < 8 && b[q + n]! > 0x20 && b[q + n] !== 0x7f) n++;
    // some assemblers leave other bytes behind the zero that ends the name
    if (!n || (n < 8 && b[q + n])) return false;
    const [ptr, rel, ch] = [r.u32(q + 20), r.u32(q + 24), r.u32(q + 36)];
    if (((ch >>> 20) & 15) === 15 || (ptr && ptr < end) || (rel && r.u16(q + 32) && rel < end)) return false;
    if (ptr && !(ch & 0x80) && ptr + r.u32(q + 16) > L) whole = false;
    heads.push(q);
  }
  // a cut or damaged file is still taken when every header looks like one a compiler writes
  return seen > 0 && (whole || (!opt && heads.every((q) => /^[./_$A-Za-z][!-~]*\0*$/.test(r.str(q, 8)) && !r.u32(q + 8) && !r.u32(q + 12) && r.u32(q + 36) & 0xae0)));
}

const REL_X64: Record<number, string> = { 0: 'ABSOLUTE', 1: 'ADDR64', 2: 'ADDR32', 3: 'ADDR32NB', 4: 'REL32', 5: 'REL32_1', 6: 'REL32_2', 7: 'REL32_3', 8: 'REL32_4', 9: 'REL32_5', 10: 'SECTION', 11: 'SECREL', 12: 'SECREL7', 13: 'TOKEN', 14: 'SREL32', 15: 'PAIR', 16: 'SSPAN32' };
const REL_X86: Record<number, string> = { 0: 'ABSOLUTE', 1: 'DIR16', 2: 'REL16', 6: 'DIR32', 7: 'DIR32NB', 9: 'SEG12', 10: 'SECTION', 11: 'SECREL', 12: 'TOKEN', 13: 'SECREL7', 20: 'REL32' };
const REL_ARM: Record<number, string> = { 0: 'ABSOLUTE', 1: 'ADDR32', 2: 'ADDR32NB', 3: 'BRANCH24', 4: 'BRANCH11', 5: 'TOKEN', 8: 'BLX24', 9: 'BLX11', 10: 'REL32', 14: 'SECTION', 15: 'SECREL', 16: 'MOV32', 17: 'THUMB_MOV32', 18: 'THUMB_BRANCH20', 20: 'THUMB_BRANCH24', 21: 'THUMB_BLX23', 22: 'PAIR' };
const REL_ARM64: Record<number, string> = { 0: 'ABSOLUTE', 1: 'ADDR32', 2: 'ADDR32NB', 3: 'BRANCH26', 4: 'PAGEBASE_REL21', 5: 'REL21', 6: 'PAGEOFFSET_12A', 7: 'PAGEOFFSET_12L', 8: 'SECREL', 9: 'SECREL_LOW12A', 10: 'SECREL_HIGH12A', 11: 'SECREL_LOW12L', 12: 'TOKEN', 13: 'SECTION', 14: 'ADDR64', 15: 'BRANCH19', 16: 'BRANCH14', 17: 'REL32' };
const RELOCS: Record<number, Record<number, string>> = { 0x8664: REL_X64, 0x14c: REL_X86, [ARM]: REL_ARM, 0x1c0: REL_ARM, 0x1c2: REL_ARM, [ARM64]: REL_ARM64, 0xa641: REL_ARM64, 0xa64e: REL_ARM64 };

const CLASS: Record<number, string> = { 0: 'NULL', 1: 'AUTOMATIC', 2: 'EXTERNAL', 3: 'STATIC', 4: 'REGISTER', 5: 'EXTERNAL_DEF', 6: 'LABEL', 7: 'UNDEFINED_LABEL', 8: 'MEMBER_OF_STRUCT', 9: 'ARGUMENT', 10: 'STRUCT_TAG', 11: 'MEMBER_OF_UNION', 12: 'UNION_TAG', 13: 'TYPE_DEFINITION', 14: 'UNDEFINED_STATIC', 15: 'ENUM_TAG', 16: 'MEMBER_OF_ENUM', 17: 'REGISTER_PARAM', 18: 'BIT_FIELD', 100: 'BLOCK', 101: 'FUNCTION', 102: 'END_OF_STRUCT', 103: 'FILE', 104: 'SECTION', 105: 'WEAK_EXTERNAL', 107: 'CLR_TOKEN', 255: 'END_OF_FUNCTION' };
const selection = (t: T): Record<number, string> => ({
  0: t('not a COMDAT', 'COMDAT değil'),
  1: 'NODUPLICATES · ' + t('a second one is an error', 'ikincisi hatadır'),
  2: 'ANY · ' + t('any copy is kept', 'kopyalardan herhangi biri kalır'),
  3: 'SAME_SIZE · ' + t('copies must have one size', 'kopyalar aynı boyutta olmalı'),
  4: 'EXACT_MATCH · ' + t('copies must be equal', 'kopyalar birebir aynı olmalı'),
  5: 'ASSOCIATIVE · ' + t('kept with another section', 'başka bir bölümle birlikte kalır'),
  6: 'LARGEST · ' + t('the largest copy is kept', 'en büyük kopya kalır'),
  7: 'NEWEST · ' + t('the newest copy is kept', 'en yeni kopya kalır'),
});
const WEAK: Record<number, string> = { 1: 'SEARCH_NOLIBRARY', 2: 'SEARCH_LIBRARY', 3: 'SEARCH_ALIAS', 4: 'ANTI_DEPENDENCY' };
const CV: Record<number, string> = { 0: 'C6', 1: 'C7', 2: 'C11', 4: 'C13' };

/** What a section is for, by its name, or by the part before “$”, after which the linker sorts and merges. */
function sectionDesc(t: T, name: string): string {
  const d: [RegExp, string][] = [
    [/^\.text/, t('Machine code. Addresses in it are not final: the linker fills them in from the relocations.', 'Makine kodu. İçindeki adresler kesin değildir; bağlayıcı onları yeniden konumlamalara göre doldurur.')],
    [/^\.data/, t('Initialised global variables.', 'İlk değeri olan global değişkenler.')],
    [/^\.bss/, t('Uninitialised variables: a size only, no bytes in the file.', 'İlk değeri olmayan değişkenler: yalnızca bir boyut, dosyada byte yok.')],
    [/^\.rdata\$zzz/, t('A text with the name and version of the compiler, written by GCC and other compilers for MinGW.', 'Derleyicinin adını ve sürümünü taşıyan metin; GCC ve MinGW için derleyen başka derleyiciler yazar.')],
    [/^\.rdata/, t('Read-only data: constants, strings, tables of virtual functions.', 'Salt okunur veri: sabitler, string’ler, sanal fonksiyon tabloları.')],
    [/^\.pdata/, t('Function table: for every function, where it starts and where its unwind data in .xdata is.', 'Fonksiyon tablosu: her fonksiyonun nerede başladığı ve .xdata’daki geri sarma (unwind) verisinin nerede olduğu.')],
    [/^\.xdata/, t('Unwind data: how to undo a function’s stack changes when an exception passes through it.', 'Geri sarma (unwind) verisi: bir istisna fonksiyondan geçerken yığındaki değişikliklerin nasıl geri alınacağı.')],
    [/^\.drectve/, t('Options for the linker, as text: libraries to search, functions to export. They are not copied into the program.', 'Bağlayıcı için metin olarak seçenekler: aranacak kütüphaneler, dışa aktarılacak fonksiyonlar. Programa kopyalanmaz.')],
    [/^\.debug\$S/, t('CodeView symbols: functions, variables and line numbers for a debugger.', 'CodeView sembolleri: hata ayıklayıcı için fonksiyonlar, değişkenler ve satır numaraları.')],
    [/^\.debug\$T/, t('CodeView types, or the name of the PDB file that holds them.', 'CodeView türleri ya da onları tutan PDB dosyasının adı.')],
    [/^\.debug\$P/, t('CodeView types of a precompiled header.', 'Önceden derlenmiş bir başlığın CodeView türleri.')],
    [/^\.debug\$H/, t('Hashes of the CodeView types, so a linker can merge them faster.', 'CodeView türlerinin hash’leri; bağlayıcı türleri daha hızlı birleştirebilir.')],
    [/^\.debug\$F/, t('Frame data of x86 functions that do not keep a frame pointer.', 'Çerçeve işaretçisi tutmayan x86 fonksiyonlarının çerçeve verisi.')],
    [/^\.z?debug_/, t('DWARF debugging data, as compilers for MinGW write it.', 'DWARF hata ayıklama verisi; MinGW için derleyen derleyiciler yazar.')],
    [/^\.idata/, t('A piece of an import table. The linker sorts the pieces by the number after “$”.', 'Bir içe aktarım tablosunun parçası. Bağlayıcı parçaları “$” işaretinden sonraki sayıya göre sıralar.')],
    [/^\.edata/, t('Export tables.', 'Dışa aktarım tabloları.')],
    [/^\.CRT/, t('Pointers to functions the C runtime calls before or after main, sorted by the letters after “$”.', 'C çalışma zamanının main’den önce ya da sonra çağırdığı fonksiyonların işaretçileri; “$” işaretinden sonraki harflere göre sıralanır.')],
    [/^\.[cd]tors/, t('Pointers to functions that run before main or at exit.', 'main’den önce ya da çıkışta çalışan fonksiyonların işaretçileri.')],
    [/^\.tls/, t('Thread-local storage template.', 'İş parçacığına özel depolama şablonu.')],
    [/^\.rsrc/, t('Resources: icons, version info, manifests.', 'Kaynaklar: simgeler, sürüm bilgisi, manifest’ler.')],
    [/^\.sxdata/, t('Symbol numbers of the exception handlers of x86 code (/SAFESEH).', 'x86 kodundaki istisna işleyicilerinin sembol numaraları (/SAFESEH).')],
    [/^\.g(fids|iats|ljmp|ehcont)/, t('Symbol numbers of the targets Control Flow Guard allows.', 'Control Flow Guard’ın izin verdiği hedeflerin sembol numaraları.')],
    [/^\.eh_frame/, t('Unwind tables in the DWARF format, as compilers for MinGW write them.', 'DWARF biçiminde geri sarma (unwind) tabloları; MinGW için derleyen derleyiciler yazar.')],
    [/^\.llvm_addrsig/, t('Symbols whose address is used, so LLVM’s linker knows which functions it must not merge.', 'Adresi kullanılan semboller; LLVM bağlayıcısı hangi fonksiyonları birleştirmemesi gerektiğini buradan bilir.')],
    [/^\.chks64/, t('Written by newer Microsoft compilers and not documented: a checksum per section. Not checked here.', 'Yeni Microsoft derleyicilerinin yazdığı, belgelenmemiş bir bölüm: her bölüm için bir sağlama. Burada denetlenmez.')],
  ];
  return d.find(([re]) => re.test(name))?.[1] ?? t('Section contents.', 'Bölüm içeriği.');
}

interface Sec {
  /** Header offset, name, and the name as the header spells it. */
  q: number;
  name: string;
  raw: string;
  va: number;
  size: number;
  ptr: number;
  rel: number;
  /** Relocations, with the record that holds their count when there are more than 65,535. */
  nrel: number;
  ovfl: boolean;
  lin: number;
  nlin: number;
  ch: number;
  /** Its data or relocations lie over another structure. */
  over?: true;
}

/** Names behind an offset of the string table. */
interface Strings {
  o: number;
  n: number;
  at(off: number): string | null;
}

const clean = (s: string) => s.replace(/[\0-\x1f\x7f]/g, '·');
const stamp = (x: Int) => (Number(x) ? new Date(Number(x) * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '0');
const cstr = (b: Uint8Array, r: Reader, o: number, z: number) => {
  let e = o;
  while (e < z && b[e]) e++;
  return clean(r.utf(o, e - o));
};

function strings(b: Uint8Array, r: Reader, h: Head): Strings {
  const o = h.symptr ? h.symptr + h.nsym * h.each : b.length;
  // some old tools leave the size 0 when there are no names
  const n = o + 4 <= b.length ? Math.max(4, r.u32(o)) : 0;
  return { o, n, at: (off) => (off < 4 || off >= n || o + off >= b.length ? null : cstr(b, r, o + off, Math.min(b.length, o + n, o + off + NAME_MAX))) };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function sections(b: Uint8Array, r: Reader, h: Head, str: Strings): Sec[] {
  const out: Sec[] = [];
  for (let i = 0; i < Math.min(h.nsec, READ_SECTIONS); i++) {
    const q = h.st + i * 40;
    if (q + 40 > b.length) break;
    const raw = cstr(b, r, q, q + 8);
    // “/” and a decimal offset; past 9,999,999 “//” and six base-64 digits
    const off = /^\/\d+$/.test(raw) ? Number(raw.slice(1)) : /^\/\/[A-Za-z0-9+/]{6}$/.test(raw) ? [...raw.slice(2)].reduce((n, c) => n * 64 + B64.indexOf(c), 0) : 0;
    const ch = r.u32(q + 36);
    const rel = r.u32(q + 24);
    const ovfl = !!(ch & 0x1000000) && r.u16(q + 32) === 0xffff && rel + 10 <= b.length;
    out.push({ q, raw, name: (off && str.at(off)) || raw, va: r.u32(q + 12), size: r.u32(q + 16), ptr: r.u32(q + 20), rel, nrel: ovfl ? r.u32(rel) : r.u16(q + 32), ovfl, lin: r.u32(q + 28), nlin: r.u16(q + 34), ch });
  }
  return out;
}

/** Bytes a section has in the file: none for uninitialised data, whose size is only memory. */
const stored = (s: Sec) => (s.ptr && !((s.ch & 0xe0) === 0x80) ? s.size : 0);

export function coff(b: Uint8Array, B: Builder) {
  const h = head(b);
  if (!h) return anonymous(b, B);
  const { t } = B;
  const r = reader(b, true);
  const L = b.length;
  const str = strings(b, r, h);
  const secs = sections(b, r, h, str);
  const end = h.st + h.nsec * 40;
  const cut = () => B.short(L);

  // ---- what lies where: overlaps, and the bytes nothing points to ----
  const used: [number, number, Sec?][] = [[0, end]];
  if (h.symptr) used.push([h.symptr, str.o + str.n]);
  for (const s of secs) {
    if (stored(s)) used.push([s.ptr, s.ptr + s.size, s]);
    if (s.nrel && s.rel) used.push([s.rel, s.rel + s.nrel * 10, s]);
    if (s.nlin && s.lin) used.push([s.lin, s.lin + s.nlin * 6, s]);
  }
  used.sort((x, y) => x[0] - y[0]);
  const holes: [number, number][] = [];
  let done = 0;
  let owner: Sec | undefined;
  for (const [a, z, s] of used) {
    if (a > done && done < L) holes.push([done, Math.min(a, L)]);
    if (a < done && (s ?? owner)) (s ?? owner)!.over = true;
    if (z > done) [done, owner] = [z, s];
  }

  // ---- header ----
  B.group(t('COFF file header', 'COFF dosya başlığı'));
  const machine = t('Processor the code is for. COFF has no signature: these two bytes are also the first of the file.', 'Kodun hangi işlemci için olduğu. COFF’un imzası yoktur; dosya bu iki byte ile başlar.');
  if (h.big) {
    B.add(0, 2, 'sig', 'Sig1', '0', t('0, a machine type no ordinary object has: with Sig2 it marks an anonymous object.', '0: sıradan bir nesne dosyasında bulunmayan bir makine türü. Sig2 ile birlikte anonim nesneyi gösterir.'));
    B.add(2, 2, 'sig', 'Sig2', '0xFFFF');
    seq(r, B, 4, [
      ['v', 2, 'hdr', 'Version', undefined, t('2 for an object with an extended header (/bigobj).', 'Genişletilmiş başlıklı (/bigobj) nesnede 2.')],
      ['m', 2, 'hdr', 'Machine', named(MACHINE), t('Processor the code is for.', 'Kodun hangi işlemci için olduğu.')],
      ['ts', 4, 'hdr', 'TimeDateStamp', stamp, WHEN(t)],
    ]);
    B.add(12, 16, 'sig', 'ClassID', t('extended object (/bigobj)', 'genişletilmiş nesne (/bigobj)'), t('Id {D1BAA1C7-BAEE-4BA9-AF20-FAF66AA4DCB8}, which every /bigobj file has.', 'Her /bigobj dosyasında bulunan {D1BAA1C7-BAEE-4BA9-AF20-FAF66AA4DCB8} kimliği.'));
    seq(r, B, 28, [['sd', 4, 'len', 'SizeOfData', by], ['fl', 4, 'hdr', 'Flags', hx], ['ms', 4, 'len', 'MetaDataSize', by], ['mo', 4, 'len', 'MetaDataOffset', hx]]);
  } else {
    B.add(0, 2, 'hdr', 'Machine', named(MACHINE)(h.machine), machine);
  }
  const o = h.big ? 44 : 2;
  B.add(o, h.big ? 4 : 2, 'len', 'NumberOfSections', h.nsec, h.big ? t('32 bits here; the 16-bit field of an ordinary object ends at 65,279 sections.', 'Burada 32 bit; sıradan bir nesnedeki 16 bitlik alan en çok 65.279 bölüme yeter.') : t('Entries in the section table.', 'Bölüm tablosundaki kayıt sayısı.'));
  if (end > L) B.bad(true), cut();
  if (!h.big) B.add(4, 4, 'hdr', 'TimeDateStamp', stamp(r.u32(4)), WHEN(t));
  B.add(o + (h.big ? 4 : 6), 4, 'len', 'PointerToSymbolTable', hx(h.symptr), t('File offset of the symbol table; 0 when there is none.', 'Sembol tablosunun dosya ofseti; tablo yoksa 0.'));
  if (h.symptr >= L) B.bad(true), cut();
  B.add(o + (h.big ? 8 : 10), 4, 'len', 'NumberOfSymbols', h.nsym, t('Records of the symbol table, auxiliary records included. The string table starts right after them.', 'Yardımcı kayıtlar dahil sembol tablosundaki kayıt sayısı. String tablosu hemen arkalarından başlar.'));
  if (h.nsym && (!h.symptr || str.o > L)) B.bad(!!h.symptr), h.symptr && cut();
  if (!h.big) {
    B.add(16, 2, 'len', 'SizeOfOptionalHeader', by(r.u16(16)), t('0 in nearly every object file: only programs and DLLs need an optional header.', 'Hemen her nesne dosyasında 0: isteğe bağlı başlığa yalnızca programlar ve DLL’ler gerek duyar.'));
    B.add(18, 2, 'hdr', 'Characteristics', flags(FILE_FLAGS)(r.u16(18)), t('Attributes of the file; compilers usually leave them 0.', 'Dosyanın özellikleri; derleyiciler çoğunlukla 0 bırakır.'));
    B.bits(fileBits(t));
    if (h.st > 20 && L > 20) {
      B.group(t('Optional header', 'İsteğe bağlı başlık'));
      B.add(20, Math.min(h.st, L) - 20, 'dat', t('Optional header', 'İsteğe bağlı başlık'), by(h.st - 20), t('The header a program has. Linkers skip it in an object; Visual C++ 6 left one in the objects of its import libraries.', 'Programlarda bulunan başlık. Bağlayıcılar nesnede onu atlar; Visual C++ 6, içe aktarma kütüphanelerindeki nesnelerde bırakmıştır.'));
      if (h.st > L) B.bad(true), cut();
    }
  }

  // ---- symbols: read first, since relocations name them ----
  const have = h.symptr ? Math.min(h.nsym, Math.max(0, Math.floor((L - h.symptr) / h.each))) : 0;
  const at = (i: number) => h.symptr + i * h.each;
  const aux = new Uint8Array(have);
  const table = symbolReader(b, r, h, str, at, have);
  for (let i = 0; i < have; ) {
    const n = b[at(i) + h.each - 1]!;
    aux.fill(1, i + 1, Math.min(have, i + 1 + n));
    i += 1 + n;
  }
  const label = (i: number) => (i < have ? (aux[i] ? t('an auxiliary record', 'bir yardımcı kayıt') : table.name(i) || t('(no name)', '(adı yok)')) : i < h.nsym ? t('its record is missing', 'kaydı eksik') : t('no such symbol', 'böyle bir sembol yok'));

  // ---- section headers and what they point to ----
  const align = (x: Int) => (Number(x) >>> 20) & 15;
  const bits = secBits(t);
  let relocsLeft = MAX_RELOCS;
  let linesLeft = MAX_LINES;
  // tables that lie over each other could make a small file cost a lot: together they are read no more than once over
  let budget = L / 10 + 1000;
  let unchecked = 0;
  const relocs = RELOCS[h.machine];
  secs.slice(0, MAX_SECTIONS).forEach((s, i) => {
    const { q } = s;
    B.group(t(`Section header #${i + 1} · `, `Bölüm başlığı #${i + 1} · `) + s.name);
    B.add(q, 8, 'str', 'Name', s.raw + (s.name === s.raw ? '' : ' → ' + s.name), t('Section name, 8 bytes. A longer one is in the string table: “/” and its offset. Of a name with “$” the linker keeps the part in front and sorts by the rest.', 'Bölüm adı, 8 byte. Daha uzun ad string tablosundadır: “/” ve ofseti. “$” içeren adın bağlayıcı yalnızca ön kısmını tutar, geri kalanına göre sıralar.'));
    if (s.name === s.raw && /^\/[\d/]/.test(s.raw)) B.bad(str.n ? 'error' : true);
    B.add(q + 8, 4, 'len', 'VirtualSize', by(r.u32(q + 8)), t('0 in an object file.', 'Nesne dosyasında 0.'));
    B.add(q + 12, 4, 'len', 'VirtualAddress', hx(s.va), t('0 in most object files: the linker chooses the address.', 'Çoğu nesne dosyasında 0: adresi bağlayıcı seçer.'));
    B.add(q + 16, 4, 'len', 'SizeOfRawData', by(s.size), t('Size of the section; for uninitialised data the memory it needs.', 'Bölümün boyutu; ilk değeri olmayan veride gereken bellek.'));
    B.add(q + 20, 4, 'len', 'PointerToRawData', hx(s.ptr) + (s.over ? t(' · lies over another structure', ' · başka bir yapının üzerine biniyor') : ''), t('File offset of the data; 0 when the section has none in the file.', 'Verinin dosya ofseti; bölümün dosyada verisi yoksa 0.'));
    if (stored(s) && s.ptr + s.size > L) B.bad(true), cut();
    else if (s.over) B.bad('error');
    else if (!s.ptr && s.size && !(s.ch & 0x80)) B.bad('warn');
    B.add(q + 24, 4, 'len', 'PointerToRelocations', hx(s.rel));
    if (s.nrel && s.rel + s.nrel * 10 > L) B.bad(true), cut();
    B.add(q + 28, 4, 'len', 'PointerToLinenumbers', hx(s.lin));
    if (s.nlin && s.lin + s.nlin * 6 > L) B.bad(true), cut();
    else if (s.lin && !s.nlin) B.bad('warn');
    B.add(q + 32, 2, 'len', 'NumberOfRelocations', r.u16(q + 32) + (s.ovfl ? t(` · the real count is in the first record: ${s.nrel}`, ` · gerçek sayı ilk kayıtta: ${s.nrel}`) : ''), t('Places in the section the linker has to fill in.', 'Bölümde bağlayıcının doldurması gereken yerlerin sayısı.'));
    if (s.nrel && !s.rel) B.bad('error');
    B.add(q + 34, 2, 'len', 'NumberOfLinenumbers', s.nlin, t('COFF line numbers, no longer used; 0 in today’s objects.', 'Artık kullanılmayan COFF satır numaraları; bugünkü nesnelerde 0.'));
    if (s.nlin && !s.lin) B.bad('error');
    B.add(q + 36, 4, 'hdr', 'Characteristics', flags(SEC_FLAGS)(s.ch) + (align(s.ch) ? t(' · align ', ' · hizalama ') + (1 << (align(s.ch) - 1)) : ''), t('What the section holds, how it is aligned, and what the program may do with it.', 'Bölümün ne taşıdığı, nasıl hizalandığı ve programın onunla ne yapabileceği.'));
    B.bits(bits);
    if (align(s.ch) === 15) B.bad('error');

    if (stored(s) && s.ptr < L) content(b, r, B, s);

    const n = s.rel ? Math.min(s.nrel, Math.max(0, Math.floor((L - s.rel) / 10))) : 0;
    if (n && s.rel < L) {
      B.group(t('Relocations · ', 'Yeniden konumlamalar · ') + s.name);
      const from = s.ovfl ? 1 : 0;
      if (s.ovfl) {
        B.add(s.rel, 4, 'len', t('Number of relocations', 'Yeniden konumlama sayısı'), s.nrel, t('The 16-bit field of the section header is too small, so the count is here. It includes this record.', 'Bölüm başlığındaki 16 bitlik alan yetmediği için sayı burada durur. Bu kaydın kendisi de sayıya dahildir.'));
        B.add(s.rel + 4, 6, 'dat', t('Unused', 'Kullanılmıyor'), '6 byte');
      }
      // PAIR holds a number instead of a symbol, and ABSOLUTE is skipped by linkers
      const free = (type: number) => type === 0 || relocs?.[type] === 'PAIR';
      const wrong = (p: number) => {
        const type = r.u16(p + 8);
        const i = r.u32(p + 4);
        return [!free(type) && r.u32(p) - s.va >>> 0 >= s.size, !free(type) && (i >= have || !!aux[i]), !!relocs && !relocs[type]] as const;
      };
      const shown = Math.min(n, from + relocsLeft);
      relocsLeft -= shown - from;
      budget -= shown;
      for (let k = from; k < shown; k++) {
        const p = s.rel + k * 10;
        const [far, sym, odd] = wrong(p);
        const type = r.u16(p + 8);
        const i = r.u32(p + 4);
        B.add(p, 4, 'len', 'VirtualAddress', hx(r.u32(p)) + (far ? t(' · past the end of the section', ' · bölümün sonunu aşıyor') : ''), k > from ? '' : t('Place in the section the linker changes.', 'Bağlayıcının bölümde değiştireceği yer.'));
        if (far) B.bad('error');
        B.add(p + 4, 4, 'len', 'SymbolTableIndex', free(type) ? i : `${i} → ${label(i)}`, k > from ? '' : t('The symbol whose address goes there, by its record number in the symbol table.', 'Adresi oraya yazılacak sembol; sembol tablosundaki kayıt numarasıyla verilir.'));
        if (sym) B.bad(i >= have && have < h.nsym ? true : 'error');
        B.add(p + 8, 2, 'hdr', 'Type', hx(type) + (relocs ? ' · ' + (relocs[type] ?? '?') : ''), k > from ? '' : t('How the address is written, in the terms of the processor: whole, as a distance, or split over an instruction.', 'Adresin nasıl yazılacağı, işlemciye göre: bütün olarak, uzaklık olarak ya da bir komutun bitlerine bölünmüş.'));
        if (odd) B.bad('warn');
      }
      if (n > shown) {
        const most = Math.min(n - shown, Math.max(0, Math.floor(budget)));
        budget -= most;
        let bad = 0;
        for (let k = shown; k < shown + most; k++) if (wrong(s.rel + k * 10).some(Boolean)) bad++;
        unchecked += n - shown - most;
        const rest = n - shown;
        B.add(s.rel + shown * 10, rest * 10, 'dat', t('More relocations', 'Diğer yeniden konumlamalar'), `${rest} × 10 byte` + (most < rest ? t(` · ${rest - most} not checked`, ` · ${rest - most} tanesi denetlenmedi`) : '') + (bad ? t(` · ${bad} wrong`, ` · ${bad} tanesi hatalı`) : ''), t(`Only the first ${MAX_RELOCS.toLocaleString('en')} relocations of a file have fields of their own; these are read in the same way.`, `Bir dosyanın yalnızca ilk ${MAX_RELOCS.toLocaleString('tr')} yeniden konumlaması ayrı alanlara bölünür; bunlar da aynı biçimde okunur.`));
        if (bad) B.bad('error');
      }
    }
    const lines = s.lin && s.lin < L ? Math.min(s.nlin, Math.floor((L - s.lin) / 6)) : 0;
    if (lines) {
      B.group(t('Line numbers · ', 'Satır numaraları · ') + s.name);
      const shown = Math.min(lines, linesLeft);
      linesLeft -= shown;
      for (let k = 0; k < shown; k++) {
        const p = s.lin + k * 6;
        const line = r.u16(p + 4);
        B.add(p, 4, 'len', line ? 'VirtualAddress' : 'SymbolTableIndex', line ? hx(r.u32(p)) : `${r.u32(p)} → ${label(r.u32(p))}`, k ? '' : t('Address of the code of a line. When the line number is 0, the symbol of the function that starts here.', 'Bir satırın kodunun adresi. Satır numarası 0 ise burada başlayan fonksiyonun sembolü.'));
        if (!line && (r.u32(p) >= have || aux[r.u32(p)])) B.bad('error');
        B.add(p + 4, 2, 'hdr', 'Linenumber', line, k ? '' : t('Line of the source, counted from the start of the function.', 'Kaynaktaki satır; fonksiyonun başından sayılır.'));
      }
      if (lines > shown) B.add(s.lin + shown * 6, (lines - shown) * 6, 'dat', t('More line numbers', 'Diğer satır numaraları'), `${lines - shown} × 6 byte`);
    }
  });
  if (secs.length > MAX_SECTIONS || h.nsec > READ_SECTIONS) {
    B.group(t('More section headers', 'Diğer bölüm başlıkları'));
    B.add(h.st + MAX_SECTIONS * 40, Math.min(end, L) - h.st - MAX_SECTIONS * 40, 'hdr', t('More section headers', 'Diğer bölüm başlıkları'), `${h.nsec - MAX_SECTIONS} × 40 byte`);
    B.partial(t(`Only the first ${MAX_SECTIONS.toLocaleString('en')} sections are mapped.`, `Yalnızca ilk ${MAX_SECTIONS.toLocaleString('tr')} bölüm eşlendi.`));
  } else if (unchecked) B.partial(t('Relocation tables lie over each other; not all of them were checked.', 'Yeniden konumlama tabloları üst üste biniyor; hepsi denetlenmedi.'));

  // the record of @comp.id, which names the tool that made the object
  let tool = 0;
  while (tool < Math.min(have, MAX_SYMBOLS) && !(table.sect(tool) === -1 && table.name(tool) === '@comp.id')) tool += 1 + table.auxs(tool);
  const comp = tool < Math.min(have, MAX_SYMBOLS) ? { o: at(tool), prod: r.u32(at(tool) + 8) >>> 16, build: r.u16(at(tool) + 8) } : null;
  symbols(b, r, B, h, secs, str, table, have, comp);
  if (h.symptr && str.o < L) stringTable(b, r, B, str);
  else if (h.symptr) cut();

  B.group(t('Between the structures', 'Yapıların arası'));
  for (const [a, z] of holes.slice(0, MAX_SECTIONS)) {
    const blank = b.subarray(a, z).every((x) => !x);
    B.add(a, z - a, 'dat', blank ? t('Padding', 'Dolgu') : t('Bytes nothing points to', 'Hiçbir şeyin göstermediği byte’lar'), by(z - a), blank ? t('Zero bytes in front of the next structure.', 'Sonraki yapının önündeki sıfır byte’lar.') : t('Compilers leave no such bytes: an offset or a count in front of them is probably wrong.', 'Derleyiciler böyle byte’lar bırakmaz: önlerindeki bir ofset ya da sayı büyük olasılıkla yanlış.'));
    if (!blank) B.bad('warn');
  }
  rest(b, B, done);
  findings(b, B, secs, h, comp);
  tour(b, r, B, h, secs, str, table, label);
}

const WHEN = (t: T) => t('Compile time as Unix seconds. 0, or a hash instead of a time, when the same source is to give the same file.', 'Derleme zamanı (Unix saniyesi). Aynı kaynağın aynı dosyayı vermesi istenmişse 0 ya da zaman yerine bir özet.');

/** Bytes after the last structure. */
function rest(b: Uint8Array, B: Builder, end: number) {
  const { t } = B;
  const n = b.length - end;
  if (n <= 0) return;
  const blank = b.subarray(end).every((x) => !x);
  B.group(t('After the object', 'Nesneden sonra'));
  B.add(end, n, 'dat', blank ? t('Padding', 'Dolgu') : t('Trailing data', 'Sondaki veri'), by(n), t('Bytes after the last structure of the object; nothing points to them.', 'Nesnenin son yapısından sonraki byte’lar; hiçbir şey onları göstermez.'));
  if (!blank) B.bad('warn');
  B.trailing();
}

/** Sections that start with a CodeView signature. */
const MARK = /^\.debug\$[STP]/;

/** The data of one section: linker options and compiler names as text, CodeView with its signature, the rest as a block. */
function content(b: Uint8Array, r: Reader, B: Builder, s: Sec) {
  const { t } = B;
  const n = Math.min(s.size, b.length - s.ptr);
  const desc = sectionDesc(t, s.name);
  B.group(t('Section data · ', 'Bölüm verisi · ') + s.name);
  // the pieces for single functions that Visual C++ 6 writes start with a record at once: its length, then its type
  const bare = n >= 4 && !CV[r.u32(s.ptr)] && r.u16(s.ptr) >= 2 && r.u16(s.ptr) + 2 <= n && r.u16(s.ptr + 2) >= 0x1000 && r.u16(s.ptr + 2) < 0x1200;
  if (MARK.test(s.name) && n >= 4 && !bare) {
    const v = r.u32(s.ptr);
    B.add(s.ptr, 4, 'sig', t('CodeView signature', 'CodeView imzası'), `${v} · ${CV[v] ?? '?'}`, t('Version of the CodeView data: 4 (C13) since Visual C++ 7.', 'CodeView verisinin sürümü: Visual C++ 7’den beri 4 (C13).'));
    if (!CV[v]) B.bad('warn');
    if (s.size > 4) B.add(s.ptr + 4, s.size - 4, 'dat', s.name, by(s.size - 4), desc);
    return;
  }
  const text = s.name === '.drectve' || s.name === '.rdata$zzz' || s.name === '.comment';
  B.add(s.ptr, s.size, text ? 'str' : 'dat', s.name, text ? clean(r.utf(s.ptr, Math.min(n, 1024)).replace(/^\ufeff/, '').replace(/\0+$/, '')).trim() : by(s.size), desc);
}

interface Table {
  /** Offset of record i. */
  at(i: number): number;
  name(i: number): string;
  /** False when the name is an offset the string table does not have. */
  named(i: number): boolean;
  /** Section number: from 1, or 0 undefined, -1 absolute, -2 debug. */
  sect(i: number): number;
  type(i: number): number;
  cls(i: number): number;
  auxs(i: number): number;
}

function symbolReader(b: Uint8Array, r: Reader, h: Head, str: Strings, at: (i: number) => number, have: number): Table {
  const far = (i: number) => (r.u32(at(i)) ? 0 : r.u32(at(i) + 4));
  const x = h.big ? 2 : 0;
  return {
    at,
    name: (i) => (i >= have ? '' : far(i) ? (str.at(far(i)) ?? '') : cstr(b, r, at(i), at(i) + 8)),
    named: (i) => !far(i) || (far(i) >= 4 && far(i) < str.n),
    sect: (i) => (h.big ? r.u32(at(i) + 12) | 0 : ((n) => (n > 0xfeff ? n - 0x10000 : n))(r.u16(at(i) + 12))),
    type: (i) => r.u16(at(i) + 14 + x),
    cls: (i) => b[at(i) + 16 + x]!,
    auxs: (i) => b[at(i) + 17 + x]!,
  };
}

function symbols(b: Uint8Array, r: Reader, B: Builder, h: Head, secs: Sec[], str: Strings, S: Table, have: number, comp: Comp) {
  if (!have) return;
  const { t } = B;
  const place = (n: number) => (n > 0 ? `${n} · ${secs[n - 1]?.name ?? (n > h.nsec ? t('no such section', 'böyle bir bölüm yok') : '?')}` : `${n} · ${{ 0: t('not defined here, comes from another object', 'burada tanımlı değil, başka bir nesneden gelir'), [-1]: t('absolute, an address in no section', 'mutlak, hiçbir bölümde olmayan bir değer'), [-2]: t('debugging record', 'hata ayıklama kaydı') }[n] ?? '?'}`);
  const badSect = (n: number) => n > h.nsec || n < -2;
  // a label may stand right behind the last byte, but no further
  const past = (n: number, cls: number, value: number) => n > 0 && n <= secs.length && (cls === 2 || cls === 3 || cls === 6) && value - secs[n - 1]!.va >>> 0 > secs[n - 1]!.size;
  // sums over sections that share bytes would add up: together no more than the file's length
  let sums = b.length;
  let i = 0;
  let bad = 0;
  const first = { value: true, sect: true, type: true, cls: true, aux: true };
  const once = (k: keyof typeof first, s: string) => (first[k] ? ((first[k] = false), s) : '');
  while (i < have) {
    const p = S.at(i);
    const n = S.auxs(i);
    const sect = S.sect(i);
    const over = i + 1 + n > h.nsym;
    if (i >= MAX_SYMBOLS) {
      if (over || badSect(sect) || !S.named(i) || past(sect, S.cls(i), r.u32(p + 8))) bad++;
      i += 1 + n;
      continue;
    }
    const x = h.big ? 2 : 0;
    const name = S.name(i);
    const cls = S.cls(i);
    const type = S.type(i);
    const value = r.u32(p + 8);
    const file = cls === 103;
    B.group(t(`Symbol #${i} · `, `Sembol #${i} · `) + name);
    const far = !r.u32(p);
    const out = past(sect, cls, value);
    B.add(p, 8, 'str', 'Name', (far ? t(`string table +${r.u32(p + 4)} → `, `string tablosu +${r.u32(p + 4)} → `) : '') + (name || (S.named(i) ? t('(no name)', '(adı yok)') : t('past the end of the table', 'tablonun sonunu aşıyor'))), i ? '' : t('Up to 8 bytes of text. A longer name is in the string table: four zero bytes, then its offset there.', 'En çok 8 byte metin. Daha uzun ad string tablosundadır: dört sıfır byte’ı, ardından oradaki ofseti.'));
    if (!S.named(i)) B.bad(str.o + str.n > b.length || !str.n ? true : 'error');
    const tool = comp && p === comp.o ? richTool(comp.prod, comp.build) : null;
    B.add(p + 8, 4, 'len', 'Value', hx(value) + (tool ? ` · ${tool.tool || '?'} · ${t('build', 'derleme')} ${value & 0xffff}${tool.vs ? ' · ' + tool.vs : ''}` : sect === 0 && cls === 2 && value ? t(` · common, ${value} byte`, ` · ortak (common), ${value} byte`) : out ? t(' · past the end of the section', ' · bölümün sonunu aşıyor') : ''), tool
      ? t('Product and build number of the tool that made the object. The linker counts them and writes them into the Rich header of the program.', 'Nesneyi üreten aracın ürün ve derleme numarası. Bağlayıcı bunları sayar ve programın Rich başlığına yazar.')
      : name === '@feat.00' ? t('Flags of the object for the linker. Bit 0: its exception handlers are registered, which /SAFESEH needs.', 'Nesnenin bağlayıcıya yönelik bayrakları. 0. bit: istisna işleyicileri kayıtlıdır; /SAFESEH bunu gerektirir.')
      : once('value', t('Offset of the symbol in its section. 0 when the symbol comes from another object, or the size of the memory it needs.', 'Sembolün bölümündeki ofseti. Sembol başka bir nesneden geliyorsa 0 ya da gereken bellek boyutu.')));
    if (out) B.bad('error');
    B.add(p + 12, h.big ? 4 : 2, 'len', 'SectionNumber', place(sect), once('sect', t('Section that holds the symbol, counted from 1.', 'Sembolün bulunduğu bölüm; saymaya 1’den başlanır.')));
    if (badSect(sect)) B.bad('error');
    B.add(p + 14 + x, 2, 'hdr', 'Type', hx(type) + (type >> 4 === 2 ? t(' · function', ' · fonksiyon') : ''), once('type', t('0x20 for a function; other values are hardly used today.', 'Fonksiyonda 0x20; öteki değerler bugün pek kullanılmaz.')));
    B.add(p + 16 + x, 1, 'hdr', 'StorageClass', `${cls} · ${CLASS[cls] ?? '?'}`, once('cls', t('EXTERNAL: other objects may use it. STATIC: only this one; with the value 0 and an auxiliary record it names a section.', 'EXTERNAL: başka nesneler kullanabilir. STATIC: yalnızca bu nesne; değeri 0 ise ve yardımcı kaydı varsa bir bölümü adlandırır.')));
    if (!CLASS[cls]) B.bad('warn');
    B.add(p + 17 + x, 1, 'len', 'NumberOfAuxSymbols', n, once('aux', t('Records after this one that belong to it; they count as symbols too.', 'Bu kayıttan sonra gelen ve ona ait olan kayıtlar; onlar da sembol sayılır.')));
    if (over) B.bad('error');
    const m = Math.min(n, have - i - 1);
    if (m && file) {
      const a = S.at(i + 1);
      B.add(a, m * h.each, 'str', t('Source file name', 'Kaynak dosya adı'), cstr(b, r, a, Math.min(a + m * h.each, a + 1024)), t('Name of the source file, over as many auxiliary records as it needs.', 'Kaynak dosyanın adı; gerektiği kadar yardımcı kayda yayılır.'));
    } else for (let k = 0; k < m; k++) {
      const a = S.at(i + 1 + k);
      const sec = k ? undefined : sect > 0 && cls === 3 && type >> 4 !== 2 ? secs[sect - 1] : undefined;
      if (sec) sums = sectionAux(b, r, B, a, h, secs, sec, sums, !!comp && comp.prod < 0x5a);
      else if (!k && (cls === 105 || (cls === 2 && sect === 0 && !value))) {
        const tag = r.u32(a);
        B.add(a, 4, 'len', 'TagIndex', `${tag} → ${tag < have ? S.name(tag) : t('no such symbol', 'böyle bir sembol yok')}`, t('Weak external: the symbol used in its place when no other object defines it.', 'Zayıf dış sembol: başka bir nesne tanımlamazsa yerine kullanılan sembol.'));
        if (tag >= h.nsym) B.bad('error');
        B.add(a + 4, 4, 'hdr', 'Characteristics', `${r.u32(a + 4)} · ${WEAK[r.u32(a + 4)] ?? '?'}`, t('Whether libraries are searched for the symbol first.', 'Sembolün önce kütüphanelerde aranıp aranmayacağı.'));
        B.add(a + 8, h.each - 8, 'dat', t('Unused', 'Kullanılmıyor'), by(h.each - 8));
      } else if (!k && cls === 101) {
        B.add(a, 4, 'dat', t('Unused', 'Kullanılmıyor'), '4 byte');
        B.add(a + 4, 2, 'hdr', 'Linenumber', r.u16(a + 4), t('Line of the source where the function begins (.bf) or ends (.ef).', 'Fonksiyonun kaynakta başladığı (.bf) ya da bittiği (.ef) satır.'));
        B.add(a + 6, 6, 'dat', t('Unused', 'Kullanılmıyor'), '6 byte');
        B.add(a + 12, 4, 'len', 'PointerToNextFunction', r.u32(a + 12), t('Record number of the next .bf symbol, 0 for the last one.', 'Sonraki .bf sembolünün kayıt numarası; sonuncusunda 0.'));
        B.add(a + 16, h.each - 16, 'dat', t('Unused', 'Kullanılmıyor'), by(h.each - 16));
      } else if (!k && type >> 4 === 2 && sect > 0) {
        B.add(a, 4, 'len', 'TagIndex', r.u32(a), t('Record number of the function’s .bf symbol.', 'Fonksiyonun .bf sembolünün kayıt numarası.'));
        B.add(a + 4, 4, 'len', 'TotalSize', by(r.u32(a + 4)), t('Size of the function’s code.', 'Fonksiyon kodunun boyutu.'));
        B.add(a + 8, 4, 'len', 'PointerToLinenumber', hx(r.u32(a + 8)), t('File offset of its first line number, 0 when there is none.', 'İlk satır numarasının dosya ofseti; yoksa 0.'));
        B.add(a + 12, 4, 'len', 'PointerToNextFunction', r.u32(a + 12), t('Record number of the next function, 0 for the last one.', 'Sonraki fonksiyonun kayıt numarası; sonuncusunda 0.'));
        B.add(a + 16, h.each - 16, 'dat', t('Unused', 'Kullanılmıyor'), by(h.each - 16));
      } else if (!k && cls === 107) {
        B.add(a, 2, 'hdr', 'AuxType', r.u8(a), t('1: a CLR token.', '1: CLR belirteci (token).'));
        B.add(a + 2, 4, 'len', 'SymbolTableIndex', r.u32(a + 2), t('The symbol the token stands for.', 'Belirtecin temsil ettiği sembol.'));
        B.add(a + 6, h.each - 6, 'dat', t('Unused', 'Kullanılmıyor'), by(h.each - 6));
      } else B.add(a, h.each, 'dat', t('Auxiliary record', 'Yardımcı kayıt'), by(h.each), t('More about the symbol before it, in a form this symbol’s class does not define.', 'Önceki sembole ait ek bilgi; bu sembolün sınıfı için tanımlı bir biçimi yok.'));
    }
    i += 1 + n;
  }
  const own = Math.min(have, MAX_SYMBOLS);
  let next = 0;
  while (next < own) next += 1 + S.auxs(next);
  B.group(t('More symbols', 'Diğer semboller'));
  if (next < have) {
    B.add(S.at(next), (have - next) * h.each, 'dat', t('More symbols', 'Diğer semboller'), `${have - next} × ${h.each} byte` + (bad ? t(` · ${bad} wrong`, ` · ${bad} tanesi hatalı`) : ''), t(`The first ${MAX_SYMBOLS.toLocaleString('en')} records have fields of their own; the names, values and section numbers of these are checked too, but not the checksums.`, `İlk ${MAX_SYMBOLS.toLocaleString('tr')} kaydın ayrı alanları var; bunların da adları, değerleri ve bölüm numaraları denetlenir, sağlamaları denetlenmez.`));
    if (bad) B.bad('error');
  }
  if (have < h.nsym) B.add(S.at(have), h.each, 'dat', t('Cut symbol', 'Yarım kalmış sembol'), by(h.each));
}

/** The auxiliary record behind a section's own symbol: size, counts, checksum and what to do with copies. Returns the bytes that may still be summed.
 *  Visual C++ 6 left checksums of an earlier state in sections that hold no code, so there (`old`) one that differs is no damage. */
function sectionAux(b: Uint8Array, r: Reader, B: Builder, a: number, h: Head, secs: Sec[], s: Sec, left: number, old: boolean) {
  const { t } = B;
  const len = r.u32(a);
  B.add(a, 4, 'len', 'Length', by(len), t('Size of the section, as in its header.', 'Bölümün boyutu; başlığındakiyle aynıdır.'));
  if (len !== s.size) B.bad('warn');
  B.add(a + 4, 2, 'len', 'NumberOfRelocations', r.u16(a + 4));
  if (!s.ovfl && r.u16(a + 4) !== s.nrel) B.bad('warn');
  B.add(a + 6, 2, 'len', 'NumberOfLinenumbers', r.u16(a + 6));
  if (r.u16(a + 6) !== s.nlin) B.bad('warn');
  const sum = r.u32(a + 8);
  const n = stored(s);
  let state = t(' · not set', ' · ayarlanmamış');
  let wrong = false;
  if (sum) {
    if (!n || s.ptr + n > b.length || n > left) state = t(' · not checked', ' · denetlenmedi');
    else {
      left -= n;
      wrong = jam(b, s.ptr, s.ptr + n) !== sum;
      state = !wrong ? t(' · valid', ' · doğru') : old && !(s.ch & 0x20) ? t(' · not that of the data; old Microsoft compilers leave such values here', ' · verininki değil; eski Microsoft derleyicileri burada böyle değerler bırakır') : t(' · MISMATCH', ' · UYUŞMUYOR');
      wrong &&= !old || !!(s.ch & 0x20);
    }
  }
  B.add(a + 8, 4, 'chk', 'CheckSum', hx(sum) + state, t('Checksum of the section data: a CRC-32 that starts from 0 and is not inverted at the end. Linkers compare it only for copies that must be equal.', 'Bölüm verisinin sağlaması: 0’dan başlayan ve sonunda tersi alınmayan bir CRC-32. Bağlayıcılar bunu yalnızca birebir aynı olması gereken kopyalarda karşılaştırır.'));
  if (wrong) B.bad('warn');
  const sel = b[a + 14]!;
  const num = r.u16(a + 12) + (h.big ? r.u16(a + 16) * 0x10000 : 0);
  B.add(a + 12, 2, 'len', 'Number', num + (sel === 5 ? ' · ' + (secs[num - 1]?.name ?? '?') : ''), t('For an ASSOCIATIVE section the one it is kept with, counted from 1; otherwise its own number.', 'ASSOCIATIVE bölümde birlikte tutulduğu bölüm; saymaya 1’den başlanır. Diğerlerinde bölümün kendi numarası.'));
  if (sel === 5 && (num < 1 || num > h.nsec)) B.bad('error');
  B.add(a + 14, 1, 'hdr', 'Selection', `${sel} · ${selection(t)[sel] ?? '?'}`, t('A COMDAT section may be in many objects, such as an inline function; this says which copy the linker keeps.', 'COMDAT bölümü birçok nesnede bulunabilir; örneğin satır içi (inline) bir fonksiyon. Bu alan, bağlayıcının hangi kopyayı tutacağını söyler.'));
  if (sel > 7) B.bad('warn');
  if (h.big) {
    B.add(a + 15, 1, 'dat', t('Unused', 'Kullanılmıyor'), '1 byte');
    B.add(a + 16, 2, 'len', 'HighNumber', r.u16(a + 16), t('Upper 16 bits of Number.', 'Number alanının üst 16 biti.'));
    B.add(a + 18, 2, 'dat', t('Unused', 'Kullanılmıyor'), '2 byte');
  } else B.add(a + 15, 3, 'dat', t('Unused', 'Kullanılmıyor'), '3 byte');
  return left;
}

/** CRC-32 with a start value of 0 and no final inversion. Four FF bytes in front bring the usual start value to 0. */
function jam(b: Uint8Array, a: number, z: number) {
  const c = new Uint8Array(z - a + 4).fill(0xff, 0, 4);
  c.set(b.subarray(a, z), 4);
  return ~crc32(c, 0, c.length) >>> 0;
}

function stringTable(b: Uint8Array, r: Reader, B: Builder, str: Strings) {
  const { t } = B;
  const L = b.length;
  B.group(t('String table', 'String tablosu'));
  if (str.o + 4 > L) {
    B.add(str.o, 4, 'len', t('Size of the string table', 'String tablosunun boyutu'), t('cut', 'yarım'));
    return;
  }
  B.add(str.o, 4, 'len', t('Size of the string table', 'String tablosunun boyutu'), by(r.u32(str.o)), t('These four bytes are counted too, so an empty table has the size 4.', 'Bu dört byte da sayılır; bu yüzden boş tablonun boyutu 4’tür.'));
  const z = str.o + str.n;
  if (z > L) B.bad(true), B.short(L);
  let p = str.o + 4;
  for (let i = 0; i < MAX_STRINGS && p < Math.min(z, L); i++) {
    let e = b.indexOf(0, p);
    const open = e < 0 || e >= z;
    if (open) e = Math.min(z, L);
    B.add(p, Math.min(e + 1, z) - p, 'str', t(`String at +${p - str.o}`, `+${p - str.o} ofsetindeki string`), cstr(b, r, p, Math.min(e, p + NAME_MAX)), i ? '' : t('A name closed by a zero byte. Symbols and sections give its offset from the start of the table.', 'Sıfır byte’ıyla kapanan bir ad. Semboller ve bölümler onun tablonun başına göre ofsetini verir.'));
    if (open) B.bad(z > L ? true : 'warn');
    p = e + 1;
  }
  if (p < Math.min(z, L)) B.add(p, z - p, 'str', t('More strings', 'Diğer string’ler'), by(z - p));
}

const IMPORT_TYPE: Record<number, string> = { 0: 'CODE', 1: 'DATA', 2: 'CONST' };
const IMPORT_NAME: Record<number, string> = { 0: 'ORDINAL', 1: 'NAME', 2: 'NAME_NOPREFIX', 3: 'NAME_UNDECORATE', 4: 'NAME_EXPORTAS' };

/** Objects that start with 00 00 FF FF and have no sections to read: import records, and private data of a compiler. */
function anonymous(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const L = b.length;
  const v = L >= 6 ? r.u16(4) : 0;
  B.group(v ? t('Anonymous object header', 'Anonim nesne başlığı') : t('Import record', 'İçe aktarma kaydı'));
  const h = seq(r, B, 0, [
    ['s1', 2, 'sig', 'Sig1', undefined, t('0, a machine type no ordinary object has.', '0: sıradan bir nesne dosyasında bulunmayan bir makine türü.')],
    ['s2', 2, 'sig', 'Sig2', hx, t('0xFFFF, where an ordinary object has its number of sections.', '0xFFFF; sıradan bir nesnede bölüm sayısının durduğu yer.')],
    ['v', 2, 'hdr', 'Version', undefined, t('0 for an import record, 1 or more for an object with a class id.', 'İçe aktarma kaydında 0, sınıf kimliği olan nesnede 1 ya da daha büyük.')],
    ['m', 2, 'hdr', 'Machine', named(MACHINE), t('Processor the code is for.', 'Kodun hangi işlemci için olduğu.')],
    ['ts', 4, 'hdr', 'TimeDateStamp', stamp, WHEN(t)],
  ]);
  if (L < (v ? 32 : 20)) {
    if (h._end < L) B.add(h._end, L - h._end, 'hdr', t('Cut header', 'Yarım kalmış başlık'), by(L - h._end));
    return B.short(L);
  }
  if (v) return classed(b, r, B, v);
  const n = r.u32(12);
  B.add(12, 4, 'len', 'SizeOfData', by(n), t('Length of the names after the 20-byte header.', '20 byte’lık başlıktan sonraki adların uzunluğu.'));
  if (20 + n > L) B.bad(true), B.short(L);
  const x = r.u16(18);
  const how = (x >> 2) & 7;
  B.add(16, 2, 'hdr', how ? 'Hint' : 'Ordinal', r.u16(16), how ? t('Place in the export name table of the DLL that is tried first.', 'DLL’in dışa aktarım ad tablosunda ilk denenen sıra.') : t('The function is imported by this number, not by name.', 'Fonksiyon adla değil bu numarayla içe aktarılır.'));
  B.add(18, 2, 'hdr', 'Type', `${IMPORT_TYPE[x & 3] ?? '?'} · ${IMPORT_NAME[how] ?? '?'}`, t('What is imported, and how its name in the DLL follows from the symbol.', 'Neyin içe aktarıldığı ve DLL’deki adının sembolden nasıl çıkarıldığı.'));
  if (!IMPORT_TYPE[x & 3] || !IMPORT_NAME[how]) B.bad('error');
  B.bits([
    { at: 0, w: 2, name: 'Type', desc: t('What is imported.', 'Ne içe aktarılıyor.'), vals: IMPORT_TYPE },
    { at: 2, w: 3, name: 'Name type', desc: t('How the name in the DLL follows from the symbol.', 'DLL’deki adın sembolden nasıl çıkarıldığı.'), vals: IMPORT_NAME },
  ]);
  const z = Math.min(L, 20 + n);
  const names: string[] = [];
  let p = 20;
  for (const [name, desc] of [
    [t('Symbol name', 'Sembol adı'), t('Name that object files use for the function, with the marks the compiler adds.', 'Nesne dosyalarının fonksiyon için kullandığı ad; derleyicinin eklediği işaretlerle birlikte.')],
    [t('DLL name', 'DLL adı'), t('The library Windows loads when the program starts.', 'Program başlarken Windows’un yüklediği kitaplık.')],
    ...(how === 4 ? [[t('Export name', 'Dışa aktarma adı'), t('Name of the function in the DLL, when it cannot be worked out from the symbol.', 'Sembolden çıkarılamadığında fonksiyonun DLL’deki adı.')] as const] : []),
  ] as const) {
    let e = p;
    while (e < z && b[e]) e++;
    const s = cstr(b, r, p, Math.min(e, p + 1024));
    names.push(s);
    if (e >= z) {
      B.add(p, Math.max(1, z - p), 'str', name, s + t(' · no end', ' · sonu yok'), desc);
      if (z > p) B.bad(z === L ? true : 'error');
      p = z;
      B.short(L);
      break;
    }
    B.add(p, e + 1 - p, 'str', name, s, desc);
    p = e + 1;
  }
  if (p < z) B.add(p, z - p, 'dat', t('Padding', 'Dolgu'), by(z - p));
  rest(b, B, 20 + n);

  const [sym = '', dll = ''] = names;
  const cpu = MACHINE[r.u16(6)] ?? hx(r.u16(6));
  B.step(0, 6, t('The first four bytes are 00 00 FF FF, which no ordinary object starts with, and the version is 0: this is an import record out of an import library.', 'İlk dört byte 00 00 FF FF; sıradan bir nesne böyle başlamaz. Sürüm de 0: bu, bir içe aktarma kütüphanesinden çıkan bir içe aktarma kaydı.'));
  B.step(6, 14, t(`Read the rest of the 20-byte header: the record is for ${cpu} and ${size(t, n)} of names follow.`, `20 byte’lık başlığın kalanını oku: kayıt ${cpu} için ve ardından ${size(t, n)} ad geliyor.`));
  if (n && L > 20) B.step(20, Math.min(n, L - 20), how
    ? t(`Read the names: “${sym}” comes from ${dll}.`, `Adları oku: “${sym}”, ${dll} içinden gelir.`)
    : t(`Read the names: “${sym}” is number ${r.u16(16)} of ${dll}.`, `Adları oku: “${sym}”, ${dll} içindeki ${r.u16(16)} numaralı fonksiyondur.`));
  B.step(18, 2, t('There is no code here. The linker makes the entries of the import table from this record, as if an ordinary object had held them.', 'Burada kod yok. Bağlayıcı, içe aktarım tablosunun kayıtlarını bu kayıttan üretir; sanki sıradan bir nesnede duruyorlarmış gibi.'));
}

/** An anonymous object with a class id: only the header is common, what follows is known to the tool that wrote it. */
function classed(b: Uint8Array, r: Reader, B: Builder, v: number) {
  const { t } = B;
  const L = b.length;
  const gl = hex(b, 12, 16) === GLOBJ;
  const id = [r.u32(12).toString(16).padStart(8, '0'), r.u16(16).toString(16).padStart(4, '0'), r.u16(18).toString(16).padStart(4, '0'), hex(b, 20, 2), hex(b, 22, 6)].join('-').toUpperCase();
  const what = gl ? t('whole-program optimisation (/GL)', 'tüm program iyileştirmesi (/GL)') : hex(b, 12, 16) === BIGOBJ ? t('extended object (/bigobj)', 'genişletilmiş nesne (/bigobj)') : t('unknown kind', 'bilinmeyen tür');
  B.add(12, 16, 'sig', 'ClassID', `{${id}} · ${what}`, t('Says what kind of data follows.', 'Ardından ne tür veri geldiğini söyler.'));
  const n = r.u32(28);
  B.add(28, 4, 'len', 'SizeOfData', by(n), t('Length of the data, as the tool that wrote it gave it; not checked.', 'Verinin, onu yazan aracın verdiği uzunluğu; denetlenmez.'));
  const p = v >= 2 ? seq(r, B, 32, [['fl', 4, 'hdr', 'Flags', hx], ['ms', 4, 'len', 'MetaDataSize', by], ['mo', 4, 'len', 'MetaDataOffset', hx]])._end : 32;
  if (hex(b, 12, 16) === BIGOBJ || (v >= 2 && p < 44)) B.short(L);
  if (p < L) {
    B.group(t('Data', 'Veri'));
    B.add(p, L - p, 'dat', gl ? t('Compiler intermediate code', 'Derleyicinin ara kodu') : t('Data', 'Veri'), by(L - p), gl
      ? t('With /GL the compiler stores its own intermediate form instead of machine code, and the linker makes the code. The form is private and changes with the compiler, so it is not read here.', '/GL ile derleyici makine kodu yerine kendi ara biçimini saklar, kodu bağlayıcı üretir. Biçim derleyiciye özeldir ve sürümle değişir; bu yüzden burada okunmaz.')
      : t('Not read: its layout depends on the class id.', 'Okunmaz: düzeni sınıf kimliğine bağlıdır.'));
  }
  if (gl) B.trait({ kind: 'compiler', name: 'MSVC', detail: '/GL', o: 12, n: 16, why: t('This class id marks objects the Microsoft compiler writes with /GL: they hold its intermediate code, and the linker makes the machine code.', 'Bu sınıf kimliği, Microsoft derleyicisinin /GL ile yazdığı nesneleri gösterir: içlerinde derleyicinin ara kodu vardır, makine kodunu bağlayıcı üretir.') });
  B.step(0, 6, t(`The first four bytes are 00 00 FF FF, which no ordinary object starts with, and the version is ${v}: this is an anonymous object.`, `İlk dört byte 00 00 FF FF; sıradan bir nesne böyle başlamaz. Sürüm de ${v}: bu bir anonim nesne.`));
  B.step(12, 16, t(`Read the class id {${id}}: ${what}.`, `{${id}} sınıf kimliğini oku: ${what}.`));
  if (p < L) B.step(p, L - p, gl
    ? t(`The remaining ${size(t, L - p)} are for the linker of the same compiler version. There are no sections, symbols or machine code to read.`, `Kalan ${size(t, L - p)} aynı derleyici sürümünün bağlayıcısı içindir. Okunacak bölüm, sembol ya da makine kodu yoktur.`)
    : t(`The remaining ${size(t, L - p)} are only known to the tool that wrote them.`, `Kalan ${size(t, L - p)} yalnızca onu yazan aracın bildiği bir düzendedir.`));
}

type Comp = { o: number; prod: number; build: number } | null;

function findings(b: Uint8Array, B: Builder, secs: Sec[], h: Head, comp: Comp) {
  const { t } = B;
  const r = reader(b, true);
  const x = comp && richTool(comp.prod, comp.build);
  if (comp && x?.role === 'compiler' && TOOL_NAME(x.tool)) B.trait({
    kind: 'compiler', name: TOOL_NAME(x.tool), detail: [x.vs, t(`build ${comp.build}`, `derleme ${comp.build}`)].filter(Boolean).join(' · '), o: comp.o, n: h.each,
    why: t(`The symbol @comp.id holds product ${hx(comp.prod)} (${x.tool}) and build ${comp.build}. Microsoft’s tools put it into every object, and the linker copies it into the Rich header.`, `@comp.id sembolü ${hx(comp.prod)} ürününü (${x.tool}) ve ${comp.build} derlemesini tutuyor. Microsoft araçları bunu her nesneye koyar, bağlayıcı da Rich başlığına kopyalar.`),
    notes: [t('Microsoft does not document the product ids; the meanings come from public write-ups of the Rich header.', 'Microsoft ürün kimliklerini belgelemez; anlamları Rich başlığı üzerine yayımlanmış kamuya açık incelemelerden gelir.')],
  });
  const data = secs.filter((s) => stored(s) && s.ptr < b.length).map((s) => ({ o: s.ptr, n: s.size, name: s.name }));
  const where = (re: RegExp) => data.filter((s) => re.test(s.name));
  const zzz = where(/^\.rdata\$zzz$/)[0];
  const id = zzz && /^(GCC): \([^\0]*\) (\d[\w.]*)|(clang) version (\d[\w.]*)/.exec(r.str(zzz.o, Math.min(zzz.n, 200)));
  if (id) B.trait({ kind: 'compiler', name: id[1] ?? id[3]!, detail: id[2] ?? id[4], o: zzz.o, n: Math.min(zzz.n, b.length - zzz.o), why: t('The compiler writes its name and version into the section .rdata$zzz.', 'Derleyici adını ve sürümünü .rdata$zzz bölümüne yazar.') });
  for (const x of toolchain(b, t, [[markers, where(/^\.debug_(str|info)$/)], [rustLibrary, where(/^\.r?data/)]])) B.trait(x);
  for (const [name, re, why] of [
    ['CodeView', /^\.debug\$[ST]/, t('Sections named .debug$ hold CodeView data, which Microsoft debuggers read; the linker moves it into a PDB file.', '.debug$ ile başlayan bölümler, Microsoft hata ayıklayıcılarının okuduğu CodeView verisini taşır; bağlayıcı bunu bir PDB dosyasına taşır.')],
    ['DWARF', /^\.z?debug_/, t('Sections named .debug_* hold DWARF debugging data: source lines, types and variables for a debugger.', '.debug_* adlı bölümler DWARF hata ayıklama verisi taşır: hata ayıklayıcı için kaynak satırları, türler ve değişkenler.')],
  ] as const) {
    const s = where(re);
    if (s.length) B.trait({ kind: 'debug', name, detail: t(`${s.length} section${s.length === 1 ? '' : 's'}`, `${s.length} bölüm`), o: s[0]!.o, n: Math.min(s[0]!.n, b.length - s[0]!.o), why });
  }
}

/** The way a linker takes: header, section table, one section and the first place in it to fill in, the symbol meant there, the names. */
function tour(b: Uint8Array, r: Reader, B: Builder, h: Head, secs: Sec[], str: Strings, S: Table, label: (i: number) => string) {
  const { t } = B;
  const L = b.length;
  const cpu = MACHINE[h.machine] ?? hx(h.machine);
  if (h.big) {
    B.step(0, 28, t('00 00 FF FF starts an anonymous object, and the class id says which kind: an object with an extended header, made with /bigobj.', '00 00 FF FF bir anonim nesneyi başlatır; türünü sınıf kimliği söyler: /bigobj ile üretilmiş, genişletilmiş başlıklı bir nesne.'));
    B.step(44, 12, t(`Read the 32-bit counts: ${h.nsec} sections and ${h.nsym} symbol records of 20 bytes at ${hx(h.symptr)}.`, `32 bitlik sayıları oku: ${h.nsec} bölüm ve ${hx(h.symptr)} konumunda 20 byte’lık ${h.nsym} sembol kaydı.`));
  } else {
    B.step(0, 2, t(`There is no signature to check. The first two bytes, ${hx(h.machine)}, name the processor: ${cpu}.`, `Denetlenecek bir imza yok. İlk iki byte, ${hx(h.machine)}, işlemciyi söyler: ${cpu}.`));
    B.step(2, 18, t(`Read the rest of the 20-byte header: ${h.nsec} sections and ${h.symptr ? `${h.nsym} symbol records of 18 bytes at ${hx(h.symptr)}` : 'no symbol table'}.${h.st > 20 ? ' The flags do not mark it as a program.' : ' The size of the optional header is 0, so this is not a program.'}`, `20 byte’lık başlığın kalanını oku: ${h.nsec} bölüm ve ${h.symptr ? `${hx(h.symptr)} konumunda 18 byte’lık ${h.nsym} sembol kaydı` : 'sembol tablosu yok'}.${h.st > 20 ? ' Bayraklar onu program olarak göstermiyor.' : ' İsteğe bağlı başlığın boyutu 0; yani bu bir program değil.'}`));
  }
  if (!secs.length) return;
  const names = secs.slice(0, 8).map((s) => s.name).join(', ') + (secs.length > 8 ? ', …' : '');
  B.step(h.st, secs.length * 40, t(`The section table follows at once: ${secs.length} headers of 40 bytes (${names}).`, `Bölüm tablosu hemen ardından gelir: 40 byte’lık ${secs.length} başlık (${names}).`));
  const real = secs.filter((s) => stored(s) && s.ptr < L);
  const s = real.find((x) => x.ch & 0x20 && x.nrel && x.rel < L) ?? real.find((x) => x.ch & 0x20) ?? real[0];
  if (s) {
    const n = secs.indexOf(s) + 1;
    B.step(s.ptr, s.size, t(`Section ${n}, ${s.name}, has its ${size(t, s.size)} at ${hx(s.ptr)}. ${s.nrel ? 'The addresses in it are still open.' : 'It has no relocations, so it can be copied as it is.'}`, `${n}. bölüm ${s.name}: ${size(t, s.size)}, ${hx(s.ptr)} konumunda. ${s.nrel ? 'İçindeki adresler henüz boş.' : 'Yeniden konumlaması yok; olduğu gibi kopyalanabilir.'}`));
    const p = s.rel + (s.ovfl ? 10 : 0);
    if (s.nrel && s.rel && p + 10 <= L) {
      const [va, i, type] = [r.u32(p), r.u32(p + 4), r.u16(p + 8)];
      const how = RELOCS[h.machine]?.[type] ?? hx(type);
      B.step(p, 10, t(`Its relocations start at ${hx(p)}. The first one says: at offset ${hx(va)} of the section, put the address of symbol ${i} (${label(i)}), in the form ${how}.`, `Yeniden konumlamaları ${hx(p)} konumunda başlar. İlki şunu söyler: bölümün ${hx(va)} ofsetine ${i} numaralı sembolün (${label(i)}) adresini ${how} biçiminde yaz.`));
      if (h.symptr && S.at(i) + h.each <= L && i < h.nsym) {
        const q = S.at(i);
        const sect = S.sect(i);
        const home = secs[sect - 1]?.name ?? '?';
        B.step(q, h.each, sect > 0
          ? t(`Symbol ${i} is record ${i} of the symbol table: ${hx(h.symptr)} + ${i} × ${h.each} = ${hx(q)}. It is in this file, in section ${sect} (${home}) at offset ${hx(r.u32(q + 8))}.`, `${i} numaralı sembol, sembol tablosunun ${i}. kaydıdır: ${hx(h.symptr)} + ${i} × ${h.each} = ${hx(q)}. Bu dosyanın içinde, ${sect}. bölümde (${home}), ${hx(r.u32(q + 8))} ofsetinde.`)
          : t(`Symbol ${i} is record ${i} of the symbol table: ${hx(h.symptr)} + ${i} × ${h.each} = ${hx(q)}. Its section number is ${sect}${sect ? '' : ': it is defined in another object or library, and the linker looks for it there by name'}.`, `${i} numaralı sembol, sembol tablosunun ${i}. kaydıdır: ${hx(h.symptr)} + ${i} × ${h.each} = ${hx(q)}. Bölüm numarası ${sect}${sect ? '' : ': başka bir nesnede ya da kütüphanede tanımlıdır, bağlayıcı onu orada adıyla arar'}.`));
      }
    }
  }
  if (h.symptr && str.o + 4 <= L) B.step(str.o, Math.min(str.n, L - str.o), str.n > 4
    ? t(`Names longer than 8 characters are in the string table, right after the last symbol, at ${hx(str.o)}: ${size(t, str.n)}, and the size itself is counted.`, `8 karakterden uzun adlar, son sembolün hemen ardındaki string tablosundadır: ${hx(str.o)} konumunda ${size(t, str.n)}; boyutun kendisi de sayılır.`)
    : t(`The string table at ${hx(str.o)} is empty: every name fits in 8 characters.`, `${hx(str.o)} konumundaki string tablosu boş: bütün adlar 8 karaktere sığıyor.`));
  const d = real.find((x) => x.name === '.drectve');
  if (d) B.step(d.ptr, d.size, t('Last, .drectve: this text is read like options on the linker’s command line and is not copied into the program.', 'Son olarak .drectve: bu metin, bağlayıcının komut satırındaki seçenekler gibi okunur ve programa kopyalanmaz.'));
}
