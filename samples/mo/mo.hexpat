// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description GNU gettext MO (compiled message catalog)
#pragma MIME application/x-gettext-translation

// Header, original and translation tables, hash table and the NUL-terminated strings.
// Spec: GNU gettext manual, "The Format of GNU MO Files"

import std.mem;
import std.core;

if (std::mem::read_unsigned(0, 4, std::mem::Endian::Little) == 0x950412DE)
    std::core::set_endian(std::mem::Endian::Little);
else
    std::core::set_endian(std::mem::Endian::Big);

struct Entry {
    u32 length;
    u32 offset;
    char text[length] @ offset;
};

struct Header {
    u32 magic;
    u16 revision_minor;
    u16 revision_major;
    u32 num_strings;
    u32 ofs_originals;
    u32 ofs_translations;
    u32 hash_size;
    u32 ofs_hash;
};

Header header @ 0x00;
Entry originals[header.num_strings] @ header.ofs_originals;
Entry translations[header.num_strings] @ header.ofs_translations;
u32 hash_table[header.hash_size] @ header.ofs_hash;
