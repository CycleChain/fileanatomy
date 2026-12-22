// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description ISO 9660 disc image
#pragma MIME application/x-iso9660-image
#pragma endian little

// 2048-byte sectors: system area (0-15), volume descriptors from sector 16, path tables,
// directory records and file data. Numbers are stored both-endian.
// Reads the first descriptor set; a disc with several sessions has more.
// Spec: ECMA-119

import std.mem;

struct DirRecord {
    u8 length;
    u8 ext_attr_length;
    u32 extent;
    be u32 extent_be;
    u32 data_length;
    be u32 data_length_be;
    u8 time[7];
    u8 flags;
    u8 unit_size;
    u8 gap_size;
    u16 sequence;
    be u16 sequence_be;
    u8 name_length;
    char name[name_length];
    u8 system_use[length - 33 - name_length];
};

struct VolumeDescriptor {
    u8 type;
    char id[5];
    u8 version;
    if (type == 1 || type == 2) {
        u8 flags;
        char system_id[32];
        char volume_id[32];
        padding[8];
        u32 volume_space_size;
        be u32 volume_space_size_be;
        u8 escape_sequences[32];
        u32 set_size;
        u32 sequence_number;
        u16 block_size;
        be u16 block_size_be;
        u32 path_table_size;
        be u32 path_table_size_be;
        u32 l_path_table;
        u32 opt_l_path_table;
        be u32 m_path_table;
        be u32 opt_m_path_table;
        DirRecord root;
        char volume_set_id[128];
        char publisher_id[128];
        char preparer_id[128];
        char application_id[128];
        char copyright_file[37];
        char abstract_file[37];
        char bibliographic_file[37];
        char created[17];
        char modified[17];
        char expires[17];
        char effective[17];
        u8 file_structure_version;
        padding[1];
        u8 application_use[512];
        padding[653];
    } else {
        u8 data[2041];
    }
};

u8 system_area[32768] @ 0x00;
VolumeDescriptor descriptors[while(std::mem::read_unsigned($, 1) != 255)] @ 0x8000;
VolumeDescriptor terminator @ $;
