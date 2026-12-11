// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Apple disk image (UDIF .dmg)
#pragma MIME application/x-apple-diskimage
#pragma endian big

// Compressed chunks, an XML property list (blkx tables in base64), then the 512-byte koly trailer.
// Reference: https://newosxbook.com/DMG.html

import std.mem;

struct Checksum {
    u32 type;
    u32 bits;
    u8 data[128];
};

struct Koly {
    char magic[4];
    u32 version;
    u32 header_size;
    u32 flags;
    u64 running_data_fork_offset;
    u64 data_fork_offset;
    u64 data_fork_length;
    u64 rsrc_fork_offset;
    u64 rsrc_fork_length;
    u32 segment_number;
    u32 segment_count;
    u8 segment_id[16];
    Checksum data_checksum;
    u64 xml_offset;
    u64 xml_length;
    padding[120];
    Checksum master_checksum;
    u32 image_variant;
    u64 sector_count;
    padding[12];
};

Koly koly @ std::mem::size() - 512;
u8 data_fork[koly.data_fork_length] @ koly.data_fork_offset;
char xml[koly.xml_length] @ koly.xml_offset;
