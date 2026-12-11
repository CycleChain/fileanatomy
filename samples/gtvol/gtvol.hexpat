// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Gran Turismo GTFS volume (.vol)
#pragma endian little

// Header, offset table, directory entries and file bodies of a Gran Turismo 2 (PlayStation) volume.
// Community-documented layout: offsets are 2048-byte block addresses whose low 11 bits
// hold the padding after the data; offset 1 is the directory.

bitfield Offset {
    padding : 11;
    block   : 21;
};

bitfield Flags {
    directory : 1;
    unknown   : 6;
    last      : 1;
};

struct Header {
    char magic[4];
    u32 zero;
    u16 num_offsets;
    u16 num_entries;
    u32 reserved;
};

Header header @ 0x00;
u32 offsets[header.num_offsets] @ 0x10;

struct Entry {
    u32 timestamp;
    u16 offset_index;
    Flags flags;
    char name[25];
    if (!flags.directory && offset_index + 1 < header.num_offsets) {
        u32 start = offsets[offset_index] & 0xFFFFF800;
        u32 size = (offsets[offset_index + 1] & 0xFFFFF800) - offsets[offset_index];
        u8 body[size] @ start;
    }
};

Entry directory[header.num_entries] @ (offsets[1] & 0xFFFFF800);
