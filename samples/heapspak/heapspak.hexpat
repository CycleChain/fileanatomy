// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Heaps engine resource pak (hxd.fmt.pak)
#pragma endian little

// "PAK", version, header and data sizes, the entry tree, padding, "DATA", then file bytes.
// Spec: hxd/fmt/pak/Reader.hx and Writer.hx in the Heaps repository (github.com/HeapsIO/heaps)

struct Header {
    char magic[3];
    u8 version;
    u32 header_size;   // data positions count from here
    u32 data_size;
};

Header header @ 0x00;

struct Entry {
    u8 name_len;
    char name[name_len];
    u8 flags;   // bit 0 directory, bit 1 64-bit (double) data position
    if (flags & 1) {
        u32 num_children;
        Entry children[num_children];
    } else {
        if (flags & 2) double position; else u32 position;
        u32 size;
        u32 checksum;   // Adler-32 of the file's bytes
        u8 data[size] @ header.header_size + position;
    }
};

Entry root @ 0x0C;
char data_marker[4] @ header.header_size - 4;
