// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PE / EXE
#pragma MIME application/vnd.microsoft.portable-executable
#pragma endian little

import std.mem;

// Microsoft PE Format: https://learn.microsoft.com/en-us/windows/win32/debug/pe-format

enum MachineType : u16 {
    Unknown = 0x0,
    I386 = 0x14C,
    ARM = 0x1C0,
    ARMNT = 0x1C4,
    IA64 = 0x200,
    EBC = 0xEBC,
    RISCV64 = 0x5064,
    LoongArch64 = 0x6264,
    AMD64 = 0x8664,
    ARM64EC = 0xA641,
    ARM64 = 0xAA64,
    AMD64_DotNet_macOS = 0xC020,
    ARM64_DotNet_macOS = 0xEC20,
    AMD64_DotNet_Linux = 0xFD1D,
    ARM64_DotNet_Linux = 0xD11D
};

enum PEFormat : u16 {
    ROM = 0x107,
    PE32 = 0x10B,
    PE32Plus = 0x20B
};

enum Subsystem : u16 {
    Unknown = 0,
    Native = 1,
    WindowsGUI = 2,
    WindowsCUI = 3,
    OS2CUI = 5,
    PosixCUI = 7,
    NativeWindows = 8,
    WindowsCEGUI = 9,
    EFIApplication = 10,
    EFIBootServiceDriver = 11,
    EFIRuntimeDriver = 12,
    EFIROM = 13,
    Xbox = 14,
    WindowsBootApplication = 16
};

enum CertificateType : u16 {
    X509 = 1,
    PKCSSignedData = 2,
    Reserved1 = 3,
    TSStackSigned = 4
};

bitfield FileCharacteristics {
    relocs_stripped : 1;
    executable_image : 1;
    line_nums_stripped : 1;
    local_syms_stripped : 1;
    aggressive_ws_trim : 1;
    large_address_aware : 1;
    reserved : 1;
    bytes_reversed_lo : 1;
    machine_32bit : 1;
    debug_stripped : 1;
    removable_run_from_swap : 1;
    net_run_from_swap : 1;
    system : 1;
    dll : 1;
    up_system_only : 1;
    bytes_reversed_hi : 1;
};

bitfield DllCharacteristics {
    reserved : 5;
    high_entropy_va : 1;
    dynamic_base : 1 [[comment("ASLR")]];
    force_integrity : 1;
    nx_compat : 1 [[comment("DEP")]];
    no_isolation : 1;
    no_seh : 1;
    no_bind : 1;
    appcontainer : 1;
    wdm_driver : 1;
    guard_cf : 1;
    terminal_server_aware : 1;
};

// Header locations, read straight from the file so every struct can map RVAs.
fn pe_offset() {
    return std::mem::read_unsigned(0x3C, 4);
};

fn is_pe32_plus() {
    return std::mem::read_unsigned(pe_offset() + 24, 2) == 0x20B;
};

fn thunk_size() {
    if (is_pe32_plus())
        return 8;
    return 4;
};

fn optional_header_end() {
    return pe_offset() + 24 + std::mem::read_unsigned(pe_offset() + 20, 2);
};

// Data directory count: at most 16, and never past SizeOfOptionalHeader.
fn num_data_dirs() {
    u32 count_at = pe_offset() + 24 + 92;
    if (is_pe32_plus())
        count_at = pe_offset() + 24 + 108;
    if (count_at + 4 > optional_header_end())
        return 0;
    u32 n = std::mem::read_unsigned(count_at, 4);
    if (n > 16)
        n = 16;
    u32 room = (optional_header_end() - count_at - 4) / 8;
    if (n > room)
        n = room;
    return n;
};

// Walks the section table; -1 when no section's raw data holds the RVA.
fn rva_to_offset(u32 rva) {
    u32 count = std::mem::read_unsigned(pe_offset() + 6, 2);
    u32 table = optional_header_end();
    for (u32 i = 0, i < count, i += 1) {
        u32 va = std::mem::read_unsigned(table + i * 40 + 12, 4);
        u32 raw_size = std::mem::read_unsigned(table + i * 40 + 16, 4);
        u32 raw_ptr = std::mem::read_unsigned(table + i * 40 + 20, 4);
        if (rva >= va && rva - va < raw_size)
            return raw_ptr + (rva - va);
    }
    return -1;
};

struct DOSHeader {
    char e_magic[2] [[comment("\"MZ\": initials of Mark Zbikowski")]];
    u16 e_cblp [[comment("Bytes used on the last 512-byte page")]];
    u16 e_cp [[comment("Size of the DOS program in 512-byte pages")]];
    u16 e_crlc [[comment("Number of DOS relocation entries")]];
    u16 e_cparhdr [[comment("Header size in 16-byte paragraphs")]];
    u16 e_minalloc;
    u16 e_maxalloc;
    u16 e_ss;
    u16 e_sp;
    u16 e_csum [[comment("Almost always 0 and not checked")]];
    u16 e_ip;
    u16 e_cs;
    u16 e_lfarlc [[comment("File offset of the DOS relocation table")]];
    u16 e_ovno;
    padding[8];
    u16 e_oemid;
    u16 e_oeminfo;
    padding[20];
    u32 e_lfanew [[comment("File offset of the PE signature")]];
} [[color("8080C0")]];

struct COFFHeader {
    MachineType machine;
    u16 number_of_sections;
    u32 time_date_stamp [[comment("Link time in Unix seconds, or a hash in reproducible builds")]];
    u32 pointer_to_symbol_table;
    u32 number_of_symbols;
    u16 size_of_optional_header;
    FileCharacteristics characteristics;
} [[color("C08040")]];

struct DataDirectory {
    u32 virtual_address [[comment("RVA, 0 when absent; a file offset for the certificate table")]];
    u32 size;
};

struct OptionalHeader {
    PEFormat magic [[comment("PE32 or PE32+; sets the width of later fields")]];
    u8 major_linker_version;
    u8 minor_linker_version;
    u32 size_of_code;
    u32 size_of_initialized_data;
    u32 size_of_uninitialized_data;
    u32 address_of_entry_point [[comment("RVA where execution starts")]];
    u32 base_of_code;
    if (magic == PEFormat::PE32Plus) {
        u64 image_base;
    } else {
        u32 base_of_data;
        u32 image_base;
    }
    u32 section_alignment;
    u32 file_alignment;
    u16 major_operating_system_version;
    u16 minor_operating_system_version;
    u16 major_image_version;
    u16 minor_image_version;
    u16 major_subsystem_version [[comment("Oldest Windows version that can run the image")]];
    u16 minor_subsystem_version;
    u32 win32_version_value;
    u32 size_of_image;
    u32 size_of_headers;
    u32 check_sum [[comment("Required only for drivers and boot-time DLLs")]];
    Subsystem subsystem;
    DllCharacteristics dll_characteristics;
    if (magic == PEFormat::PE32Plus) {
        u64 size_of_stack_reserve;
        u64 size_of_stack_commit;
        u64 size_of_heap_reserve;
        u64 size_of_heap_commit;
    } else {
        u32 size_of_stack_reserve;
        u32 size_of_stack_commit;
        u32 size_of_heap_reserve;
        u32 size_of_heap_commit;
    }
    u32 loader_flags;
    u32 number_of_rva_and_sizes;
    DataDirectory data_directories[num_data_dirs()] [[comment("0 export, 1 import, 2 resource, 3 exception, 4 certificate, 5 base reloc, 6 debug, 7 arch, 8 global ptr, 9 TLS, 10 load config, 11 bound import, 12 IAT, 13 delay import, 14 CLR, 15 reserved")]];
} [[color("40A060")]];

struct Section {
    char name[8] [[comment("NUL-padded; \"/123\" points into the COFF string table")]];
    u32 virtual_size;
    u32 virtual_address;
    u32 size_of_raw_data;
    u32 pointer_to_raw_data;
    u32 pointer_to_relocations;
    u32 pointer_to_linenumbers;
    u16 number_of_relocations;
    u16 number_of_linenumbers;
    u32 characteristics [[comment("0x20 CODE, 0x40 IDATA, 0x80 UDATA, 0x20000000 EXECUTE, 0x40000000 READ, 0x80000000 WRITE")]];
    if (size_of_raw_data > 0 && pointer_to_raw_data + size_of_raw_data <= std::mem::size())
        u8 data[size_of_raw_data] @ pointer_to_raw_data;
} [[color("A060C0")]];

struct PEHeader {
    char signature[4] [[comment("\"PE\\0\\0\"")]];
    COFFHeader coff_header;
    if (coff_header.size_of_optional_header >= 2)
        OptionalHeader optional_header;
    if ($ < optional_header_end())
        padding[optional_header_end() - $];
    // the section table starts at SizeOfOptionalHeader even if the header fields overran it
    Section sections[coff_header.number_of_sections] @ optional_header_end();
};

struct CString {
    char value[while(!std::mem::eof() && std::mem::read_unsigned($, 1) != 0)];
    u8 terminator;
};

struct HintName {
    u16 hint [[comment("Index into the DLL's export name table tried first")]];
    CString name;
};

struct Thunk {
    auto by_ordinal = false;
    if (is_pe32_plus()) {
        u64 value [[comment("Top bit set: import by ordinal")]];
        if ((value >> 63) == 1)
            by_ordinal = true;
    } else {
        u32 value [[comment("Top bit set: import by ordinal")]];
        if ((value >> 31) == 1)
            by_ordinal = true;
    }
    if (value != 0 && !by_ordinal) {
        auto hint_name_offset = rva_to_offset(value & 0x7FFFFFFF);
        if (hint_name_offset >= 0)
            HintName hint_name @ hint_name_offset;
    }
};

// ILT or IAT: entries up to a zero entry
struct ThunkTable {
    Thunk entries[while(!std::mem::eof() && std::mem::read_unsigned($, thunk_size()) != 0)];
    if (!std::mem::eof())
        Thunk terminator;
};

struct ImportDescriptor {
    u32 original_first_thunk [[comment("RVA of the import lookup table")]];
    u32 time_date_stamp [[comment("0 unless pre-bound")]];
    u32 forwarder_chain;
    u32 name_rva [[comment("RVA of the DLL name")]];
    u32 first_thunk [[comment("RVA of the import address table")]];
    if (name_rva != 0) {
        auto name_offset = rva_to_offset(name_rva);
        if (name_offset >= 0)
            CString name @ name_offset;
    }
    if (original_first_thunk != 0) {
        auto ilt_offset = rva_to_offset(original_first_thunk);
        if (ilt_offset >= 0)
            ThunkTable ilt @ ilt_offset;
    }
    if (first_thunk != 0) {
        auto iat_offset = rva_to_offset(first_thunk);
        if (iat_offset >= 0)
            ThunkTable iat @ iat_offset;
    }
} [[color("C0C040")]];

struct ImportDirectory {
    ImportDescriptor descriptors[while($ + 20 <= std::mem::size() && (std::mem::read_unsigned($, 4) != 0 || std::mem::read_unsigned($ + 12, 4) != 0 || std::mem::read_unsigned($ + 16, 4) != 0))];
    if ($ + 20 <= std::mem::size())
        ImportDescriptor null_descriptor [[comment("All-zero entry ends the list")]];
};

struct WinCertificate {
    u32 length [[comment("Includes this 8-byte header")]];
    u16 revision;
    CertificateType certificate_type;
    u8 certificate[length - 8] [[comment("Usually DER-encoded PKCS#7 SignedData")]];
    auto pad = (8 - length % 8) % 8;
    if (pad > 0 && $ + pad <= std::mem::size())
        padding[pad];
} [[color("C04040")]];

struct COFFSymbol {
    char name[8] [[comment("Short name, or 4 zero bytes + string table offset")]];
    u32 value;
    s16 section_number;
    u16 type;
    u8 storage_class;
    u8 number_of_aux_symbols;
};

struct COFFStringTable {
    u32 size [[comment("Includes this field")]];
    if (size > 4)
        char strings[size - 4];
};

struct PE {
    DOSHeader dos_header;
    auto lfanew = dos_header.e_lfanew;
    if (lfanew > 64 && lfanew <= std::mem::size())
        u8 dos_stub[lfanew - 64] [[comment("MS-DOS stub program; the Rich header sits at its end")]];
    if (lfanew >= 64 && lfanew + 24 <= std::mem::size() && std::mem::read_unsigned(lfanew, 4) == 0x4550) {
        PEHeader pe @ lfanew;
        auto dirs = 0;
        if (pe.coff_header.size_of_optional_header >= 2)
            dirs = num_data_dirs();
        if (dirs > 1) {
            auto import_rva = pe.optional_header.data_directories[1].virtual_address;
            if (import_rva != 0) {
                auto import_offset = rva_to_offset(import_rva);
                if (import_offset >= 0)
                    ImportDirectory imports @ import_offset;
            }
        }
        if (dirs > 4) {
            // the certificate entry holds a file offset, not an RVA
            auto cert_start = pe.optional_header.data_directories[4].virtual_address;
            auto cert_end = cert_start + pe.optional_header.data_directories[4].size;
            if (cert_start != 0 && cert_end > cert_start && cert_end <= std::mem::size())
                WinCertificate certificates[while($ + 8 <= cert_end && std::mem::read_unsigned($, 4) >= 8)] @ cert_start;
        }
        auto sym_ptr = pe.coff_header.pointer_to_symbol_table;
        auto sym_count = pe.coff_header.number_of_symbols;
        if (sym_ptr != 0 && sym_count != 0 && sym_ptr + sym_count * 18 + 4 <= std::mem::size()) {
            COFFSymbol symbol_table[sym_count] @ sym_ptr;
            COFFStringTable string_table @ sym_ptr + sym_count * 18;
        }
    }
};

PE file @ 0x00;
