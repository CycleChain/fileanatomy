// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Fallout 2 DAT archive

// File data, directory tree and the 8-byte footer that locates the tree.
// Community-documented: falloutmods wiki "DAT file format" (Fallout 2 section).

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

struct Entry {
    u32 name_len;
    char name[name_len];
    u8 compressed;
    u32 unpacked_size;
    u32 packed_size;
    u32 offset;
    u8 body[packed_size] @ offset;
};

struct Tree {
    u32 num_files;
    Entry entries[num_files];
};

struct Footer {
    u32 tree_size;
    u32 archive_size;
};

Footer footer @ std::mem::size() - 8;
Tree tree @ std::mem::size() - 8 - footer.tree_size;
