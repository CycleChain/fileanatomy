// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Saints Row 2 VPP_PC package (Volition packfile version 4)

// Header padded to 2048 bytes, directory, file names, extensions and data, each 2048-aligned.
// Sources: Saints Row modding community notes on Volition packfiles; undocumented fields are Unknown.

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

fn align(u32 x) { return (x + 0x7FF) & ~0x7FF; };

bitfield Flags {
    compressed : 1;
    condensed  : 1;
    padding    : 30;
};

struct Header {
    u32 magic;
    u32 version;
    char short_name[65];
    char path_name[256];
    padding[3];
    Flags flags;
    u32 unknown_150;
    u32 num_files;
    u32 package_size;
    u32 directory_size;
    u32 names_size;
    u32 extensions_size;
    u32 data_size;
    u32 compressed_data_size;
    u32 unknown_170[3];
};

Header header @ 0x00;

u32 names_at = align(0x800 + header.directory_size);
u32 extensions_at = align(names_at + header.names_size);
u32 data_at = align(extensions_at + header.extensions_size);

struct Entry {
    u32 name_offset;
    u32 extension_offset;
    u32 unknown;
    u32 data_offset;
    u32 size;
    u32 compressed_size;
    u32 package_pointer;
    char name[] @ names_at + name_offset [[hidden]];
    // only bit 0 set: each file is its own zlib stream
    if (header.flags.compressed && !header.flags.condensed && compressed_size != 0xFFFFFFFF)
        u8 compressed_data[compressed_size] @ data_at + data_offset [[sealed]];
    else if (!(header.flags.compressed && header.flags.condensed))
        u8 data[size] @ data_at + data_offset [[sealed]];
};

Entry directory[header.num_files] @ 0x800;
char names[header.names_size] @ names_at;
char extensions[header.extensions_size] @ extensions_at;
// bits 0 and 1 both set: the whole block is one zlib stream
if (header.flags.compressed && header.flags.condensed)
    u8 compressed_data[header.compressed_data_size] @ data_at [[sealed]];
