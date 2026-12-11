// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Heroes of Might and Magic II AGG resource archive
#pragma endian little

// File count, 12-byte entries (name hash, offset, size), the files' bytes,
// then one 15-byte name entry per file at the end of the archive.
// Spec: fheroes2 engine source (agg_file.cpp), community-documented

import std.mem;

struct Entry {
    u32 hash;
    u32 offset;
    u32 size;
    u8 data[size] @ offset;
};

struct NameEntry {
    char name[13];
    u16 unknown;
};

u16 num_files @ 0x00;
Entry entries[num_files] @ 0x02;
NameEntry names[num_files] @ std::mem::size() - 15 * num_files;
