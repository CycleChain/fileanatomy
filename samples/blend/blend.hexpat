// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Blender file (.blend, 17-byte header of Blender 4.1+)
#pragma endian little

// Header "BLENDER17-01v" + 4-digit version, then 32-byte block headers and data until ENDB.
// Reference: https://developer.blender.org/docs/features/core/blend_file/

import std.mem;

struct Block {
    char code[4];
    u32 sdna_index;
    u64 old_address;
    u64 length;
    u64 count;
    u8 data[length];
};

struct Header {
    char magic[7];
    char header_size[2];
    char separator;
    char file_format_version[2];
    char endianness;
    char blender_version[4];
};

Header header @ 0x00;
Block blocks[while(!std::mem::eof())] @ 0x11;
