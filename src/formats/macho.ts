import { at, by, H2, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { held } from '../core/listing';
import type { ArchiveEntry } from '../core/listing';
import { seq, size } from '../core/model';
import type { Bit, Builder, Spec } from '../core/model';
import { nums } from './bmp';
import { goBuildInfo, markers, rustLibrary, toolchain } from './toolchain';

const CPU: Record<number, string> = { 7: 'x86', 0x01000007: 'x86-64', 12: 'ARM', 0x0100000c: 'ARM64', 0x0200000c: 'ARM64_32', 18: 'PowerPC', 0x01000012: 'PowerPC64' };
const FILETYPE: Record<number, string> = { 1: 'OBJECT', 2: 'EXECUTE', 3: 'FVMLIB', 4: 'CORE', 5: 'PRELOAD', 6: 'DYLIB', 7: 'DYLINKER', 8: 'BUNDLE', 9: 'DYLIB_STUB', 10: 'DSYM', 11: 'KEXT_BUNDLE', 12: 'FILESET' };
const MH_FLAGS: [number, string][] = [[1, 'NOUNDEFS'], [2, 'INCRLINK'], [4, 'DYLDLINK'], [8, 'BINDATLOAD'], [0x10, 'PREBOUND'], [0x20, 'SPLIT_SEGS'], [0x40, 'LAZY_INIT'], [0x80, 'TWOLEVEL'], [0x100, 'FORCE_FLAT'], [0x200, 'NOMULTIDEFS'], [0x400, 'NOFIXPREBINDING'], [0x800, 'PREBINDABLE'], [0x1000, 'ALLMODSBOUND'], [0x2000, 'SUBSECTIONS_VIA_SYMBOLS'], [0x4000, 'CANONICAL'], [0x8000, 'WEAK_DEFINES'], [0x10000, 'BINDS_TO_WEAK'], [0x20000, 'ALLOW_STACK_EXECUTION'], [0x40000, 'ROOT_SAFE'], [0x80000, 'SETUID_SAFE'], [0x100000, 'NO_REEXPORTED_DYLIBS'], [0x200000, 'PIE'], [0x400000, 'DEAD_STRIPPABLE_DYLIB'], [0x800000, 'HAS_TLV_DESCRIPTORS'], [0x1000000, 'NO_HEAP_EXECUTION'], [0x2000000, 'APP_EXTENSION_SAFE'], [0x4000000, 'NLIST_OUTOFSYNC_WITH_DYLDINFO'], [0x8000000, 'SIM_SUPPORT'], [0x80000000, 'DYLIB_IN_CACHE']];
const LC: Record<number, string> = {
  0x1: 'LC_SEGMENT', 0x2: 'LC_SYMTAB', 0x3: 'LC_SYMSEG', 0x4: 'LC_THREAD', 0x5: 'LC_UNIXTHREAD', 0x6: 'LC_LOADFVMLIB', 0x7: 'LC_IDFVMLIB', 0x8: 'LC_IDENT', 0x9: 'LC_FVMFILE', 0xa: 'LC_PREPAGE', 0xb: 'LC_DYSYMTAB', 0xc: 'LC_LOAD_DYLIB', 0xd: 'LC_ID_DYLIB', 0xe: 'LC_LOAD_DYLINKER', 0xf: 'LC_ID_DYLINKER',
  0x10: 'LC_PREBOUND_DYLIB', 0x11: 'LC_ROUTINES', 0x12: 'LC_SUB_FRAMEWORK', 0x13: 'LC_SUB_UMBRELLA', 0x14: 'LC_SUB_CLIENT', 0x15: 'LC_SUB_LIBRARY', 0x16: 'LC_TWOLEVEL_HINTS', 0x17: 'LC_PREBIND_CKSUM',
  0x19: 'LC_SEGMENT_64', 0x1a: 'LC_ROUTINES_64', 0x1b: 'LC_UUID', 0x1d: 'LC_CODE_SIGNATURE', 0x1e: 'LC_SEGMENT_SPLIT_INFO', 0x20: 'LC_LAZY_LOAD_DYLIB', 0x21: 'LC_ENCRYPTION_INFO', 0x22: 'LC_DYLD_INFO',
  0x24: 'LC_VERSION_MIN_MACOSX', 0x25: 'LC_VERSION_MIN_IPHONEOS', 0x26: 'LC_FUNCTION_STARTS', 0x27: 'LC_DYLD_ENVIRONMENT', 0x29: 'LC_DATA_IN_CODE',
  0x2a: 'LC_SOURCE_VERSION', 0x2b: 'LC_DYLIB_CODE_SIGN_DRS', 0x2c: 'LC_ENCRYPTION_INFO_64', 0x2d: 'LC_LINKER_OPTION', 0x2e: 'LC_LINKER_OPTIMIZATION_HINT',
  0x2f: 'LC_VERSION_MIN_TVOS', 0x30: 'LC_VERSION_MIN_WATCHOS', 0x31: 'LC_NOTE', 0x32: 'LC_BUILD_VERSION', 0x36: 'LC_ATOM_INFO',
  0x80000018: 'LC_LOAD_WEAK_DYLIB', 0x8000001c: 'LC_RPATH', 0x8000001f: 'LC_REEXPORT_DYLIB', 0x80000022: 'LC_DYLD_INFO_ONLY', 0x80000023: 'LC_LOAD_UPWARD_DYLIB',
  0x80000028: 'LC_MAIN', 0x80000033: 'LC_DYLD_EXPORTS_TRIE', 0x80000034: 'LC_DYLD_CHAINED_FIXUPS', 0x80000035: 'LC_FILESET_ENTRY',
};
const PLATFORM: Record<number, string> = { 1: 'macOS', 2: 'iOS', 3: 'tvOS', 4: 'watchOS', 5: 'bridgeOS', 6: 'Mac Catalyst', 7: 'iOS Simulator', 8: 'tvOS Simulator', 9: 'watchOS Simulator', 10: 'DriverKit', 11: 'visionOS', 12: 'visionOS Simulator' };
const TOOL: Record<number, string> = { 1: 'clang', 2: 'swift', 3: 'ld', 4: 'lld' };
const SECT_TYPE = ['REGULAR', 'ZEROFILL', 'CSTRING_LITERALS', '4BYTE_LITERALS', '8BYTE_LITERALS', 'LITERAL_POINTERS', 'NON_LAZY_SYMBOL_POINTERS', 'LAZY_SYMBOL_POINTERS', 'SYMBOL_STUBS', 'MOD_INIT_FUNC_POINTERS', 'MOD_TERM_FUNC_POINTERS', 'COALESCED', 'GB_ZEROFILL', 'INTERPOSING', '16BYTE_LITERALS', 'DTRACE_DOF', 'LAZY_DYLIB_SYMBOL_POINTERS', 'THREAD_LOCAL_REGULAR', 'THREAD_LOCAL_ZEROFILL', 'THREAD_LOCAL_VARIABLES', 'THREAD_LOCAL_VARIABLE_POINTERS', 'THREAD_LOCAL_INIT_FUNCTION_POINTERS', 'INIT_FUNC_OFFSETS'];
const SECT_ATTR: [number, string][] = [[0x80000000, 'PURE_INSTRUCTIONS'], [0x40000000, 'NO_TOC'], [0x20000000, 'STRIP_STATIC_SYMS'], [0x10000000, 'NO_DEAD_STRIP'], [0x08000000, 'LIVE_SUPPORT'], [0x04000000, 'SELF_MODIFYING_CODE'], [0x02000000, 'DEBUG'], [0x400, 'SOME_INSTRUCTIONS'], [0x200, 'EXT_RELOC'], [0x100, 'LOC_RELOC']];
const ZEROFILL = new Set([1, 12, 18]);
const SLOT: Record<number, string> = { 0: 'CodeDirectory', 1: 'Info.plist', 2: 'Requirements', 3: 'Resources', 4: 'Application', 5: 'Entitlements', 7: 'DER entitlements', 0x1000: 'CodeDirectory', 0x1001: 'CodeDirectory', 0x1002: 'CodeDirectory', 0x1003: 'CodeDirectory', 0x1004: 'CodeDirectory', 0x10000: 'CMS signature', 0x10001: 'Identification', 0x10002: 'Ticket' };
const BLOB: Record<number, string> = { 0xfade0c02: 'CodeDirectory', 0xfade0c01: 'Requirements', 0xfade7171: 'Entitlements', 0xfade7172: 'DER entitlements', 0xfade0b01: 'CMS signature' };
const sectionDesc = (t: T): Record<string, string> => ({
  __text: t('Machine code.', 'Makine kodu.'),
  __stubs: t('Small jumps to imported functions, bound through the GOT.', 'İçe aktarılan fonksiyonlara GOT üzerinden giden küçük atlamalar.'),
  __cstring: t('NUL-terminated C string literals.', 'NUL ile biten C string sabitleri.'),
  __const: t('Read-only constants.', 'Salt okunur sabitler.'),
  __unwind_info: t('Compact unwind table used for exceptions and stack traces.', 'İstisnalar ve yığın izleri için kullanılan kompakt unwind tablosu.'),
  __eh_frame: t('DWARF stack unwinding information.', 'DWARF yığın çözme (unwind) bilgisi.'),
  __got: t('Global offset table: pointers filled in by dyld.', 'Global ofset tablosu: dyld’nin doldurduğu işaretçiler.'),
  __data: t('Initialised global variables.', 'İlk değeri olan global değişkenler.'),
  __la_symbol_ptr: t('Lazily bound symbol pointers.', 'Tembel bağlanan sembol işaretçileri.'),
});

/** Named bits from [mask, name, English, Turkish] rows; the bit index is the mask's position. */
const bitsOf = (t: T, rows: [number, string, string, string][]): Bit[] => rows.map(([m, name, en, tr]) => ({ at: 31 - Math.clz32(m), name, desc: t(en, tr) }));
// <mach-o/loader.h>
const mhBits = (t: T) =>
  bitsOf(t, [
    [1, 'MH_NOUNDEFS', 'No undefined references.', 'Tanımsız referans yok.'],
    [2, 'MH_INCRLINK', 'Output of an incremental link.', 'Artımlı bağlamanın çıktısı.'],
    [4, 'MH_DYLDLINK', 'Input for the dynamic linker; cannot be statically linked again.', 'Dinamik bağlayıcının girdisi; yeniden statik bağlanamaz.'],
    [8, 'MH_BINDATLOAD', 'Bind undefined references at load time.', 'Tanımsız referanslar yükleme anında bağlanır.'],
    [0x10, 'MH_PREBOUND', 'Undefined references are prebound.', 'Tanımsız referanslar önceden bağlanmış.'],
    [0x20, 'MH_SPLIT_SEGS', 'Read-only and read-write segments are split.', 'Salt okunur ve okunur-yazılır segmentler ayrık.'],
    [0x40, 'MH_LAZY_INIT', 'Obsolete lazy initialisation.', 'Eskimiş tembel ilklendirme.'],
    [0x80, 'MH_TWOLEVEL', 'Two-level namespace: symbols are bound by library and name.', 'İki seviyeli ad alanı: semboller kütüphane ve adla bağlanır.'],
    [0x100, 'MH_FORCE_FLAT', 'Force a flat namespace for all images.', 'Tüm görüntüler için düz ad alanı zorlanır.'],
    [0x200, 'MH_NOMULTIDEFS', 'No symbol is defined more than once in sub-images.', 'Alt görüntülerde hiçbir sembol birden çok tanımlanmaz.'],
    [0x400, 'MH_NOFIXPREBINDING', 'dyld will not notify the prebinding agent.', 'dyld önbağlama aracısına haber vermez.'],
    [0x800, 'MH_PREBINDABLE', 'Not prebound but can be.', 'Önbağlı değil ama olabilir.'],
    [0x1000, 'MH_ALLMODSBOUND', 'Every two-level module is bound.', 'İki seviyeli tüm modüller bağlı.'],
    [0x2000, 'MH_SUBSECTIONS_VIA_SYMBOLS', 'Sections can be split at symbols for dead-code stripping.', 'Ölü kod ayıklama için bölümler sembollerden bölünebilir.'],
    [0x4000, 'MH_CANONICAL', 'Unprebound by the canonicalisation tool.', 'Kanonikleştirme aracıyla önbağı kaldırılmış.'],
    [0x8000, 'MH_WEAK_DEFINES', 'Exports weak symbols.', 'Zayıf semboller dışa aktarır.'],
    [0x10000, 'MH_BINDS_TO_WEAK', 'Uses weak symbols.', 'Zayıf semboller kullanır.'],
    [0x20000, 'MH_ALLOW_STACK_EXECUTION', 'The stack is executable.', 'Yığın çalıştırılabilir.'],
    [0x40000, 'MH_ROOT_SAFE', 'Safe for root processes.', 'root süreçleri için güvenli.'],
    [0x80000, 'MH_SETUID_SAFE', 'Safe for setuid processes.', 'setuid süreçleri için güvenli.'],
    [0x100000, 'MH_NO_REEXPORTED_DYLIBS', 'Re-exports no libraries.', 'Hiçbir kütüphaneyi yeniden dışa aktarmaz.'],
    [0x200000, 'MH_PIE', 'Position-independent executable: loaded at a random address (ASLR).', 'Konumdan bağımsız çalıştırılabilir: rastgele adrese yüklenir (ASLR).'],
    [0x400000, 'MH_DEAD_STRIPPABLE_DYLIB', 'The library is dropped when nothing uses it.', 'Hiçbir şey kullanmazsa kütüphane bağlanmaz.'],
    [0x800000, 'MH_HAS_TLV_DESCRIPTORS', 'Has thread-local variables.', 'İş parçacığına özel değişkenleri var.'],
    [0x1000000, 'MH_NO_HEAP_EXECUTION', 'The heap is never executable.', 'Yığın belleği (heap) asla çalıştırılmaz.'],
    [0x2000000, 'MH_APP_EXTENSION_SAFE', 'Safe for use in app extensions.', 'Uygulama uzantılarında güvenle kullanılabilir.'],
    [0x4000000, 'MH_NLIST_OUTOFSYNC_WITH_DYLDINFO', 'The symbol table does not match the dyld info.', 'Sembol tablosu dyld bilgisiyle uyuşmuyor.'],
    [0x8000000, 'MH_SIM_SUPPORT', 'Allowed in simulator processes.', 'Simülatör süreçlerinde kullanılabilir.'],
    [0x80000000, 'MH_DYLIB_IN_CACHE', 'Part of the dyld shared cache.', 'dyld paylaşılan önbelleğinin parçası.'],
  ]);
const protBits = (t: T) =>
  bitsOf(t, [
    [1, 'VM_PROT_READ', 'Readable.', 'Okunabilir.'],
    [2, 'VM_PROT_WRITE', 'Writable.', 'Yazılabilir.'],
    [4, 'VM_PROT_EXECUTE', 'Executable.', 'Çalıştırılabilir.'],
  ]);
const segBits = (t: T) =>
  bitsOf(t, [
    [1, 'SG_HIGHVM', 'The file contents are for the high part of the VM space.', 'Dosya içeriği sanal belleğin yüksek kısmı içindir.'],
    [2, 'SG_FVMLIB', 'Allocated by a fixed VM library.', 'Sabit sanal bellek kütüphanesince ayrılır.'],
    [4, 'SG_NORELOC', 'Nothing relocates to or from this segment.', 'Bu segmente ya da segmentten yeniden konumlama yok.'],
    [8, 'SG_PROTECTED_VERSION_1', 'The segment is encrypted (FairPlay).', 'Segment şifreli (FairPlay).'],
    [0x10, 'SG_READ_ONLY', 'Made read-only by dyld after fixups.', 'Düzeltmelerden sonra dyld salt okunur yapar.'],
  ]);
const sectBits = (t: T): Bit[] => [
  { at: 0, w: 8, name: t('Section type', 'Bölüm türü'), desc: t('SECTION_TYPE: how the linker treats the contents.', 'SECTION_TYPE: bağlayıcının içeriği nasıl ele aldığı.'), vals: Object.fromEntries(SECT_TYPE.map((n, i) => [i, n])) },
  ...bitsOf(t, [
    [0x100, 'S_ATTR_LOC_RELOC', 'Has local relocation entries.', 'Yerel yeniden konumlama kayıtları var.'],
    [0x200, 'S_ATTR_EXT_RELOC', 'Has external relocation entries.', 'Dış yeniden konumlama kayıtları var.'],
    [0x400, 'S_ATTR_SOME_INSTRUCTIONS', 'Contains some machine instructions.', 'Bazı makine komutları içerir.'],
    [0x02000000, 'S_ATTR_DEBUG', 'Debug section.', 'Hata ayıklama bölümü.'],
    [0x04000000, 'S_ATTR_SELF_MODIFYING_CODE', 'Self-modifying code (i386 stubs).', 'Kendini değiştiren kod (i386 stub’ları).'],
    [0x08000000, 'S_ATTR_LIVE_SUPPORT', 'Kept if what it references is kept.', 'Başvurduğu şey tutulursa tutulur.'],
    [0x10000000, 'S_ATTR_NO_DEAD_STRIP', 'Never removed by dead-code stripping.', 'Ölü kod ayıklamada asla silinmez.'],
    [0x20000000, 'S_ATTR_STRIP_STATIC_SYMS', 'Static symbols may be stripped.', 'Statik semboller ayıklanabilir.'],
    [0x40000000, 'S_ATTR_NO_TOC', 'Coalesced symbols left out of the table of contents.', 'Birleştirilmiş semboller içindekiler tablosuna alınmaz.'],
    [0x80000000, 'S_ATTR_PURE_INSTRUCTIONS', 'Only machine instructions.', 'Yalnızca makine komutları.'],
  ]),
];
// <kern/cs_blobs.h>, stored big-endian
const csBits = (t: T) =>
  bitsOf(t, [
    [2, 'CS_ADHOC', 'Ad-hoc signature: no certificate.', 'Ad-hoc imza: sertifika yok.'],
    [4, 'CS_GET_TASK_ALLOW', 'Debuggers may attach (get-task-allow).', 'Hata ayıklayıcılar bağlanabilir (get-task-allow).'],
    [0x100, 'CS_HARD', 'Do not load invalid pages.', 'Geçersiz sayfalar yüklenmez.'],
    [0x200, 'CS_KILL', 'Kill the process if it becomes invalid.', 'Geçersiz hale gelirse süreç sonlandırılır.'],
    [0x400, 'CS_CHECK_EXPIRATION', 'Enforce certificate expiration.', 'Sertifika süresi denetlenir.'],
    [0x800, 'CS_RESTRICT', 'Restrict dyld environment variables.', 'dyld ortam değişkenleri kısıtlanır.'],
    [0x1000, 'CS_ENFORCEMENT', 'Enforce code signing.', 'Kod imzalama zorunlu tutulur.'],
    [0x2000, 'CS_REQUIRE_LV', 'Require library validation.', 'Kütüphane doğrulaması zorunlu.'],
    [0x10000, 'CS_RUNTIME', 'Hardened runtime.', 'Sıkılaştırılmış çalışma zamanı.'],
    [0x20000, 'CS_LINKER_SIGNED', 'Signed automatically by the linker.', 'Bağlayıcı tarafından kendiliğinden imzalanmış.'],
  ]);
const execSegBits = (t: T) =>
  bitsOf(t, [
    [1, 'CS_EXECSEG_MAIN_BINARY', 'The main executable of the process.', 'Sürecin ana çalıştırılabiliri.'],
    [0x10, 'CS_EXECSEG_ALLOW_UNSIGNED', 'Allow unsigned pages (for debugging).', 'İmzasız sayfalara izin verilir (hata ayıklama için).'],
    [0x20, 'CS_EXECSEG_DEBUGGER', 'The main binary is a debugger.', 'Ana ikili bir hata ayıklayıcıdır.'],
    [0x40, 'CS_EXECSEG_JIT', 'JIT is enabled.', 'JIT etkin.'],
    [0x80, 'CS_EXECSEG_SKIP_LV', 'Skip library validation (obsolete).', 'Kütüphane doğrulaması atlanır (eskimiş).'],
    [0x100, 'CS_EXECSEG_CAN_LOAD_CDHASH', 'Can bless a cdhash for execution.', 'Çalıştırma için bir cdhash onaylayabilir.'],
    [0x200, 'CS_EXECSEG_CAN_EXEC_CDHASH', 'Can execute a blessed cdhash.', 'Onaylı bir cdhash’i çalıştırabilir.'],
  ]);
const named = (table: Record<number, string>) => (x: Int) => hx(x) + ' · ' + (table[Number(x)] ?? '?');
const flags = (table: [number, string][]) => (x: Int) => {
  const f = Number(x);
  const on = table.filter(([m]) => f & m).map(([, n]) => n);
  return hx(f) + (on.length ? ' · ' + on.join(' | ') : '');
};
const prot = (x: Int) => {
  const f = Number(x);
  return (f & 1 ? 'r' : '-') + (f & 2 ? 'w' : '-') + (f & 4 ? 'x' : '-');
};
const xyz = (x: Int) => {
  const v = Number(x);
  return `${v >>> 16}.${(v >>> 8) & 255}.${v & 255}`;
};
const srcVersion = (x: Int) => {
  const v = BigInt(x);
  return [v >> 40n, (v >> 30n) & 1023n, (v >> 20n) & 1023n, (v >> 10n) & 1023n, v & 1023n].join('.');
};

const MAX_LOAD_COMMANDS = 4096;
const MAX_SECTIONS = 1024;
const MAX_TOOLS = 32;
const MAX_SYMBOLS = 10_000;
const MAX_BLOBS = 64;
const MAX_HOLES = 4096;
const MAX_NAME = 256;

export function macho(b: Uint8Array, B: Builder) {
  if (fatMatch(b)) slices(b, B);
  else fields(b, B);
  tour(b, B);
}

/** CA FE BA BE opens Java class files too: there the next four bytes hold a version of 45 or more, here a small slice count. */
export const fatMatch = (b: Uint8Array) => {
  if (!at(b, 0, '\xca\xfe\xba\xbe') && !at(b, 0, '\xca\xfe\xba\xbf')) return false;
  const n = b.length >= 8 ? reader(b, false).u32(4) : 0;
  return n > 0 && n < 45;
};
/** A thin file (32- or 64-bit, either byte order) or a fat one. */
export const machoMatch = (b: Uint8Array) => ['\xfe\xed\xfa\xce', '\xce\xfa\xed\xfe', '\xfe\xed\xfa\xcf', '\xcf\xfa\xed\xfe'].some((m) => at(b, 0, m)) || fatMatch(b);

/** The static libraries in a fat file, one per CPU, for the Contents tree; null when no slice is one. */
export function fatEntries(b: Uint8Array): ArchiveEntry[] | null {
  if (!fatMatch(b)) return null;
  const r = reader(b, false);
  const wide = r.u32(0) === FAT_64;
  const w = wide ? 32 : 20;
  const out: ArchiveEntry[] = [];
  for (let i = 0, q = 8; i < r.u32(4) && q + w <= b.length; i++, q += w) {
    const [o, n] = wide ? [Number(r.big(q + 8)), Number(r.big(q + 16))] : [r.u32(q + 8), r.u32(q + 12)];
    if (at(b, o, '!<arch>\n')) out.push({ path: cpuName(r.u32(q), r.u32(q + 4)) + '.a', size: n, o, dir: false, ...held(b, 'stored', [[o, n]], n) });
  }
  return out.length ? out : null;
}

/** The fields of a fat file: its big-endian header and records, then every slice as a file of its own whose offsets count from its start. */
function slices(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  const r = reader(b, false);
  const wide = r.u32(0) === FAT_64;
  const w = wide ? 32 : 20;
  const count = r.u32(4);
  const spans: [number, number][] = [[0, 8 + count * w]];
  const said = new Set<string>();
  B.group(t('Fat header', 'Fat başlığı'));
  B.add(0, 4, 'sig', 'magic', hx(r.u32(0)) + (wide ? ' · FAT_MAGIC_64' : ' · FAT_MAGIC'), t('A fat (universal) file: several complete Mach-O files, one per CPU. The fat header is always big-endian.', 'Fat (evrensel) dosya: işlemci başına bir tane olmak üzere birden çok eksiksiz Mach-O dosyası. Fat başlığı her zaman big-endian’dır.'));
  B.add(4, 4, 'len', 'nfat_arch', count, t('Number of slice records that follow.', 'Ardından gelen dilim kaydı sayısı.'));
  if (8 + count * w > L) B.short(L);
  for (let i = 0; i < count; i++) {
    const q = 8 + i * w;
    const cpu = q + 8 <= L ? cpuName(r.u32(q), r.u32(q + 4)) : '?';
    B.group(t(`Slice record #${i} · `, `Dilim kaydı #${i} · `) + cpu);
    const v = seq(r, B, q, [
      ['cpu', 4, 'hdr', 'cputype', named(CPU), t('Processor this slice is for.', 'Bu dilimin hedef işlemcisi.')],
      ['sub', 4, 'hdr', 'cpusubtype', hx, t('CPU variant; for ARM64, 2 means arm64e. The top byte holds capability bits.', 'İşlemci varyantı; ARM64 için 2, arm64e demektir. En üst byte yetenek bitlerini tutar.')],
      ['o', wide ? 8 : 4, 'len', 'offset', hx, t('Where the slice starts in the file.', 'Dilimin dosyada başladığı yer.')],
    ]);
    if (!('o' in v)) break;
    const o = Number(v.o);
    const n = Number(seq(r, B, v._end, [['s', wide ? 8 : 4, 'len', 'size', by, t('Length of the slice.', 'Dilimin uzunluğu.')]]).s ?? 0);
    // no slice may start in the records or share bytes with another one
    const clash = n > 0 && spans.some(([x, y]) => o < y && x < o + n);
    if (clash || o + n > L) B.bad(!clash);
    seq(r, B, v._end + (wide ? 8 : 4), [
      ['al', 4, 'hdr', 'align', (y) => '2^' + y + ' = ' + 2 ** Math.min(Number(y), 31), t('The slice offset is a multiple of this: the page size of the CPU.', 'Dilim ofseti bunun katıdır: işlemcinin sayfa boyutu.')],
      ...(wide ? ([['res', 4, 'hdr', 'reserved']] as Spec) : []),
    ]);
    if (clash || !n || o >= L) continue;
    const z = Math.min(L, o + n);
    spans.push([o, z]);
    const s = b.subarray(o, z);
    if (!machoMatch(s) || fatMatch(s)) {
      B.group(t('Slice · ', 'Dilim · ') + cpu);
      const ar = at(s, 0, '!<arch>');
      B.add(o, n, 'dat', ar ? t('Static library', 'Statik kütüphane') : t('Slice data', 'Dilim verisi'), by(n), ar ? t('An ar archive of object files; open it from the Contents tab to see its members.', 'Nesne dosyalarından oluşan bir ar arşivi; üyelerini görmek için İçerik sekmesinden açın.') : t('This slice does not start with a Mach-O magic.', 'Bu dilim bir Mach-O imzasıyla başlamıyor.'));
      continue;
    }
    let last = false;
    fields(s, {
      t,
      group: (name) => B.group(cpu + ' · ' + name),
      add(x, y, k, name, val, desc) {
        last = x < s.length;
        // a size that runs past the slice must not claim the bytes of the next one; at the end of the file the builder clips it
        const over = last && z < L && x + y > s.length;
        if (last) B.add(o + x, over ? s.length - x : y, k, name, val, desc);
        if (over) B.bad();
        return x + y;
      },
      bad: (how) => last && B.bad(how),
      partial: (say) => B.partial(say),
      bits: (spec, le) => last && B.bits(spec, le),
      trailing: () => last && B.trailing(),
      // only a slice that the end of the file cuts makes the file short
      short: () => z === L && B.short(L),
      trait(x) {
        // slices come from one build, so each tool and signature is told once, at its first slice
        const key = [x.kind, x.name, x.detail].join('\n');
        if (said.has(key)) return;
        said.add(key);
        B.trait({ ...x, o: o + x.o });
      },
      step() {},
    });
  }
  fill(b, B, spans, []);
}

/** The fields of one Mach-O image that takes up all of `b`. */
function fields(b: Uint8Array, B0: Builder) {
  const { t } = B0;
  const L = b.length;
  // the last byte of the magic as stored big-endian, or the first as stored little-endian, gives the word size
  const little = L >= 4 && b[0] !== 0xfe;
  const w = L < 4 || b[little ? 0 : 3] === 0xcf;
  const r = reader(b, little);
  const H = w ? 32 : 28;
  const A = w ? 8 : 4;
  const [SEG, SECT, NLIST] = w ? [72, 80, 16] : [56, 68, 12];
  const nlist = w ? 'nlist_64' : 'nlist';
  const be = reader(b, false);
  const spans: [number, number][] = [];
  // one finding per kind and name: the first, most telling place wins
  const seen = new Set<string>();
  const B: Builder = {
    t,
    group: (n) => B0.group(n),
    bad: (how) => B0.bad(how),
    bits: (spec, le) => B0.bits(spec, le),
    short: (o, soft) => B0.short(o, soft),
    partial: (say) => B0.partial(say),
    trailing: () => B0.trailing(),
    step: (o, n, say) => B0.step(o, n, say),
    trait(x) {
      if (seen.has(x.kind + x.name)) return;
      seen.add(x.kind + x.name);
      B0.trait(x);
    },
    add(o, n, k, name, val, desc) {
      if (n > 0) spans.push([o, o + n]);
      return B0.add(o, n, k, name, val, desc);
    },
  };
  const cstr = (o: number, max = MAX_NAME) => {
    let e = o;
    while (e < L && b[e] && e - o < max) e++;
    return r.str(o, e - o);
  };
  const SEC = sectionDesc(t);

  B.group(t('Mach-O header', 'Mach-O başlığı'));
  B.add(0, 4, 'sig', 'magic', L >= 4 ? hx(r.u32(0)) + (w ? ' · MH_MAGIC_64' : ' · MH_MAGIC') : '', w ? t('0xFEEDFACF: a 64-bit Mach-O file in the byte order of its CPU.', '0xFEEDFACF: işlemcisinin byte sırasında 64-bit bir Mach-O dosyası.') : t('0xFEEDFACE: a 32-bit Mach-O file in the byte order of its CPU.', '0xFEEDFACE: işlemcisinin byte sırasında 32-bit bir Mach-O dosyası.'));
  const h = seq(r, B, 4, [
    ['cpu', 4, 'hdr', 'cputype', named(CPU), t('Target processor architecture.', 'Hedef işlemci mimarisi.')],
    ['sub', 4, 'hdr', 'cpusubtype', (x) => hx(x) + (Number(x) >>> 24 ? t(' · capability bits ', ' · yetenek bitleri ') + hx(Number(x) >>> 24) : ''), t('CPU variant; for ARM64, 2 means arm64e with pointer authentication.', 'İşlemci varyantı; ARM64 için 2, işaretçi doğrulamalı arm64e demektir.')],
    ['ft', 4, 'hdr', 'filetype', named(FILETYPE), t('Kind of file: executable, dynamic library, object file, bundle…', 'Dosya türü: çalıştırılabilir, dinamik kütüphane, nesne dosyası, paket…')],
    ['ncmds', 4, 'len', 'ncmds', undefined, t('Number of load commands after the header.', 'Başlıktan sonraki yükleme komutu sayısı.')],
    ['size', 4, 'len', 'sizeofcmds', by, t('Total size of all load commands.', 'Tüm yükleme komutlarının toplam boyutu.')],
    ['flags', 4, 'hdr', 'flags', flags(MH_FLAGS), t('Linker and loader options such as PIE and two-level namespace.', 'PIE ve iki seviyeli ad alanı gibi bağlayıcı ve yükleyici seçenekleri.')],
  ]);
  if ('flags' in h) B.bits(mhBits(t), little);
  const hr = seq(r, B, h._end, !w ? [] : [['res', 4, 'hdr', 'reserved', undefined, t('Padding to 8-byte alignment; 64-bit only.', '8 byte hizalama dolgusu; yalnızca 64-bit’te.')]]);
  // a cut header or load commands, or segment data running past the end of the file: it was cut
  let need = (w ? 'res' in hr : 'flags' in h) ? H + Number(h.size) : L + 1;

  const sections: { seg: string; name: string; o: number; n: number; type: number; code: boolean }[] = [];
  const headers: [string, number][] = [];
  const blobs: [string, number, number][] = [];
  const segments: [number, number, string][] = [];
  const relocs: [name: string, o: number, n: number, dyn?: true][] = [];
  let symtab: number[] | null = null;
  let indirect: [number, number] | null = null;
  let p = H;
  const ncmds = Math.min(Number(h.ncmds ?? 0), MAX_LOAD_COMMANDS);
  for (let i = 0; i < ncmds && p + 8 <= L; i++) {
    const cmd = r.u32(p);
    const size = r.u32(p + 4);
    const name = LC[cmd] ?? hx(cmd);
    B.group(t(`Load command #${i} · `, `Yükleme komutu #${i} · `) + name + (cmd === 0x19 || cmd === 1 ? ' ' + cstr(p + 8, 16) : '').trimEnd());
    B.add(p, 4, 'hdr', 'cmd', hx(cmd & 0x7fffffff) + ' · ' + name + (cmd >>> 31 ? ' (LC_REQ_DYLD)' : ''), t('Command type; the high bit means dyld must understand it to load the file.', 'Komut türü; yüksek bit, dosyayı yüklemek için dyld’nin bunu anlaması gerektiği anlamına gelir.'));
    B.add(p + 4, 4, 'len', 'cmdsize', by(size), t(`Size of this command including the 8-byte prefix; multiple of ${A}.`, `Bu komutun 8 byte’lık önek dahil boyutu; ${A === 8 ? '8’in' : '4’ün'} katı.`));
    if (size < 8) break;
    const before = spans.length;
    const end = Math.min(L, p + size);
    const q = p + 8;
    const fits = (n: number) => q + n <= end;
    const lcStr = (fixed: Spec, label: string) => {
      if (!fits(fixed.reduce((s, f) => s + f[1], 4))) return;
      const v = seq(r, B, q, [['off', 4, 'len', label + t(' offset', ' ofseti'), by, t('Offset of the string from the start of the command.', 'String’in komut başından ofseti.')], ...fixed]);
      const s = p + Number(v.off);
      if (s >= v._end && s < end) B.add(s, end - s, 'str', label, cstr(s, end - s), t('NUL-terminated path, padded to the command size.', 'NUL ile biten yol; komut boyutuna dolgulanır.'));
      return v;
    };
    if (cmd === (w ? 0x19 : 1) && fits(SEG - 8)) {
      B.add(q, 16, 'str', 'segname', cstr(q, 16), t('Segment name, NUL-padded to 16 bytes.', 'Segment adı; 16 byte’a NUL ile tamamlanır.'));
      const s0 = seq(r, B, q + 16, [
        ['va', A, 'len', 'vmaddr', hx, t('Virtual address the segment is mapped at.', 'Segmentin eşlendiği sanal adres.')],
        ['vs', A, 'len', 'vmsize', hx],
        ['fo', A, 'len', 'fileoff', hx, t('File offset of the segment data.', 'Segment verisinin dosya ofseti.')],
        ['fs', A, 'len', 'filesize', by],
        ['max', 4, 'hdr', 'maxprot', prot, t('Most permissive protection allowed.', 'İzin verilen en geniş koruma.')],
      ]);
      B.bits(protBits(t), little);
      seq(r, B, s0._end, [['init', 4, 'hdr', 'initprot', prot, t('Protection when first mapped.', 'İlk eşlemedeki koruma.')]]);
      B.bits(protBits(t), little);
      const s = { ...s0, ...seq(r, B, s0._end + 4, [
        ['ns', 4, 'len', 'nsects', undefined, t('Section headers that follow.', 'Ardından gelen bölüm başlıkları.')],
        ['f', 4, 'hdr', 'flags', hx],
      ]) };
      B.bits(segBits(t), little);
      const seg = cstr(q, 16);
      const fo = Number(s.fo);
      const fs = Number(s.fs);
      if (fs && fo < L) segments.push([fo, Math.min(L, fo + fs), seg]);
      if (fs) need = Math.max(need, fo + fs);
      const ns = Number(s.ns);
      for (let k = 0; k < ns && sections.length < MAX_SECTIONS; k++) {
        const x = s._end + k * SECT;
        if (x + SECT > end) break;
        const sect = cstr(x, 16);
        B.group(t('Section header · ', 'Bölüm başlığı · ') + cstr(x + 16, 16) + ',' + sect);
        B.add(x, 16, 'str', 'sectname', sect);
        B.add(x + 16, 16, 'str', 'segname', cstr(x + 16, 16));
        const v0 = seq(r, B, x + 32, [
          ['addr', A, 'len', 'addr', hx, t('Virtual address of the section.', 'Bölümün sanal adresi.')],
          ['size', A, 'len', 'size', by],
          ['off', 4, 'len', 'offset', hx, t('File offset of the section data; 0 for zero-fill sections.', 'Bölüm verisinin dosya ofseti; sıfır dolgulu bölümlerde 0.')],
          ['al', 4, 'hdr', 'align', (y) => '2^' + y + ' = ' + 2 ** Math.min(Number(y), 31)],
          ['rel', 4, 'len', 'reloff', hx],
          ['nrel', 4, 'len', 'nreloc'],
          ['f', 4, 'hdr', 'flags', (y) => (SECT_TYPE[Number(y) & 255] ?? hx(Number(y) & 255)) + ' · ' + flags(SECT_ATTR)((Number(y) & 0xffffff00) >>> 0), t('Low byte is the section type, the rest are attributes.', 'Düşük byte bölüm türü, geri kalanı özniteliklerdir.')],
        ]);
        B.bits(sectBits(t), little);
        const v = { ...v0, ...seq(r, B, v0._end, [
          ['r1', 4, 'hdr', 'reserved1', undefined, t('Index into the indirect symbol table for stub and pointer sections.', 'Stub ve işaretçi bölümleri için dolaylı sembol tablosundaki indeks.')],
          ['r2', 4, 'hdr', 'reserved2', undefined, t('Stub size for __stubs.', '__stubs için stub boyutu.')],
          ...(w ? ([['r3', 4, 'hdr', 'reserved3']] as Spec) : []),
        ]) };
        const type = Number(v.f) & 255;
        const off = Number(v.off);
        headers.push([sect, x]);
        if (!ZEROFILL.has(type) && off && off < L && Number(v.size)) sections.push({ seg: cstr(x + 16, 16), name: sect, o: off, n: Math.min(Number(v.size), L - off), type, code: (Number(v.f) & 0x80000000) !== 0 });
        if (Number(v.nrel) && Number(v.rel)) relocs.push([cstr(x + 16, 16) + ',' + sect, Number(v.rel), Number(v.nrel)]);
      }
    } else if (cmd === 0x2 && fits(16)) {
      const v = seq(r, B, q, [
        ['so', 4, 'len', 'symoff', hx, t(`File offset of the ${nlist} symbol table.`, `${nlist} sembol tablosunun dosya ofseti.`)],
        ['ns', 4, 'len', 'nsyms'],
        ['st', 4, 'len', 'stroff', hx, t('File offset of the symbol string table.', 'Sembol string tablosunun dosya ofseti.')],
        ['ss', 4, 'len', 'strsize', by],
      ]);
      symtab = [Number(v.so), Number(v.ns), Number(v.st), Number(v.ss)];
      need = Math.max(need, Number(v.so) + Number(v.ns) * NLIST, Number(v.st) + Number(v.ss));
    } else if (cmd === 0xb && fits(72)) {
      const names = ['ilocalsym', 'nlocalsym', 'iextdefsym', 'nextdefsym', 'iundefsym', 'nundefsym', 'tocoff', 'ntoc', 'modtaboff', 'nmodtab', 'extrefsymoff', 'nextrefsyms', 'indirectsymoff', 'nindirectsyms', 'extreloff', 'nextrel', 'locreloff', 'nlocrel'];
      const v = seq(r, B, q, names.map((n): Spec[number] => [n, 4, 'len', n, n.includes('off') ? hx : undefined, n === 'indirectsymoff' ? t('File offset of the indirect symbol table used by stubs and GOT entries.', 'Stub’ların ve GOT kayıtlarının kullandığı dolaylı sembol tablosunun dosya ofseti.') : undefined]));
      if (Number(v.nindirectsyms)) indirect = [Number(v.indirectsymoff), Number(v.nindirectsyms)];
      for (const [label, o, n] of [[t('external', 'dış'), v.extreloff, v.nextrel], [t('local', 'yerel'), v.locreloff, v.nlocrel]] as [string, Int, Int][]) {
        if (!Number(n)) continue;
        relocs.push(['LC_DYSYMTAB · ' + label, Number(o), Number(n), true]);
        need = Math.max(need, Number(o) + Number(n) * 8);
      }
    } else if (cmd === 0xe || cmd === 0xf || cmd === 0x27) {
      lcStr([], t('Path', 'Yol'));
    } else if (cmd === 0x8000001c) {
      lcStr([], 'rpath');
    } else if ([0xc, 0xd, 0x20, 0x80000018, 0x8000001f, 0x80000023].includes(cmd)) {
      lcStr(
        [
          ['ts', 4, 'hdr', 'timestamp'],
          ['cur', 4, 'hdr', 'current_version', xyz, t('Version of the library the file was linked against.', 'Dosyanın bağlandığı kütüphane sürümü.')],
          ['compat', 4, 'hdr', 'compatibility_version', xyz, t('Oldest library version that still works.', 'Hâlâ çalışan en eski kütüphane sürümü.')],
        ],
        t('Library', 'Kütüphane'),
      );
    } else if (cmd === 0x1b && fits(16)) {
      const u = Array.from(b.subarray(q, q + 16), (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      B.add(q, 16, 'hdr', 'uuid', `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`, t('Unique build ID; matches the binary to its dSYM debug symbols.', 'Benzersiz derleme kimliği; ikiliyi dSYM hata ayıklama sembolleriyle eşleştirir.'));
    } else if (cmd === 0x32 && fits(16)) {
      const v = seq(r, B, q, [
        ['pl', 4, 'hdr', 'platform', named(PLATFORM), t('Operating system the binary was built for.', 'İkilinin derlendiği işletim sistemi.')],
        ['min', 4, 'hdr', 'minos', xyz, t('Minimum OS version required.', 'Gereken en düşük işletim sistemi sürümü.')],
        ['sdk', 4, 'hdr', 'sdk', xyz, t('SDK version used to build.', 'Derlemede kullanılan SDK sürümü.')],
        ['nt', 4, 'len', 'ntools'],
      ]);
      const nt = Math.min(Number(v.nt), MAX_TOOLS);
      for (let k = 0; k < nt && fits(16 + k * 8 + 8); k++) {
        const x = q + 16 + k * 8;
        const tool = r.u32(x);
        B.add(x, 4, 'hdr', 'tool', named(TOOL)(tool), t('Tool that took part in the build.', 'Derlemede yer alan araç.'));
        B.add(x + 4, 4, 'hdr', t('tool version', 'araç sürümü'), xyz(r.u32(x + 4)));
        const tn = ({ 1: 'clang', 2: 'Swift', 3: 'ld', 4: 'LLD' } as Record<number, string>)[tool];
        if (tn) B.trait({ kind: tool > 2 ? 'linker' : 'compiler', name: tn, detail: xyz(r.u32(x + 4)), o: x, n: 8, why: t(`LC_BUILD_VERSION lists the tools that built the file; this entry is tool ${tool} (${tn}) at version ${xyz(r.u32(x + 4))}.`, `LC_BUILD_VERSION dosyayı oluşturan araçları listeler; bu kayıt ${tool} numaralı araç (${tn}), sürüm ${xyz(r.u32(x + 4))}.`) });
      }
    } else if ((cmd === 0x24 || cmd === 0x25 || cmd === 0x2f || cmd === 0x30) && fits(8)) {
      seq(r, B, q, [
        ['v', 4, 'hdr', 'version', xyz, t('Minimum OS version required.', 'Gereken en düşük işletim sistemi sürümü.')],
        ['sdk', 4, 'hdr', 'sdk', xyz],
      ]);
    } else if (cmd === 0x2a && fits(8)) {
      seq(r, B, q, [['v', 8, 'hdr', 'version', srcVersion, t('Source version A.B.C.D.E packed into 24+4×10 bits.', '24+4×10 bite paketlenmiş A.B.C.D.E kaynak sürümü.')]]);
    } else if (cmd === 0x80000028 && fits(16)) {
      seq(r, B, q, [
        ['e', 8, 'len', 'entryoff', hx, t('File offset of main(); dyld calls it after setting up the process.', 'main() fonksiyonunun dosya ofseti; dyld süreci kurduktan sonra onu çağırır.')],
        ['s', 8, 'len', 'stacksize', by, t('Initial stack size; 0 means the default.', 'Başlangıç yığın boyutu; 0 varsayılan demektir.')],
      ]);
    } else if ([0x1d, 0x1e, 0x26, 0x29, 0x2b, 0x2e, 0x36, 0x80000033, 0x80000034].includes(cmd) && fits(8)) {
      const v = seq(r, B, q, [
        ['o', 4, 'len', 'dataoff', hx, t('File offset of the data inside __LINKEDIT.', 'Verinin __LINKEDIT içindeki dosya ofseti.')],
        ['n', 4, 'len', 'datasize', by],
      ]);
      blobs.push([name, Number(v.o), Number(v.n)]);
      if (Number(v.n)) need = Math.max(need, Number(v.o) + Number(v.n));
    } else if ((cmd === 0x22 || cmd === 0x80000022) && fits(40)) {
      const parts = ['rebase', 'bind', 'weak_bind', 'lazy_bind', 'export'];
      const v = seq(r, B, q, parts.flatMap((n): Spec => [
        [n + 'o', 4, 'len', n + '_off', hx],
        [n + 'n', 4, 'len', n + '_size', by],
      ]));
      for (const n of parts) blobs.push([name + ' · ' + n, Number(v[n + 'o']), Number(v[n + 'n'])]);
    } else if ((cmd === 0x21 && fits(12)) || (cmd === 0x2c && fits(16))) {
      seq(r, B, q, [
        ['o', 4, 'len', 'cryptoff', hx, t('Start of the encrypted range.', 'Şifreli aralığın başlangıcı.')],
        ['n', 4, 'len', 'cryptsize', by],
        ['id', 4, 'hdr', 'cryptid', (x) => x + (Number(x) ? t(' · encrypted', ' · şifreli') : t(' · not encrypted', ' · şifresiz'))],
        ...(cmd === 0x2c ? ([['pad', 4, 'dat', 'pad']] as Spec) : []),
      ]);
    }
    // shortcut: LC_NOTE, LC_LINKER_OPTION, LC_THREAD and other rare commands keep their body as one field, upgrade when a sample needs them
    if (q < end && spans.length === before) B.add(q, end - q, 'dat', t('Command data', 'Komut verisi'), by(end - q));
    p += size;
  }

  const swift = headers.find(([n]) => n.startsWith('__swift5_'));
  if (swift) B.trait({ kind: 'language', name: 'Swift', o: swift[1], n: SECT, why: t(`Section ${swift[0]}: the Swift compiler puts its runtime metadata (types, protocols, entry point) in __swift5_* sections.`, `${swift[0]} bölümü: Swift derleyicisi çalışma zamanı üst verisini (türler, protokoller, giriş noktası) __swift5_* bölümlerine koyar.`) });
  // __objc_imageinfo alone is written by Swift too; classes, selectors or method lists are Objective-C metadata
  const objc = headers.find(([n]) => /^__objc_(classlist|catlist|protolist|selrefs|methname|classname)$/.test(n));
  if (objc) B.trait({ kind: 'language', name: 'Objective-C', o: objc[1], n: SECT, why: t(`Section ${objc[0]} holds Objective-C runtime metadata (classes, selectors, method names). Swift code that subclasses Objective-C classes produces it too.`, `${objc[0]} bölümü Objective-C çalışma zamanı üst verisi taşır (sınıflar, seçiciler, metot adları). Objective-C sınıflarından türeyen Swift kodu da bunu üretir.`) });
  // compiler strings only from DWARF producer strings (object files), Go build info from its own section, Rust paths from data;
  // LC_BUILD_VERSION gives the linker. __cstring and __const can hold any text, so version rules do not run there.
  toolchain(b, t, [
    [goBuildInfo, sections.filter((s) => s.name === '__go_buildinfo')],
    [markers, sections.filter((s) => s.name === '__debug_str')],
    [rustLibrary, sections.filter((s) => !s.code)],
  ]).forEach(B.trait);

  for (const s of sections) {
    B.group(t('Section · ', 'Bölüm · ') + s.seg + ',' + s.name);
    const str = s.type === 2;
    B.add(s.o, s.n, str ? 'str' : 'dat', s.name, str ? r.str(s.o, Math.min(s.n, 200)).split('\0').filter(Boolean).join(' · ') : by(s.n), Object.hasOwn(SEC, s.name) ? SEC[s.name] : (SECT_TYPE[s.type] ?? '?') + t(' section.', ' türünde bölüm.'));
  }

  for (const [name, o, n, dyn] of relocs) {
    B.group(t('Relocations · ', 'Yeniden konumlamalar · ') + name);
    B.add(o, n * 8, 'dat', t('Relocation entries', 'Yeniden konumlama kayıtları'), n + ' × 8 byte', dyn ? t('relocation_info records: address, symbol or section number, and type, applied at load time by dyld, or by the loader of the kernel or a kernel extension.', 'relocation_info kayıtları: adres, sembol ya da bölüm numarası ve tür; yükleme sırasında dyld, çekirdek ve çekirdek uzantılarında ise onların yükleyicisi uygular.') : t('relocation_info records: address, symbol or section number, and type, applied by the static linker.', 'relocation_info kayıtları: adres, sembol ya da bölüm numarası ve tür; statik bağlayıcı uygular.'));
  }

  for (const [name, o, n] of blobs) {
    if (!n || o >= L) continue;
    B.group('__LINKEDIT · ' + name);
    if (name === 'LC_CODE_SIGNATURE') codeSignature(b, be, B, o, Math.min(L, o + n));
    else if (name === 'LC_DYLD_CHAINED_FIXUPS' && n >= 28) {
      seq(r, B, o, [
        ['v', 4, 'hdr', 'fixups_version'],
        ['s', 4, 'len', 'starts_offset', hx, t('Where the per-segment chain starts are listed.', 'Segment başına zincir başlangıçlarının listelendiği yer.')],
        ['i', 4, 'len', 'imports_offset', hx],
        ['y', 4, 'len', 'symbols_offset', hx],
        ['c', 4, 'len', 'imports_count', undefined, t('Number of imported symbols dyld binds.', 'dyld’nin bağladığı içe aktarılan sembol sayısı.')],
        ['f', 4, 'hdr', 'imports_format', (x) => x + ' · ' + (['?', 'DYLD_CHAINED_IMPORT', 'DYLD_CHAINED_IMPORT_ADDEND', 'DYLD_CHAINED_IMPORT_ADDEND64'][Number(x)] ?? '?')],
        ['z', 4, 'hdr', 'symbols_format', (x) => (Number(x) ? x + ' · zlib' : t('0 · uncompressed', '0 · sıkıştırmasız'))],
      ]);
      B.add(o + 28, Math.min(n, L - o) - 28, 'dat', t('Fixup chains', 'Düzeltme zincirleri'), by(n - 28), t('Starts, imports and symbol names dyld walks to rebase and bind pointers in place.', 'dyld’nin işaretçileri yerinde yeniden konumlamak ve bağlamak için dolaştığı başlangıçlar, içe aktarımlar ve sembol adları.'));
    } else B.add(o, n, 'dat', name.replace(/^LC_/, ''), by(n), linkeditDesc(t)[name.split(' · ')[1] ?? name] ?? '');
  }

  if (symtab) {
    const [so, ns, st, ss] = symtab;
    if (st && st < L && ss) {
      B.group(t('String table', 'String tablosu'));
      B.add(st, ss, 'str', t('Symbol names', 'Sembol adları'), r.str(st, Math.min(ss, 200)).split('\0').filter((x) => x.trim()).join(' · '), t('NUL-separated names that nlist entries point into.', 'nlist kayıtlarının işaret ettiği, NUL ile ayrılmış adlar.'));
    }
    if (so && so < L && ns) {
      B.group(t('Symbol table', 'Sembol tablosu'));
      const shown = Math.min(ns, MAX_SYMBOLS);
      for (let k = 0; k < shown && so + (k + 1) * NLIST <= L; k++) {
        const x = so + k * NLIST;
        const strx = r.u32(x);
        const type = b[x + 4]!;
        const nm = st + strx < L && strx < ss ? cstr(st + strx) : '?';
        const kind = type & 0xe0 ? 'STAB' : ({ 0: 'UNDF', 2: 'ABS', 0xe: 'SECT', 0xc: 'PBUD', 0xa: 'INDR' } as Record<number, string>)[type & 0xe] ?? '?';
        B.add(x, NLIST, 'hdr', nlist, `${nm} · ${kind}${type & 1 ? ' · EXT' : ''} · ${hx(w ? r.big(x + 8) : r.u32(x + 8))}`, t('Symbol: string index, type, section number, description, value (address).', 'Sembol: string indeksi, tür, bölüm numarası, açıklama, değer (adres).'));
      }
      if (ns > shown) B.add(so + shown * NLIST, (ns - shown) * NLIST, 'hdr', t('More symbols', 'Diğer semboller'), ns - shown + ' × ' + nlist);
    }
  }
  if (indirect) {
    B.group(t('Indirect symbol table', 'Dolaylı sembol tablosu'));
    B.add(indirect[0], indirect[1] * 4, 'dat', t('Indirect symbols', 'Dolaylı semboller'), indirect[1] + ' × 4 byte', t('Symbol indexes for each stub and lazy or non-lazy pointer.', 'Her stub ve tembel ya da tembel olmayan işaretçi için sembol indeksleri.'));
  }

  if (need > L) B.short(L);
  fill(b, B, spans, segments);
}

const FAT = 0xcafebabe;
const FAT_64 = 0xcafebabf;
const DYLIBS = new Set([0xc, 0x20, 0x80000018, 0x8000001f, 0x80000023]);
/** [cputype, thread state flavor, register, its offset in the state, its width], from <mach/…/thread_status.h>. */
const PC: [number, number, string, number, number][] = [[7, 1, 'eip', 40, 4], [0x01000007, 4, 'rip', 128, 8], [12, 1, 'pc', 60, 4], [0x0100000c, 6, 'pc', 256, 8], [18, 1, 'srr0', 0, 4], [0x01000012, 5, 'srr0', 0, 8]];
/** Steps spent on load commands; with the header and what the commands point to the tour stays under MAX_STEPS. */
const TOUR_COMMANDS = 26;

export const cpuName = (cpu: number, sub: number) => (CPU[cpu] ?? hx(cpu)) + (cpu === 0x0100000c && (sub & 0xffffff) === 2 ? ' (arm64e)' : '');
const hex = (b: Uint8Array, o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');

/** The read-order tour: the slice of a fat file, the header, the load commands as the kernel and dyld take them, the tables they point to, then the first instruction. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  if (L < 4) return;
  const be = reader(b, false);
  const m = be.u32(0);
  if (m !== FAT && m !== FAT_64) return image(b, B, 0, L);

  B.step(0, 4, t(
    `Read the first four bytes, ${hex(b, 0, 4)}: the magic ${hx(m)} of a fat (universal) file, which holds one whole Mach-O file per CPU. The fat header is always big-endian. Java class files start with CA FE BA BE too, so the next field has to make sense as a slice count.`,
    `İlk dört byte’ı oku, ${hex(b, 0, 4)}: her işlemci için ayrı ve eksiksiz bir Mach-O dosyası taşıyan fat (evrensel) dosyanın ${hx(m)} imzası. Fat başlığı her zaman big-endian’dır. Java class dosyaları da CA FE BA BE ile başlar; bu yüzden sonraki alan dilim sayısı olarak anlamlı olmalıdır.`,
  ));
  if (L < 8) return;
  const w = m === FAT_64 ? 32 : 20;
  const n = be.u32(4);
  const fits = Math.min(n, Math.floor((L - 8) / w));
  B.step(4, 4, t(
    `Read nfat_arch: ${n}. That many ${w}-byte ${w === 32 ? 'fat_arch_64' : 'fat_arch'} records follow, one per slice.`,
    `nfat_arch değerini oku: ${n}. Ardından dilim başına bir tane olmak üzere bu sayıda ${w} byte’lık ${w === 32 ? 'fat_arch_64' : 'fat_arch'} kaydı gelir.`,
  ) + (n && !fits ? t(` The file ends at ${hx(L)}, before the first record does.`, ` Dosya ilk kayıt bitmeden, ${hx(L)} konumunda bitiyor.`) : ''));
  if (!fits) return;
  const arch = (i: number) => {
    const q = 8 + i * w;
    const [o, s] = w === 32 ? [Number(be.big(q + 8)), Number(be.big(q + 16))] : [be.u32(q + 8), be.u32(q + 12)];
    return { name: cpuName(be.u32(q), be.u32(q + 4)), o, s };
  };
  const list = Array.from({ length: Math.min(fits, 6) }, (_, i) => arch(i)).map((a) => t(`${a.name}, ${size(t, a.s)} at ${hx(a.o)}`, `${a.name}, ${hx(a.o)} konumunda ${size(t, a.s)}`)).join('; ') + (fits > 6 ? '; …' : '');
  const a = arch(0);
  B.step(8, fits * w, t(
    `Read the slice ${fits === 1 ? 'record' : 'records'}: ${list}. The loader takes the one that suits the processor best. This walk goes into the first, ${a.name}.`,
    `Dilim ${fits === 1 ? 'kaydını' : 'kayıtlarını'} oku: ${list}. Yükleyici, işlemciye en uygun olanı seçer. Bu okuma ilkine girer: ${a.name}.`,
  ) + (fits < n ? t(` Only ${fits} of the ${n} records ${fits === 1 ? 'is' : 'are'} in the file, which ends at ${hx(L)}.`, ` ${n} kayıttan yalnızca ${fits} tanesi dosyada var; dosya ${hx(L)} konumunda bitiyor.`) : ''));
  const end = Math.min(L, a.o + a.s);
  if (a.o < 8 || a.o + 4 > end) return B.step(8, w, a.o < 8
    ? t(`The slice offset ${hx(a.o)} points into the fat header, so the walk ends here.`, `Dilim ofseti ${hx(a.o)} fat başlığının içini gösteriyor; okuma burada biter.`)
    : a.s < 4
      ? t(`The slice is ${size(t, a.s)} long, too short for the 4-byte Mach-O magic, so the walk ends here.`, `Dilimin uzunluğu ${size(t, a.s)}; 4 byte’lık Mach-O imzasına yetmez ve okuma burada biter.`)
      : a.o >= L
        ? t(`The file ends at ${hx(L)}, before this slice starts at ${hx(a.o)}.`, `Dosya ${hx(L)} konumunda, bu dilim ${hx(a.o)} konumunda başlamadan bitiyor.`)
        : t(`The file ends at ${hx(L)}, inside the 4-byte magic of this slice at ${hx(a.o)}.`, `Dosya ${hx(L)} konumunda, bu dilimin ${hx(a.o)} konumundaki 4 byte’lık imzasının içinde bitiyor.`));
  if (at(b, a.o, '!<arch>')) return B.step(a.o, 8, t(
    `At ${hx(a.o)} the slice starts with “!<arch>”, not with a Mach-O magic. It is a static library: an ar archive whose members are the object files.`,
    `${hx(a.o)} konumundaki dilim bir Mach-O imzasıyla değil “!<arch>” ile başlıyor. Bu bir statik kütüphane: üyeleri nesne dosyaları olan bir ar arşivi.`,
  ));
  if (![0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe].includes(be.u32(a.o))) return B.step(a.o, 4, t(
    `At ${hx(a.o)} the slice starts with ${hex(b, a.o, 4)}, which is not a Mach-O magic, so the walk ends here.`,
    `${hx(a.o)} konumundaki dilim ${hex(b, a.o, 4)} ile başlıyor; bu bir Mach-O imzası değil ve okuma burada biter.`,
  ));
  image(b, B, a.o, end);
}

/** The tour of one Mach-O image at [base, end); its offsets count from `base`, the steps and the told positions from the start of the file. */
function image(b: Uint8Array, B: Builder, base: number, end: number) {
  const { t } = B;
  const num = nums(t);
  const m = reader(b, false).u32(base);
  const w = m === 0xfeedfacf || m === 0xcffaedfe;
  if (!w && m !== 0xfeedface && m !== 0xcefaedfe) return;
  const le = m === 0xcffaedfe || m === 0xcefaedfe;
  const r = reader(b, le);
  /** An offset of the image, with its place in the file when the image is a slice. */
  const loc = (x: number) => (base ? t(`${hx(x)} (${hx(base + x)} in the file)`, `${hx(x)} (dosyada ${hx(base + x)})`) : hx(x));
  const word = (o: number) => (w ? r.big(o) : BigInt(r.u32(o)));
  const step = (o: number, n: number, say: string) => {
    if (n > 0 && o < end) B.step(o, Math.min(n, end - o), say);
  };
  const str = (o: number, z: number) => r.str(o, Math.min(cstrLen(b, o, Math.min(z, end)), 100));
  // a slice that its file cuts short ends where the file does
  const sliced = end < b.length;
  const endAt = sliced ? loc(end - base) : hx(end);

  const bits = w ? 64 : 32;
  const order = t(`${w ? '0xFEEDFACF' : '0xFEEDFACE'} stored ${le ? 'low' : 'high'} byte first. So this is a ${bits}-bit Mach-O file, and every field after it is ${le ? 'little' : 'big'}-endian.`, `${w ? '0xFEEDFACF' : '0xFEEDFACE'} imzası, ${le ? 'düşük' : 'yüksek'} byte önde yazılmış. Yani bu ${bits} bitlik bir Mach-O dosyası ve sonraki her alan ${le ? 'little' : 'big'}-endian.`);
  step(base, 4, (base
    ? t(`The slice starts at ${hx(base)}, and every offset in it counts from there. Its first four bytes are ${hex(b, base, 4)}: the magic `, `Dilim ${hx(base)} konumunda başlar ve içindeki her ofset buradan sayılır. İlk dört byte’ı ${hex(b, base, 4)}: `)
    : t(`Read the first four bytes, ${hex(b, base, 4)}: the magic `, `İlk dört byte’ı oku, ${hex(b, base, 4)}: `)) + order);
  const H = w ? 32 : 28;
  if (base + H > end) return step(base + 4, end - base - 4, t(`The ${sliced ? 'slice' : 'file'} ends here, inside the ${H}-byte header.`, `${sliced ? 'Dilim' : 'Dosya'} burada, ${H} byte’lık başlığın içinde bitiyor.`));
  const [cpu, sub, ft, ncmds, sizeofcmds, fl] = [4, 8, 12, 16, 20, 24].map((k) => r.u32(base + k)) as [number, number, number, number, number, number];
  const listEnd = H + sizeofcmds;
  // the list ends at sizeofcmds; a command that leaves it or the file stops the walk, as it stops the kernel
  const lim = Math.min(end, base + listEnd);
  const cmds: { q: number; cmd: number; z: number }[] = [];
  let p = base + H;
  let broken = false;
  for (let i = 0; i < Math.min(ncmds, MAX_LOAD_COMMANDS); i++) {
    const n = p + 8 <= lim ? r.u32(p + 4) : 0;
    if (n < 8 || p + n > lim) {
      broken = true;
      break;
    }
    cmds.push({ q: p, cmd: r.u32(p), z: p + n });
    p += n;
  }
  // XNU itself is an MH_EXECUTE file too, but no program is mapped at these addresses (VM_MIN_KERNEL_ADDRESS)
  const kernel = ft === 2 && w && cmds.some((c) => c.cmd === 0x19 && c.z - c.q >= 72 && r.big(c.q + 24) >= 0xfffffe0000000000n);
  const program = ft === 2 && !kernel;
  const kind = FILETYPE[ft] ? `${ft} (MH_${FILETYPE[ft]})` : String(ft);
  const what: Record<number, string> = {
    1: t('It is an object file: input for the static linker, not something the kernel runs.', 'Bu bir nesne dosyası: çekirdeğin çalıştırdığı bir şey değil, statik bağlayıcının girdisi.'),
    2: kernel ? t('It is a kernel, which the boot loader starts.', 'Bu bir çekirdek; onu önyükleyici başlatır.') : t('It is a program, which the kernel loads and starts.', 'Bu, çekirdeğin yükleyip başlattığı bir program.'),
    6: t('It is a dynamic library: dyld reads it when a program asks for it.', 'Bu bir dinamik kütüphane: bir program istediğinde dyld okur.'),
    7: t('It is the dynamic linker itself: the kernel loads it next to the program.', 'Bu, dinamik bağlayıcının kendisi: çekirdek onu programın yanına yükler.'),
    8: t('It is a bundle: code that a running program loads through dyld, such as a plug-in.', 'Bu bir bundle: çalışan bir programın dyld üzerinden yüklediği kod, örneğin bir eklenti.'),
    10: t('It holds only debug information: a debugger reads it, nothing runs it.', 'Yalnızca hata ayıklama bilgisi taşır: hata ayıklayıcı okur, çalıştırılmaz.'),
  };
  step(base + 4, 12, t(
    `Read three fields: cputype ${hx(cpu)} (${cpuName(cpu, sub)}), cpusubtype ${hx(sub)} and filetype ${kind}.`,
    `Üç alanı oku: cputype ${hx(cpu)} (${cpuName(cpu, sub)}), cpusubtype ${hx(sub)} ve filetype ${kind}.`,
  ) + (what[ft] ? ' ' + what[ft] : ''));
  step(base + 16, 8, t(
    `Read ncmds ${num(ncmds)} and sizeofcmds ${num(sizeofcmds)}: the load ${ncmds === 1 ? 'command fills' : 'commands fill'} ${size(t, sizeofcmds)} right after the ${H}-byte header, up to ${loc(listEnd)}. Each starts with its type and its size, and the size leads to the next one.`,
    `ncmds ${num(ncmds)} ve sizeofcmds ${num(sizeofcmds)} değerlerini oku: yükleme komutları ${H} byte’lık başlığın hemen ardında ${size(t, sizeofcmds)} yer tutar ve ${loc(listEnd)} konumunda biter. Her komut türü ve boyutuyla başlar; boyut bir sonrakine götürür.`,
  ) + (program ? t(' The kernel goes through the list in four passes; this walk takes it in file order.', ' Çekirdek listeyi dört geçişte işler; bu okuma dosyadaki sırayı izler.') : ''));
  const on = MH_FLAGS.filter(([x]) => fl & x).map(([, x]) => 'MH_' + x);
  const pie = program && (fl & 0x200000) !== 0;
  step(base + 24, H - 24, t(`Read flags ${hx(fl)}`, `flags değerini oku: ${hx(fl)}`) + (on.length ? t(`: ${on.join(', ')}.`, ` (${on.join(', ')}).`) : t(', none set.', ', hiçbiri açık değil.'))
    + (pie ? t(' MH_PIE lets the kernel load the program at a random address, so every address below gets the same slide added.', ' MH_PIE, çekirdeğin programı rastgele bir adrese yüklemesini sağlar; aşağıdaki her adrese aynı kaydırma eklenir.') : '')
    + (w ? t(' The last four bytes are reserved.', ' Son dört byte ayrılmıştır.') : ''));

  type Seg = { q: number; i: number; name: string; va: bigint; vs: bigint; fo: number; fs: number; max: number; prot: number; ns: number };
  type Sect = { name: string; addr: bigint; o: number; n: number; zero: boolean };
  const [SEG, SECT, A] = w ? [72, 80, 8] : [56, 68, 4];
  const segs: Seg[] = [];
  const sects: Sect[] = [];
  const sectsOf = new Map<number, Sect[]>();
  for (const [i, c] of cmds.entries()) {
    if (c.cmd !== (w ? 0x19 : 1) || c.z - c.q < SEG) continue;
    const v = c.q + 24 + 4 * A;
    const ns = Math.min(r.u32(v + 8), Math.floor((c.z - c.q - SEG) / SECT));
    segs.push({ q: c.q, i, name: str(c.q + 8, c.q + 24), va: word(c.q + 24), vs: word(c.q + 24 + A), fo: Number(word(c.q + 24 + 2 * A)), fs: Number(word(c.q + 24 + 3 * A)), max: r.u32(v), prot: r.u32(v + 4), ns });
    const mine = Array.from({ length: Math.min(ns, MAX_SECTIONS - sects.length) }, (_, k): Sect => {
      const x = c.q + SEG + k * SECT;
      return { name: str(x, x + 16), addr: word(x + 32), n: Number(word(x + 32 + A)), o: r.u32(x + 32 + 2 * A), zero: ZEROFILL.has(r.u32(x + 48 + 2 * A) & 255) };
    });
    sectsOf.set(i, mine);
    sects.push(...mine);
  }

  const find = (...types: number[]) => cmds.find((c) => types.includes(c.cmd));
  const main = cmds.find((c) => c.cmd === 0x80000028 && c.z - c.q >= 24);
  const entryoff = main ? Number(r.big(main.q + 8)) : 0;
  const dylinker = find(0xe);
  // the segment with file offset 0 holds the header, so its address is where the header lands
  const head = segs.find((g) => g.fo === 0 && g.fs > 0);
  /** Start address from the register state of LC_UNIXTHREAD or LC_THREAD. */
  const threadPc = (c: { q: number; z: number }) => {
    for (let x = c.q + 8; x + 8 <= c.z; x += 8 + r.u32(x + 4) * 4) {
      const g = PC.find((y) => y[0] === cpu && y[1] === r.u32(x));
      if (g && x + 8 + g[3] + g[4] <= c.z) return { flavor: g[1], reg: g[2], pc: g[4] === 8 ? r.big(x + 8 + g[3]) : BigInt(r.u32(x + 8 + g[3])) };
    }
    return null;
  };
  /** A path stored in the command at the offset its third word gives. */
  const path = (c: { q: number; z: number }) => (c.z - c.q >= 12 ? str(c.q + r.u32(c.q + 8), c.z) : '') || '?';
  const link = (c: { q: number; z: number }): [number, number] => (c.z - c.q >= 16 ? [r.u32(c.q + 8), r.u32(c.q + 12)] : [0, 0]);

  const lname = (cmd: number) => LC[cmd] ?? hx(cmd);
  const says: [number, number, string][] = [];
  const one = (i: number, en: string, tr: string) => says.push([cmds[i]!.q, cmds[i]!.z - cmds[i]!.q, t(`Load command ${i}, ${lname(cmds[i]!.cmd)}: ${en}`, `Yükleme komutu ${i}, ${lname(cmds[i]!.cmd)}: ${tr}`)]);

  /** A sentence for a command the loader only notes or passes on. */
  const note = (c: { q: number; cmd: number; z: number }) => {
    const x = lname(c.cmd);
    const n = c.z - c.q;
    const [o, s] = link(c);
    const data: Record<number, string> = {
      0x80000034: t('the pointers dyld has to fix up', 'dyld’nin düzelteceği işaretçiler'),
      0x80000033: t('the names this file exports', 'bu dosyanın dışa aktardığı adlar'),
      0x26: t('the start of each function', 'her fonksiyonun başlangıcı'),
      0x29: t('the data ranges inside the code', 'kodun içindeki veri aralıkları'),
      0x1e: t('the references between segments', 'segmentler arasındaki başvurular'),
      0x2b: t('the signing requirements of the linked libraries', 'bağlanan kütüphanelerin imza gereksinimleri'),
      0x2e: t('optimization hints for the linker', 'bağlayıcı için iyileştirme ipuçları'),
      0x36: t('atom information for the linker', 'bağlayıcı için atom bilgisi'),
    };
    if (data[c.cmd] && n >= 16) return s ? t(`${x} points to ${size(t, s)} at ${loc(o)}: ${data[c.cmd]}.`, `${x}, ${loc(o)} konumundaki ${size(t, s)} veriyi gösterir: ${data[c.cmd]}.`) : t(`${x} is empty: datasize is 0.`, `${x} boş: datasize 0.`);
    if ((c.cmd === 0x22 || c.cmd === 0x80000022) && n >= 48) {
      const parts = ['rebase', 'bind', 'weak_bind', 'lazy_bind', 'export'].flatMap((y, k) => (r.u32(c.q + 12 + k * 8) ? [`${y} ${loc(r.u32(c.q + 8 + k * 8))}`] : []));
      return t(`${x} points to what dyld has to fix, bind and export: ${parts.join(', ') || 'nothing'}.`, `${x}, dyld’nin düzelteceği, bağlayacağı ve dışa aktaracağı veriyi gösterir: ${parts.join(', ') || 'hiçbiri'}.`);
    }
    if (c.cmd === 0x1b) return t('LC_UUID is the build ID that ties the file to its debug symbols.', 'LC_UUID, dosyayı hata ayıklama sembolleriyle eşleştiren derleme kimliğidir.');
    if (c.cmd === 0x32 && n >= 24) return t(`LC_BUILD_VERSION asks for ${PLATFORM[r.u32(c.q + 8)] ?? 'platform ' + r.u32(c.q + 8)} ${xyz(r.u32(c.q + 12))} or later.`, `LC_BUILD_VERSION en az ${PLATFORM[r.u32(c.q + 8)] ?? 'platform ' + r.u32(c.q + 8)} ${xyz(r.u32(c.q + 12))} ister.`);
    if ([0x24, 0x25, 0x2f, 0x30].includes(c.cmd) && n >= 16) return t(`${x} asks for version ${xyz(o)} or later of the system.`, `${x} sistemin en az ${xyz(o)} sürümünü ister.`);
    if (c.cmd === 0x2a && n >= 16) return t(`LC_SOURCE_VERSION is the version of the source, ${srcVersion(r.big(c.q + 8))}.`, `LC_SOURCE_VERSION kaynak kodun sürümüdür: ${srcVersion(r.big(c.q + 8))}.`);
    if (c.cmd === 0x8000001c) return t(`LC_RPATH adds ${path(c)} to the places dyld searches for @rpath libraries.`, `LC_RPATH, dyld’nin @rpath kütüphanelerini aradığı yerlere ${path(c)} yolunu ekler.`);
    if ((c.cmd === 0x21 || c.cmd === 0x2c) && n >= 20) return r.u32(c.q + 16) ? t(`${x} has cryptid ${r.u32(c.q + 16)}: ${size(t, s)} from ${loc(o)} are encrypted, and the kernel decrypts them in memory.`, `${x} içinde cryptid ${r.u32(c.q + 16)}: ${loc(o)} konumundan başlayan ${size(t, s)} şifrelidir; çekirdek bunları bellekte çözer.`) : t(`${x} has cryptid 0: nothing is encrypted.`, `${x} içinde cryptid 0: hiçbir şey şifreli değil.`);
    return t(`${x} is not needed on this walk; its size, ${size(t, n)}, leads past it.`, `${x} bu okumada gerekmez; ${size(t, n)} olan boyutu sonrakine geçirir.`);
  };
  const solo = new Set([2, 4, 5, 0xb, 0xd, 0xe, 0xf, 0x1d, 0x80000028]);
  const plain = (c: { cmd: number }, i: number) => !solo.has(c.cmd) && !DYLIBS.has(c.cmd) && !sectsOf.has(i);

  for (let i = 0; i < cmds.length; i++) {
    const c = cmds[i]!;
    const n = c.z - c.q;
    const g = segs.find((x) => x.i === i);
    if (g) {
      const { fo, fs, va, vs } = g;
      const where = `${lname(c.cmd)}${g.name ? ' ' + g.name : ''}`;
      const add = (en: string, tr: string) => says.push([c.q, SEG, t(`Load command ${i}, ${where}: ${en}`, `Yükleme komutu ${i}, ${where}: ${tr}`)]);
      const cut = base + fo + fs > end ? t(` The ${sliced ? 'slice' : 'file'} ends before that, at ${endAt}.`, ` ${sliced ? 'Dilim' : 'Dosya'} bundan önce, ${endAt} konumunda bitiyor.`) : '';
      if (ft === 1) add(
        `the one segment of an object file, with no name. It covers all sections: ${size(t, fs)} from ${loc(fo)}.${cut}`,
        `nesne dosyasının adsız tek segmenti. Tüm bölümleri kapsar: ${loc(fo)} konumundan başlayan ${size(t, fs)}.${cut}`,
      );
      else if (!fs && !g.max && !g.prot && va === 0n && vs) add(
        `filesize 0 and no access rights. Nothing comes from the file: addresses 0x0 to ${hx(vs)} stay closed, so a null pointer faults.`,
        `filesize 0 ve hiçbir erişim izni yok. Dosyadan bir şey gelmez: 0x0 ile ${hx(vs)} arasındaki adresler kapalı kalır, böylece boş işaretçi hata verir.`,
      );
      else if (!fs) add(
        `filesize 0, so nothing comes from the file. ${vs ? `It covers ${hx(vs)} bytes of memory at address ${hx(va)}, ${prot(g.prot)}.` : 'Its vmsize is 0 too.'}`,
        `filesize 0, yani dosyadan bir şey gelmez. ${vs ? `Bellekte ${hx(va)} adresinden başlayan ${hx(vs)} byte’ı kapsar, ${prot(g.prot)}.` : 'vmsize da 0.'}`,
      );
      else add(
        `map ${size(t, fs)} from ${loc(fo)} to address ${hx(va)}, ${prot(g.prot)}.${vs > BigInt(fs) ? ` It takes ${hx(vs)} bytes of memory; the part past the file data is zero.` : ''}${g === head ? ' The header and these load commands are part of it.' : ''}${g.name === '__LINKEDIT' ? ' It holds the tables that other load commands point to.' : ''}${cut}`,
        `${loc(fo)} konumundan ${size(t, fs)} veriyi ${hx(va)} adresine eşle, ${prot(g.prot)}.${vs > BigInt(fs) ? ` Bellekte ${hx(vs)} byte yer tutar; dosya verisinden sonrası sıfırdır.` : ''}${g === head ? ' Başlık ve bu yükleme komutları da bunun içindedir.' : ''}${g.name === '__LINKEDIT' ? ' Diğer yükleme komutlarının gösterdiği tabloları tutar.' : ''}${cut}`,
      );
      const mine = sectsOf.get(i)!;
      if (mine.length) {
        const shown = mine.slice(0, 4).map((x) => (x.zero || !x.o ? t(`${x.name}, ${size(t, x.n)} with no bytes in the file`, `${x.name}, dosyada yeri olmayan ${size(t, x.n)}`) : t(`${x.name}, ${size(t, x.n)} at ${loc(x.o)}`, `${x.name}, ${loc(x.o)} konumunda ${size(t, x.n)}`))).join('; ') + (g.ns > 4 ? t(`; and ${num(g.ns - 4)} more`, ` ve ${num(g.ns - 4)} bölüm daha`) : '');
        says.push([c.q + SEG, g.ns * SECT, t(
          `${num(g.ns)} section ${g.ns === 1 ? 'header' : 'headers'} of ${SECT} bytes ${g.ns === 1 ? 'follows' : 'follow'}: ${shown}.`,
          `Ardından ${SECT} byte’lık ${num(g.ns)} bölüm başlığı gelir: ${shown}.`,
        ) + (program && g === head ? t(' The kernel maps whole segments and leaves these to linkers, dyld and debuggers.', ' Çekirdek segmentleri bütün olarak eşler; bunları bağlayıcılara, dyld’ye ve hata ayıklayıcılara bırakır.') : '')]);
      }
    } else if (DYLIBS.has(c.cmd)) {
      let j = i;
      while (j + 1 < cmds.length && DYLIBS.has(cmds[j + 1]!.cmd)) j++;
      const run = j - i + 1;
      const alone = run > 3 ? 2 : run;
      for (let k = i; k < i + alone; k++) {
        const d = cmds[k]!;
        const v = d.z - d.q >= 24 ? t(` (current version ${xyz(r.u32(d.q + 16))}, compatibility version ${xyz(r.u32(d.q + 20))})`, ` (güncel sürüm ${xyz(r.u32(d.q + 16))}, uyumluluk sürümü ${xyz(r.u32(d.q + 20))})`) : '';
        one(k,
          `dyld ${d.cmd === 0x80000018 ? 'looks for' : d.cmd === 0x20 ? 'loads, on first use,' : 'must load'} ${path(d)}${v}.${d.cmd === 0x80000018 ? ' The library may be missing.' : d.cmd === 0x8000001f ? ' Its exports count as exports of this file.' : ''}`,
          `dyld’nin ${d.cmd === 0x80000018 ? 'aradığı' : d.cmd === 0x20 ? 'ilk kullanımda yüklediği' : 'yüklemesi gereken'} kütüphane ${path(d)}${v}.${d.cmd === 0x80000018 ? ' Kütüphane bulunmayabilir.' : d.cmd === 0x8000001f ? ' Onun dışa aktardıkları bu dosyanınkiler sayılır.' : ''}`);
      }
      if (run > alone) {
        const rest = cmds.slice(i + alone, j + 1);
        const names = rest.slice(0, 3).map(path).join(', ') + (rest.length > 3 ? ', …' : '');
        says.push([rest[0]!.q, cmds[j]!.z - rest[0]!.q, t(`Load commands ${i + alone} to ${j} name ${num(rest.length)} more libraries in the same way: ${names}`, `${i + alone} ile ${j} arasındaki yükleme komutları aynı şekilde ${num(rest.length)} kütüphane daha verir: ${names}`) + (rest.length > 3 ? '' : '.')]);
      }
      i = j;
    } else if (c.cmd === 0xd) one(i, `the library names itself: ${path(c)}. A program linked against it stores this path.`, `kütüphane kendi adını verir: ${path(c)}. Ona bağlanan program bu yolu saklar.`);
    else if (c.cmd === 0xe) one(i, `the kernel also loads ${path(c)}, the dynamic linker, and starts it before the program.`, `çekirdek dinamik bağlayıcı ${path(c)} dosyasını da yükler ve programdan önce onu başlatır.`);
    else if (c.cmd === 0xf) one(i, `the dynamic linker names itself: ${path(c)}.`, `dinamik bağlayıcı kendi adını verir: ${path(c)}.`);
    else if (c === main) {
      const st = r.big(c.q + 16);
      one(i,
        `entryoff ${hx(entryoff)} counts from the Mach-O header, so main is at file offset ${base ? `${hx(base)} + ${hx(entryoff)} = ` : ''}${hx(base + entryoff)}. The kernel does not use this value; dyld does. stacksize ${hx(st)} ${st ? 'sets the size of the main stack' : 'leaves the main stack at its default size'}.`,
        `entryoff ${hx(entryoff)} Mach-O başlığından sayılır; main ${base ? `${hx(base)} + ${hx(entryoff)} = ` : ''}${hx(base + entryoff)} dosya ofsetindedir. Bu değeri çekirdek değil dyld kullanır. stacksize ${hx(st)} ${st ? 'ana yığının boyutunu belirler' : 'ana yığını varsayılan boyutunda bırakır'}.`);
    } else if (c.cmd === 5 || c.cmd === 4) {
      const s = threadPc(c);
      if (s) one(i,
        `the start registers, thread state flavor ${s.flavor}. ${s.reg} is ${hx(s.pc)}: the address of the first instruction.`,
        `başlangıç yazmaçları, iş parçacığı durumu türü ${s.flavor}. ${s.reg} değeri ${hx(s.pc)}: ilk komutun adresi.`);
      else one(i, 'the register state of a thread.', 'bir iş parçacığının yazmaç durumu.');
    } else if (c.cmd === 2 && n >= 24) one(i,
      `${num(r.u32(c.q + 12))} symbols of ${w ? 16 : 12} bytes (${w ? 'nlist_64' : 'nlist'}) at ${loc(r.u32(c.q + 8))}, and ${size(t, r.u32(c.q + 20))} of names at ${loc(r.u32(c.q + 16))}.`,
      `${loc(r.u32(c.q + 8))} konumunda ${w ? 16 : 12} byte’lık ${num(r.u32(c.q + 12))} sembol (${w ? 'nlist_64' : 'nlist'}), ${loc(r.u32(c.q + 16))} konumunda ${size(t, r.u32(c.q + 20))} ad.`);
    else if (c.cmd === 0xb && n >= 80) {
      const [lo, ex, un] = [12, 20, 28].map((k) => num(r.u32(c.q + k)));
      one(i, `it splits the symbol table into three groups: ${lo} local, ${ex} defined external and ${un} undefined.`, `sembol tablosunu üç gruba ayırır: ${lo} yerel, ${ex} tanımlı dış ve ${un} tanımsız.`);
    } else if (c.cmd === 0x1d && n >= 16) one(i,
      `the code signature is ${size(t, link(c)[1])} at ${loc(link(c)[0])}.${program ? ' The kernel loads it before it maps the segments.' : ''}`,
      `kod imzası ${loc(link(c)[0])} konumunda, ${size(t, link(c)[1])}.${program ? ' Çekirdek onu segmentleri eşlemeden önce yükler.' : ''}`);
    else {
      // up to three notes share a step when their commands are neighbours
      let j = i;
      while (j + 1 < cmds.length && j < i + 2 && plain(cmds[j + 1]!, j + 1)) j++;
      const run = cmds.slice(i, j + 1);
      const said = run.map(note).join(' ');
      says.push([c.q, cmds[j]!.z - c.q, run.length === 1 ? t(`Load command ${i}. ${said}`, `Yükleme komutu ${i}. ${said}`) : t(`Load commands ${i} ${run.length === 2 ? 'and' : 'to'} ${j}. ${said}`, `Yükleme komutları ${i}${run.length === 2 ? ' ve ' : '–'}${j}. ${said}`)]);
      i = j;
    }
  }
  const cap = says.length > TOUR_COMMANDS ? TOUR_COMMANDS - 1 : says.length;
  for (const s of says.slice(0, cap)) step(...s);
  if (says.length > cap) {
    const o = says[cap]![0];
    step(o, p - o, t('The remaining load commands are read the same way, each by its type and size.', 'Kalan yükleme komutları da aynı şekilde, türleri ve boyutlarıyla okunur.'));
  }
  if (broken) {
    const here = p < end;
    return step(here ? p : base + 16, 8, t(
      `Only ${num(cmds.length)} of the ${num(ncmds)} load commands can be read: ${base + listEnd > end ? `the ${sliced ? 'slice' : 'file'} ends at ${endAt}, before the list does` : `command ${cmds.length} at ${loc(p - base)} does not fit in sizeofcmds`}. A loader refuses such a file, and the walk ends here.`,
      `${num(ncmds)} yükleme komutundan yalnızca ${num(cmds.length)} tanesi okunabilir: ${base + listEnd > end ? `${sliced ? 'dilim' : 'dosya'} liste bitmeden, ${endAt} konumunda bitiyor` : `${loc(p - base)} konumundaki ${cmds.length}. komut sizeofcmds içine sığmıyor`}. Yükleyici böyle bir dosyayı reddeder ve okuma burada biter.`,
    ));
  }

  // what the commands point to
  const sg = find(0x1d);
  const [so, sn] = sg ? link(sg) : [0, 0];
  const sig = base + so;
  const be = reader(b, false);
  if (sn >= 12 && sig + 12 <= end && be.u32(sig) === 0xfade0cc0) {
    const count = Math.min(be.u32(sig + 8), MAX_BLOBS, Math.floor((end - sig - 12) / 8));
    const blobs = Array.from({ length: count }, (_, k) => ({ type: be.u32(sig + 12 + k * 8), o: be.u32(sig + 16 + k * 8) }));
    step(sig, 12 + count * 8, t(
      `Jump to the code signature at ${loc(so)}. It is big-endian in every Mach-O file: magic 0xFADE0CC0, ${size(t, be.u32(sig + 4))}, and an index of ${count} ${count === 1 ? 'blob' : 'blobs'}${count ? ` (${blobs.slice(0, 5).map((x) => `${SLOT[x.type] ?? hx(x.type)} at +${hx(x.o)}`).join(', ')}${count > 5 ? ', …' : ''})` : ''}.`,
      `${loc(so)} konumundaki kod imzasına atla. Her Mach-O dosyasında big-endian’dır: 0xFADE0CC0 imzası, ${size(t, be.u32(sig + 4))} ve ${count} blobluk bir dizin${count ? ` (${blobs.slice(0, 5).map((x) => `${SLOT[x.type] ?? hx(x.type)} +${hx(x.o)}`).join(', ')}${count > 5 ? ', …' : ''})` : ''}.`,
    ));
    const cd = blobs.find((x) => x.type === 0);
    const q = sig + (cd?.o ?? 0);
    if (cd && q + 44 <= end && be.u32(q) === 0xfade0c02) {
      const page = b[q + 39]!;
      const hash = ['?', 'SHA-1', 'SHA-256', 'SHA-256 (truncated)', 'SHA-384'][b[q + 37]!] ?? '?';
      const slots = be.u32(q + 28);
      step(q, 44, t(
        `The CodeDirectory at ${loc(so + cd.o)} lists ${num(slots)} ${hash} ${slots === 1 ? 'hash' : 'hashes'}${page && page < 32 ? `, one per ${num(2 ** page)}-byte page` : ''}, for the first ${size(t, be.u32(q + 32))}. A page that does not match its hash is not valid.${be.u32(q + 12) & 2 ? ' The flags hold CS_ADHOC: no certificate stands behind the signature.' : ''}`,
        `${loc(so + cd.o)} konumundaki CodeDirectory, ilk ${size(t, be.u32(q + 32))} için ${num(slots)} ${hash} özeti tutar${page && page < 32 ? `; ${num(2 ** page)} byte’lık her sayfaya bir tane` : ''}. Özeti tutmayan sayfa geçerli değildir.${be.u32(q + 12) & 2 ? ' Bayraklarda CS_ADHOC var: imzanın arkasında bir sertifika yok.' : ''}`,
      ));
    }
  }
  const fx = find(0x80000034);
  const [fo, fn] = fx ? link(fx) : [0, 0];
  if (fn >= 28 && base + fo + 28 <= end) {
    const n = r.u32(base + fo + 16);
    step(base + fo, 28, t(
      `dyld reads the chained fixups header at ${loc(fo)}: imports_count is ${num(n)}${n ? `, so ${n === 1 ? 'one symbol has' : 'that many symbols have'} to be found in the libraries and written into the mapped pointers` : ', so no symbol has to be found in a library'}.`,
      `dyld, ${loc(fo)} konumundaki zincirli düzeltme başlığını okur: imports_count ${num(n)}${n ? '; bu sayıda sembol kütüphanelerde bulunup bellekteki işaretçilere yazılmalıdır' : '; kütüphanelerde aranacak sembol yok'}.`,
    ));
  }
  const sy = cmds.find((c) => c.cmd === 2 && c.z - c.q >= 24);
  if (sy) {
    const es = w ? 16 : 12;
    const [o, n, st, ss] = [8, 12, 16, 20].map((k) => r.u32(sy.q + k)) as [number, number, number, number];
    const x = base + o;
    if (n && x + es <= end) {
      const strx = r.u32(x);
      const nm = strx && strx < ss && base + st + strx < end ? str(base + st + strx, base + st + ss) : '';
      step(x, n * es, t(
        `The symbol table at ${loc(o)} is what nm and debuggers read. Symbol 0 has n_strx ${hx(strx)}${nm ? `, the name ${nm}` : ''}, n_type ${hx(b[x + 4]!)} and n_value ${hx(word(x + 8))}.`,
        `${loc(o)} konumundaki sembol tablosunu nm ve hata ayıklayıcılar okur. 0. sembolde n_strx ${hx(strx)}${nm ? ` (${nm} adı)` : ''}, n_type ${hx(b[x + 4]!)} ve n_value ${hx(word(x + 8))}.`,
      ));
      if (ss && base + st < end) step(base + st, ss, t(
        `Each n_strx is an offset into the string table at ${loc(st)}${nm ? `: ${hx(st)} + ${hx(strx)} = ${hx(st + strx)} is where ${nm} starts` : ''}.`,
        `Her n_strx, ${loc(st)} konumundaki string tablosunun içinde bir ofsettir${nm ? `: ${hx(st)} + ${hx(strx)} = ${hx(st + strx)} konumunda ${nm} başlar` : ''}.`,
      ));
    }
  }

  // the first instruction: LC_MAIN, a thread state, or the start of __text
  const th = cmds.find((c) => c.cmd === 5) ?? cmds.find((c) => c.cmd === 4);
  const tp = th && ft !== 4 ? threadPc(th) : null;
  const text = sects.find((x) => x.name === '__text' && x.o && x.n && !x.zero);
  const fixed = [0x0100000c, 0x0200000c, 18, 0x01000012].includes(cpu);
  /** Four bytes where every instruction has that size; elsewhere up to 16, never past the section. */
  const span = (o: number, s?: Sect) => Math.min(fixed ? 4 : 16, (s ? base + s.o + s.n : end) - o, end - o);
  const bytes = (o: number, n: number) => (fixed && n === 4 ? t(` The first instruction is the four bytes ${hex(b, o, 4)}.`, ` İlk komut dört byte’tır: ${hex(b, o, 4)}.`) : t(` The code starts with the bytes ${hex(b, o, Math.min(4, n))}.`, ` Kod ${hex(b, o, Math.min(4, n))} byte’larıyla başlar.`));
  const cr = find(0x21, 0x2c);
  const crypt = (o: number) => {
    if (!cr || cr.z - cr.q < 20 || !r.u32(cr.q + 16)) return false;
    const [a, n] = link(cr);
    return o - base >= a && o - base < a + n;
  };
  const code = (o: number, n: number) => (crypt(o) ? t(' These bytes are encrypted in the file, so they are not yet instructions.', ' Bu byte’lar dosyada şifrelidir; henüz komut değildir.') : bytes(o, n));
  const inside = (o: number) => sects.find((x) => !x.zero && x.o && o >= base + x.o && o < base + x.o + x.n);
  if (main || tp) {
    const home = tp ? segs.find((g) => tp.pc >= g.va && tp.pc - g.va < BigInt(g.fs)) : head;
    if (main) {
      const o = base + entryoff;
      if (o + 1 > end) return;
      const n = span(o, inside(o));
      step(o, n, t(
        `Last, dyld calls main${head ? ` at address ${hx(head.va)} + ${hx(entryoff)} = ${hx(head.va + BigInt(entryoff))}${pie ? ', plus the slide' : ''}` : ''}. That is file offset ${hx(o)}.`,
        `Son olarak dyld main’i çağırır${head ? `; adresi ${hx(head.va)} + ${hx(entryoff)} = ${hx(head.va + BigInt(entryoff))}${pie ? ' artı kaydırma' : ''}` : ''}. Bu, ${hx(o)} dosya ofsetidir.`,
      ) + code(o, n));
    } else if (tp && home) {
      const rel = Number(tp.pc - home.va);
      const o = base + home.fo + rel;
      if (o + 1 > end) return;
      const n = span(o, inside(o));
      step(o, n, t(
        `Last, ${dylinker ? 'once dyld is done, the program starts' : ft === 7 ? 'the kernel starts dyld' : program ? 'with no dynamic linker to run first, the kernel starts the program' : 'the code starts'} at ${hx(tp.pc)}. The address is in ${home.name || 'the segment'} (vmaddr ${hx(home.va)}, fileoff ${hx(home.fo)}), so the file offset is ${hx(tp.pc)} − ${hx(home.va)} + ${hx(home.fo)}${base ? ` + ${hx(base)}` : ''} = ${hx(o)}.`,
        `Son olarak ${dylinker ? 'dyld işini bitirince program' : ft === 7 ? 'çekirdek dyld’yi' : program ? 'önce çalışacak bir dinamik bağlayıcı olmadığından çekirdek programı' : 'kod'} ${hx(tp.pc)} adresinde ${!dylinker && (ft === 7 || program) ? 'başlatır' : 'başlar'}. Bu adres ${home.name || 'segmentin'} içindedir (vmaddr ${hx(home.va)}, fileoff ${hx(home.fo)}); dosya ofseti ${hx(tp.pc)} − ${hx(home.va)} + ${hx(home.fo)}${base ? ` + ${hx(base)}` : ''} = ${hx(o)} olur.`,
      ) + code(o, n));
    }
  } else if (text && base + text.o < end) {
    const o = base + text.o;
    const n = span(o, text);
    step(o, n, (ft === 1
      ? t(`Last, the code. An object file has no entry point, so a linker or disassembler starts at section __text, at ${loc(text.o)}.`, `Son olarak kod. Nesne dosyasının giriş noktası yoktur; bağlayıcı ya da disassembler ${loc(text.o)} konumundaki __text bölümünden başlar.`)
      : ft === 6
        ? t(`Last, the code. A library has no LC_MAIN: its code in section __text, at ${loc(text.o)}, waits until a program calls it.`, `Son olarak kod. Kütüphanede LC_MAIN yoktur: ${loc(text.o)} konumundaki __text bölümünde duran kodu bir program çağırana kadar bekler.`)
        : t(`Last, the code. No load command gives an entry point; section __text starts at ${loc(text.o)}.`, `Son olarak kod. Hiçbir yükleme komutu giriş noktası vermiyor; __text bölümü ${loc(text.o)} konumunda başlar.`)) + code(o, n));
  }
}

const linkeditDesc = (t: T): Record<string, string> => ({
  LC_FUNCTION_STARTS: t('ULEB128 deltas between function start addresses.', 'Fonksiyon başlangıç adresleri arasındaki ULEB128 farkları.'),
  LC_DATA_IN_CODE: t('Ranges of data (jump tables, literals) inside code.', 'Kod içindeki veri aralıkları (atlama tabloları, sabitler).'),
  LC_DYLD_EXPORTS_TRIE: t('Prefix tree of exported symbols and their offsets.', 'Dışa aktarılan sembollerin ve ofsetlerinin önek ağacı.'),
  rebase: t('Opcodes that slide pointers when the image loads at another address.', 'Görüntü başka bir adrese yüklendiğinde işaretçileri kaydıran işlem kodları.'),
  bind: t('Opcodes that bind pointers to imported symbols at load time.', 'Yüklemede işaretçileri içe aktarılan sembollere bağlayan işlem kodları.'),
  weak_bind: t('Opcodes for weak symbols that may be coalesced across images.', 'Görüntüler arasında birleştirilebilen zayıf semboller için işlem kodları.'),
  lazy_bind: t('Opcodes for imports bound on first call.', 'İlk çağrıda bağlanan içe aktarımlar için işlem kodları.'),
  export: t('Prefix tree of exported symbols and their offsets.', 'Dışa aktarılan sembollerin ve ofsetlerinin önek ağacı.'),
  LC_SEGMENT_SPLIT_INFO: t('Data the shared cache builder uses to move segments apart.', 'Paylaşılan önbellek oluşturucunun segmentleri ayırmak için kullandığı veri.'),
});

/** Code signature: a big-endian SuperBlob with an index of blobs (CodeDirectory, requirements, CMS). */
function codeSignature(b: Uint8Array, r: Reader, B: Builder, o: number, end: number) {
  const { t } = B;
  if (o + 12 > end) return void B.add(o, end - o, 'dat', 'CODE_SIGNATURE', by(end - o));
  seq(r, B, o, [
    ['m', 4, 'sig', 'SuperBlob magic', (x) => hx(x) + (x === 0xfade0cc0 ? ' · CSMAGIC_EMBEDDED_SIGNATURE' : ''), t('Embedded code signature; all its fields are big-endian.', 'Gömülü kod imzası; tüm alanları big-endian’dır.')],
    ['l', 4, 'len', 'length', by],
    ['c', 4, 'len', 'count', undefined, t('Number of blobs in the index.', 'Dizindeki blob sayısı.')],
  ]);
  const count = Math.min(r.u32(o + 8), MAX_BLOBS);
  const seen = new Set<number>();
  const offs: number[] = [];
  for (let i = 0; i < count && o + 12 + i * 8 + 8 <= end; i++) {
    const x = o + 12 + i * 8;
    const type = r.u32(x);
    const off = r.u32(x + 4);
    B.add(x, 4, 'hdr', t('Slot type', 'Yuva türü'), hx(type) + ' · ' + (type >= 0x1000 && type < 0x1005 ? t('alternate CodeDirectory', 'alternatif CodeDirectory') : SLOT[type] ?? '?'));
    B.add(x + 4, 4, 'len', t('Blob offset', 'Blob ofseti'), hx(off));
    offs.push(off);
  }
  // what the signature says about itself, for the trait
  let cd: { flags: number; fo: number; id: string; team: string } | undefined;
  let cms: [number, number] | undefined;
  for (const off of offs) {
    const q = o + off;
    if (seen.has(q) || q + 8 > end) continue;
    seen.add(q);
    const magic = r.u32(q);
    const len = r.u32(q + 4);
    const bname = BLOB[magic] ?? hx(magic);
    B.group(t('Code signature · ', 'Kod imzası · ') + bname);
    B.add(q, 4, 'sig', t('Blob magic', 'Blob imzası (magic)'), hx(magic) + ' · ' + bname);
    B.add(q + 4, 4, 'len', 'length', by(len));
    if (magic === 0xfade0c02 && q + 44 <= end) {
      const v0 = seq(r, B, q + 8, [
        ['ver', 4, 'hdr', 'version', hx],
        ['fl', 4, 'hdr', 'flags', hx, t('0x2 = ad-hoc signature (no certificate), 0x10000 = hardened runtime, 0x20000 = signed by the linker.', '0x2 = ad-hoc imza (sertifikasız), 0x10000 = sıkılaştırılmış çalışma zamanı, 0x20000 = bağlayıcı tarafından imzalanmış.')],
      ]);
      B.bits(csBits(t), false);
      const v = { ...v0, ...seq(r, B, v0._end, [
        ['ho', 4, 'len', 'hashOffset', hx, t('Offset of code slot 0 within the blob.', 'Kod yuvası 0’ın blob içindeki ofseti.')],
        ['io', 4, 'len', 'identOffset', hx],
        ['ns', 4, 'len', 'nSpecialSlots', undefined, t('Hashes of Info.plist, requirements, entitlements… stored before slot 0.', 'Info.plist, gereksinimler, yetkiler… özetleri; yuva 0’dan önce saklanır.')],
        ['nc', 4, 'len', 'nCodeSlots', undefined, t('One hash per page of the file up to codeLimit.', 'codeLimit’e kadar dosyanın her sayfası için bir özet.')],
        ['lim', 4, 'len', 'codeLimit', by],
        ['hs', 1, 'len', 'hashSize', by],
        ['ht', 1, 'hdr', 'hashType', (x) => x + ' · ' + (['?', 'SHA-1', 'SHA-256', 'SHA-256 (truncated)', 'SHA-384'][Number(x)] ?? '?')],
        ['pl', 1, 'hdr', 'platform'],
        ['ps', 1, 'hdr', 'pageSize', (x) => '2^' + x + ' = ' + 2 ** Number(x)],
      ]) };
      // later CodeDirectory versions append fields; each version keeps the earlier layout
      const cdv = Number(v.ver);
      const tail: Spec = [['sp2', 4, 'hdr', 'spare2']];
      if (cdv >= 0x20100) tail.push(['sc', 4, 'len', 'scatterOffset', hx]);
      if (cdv >= 0x20200) tail.push(['tm', 4, 'len', 'teamOffset', hx, t('Offset of the Team ID string; 0 for ad-hoc signatures.', 'Ekip kimliği string’inin ofseti; ad-hoc imzalarda 0.')]);
      if (cdv >= 0x20300) tail.push(['sp3', 4, 'hdr', 'spare3'], ['cl64', 8, 'len', 'codeLimit64', by]);
      if (cdv >= 0x20400)
        tail.push(
          ['esb', 8, 'len', 'execSegBase', hx, t('File offset of the executable segment.', 'Çalıştırılabilir segmentin dosya ofseti.')],
          ['esl', 8, 'len', 'execSegLimit', by],
          ['esf', 8, 'hdr', 'execSegFlags', hx, t('1 = main binary; other bits allow debugging or JIT.', '1 = ana ikili; diğer bitler hata ayıklamaya ya da JIT’e izin verir.')],
        );
      if (cdv >= 0x20500) tail.push(['rt', 4, 'hdr', 'runtime', xyz, t('SDK version of the hardened runtime.', 'Sıkılaştırılmış çalışma zamanının SDK sürümü.')], ['peo', 4, 'len', 'preEncryptOffset', hx]);
      if (cdv >= 0x20600) tail.push(['lht', 1, 'hdr', 'linkageHashType'], ['lat', 1, 'hdr', 'linkageApplicationType'], ['las', 2, 'hdr', 'linkageApplicationSubType'], ['lo', 4, 'len', 'linkageOffset', hx], ['ls', 4, 'len', 'linkageSize', by]);
      const hdrEnd = Math.min(end, q + len, q + Number(v.ho), q + Number(v.io));
      let tm = 0;
      // fields that would run into the identifier or the hashes are left out, so a short header keeps what fits
      if (hdrEnd > v._end) {
        const R = reader(b.subarray(0, hdrEnd), false);
        const k = tail.findIndex((f) => f[0] === 'esf') + 1;
        const a = seq(R, B, v._end, k ? tail.slice(0, k) : tail);
        if ('esf' in a) B.bits(execSegBits(t), false);
        if (k) seq(R, B, a._end, tail.slice(k));
        tm = Number(a.tm ?? 0);
      }
      const id = q + Number(v.io);
      const ho = q + Number(v.ho);
      const hs = Number(v.hs);
      const blobEnd = Math.min(end, q + len);
      const hashes = ho - Number(v.ns) * hs;
      const ident = id >= v._end && id < blobEnd ? r.str(id, Math.min(cstrLen(b, id, blobEnd), MAX_NAME)) : '';
      if (ident) B.add(id, Math.min(cstrLen(b, id, blobEnd) + 1, blobEnd - id), 'str', 'identifier', ident, t('Signing identifier, usually the bundle ID or file name.', 'İmzalama kimliği; çoğunlukla paket kimliği ya da dosya adı.'));
      const team = tm && q + tm >= v._end && q + tm < blobEnd && q + tm !== id ? r.str(q + tm, Math.min(cstrLen(b, q + tm, blobEnd), MAX_NAME)) : '';
      if (team) B.add(q + tm, Math.min(cstrLen(b, q + tm, blobEnd) + 1, blobEnd - q - tm), 'str', 'teamID', team, t('Team ID of the Apple developer certificate that signed the file.', 'Dosyayı imzalayan Apple geliştirici sertifikasının ekip kimliği.'));
      cd ??= { flags: Number(v.fl), fo: q + 12, id: ident, team };
      // shortcut: page hashes are not re-computed (SHA-256 is async in browsers), upgrade with a sync SHA-256 in the WASM core
      if (hashes > q && hashes < blobEnd) B.add(hashes, blobEnd - hashes, 'chk', t('Hash slots', 'Özet yuvaları'), Number(v.ns) + ' + ' + Number(v.nc) + ' × ' + hs + ' byte', t('Special slot hashes, then one hash per code page.', 'Özel yuva özetleri, ardından kod sayfası başına bir özet.'));
    }
    const rest = Math.min(end, q + len);
    const n = rest - q - 8;
    if (magic === 0xfade0b01) cms ??= [q, Math.max(0, n)];
    if (magic === 0xfade0c02 || n <= 0) continue;
    if (magic === 0xfade7171) {
      const keys = [...r.str(q + 8, Math.min(n, 0x10000)).matchAll(/<key>([^<]{1,200})<\/key>/g)].map((m) => m[1]);
      B.add(q + 8, n, 'str', t('Entitlements (XML)', 'Yetkiler (XML)'), by(n) + (keys.length ? ' · ' + keys.slice(0, 8).join(' · ') : ''), t('Property list of the rights the program asks for; the keys are listed here.', 'Programın istediği hakların özellik listesi; anahtarlar burada listelenir.'));
    } else if (magic === 0xfade7172) {
      const keys: string[] = [];
      derKeys(b, q + 8, rest, keys, 0, 0);
      B.add(q + 8, n, 'dat', t('Entitlements (DER)', 'Yetkiler (DER)'), by(n) + (keys.length ? ' · ' + keys.slice(0, 8).join(' · ') : ''), t('The same entitlements encoded as DER, read by the kernel; the dictionary keys are listed here.', 'Aynı yetkilerin çekirdeğin okuduğu DER kodlaması; sözlük anahtarları burada listelenir.'));
    } else if (magic === 0xfade0b01) {
      B.add(q + 8, n, 'dat', t('CMS signature data', 'CMS imza verisi'), by(n), t('CMS (PKCS #7) SignedData: certificates and a signature over the CodeDirectory hash. Not verified here.', 'CMS (PKCS #7) SignedData: sertifikalar ve CodeDirectory özeti üzerinde bir imza. Burada doğrulanmaz.'));
    } else B.add(q + 8, n, 'dat', t('Blob data', 'Blob verisi'), by(n));
  }
  if (!cd) return;
  const adhoc = (cd.flags & 2) !== 0;
  const detail = [cd.id, cd.team && t('team ', 'ekip ') + cd.team, cd.flags & 0x20000 ? t('linker-signed', 'bağlayıcı imzalı') : ''].filter(Boolean).join(' · ');
  if (adhoc || !cms?.[1])
    B.trait({ kind: 'signature', name: t('Ad-hoc code signature', 'Ad-hoc kod imzası'), detail, o: cd.fo, n: 4, why: adhoc ? t('The CodeDirectory flags have CS_ADHOC set: the pages are hashed, but no certificate vouches for who signed. Nothing is verified here.', 'CodeDirectory bayraklarında CS_ADHOC açık: sayfalar özetlenmiş ama imzalayanı onaylayan bir sertifika yok. Burada hiçbir şey doğrulanmaz.') : t('There is a CodeDirectory but no CMS signature data, so no certificate vouches for who signed. Nothing is verified here.', 'CodeDirectory var ama CMS imza verisi yok; imzalayanı onaylayan bir sertifika yok. Burada hiçbir şey doğrulanmaz.') });
  else B.trait({ kind: 'signature', name: t('Code signature with certificate', 'Sertifikalı kod imzası'), detail, o: cms[0], n: cms[1] + 8, why: t(`The CMS blob holds ${cms[1]} byte of signature data (certificates and a signature over the CodeDirectory). Whether it is valid, trusted or revoked is not checked here.`, `CMS blob’u ${cms[1]} byte imza verisi taşır (sertifikalar ve CodeDirectory üzerinde bir imza). Geçerli, güvenilir ya da iptal edilmiş olup olmadığı burada denetlenmez.`) });
}

/** Keys of DER entitlements: UTF8String first elements of SEQUENCEs inside the [16] dictionary. */
function derKeys(b: Uint8Array, a: number, z: number, keys: string[], parent: number, depth: number) {
  for (let p = a; p + 2 <= z && depth < 8 && keys.length < 32; ) {
    const tag = b[p]!;
    let len = b[p + 1]!;
    let s = p + 2;
    if (len & 0x80) {
      const k = len & 0x7f;
      if (k > 3 || s + k > z) return;
      len = 0;
      for (let i = 0; i < k; i++) len = len * 256 + b[s++]!;
    }
    const e = s + len;
    if (e > z) return;
    if (tag === 0x30 && parent === 0xb0 && b[s] === 0x0c && b[s + 1]! < 0x80 && s + 2 + b[s + 1]! <= e) keys.push(new TextDecoder().decode(b.subarray(s + 2, s + 2 + b[s + 1]!)));
    if (tag & 0x20) derKeys(b, s, e, keys, tag, depth + 1);
    p = e;
  }
}
const cstrLen = (b: Uint8Array, o: number, end: number) => {
  let e = o;
  while (e < end && b[e] && e - o < MAX_NAME * 4) e++;
  return e - o;
};

/** Labels the bytes no field claimed: all-zero runs are padding, the rest takes the name of its segment. */
function fill(b: Uint8Array, B: Builder, spans: [number, number][], segs: [number, number, string][]) {
  const { t } = B;
  spans.sort((x, y) => x[0] - y[0]);
  const holes: [number, number][] = [];
  let end = 0;
  for (const [a, z] of spans) {
    if (a > end) holes.push([end, Math.min(a, b.length)]);
    end = Math.max(end, z);
  }
  if (end < b.length) holes.push([end, b.length]);
  for (const [a, z] of holes.slice(0, MAX_HOLES)) {
    let i = a;
    while (i < z && !b[i]) i++;
    if (i === z) {
      B.group(t('Alignment padding', 'Hizalama dolgusu'));
      B.add(a, z - a, 'dat', t('Padding', 'Dolgu'), by(z - a), t('Zero bytes left by page and section alignment, or reserved for later load commands.', 'Sayfa ve bölüm hizalamasından kalan ya da sonraki yükleme komutları için ayrılmış sıfır byte’lar.'));
      continue;
    }
    const s = segs.find(([x, y]) => x <= a && a < y);
    if (s) {
      B.group(t('Segment data · ', 'Segment verisi · ') + s[2]);
      B.add(a, Math.min(z, s[1]) - a, 'dat', s[2], by(Math.min(z, s[1]) - a), t('Segment bytes not described by any section or table.', 'Hiçbir bölüm ya da tablonun tanımlamadığı segment byte’ları.'));
    }
  }
}
