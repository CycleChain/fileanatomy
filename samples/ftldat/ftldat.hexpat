// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description FTL: Faster Than Light resource archive (.dat, 1.x layout)

// Slot count, slot offsets (0 = empty) and the entries they point to.
// Sources: Slipstream Mod Manager (FTLDat), community notes on the pre-1.6.1 data.dat layout.

import std.core;

std::core::set_endian(std::mem::Endian::Little);

struct Entry {
    u32 data_size;
    u32 path_length;
    char path[path_length];
    u8 data[data_size];
};

struct Slot {
    u32 offset;
    if (offset != 0)
        Entry entry @ offset;
};

u32 num_slots @ 0x00;
Slot slots[num_slots] @ 0x04;
