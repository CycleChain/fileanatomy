// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Matroska multimedia container
#pragma MIME video/x-matroska
#pragma endian big

// EBML element tree: variable-length ID and size, then data; master elements nest.
// Spec: https://www.rfc-editor.org/rfc/rfc9559 (Matroska), RFC 8794 (EBML)

import std.mem;

fn vint_len(u8 first) {
    u8 n = 1;
    while (n <= 8 && (first & (0x80 >> (n - 1))) == 0)
        n = n + 1;
    return n;
};

fn is_master(u32 id) {
    return id == 0x1A45DFA3 || id == 0x18538067 || id == 0x114D9B74 || id == 0x4DBB ||
           id == 0x1549A966 || id == 0x1654AE6B || id == 0xAE || id == 0xE0 || id == 0xE1 ||
           id == 0x1F43B675 || id == 0xA0 || id == 0x1C53BB6B || id == 0xBB || id == 0xB7 ||
           id == 0x1254C367 || id == 0x7373 || id == 0x63C0 || id == 0x67C8;
};

struct Element {
    u8 id_len = vint_len(std::mem::read_unsigned($, 1));
    u8 id_bytes[id_len];
    u32 id = std::mem::read_unsigned(addressof(id_bytes), id_len, std::mem::Endian::Big);
    u8 size_len = vint_len(std::mem::read_unsigned($, 1));
    u8 size_bytes[size_len];
    u64 size = std::mem::read_unsigned(addressof(size_bytes), size_len, std::mem::Endian::Big) & ((1 << (7 * size_len)) - 1);
    if (is_master(id)) {
        u64 end = $ + size;
        Element children[while($ < end && $ < std::mem::size())];
    } else {
        u8 data[size];
    }
};

Element elements[while(!std::mem::eof())] @ 0x00;
