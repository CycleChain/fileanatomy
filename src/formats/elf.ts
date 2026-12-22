import { by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { MAX_FIELDS, seq, size } from '../core/model';
import type { Bit, Builder, Spec, Trait } from '../core/model';
import { find, goBuildInfo, markers, rustLibrary, toolchain } from './toolchain';

const et = (t: T): Record<number, string> => ({ 0: 'NONE', 1: t('REL · relocatable object', 'REL · yeniden konumlanabilir nesne'), 2: t('EXEC · executable', 'EXEC · çalıştırılabilir'), 3: t('DYN · shared object or PIE', 'DYN · paylaşımlı nesne ya da PIE'), 4: t('CORE · core dump', 'CORE · bellek dökümü') });
const EM: Record<number, string> = { 2: 'SPARC', 3: 'x86', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC64', 22: 'S/390', 40: 'ARM', 43: 'SPARC V9', 62: 'x86-64', 183: 'AArch64', 243: 'RISC-V', 247: 'BPF', 258: 'LoongArch', 0x9026: 'Alpha' };
const PT: Record<number, string> = { 0: 'NULL', 1: 'LOAD', 2: 'DYNAMIC', 3: 'INTERP', 4: 'NOTE', 6: 'PHDR', 7: 'TLS', 0x6474e550: 'GNU_EH_FRAME', 0x6474e551: 'GNU_STACK', 0x6474e552: 'GNU_RELRO', 0x6474e553: 'GNU_PROPERTY' };
const SHT: Record<number, string> = { 0: 'NULL', 1: 'PROGBITS', 2: 'SYMTAB', 3: 'STRTAB', 4: 'RELA', 5: 'HASH', 6: 'DYNAMIC', 7: 'NOTE', 8: 'NOBITS', 9: 'REL', 11: 'DYNSYM', 14: 'INIT_ARRAY', 15: 'FINI_ARRAY', 16: 'PREINIT_ARRAY', 17: 'GROUP', 18: 'SYMTAB_SHNDX', 0x6ffffff6: 'GNU_HASH', 0x6ffffffd: 'VERDEF', 0x6ffffffe: 'VERNEED', 0x6fffffff: 'VERSYM' };
const OSABI: Record<number, string> = { 0: 'System V', 3: 'Linux', 6: 'Solaris', 9: 'FreeBSD', 12: 'OpenBSD', 255: 'standalone' };
const sectionDesc = (t: T): Record<string, string> => ({
  '.text': t('Machine code.', 'Makine kodu.'),
  '.data': t('Initialised global variables.', 'İlk değeri olan global değişkenler.'),
  '.rodata': t('Read-only constants and strings.', 'Salt okunur sabitler ve string’ler.'),
  '.shstrtab': t('String table of section names.', 'Bölüm adlarının string tablosu.'),
  '.strtab': t('Symbol names.', 'Sembol adları.'),
  '.symtab': t('Symbol table.', 'Sembol tablosu.'),
  '.dynsym': t('Dynamic symbols.', 'Dinamik semboller.'),
  '.dynstr': t('Dynamic symbol names.', 'Dinamik sembol adları.'),
  '.interp': t('Path of the dynamic linker, e.g. /lib64/ld-linux-x86-64.so.2.', 'Dinamik bağlayıcının yolu, ör. /lib64/ld-linux-x86-64.so.2.'),
  '.eh_frame': t('Stack unwinding information.', 'Yığın çözme (unwind) bilgisi.'),
  '.comment': t('Compiler version notes.', 'Derleyici sürüm notları.'),
  '.dynamic': t('Dynamic linking table.', 'Dinamik bağlama tablosu.'),
  '.got': t('Global offset table.', 'Global ofset tablosu.'),
  '.plt': t('Procedure linkage table.', 'Prosedür bağlama tablosu.'),
});

const named = (table: Record<number, string>) => (x: Int) => x + ' · ' + (table[Number(x)] ?? '?');
const rwx = (x: Int) => {
  const f = Number(x);
  return (f & 4 ? 'R' : '-') + (f & 2 ? 'W' : '-') + (f & 1 ? 'X' : '-');
};
/** readelf's letters for the bits secBits names; any other bit is shown as hex, so no set bit is lost. */
const SHF: [number, string][] = [[1, 'W'], [2, 'A'], [4, 'X'], [0x10, 'M'], [0x20, 'S'], [0x40, 'I'], [0x80, 'L'], [0x100, 'O'], [0x200, 'G'], [0x400, 'T'], [0x800, 'C']];
const shFlags = (x: Int) => {
  const f = BigInt(x);
  const rest = f & ~0xff7n;
  return [SHF.filter(([m]) => f & BigInt(m)).map(([, c]) => c).join(''), rest ? hx(rest) : ''].filter(Boolean).join(' + ') || '0';
};

const segBits = (t: T): Bit[] => [
  { at: 0, name: 'PF_X', desc: t('The segment is executable.', 'Segment çalıştırılabilir.') },
  { at: 1, name: 'PF_W', desc: t('The segment is writable.', 'Segment yazılabilir.') },
  { at: 2, name: 'PF_R', desc: t('The segment is readable.', 'Segment okunabilir.') },
];
const secBits = (t: T): Bit[] => [
  { at: 0, name: 'SHF_WRITE', desc: t('Writable at run time.', 'Çalışma anında yazılabilir.') },
  { at: 1, name: 'SHF_ALLOC', desc: t('Occupies memory while the program runs.', 'Program çalışırken bellekte yer kaplar.') },
  { at: 2, name: 'SHF_EXECINSTR', desc: t('Holds executable machine instructions.', 'Çalıştırılabilir makine komutları taşır.') },
  { at: 4, name: 'SHF_MERGE', desc: t('Equal entries may be merged to remove duplicates.', 'Eşit kayıtlar tekrarı gidermek için birleştirilebilir.') },
  { at: 5, name: 'SHF_STRINGS', desc: t('Holds NUL-terminated strings.', 'NUL ile biten string’ler taşır.') },
  { at: 6, name: 'SHF_INFO_LINK', desc: t('sh_info holds a section index.', 'sh_info bir bölüm indeksi tutar.') },
  { at: 7, name: 'SHF_LINK_ORDER', desc: t('Keep the order of the section named in sh_link.', 'sh_link’teki bölümün sırası korunur.') },
  { at: 8, name: 'SHF_OS_NONCONFORMING', desc: t('Needs OS-specific processing.', 'İşletim sistemine özgü işlem gerektirir.') },
  { at: 9, name: 'SHF_GROUP', desc: t('Member of a section group.', 'Bir bölüm grubunun üyesi.') },
  { at: 10, name: 'SHF_TLS', desc: t('Holds thread-local storage.', 'İş parçacığına özel depolama taşır.') },
  { at: 11, name: 'SHF_COMPRESSED', desc: t('Data is compressed, starting with a compression header.', 'Veri sıkıştırılmış; bir sıkıştırma başlığıyla başlar.') },
];

const MAX_PROGRAM_HEADERS = 256;
/** Section headers read; the field cap of a file is reached long before. */
const MAX_SECTIONS = 0x10000;
const MAX_NAME = 256;
/** Sections read note by note; the notes of any more are one field per section. */
const MAX_NOTE_SECTIONS = 512;
/** LOAD, INTERP and DYNAMIC entries the read-order tour describes; the rest are read the same way. */
const TOUR_SEGS = 4;

/** Entry counts of both tables and the index of the section name table. A number too big for its 16-bit header field is in
 *  section header 0, otherwise all zeros up to there: sh_size when e_shnum is 0, sh_info when e_phnum is 0xFFFF (PN_XNUM),
 *  sh_link when e_shstrndx is 0xFFFF (SHN_XINDEX). */
export function elfCounts(b: Uint8Array) {
  const c64 = b[4] === 2;
  const z = c64 ? 64 : 52;
  if (b.length < z) return { phnum: 0, shnum: 0, sx: 0 };
  const r = reader(b, b[5] !== 2);
  const raw = { phnum: r.u16(z - 8), shnum: r.u16(z - 4), sx: r.u16(z - 2) };
  const q = c64 ? Number(r.big(40)) : r.u32(32);
  const se = c64 ? 64 : 40;
  const at = q + (c64 ? 32 : 20);
  if (!q || r.u16(z - 6) !== se || q + se > b.length || b.subarray(q, at).some((x) => x)) return raw;
  return {
    phnum: raw.phnum === 0xffff ? r.u32(q + (c64 ? 44 : 28)) || raw.phnum : raw.phnum,
    shnum: raw.shnum || (c64 ? Number(r.big(at)) : r.u32(at)),
    sx: raw.sx === 0xffff ? r.u32(q + (c64 ? 40 : 24)) : raw.sx,
  };
}

export function elf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const SEC = sectionDesc(t);
  const c64 = b[4] === 2;
  const A = c64 ? 8 : 4;
  const r = reader(b, b[5] !== 2);
  const n = elfCounts(b);
  const entries = (x: Int, real: number, name: string) => (Number(x) === real ? '' : `${x}${name}: `) + real + t(' entries', ' kayıt') + (Number(x) === real ? '' : t(', from section header 0', ', 0. bölüm başlığından'));

  B.group(t('ELF identification (e_ident)', 'ELF kimliği (e_ident)'));
  B.add(0, 4, 'sig', 'Magic', '7F 45 4C 46', t('0x7F followed by ASCII “ELF”. Every ELF file starts this way.', '0x7F ardından ASCII “ELF”. Her ELF dosyası böyle başlar.'));
  B.add(4, 1, 'hdr', 'EI_CLASS', c64 ? '2 · 64-bit' : '1 · 32-bit', t('Sets the width of address and offset fields (8 or 4 bytes).', 'Adres ve ofset alanlarının genişliğini belirler (8 ya da 4 byte).'));
  B.add(5, 1, 'hdr', 'EI_DATA', b[5] === 2 ? '2 · big-endian' : '1 · little-endian', t('Byte order of every multi-byte field that follows.', 'Bundan sonraki tüm çok byte’lı alanların byte sırası.'));
  B.add(6, 1, 'hdr', 'EI_VERSION', b[6]);
  B.add(7, 1, 'hdr', 'EI_OSABI', b[7] + ' · ' + (OSABI[b[7]!] ?? '?'));
  B.add(8, 1, 'hdr', 'EI_ABIVERSION', b[8]);
  B.add(9, 7, 'dat', t('Padding', 'Dolgu'), '7 byte', t('Pads e_ident to 16 bytes; unused.', 'e_ident 16 byte’a tamamlanır; kullanılmaz.'));

  B.group(t('ELF header', 'ELF başlığı'));
  const h = seq(r, B, 16, [
    ['type', 2, 'hdr', 'e_type', named(et(t))],
    ['mach', 2, 'hdr', 'e_machine', named(EM), t('Target processor architecture.', 'Hedef işlemci mimarisi.')],
    ['ver', 4, 'hdr', 'e_version'],
    ['entry', A, 'len', 'e_entry', hx, t('Virtual address where execution starts. With PowerPC64 ELFv1 it is the address of a function descriptor, which holds the address of the code; on ARM and MIPS an odd address selects the Thumb or compressed instruction set.', 'Çalışmanın başladığı sanal adres. PowerPC64 ELFv1’de bu, kodun adresini tutan bir fonksiyon tanımlayıcısının adresidir; ARM ve MIPS’te tek sayılı bir adres Thumb ya da sıkıştırılmış komut kümesini seçer.')],
    ['phoff', A, 'len', 'e_phoff', hx, t('File offset of the program header table.', 'Program başlık tablosunun dosya ofseti.')],
    ['shoff', A, 'len', 'e_shoff', hx, t('File offset of the section header table.', 'Bölüm başlık tablosunun dosya ofseti.')],
    ['flags', 4, 'hdr', 'e_flags', hx, t('Architecture-specific flags.', 'Mimariye özgü bayraklar.')],
    ['ehsize', 2, 'len', 'e_ehsize', by],
    ['phentsize', 2, 'len', 'e_phentsize', by],
    ['phnum', 2, 'len', 'e_phnum', (x) => entries(x, n.phnum, ' · PN_XNUM')],
    ['shentsize', 2, 'len', 'e_shentsize', by],
    ['shnum', 2, 'len', 'e_shnum', (x) => entries(x, n.shnum, '')],
    ['shstrndx', 2, 'hdr', 'e_shstrndx', (x) => (Number(x) === n.sx ? String(x) : `${x} · SHN_XINDEX: ${n.sx}` + t(', from section header 0', ', 0. bölüm başlığından')), t('Index of the string table that holds section names.', 'Bölüm adlarını tutan string tablosunun indeksi.')],
  ]);

  // the header, either table or a section's data running past the end of the file: it was cut
  const tables = h._end - 16 < (c64 ? 48 : 36) ? [b.length + 1] : [Number(h.phoff) + n.phnum * Number(h.phentsize), Number(h.shoff) ? Number(h.shoff) + n.shnum * Number(h.shentsize) : 0];
  const phoff = Number(h.phoff);
  const pe = Number(h.phentsize);
  const phnum = Math.min(n.phnum, MAX_PROGRAM_HEADERS);
  const segs: { q: number; type: number; f: number; o: number; va: Int; fs: number; ms: number; al: number }[] = [];
  for (let i = 0; i < phnum && pe; i++) {
    const q = phoff + i * pe;
    if (q + pe > b.length) break;
    const type = r.u32(q);
    B.group(t(`Program header #${i} · `, `Program başlığı #${i} · `) + (PT[type] ?? hx(type)));
    const typeField: Spec[number] = ['t', 4, 'hdr', 'p_type', (x) => PT[Number(x)] ?? hx(x), t('Segment type. LOAD segments are mapped into memory.', 'Segment türü. LOAD segmentleri belleğe eşlenir.')];
    const perms: Spec[number] = ['f', 4, 'hdr', 'p_flags', rwx, t('Read, write, execute permissions.', 'Okuma, yazma, çalıştırma izinleri.')];
    const rest: Spec = [
      ['o', A, 'len', 'p_offset', hx, t('Start of the segment in the file.', 'Segmentin dosyadaki başlangıcı.')],
      ['va', A, 'len', 'p_vaddr', hx, t('Virtual address it is mapped to.', 'Belleğe eşleneceği sanal adres.')],
      ['pa', A, 'len', 'p_paddr', hx],
      ['fs', A, 'len', 'p_filesz', by],
      ['ms', A, 'len', 'p_memsz', by, t('If larger than filesz, the rest is zero-filled (.bss).', 'filesz’den büyükse fark sıfırla doldurulur (.bss).')],
    ];
    const align: Spec[number] = ['al', A, 'len', 'p_align', hx];
    // ELF64 moves p_flags right after p_type for alignment
    const head = seq(r, B, q, c64 ? [typeField, perms] : [typeField, ...rest, perms]);
    if ('f' in head) B.bits(segBits(t), b[5] !== 2);
    const v = { ...head, ...seq(r, B, head._end, c64 ? [...rest, align] : [align]) };
    segs.push({ q, type, f: Number(v.f ?? 0), o: Number(v.o ?? 0), va: v.va ?? 0, fs: Number(v.fs ?? 0), ms: Number(v.ms ?? 0), al: Number(v.al ?? 0) });
  }

  // the LOAD segments past the cap are read without fields of their own: a core dump of a big process has thousands
  const loads = segs.flatMap((g, i) => (g.type === 1 ? [{ i, o: g.o, fs: g.fs }] : []));
  const total = segs.length < phnum || !(pe >= (c64 ? 56 : 32)) ? segs.length : Math.min(n.phnum, Math.floor((b.length - phoff) / pe));
  for (let i = segs.length; i < Math.min(total, MAX_FIELDS); i++) {
    const q = phoff + i * pe;
    if (r.u32(q) === 1) loads.push({ i, o: c64 ? Number(r.big(q + 8)) : r.u32(q + 4), fs: c64 ? Number(r.big(q + 32)) : r.u32(q + 16) });
  }
  if (total > segs.length) {
    B.group(t('More program headers', 'Diğer program başlıkları'));
    B.add(phoff + segs.length * pe, (total - segs.length) * pe, 'hdr', t('More program headers', 'Diğer program başlıkları'), `${total - segs.length} × ${pe} byte`, t(`Program headers past the first ${MAX_PROGRAM_HEADERS} are not split into fields.`, `İlk ${MAX_PROGRAM_HEADERS} program başlığından sonrakiler alanlara ayrılmaz.`));
  }

  const shoff = Number(h.shoff);
  const se = Number(h.shentsize);
  const shnum = Math.min(n.shnum, MAX_SECTIONS);
  const sections: { o: number; n: number; name: string; type: number; al: number }[] = [];
  const shdrs: { q: number; name: string; type: number; o: number; sz: number; es: number; lk: number }[] = [];
  if (shoff && se) {
    const at = (i: number) => shoff + i * se;
    let strtab = 0;
    const sq = at(n.sx);
    if (sq + (c64 ? 32 : 20) <= b.length) strtab = Number(c64 ? r.big(sq + 24) : r.u32(sq + 16));
    const nameAt = (o: number) => {
      if (!strtab) return '';
      let e = strtab + o;
      let s = '';
      while (e < b.length && b[e] && s.length < MAX_NAME) s += String.fromCharCode(b[e++]!);
      return s.length === MAX_NAME && b[e] ? s + '…' : s;
    };
    for (let i = 0; i < shnum; i++) {
      const q = at(i);
      if (q + se > b.length) break;
      const nm = nameAt(r.u32(q));
      B.group(t(`Section header #${i}`, `Bölüm başlığı #${i}`) + (nm ? ' · ' + nm : ''));
      const head = seq(r, B, q, [
        ['nm', 4, 'str', 'sh_name', (x) => x + (nm ? ' → ' + nm : ''), t('Offset of the section name inside .shstrtab.', 'Bölüm adının .shstrtab içindeki ofseti.')],
        ['t', 4, 'hdr', 'sh_type', (x) => SHT[Number(x)] ?? hx(x)],
        ['f', A, 'hdr', 'sh_flags', shFlags, t('W writable, A occupies memory, X executable, M mergeable, S strings, I sh_info is a section index, L keeps link order, O OS-specific, G in a group, T thread-local, C compressed; other bits as hex.', 'W yazılabilir, A bellekte yer kaplar, X çalıştırılabilir, M birleştirilebilir, S string’ler, I sh_info bir bölüm indeksi, L bağlama sırası korunur, O işletim sistemine özgü, G grup üyesi, T iş parçacığına özel, C sıkıştırılmış; diğer bitler hex.')],
      ]);
      if ('f' in head) B.bits(secBits(t), b[5] !== 2);
      const v = { ...head, ...seq(r, B, head._end, [
        ['ad', A, 'len', 'sh_addr', hx],
        ['o', A, 'len', 'sh_offset', hx],
        ['sz', A, 'len', 'sh_size', by],
        ['lk', 4, 'hdr', 'sh_link'],
        ['in', 4, 'hdr', 'sh_info'],
        ['al', A, 'len', 'sh_addralign', String],
        ['es', A, 'len', 'sh_entsize', by],
      ]) };
      const type = Number(v.t);
      shdrs.push({ q, name: nm, type, o: Number(v.o ?? 0), sz: Number(v.sz ?? 0), es: Number(v.es ?? 0), lk: Number(v.lk ?? 0) });
      if (type !== 8 && type !== 0 && Number(v.sz) > 0) sections.push({ o: Number(v.o), n: Number(v.sz), name: nm || '#' + i, type, al: Number(v.al) });
    }
  }
  // without section headers the LOAD segments tell a cut file; with them they do not: a separate debug file keeps program
  // headers for data it leaves out
  if (Math.max(...tables) > b.length || sections.some((x) => x.o + x.n > b.length) || (!shoff && loads.some((g) => g.fs && g.o + g.fs > b.length))) B.short(b.length);
  if (h._end - 16 >= (c64 ? 48 : 36)) tour(b, B, h, c64, segs, shdrs, total, loads.length);

  // one finding per kind and name, from the most telling place first
  const seen = new Set<string>();
  const trait = (x: Trait) => {
    if (seen.has(x.kind + x.name)) return;
    seen.add(x.kind + x.name);
    B.trait(x);
  };
  // added before the .interp section, so this field wins the overlap
  for (const g of segs) {
    if (g.type !== 3 || !g.fs || g.o >= b.length) continue;
    B.group(t('Program interpreter', 'Program yorumlayıcısı'));
    B.add(g.o, g.fs, 'str', 'PT_INTERP', r.str(g.o, Math.min(g.fs, 256)).replace(/\0+$/, ''), SEC['.interp']);
  }
  const noted = new Set<number>();
  const noteAt = (o: number, n: number, al: number) => {
    if (noted.has(o) || o >= b.length || noted.size >= MAX_NOTE_SECTIONS) return;
    noted.add(o);
    notes(r, B, o, Math.min(b.length, o + n), al === 8 ? 8 : 4, trait);
  };
  for (const x of sections) if (x.type === 7) noteAt(x.o, x.n, x.al);
  if (!sections.length) for (const g of segs) if (g.type === 4) noteAt(g.o, g.fs, g.al);
  for (const x of sections) {
    if (x.type === 7 && noted.has(x.o)) continue;
    const text = x.type === 3 || x.name === '.comment';
    B.group(t('Section contents · ', 'Bölüm içeriği · ') + x.name);
    const val = text ? r.str(x.o, Math.min(x.n, 1024)).split('\0').filter(Boolean).join(' · ') : by(x.n);
    B.add(x.o, x.n, text ? 'str' : 'dat', x.name, val, Object.hasOwn(SEC, x.name) ? SEC[x.name] : (SHT[x.type] ?? t('Unknown', 'Bilinmeyen')) + t(' section.', ' türünde bölüm.'));
  }

  // LLD fills the last page of an executable segment with trap instructions: int3 on x86, D4 bytes on ARM
  if (sections.length) for (const g of segs) {
    const a = g.o + g.fs;
    if (g.type !== 1 || !(g.f & 1) || (b[a] !== 0xcc && b[a] !== 0xd4)) continue;
    const z = [...segs, ...sections, { o: shoff }].reduce((m, x) => (x.o >= a ? Math.min(m, x.o) : m), b.length);
    if (z - a > 0x10000 || !b.subarray(a, z).every((x) => x === b[a])) continue;
    B.group(t('Padding after the code', 'Koddan sonraki dolgu'));
    B.add(a, z - a, 'dat', t('Trap padding', 'Tuzak dolgusu'), by(z - a), t('Trap instructions the linker fills the last page of code with: they are mapped with the code, and running into them stops the program.', 'Bağlayıcının kodun son sayfasını doldurduğu tuzak komutları: kodla birlikte eşlenirler ve çalışma bunlara varırsa program durur.'));
  }

  // toolchain strings only where tools record themselves: .go.buildinfo, then .comment, then notes and DWARF producer strings;
  // Rust library paths in any data section
  const where = (re: RegExp) => sections.filter((x) => re.test(x.name));
  if (sections.length)
    toolchain(b, t, [
      [goBuildInfo, where(/^\.go\.buildinfo$/)],
      [markers, where(/^\.comment$/)],
      [markers, sections.filter((x) => x.type === 7 || /^\.(note|debug_str$)/.test(x.name))],
      [rustLibrary, sections.filter((x) => x.type === 1 && !/^\.(z?debug_|text|comment)/.test(x.name))],
    ]).forEach(trait);
  else {
    // no section headers to say where a string sits: a search of the whole file, so compiler and linker findings are only likely
    const all = [{ o: 0, n: b.length }];
    for (const x of toolchain(b, t, [[goBuildInfo, all], [markers, all], [rustLibrary, all]]))
      trait(x.kind !== 'compiler' && x.kind !== 'linker' ? x : { ...x, detail: (x.detail ? x.detail + ' ' : '') + t('(likely)', '(olası)'), why: t('Likely, not proven: the file has no section headers, so this string was found by searching the whole file, not in .comment or a producer string; a program can also hold it as text. ', 'Olası, kanıtlanmış değil: dosyada bölüm başlığı yok, bu yüzden bu string .comment ya da bir üretici string’inde değil, tüm dosya taranarak bulundu; bir program bunu metin olarak da taşıyabilir. ') + x.why });
  }
  const dwarf = sections.filter((x) => /^\.z?debug_/.test(x.name));
  if (dwarf.length) {
    const x = dwarf.find((y) => /^\.z?debug_info$/.test(y.name)) ?? dwarf[0]!;
    const names = dwarf.map((y) => y.name).join(', ');
    trait({ kind: 'debug', name: 'DWARF', detail: dwarf.length + t(' sections', ' bölüm'), o: x.o, n: x.n, why: t(`Sections named .debug_* hold DWARF debugging data (${names}): source lines, types and variables for a debugger.`, `.debug_* adlı bölümler DWARF hata ayıklama verisi taşır (${names}): hata ayıklayıcı için kaynak satırları, türler ve değişkenler.`) });
  }
  if (shoff && se && sections.length) {
    const st = sections.find((x) => x.type === 2);
    if (st) trait({ kind: 'debug', name: t('Symbol table', 'Sembol tablosu'), detail: t('not stripped', 'ayıklanmamış'), o: st.o, n: st.n, why: t('A SHT_SYMTAB section is present: function and variable names were kept, so the symbols were not stripped.', 'SHT_SYMTAB bölümü var: fonksiyon ve değişken adları korunmuş, yani semboller ayıklanmamış (strip edilmemiş).') });
    else if (Number(h.type) !== 1) trait({ kind: 'debug', name: t('Stripped', 'Ayıklanmış'), detail: t('no SHT_SYMTAB', 'SHT_SYMTAB yok'), o: shoff, n: shdrs.length * se, why: t('No section header in this table is a SHT_SYMTAB symbol table: it was removed (stripped) or never written. Any dynamic symbols needed to load the file are kept separately, in SHT_DYNSYM.', 'Bu tablodaki hiçbir bölüm başlığı SHT_SYMTAB sembol tablosu değil: tablo kaldırılmış (strip) ya da hiç yazılmamış. Dosyayı yüklemek için gereken dinamik semboller varsa ayrı olarak, SHT_DYNSYM bölümünde tutulur.') });
  }

  // UPX writes l_info (l_checksum, then l_magic "UPX!") right after the program headers, and its PackHeader ("UPX!") at the end
  const upx = new Uint8Array([0x55, 0x50, 0x58, 0x21]);
  const li = phoff + n.phnum * pe + 4;
  const l = n.phnum && pe ? find(b, upx, li, li + 4) : -1;
  // the PackHeader is the last "UPX!" of the file; the compressed data before it may end with one too
  let ph = -1;
  for (let i = b.length - 4; ph < 0 && i >= Math.max(0, b.length - 64); i--) if (b[i] === 0x55 && b[i + 1] === 0x50 && b[i + 2] === 0x58 && b[i + 3] === 0x21) ph = i;
  const u = l >= 0 ? l : ph;
  // UPX output has no section headers; anywhere else "UPX!" may be a plain string
  let loose = -1;
  if (u < 0 && !sections.length) {
    loose = find(b, upx, 0, 0x4000);
    if (loose < 0) loose = find(b, upx, Math.max(0, b.length - 0x1000), b.length);
  }
  // UPX's own headers: l_info is l_checksum, l_magic, l_lsize, l_version, l_format; the PackHeader runs to the end of the file
  const taken: [number, number][] = [[0, Math.max(h._end, phoff + total * pe)]];
  for (const g of segs) if ((g.type === 3 || g.type === 4) && g.fs) taken.push([g.o, g.o + g.fs]);
  B.group(t('Packer header', 'Paketleyici başlığı'));
  if (l >= 0 && l + 8 <= b.length) {
    B.add(l - 4, 12, 'hdr', 'UPX l_info', 'UPX!', t('Header UPX writes right after the program headers: checksum, the “UPX!” magic, loader size, version and format.', 'UPX’in program başlıklarının hemen ardına yazdığı başlık: sağlama, “UPX!” imzası, yükleyici boyutu, sürüm ve biçim.'));
    taken.push([l - 4, l + 8]);
  }
  if (ph >= 0 && (l >= 0 || !sections.length)) {
    B.add(ph, b.length - ph, 'hdr', 'UPX PackHeader', 'UPX!', t('Trailer UPX appends to the file: sizes, checksums and the method of the compressed program.', 'UPX’in dosyanın sonuna eklediği kayıt: sıkıştırılmış programın boyutları, sağlamaları ve yöntemi.'));
    taken.push([ph, b.length]);
  }
  // without section headers the LOAD segments are what the file maps: their bytes are segment data, not appended data
  if (!sections.length) {
    taken.sort((x, y) => x[0] - y[0]);
    let done = 0;
    for (const g of loads) {
      const { i } = g;
      let a = Math.max(g.o, done);
      const z = Math.min(b.length, g.o + g.fs);
      done = Math.max(done, z);
      B.group(t(`Segment data · LOAD #${i}`, `Segment verisi · LOAD #${i}`));
      const piece = (x: number, y: number) => y > x && B.add(x, y - x, 'dat', `LOAD #${i}`, by(y - x), t('Bytes of a LOAD segment, mapped into memory as they are; the file has no section headers to say what they hold.', 'Belleğe olduğu gibi eşlenen bir LOAD segmentinin byte’ları; dosyada ne taşıdıklarını söyleyecek bölüm başlığı yok.'));
      for (const [x, y] of taken) {
        if (y <= a || x >= z) continue;
        piece(a, Math.min(x, z));
        a = Math.max(a, y);
      }
      piece(a, z);
    }
  }
  const id = find(b, new TextEncoder().encode('$Id: UPX '), 0, 0x10000);
  const ver = id >= 0 ? r.str(id + 9, 12).split(' ')[0] : undefined;
  if (u >= 0) {
    trait({ kind: 'packer', name: 'UPX', detail: ver, o: u, n: 4, why: t(`“UPX!” is the magic of the UPX packer’s ${u === l ? 'l_info header, right after the program headers' : 'PackHeader at the end of the file'}: the original program is stored compressed and unpacks itself in memory when run.`, `“UPX!”, UPX paketleyicisinin ${u === l ? 'program başlıklarının hemen ardındaki l_info başlığının' : 'dosya sonundaki PackHeader’ının'} imzasıdır: asıl program sıkıştırılmış saklanır ve çalışınca kendini bellekte açar.`) });
  } else if (loose >= 0) {
    trait({ kind: 'packer', name: t('UPX (likely)', 'UPX (olası)'), detail: ver, o: loose, n: 4, why: t('Likely, not proven: “UPX!” is the UPX packer’s magic and the file has no section headers, as UPX output does, but the bytes are not where UPX puts its l_info header (right after the program headers) or its PackHeader (at the end of the file).', 'Olası, kanıtlanmış değil: “UPX!” UPX paketleyicisinin imzası ve dosyada UPX çıktısındaki gibi bölüm başlığı yok, ama bu byte’lar UPX’in l_info başlığını (program başlıklarının hemen ardı) ya da PackHeader’ını (dosya sonu) koyduğu yerde değil.') });
  } else if (!sections.length && Number(h.type) !== 4) {
    // real UPX 5.3.1 output of a 25 KB static program reserves 28 487 byte for 4 096 in the file, so 16 KB, not 64 KB.
    // UPX's first LOAD maps the file from offset 0 with one page of it; a plain .data + .bss segment (an sstripped
    // static binary with a 32 KB buffer) starts past the headers, so only a segment at offset 0 counts
    const g = segs.find((x) => x.type === 1 && x.o === 0 && x.ms > 0x4000 && x.ms > 4 * x.fs);
    if (g) trait({ kind: 'packer', name: t('Packed (likely)', 'Paketlenmiş (olası)'), o: g.q, n: pe, why: t(`Heuristic: there are no section headers and this LOAD segment reserves ${g.ms} byte of memory for ${g.fs} byte of file data, the shape of a stub that unpacks code at run time. Likely, not proven.`, `Sezgisel: bölüm başlığı yok ve bu LOAD segmenti ${g.fs} byte dosya verisi için ${g.ms} byte bellek ayırıyor; kodu çalışma anında açan bir yükleyicinin biçimi. Olası, kanıtlanmış değil.`) });
  }
}

type Seg = { q: number; type: number; f: number; o: number; va: Int; fs: number; ms: number };
type Shdr = { q: number; name: string; type: number; o: number; sz: number; es: number; lk: number };

/** The read-order tour: e_ident, the header, the program headers a loader maps, the entry point, then the section view readelf adds. */
function tour(b: Uint8Array, B: Builder, h: Record<string, Int>, c64: boolean, segs: Seg[], shdrs: Shdr[], total: number, loads: number) {
  const { t } = B;
  const A = c64 ? 8 : 4;
  const [phoff, pe, shoff, se] = ['phoff', 'phentsize', 'shoff', 'shentsize'].map((k) => Number(h[k] ?? 0)) as [number, number, number, number];
  const { phnum, shnum, sx } = elfCounts(b);
  const entry = h.entry ?? 0;
  const le = b[5] !== 2;
  const ty = Number(h.type);
  B.step(0, 4, t('Check the magic 7F 45 4C 46 (0x7F, then “ELF”) at offset 0: this is an ELF file.', '0. ofsetteki 7F 45 4C 46 imzasını (0x7F, ardından “ELF”) denetle: bu bir ELF dosyası.'));
  B.step(4, 2, t(
    `Read EI_CLASS ${b[4]} (${c64 ? '64' : '32'}-bit: addresses and offsets are ${A} bytes) and EI_DATA ${b[5]} (${le ? 'little' : 'big'}-endian). Only now does the reader know how to read every field that follows.`,
    `EI_CLASS ${b[4]} (${c64 ? '64' : '32'} bit: adres ve ofsetler ${A} byte) ve EI_DATA ${b[5]} (${le ? 'little' : 'big'}-endian) değerlerini oku. Okuyucu ardından gelen her alanı nasıl okuyacağını ancak şimdi bilir.`,
  ));
  const hn = (c64 ? 64 : 52) - 16;
  const kind = et(t)[ty] ?? String(ty);
  const mach = EM[Number(h.mach)] ?? String(h.mach);
  const ent = entry ? t(`entry ${hx(entry)}`, `giriş ${hx(entry)}`) : t('no entry point', 'giriş noktası yok');
  const ph = phnum ? t(`program headers at ${hx(phoff)} (${phnum} × ${size(t, pe)})`, `program başlıkları ${hx(phoff)} konumunda (${phnum} × ${size(t, pe)})`) : t('no program headers', 'program başlığı yok');
  const sh = shoff ? t(`section headers at ${hx(shoff)} (${shnum} × ${size(t, se)}), ${sx ? `names in section ${sx}` : 'without names'}`, `bölüm başlıkları ${hx(shoff)} konumunda (${shnum} × ${size(t, se)}), ${sx ? `adlar ${sx}. bölümde` : 'adları yok'}`) : t('no section headers', 'bölüm başlığı yok');
  B.step(16, hn, t(
    `Read the rest of the ${hn + 16}-byte ELF header: type ${kind}, machine ${mach}, ${ent}; ${ph}; ${sh}.`,
    `${hn + 16} byte’lık ELF başlığının kalanını oku: tür ${kind}, makine ${mach}, ${ent}; ${ph}; ${sh}.`,
  ));

  if (phnum !== Number(h.phnum) || shnum !== Number(h.shnum) || sx !== Number(h.shstrndx)) B.step(shoff, se, t(
    `The 16-bit count fields of the header are too small for this file, so the real numbers come from section header 0, at ${hx(shoff)}: ${phnum} program headers, ${shnum} section headers, names in section ${sx}.`,
    `Başlıktaki 16 bitlik sayı alanları bu dosyaya yetmez; gerçek sayılar ${hx(shoff)} konumundaki 0. bölüm başlığından gelir: ${phnum} program başlığı, ${shnum} bölüm başlığı, adlar ${sx}. bölümde.`,
  ));

  if (segs.length) {
    const types = segs.slice(0, 8).map((g) => PT[g.type] ?? hx(g.type)).join(', ') + (segs.length > 8 ? ', …' : '');
    B.step(phoff, total * pe, t(
      `Jump to e_phoff ${hx(phoff)}: the program header table, ${total} × ${size(t, pe)} (${types}). This is all a loader reads to run the file; sections play no part.`,
      `e_phoff’taki ${hx(phoff)} konumuna atla: program başlık tablosu, ${total} × ${size(t, pe)} (${types}). Yükleyicinin dosyayı çalıştırmak için okuduğu yalnızca budur; bölümlerin rolü yoktur.`,
    ));
    const key = segs.filter((g) => g.type === 1 || g.type === 2 || g.type === 3);
    // a single leftover entry is told in full rather than as "the other 1"
    const cap = key.length > TOUR_SEGS + 1 ? TOUR_SEGS : key.length;
    for (const [k, g] of key.entries()) {
      if (k >= cap) break;
      const i = segs.indexOf(g);
      if (g.type === 1) {
        const bss = g.ms > g.fs ? t(` The last ${size(t, g.ms - g.fs)} of memory are zero-filled (.bss).`, ` Belleğin son ${(g.ms - g.fs).toLocaleString('tr')} byte’ı sıfırla doldurulur (.bss).`) : '';
        B.step(g.q, pe, t(
          `Program header ${i}, PT_LOAD ${rwx(g.f)}: map ${size(t, g.fs)} from file offset ${hx(g.o)} to address ${hx(g.va)}, ${size(t, g.ms)} in memory.${bss}`,
          `Program başlığı ${i}, PT_LOAD ${rwx(g.f)}: ${hx(g.o)} dosya ofsetinden ${size(t, g.fs)} veriyi ${hx(g.va)} adresine eşle; bellekte ${size(t, g.ms)}.${bss}`,
        ));
      } else if (g.type === 3) {
        const path = g.o < b.length ? reader(b, le).str(g.o, Math.min(g.fs, 256, b.length - g.o)).replace(/\0+$/, '') : '?';
        B.step(g.q, pe, t(
          `Program header ${i}, PT_INTERP: the dynamic linker’s path sits at file offset ${hx(g.o)}: ${path}. The kernel loads that program too and hands it control first.`,
          `Program başlığı ${i}, PT_INTERP: dinamik bağlayıcının yolu ${hx(g.o)} dosya ofsetinde: ${path}. Çekirdek o programı da yükler ve denetimi önce ona verir.`,
        ));
      } else B.step(g.q, pe, t(
        `Program header ${i}, PT_DYNAMIC: the dynamic linker reads its table of tags (needed libraries, symbol and relocation tables) at file offset ${hx(g.o)}, ${size(t, g.fs)}, address ${hx(g.va)}.`,
        `Program başlığı ${i}, PT_DYNAMIC: dinamik bağlayıcı etiket tablosunu (gereken kütüphaneler, sembol ve yer değiştirme tabloları) ${hx(g.o)} dosya ofsetinde okur: ${size(t, g.fs)}, adres ${hx(g.va)}.`,
      ));
    }
    if (key.length > cap) {
      const rest = key.slice(cap);
      const more = loads - segs.filter((g) => g.type === 1).length;
      const end = more ? phoff + total * pe : rest.at(-1)!.q + pe;
      B.step(rest[0]!.q, end - rest[0]!.q, t(`The other ${rest.length + more} LOAD, INTERP and DYNAMIC entries are read the same way.`, `Kalan ${rest.length + more} LOAD, INTERP ve DYNAMIC kaydı da aynı şekilde okunur.`));
    }
    const homeOf = (x: Int) => (x ? segs.find((g) => g.type === 1 && x >= g.va && BigInt(x) - BigInt(g.va) < g.fs) : undefined);
    const offIn = (g: Seg, x: Int) => Number(BigInt(x) - BigInt(g.va)) + g.o;
    // up to 16 bytes of code, never past the segment's file bytes
    const room = (g: Seg, o: number) => Math.min(16, g.o + g.fs - o, b.length - o);
    const home = homeOf(entry);
    const m = Number(h.mach);
    // e_flags bits 0-1 give the PowerPC64 ABI version; 0 (not given) is ELFv1 on a big-endian file whose entry is in data
    const abi = Number(h.flags) & 3;
    if (home && m === 21 && c64 && (abi === 1 || (abi === 0 && !le && !(home.f & 1)))) {
      const eo = offIn(home, entry);
      const code = eo + 8 <= Math.min(home.o + home.fs, b.length) ? reader(b, le).big(eo) : 0n;
      const there = homeOf(code);
      B.step(eo, Math.min(8, room(home, eo)), t(
        `With the segments mapped, the entry point is ${hx(entry)}, in LOAD #${segs.indexOf(home)}, at file offset ${hx(eo)}. In the PowerPC64 ELFv1 ABI this is a function descriptor, not code: its first 8 bytes hold the address of the code, ${hx(code)}${there ? '' : ', which no LOAD segment of the file holds as stored'}.`,
        `Segmentler eşlenince giriş noktası ${hx(entry)} olur; LOAD #${segs.indexOf(home)} içinde, ${hx(eo)} dosya ofsetinde. PowerPC64 ELFv1 ABI’sinde bu kod değil, bir fonksiyon tanımlayıcısıdır: ilk 8 byte’ı kodun adresini tutar, ${hx(code)}${there ? '' : '; saklandığı haliyle dosyanın hiçbir LOAD segmentinde değil'}.`,
      ));
      if (there) {
        const co = offIn(there, code);
        B.step(co, room(there, co), t(
          `The loader jumps to that code address. It falls in LOAD #${segs.indexOf(there)} (p_vaddr ${hx(there.va)}, p_offset ${hx(there.o)}), so the first instruction is at file offset ${hx(code)} − ${hx(there.va)} + ${hx(there.o)} = ${hx(co)}.`,
          `Yükleyici bu kod adresine atlar. Adres LOAD #${segs.indexOf(there)} içine düşer (p_vaddr ${hx(there.va)}, p_offset ${hx(there.o)}); ilk komut ${hx(code)} − ${hx(there.va)} + ${hx(there.o)} = ${hx(co)} dosya ofsetindedir.`,
        ));
      }
    } else if (home) {
      const odd = (m === 40 || m === 8) && BigInt(entry) & 1n;
      const pc = odd ? BigInt(entry) - 1n : entry;
      const eo = offIn(home, pc);
      const set = m === 40 ? 'Thumb' : 'MIPS16/microMIPS';
      B.step(eo, room(home, eo), t(
        `With the segments mapped, the loader jumps to the entry point ${hx(entry)}.${odd ? ` Its lowest bit is not part of the address: it selects ${set} code, so the code is at ${hx(pc)}.` : ''} It falls in LOAD #${segs.indexOf(home)} (p_vaddr ${hx(home.va)}, p_offset ${hx(home.o)}), so the first instruction is at file offset ${hx(pc)} − ${hx(home.va)} + ${hx(home.o)} = ${hx(eo)}.`,
        `Segmentler eşlenince yükleyici ${hx(entry)} giriş noktasına atlar.${odd ? ` En düşük biti adresin parçası değildir: ${set} kodunu seçer, yani kod ${hx(pc)} adresindedir.` : ''} Bu adres LOAD #${segs.indexOf(home)} içine düşer (p_vaddr ${hx(home.va)}, p_offset ${hx(home.o)}); ilk komut ${hx(pc)} − ${hx(home.va)} + ${hx(home.o)} = ${hx(eo)} dosya ofsetindedir.`,
      ));
    }
  }

  if (!shoff || !se || !shdrs.length) {
    B.step(c64 ? 40 : 32, A, t(
      `e_shoff is ${hx(shoff)}${shoff >= b.length ? ', past what the file holds' : ''}: there is no section header table, so tools see only the segments and the walk ends here.`,
      `e_shoff ${hx(shoff)}${shoff >= b.length ? ', dosyanın sonundan ötede' : ''}: bölüm başlık tablosu yok, araçlar yalnızca segmentleri görür ve okuma burada biter.`,
    ));
    return;
  }
  B.step(shoff, shdrs.length * se, segs.length ? t(
    `A loader stops there, but readelf, linkers and debuggers jump on to e_shoff ${hx(shoff)}: ${shdrs.length} section headers of ${size(t, se)}.`,
    `Yükleyici orada durur, ama readelf, bağlayıcılar ve hata ayıklayıcılar e_shoff’taki ${hx(shoff)} konumuna geçer: ${se} byte’lık ${shdrs.length} bölüm başlığı.`,
  ) : t(
    `With nothing for a loader to map, a linker or readelf goes straight to e_shoff ${hx(shoff)}: ${shdrs.length} section headers of ${size(t, se)}.`,
    `Yükleyicinin eşleyeceği bir şey yok; bağlayıcı ya da readelf doğrudan e_shoff’taki ${hx(shoff)} konumuna gider: ${se} byte’lık ${shdrs.length} bölüm başlığı.`,
  ));
  // SHN_UNDEF (0) means the sections have no names
  const str = sx ? shdrs[sx] : undefined;
  if (str) {
    B.step(str.q, se, t(
      `e_shstrndx is ${sx}: section header ${sx}, at ${hx(str.q)}, describes the string table of section names, at file offset ${hx(str.o)}.`,
      `e_shstrndx değeri ${sx}: ${hx(str.q)} konumundaki ${sx}. bölüm başlığı, bölüm adlarının string tablosunu tanımlar; tablo ${hx(str.o)} dosya ofsetinde.`,
    ));
    const names = shdrs.map((x) => x.name).filter(Boolean);
    const list = names.slice(0, 8).join(', ') + (names.length > 8 ? ', …' : '');
    if (str.sz && str.o < b.length) B.step(str.o, str.sz, t(
      `Read the ${size(t, str.sz)} of ${str.name || '.shstrtab'}: each sh_name is an offset into it, which gives the sections their names (${list}).`,
      `${str.name || '.shstrtab'} içindeki ${size(t, str.sz)} veriyi oku: her sh_name bunun içinde bir ofsettir ve bölümlere adlarını verir (${list}).`,
    ));
  }
  const sym = shdrs.find((x) => x.type === 2) ?? shdrs.find((x) => x.type === 11);
  if (sym && sym.sz && sym.o < b.length) {
    const n = sym.es ? Math.floor(sym.sz / sym.es) : 0;
    const link = shdrs[sym.lk]?.name || '#' + sym.lk;
    B.step(sym.o, sym.sz, t(
      `Last, the symbol table ${sym.name || SHT[sym.type]} at ${hx(sym.o)}: ${n} symbols of ${size(t, sym.es)}, their names in section ${sym.lk} (${link}). ${sym.type === 2 ? 'The symbols were not stripped.' : 'There are only dynamic symbols and no SHT_SYMTAB: the file was probably stripped.'}`,
      `Son olarak ${hx(sym.o)} konumundaki ${sym.name || SHT[sym.type]} sembol tablosu: ${sym.es} byte’lık ${n} sembol; adları ${sym.lk}. bölümde (${link}). ${sym.type === 2 ? 'Semboller ayıklanmamış (strip edilmemiş).' : 'Yalnızca dinamik semboller var, SHT_SYMTAB yok: dosya büyük olasılıkla ayıklanmış (strip).'}`,
    ));
  }
}

const NT_GNU: Record<number, string> = { 1: 'NT_GNU_ABI_TAG', 2: 'NT_GNU_HWCAP', 3: 'NT_GNU_BUILD_ID', 4: 'NT_GNU_GOLD_VERSION', 5: 'NT_GNU_PROPERTY_TYPE_0' };
const ABI_OS: Record<number, string> = { 0: 'Linux', 1: 'GNU/Hurd', 2: 'Solaris', 3: 'FreeBSD' };
const MAX_NOTES = 256;

/** Notes: namesz, descsz, type, then the owner name and the descriptor, each ending on a multiple of `al` bytes. */
function notes(r: Reader, B: Builder, o: number, z: number, al: number, trait: (x: Trait) => void) {
  const { t } = B;
  const pad = (x: number) => Math.ceil(x / al) * al;
  let p = o;
  for (let i = 0; p + 12 <= z; i++) {
    if (i >= MAX_NOTES) {
      B.group(t('More notes', 'Diğer notlar'));
      B.add(p, z - p, 'dat', t('More notes', 'Diğer notlar'), by(z - p), t(`Notes past the first ${MAX_NOTES} of a section or segment are not read one by one.`, `Bir bölümün ya da segmentin ilk ${MAX_NOTES} notundan sonrakiler tek tek okunmaz.`));
      break;
    }
    const ns = r.u32(p);
    const ds = r.u32(p + 4);
    const type = r.u32(p + 8);
    // the alignment counts from the start of the note, so the name alone is not padded to `al`
    const d = p + pad(12 + ns);
    const owner = r.str(p + 12, Math.min(ns, 64, z - p - 12)).replace(/\0+$/, '');
    const label = owner === 'GNU' ? NT_GNU[type] : owner === 'Go' && type === 4 ? 'Go build ID' : undefined;
    const fits = d + ds <= z;
    B.group(t('Note · ', 'Not · ') + owner + ' · ' + (label ?? type));
    B.add(p, 4, 'len', 'n_namesz', by(ns), t('Length of the owner name, including its NUL.', 'Sahip adının NUL dahil uzunluğu.'));
    B.add(p + 4, 4, 'len', 'n_descsz', by(ds), t('Length of the descriptor after the name.', 'Addan sonraki tanımlayıcının uzunluğu.'));
    if (!fits) B.bad(d + ds > r.len);
    B.add(p + 8, 4, 'hdr', 'n_type', type + (label ? ' · ' + label : ''), t('Meaning of the descriptor; each owner name has its own numbering.', 'Tanımlayıcının anlamı; her sahip adının kendi numaralandırması vardır.'));
    if (!fits) break;
    if (d > p + 12) B.add(p + 12, d - p - 12, 'str', 'n_name', owner, t('Owner of the note, NUL-terminated and padded.', 'Notun sahibi; NUL ile biter ve dolgulanır.'));
    const dn = Math.min(pad(ds), z - d);
    if (!ds) {
      p = d;
      continue;
    }
    if (label === 'NT_GNU_BUILD_ID') {
      const id = Array.from({ length: Math.min(ds, 64) }, (_, k) => r.u8(d + k).toString(16).padStart(2, '0')).join('');
      B.add(d, dn, 'hdr', t('Build ID', 'Derleme kimliği'), id, t('Unique ID the linker computed over the output; matches the file to its separate debug symbols.', 'Bağlayıcının çıktı üzerinden hesapladığı benzersiz kimlik; dosyayı ayrı hata ayıklama sembolleriyle eşleştirir.'));
      trait({ kind: 'debug', name: 'GNU build ID', detail: id, o: d, n: ds, why: t('An NT_GNU_BUILD_ID note: the linker hashed the output into this ID so debuggers can find the matching debug symbols.', 'NT_GNU_BUILD_ID notu: bağlayıcı çıktıyı bu kimliğe özetledi; hata ayıklayıcılar eşleşen sembolleri bununla bulur.') });
    } else if (label === 'NT_GNU_ABI_TAG' && ds >= 16) {
      B.add(d, dn, 'hdr', t('ABI tag', 'ABI etiketi'), (ABI_OS[r.u32(d)] ?? r.u32(d)) + ' ' + [4, 8, 12].map((k) => r.u32(d + k)).join('.'), t('Operating system and the oldest kernel version the C library supports.', 'İşletim sistemi ve C kütüphanesinin desteklediği en eski çekirdek sürümü.'));
    } else if (label === 'NT_GNU_GOLD_VERSION' || label === 'Go build ID') {
      const s = r.str(d, Math.min(ds, 256)).replace(/\0+$/, '');
      B.add(d, dn, 'str', label === 'Go build ID' ? label : t('gold version', 'gold sürümü'), s);
      if (label === 'Go build ID') trait({ kind: 'debug', name: label, detail: s.slice(0, 40), o: d, n: ds, why: t('A note owned by “Go” with type 4 holds the build ID the Go linker writes; only the Go toolchain emits it.', '“Go” sahipli, 4 türündeki not Go bağlayıcısının yazdığı derleme kimliğini taşır; yalnızca Go araç zinciri bunu üretir.') });
      else trait({ kind: 'linker', name: 'gold', detail: s.replace(/^gold /, ''), o: d, n: ds, why: t('An NT_GNU_GOLD_VERSION note: the GNU gold linker records its version this way.', 'NT_GNU_GOLD_VERSION notu: GNU gold bağlayıcısı sürümünü böyle kaydeder.') });
    } else B.add(d, dn, 'dat', t('Descriptor', 'Tanımlayıcı'), by(ds));
    p = d + pad(ds);
  }
}
