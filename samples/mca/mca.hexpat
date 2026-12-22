// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Minecraft region file (Anvil .mca, McRegion .mcr)

// Two 4096-byte tables of 1024 entries at index x + 32 * z, then chunks in 4096-byte sectors.
// Spec: https://minecraft.wiki/w/Region_file_format

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Big);

enum Compression : u8 {
    Gzip = 1, Zlib = 2, None = 3, LZ4 = 4, Custom = 127,
    // 128 is added when the data is in a .mcc file of its own
    ExternalGzip = 129, ExternalZlib = 130, ExternalNone = 131, ExternalLZ4 = 132, ExternalCustom = 255
};

struct Zlib {
    u16 header;
    u8 deflate[parent.length - 7];
    u32 adler32;
};

struct Custom {
    u16 nameLength;
    char name[nameLength];
    u8 data[parent.length - 3 - nameLength];
};

struct Chunk {
    u32 length;
    Compression compression;
    if (length > 1 && length + 4 <= parent.count * 4096) {
        if (compression == Compression::Zlib && length > 7)
            Zlib data;
        else if (compression == Compression::Custom && length > 3)
            Custom data;
        else
            u8 data[length - 1];
    }
};

struct Location {
    u24 sector;
    u8 count;
    if (sector >= 2 && count > 0 && sector * 4096 + 5 <= std::mem::size())
        Chunk chunk @ sector * 4096;
};

Location locations[1024] @ 0x00;
u32 timestamps[1024] @ 0x1000;
