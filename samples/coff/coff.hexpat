// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Windows COFF object file
#pragma MIME application/x-coff
#pragma endian little
#pragma array_limit 0x1000000

// Object files of Windows compilers. An ordinary one has no signature: machine type, section headers of
// 40 bytes, section data with relocations, symbols of 18 bytes, string table. 00 00 FF FF starts an
// anonymous object: an import record (version 0) or an object with a class id, such as that of /bigobj
// with symbols of 20 bytes. Spec: https://learn.microsoft.com/en-us/windows/win32/debug/pe-format

import std.string;

struct Relocation {
    u32 virtual_address;
    u32 symbol_index;
    u16 type;
};

struct SectionHeader {
    char name[8];
    u32 virtual_size;
    u32 virtual_address;
    u32 raw_size;
    u32 raw_offset;
    u32 relocation_offset;
    u32 line_number_offset;
    u16 relocation_count;
    u16 line_number_count;
    u32 characteristics;
    if (raw_offset != 0 && raw_size != 0)
        u8 data[raw_size] @ raw_offset;
    if (relocation_count == 0xFFFF && (characteristics & 0x1000000) != 0) {
        // more relocations than 16 bits can count: the real number is the address of the first one
        u32 real_count @ relocation_offset;
        Relocation relocations[real_count] @ relocation_offset;
    } else if (relocation_count != 0)
        Relocation relocations[relocation_count] @ relocation_offset;
};

// four zero bytes and an offset into the string table, or up to 8 characters
struct Name {
    char text[8];
};

struct Symbol {
    Name name;
    u32 value;
    s16 section_number;
    u16 type;
    u8 storage_class;
    u8 aux_count;
    u8 aux[aux_count * 18];
};

struct BigSymbol {
    Name name;
    u32 value;
    s32 section_number;
    u16 type;
    u8 storage_class;
    u8 aux_count;
    u8 aux[aux_count * 20];
};

struct StringTable {
    u32 size;
    std::string::NullString strings[while($ < addressof(size) + size)];
};

struct ObjectHeader {
    u16 machine;
    u16 section_count;
    u32 timestamp;
    u32 symbol_offset;
    u32 symbol_count;
    u16 optional_header_size;
    u16 characteristics;
    u8 optional_header[optional_header_size];
    SectionHeader sections[section_count];
    if (symbol_offset != 0) {
        u32 symbols_end = symbol_offset + symbol_count * 18;
        Symbol symbols[while($ < symbols_end)] @ symbol_offset;
        StringTable strings @ symbols_end;
    }
};

struct AnonymousHeader {
    u16 sig1;
    u16 sig2;
    u16 version;
    u16 machine;
    u32 timestamp;
    if (version == 0) {
        u32 data_size;
        u16 ordinal_or_hint;
        u16 flags;
        std::string::NullString symbol_name;
        std::string::NullString dll_name;
    } else {
        u8 class_id[16];
        u32 data_size;
        if (version >= 2 && class_id[0] == 0xC7 && class_id[1] == 0xA1) {
            u32 flags;
            u32 metadata_size;
            u32 metadata_offset;
            u32 section_count;
            u32 symbol_offset;
            u32 symbol_count;
            SectionHeader sections[section_count];
            u32 symbols_end = symbol_offset + symbol_count * 20;
            BigSymbol symbols[while($ < symbols_end)] @ symbol_offset;
            StringTable strings @ symbols_end;
        }
    }
};

u32 first @ 0x00;
if (first == 0xFFFF0000)
    AnonymousHeader object @ 0x00;
else
    ObjectHeader object @ 0x00;
