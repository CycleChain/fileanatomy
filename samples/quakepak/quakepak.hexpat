// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Quake PAK (PACK archive)

// Header, the files and the directory of 64-byte entries; Quake and Quake II share it.
// Spec: id Software Quake source, WinQuake/common.c (dpackheader_t, dpackfile_t)

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

struct Entry {
    char name[56];
    u32 offset;
    u32 size;
    u8 data[size] @ offset;
};

struct Header {
    char magic[4];
    u32 dir_offset;
    u32 dir_length;
};

Header header @ 0x00;
Entry entries[header.dir_length / 64] @ header.dir_offset;
