// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Warcraft II PUD map

// A chain of sections: 4-character name, u32 length, data. TYPE, VER, DESC, OWNR, SIDE,
// ERA/ERAX, DIM and UNIT are decoded; other sections are raw bytes.
// Community spec: Daniel Lemberg's PUD file format description; Wargus pud.cpp.

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

struct Unit {
    u16 x;
    u16 y;
    u8 type;
    u8 owner;
    u16 value;
};

struct Section {
    char name[4];
    u32 length;
    if (name == "TYPE") {
        char file_type[10];
        u16 unknown;
        u32 id_tag;
        u8 rest[length - 16];
    } else if (name == "VER " || name == "ERA " || name == "ERAX") {
        u16 value;
        u8 rest[length - 2];
    } else if (name == "DESC") {
        char text[length];
    } else if (name == "OWNR" || name == "SIDE") {
        u8 slots[length];
    } else if (name == "DIM ") {
        u16 width;
        u16 height;
        u8 rest[length - 4];
    } else if (name == "UNIT") {
        Unit units[length / 8];
        u8 rest[length % 8];
    } else {
        u8 data[length];
    }
};

Section sections[while(!std::mem::eof())] @ 0x00;
