// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description 3D Studio mesh (.3ds)
#pragma endian little

// A tree of chunks: u16 ID, u32 length (header included), data or sub-chunks.
// Reference: https://en.wikipedia.org/wiki/.3ds

import std.mem;

fn is_container(u16 id) {
    return id == 0x4D4D || id == 0x3D3D || id == 0x4100 || id == 0xAFFF ||
           id == 0xA010 || id == 0xA020 || id == 0xA030 || id == 0xB000;
};

struct Chunk {
    u16 id;
    u32 length;
    u32 end = $ + length - 6;
    if (id == 0x4000) {
        char name[];
        Chunk children[while($ < end)];
    } else if (is_container(id)) {
        Chunk children[while($ < end)];
    } else if (id == 0x4110) {
        u16 count;
        float vertices[count * 3];
    } else {
        u8 data[length - 6];
    }
};

Chunk main @ 0x00;
