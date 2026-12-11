// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Allegro 4 datafile (.dat)
#pragma endian big

// Packfile magic, "ALL." object list, property chunks, objects, nested FILE object lists and BMP headers.
// Spec: Allegro 4 grabber documentation, "Datafile format"

import std.mem;

struct Property {
    char magic[4];
    char type[4];
    u32 size;
    char value[size];
};

struct Bitmap {
    s16 bits;
    u16 width;
    u16 height;
};

using ObjectList;

struct Object {
    Property props[while(std::mem::read_string($, 4) == "prop")];
    char type[4];
    u32 compressed_size;
    s32 uncompressed_size;
    if (uncompressed_size >= 0 && type == "FILE")
        ObjectList nested;
    else if (uncompressed_size >= 0 && type == "BMP " && compressed_size >= 6) {
        Bitmap bitmap;
        u8 pixels[compressed_size - 6];
    } else
        u8 data[compressed_size];
};

struct ObjectList {
    u32 num_objects;
    Object objects[num_objects];
};

struct Datafile {
    char magic[4];
    ObjectList list;
};

char pack_magic[4] @ 0x00;
if (pack_magic == "slh.")
    Datafile datafile @ 0x04;
else
    u8 packed[std::mem::size() - 4] @ 0x04;
