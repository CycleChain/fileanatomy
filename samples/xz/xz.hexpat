// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description XZ compressed data
#pragma MIME application/x-xz
#pragma endian little

import std.mem;

// The .xz file format 1.2.1. Streams follow each other, with zero bytes in
// fours between them. The LZMA data inside the chunks is not decoded.

enum Check : u8 {
    None = 0x00,
    CRC32 = 0x01,
    CRC64 = 0x04,
    SHA256 = 0x0A
};

enum FilterID : u8 {
    Delta = 0x03,
    X86 = 0x04,
    PowerPC = 0x05,
    IA64 = 0x06,
    ARM = 0x07,
    ARMThumb = 0x08,
    SPARC = 0x09,
    ARM64 = 0x0A,
    RISCV = 0x0B,
    LZMA2 = 0x21
};

// 7 bits per byte, low ones first; bit 7 says that another byte follows
struct VLI {
    u8 bytes[while($ == addressof(this) || std::mem::read_unsigned($ - 1, 1) >= 0x80)];
};

fn vli(auto v) {
    u64 value = 0;
    for (u8 i = 0, i < sizeof(v), i = i + 1)
        value = value | ((u64(v.bytes[i]) & 0x7F) << (7 * i));
    return value;
};

struct StreamFlags {
    u8 reserved;
    Check check;
};

struct Filter {
    FilterID id;
    u8 properties_size;
    u8 properties[properties_size];
};

bitfield BlockFlags {
    filters_minus_one : 2;
    reserved : 4;
    has_compressed_size : 1;
    has_unpacked_size : 1;
};

struct Chunk {
    u8 control [[comment("0 ends the chunks, 1 and 2 are stored data, 0x80 and up LZMA data")]];
    if (control != 0) {
        be u16 unpacked_low [[comment("Low 16 bits of the unpacked size minus 1")]];
        if (control >= 0x80) {
            be u16 packed_minus_one;
            if (control >= 0xC0)
                u8 lzma_properties [[comment("(pb * 5 + lp) * 9 + lc")]];
            u8 data[packed_minus_one + 1] [[color("4D96FF")]];
        } else {
            u8 data[unpacked_low + 1] [[color("4D96FF")]];
        }
    } else {
        break;
    }
};

struct Block {
    u8 header_size [[comment("Size of the header / 4 - 1")]];
    auto header_end = $ - 1 + header_size * 4;
    BlockFlags flags;
    if (flags.has_compressed_size)
        VLI compressed_size;
    if (flags.has_unpacked_size)
        VLI unpacked_size;
    Filter filters[flags.filters_minus_one + 1];
    padding[header_end - $];
    u32 header_crc32;
    Chunk chunks[while(true)];
    padding[(4 - $ % 4) % 4];
    if (check_size > 0)
        u8 check[check_size] [[comment("Check of the unpacked data")]];
};

struct Record {
    VLI unpadded_size;
    VLI unpacked_size;
};

struct Index {
    u8 indicator;
    VLI number_of_records;
    Record records[vli(number_of_records)];
    padding[(4 - $ % 4) % 4];
    u32 crc32;
};

u32 check_size = 0;

struct Stream {
    u8 magic[6] [[comment("FD 7zXZ 00"), color("FF6B6B")]];
    StreamFlags flags;
    u32 header_crc32;
    u8 id = u8(flags.check);
    check_size = id == 0 ? 0 : 4 << ((id - 1) / 3);
    Block blocks[while(std::mem::read_unsigned($, 1) != 0)];
    Index index;
    u32 footer_crc32;
    u32 backward_size [[comment("Size of the index / 4 - 1")]];
    StreamFlags footer_flags;
    char footer_magic[2];
    u8 stream_padding[while(!std::mem::eof() && std::mem::read_unsigned($, 1) == 0)];
};

Stream streams[while(!std::mem::eof())] @ 0x00;
