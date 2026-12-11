import { by, hx, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Bit, Builder, Spec } from '../core/model';

const et = (t: T): Record<number, string> => ({ 0: 'NONE', 1: t('REL · relocatable object', 'REL · yeniden konumlanabilir nesne'), 2: t('EXEC · executable', 'EXEC · çalıştırılabilir'), 3: t('DYN · shared object or PIE', 'DYN · paylaşımlı nesne ya da PIE'), 4: t('CORE · core dump', 'CORE · bellek dökümü') });
const EM: Record<number, string> = { 3: 'x86', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC64', 40: 'ARM', 62: 'x86-64', 183: 'AArch64', 243: 'RISC-V', 247: 'BPF', 258: 'LoongArch' };
const PT: Record<number, string> = { 0: 'NULL', 1: 'LOAD', 2: 'DYNAMIC', 3: 'INTERP', 4: 'NOTE', 6: 'PHDR', 7: 'TLS', 0x6474e550: 'GNU_EH_FRAME', 0x6474e551: 'GNU_STACK', 0x6474e552: 'GNU_RELRO', 0x6474e553: 'GNU_PROPERTY' };
const SHT: Record<number, string> = { 0: 'NULL', 1: 'PROGBITS', 2: 'SYMTAB', 3: 'STRTAB', 4: 'RELA', 5: 'HASH', 6: 'DYNAMIC', 7: 'NOTE', 8: 'NOBITS', 9: 'REL', 11: 'DYNSYM', 14: 'INIT_ARRAY', 15: 'FINI_ARRAY', 0x6ffffff6: 'GNU_HASH', 0x6ffffffe: 'VERNEED', 0x6fffffff: 'VERSYM' };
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
const shFlags = (x: Int) => {
  const f = Number(x);
  return (f & 1 ? 'W' : '') + (f & 2 ? 'A' : '') + (f & 4 ? 'X' : '') || '0';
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
const MAX_SECTIONS = 512;

export function elf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const SEC = sectionDesc(t);
  const c64 = b[4] === 2;
  const A = c64 ? 8 : 4;
  const r = reader(b, b[5] !== 2);
  const entries = (x: Int) => x + t(' entries', ' kayıt');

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
    ['entry', A, 'len', 'e_entry', hx, t('Virtual address where execution starts.', 'Çalışmanın başladığı sanal adres.')],
    ['phoff', A, 'len', 'e_phoff', hx, t('File offset of the program header table.', 'Program başlık tablosunun dosya ofseti.')],
    ['shoff', A, 'len', 'e_shoff', hx, t('File offset of the section header table.', 'Bölüm başlık tablosunun dosya ofseti.')],
    ['flags', 4, 'hdr', 'e_flags', hx, t('Architecture-specific flags.', 'Mimariye özgü bayraklar.')],
    ['ehsize', 2, 'len', 'e_ehsize', by],
    ['phentsize', 2, 'len', 'e_phentsize', by],
    ['phnum', 2, 'len', 'e_phnum', entries],
    ['shentsize', 2, 'len', 'e_shentsize', by],
    ['shnum', 2, 'len', 'e_shnum', entries],
    ['shstrndx', 2, 'hdr', 'e_shstrndx', undefined, t('Index of the string table that holds section names.', 'Bölüm adlarını tutan string tablosunun indeksi.')],
  ]);

  // the header, either table or a section's data running past the end of the file: it was cut
  const tables = h._end - 16 < (c64 ? 48 : 36) ? [b.length + 1] : [Number(h.phoff) + Number(h.phnum) * Number(h.phentsize), Number(h.shoff) ? Number(h.shoff) + Number(h.shnum) * Number(h.shentsize) : 0];
  const phoff = Number(h.phoff);
  const pe = Number(h.phentsize);
  const phnum = Math.min(Number(h.phnum), MAX_PROGRAM_HEADERS);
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
    seq(r, B, head._end, c64 ? [...rest, align] : [align]);
  }

  const shoff = Number(h.shoff);
  const se = Number(h.shentsize);
  const shnum = Math.min(Number(h.shnum), MAX_SECTIONS);
  const sections: [number, number, string, number][] = [];
  if (shoff && se) {
    const at = (i: number) => shoff + i * se;
    let strtab = 0;
    const sq = at(Number(h.shstrndx));
    if (sq + (c64 ? 32 : 20) <= b.length) strtab = Number(c64 ? r.big(sq + 24) : r.u32(sq + 16));
    const nameAt = (o: number) => {
      if (!strtab) return '';
      let e = strtab + o;
      let s = '';
      while (e < b.length && b[e] && s.length < 64) s += String.fromCharCode(b[e++]!);
      return s;
    };
    for (let i = 0; i < shnum; i++) {
      const q = at(i);
      if (q + se > b.length) break;
      const n = nameAt(r.u32(q));
      B.group(t(`Section header #${i}`, `Bölüm başlığı #${i}`) + (n ? ' · ' + n : ''));
      const head = seq(r, B, q, [
        ['nm', 4, 'str', 'sh_name', (x) => x + (n ? ' → ' + n : ''), t('Offset of the section name inside .shstrtab.', 'Bölüm adının .shstrtab içindeki ofseti.')],
        ['t', 4, 'hdr', 'sh_type', (x) => SHT[Number(x)] ?? hx(x)],
        ['f', A, 'hdr', 'sh_flags', shFlags, t('W writable, A occupies memory, X executable.', 'W yazılabilir, A bellekte yer kaplar, X çalıştırılabilir.')],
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
      if (type !== 8 && type !== 0 && Number(v.sz) > 0) sections.push([Number(v.o), Number(v.sz), n || '#' + i, type]);
    }
  }
  if (Math.max(...tables, ...sections.map(([o, n]) => o + n)) > b.length) B.short(b.length);
  for (const [o, n, sec, type] of sections) {
    B.group(t('Section contents · ', 'Bölüm içeriği · ') + sec);
    const val = type === 3 ? r.str(o, n).split('\0').filter(Boolean).join(' · ') : by(n);
    B.add(o, n, type === 3 ? 'str' : 'dat', sec, val, SEC[sec] ?? (SHT[type] ?? t('Unknown', 'Bilinmeyen')) + t(' section.', ' türünde bölüm.'));
  }
}
