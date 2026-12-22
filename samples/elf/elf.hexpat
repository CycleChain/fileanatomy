// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description ELF
#pragma MIME application/x-elf
#pragma endian little

// ELF object file: e_ident, ELF header, program headers (segments) and
// section headers (sections). Spec: https://refspecs.linuxfoundation.org/elf/gabi4+/contents.html
// Byte order follows EI_DATA at runtime; the pragma is only the default.

import std.mem;
import std.core;

enum EI_CLASS : u8 {
    ELF32 = 1,
    ELF64 = 2
};

enum EI_DATA : u8 {
    LSB = 1,
    MSB = 2
};

enum OS_ABI : u8 {
    SYSTEM_V = 0,
    HP_UX = 1,
    NETBSD = 2,
    LINUX = 3,
    SOLARIS = 6,
    AIX = 7,
    IRIX = 8,
    FREEBSD = 9,
    OPENBSD = 12,
    ARM = 97,
    STANDALONE = 255
};

enum ET : u16 {
    NONE = 0,
    REL = 1,
    EXEC = 2,
    DYN = 3,
    CORE = 4
};

enum EM : u16 {
    NONE = 0,
    SPARC = 2,
    X86 = 3,
    MIPS = 8,
    POWERPC = 20,
    POWERPC64 = 21,
    S390 = 22,
    ARM = 40,
    SPARCV9 = 43,
    X86_64 = 62,
    AARCH64 = 183,
    RISCV = 243,
    BPF = 247,
    LOONGARCH = 258,
    ALPHA = 0x9026
};

enum PT : u32 {
    NULL = 0,
    LOAD = 1,
    DYNAMIC = 2,
    INTERP = 3,
    NOTE = 4,
    SHLIB = 5,
    PHDR = 6,
    TLS = 7,
    GNU_EH_FRAME = 0x6474E550,
    GNU_STACK = 0x6474E551,
    GNU_RELRO = 0x6474E552,
    GNU_PROPERTY = 0x6474E553
};

enum SHT : u32 {
    NULL = 0,
    PROGBITS = 1,
    SYMTAB = 2,
    STRTAB = 3,
    RELA = 4,
    HASH = 5,
    DYNAMIC = 6,
    NOTE = 7,
    NOBITS = 8,
    REL = 9,
    SHLIB = 10,
    DYNSYM = 11,
    INIT_ARRAY = 14,
    FINI_ARRAY = 15,
    PREINIT_ARRAY = 16,
    GROUP = 17,
    SYMTAB_SHNDX = 18,
    GNU_HASH = 0x6FFFFFF6,
    VERDEF = 0x6FFFFFFD,
    VERNEED = 0x6FFFFFFE,
    VERSYM = 0x6FFFFFFF
};

bitfield PF {
    X : 1;
    W : 1;
    R : 1;
    padding : 29;
};

struct Ident {
    char magic[4] [[comment("0x7F followed by ASCII ELF"), color("E06C75")]];
    EI_CLASS ei_class [[comment("1 = 32-bit, 2 = 64-bit addresses and offsets")]];
    EI_DATA ei_data [[comment("Byte order of every multi-byte field that follows")]];
    u8 ei_version;
    OS_ABI ei_osabi;
    u8 ei_abiversion;
    padding[7];
};

struct Header<Addr> {
    ET e_type;
    EM e_machine [[comment("Target processor architecture")]];
    u32 e_version;
    Addr e_entry [[comment("Virtual address where execution starts; PowerPC64 ELFv1: a function descriptor; ARM: bit 0 selects Thumb")]];
    Addr e_phoff [[comment("File offset of the program header table")]];
    Addr e_shoff [[comment("File offset of the section header table")]];
    u32 e_flags [[comment("Architecture-specific flags")]];
    u16 e_ehsize;
    u16 e_phentsize;
    u16 e_phnum;
    u16 e_shentsize;
    u16 e_shnum;
    u16 e_shstrndx [[comment("Index of the section holding section names (.shstrtab)")]];
};

// ELF32 keeps p_flags near the end
struct ProgramHeader32 {
    PT p_type;
    u32 p_offset [[comment("Start of the segment in the file")]];
    u32 p_vaddr [[comment("Virtual address it is mapped to")]];
    u32 p_paddr;
    u32 p_filesz;
    u32 p_memsz [[comment("If larger than p_filesz, the rest is zero-filled (.bss)")]];
    PF p_flags [[comment("Read, write, execute permissions")]];
    u32 p_align;
};

// ELF64 moves p_flags right after p_type for alignment
struct ProgramHeader64 {
    PT p_type;
    PF p_flags [[comment("Read, write, execute permissions")]];
    u64 p_offset [[comment("Start of the segment in the file")]];
    u64 p_vaddr [[comment("Virtual address it is mapped to")]];
    u64 p_paddr;
    u64 p_filesz;
    u64 p_memsz [[comment("If larger than p_filesz, the rest is zero-filled (.bss)")]];
    u64 p_align;
};

struct SectionHeader<Addr, auto StrOff> {
    u32 sh_name [[comment("Offset of the section name inside .shstrtab")]];
    SHT sh_type;
    Addr sh_flags [[comment("1 = W writable, 2 = A occupies memory, 4 = X executable, 0x10 = M merge, 0x20 = S strings, 0x40 = I info link, 0x80 = L link order, 0x100 = O OS-specific, 0x200 = G group, 0x400 = T TLS, 0x800 = C compressed")]];
    Addr sh_addr;
    Addr sh_offset;
    Addr sh_size;
    u32 sh_link;
    u32 sh_info;
    Addr sh_addralign;
    Addr sh_entsize [[comment("Size of one entry for table sections")]];

    if (StrOff != 0)
        char name[while(std::mem::read_unsigned($, 1) != 0x00)] @ StrOff + sh_name;

    if (sh_type == SHT::STRTAB && sh_size > 0)
        char strings[sh_size] @ sh_offset [[color("98C379")]];
    else if (sh_type != SHT::NULL && sh_type != SHT::NOBITS && sh_size > 0)
        u8 data[sh_size] @ sh_offset [[sealed, color("61AFEF")]];
};

struct ELF {
    Ident e_ident;
    auto order = e_ident.ei_data == EI_DATA::MSB ? std::mem::Endian::Big : std::mem::Endian::Little;
    std::core::set_endian(order);

    if (e_ident.ei_class == EI_CLASS::ELF64) {
        Header<u64> header;
        // extended numbering: counts that do not fit 16 bits are in section header 0
        auto phnum64 = u32(header.e_phnum);
        auto shnum64 = u64(header.e_shnum);
        auto strndx64 = u32(header.e_shstrndx);
        if (header.e_shoff != 0 && header.e_shentsize != 0) {
            if (header.e_phnum == 0xFFFF)
                phnum64 = std::mem::read_unsigned(header.e_shoff + 44, 4, order);
            if (header.e_shnum == 0)
                shnum64 = std::mem::read_unsigned(header.e_shoff + 32, 8, order);
            if (header.e_shstrndx == 0xFFFF)
                strndx64 = std::mem::read_unsigned(header.e_shoff + 40, 4, order);
        }
        if (header.e_phoff != 0 && phnum64 > 0)
            ProgramHeader64 program_headers[phnum64] @ header.e_phoff;
        auto str_off64 = 0;
        if (strndx64 < shnum64)
            str_off64 = std::mem::read_unsigned(header.e_shoff + strndx64 * header.e_shentsize + 24, 8, order);
        if (header.e_shoff != 0 && shnum64 > 0)
            SectionHeader<u64, str_off64> section_headers[shnum64] @ header.e_shoff;
    } else {
        Header<u32> header;
        // extended numbering: counts that do not fit 16 bits are in section header 0
        auto phnum32 = u32(header.e_phnum);
        auto shnum32 = u64(header.e_shnum);
        auto strndx32 = u32(header.e_shstrndx);
        if (header.e_shoff != 0 && header.e_shentsize != 0) {
            if (header.e_phnum == 0xFFFF)
                phnum32 = std::mem::read_unsigned(header.e_shoff + 28, 4, order);
            if (header.e_shnum == 0)
                shnum32 = std::mem::read_unsigned(header.e_shoff + 20, 4, order);
            if (header.e_shstrndx == 0xFFFF)
                strndx32 = std::mem::read_unsigned(header.e_shoff + 24, 4, order);
        }
        if (header.e_phoff != 0 && phnum32 > 0)
            ProgramHeader32 program_headers[phnum32] @ header.e_phoff;
        auto str_off32 = 0;
        if (strndx32 < shnum32)
            str_off32 = std::mem::read_unsigned(header.e_shoff + strndx32 * header.e_shentsize + 16, 4, order);
        if (header.e_shoff != 0 && shnum32 > 0)
            SectionHeader<u32, str_off32> section_headers[shnum32] @ header.e_shoff;
    }
};

ELF file @ 0x00;
