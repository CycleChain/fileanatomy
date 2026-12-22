// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Granny 3D file (.gr2, little-endian 32-bit, header version 7)
#pragma endian little

// Magic block, file header, 44-byte section headers, section data and relocation tables.
// Layout as described by LSLib: https://github.com/Norbyte/lslib

struct SectionRef {
    u32 section;
    u32 offset;
};

struct Relocation {
    u32 offset_in_section;
    SectionRef target;
};

struct Marshalling {
    u32 count;
    u32 offset_in_section;
    SectionRef type;
};

// a table of a BitKnit2 section: compressed, after its size
struct PackedTable {
    u32 size;
    u8 data[size];
};

struct SectionHeader {
    u32 compression;
    u32 data_offset;
    u32 data_size;
    u32 uncompressed_size;
    u32 alignment;
    u32 first_16bit;
    u32 first_8bit;
    u32 relocations_offset;
    u32 num_relocations;
    u32 marshalling_offset;
    u32 num_marshalling;
    u8 data[data_size] @ data_offset;
    if (compression == 0) {
        Relocation relocations[num_relocations] @ relocations_offset;
        Marshalling marshalling[num_marshalling] @ marshalling_offset;
    } else if (compression == 4) {
        if (num_relocations != 0)
            PackedTable packed_relocations @ relocations_offset;
        if (num_marshalling != 0)
            PackedTable packed_marshalling @ marshalling_offset;
    }
};

struct FileHeader {
    u32 version;
    u32 file_size;
    u32 crc;
    u32 sections_offset;
    u32 num_sections;
    SectionRef root_type;
    SectionRef root_node;
    u32 tag;
    u32 extra_tags[4];
    if (version >= 7) {
        u32 string_table_crc;
        padding[12];
    }
};

struct GR2 {
    u8 signature[16];
    u32 headers_size;
    u32 header_format;
    padding[8];
    FileHeader header;
    SectionHeader sections[header.num_sections] @ 0x20 + header.sections_offset;
};

GR2 file @ 0x00;
