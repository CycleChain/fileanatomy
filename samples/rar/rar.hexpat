// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description RAR 5 archive
#pragma MIME application/vnd.rar
#pragma endian little

// Signature, then blocks: CRC-32, header size, type, flags (variable-length integers), data.
// Spec: https://www.rarlab.com/technote.htm

import std.mem;

fn vint_at(u64 at) {
    u64 v = 0;
    u8 shift = 0;
    u64 p = at;
    while (true) {
        u8 x = std::mem::read_unsigned(p, 1);
        v = v | ((x & 0x7F) << shift);
        p = p + 1;
        shift = shift + 7;
        if ((x & 0x80) == 0) break;
    }
    return v;
};

fn vint_len(u64 at) {
    u64 p = at;
    while (std::mem::read_unsigned(p, 1) & 0x80) p = p + 1;
    return p - at + 1;
};

struct Block {
    u32 crc32;
    u64 header_size = vint_at($);
    u8 header_size_bytes[vint_len($)];
    u64 header_start = $;
    u64 type = vint_at($);
    u8 type_bytes[vint_len($)];
    u64 flags = vint_at($);
    u8 flags_bytes[vint_len($)];
    if (flags & 1) {
        u8 extra_size_bytes[vint_len($)];
    }
    u64 data_size = 0;
    if (flags & 2) {
        data_size = vint_at($);
        u8 data_size_bytes[vint_len($)];
    }
    u8 fields[header_start + header_size - $];
    u8 data[data_size];
};

u8 signature[8] @ 0x00;
Block blocks[while(!std::mem::eof())] @ 0x08;
