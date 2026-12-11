// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Fallout 1 DAT archive
#pragma endian big

// Header, length-prefixed directory names, one block per directory with its file entries.
// Community-documented: https://fodev.net/files/fo2/dat.html

struct PStr {
    u8 len;
    char str[len];
};

struct File {
    PStr name;
    u32 attributes;   // 0x20 plain, 0x40 LZSS blocks, 0x10 or 0 one LZSS stream
    u32 offset;       // from the start of the archive
    u32 size;         // original size
    u32 packed_size;  // 0 for plain files
    u8 data[(attributes & 0xF0) == 0x20 ? size : packed_size] @ offset;
};

struct Dir {
    u32 file_count;
    u32 unknown1;
    u32 unknown2;     // 0x10 in known archives
    u32 timestamp;
    File files[file_count];
};

struct Header {
    u32 dir_count;
    u32 unknown1;
    u32 unknown2;
    u32 timestamp;
};

Header header @ 0x00;
PStr dir_names[header.dir_count] @ 0x10;
Dir dirs[header.dir_count] @ $;
