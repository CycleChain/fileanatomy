import { by, hx, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Bit, Builder } from '../core/model';
import { authenticode, debugDir, dotnet, entropy, imphash, ordName, packers, richEntry } from './pe-traits';
import type { Sec } from './pe-traits';

export const MACHINE: Record<number, string> = { 0: 'unknown', 0x14c: 'i386', 0x1c0: 'ARM', 0x1c4: 'ARMv7 Thumb-2', 0x200: 'IA-64', 0x5064: 'RISC-V 64', 0x6264: 'LoongArch64', 0x8664: 'x64 (AMD64)', 0xaa64: 'ARM64', 0xa641: 'ARM64EC', 0xebc: 'EFI byte code', 0x1c2: 'ARM Thumb', 0xa64e: 'ARM64X', 0x5032: 'RISC-V 32', 0x6232: 'LoongArch32', 0x166: 'MIPS R4000', 0x266: 'MIPS16', 0x366: 'MIPS with FPU', 0x466: 'MIPS16 with FPU', 0x184: 'Alpha', 0x1f0: 'PowerPC', 0x1f1: 'PowerPC with FPU', 0x1a2: 'SH3', 0x1a6: 'SH4', 0x1a8: 'SH5',
  // .NET ReadyToRun images for other systems: the machine XORed with the system's number, 0x4644 for macOS, 0x7B79 for Linux
  0xc020: 'x64 (.NET, macOS)', 0xec20: 'ARM64 (.NET, macOS)', 0xfd1d: 'x64 (.NET, Linux)', 0xd11d: 'ARM64 (.NET, Linux)' };
const SUBSYSTEM: Record<number, string> = { 0: 'UNKNOWN', 1: 'NATIVE', 2: 'WINDOWS_GUI', 3: 'WINDOWS_CUI', 5: 'OS2_CUI', 7: 'POSIX_CUI', 8: 'NATIVE_WINDOWS', 9: 'WINDOWS_CE_GUI', 10: 'EFI_APPLICATION', 11: 'EFI_BOOT_SERVICE_DRIVER', 12: 'EFI_RUNTIME_DRIVER', 13: 'EFI_ROM', 14: 'XBOX', 16: 'WINDOWS_BOOT_APPLICATION' };
export const FILE_FLAGS: [number, string][] = [[1, 'RELOCS_STRIPPED'], [2, 'EXECUTABLE_IMAGE'], [4, 'LINE_NUMS_STRIPPED'], [8, 'LOCAL_SYMS_STRIPPED'], [0x10, 'AGGRESSIVE_WS_TRIM'], [0x20, 'LARGE_ADDRESS_AWARE'], [0x80, 'BYTES_REVERSED_LO'], [0x100, '32BIT_MACHINE'], [0x200, 'DEBUG_STRIPPED'], [0x400, 'REMOVABLE_RUN_FROM_SWAP'], [0x800, 'NET_RUN_FROM_SWAP'], [0x1000, 'SYSTEM'], [0x2000, 'DLL'], [0x4000, 'UP_SYSTEM_ONLY'], [0x8000, 'BYTES_REVERSED_HI']];
const DLL_FLAGS: [number, string][] = [[0x20, 'HIGH_ENTROPY_VA'], [0x40, 'DYNAMIC_BASE'], [0x80, 'FORCE_INTEGRITY'], [0x100, 'NX_COMPAT'], [0x200, 'NO_ISOLATION'], [0x400, 'NO_SEH'], [0x800, 'NO_BIND'], [0x1000, 'APPCONTAINER'], [0x2000, 'WDM_DRIVER'], [0x4000, 'GUARD_CF'], [0x8000, 'TERMINAL_SERVER_AWARE']];
export const SEC_FLAGS: [number, string][] = [[8, 'TYPE_NO_PAD'], [0x20, 'CODE'], [0x40, 'INITIALIZED_DATA'], [0x80, 'UNINITIALIZED_DATA'], [0x200, 'LNK_INFO'], [0x800, 'LNK_REMOVE'], [0x1000, 'LNK_COMDAT'], [0x8000, 'GPREL'], [0x1000000, 'LNK_NRELOC_OVFL'], [0x2000000, 'DISCARDABLE'], [0x4000000, 'NOT_CACHED'], [0x8000000, 'NOT_PAGED'], [0x10000000, 'SHARED'], [0x20000000, 'EXECUTE'], [0x40000000, 'READ'], [0x80000000, 'WRITE']];
const dirNames = (t: T) => [
  t('Export table', 'Dışa aktarım tablosu'),
  t('Import table', 'İçe aktarım tablosu'),
  t('Resource table', 'Kaynak tablosu'),
  t('Exception table', 'İstisna tablosu'),
  t('Certificate table', 'Sertifika tablosu'),
  t('Base relocation table', 'Taban yeniden konumlama tablosu'),
  t('Debug directory', 'Hata ayıklama dizini'),
  t('Architecture', 'Mimari'),
  t('Global pointer', 'Global işaretçi'),
  t('TLS table', 'TLS tablosu'),
  t('Load config table', 'Yükleme yapılandırma tablosu'),
  t('Bound import', 'Bağlı içe aktarım'),
  t('Import address table (IAT)', 'İçe aktarım adres tablosu (IAT)'),
  t('Delay import descriptor', 'Gecikmeli içe aktarım tanımlayıcısı'),
  t('CLR runtime header', 'CLR çalışma zamanı başlığı'),
  t('Reserved', 'Ayrılmış'),
];
const sectionDesc = (t: T): Record<string, string> => ({
  '.text': t('Machine code.', 'Makine kodu.'),
  '.rdata': t('Read-only data: constants, strings, import and debug tables.', 'Salt okunur veri: sabitler, string’ler, içe aktarım ve hata ayıklama tabloları.'),
  '.data': t('Initialised global variables.', 'İlk değeri olan global değişkenler.'),
  '.pdata': t('Exception handling (unwind) table.', 'İstisna işleme (unwind) tablosu.'),
  '.rsrc': t('Resources: icons, version info, manifests.', 'Kaynaklar: simgeler, sürüm bilgisi, manifest’ler.'),
  '.reloc': t('Base relocations applied when the image cannot load at its preferred address.', 'Görüntü tercih ettiği adrese yüklenemediğinde uygulanan taban yeniden konumlamaları.'),
  '.idata': t('Import tables.', 'İçe aktarım tabloları.'),
  '.edata': t('Export tables.', 'Dışa aktarım tabloları.'),
  '.tls': t('Thread-local storage template.', 'İş parçacığına özel depolama şablonu.'),
});

export const flags = (table: [number, string][]) => (x: Int) => {
  const f = Number(x);
  const on = table.filter(([m]) => f & m).map(([, n]) => n);
  return hx(f) + (on.length ? ' · ' + on.join(' | ') : '');
};
/** Named bits from [mask, name, English, Turkish] rows; the bit index is the mask's position. */
const bitsOf = (t: T, rows: [number, string, string, string][]): Bit[] => rows.map(([m, name, en, tr]) => ({ at: 31 - Math.clz32(m), name, desc: t(en, tr) }));
export const fileBits = (t: T) =>
  bitsOf(t, [
    [1, 'RELOCS_STRIPPED', 'No base relocations: the image must load at its preferred address.', 'Taban yeniden konumlama yok: görüntü tercih ettiği adrese yüklenmeli.'],
    [2, 'EXECUTABLE_IMAGE', 'The image is valid and can be run.', 'Görüntü geçerli ve çalıştırılabilir.'],
    [4, 'LINE_NUMS_STRIPPED', 'COFF line numbers removed (deprecated).', 'COFF satır numaraları çıkarılmış (kullanımdan kalktı).'],
    [8, 'LOCAL_SYMS_STRIPPED', 'COFF local symbols removed (deprecated).', 'COFF yerel sembolleri çıkarılmış (kullanımdan kalktı).'],
    [0x10, 'AGGRESSIVE_WS_TRIM', 'Obsolete working-set trimming hint.', 'Eskimiş çalışma kümesi kırpma ipucu.'],
    [0x20, 'LARGE_ADDRESS_AWARE', 'Can handle addresses above 2 GB.', '2 GB üstündeki adresleri kullanabilir.'],
    [0x80, 'BYTES_REVERSED_LO', 'Little-endian byte order reversed (deprecated).', 'Little-endian byte sırası ters (kullanımdan kalktı).'],
    [0x100, '32BIT_MACHINE', 'Machine based on a 32-bit word architecture.', '32 bitlik kelime mimarisine dayalı makine.'],
    [0x200, 'DEBUG_STRIPPED', 'Debug information removed from the image.', 'Hata ayıklama bilgisi görüntüden çıkarılmış.'],
    [0x400, 'REMOVABLE_RUN_FROM_SWAP', 'On removable media, copy to swap and run from there.', 'Çıkarılabilir ortamdaysa takas alanına kopyalanıp oradan çalıştırılır.'],
    [0x800, 'NET_RUN_FROM_SWAP', 'On network media, copy to swap and run from there.', 'Ağ ortamındaysa takas alanına kopyalanıp oradan çalıştırılır.'],
    [0x1000, 'SYSTEM', 'A system file, not a user program.', 'Kullanıcı programı değil, sistem dosyası.'],
    [0x2000, 'DLL', 'A dynamic-link library, not a program.', 'Program değil, dinamik bağlantı kitaplığı.'],
    [0x4000, 'UP_SYSTEM_ONLY', 'Run only on a uniprocessor machine.', 'Yalnızca tek işlemcili makinede çalıştırılır.'],
    [0x8000, 'BYTES_REVERSED_HI', 'Big-endian byte order reversed (deprecated).', 'Big-endian byte sırası ters (kullanımdan kalktı).'],
  ]);
const dllBits = (t: T) =>
  bitsOf(t, [
    [0x20, 'HIGH_ENTROPY_VA', '64-bit ASLR with a high-entropy address space.', 'Yüksek entropili adres alanıyla 64 bit ASLR.'],
    [0x40, 'DYNAMIC_BASE', 'Can be relocated at load time (ASLR).', 'Yükleme anında yeniden konumlanabilir (ASLR).'],
    [0x80, 'FORCE_INTEGRITY', 'Code integrity checks are enforced.', 'Kod bütünlüğü denetimleri zorunlu.'],
    [0x100, 'NX_COMPAT', 'Compatible with DEP (no-execute data pages).', 'DEP ile uyumlu (çalıştırılamaz veri sayfaları).'],
    [0x200, 'NO_ISOLATION', 'Isolation aware, but do not isolate the image.', 'Yalıtım farkında, ama görüntü yalıtılmaz.'],
    [0x400, 'NO_SEH', 'Uses no structured exception handling.', 'Yapılandırılmış istisna işleme kullanmaz.'],
    [0x800, 'NO_BIND', 'Do not bind the image.', 'Görüntü önceden bağlanmaz.'],
    [0x1000, 'APPCONTAINER', 'Must run inside an AppContainer.', 'Bir AppContainer içinde çalışmalı.'],
    [0x2000, 'WDM_DRIVER', 'A WDM driver.', 'Bir WDM sürücüsü.'],
    [0x4000, 'GUARD_CF', 'Supports Control Flow Guard.', 'Control Flow Guard destekler.'],
    [0x8000, 'TERMINAL_SERVER_AWARE', 'Terminal Server aware.', 'Terminal Server farkında.'],
  ]);
export const secBits = (t: T): Bit[] => [
  ...bitsOf(t, [
    [8, 'TYPE_NO_PAD', 'Do not pad the section to the next boundary (objects only, obsolete).', 'Bölüm sonraki sınıra doldurulmaz (yalnızca nesneler, eskimiş).'],
    [0x20, 'CNT_CODE', 'Contains executable code.', 'Çalıştırılabilir kod içerir.'],
    [0x40, 'CNT_INITIALIZED_DATA', 'Contains initialised data.', 'İlk değeri olan veri içerir.'],
    [0x80, 'CNT_UNINITIALIZED_DATA', 'Contains uninitialised data (.bss).', 'İlk değeri olmayan veri içerir (.bss).'],
    [0x200, 'LNK_INFO', 'Comments or other linker information (objects only).', 'Yorum ya da başka bağlayıcı bilgisi (yalnızca nesneler).'],
    [0x800, 'LNK_REMOVE', 'Left out of the image (objects only).', 'Görüntüye alınmaz (yalnızca nesneler).'],
    [0x1000, 'LNK_COMDAT', 'COMDAT data (objects only).', 'COMDAT verisi (yalnızca nesneler).'],
    [0x8000, 'GPREL', 'Data referenced through the global pointer.', 'Global işaretçi üzerinden erişilen veri.'],
  ]),
  { at: 20, w: 4, name: 'ALIGN', desc: t('Alignment of the section data in object files: 2^(n−1) bytes; 0 in images.', 'Nesne dosyalarında bölüm verisinin hizalaması: 2^(n−1) byte; görüntülerde 0.'), vals: { 0: '—', 1: '1', 2: '2', 3: '4', 4: '8', 5: '16', 6: '32', 7: '64', 8: '128', 9: '256', 10: '512', 11: '1024', 12: '2048', 13: '4096', 14: '8192' } },
  ...bitsOf(t, [
    [0x1000000, 'LNK_NRELOC_OVFL', 'More relocations than fit in NumberOfRelocations.', 'NumberOfRelocations alanına sığmayandan fazla yeniden konumlama.'],
    [0x2000000, 'MEM_DISCARDABLE', 'Can be discarded once loaded.', 'Yüklendikten sonra atılabilir.'],
    [0x4000000, 'MEM_NOT_CACHED', 'Cannot be cached.', 'Önbelleğe alınamaz.'],
    [0x8000000, 'MEM_NOT_PAGED', 'Cannot be paged out.', 'Sayfa dışına alınamaz.'],
    [0x10000000, 'MEM_SHARED', 'Shared between processes in memory.', 'Bellekte süreçler arasında paylaşılır.'],
    [0x20000000, 'MEM_EXECUTE', 'Can be executed.', 'Çalıştırılabilir.'],
    [0x40000000, 'MEM_READ', 'Can be read.', 'Okunabilir.'],
    [0x80000000, 'MEM_WRITE', 'Can be written.', 'Yazılabilir.'],
  ]),
];
export const named = (table: Record<number, string>) => (x: Int) => hx(x) + ' · ' + (table[Number(x)] ?? '?');
const ver = (x: Int) => String(x);

const MAX_RICH_SCAN = 4096;
const MAX_RICH_ENTRIES = 128;
const MAX_SECTIONS = 96;
const MAX_IMPORT_DLLS = 256;
const MAX_THUNKS = 20_000;
const MAX_CERTS = 16;
const MAX_HOLES = 4096;
const MAX_NAME = 256;
// pefile's MAX_IMPORT_NAME_LENGTH: imphash must read import names as far as pefile does
const MAX_IMPORT_NAME = 512;

const rol = (x: number, n: number) => (n ? (x << n) | (x >>> (32 - n)) : x) >>> 0;

/** Rich header key: the DanS offset, plus each DOS byte (e_lfanew excluded) rotated by its offset, plus each entry's id rotated by its count. */
function richChecksum(b: Uint8Array, dans: number, ids: [number, number][]) {
  let s = dans;
  for (let i = 0; i < dans; i++) if (i < 0x3c || i > 0x3f) s = (s + rol(b[i]!, i & 31)) >>> 0;
  for (const [id, n] of ids) s = (s + rol(id, n & 31)) >>> 0;
  return s;
}

// shortcut: assumes the CheckSum field is 2-byte aligned (e_lfanew even), upgrade if odd e_lfanew files show up
/** PE checksum: 16-bit sum with end-around carry over the file (CheckSum field as zero), plus the file length. */
function peChecksum(b: Uint8Array, field: number) {
  let s = 0;
  const n = b.length & ~1;
  for (let i = 0; i < n; i += 2) {
    if (i === field || i === field + 2) continue;
    s += b[i]! | (b[i + 1]! << 8);
    s = (s & 0xffff) + (s >>> 16);
  }
  if (b.length & 1) {
    s += b[b.length - 1]!;
    s = (s & 0xffff) + (s >>> 16);
  }
  return ((s & 0xffff) + (s >>> 16) + b.length) >>> 0;
}

/** Import descriptors the read-order tour describes; the rest are read the same way. */
const TOUR_DLLS = 3;

export function pe(b: Uint8Array, B0: Builder) {
  const { t } = B0;
  const r = reader(b, true);
  const L = b.length;
  // every field goes through here so the holes left at the end can be labelled
  const spans: [number, number][] = [];
  const B: Builder = {
    t,
    group: (n) => B0.group(n),
    bad: (how) => B0.bad(how),
    bits: (spec, le) => B0.bits(spec, le),
    short: (o, soft) => B0.short(o, soft),
    partial: (say) => B0.partial(say),
    trait: (x) => B0.trait(x),
    trailing: () => B0.trailing(),
    step: (o, n, say) => B0.step(o, n, say),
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

  B.group(t('DOS header', 'DOS başlığı'));
  B.add(0, 2, 'sig', 'e_magic', 'MZ', t('“MZ”, the initials of Mark Zbikowski. Marks an MS-DOS executable, which every PE file also is.', '“MZ”, Mark Zbikowski’nin baş harfleri. MS-DOS çalıştırılabilirini işaret eder; her PE dosyası aynı zamanda budur.'));
  const d = seq(r, B, 2, [
    ['cblp', 2, 'len', 'e_cblp', by, t('Bytes used on the last 512-byte page.', 'Son 512 byte’lık sayfada kullanılan byte sayısı.')],
    ['cp', 2, 'len', 'e_cp', (x) => x + t(' pages', ' sayfa'), t('Size of the DOS program in 512-byte pages.', 'DOS programının 512 byte’lık sayfa cinsinden boyutu.')],
    ['crlc', 2, 'len', 'e_crlc', undefined, t('Number of DOS relocation entries.', 'DOS yeniden konumlama kaydı sayısı.')],
    ['cparhdr', 2, 'len', 'e_cparhdr', (x) => x + t(' paragraphs', ' paragraf'), t('Header size in 16-byte paragraphs.', 'Başlık boyutu, 16 byte’lık paragraf cinsinden.')],
    ['minalloc', 2, 'hdr', 'e_minalloc', hx, t('Minimum extra paragraphs the program needs.', 'Programın ihtiyaç duyduğu en az ek paragraf.')],
    ['maxalloc', 2, 'hdr', 'e_maxalloc', hx],
    ['ss', 2, 'hdr', 'e_ss', hx, t('Initial stack segment.', 'Başlangıç yığın segmenti.')],
    ['sp', 2, 'hdr', 'e_sp', hx, t('Initial stack pointer.', 'Başlangıç yığın işaretçisi.')],
    ['csum', 2, 'chk', 'e_csum', hx, t('DOS checksum; almost always 0 and not checked.', 'DOS sağlaması; neredeyse her zaman 0’dır ve denetlenmez.')],
    ['ip', 2, 'hdr', 'e_ip', hx, t('Initial instruction pointer.', 'Başlangıç komut işaretçisi.')],
    ['cs', 2, 'hdr', 'e_cs', hx, t('Initial code segment.', 'Başlangıç kod segmenti.')],
    ['lfarlc', 2, 'len', 'e_lfarlc', hx, t('File offset of the DOS relocation table.', 'DOS yeniden konumlama tablosunun dosya ofseti.')],
    ['ovno', 2, 'hdr', 'e_ovno', undefined, t('Overlay number.', 'Bindirme (overlay) numarası.')],
  ]);
  B.add(28, 8, 'dat', 'e_res', '8 byte', t('Reserved.', 'Ayrılmış.'));
  seq(r, B, 36, [
    ['oemid', 2, 'hdr', 'e_oemid'],
    ['oeminfo', 2, 'hdr', 'e_oeminfo'],
  ]);
  B.add(40, 20, 'dat', 'e_res2', '20 byte', t('Reserved.', 'Ayrılmış.'));
  const lfanew = L >= 64 ? r.u32(60) : 0;
  B.add(60, 4, 'len', 'e_lfanew', hx(lfanew), t('File offset of the PE signature. Apart from the MZ signature, the only DOS header field that matters to Windows.', 'PE imzasının dosya ofseti. MZ imzası dışında Windows için önemli olan tek DOS başlığı alanı.'));

  const isPE = lfanew >= 64 && lfanew + 24 <= L && r.u32(lfanew) === 0x4550;
  // e_lfarlc below 0x40 means the short DOS header, where offset 0x3C holds something else
  const other = !isPE && lfanew >= 64 && lfanew + 2 <= L && Number(d.lfarlc) >= 0x40 ? ['NE', 'LE', 'LX'].find((s) => r.str(lfanew, 2) === s) : undefined;
  B.step(0, 2, t('Check MZ (4D 5A) at offset 0: every PE file is also an MS-DOS executable.', '0. ofsetteki MZ’yi (4D 5A) denetle: her PE dosyası aynı zamanda bir MS-DOS çalıştırılabilir dosyasıdır.'));
  B.step(60, 4, isPE || other
    ? t(`Skip the rest of the DOS header and read e_lfanew at offset 0x3C: ${hx(lfanew)}. The DOS header fields in between do not matter to Windows, and the DOS stub is there for DOS.`, `DOS başlığının kalanını atla ve 0x3C ofsetindeki e_lfanew’i oku: ${hx(lfanew)}. Aradaki DOS başlığı alanlarının Windows için önemi yoktur, DOS saplaması da DOS içindir.`)
    : t(`Read e_lfanew at offset 0x3C: ${hx(lfanew)} does not lead to a PE signature, so this is a plain MS-DOS program and the walk ends here.`, `0x3C ofsetindeki e_lfanew’i oku: ${hx(lfanew)} bir PE imzasına çıkmıyor; bu düz bir MS-DOS programı, okuma burada biter.`));
  if (isPE) B.step(lfanew, 4, t(`Jump to ${hx(lfanew)} and check the signature PE\\0\\0 (50 45 00 00).`, `${hx(lfanew)} konumuna atla ve PE\\0\\0 (50 45 00 00) imzasını denetle.`));
  if (!isPE) {
    // plain MS-DOS executable: relocation table, then the load module
    const hdr = Number(d.cparhdr ?? 0) * 16;
    const pages = Number(d.cp ?? 0);
    const last = Number(d.cblp ?? 0);
    const image = Math.min(other ? lfanew : L, pages ? (pages - 1) * 512 + (last || 512) : L);
    const rel = Number(d.lfarlc ?? 0);
    const nrel = Number(d.crlc ?? 0);
    if (rel >= 64 && nrel) {
      B.group(t('DOS relocation table', 'DOS yeniden konumlama tablosu'));
      B.add(rel, nrel * 4, 'dat', t('Relocations', 'Yeniden konumlamalar'), nrel + t(' entries', ' kayıt'), t('Segment:offset pairs patched with the load segment.', 'Yükleme segmentiyle düzeltilen segment:ofset çiftleri.'));
    }
    if (hdr >= 64 && hdr < image) {
      B.group(t('DOS program', 'DOS programı'));
      B.add(hdr, image - hdr, 'dat', t('Load module', 'Yükleme modülü'), by(image - hdr), t('16-bit real-mode code and data.', '16-bit gerçek mod kodu ve verisi.'));
    }
    if (other) {
      const what = other === 'NE' ? t('a 16-bit Windows or OS/2 program, library or font (New Executable)', '16 bitlik bir Windows ya da OS/2 programı, kitaplığı ya da yazı tipi (New Executable)') : t('an OS/2 program or an old Windows driver (Linear Executable)', 'bir OS/2 programı ya da eski bir Windows sürücüsü (Linear Executable)');
      B.step(lfanew, 2, t(`Jump to ${hx(lfanew)}: the signature is ${other}, not PE, so this is ${what}. This page does not read that format further, and the walk ends here.`, `${hx(lfanew)} konumuna atla: imza PE değil ${other}; yani bu ${what}. Bu sayfa o biçimi daha fazla okumaz; okuma burada biter.`));
      B.group(t(`${other} executable`, `${other} çalıştırılabiliri`));
      B.add(lfanew, 2, 'sig', t('Signature', 'İmza'), other, t(`“${other}” marks ${what}.`, `“${other}” imzası: ${what}.`));
      // all three headers are at least 64 bytes
      if (lfanew + 64 > L) B.short(L);
      B.add(lfanew + 2, L - lfanew - 2, 'dat', t(`${other} data`, `${other} verisi`), by(L - lfanew - 2), t('Headers, tables and contents of the older executable format; not mapped further.', 'Eski çalıştırılabilir biçimin başlıkları, tabloları ve içeriği; daha fazla eşlenmez.'));
    }
    fill(b, B, spans, []);
    return;
  }

  // Rich header: undocumented Microsoft linker block hidden in the stub, XOR-masked with a key
  let stubEnd = lfanew;
  let rich = -1;
  for (let p = Math.max(64, lfanew - MAX_RICH_SCAN) & ~3; p + 8 <= lfanew; p += 4) {
    if (r.u32(p) === 0x68636952) {
      rich = p;
      break;
    }
  }
  if (rich >= 0) {
    const key = r.u32(rich + 4);
    let dans = -1;
    for (let p = rich - 16; p >= 64 && rich - p <= MAX_RICH_ENTRIES * 8 + 16; p -= 4) {
      if ((r.u32(p) ^ key) >>> 0 === 0x536e6144) {
        dans = p;
        break;
      }
    }
    if (dans >= 0) {
      stubEnd = dans;
      B.group(t('Rich header', 'Rich başlığı'));
      B.add(dans, 16, 'sig', 'DanS', t('“DanS” + 3 padding words, XOR key ', '“DanS” + 3 dolgu sözcüğü, XOR anahtarı ') + hx(key), t('Start marker of the Rich header, masked with the key that follows “Rich”.', 'Rich başlığının başlangıç işareti; “Rich”ten sonraki anahtarla maskelenmiştir.'));
      const ids: [number, number][] = [];
      for (let p = dans + 16; p + 8 <= rich; p += 8) ids.push([(r.u32(p) ^ key) >>> 0, (r.u32(p + 4) ^ key) >>> 0]);
      const good = richChecksum(b, dans, ids) === key;
      ids.forEach(([id, count], i) => {
        const p = dans + 16 + i * 8;
        B.add(p, 4, 'hdr', t('Tool entry · @comp.id', 'Araç kaydı · @comp.id'), richEntry(B, p, id, count, good), t('Product id (high 16 bits) and build number (low 16 bits) of a compiler, assembler or linker, XOR-masked with the key. Microsoft does not document the ids; their meanings come from public write-ups.', 'Bir derleyici, çevirici ya da bağlayıcının ürün kimliği (üst 16 bit) ve derleme numarası (alt 16 bit); anahtarla XOR maskelenmiştir. Microsoft kimlikleri belgelemez; anlamları kamuya açık incelemelerden gelir.'));
        B.add(p + 4, 4, 'len', t('Tool entry · count', 'Araç kaydı · sayı'), '×' + count, t('How many object files this tool version produced, XOR-masked with the key.', 'Bu araç sürümünün kaç nesne dosyası ürettiği; anahtarla XOR maskelenmiştir.'));
      });
      B.add(rich, 4, 'sig', t('“Rich” marker', '“Rich” işareti'), 'Rich', t('End marker of the Rich header, stored in clear text.', 'Rich başlığının bitiş işareti; açık metin olarak saklanır.'));
      const ok = good ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR');
      B.add(rich + 4, 4, 'chk', t('XOR key', 'XOR anahtarı'), hx(key) + ok, t('Checksum over the DOS header and the entries, also used as the XOR mask.', 'DOS başlığı ve kayıtlar üzerinden hesaplanan sağlama; aynı zamanda XOR maskesi olarak kullanılır.'));
      // no loader reads the Rich header
      if (!good) B.bad('warn');
    }
  }
  B.group(t('DOS stub', 'DOS saplaması'));
  if (stubEnd > 64) {
    // the stub's message is the first run of printable text, ended by '$' for DOS function 09h
    const msg = (r.str(64, Math.min(stubEnd - 64, MAX_NAME)).match(/[\x20-\x23\x25-\x7e]{8,}/)?.[0] ?? '').replace(/^[^A-Za-z]+/, '');
    B.add(64, stubEnd - 64, 'dat', t('DOS stub program', 'DOS saplama programı'), msg || by(stubEnd - 64), t('Tiny real-mode program that prints a message when the file is run under MS-DOS.', 'Dosya MS-DOS altında çalıştırıldığında bir mesaj yazdıran küçük gerçek mod programı.'));
  }

  B.group(t('PE signature', 'PE imzası'));
  B.add(lfanew, 4, 'sig', t('Signature', 'İmza'), 'PE\\0\\0', t('“PE” followed by two zero bytes. The COFF file header follows.', '“PE” ardından iki sıfır byte. Ardından COFF dosya başlığı gelir.'));

  B.group(t('COFF file header', 'COFF dosya başlığı'));
  const c = seq(r, B, lfanew + 4, [
    ['machine', 2, 'hdr', 'Machine', named(MACHINE), t('Target CPU of the image.', 'Görüntünün hedef işlemcisi.')],
    ['nsec', 2, 'len', 'NumberOfSections', undefined, t('Entries in the section table.', 'Bölüm tablosundaki kayıt sayısı.')],
    ['time', 4, 'hdr', 'TimeDateStamp', (x) => (Number(x) ? new Date(Number(x) * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '0'), t('Link time as Unix seconds; reproducible builds store a hash instead.', 'Bağlama zamanı (Unix saniyesi); yeniden üretilebilir derlemeler yerine bir özet saklar.')],
    ['symptr', 4, 'len', 'PointerToSymbolTable', hx, t('File offset of the COFF symbol table; 0 in images.', 'COFF sembol tablosunun dosya ofseti; görüntülerde 0’dır.')],
    ['nsym', 4, 'len', 'NumberOfSymbols'],
    ['optsz', 2, 'len', 'SizeOfOptionalHeader', by, t('Size of the optional header that follows.', 'Ardından gelen isteğe bağlı başlığın boyutu.')],
    ['chars', 2, 'hdr', 'Characteristics', flags(FILE_FLAGS), t('Image attributes such as executable, DLL, large address aware.', 'Çalıştırılabilir, DLL, büyük adres farkında gibi görüntü özellikleri.')],
  ]);
  if ('chars' in c) B.bits(fileBits(t));
  const optStart = lfanew + 24;
  const optSize = Number(c.optsz ?? 0);
  if (isPE) B.step(lfanew + 4, 20, t(
    `Read the 20-byte COFF header: machine ${named(MACHINE)(c.machine ?? 0)}, ${c.nsec ?? 0} sections and an optional header of ${size(t, optSize)}.`,
    `20 byte’lık COFF başlığını oku: makine ${named(MACHINE)(c.machine ?? 0)}, ${c.nsec ?? 0} bölüm ve ${size(t, optSize)} isteğe bağlı başlık.`,
  ));
  let entry = 0;
  const optEnd = Math.min(L, optStart + optSize);
  const ends = [optEnd];

  let A = 4;
  const dirs: [number, number][] = [];
  let dirAt = 0;
  if (optSize >= 2 && optStart + 2 <= L) {
    // reads stop at SizeOfOptionalHeader so a short header cannot swallow the section table
    const ro = reader(b.subarray(0, optEnd), true);
    const magic = r.u16(optStart);
    A = magic === 0x20b ? 8 : 4;
    B.group(t('Optional header', 'İsteğe bağlı başlık'));
    const std = seq(ro, B, optStart, [
      ['magic', 2, 'sig', 'Magic', (x) => hx(x) + (x === 0x20b ? ' · PE32+' : x === 0x10b ? ' · PE32' : x === 0x107 ? ' · ROM' : ' · ?'), t('PE32 (32-bit) or PE32+ (64-bit); sets the width of later fields.', 'PE32 (32-bit) ya da PE32+ (64-bit); sonraki alanların genişliğini belirler.')],
      ['lmaj', 1, 'hdr', 'MajorLinkerVersion', ver],
      ['lmin', 1, 'hdr', 'MinorLinkerVersion', ver],
      ['code', 4, 'len', 'SizeOfCode', by, t('Total size of all code sections.', 'Tüm kod bölümlerinin toplam boyutu.')],
      ['idata', 4, 'len', 'SizeOfInitializedData', by],
      ['udata', 4, 'len', 'SizeOfUninitializedData', by],
      ['entry', 4, 'len', 'AddressOfEntryPoint', hx, t('RVA where execution starts.', 'Çalışmanın başladığı RVA.')],
      ['boc', 4, 'len', 'BaseOfCode', hx],
    ]);
    entry = Number(std.entry ?? 0);
    let p = std._end;
    if (A === 4) p = seq(ro, B, p, [['bod', 4, 'len', 'BaseOfData', hx]])._end;
    const w = seq(ro, B, p, [
      ['base', A, 'len', 'ImageBase', hx, t('Preferred load address of the image.', 'Görüntünün tercih ettiği yükleme adresi.')],
      ['salign', 4, 'len', 'SectionAlignment', hx, t('Alignment of sections in memory.', 'Bölümlerin bellekteki hizalaması.')],
      ['falign', 4, 'len', 'FileAlignment', hx, t('Alignment of section data in the file.', 'Bölüm verisinin dosyadaki hizalaması.')],
      ['osmaj', 2, 'hdr', 'MajorOperatingSystemVersion', ver],
      ['osmin', 2, 'hdr', 'MinorOperatingSystemVersion', ver],
      ['imaj', 2, 'hdr', 'MajorImageVersion', ver],
      ['imin', 2, 'hdr', 'MinorImageVersion', ver],
      ['smaj', 2, 'hdr', 'MajorSubsystemVersion', ver, t('Oldest Windows version that can run the image.', 'Görüntüyü çalıştırabilen en eski Windows sürümü.')],
      ['smin', 2, 'hdr', 'MinorSubsystemVersion', ver],
      ['w32', 4, 'hdr', 'Win32VersionValue', undefined, t('Reserved, must be 0.', 'Ayrılmış, 0 olmalı.')],
      ['img', 4, 'len', 'SizeOfImage', by, t('Size of the image in memory, a multiple of SectionAlignment.', 'Görüntünün bellekteki boyutu; SectionAlignment’ın katı.')],
      ['hdrs', 4, 'len', 'SizeOfHeaders', by, t('DOS stub, PE header and section table, rounded up to FileAlignment.', 'DOS saplaması, PE başlığı ve bölüm tablosu; FileAlignment’a yuvarlanır.')],
    ]);
    // a header cut short stops here: later fields would otherwise be read at a shifted offset
    const ckAt = 'hdrs' in w ? w._end : optEnd;
    if (ckAt + 4 <= optEnd) {
      const stored = r.u32(ckAt);
      const good = stored === 0 || peChecksum(b, ckAt) === stored;
      const state = stored === 0 ? t(' · not set', ' · ayarlanmamış') : good ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR');
      B.add(ckAt, 4, 'chk', 'CheckSum', hx(stored) + state, t('Image checksum; required only for drivers and boot-time DLLs, so often 0.', 'Görüntü sağlaması; yalnızca sürücüler ve önyüklemede yüklenen DLL’ler için zorunludur, bu yüzden çoğu zaman 0’dır.'));
      // Windows checks it for drivers (Subsystem 1, NATIVE); ordinary programs, DLLs and EFI files load with a wrong one
      if (!good) B.bad(ckAt + 6 <= optEnd && r.u16(ckAt + 4) === 1 ? false : 'warn');
    }
    const sd = seq(ro, B, ckAt + 4, [
      ['sub', 2, 'hdr', 'Subsystem', named(SUBSYSTEM), t('Environment the image runs in, e.g. console (CUI) or GUI.', 'Görüntünün çalıştığı ortam, ör. konsol (CUI) ya da GUI.')],
      ['dll', 2, 'hdr', 'DllCharacteristics', flags(DLL_FLAGS), t('Security and loader flags such as ASLR (DYNAMIC_BASE) and DEP (NX_COMPAT).', 'ASLR (DYNAMIC_BASE) ve DEP (NX_COMPAT) gibi güvenlik ve yükleyici bayrakları.')],
    ]);
    if ('dll' in sd) B.bits(dllBits(t));
    const o = seq(ro, B, sd._end, [
      ['sres', A, 'len', 'SizeOfStackReserve', hx],
      ['scom', A, 'len', 'SizeOfStackCommit', hx],
      ['hres', A, 'len', 'SizeOfHeapReserve', hx],
      ['hcom', A, 'len', 'SizeOfHeapCommit', hx],
      ['lf', 4, 'hdr', 'LoaderFlags', hx, t('Reserved, must be 0.', 'Ayrılmış, 0 olmalı.')],
      ['ndir', 4, 'len', 'NumberOfRvaAndSizes', undefined, t('Number of data directory entries that follow.', 'Ardından gelen veri dizini kaydı sayısı.')],
    ]);
    const ndir = Math.min(Number(o.ndir ?? 0), 16, Math.max(0, Math.floor((optEnd - o._end) / 8)));
    dirAt = o._end;
    for (let i = 0; i < ndir; i++) {
      const q = o._end + i * 8;
      if (q + 8 <= L) dirs.push([r.u32(q), r.u32(q + 4)]);
    }
    if (isPE) B.step(optStart, optSize, t(
      `Read the optional header. Its magic, ${hx(magic)} (${magic === 0x20b ? 'PE32+, 64-bit' : 'PE32, 32-bit'}), sets the width of the fields after it. It gives the entry point RVA ${hx(entry)}, the image base ${hx(w.base ?? 0)} and ${dirs.length} data directories: the RVA and size of the imports, resources, relocations and the rest${dirs.length > 4 ? '; only the certificate table is given by file offset' : ''}.`,
      `İsteğe bağlı başlığı oku. Sihirli değeri ${hx(magic)} (${magic === 0x20b ? 'PE32+, 64 bit' : 'PE32, 32 bit'}) sonraki alanların genişliğini belirler. Giriş noktası RVA’sını (${hx(entry)}), görüntü tabanını (${hx(w.base ?? 0)}) ve ${dirs.length} veri dizinini verir: içe aktarımların, kaynakların, yer değiştirmelerin ve diğerlerinin RVA’sı ile boyutu${dirs.length > 4 ? '; yalnızca sertifika tablosu dosya ofsetiyle verilir' : ''}.`,
    ));
  }

  // section table
  const st = optStart + optSize;
  const nsec = Math.min(Number(c.nsec ?? 0), MAX_SECTIONS);
  // names over 8 bytes sit in the string table after the COFF symbols; the header then holds “/” and the offset
  const symptr = Number(c.symptr ?? 0);
  const nsym = Number(c.nsym ?? 0);
  const strt = symptr + nsym * 18;
  const strs = symptr && strt + 4 <= L && strt + r.u32(strt) <= L ? r.u32(strt) : 0;
  let long = false;
  const secs: { name: string; va: number; vs: number; rp: number; rs: number }[] = [];
  const all: Sec[] = [];
  const SEC = sectionDesc(t);
  // headers may all point at the same or overlapping bytes: cache by range and hash at most the file's length in total
  const hs = new Map<string, number>();
  let budget = L;
  for (let i = 0; i < nsec; i++) {
    const q = st + i * 40;
    if (q + 40 > L) {
      B.short(L);
      break;
    }
    const raw = cstr(q, 8);
    const at = /^\/\d+$/.test(raw) ? Number(raw.slice(1)) : 0;
    const name = (at >= 4 && at < strs && cstr(strt + at)) || raw;
    if (name !== raw) long = true;
    const sa = r.u32(q + 20);
    const sz = sa < L ? Math.min(r.u32(q + 16), L - sa) : 0;
    let h = hs.get(sa + ':' + sz) ?? -1;
    if (h < 0 && sz <= budget) {
      budget -= sz;
      hs.set(sa + ':' + sz, (h = entropy(b, sa, sa + sz)));
    }
    all.push({ name, hdr: q, va: r.u32(q + 12), vs: r.u32(q + 8), rp: sa, rs: sz, ch: r.u32(q + 36), h });
    B.group(t(`Section header #${i}`, `Bölüm başlığı #${i}`) + (name ? ' · ' + name : ''));
    B.add(q, 8, 'str', 'Name', (name === raw ? raw : raw + ' → ' + name) + (!sz ? '' : h < 0 ? t(' · entropy skipped (overlapping sections)', ' · entropi atlandı (örtüşen bölümler)') : t(` · entropy ${h.toFixed(2)}`, ` · entropi ${h.toFixed(2)}`)), t('Section name, NUL-padded to 8 bytes; “/” and a number give the offset of a longer name in the COFF string table. The entropy of its data, in bits per byte, is shown after it: machine code is usually 5 to 6.5, compressed or encrypted data close to 8.', 'Bölüm adı; 8 byte’a NUL ile tamamlanır; “/” ve bir sayı, daha uzun bir adın COFF string tablosundaki ofsetini verir. Ardından verisinin byte başına bit cinsinden entropisi gösterilir: makine kodu genelde 5 ile 6,5 arası, sıkıştırılmış ya da şifrelenmiş veri 8’e yakındır.'));
    const v = seq(r, B, q + 8, [
      ['vs', 4, 'len', 'VirtualSize', by, t('Size in memory; the part past SizeOfRawData is zero-filled.', 'Bellekteki boyut; SizeOfRawData’yı aşan kısım sıfırla doldurulur.')],
      ['va', 4, 'len', 'VirtualAddress', hx, t('RVA of the section once loaded.', 'Bölümün yüklendikten sonraki RVA’sı.')],
      ['rs', 4, 'len', 'SizeOfRawData', by, t('Size of the section data in the file.', 'Bölüm verisinin dosyadaki boyutu.')],
      ['rp', 4, 'len', 'PointerToRawData', hx, t('File offset of the section data.', 'Bölüm verisinin dosya ofseti.')],
      ['rel', 4, 'len', 'PointerToRelocations', hx],
      ['ln', 4, 'len', 'PointerToLinenumbers', hx],
      ['nrel', 2, 'len', 'NumberOfRelocations'],
      ['nln', 2, 'len', 'NumberOfLinenumbers'],
      ['ch', 4, 'hdr', 'Characteristics', (x) => flags(SEC_FLAGS)(x) + ((Number(x) >>> 20) & 15 ? t(' · align ', ' · hizalama ') + (1 << (((Number(x) >>> 20) & 15) - 1)) : ''), t('Content type and memory permissions.', 'İçerik türü ve bellek izinleri.')],
    ]);
    if ('ch' in v) B.bits(secBits(t));
    const rp = Number(v.rp);
    const rs = Number(v.rs);
    // section data that the file does not hold in full: it was cut
    if (rs && rp + rs > L) B.short(L);
    if (rs && rp < L) {
      secs.push({ name: name || '#' + i, va: Number(v.va), vs: Number(v.vs), rp, rs: Math.min(rs, L - rp) });
      ends.push(rp + Math.min(rs, L - rp));
    }
  }
  ends.push(st + nsec * 40);
  if (isPE && nsec) {
    const names = all.slice(0, 8).map((x) => x.name || '?').join(', ') + (all.length > 8 ? ', …' : '');
    B.step(st, nsec * 40, t(
      `The section table follows at ${hx(st)}: ${nsec} headers of 40 bytes (${names}). Each maps a range of RVAs to its bytes in the file, and every step after this one needs that map.`,
      `Bölüm tablosu ${hx(st)} konumunda gelir: 40 byte’lık ${nsec} başlık (${names}). Her biri bir RVA aralığını dosyadaki byte’larına eşler; bundan sonraki her adım bu eşlemeye ihtiyaç duyar.`,
    ));
  }

  const rva = (x: number) => {
    for (const s of secs) if (x >= s.va && x - s.va < s.rs) return s.rp + (x - s.va);
    return -1;
  };

  // imports: descriptors, DLL names, lookup and address tables, hint/name entries
  const imp = dirs[1];
  const imported: [string, string][] = [];
  if (imp && imp[0]) {
    let q = rva(imp[0]);
    const home = secs.find((x) => imp[0] >= x.va && imp[0] - x.va < x.rs);
    if (home) B.step(q, 20, t(
      `Data directory 1 gives the imports at RVA ${hx(imp[0])}. That RVA falls in section ${home.name} (VirtualAddress ${hx(home.va)}, PointerToRawData ${hx(home.rp)}), so the file offset is ${hx(imp[0])} − ${hx(home.va)} + ${hx(home.rp)} = ${hx(q)}.`,
      `1 numaralı veri dizini içe aktarımları ${hx(imp[0])} RVA’sında verir. Bu RVA ${home.name} bölümüne düşer (VirtualAddress ${hx(home.va)}, PointerToRawData ${hx(home.rp)}); dosya ofseti ${hx(imp[0])} − ${hx(home.va)} + ${hx(home.rp)} = ${hx(q)} olur.`,
    ));
    const seen = new Set<number>();
    let thunks = 0;
    for (let i = 0; i < MAX_IMPORT_DLLS && q >= 0 && q + 20 <= L; i++, q += 20) {
      const ilt = r.u32(q);
      const nameRva = r.u32(q + 12);
      const iat = r.u32(q + 16);
      if (!ilt && !nameRva && !iat) {
        B.group(t('Import directory', 'İçe aktarım dizini'));
        B.add(q, 20, 'dat', t('Null descriptor', 'Boş tanımlayıcı'), t('end of list', 'liste sonu'), t('An all-zero descriptor ends the import directory.', 'Tamamen sıfır bir tanımlayıcı içe aktarım dizinini bitirir.'));
        break;
      }
      const no = rva(nameRva);
      const dll = no >= 0 ? cstr(no) : '?';
      if (i < TOUR_DLLS) B.step(q, 20, t(
        `Import descriptor for ${dll}: the functions to import are listed, by name or by ordinal, at RVA ${hx(ilt)}, and at load time the loader writes their addresses into the table at RVA ${hx(iat)}.`,
        `${dll} için içe aktarım tanımlayıcısı: içe aktarılacak fonksiyonlar ad ya da sıra numarasıyla ${hx(ilt)} RVA’sında listelenir; yükleyici yükleme sırasında adreslerini ${hx(iat)} RVA’sındaki tabloya yazar.`,
      ));
      B.group(t('Import · ', 'İçe aktarım · ') + dll);
      seq(r, B, q, [
        ['ilt', 4, 'len', 'OriginalFirstThunk', hx, t('RVA of the import lookup table (names or ordinals to resolve).', 'İçe aktarım arama tablosunun RVA’sı (çözülecek adlar ya da sıra numaraları).')],
        ['ts', 4, 'hdr', 'TimeDateStamp', undefined, t('0 unless the imports are pre-bound.', 'İçe aktarımlar önceden bağlanmadıysa 0.')],
        ['fc', 4, 'hdr', 'ForwarderChain', hx],
        ['nm', 4, 'len', 'Name', (x) => hx(x) + ' → ' + dll, t('RVA of the DLL name.', 'DLL adının RVA’sı.')],
        ['iat', 4, 'len', 'FirstThunk', hx, t('RVA of the import address table the loader overwrites with addresses.', 'Yükleyicinin adreslerle üzerine yazdığı içe aktarım adres tablosunun RVA’sı.')],
      ]);
      if (no >= 0 && !seen.has(no)) {
        seen.add(no);
        B.add(no, Math.min(dll.length + 1, L - no), 'str', t('DLL name', 'DLL adı'), dll);
      }
      // the import hash lists the names in the lookup table, or in the address table when there is none
      const listTab = ilt && rva(ilt) >= 0 ? ilt : iat;
      let listed = false;
      for (const [tab, label] of [[ilt, t('Lookup entry (ILT)', 'Arama kaydı (ILT)')], [iat, t('Address entry (IAT)', 'Adres kaydı (IAT)')]] as [number, string][]) {
        let e = tab ? rva(tab) : -1;
        if (!listed && tab === listTab && (listed = true)) for (let k = e; k >= 0 && k + A <= L && imported.length < MAX_THUNKS; k += A) {
          const lo = r.u32(k);
          const hi = A === 8 ? r.u32(k + 4) : 0;
          if (!lo && !hi) break;
          const hn = rva(lo & 0x7fffffff);
          imported.push([dll, (A === 8 ? hi >>> 31 : lo >>> 31) ? ordName(dll, lo & 0xffff) : hn >= 0 && hn + 2 < L ? cstr(hn + 2, MAX_IMPORT_NAME) : '?']);
        }
        if (e < 0 || seen.has(e)) continue;
        seen.add(e);
        for (; e + A <= L && thunks < MAX_THUNKS; e += A, thunks++) {
          const lo = r.u32(e);
          const hi = A === 8 ? r.u32(e + 4) : 0;
          if (!lo && !hi) {
            B.add(e, A, 'dat', label, t('0 · end of table', '0 · tablo sonu'));
            break;
          }
          const byOrdinal = A === 8 ? hi >>> 31 === 1 : lo >>> 31 === 1;
          if (byOrdinal) {
            B.add(e, A, 'hdr', label, t('ordinal ', 'sıra no ') + (lo & 0xffff), t('Imported by ordinal number, not by name.', 'Adla değil sıra numarasıyla içe aktarılır.'));
            continue;
          }
          const hn = rva(lo & 0x7fffffff);
          const fn = hn >= 0 && hn + 2 < L ? cstr(hn + 2) : '?';
          B.add(e, A, 'len', label, hx(lo) + ' → ' + fn, t('RVA of a hint/name entry until the loader binds it.', 'Yükleyici bağlayana kadar bir ipucu/ad kaydının RVA’sı.'));
          if (hn >= 0 && hn + 2 < L && !seen.has(hn)) {
            seen.add(hn);
            B.add(hn, 2, 'hdr', 'Hint', r.u16(hn), t('Index into the DLL’s export name table tried first.', 'DLL’in dışa aktarım ad tablosunda ilk denenen indeks.'));
            B.add(hn + 2, fn.length + 1 + ((fn.length + 1) & 1), 'str', t('Function name', 'Fonksiyon adı'), fn);
          }
        }
      }
    }
  }
  const eo = entry ? rva(entry) : -1;
  if (isPE && eo >= 0) B.step(eo, Math.min(16, L - eo), t(
    `Last, the entry point: RVA ${hx(entry)} is at file offset ${hx(eo)}. Once the sections are mapped and the import addresses filled in, the loader starts running code here.`,
    `Son olarak giriş noktası: ${hx(entry)} RVA’sı ${hx(eo)} dosya ofsetindedir. Bölümler eşlenip içe aktarım adresleri doldurulduktan sonra yükleyici kodu buradan çalıştırmaya başlar.`,
  ));
  // shortcut: exports, resources and relocations stay inside their section field, upgrade when users ask for them
  const clr = dirs[14];
  if (clr && clr[0]) dotnet(b, B, r, rva(clr[0]), rva);
  const dbg = dirs[6];
  if (dbg && dbg[0]) debugDir(b, B, r, rva(dbg[0]), dbg[1], rva);
  packers(b, B, all, imported.length, Math.min(...all.map((s) => s.rp).filter((x) => x > 0), L));

  // data directories, mapped after the imports so the import table can show its hash
  const names = dirNames(t);
  if (dirs.length) B.group(t('Data directories', 'Veri dizinleri'));
  dirs.forEach(([x, n], i) => {
    const q = dirAt + i * 8;
    const isCert = i === 4;
    const hash = i === 1 && imported.length ? ' · imphash ' + imphash(imported) : '';
    B.add(q, 4, 'len', names[i] + (isCert ? t(' · file offset', ' · dosya ofseti') : ' · RVA'), hx(x) + hash, isCert ? t('Unlike the others this is a file offset, not an RVA: signatures are not loaded into memory.', 'Diğerlerinden farklı olarak RVA değil dosya ofsetidir: imzalar belleğe yüklenmez.') : hash ? t('Relative virtual address of the table. The import hash is the MD5 of the imported “dll.function” names, lowercased, in import order, with .dll/.ocx/.sys removed; ordinals are written as ord<N>, except those of ws2_32, wsock32 and oleaut32, which are looked up as names the way pefile and VirusTotal do; files built from the same code and import list share it.', 'Tablonun göreli sanal adresi. İçe aktarım özeti (imphash), içe aktarılan “dll.fonksiyon” adlarının küçük harfe çevrilmiş, içe aktarım sırasındaki, .dll/.ocx/.sys uzantısı atılmış listesinin MD5’idir; sıra numaraları ord<N> yazılır, yalnızca ws2_32, wsock32 ve oleaut32’ninkiler pefile ve VirusTotal’daki gibi ada çevrilir; aynı koddan ve içe aktarım listesinden derlenen dosyalarda aynıdır.') : t('Relative virtual address of the table; 0 when absent.', 'Tablonun göreli sanal adresi; yoksa 0.'));
    B.add(q + 4, 4, 'len', names[i] + t(' · size', ' · boyut'), by(n));
  });

  // certificate table (Authenticode): a file offset, outside all sections
  const cert = dirs[4];
  // data appended after the image but before the signature is overlay too
  let preCert: [number, number] | undefined;
  if (cert && cert[0] && cert[1]) {
    const before = Math.max(...ends);
    if (cert[0] > before && cert[0] <= L) preCert = [before, cert[0]];
    let q = cert[0];
    const end = Math.min(L, q + cert[1]);
    const group = t('Certificate table (Authenticode)', 'Sertifika tablosu (Authenticode)');
    B.group(group);
    for (let i = 0; i < MAX_CERTS && q + 8 <= end; i++) {
      const len = r.u32(q);
      if (len < 8) break;
      seq(r, B, q, [
        ['len', 4, 'len', 'dwLength', by],
        ['rev', 2, 'hdr', 'wRevision', hx],
        ['type', 2, 'hdr', 'wCertificateType', (x) => hx(x) + (x === 2 ? ' · PKCS#7 SignedData' : '')],
      ]);
      const blobEnd = Math.min(q + len, end);
      if (Number(r.u16(q + 6)) !== 2 || !authenticode(b, B, q + 8, blobEnd, group)) B.add(q + 8, blobEnd - q - 8, 'dat', 'bCertificate', by(len - 8), t('Signature blob, usually a DER-encoded PKCS#7 SignedData.', 'İmza verisi; çoğunlukla DER kodlu PKCS#7 SignedData.'));
      B.group(group);
      q += Math.ceil(len / 8) * 8;
    }
    if (cert[0] < L) ends.push(end);
  }

  // COFF symbol table (object files and some MinGW images), then its string table
  // a table that would run past the end of the file is bogus; mapping it would hide the real structures under it
  if (symptr && (nsym || long) && strt <= L) {
    B.group(nsym ? t('COFF symbol table', 'COFF sembol tablosu') : t('COFF string table', 'COFF string tablosu'));
    B.add(symptr, nsym * 18, 'dat', t('Symbols', 'Semboller'), nsym + t(' × 18 byte', ' × 18 byte'), t('Deprecated debug symbols in COFF format.', 'COFF biçiminde kullanımdan kalkmış hata ayıklama sembolleri.'));
    if (strt + 4 <= L) {
      const sz = r.u32(strt);
      B.add(strt, 4, 'len', t('String table size', 'String tablosu boyutu'), by(sz));
      B.add(strt + 4, sz - 4, 'str', t('String table', 'String tablosu'), r.str(strt + 4, Math.min(sz - 4, 200)).split('\0').filter(Boolean).join(' · '));
      ends.push(strt + Math.max(4, sz));
    }
  }

  const containers = secs.map((s): Hole => [s.rp, s.rp + s.rs, t('Section data · ', 'Bölüm verisi · ') + s.name, s.name, Object.hasOwn(SEC, s.name) ? SEC[s.name]! : t('Section contents.', 'Bölüm içeriği.')]);
  const last = Math.min(L, Math.max(...ends));
  const overlay = (a: number, z: number): Hole => [a, z, t('Overlay', 'Ek veri (overlay)'), t('Overlay', 'Ek veri (overlay)'), t('Bytes past the last section that the loader ignores: installer payloads, signatures, appended archives.', 'Yükleyicinin yok saydığı, son bölümden sonraki byte’lar: kurulum verisi, imzalar, eklenmiş arşivler.'), true];
  if (preCert) containers.push(overlay(...preCert));
  if (last < L) containers.push(overlay(last, L));
  fill(b, B, spans, containers);
}
/** [start, end, group, name, description, past the end of the image (overlay)] */
type Hole = [number, number, string, string, string, true?];

/** Labels the bytes no field claimed: inside a container they take its name, elsewhere all-zero runs are padding. */
function fill(b: Uint8Array, B: Builder, spans: [number, number][], containers: Hole[]) {
  const { t } = B;
  spans.sort((x, y) => x[0] - y[0]);
  containers.sort((x, y) => x[0] - y[0]);
  const holes: [number, number][] = [];
  let end = 0;
  for (const [a, z] of spans) {
    if (a > end) holes.push([end, Math.min(a, b.length)]);
    end = Math.max(end, z);
  }
  if (end < b.length) holes.push([end, b.length]);
  let n = 0;
  for (let [a, z] of holes) {
    while (a < z && n++ < MAX_HOLES) {
      const c = containers.find((x) => x[0] <= a && a < x[1]);
      const next = containers.find((x) => x[0] > a)?.[0] ?? Infinity;
      const e = Math.min(z, c ? c[1] : next);
      if (c) {
        B.group(c[2]);
        B.add(a, e - a, 'dat', c[3], by(e - a), c[4]);
        if (c[5]) B.trailing();
      } else {
        let i = a;
        while (i < e && !b[i]) i++;
        if (i === e) {
          B.group(t('Alignment padding', 'Hizalama dolgusu'));
          B.add(a, e - a, 'dat', t('Padding', 'Dolgu'), by(e - a), t('Zero bytes that align the next structure to FileAlignment.', 'Sonraki yapıyı FileAlignment’a hizalayan sıfır byte’lar.'));
        }
      }
      a = e;
    }
  }
}
