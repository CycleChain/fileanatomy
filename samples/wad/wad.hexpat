// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Doom WAD (IWAD / PWAD)
#pragma endian little

// Header, directory and the classic Doom map lumps (THINGS, LINEDEFS, VERTEXES, SECTORS).
// Spec: The Unofficial Doom Specs (Matthew S Fell), Doom Wiki "WAD"

import std.string;

struct Thing { s16 x; s16 y; s16 angle; u16 type; u16 flags; };
struct Linedef { u16 v_start; u16 v_end; u16 flags; u16 special; u16 tag; u16 right; u16 left; };
struct Sidedef { s16 x_off; s16 y_off; char upper[8]; char lower[8]; char middle[8]; u16 sector; };
struct Vertex { s16 x; s16 y; };
struct Sector { s16 floor; s16 ceiling; char floor_flat[8]; char ceiling_flat[8]; s16 light; u16 special; u16 tag; };

struct Entry {
    u32 offset;
    u32 size;
    char name[8];
    str n = std::string::to_string(name);
    if (size > 0) {
        if (std::string::starts_with(n, "THINGS"))        Thing things[size / 10] @ offset;
        else if (std::string::starts_with(n, "LINEDEFS")) Linedef linedefs[size / 14] @ offset;
        else if (std::string::starts_with(n, "SIDEDEFS")) Sidedef sidedefs[size / 30] @ offset;
        else if (std::string::starts_with(n, "VERTEXES")) Vertex vertexes[size / 4] @ offset;
        else if (std::string::starts_with(n, "SECTORS"))  Sector sectors[size / 26] @ offset;
        else u8 data[size] @ offset;
    }
};

struct Header {
    char magic[4];
    u32 num_lumps;
    u32 dir_offset;
};

Header header @ 0x00;
Entry directory[header.num_lumps] @ header.dir_offset;
