// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Mach-O
#pragma MIME application/x-mach-binary
#pragma endian little

import std.mem;
import std.io;
import std.core;

// Mach-O: https://github.com/apple-oss-distributions/xnu/blob/main/EXTERNAL_HEADERS/mach-o/loader.h
// Code signature: https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/kern/cs_blobs.h
// Covers little-endian 32- and 64-bit files; the code signature is always big-endian.

fn is64() {
    return std::mem::read_unsigned(0x00, 4) == 0xFEEDFACF;
};

fn format_version(u32 v) {
    return std::format("{}.{}.{}", v >> 16, (v >> 8) & 0xFF, v & 0xFF);
};

fn format_prot(u32 p) {
    str r = "-";
    str w = "-";
    str x = "-";
    if (p & 1) r = "r";
    if (p & 2) w = "w";
    if (p & 4) x = "x";
    return r + w + x;
};

enum CpuType : u32 {
    X86 = 7,
    X86_64 = 0x01000007,
    ARM = 12,
    ARM64 = 0x0100000C,
    ARM64_32 = 0x0200000C,
    PowerPC = 18,
    PowerPC64 = 0x01000012
};

enum FileType : u32 {
    Object = 1,
    Execute = 2,
    FvmLib = 3,
    Core = 4,
    Preload = 5,
    Dylib = 6,
    Dylinker = 7,
    Bundle = 8,
    DylibStub = 9,
    Dsym = 10,
    KextBundle = 11,
    Fileset = 12
};

enum LoadCommandType : u32 {
    Segment = 0x1,
    Symtab = 0x2,
    Symseg = 0x3,
    Thread = 0x4,
    UnixThread = 0x5,
    Dysymtab = 0xB,
    LoadDylib = 0xC,
    IdDylib = 0xD,
    LoadDylinker = 0xE,
    IdDylinker = 0xF,
    Segment64 = 0x19,
    Uuid = 0x1B,
    CodeSignature = 0x1D,
    SegmentSplitInfo = 0x1E,
    LazyLoadDylib = 0x20,
    EncryptionInfo = 0x21,
    DyldInfo = 0x22,
    VersionMinMacOSX = 0x24,
    VersionMinIPhoneOS = 0x25,
    FunctionStarts = 0x26,
    DyldEnvironment = 0x27,
    DataInCode = 0x29,
    SourceVersion = 0x2A,
    DylibCodeSignDrs = 0x2B,
    EncryptionInfo64 = 0x2C,
    LinkerOption = 0x2D,
    LinkerOptimizationHint = 0x2E,
    VersionMinTvOS = 0x2F,
    VersionMinWatchOS = 0x30,
    Note = 0x31,
    BuildVersion = 0x32,
    AtomInfo = 0x36,
    LoadWeakDylib = 0x80000018,
    Rpath = 0x8000001C,
    ReexportDylib = 0x8000001F,
    DyldInfoOnly = 0x80000022,
    LoadUpwardDylib = 0x80000023,
    Main = 0x80000028,
    DyldExportsTrie = 0x80000033,
    DyldChainedFixups = 0x80000034,
    FilesetEntry = 0x80000035
};

enum SectionType : u8 {
    Regular = 0,
    Zerofill = 1,
    CStringLiterals = 2,
    FourByteLiterals = 3,
    EightByteLiterals = 4,
    LiteralPointers = 5,
    NonLazySymbolPointers = 6,
    LazySymbolPointers = 7,
    SymbolStubs = 8,
    ModInitFuncPointers = 9,
    ModTermFuncPointers = 10,
    Coalesced = 11,
    GbZerofill = 12,
    Interposing = 13,
    SixteenByteLiterals = 14,
    DtraceDof = 15,
    LazyDylibSymbolPointers = 16,
    ThreadLocalRegular = 17,
    ThreadLocalZerofill = 18,
    ThreadLocalVariables = 19,
    ThreadLocalVariablePointers = 20,
    ThreadLocalInitFunctionPointers = 21,
    InitFuncOffsets = 22
};

enum Platform : u32 {
    MacOS = 1,
    IOS = 2,
    TvOS = 3,
    WatchOS = 4,
    BridgeOS = 5,
    MacCatalyst = 6,
    IOSSimulator = 7,
    TvOSSimulator = 8,
    WatchOSSimulator = 9,
    DriverKit = 10,
    VisionOS = 11,
    VisionOSSimulator = 12
};

enum Tool : u32 {
    Clang = 1,
    Swift = 2,
    LD = 3,
    LLD = 4
};

enum ChainedImportFormat : u32 {
    Import = 1,
    ImportAddend = 2,
    ImportAddend64 = 3
};

enum CsMagic : u32 {
    Requirement = 0xFADE0C00,
    Requirements = 0xFADE0C01,
    CodeDirectory = 0xFADE0C02,
    EmbeddedSignature = 0xFADE0CC0,
    EmbeddedEntitlements = 0xFADE7171,
    EmbeddedDerEntitlements = 0xFADE7172,
    BlobWrapper = 0xFADE0B01
};

enum CsSlot : u32 {
    CodeDirectory = 0,
    InfoSlot = 1,
    Requirements = 2,
    ResourceDir = 3,
    Application = 4,
    Entitlements = 5,
    DerEntitlements = 7,
    AlternateCodeDirectory0 = 0x1000,
    AlternateCodeDirectory1 = 0x1001,
    AlternateCodeDirectory2 = 0x1002,
    AlternateCodeDirectory3 = 0x1003,
    AlternateCodeDirectory4 = 0x1004,
    Signature = 0x10000,
    Identification = 0x10001,
    Ticket = 0x10002
};

enum CsHashType : u8 {
    SHA1 = 1,
    SHA256 = 2,
    SHA256Truncated = 3,
    SHA384 = 4
};

bitfield HeaderFlags {
    noundefs : 1;
    incrlink : 1;
    dyldlink : 1;
    bindatload : 1;
    prebound : 1;
    split_segs : 1;
    lazy_init : 1;
    twolevel : 1;
    force_flat : 1;
    nomultidefs : 1;
    nofixprebinding : 1;
    prebindable : 1;
    allmodsbound : 1;
    subsections_via_symbols : 1;
    canonical : 1;
    weak_defines : 1;
    binds_to_weak : 1;
    allow_stack_execution : 1;
    root_safe : 1;
    setuid_safe : 1;
    no_reexported_dylibs : 1;
    pie : 1;
    dead_strippable_dylib : 1;
    has_tlv_descriptors : 1;
    no_heap_execution : 1;
    app_extension_safe : 1;
    nlist_outofsync_with_dyldinfo : 1;
    sim_support : 1;
    reserved : 3;
    dylib_in_cache : 1;
};

bitfield RelocInfo {
    symbolnum : 24 [[comment("Symbol index if extern, else section number")]];
    pcrel : 1;
    length : 2 [[comment("0 byte, 1 word, 2 long, 3 quad")]];
    is_extern : 1;
    r_type : 4;
};

struct RelocationInfo {
    s32 r_address;
    RelocInfo r_info;
};

struct MachHeader {
    u32 magic [[comment("0xFEEDFACF: 64-bit, 0xFEEDFACE: 32-bit"), color("FF6060")]];
    CpuType cputype [[comment("Target processor architecture")]];
    u32 cpusubtype [[comment("CPU variant; top byte holds capability bits")]];
    FileType filetype;
    u32 ncmds [[comment("Number of load commands after the header")]];
    u32 sizeofcmds [[comment("Total size of all load commands")]];
    HeaderFlags flags;
    if (is64())
        u32 reserved [[comment("Padding to 8-byte alignment; 64-bit only")]];
} [[color("4080E0")]];

struct Section64 {
    char sectname[16];
    char segname[16];
    u64 addr [[comment("Virtual address of the section")]];
    u64 size;
    u32 offset [[comment("File offset of the data; 0 for zero-fill sections")]];
    u32 align [[comment("Alignment as a power of two")]];
    u32 reloff;
    u32 nreloc;
    SectionType sect_type;
    u8 attributes[3] [[comment("S_ATTR_* bits (upper 24 bits of flags)")]];
    u32 reserved1 [[comment("Indirect symbol table index for stub and pointer sections")]];
    u32 reserved2 [[comment("Stub size for __stubs")]];
    u32 reserved3;
    auto zerofill = sect_type == SectionType::Zerofill || sect_type == SectionType::GbZerofill || sect_type == SectionType::ThreadLocalZerofill;
    if (offset != 0 && !zerofill)
        u8 data[size] @ offset [[color("60C060")]];
    if (nreloc != 0)
        RelocationInfo relocations[nreloc] @ reloff;
};

struct Section32 {
    char sectname[16];
    char segname[16];
    u32 addr;
    u32 size;
    u32 offset;
    u32 align;
    u32 reloff;
    u32 nreloc;
    SectionType sect_type;
    u8 attributes[3];
    u32 reserved1;
    u32 reserved2;
    auto zerofill = sect_type == SectionType::Zerofill || sect_type == SectionType::GbZerofill || sect_type == SectionType::ThreadLocalZerofill;
    if (offset != 0 && !zerofill)
        u8 data[size] @ offset [[color("60C060")]];
    if (nreloc != 0)
        RelocationInfo relocations[nreloc] @ reloff;
};

struct SegmentCommand64 {
    char segname[16] [[comment("Segment name such as __TEXT, NUL-padded")]];
    u64 vmaddr [[comment("Virtual address the segment is mapped at")]];
    u64 vmsize;
    u64 fileoff [[comment("File offset of the segment data")]];
    u64 filesize;
    u32 maxprot [[format("format_prot")]];
    u32 initprot [[format("format_prot")]];
    u32 nsects;
    u32 flags;
    Section64 sections[nsects];
};

struct SegmentCommand32 {
    char segname[16];
    u32 vmaddr;
    u32 vmsize;
    u32 fileoff;
    u32 filesize;
    u32 maxprot [[format("format_prot")]];
    u32 initprot [[format("format_prot")]];
    u32 nsects;
    u32 flags;
    Section32 sections[nsects];
};

struct Nlist {
    u32 n_strx [[comment("Index of the name in the string table")]];
    u8 n_type [[comment("0xE0 STAB, 0x10 PEXT, 0x0E type (0 UNDF, 2 ABS, 0xE SECT), 0x01 EXT")]];
    u8 n_sect [[comment("1-based section number, 0 = NO_SECT")]];
    u16 n_desc;
    if (is64())
        u64 n_value;
    else
        u32 n_value;
};

struct SymtabCommand {
    u32 symoff [[comment("File offset of the nlist table")]];
    u32 nsyms;
    u32 stroff [[comment("File offset of the string table")]];
    u32 strsize;
    if (nsyms != 0)
        Nlist symbols[nsyms] @ symoff [[color("C080E0")]];
    if (strsize != 0)
        char strings[strsize] @ stroff [[comment("NUL-separated symbol names")]];
};

struct DysymtabCommand {
    u32 ilocalsym;
    u32 nlocalsym;
    u32 iextdefsym;
    u32 nextdefsym;
    u32 iundefsym;
    u32 nundefsym;
    u32 tocoff;
    u32 ntoc;
    u32 modtaboff;
    u32 nmodtab;
    u32 extrefsymoff;
    u32 nextrefsyms;
    u32 indirectsymoff [[comment("Indirect symbol table used by stubs and GOT entries")]];
    u32 nindirectsyms;
    u32 extreloff;
    u32 nextrel;
    u32 locreloff;
    u32 nlocrel;
    if (nindirectsyms != 0)
        u32 indirect_symbols[nindirectsyms] @ indirectsymoff;
    if (nextrel != 0)
        RelocationInfo external_relocations[nextrel] @ extreloff;
    if (nlocrel != 0)
        RelocationInfo local_relocations[nlocrel] @ locreloff;
};

// LC_LOAD_DYLINKER, LC_ID_DYLINKER, LC_DYLD_ENVIRONMENT, LC_RPATH
struct LcStrCommand {
    auto end = $ - 8 + parent.cmdsize;
    u32 name_offset [[comment("Offset of the string from the start of the command")]];
    if (name_offset > 12)
        padding[name_offset - 12];
    char name[while($ < end && std::mem::read_unsigned($, 1) != 0)];
};

struct DylibCommand {
    auto end = $ - 8 + parent.cmdsize;
    u32 name_offset [[comment("Offset of the install name from the start of the command")]];
    u32 timestamp;
    u32 current_version [[format("format_version")]];
    u32 compatibility_version [[format("format_version")]];
    if (name_offset > 24)
        padding[name_offset - 24];
    char name[while($ < end && std::mem::read_unsigned($, 1) != 0)];
};

struct BuildToolVersion {
    Tool tool;
    u32 version [[format("format_version")]];
};

struct BuildVersionCommand {
    Platform platform;
    u32 minos [[format("format_version"), comment("Minimum OS version")]];
    u32 sdk [[format("format_version")]];
    u32 ntools;
    BuildToolVersion tools[ntools];
};

struct VersionMinCommand {
    u32 version [[format("format_version")]];
    u32 sdk [[format("format_version")]];
};

struct EntryPointCommand {
    u64 entryoff [[comment("File offset of main()")]];
    u64 stacksize [[comment("0 = default stack size")]];
};

struct LinkeditDataCommand {
    u32 dataoff [[comment("File offset of the data inside __LINKEDIT")]];
    u32 datasize;
    if (datasize != 0)
        u8 data[datasize] @ dataoff;
};

struct ChainedFixupsHeader {
    u32 fixups_version;
    u32 starts_offset;
    u32 imports_offset;
    u32 symbols_offset;
    u32 imports_count [[comment("Number of imported symbols dyld binds")]];
    ChainedImportFormat imports_format;
    u32 symbols_format [[comment("0 = uncompressed, 1 = zlib")]];
};

struct ChainedFixupsCommand {
    u32 dataoff;
    u32 datasize;
    if (datasize >= 28) {
        ChainedFixupsHeader header @ dataoff;
        u8 chains[datasize - 28] @ dataoff + 28;
    }
};

struct DyldInfoCommand {
    u32 rebase_off;
    u32 rebase_size;
    u32 bind_off;
    u32 bind_size;
    u32 weak_bind_off;
    u32 weak_bind_size;
    u32 lazy_bind_off;
    u32 lazy_bind_size;
    u32 export_off;
    u32 export_size;
    if (rebase_size != 0) u8 rebase[rebase_size] @ rebase_off;
    if (bind_size != 0) u8 bind[bind_size] @ bind_off;
    if (weak_bind_size != 0) u8 weak_bind[weak_bind_size] @ weak_bind_off;
    if (lazy_bind_size != 0) u8 lazy_bind[lazy_bind_size] @ lazy_bind_off;
    if (export_size != 0) u8 export_trie[export_size] @ export_off;
};

struct EncryptionInfoCommand {
    u32 cryptoff;
    u32 cryptsize;
    u32 cryptid [[comment("0 = not encrypted")]];
};

struct EncryptionInfoCommand64 {
    u32 cryptoff;
    u32 cryptsize;
    u32 cryptid [[comment("0 = not encrypted")]];
    u32 pad;
};

struct NoteCommand {
    char data_owner[16];
    u64 offset;
    u64 size;
};

// Code signature blobs: every field is big-endian.
struct CsBlob {
    auto start = $;
    be CsMagic magic;
    be u32 length [[comment("Blob length including magic and length")]];
    if (magic == CsMagic::CodeDirectory) {
        be u32 version;
        be u32 flags [[comment("0x2 ad-hoc, 0x10000 hardened runtime, 0x20000 linker-signed")]];
        be u32 hash_offset [[comment("Offset of code slot 0")]];
        be u32 ident_offset;
        be u32 n_special_slots;
        be u32 n_code_slots [[comment("One hash per page up to code_limit")]];
        be u32 code_limit;
        u8 hash_size;
        CsHashType hash_type;
        u8 platform;
        u8 page_size_log2;
        be u32 spare2;
        if (version >= 0x20100) be u32 scatter_offset;
        if (version >= 0x20200) be u32 team_offset;
        if (version >= 0x20300) {
            be u32 spare3;
            be u64 code_limit_64;
        }
        if (version >= 0x20400) {
            be u64 exec_seg_base;
            be u64 exec_seg_limit;
            be u64 exec_seg_flags [[comment("1 = main binary")]];
        }
        if (version >= 0x20500) {
            be u32 runtime;
            be u32 pre_encrypt_offset;
        }
        if (version >= 0x20600) {
            u8 linkage_hash_type;
            u8 linkage_application_type;
            be u16 linkage_application_sub_type;
            be u32 linkage_offset;
            be u32 linkage_size;
        }
        if ($ < start + ident_offset)
            padding[start + ident_offset - $];
        char identifier[while($ < start + length && std::mem::read_unsigned($, 1) != 0)] [[comment("Signing identifier")]];
        u8 identifier_nul;
        auto hashes_start = start + hash_offset - n_special_slots * hash_size;
        if ($ < hashes_start)
            padding[hashes_start - $];
        u8 hashes[(n_special_slots + n_code_slots) * hash_size] [[comment("Special slot hashes, then one hash per code page"), color("E0A040")]];
    } else {
        u8 data[length - 8];
    }
    if ($ < start + length)
        padding[start + length - $];
};

struct CsBlobIndex {
    // Index entries start 12 bytes into the SuperBlob, 8 bytes each.
    auto base = $ - 12 - std::core::array_index() * 8;
    be CsSlot slot_type;
    be u32 offset [[comment("Offset of the blob from the SuperBlob start")]];
    CsBlob blob @ base + offset;
};

struct CsSuperBlob {
    be CsMagic magic;
    be u32 length;
    be u32 count [[comment("Number of blobs in the index")]];
    CsBlobIndex index[count];
} [[color("E06080")]];

struct CodeSignatureCommand {
    u32 dataoff;
    u32 datasize;
    if (datasize != 0)
        CsSuperBlob signature @ dataoff;
};

struct LoadCommand {
    auto start = $;
    LoadCommandType cmd [[comment("High bit (LC_REQ_DYLD): dyld must understand it")]];
    u32 cmdsize [[comment("Size including cmd and cmdsize")]];
    match (cmd) {
        (LoadCommandType::Segment64): SegmentCommand64 body;
        (LoadCommandType::Segment): SegmentCommand32 body;
        (LoadCommandType::Symtab): SymtabCommand body;
        (LoadCommandType::Dysymtab): DysymtabCommand body;
        (LoadCommandType::LoadDylib | LoadCommandType::IdDylib | LoadCommandType::LazyLoadDylib | LoadCommandType::LoadWeakDylib | LoadCommandType::ReexportDylib | LoadCommandType::LoadUpwardDylib): DylibCommand body;
        (LoadCommandType::LoadDylinker | LoadCommandType::IdDylinker | LoadCommandType::DyldEnvironment | LoadCommandType::Rpath): LcStrCommand body;
        (LoadCommandType::Uuid): u8 uuid[16];
        (LoadCommandType::BuildVersion): BuildVersionCommand body;
        (LoadCommandType::VersionMinMacOSX | LoadCommandType::VersionMinIPhoneOS | LoadCommandType::VersionMinTvOS | LoadCommandType::VersionMinWatchOS): VersionMinCommand body;
        (LoadCommandType::SourceVersion): u64 version [[comment("A.B.C.D.E in 24.10.10.10.10 bits")]];
        (LoadCommandType::Main): EntryPointCommand body;
        (LoadCommandType::CodeSignature): CodeSignatureCommand body;
        (LoadCommandType::DyldChainedFixups): ChainedFixupsCommand body;
        (LoadCommandType::SegmentSplitInfo | LoadCommandType::FunctionStarts | LoadCommandType::DataInCode | LoadCommandType::DylibCodeSignDrs | LoadCommandType::LinkerOptimizationHint | LoadCommandType::AtomInfo | LoadCommandType::DyldExportsTrie): LinkeditDataCommand body;
        (LoadCommandType::DyldInfo | LoadCommandType::DyldInfoOnly): DyldInfoCommand body;
        (LoadCommandType::EncryptionInfo): EncryptionInfoCommand body;
        (LoadCommandType::EncryptionInfo64): EncryptionInfoCommand64 body;
        (LoadCommandType::Note): NoteCommand body;
        (_): u8 data[cmdsize - 8];
    }
    if ($ < start + cmdsize)
        padding[start + cmdsize - $];
} [[color("80B0E0")]];

struct MachO {
    MachHeader header;
    LoadCommand commands[header.ncmds];
};

MachO file @ 0x00;
