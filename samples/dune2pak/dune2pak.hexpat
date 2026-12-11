// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Westwood Dune II PAK archive
#pragma endian little

// The entry table (offset, NUL-terminated 8.3 name) ended by 0 or the archive size, then the files.
// Spec: ModdingWiki, PAK Format (Westwood)

import std.mem;
import std.string;

struct Entry {
    u32 offset;
    if (offset != 0 && offset != std::mem::size())
        char name[];
};

fn table_open() {
    u32 o = std::mem::read_unsigned($, 4);
    return o != 0 && o != std::mem::size();
};

Entry entries[while(table_open())] @ 0x00;
u32 end_of_table @ $;
u8 files[std::mem::size() - $] @ $;
