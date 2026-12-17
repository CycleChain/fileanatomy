import { by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Bit, Builder, Spec } from '../core/model';
import { goBuildInfo, markers, rustLibrary, toolchain } from './toolchain';

const CPU: Record<number, string> = { 7: 'x86', 0x01000007: 'x86-64', 12: 'ARM', 0x0100000c: 'ARM64', 0x0200000c: 'ARM64_32', 18: 'PowerPC', 0x01000012: 'PowerPC64' };
const FILETYPE: Record<number, string> = { 1: 'OBJECT', 2: 'EXECUTE', 3: 'FVMLIB', 4: 'CORE', 5: 'PRELOAD', 6: 'DYLIB', 7: 'DYLINKER', 8: 'BUNDLE', 9: 'DYLIB_STUB', 10: 'DSYM', 11: 'KEXT_BUNDLE', 12: 'FILESET' };
const MH_FLAGS: [number, string][] = [[1, 'NOUNDEFS'], [2, 'INCRLINK'], [4, 'DYLDLINK'], [8, 'BINDATLOAD'], [0x10, 'PREBOUND'], [0x20, 'SPLIT_SEGS'], [0x40, 'LAZY_INIT'], [0x80, 'TWOLEVEL'], [0x100, 'FORCE_FLAT'], [0x200, 'NOMULTIDEFS'], [0x400, 'NOFIXPREBINDING'], [0x800, 'PREBINDABLE'], [0x1000, 'ALLMODSBOUND'], [0x2000, 'SUBSECTIONS_VIA_SYMBOLS'], [0x4000, 'CANONICAL'], [0x8000, 'WEAK_DEFINES'], [0x10000, 'BINDS_TO_WEAK'], [0x20000, 'ALLOW_STACK_EXECUTION'], [0x40000, 'ROOT_SAFE'], [0x80000, 'SETUID_SAFE'], [0x100000, 'NO_REEXPORTED_DYLIBS'], [0x200000, 'PIE'], [0x400000, 'DEAD_STRIPPABLE_DYLIB'], [0x800000, 'HAS_TLV_DESCRIPTORS'], [0x1000000, 'NO_HEAP_EXECUTION'], [0x2000000, 'APP_EXTENSION_SAFE'], [0x4000000, 'NLIST_OUTOFSYNC_WITH_DYLDINFO'], [0x8000000, 'SIM_SUPPORT'], [0x80000000, 'DYLIB_IN_CACHE']];
const LC: Record<number, string> = {
  0x1: 'LC_SEGMENT', 0x2: 'LC_SYMTAB', 0x4: 'LC_THREAD', 0x5: 'LC_UNIXTHREAD', 0xb: 'LC_DYSYMTAB', 0xc: 'LC_LOAD_DYLIB', 0xd: 'LC_ID_DYLIB', 0xe: 'LC_LOAD_DYLINKER', 0xf: 'LC_ID_DYLINKER',
  0x19: 'LC_SEGMENT_64', 0x1b: 'LC_UUID', 0x1d: 'LC_CODE_SIGNATURE', 0x1e: 'LC_SEGMENT_SPLIT_INFO', 0x20: 'LC_LAZY_LOAD_DYLIB', 0x21: 'LC_ENCRYPTION_INFO', 0x22: 'LC_DYLD_INFO',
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

export function macho(b: Uint8Array, B0: Builder) {
  const { t } = B0;
  const L = b.length;
  // 0xFEEDFACF read little-endian means the usual little-endian file
  const r = reader(b, L >= 4 && b[0] === 0xcf);
  const be = reader(b, false);
  const spans: [number, number][] = [];
  // one finding per kind and name: the first, most telling place wins
  const seen = new Set<string>();
  const B: Builder = {
    t,
    group: (n) => B0.group(n),
    bad: (eof) => B0.bad(eof),
    bits: (spec, le) => B0.bits(spec, le),
    short: (o) => B0.short(o),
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
  B.add(0, 4, 'sig', 'magic', L >= 4 ? hx(r.u32(0)) + ' · MH_MAGIC_64' : '', t('0xFEEDFACF: a 64-bit Mach-O file in the byte order of its CPU.', '0xFEEDFACF: işlemcisinin byte sırasında 64-bit bir Mach-O dosyası.'));
  const h = seq(r, B, 4, [
    ['cpu', 4, 'hdr', 'cputype', named(CPU), t('Target processor architecture.', 'Hedef işlemci mimarisi.')],
    ['sub', 4, 'hdr', 'cpusubtype', (x) => hx(x) + (Number(x) >>> 24 ? t(' · capability bits ', ' · yetenek bitleri ') + hx(Number(x) >>> 24) : ''), t('CPU variant; for ARM64, 2 means arm64e with pointer authentication.', 'İşlemci varyantı; ARM64 için 2, işaretçi doğrulamalı arm64e demektir.')],
    ['ft', 4, 'hdr', 'filetype', named(FILETYPE), t('Kind of file: executable, dynamic library, object file, bundle…', 'Dosya türü: çalıştırılabilir, dinamik kütüphane, nesne dosyası, paket…')],
    ['ncmds', 4, 'len', 'ncmds', undefined, t('Number of load commands after the header.', 'Başlıktan sonraki yükleme komutu sayısı.')],
    ['size', 4, 'len', 'sizeofcmds', by, t('Total size of all load commands.', 'Tüm yükleme komutlarının toplam boyutu.')],
    ['flags', 4, 'hdr', 'flags', flags(MH_FLAGS), t('Linker and loader options such as PIE and two-level namespace.', 'PIE ve iki seviyeli ad alanı gibi bağlayıcı ve yükleyici seçenekleri.')],
  ]);
  const little = L >= 4 && b[0] === 0xcf;
  if ('flags' in h) B.bits(mhBits(t), little);
  const hr = seq(r, B, h._end, [['res', 4, 'hdr', 'reserved', undefined, t('Padding to 8-byte alignment; 64-bit only.', '8 byte hizalama dolgusu; yalnızca 64-bit’te.')]]);
  // a cut header or load commands, or segment data running past the end of the file: it was cut
  let need = 'res' in hr ? 32 + Number(h.size) : L + 1;
  // shortcut: 32-bit (0xFEEDFACE) and fat/universal files are not parsed, upgrade when they get their own registry entry

  const sections: { seg: string; name: string; o: number; n: number; type: number; code: boolean }[] = [];
  const headers: [string, number][] = [];
  const blobs: [string, number, number][] = [];
  const segments: [number, number, string][] = [];
  const relocs: [string, number, number][] = [];
  let symtab: number[] | null = null;
  let indirect: [number, number] | null = null;
  let p = 32;
  const ncmds = Math.min(Number(h.ncmds ?? 0), MAX_LOAD_COMMANDS);
  for (let i = 0; i < ncmds && p + 8 <= L; i++) {
    const cmd = r.u32(p);
    const size = r.u32(p + 4);
    const name = LC[cmd] ?? hx(cmd);
    B.group(t(`Load command #${i} · `, `Yükleme komutu #${i} · `) + name + (cmd === 0x19 ? ' ' + cstr(p + 8, 16) : ''));
    B.add(p, 4, 'hdr', 'cmd', hx(cmd & 0x7fffffff) + ' · ' + name + (cmd >>> 31 ? ' (LC_REQ_DYLD)' : ''), t('Command type; the high bit means dyld must understand it to load the file.', 'Komut türü; yüksek bit, dosyayı yüklemek için dyld’nin bunu anlaması gerektiği anlamına gelir.'));
    B.add(p + 4, 4, 'len', 'cmdsize', by(size), t('Size of this command including the 8-byte prefix; multiple of 8.', 'Bu komutun 8 byte’lık önek dahil boyutu; 8’in katı.'));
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
    if (cmd === 0x19 && fits(64)) {
      B.add(q, 16, 'str', 'segname', cstr(q, 16), t('Segment name, NUL-padded to 16 bytes.', 'Segment adı; 16 byte’a NUL ile tamamlanır.'));
      const s0 = seq(r, B, q + 16, [
        ['va', 8, 'len', 'vmaddr', hx, t('Virtual address the segment is mapped at.', 'Segmentin eşlendiği sanal adres.')],
        ['vs', 8, 'len', 'vmsize', hx],
        ['fo', 8, 'len', 'fileoff', hx, t('File offset of the segment data.', 'Segment verisinin dosya ofseti.')],
        ['fs', 8, 'len', 'filesize', by],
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
        const x = s._end + k * 80;
        if (x + 80 > end) break;
        const sect = cstr(x, 16);
        B.group(t('Section header · ', 'Bölüm başlığı · ') + cstr(x + 16, 16) + ',' + sect);
        B.add(x, 16, 'str', 'sectname', sect);
        B.add(x + 16, 16, 'str', 'segname', cstr(x + 16, 16));
        const v0 = seq(r, B, x + 32, [
          ['addr', 8, 'len', 'addr', hx, t('Virtual address of the section.', 'Bölümün sanal adresi.')],
          ['size', 8, 'len', 'size', by],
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
          ['r3', 4, 'hdr', 'reserved3'],
        ]) };
        const type = Number(v.f) & 255;
        const off = Number(v.off);
        headers.push([sect, x]);
        if (!ZEROFILL.has(type) && off && off < L && Number(v.size)) sections.push({ seg: cstr(x + 16, 16), name: sect, o: off, n: Math.min(Number(v.size), L - off), type, code: (Number(v.f) & 0x80000000) !== 0 });
        if (Number(v.nrel) && Number(v.rel)) relocs.push([cstr(x + 16, 16) + ',' + sect, Number(v.rel), Number(v.nrel)]);
      }
    } else if (cmd === 0x2 && fits(16)) {
      const v = seq(r, B, q, [
        ['so', 4, 'len', 'symoff', hx, t('File offset of the nlist_64 symbol table.', 'nlist_64 sembol tablosunun dosya ofseti.')],
        ['ns', 4, 'len', 'nsyms'],
        ['st', 4, 'len', 'stroff', hx, t('File offset of the symbol string table.', 'Sembol string tablosunun dosya ofseti.')],
        ['ss', 4, 'len', 'strsize', by],
      ]);
      symtab = [Number(v.so), Number(v.ns), Number(v.st), Number(v.ss)];
      need = Math.max(need, Number(v.so) + Number(v.ns) * 16, Number(v.st) + Number(v.ss));
    } else if (cmd === 0xb && fits(72)) {
      const names = ['ilocalsym', 'nlocalsym', 'iextdefsym', 'nextdefsym', 'iundefsym', 'nundefsym', 'tocoff', 'ntoc', 'modtaboff', 'nmodtab', 'extrefsymoff', 'nextrefsyms', 'indirectsymoff', 'nindirectsyms', 'extreloff', 'nextrel', 'locreloff', 'nlocrel'];
      const v = seq(r, B, q, names.map((n): Spec[number] => [n, 4, 'len', n, n.includes('off') ? hx : undefined, n === 'indirectsymoff' ? t('File offset of the indirect symbol table used by stubs and GOT entries.', 'Stub’ların ve GOT kayıtlarının kullandığı dolaylı sembol tablosunun dosya ofseti.') : undefined]));
      if (Number(v.nindirectsyms)) indirect = [Number(v.indirectsymoff), Number(v.nindirectsyms)];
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
    } else if (cmd === 0x2c && fits(16)) {
      seq(r, B, q, [
        ['o', 4, 'len', 'cryptoff', hx, t('Start of the encrypted range.', 'Şifreli aralığın başlangıcı.')],
        ['n', 4, 'len', 'cryptsize', by],
        ['id', 4, 'hdr', 'cryptid', (x) => x + (Number(x) ? t(' · encrypted', ' · şifreli') : t(' · not encrypted', ' · şifresiz'))],
        ['pad', 4, 'dat', 'pad'],
      ]);
    }
    // shortcut: LC_NOTE, LC_LINKER_OPTION, LC_THREAD and other rare commands keep their body as one field, upgrade when a sample needs them
    if (q < end && spans.length === before) B.add(q, end - q, 'dat', t('Command data', 'Komut verisi'), by(end - q));
    p += size;
  }

  const swift = headers.find(([n]) => n.startsWith('__swift5_'));
  if (swift) B.trait({ kind: 'language', name: 'Swift', o: swift[1], n: 80, why: t(`Section ${swift[0]}: the Swift compiler puts its runtime metadata (types, protocols, entry point) in __swift5_* sections.`, `${swift[0]} bölümü: Swift derleyicisi çalışma zamanı üst verisini (türler, protokoller, giriş noktası) __swift5_* bölümlerine koyar.`) });
  // __objc_imageinfo alone is written by Swift too; classes, selectors or method lists are Objective-C metadata
  const objc = headers.find(([n]) => /^__objc_(classlist|catlist|protolist|selrefs|methname|classname)$/.test(n));
  if (objc) B.trait({ kind: 'language', name: 'Objective-C', o: objc[1], n: 80, why: t(`Section ${objc[0]} holds Objective-C runtime metadata (classes, selectors, method names). Swift code that subclasses Objective-C classes produces it too.`, `${objc[0]} bölümü Objective-C çalışma zamanı üst verisi taşır (sınıflar, seçiciler, metot adları). Objective-C sınıflarından türeyen Swift kodu da bunu üretir.`) });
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
    B.add(s.o, s.n, str ? 'str' : 'dat', s.name, str ? r.str(s.o, Math.min(s.n, 200)).split('\0').filter(Boolean).join(' · ') : by(s.n), SEC[s.name] ?? (SECT_TYPE[s.type] ?? '?') + t(' section.', ' türünde bölüm.'));
  }

  for (const [name, o, n] of relocs) {
    B.group(t('Relocations · ', 'Yeniden konumlamalar · ') + name);
    B.add(o, n * 8, 'dat', t('Relocation entries', 'Yeniden konumlama kayıtları'), n + ' × 8 byte', t('relocation_info records: address, symbol or section number, and type, applied by the static linker.', 'relocation_info kayıtları: adres, sembol ya da bölüm numarası ve tür; statik bağlayıcı uygular.'));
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
      for (let k = 0; k < shown && so + k * 16 + 16 <= L; k++) {
        const x = so + k * 16;
        const strx = r.u32(x);
        const type = b[x + 4]!;
        const nm = st + strx < L && strx < ss ? cstr(st + strx) : '?';
        const kind = type & 0xe0 ? 'STAB' : ({ 0: 'UNDF', 2: 'ABS', 0xe: 'SECT', 0xc: 'PBUD', 0xa: 'INDR' } as Record<number, string>)[type & 0xe] ?? '?';
        B.add(x, 16, 'hdr', 'nlist_64', `${nm} · ${kind}${type & 1 ? ' · EXT' : ''} · ${hx(r.big(x + 8))}`, t('Symbol: string index, type, section number, description, value (address).', 'Sembol: string indeksi, tür, bölüm numarası, açıklama, değer (adres).'));
      }
      if (ns > shown) B.add(so + shown * 16, (ns - shown) * 16, 'hdr', t('More symbols', 'Diğer semboller'), ns - shown + ' × nlist_64');
    }
  }
  if (indirect) {
    B.group(t('Indirect symbol table', 'Dolaylı sembol tablosu'));
    B.add(indirect[0], indirect[1] * 4, 'dat', t('Indirect symbols', 'Dolaylı semboller'), indirect[1] + ' × 4 byte', t('Symbol indexes for each stub and lazy or non-lazy pointer.', 'Her stub ve tembel ya da tembel olmayan işaretçi için sembol indeksleri.'));
  }

  if (need > L) B.short(L);
  fill(b, B, spans, segments);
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
