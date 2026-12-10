// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Android package (APK)
#pragma MIME application/vnd.android.package-archive
#pragma endian little

// A ZIP archive with the APK Signing Block right before the central directory.
// Spec: https://source.android.com/docs/security/features/apksigning/v2
// Assumes no ZIP comment, so the EOCD is the last 22 bytes.

import std.mem;

struct EOCD {
    u32 magic;
    u16 disk;
    u16 cd_disk;
    u16 entries_on_disk;
    u16 entries;
    u32 cd_size;
    u32 cd_offset;
    u16 comment_length;
};

struct Pair {
    u64 length;
    u32 id;
    u8 value[length - 4];
};

struct SigningBlock {
    u64 size;
    Pair pairs[while($ < addressof(size) + size - 16)];
    u64 size_again;
    char magic[16];
};

struct CentralEntry {
    u32 magic;
    u8 fixed[24];
    u16 name_length;
    u16 extra_length;
    u16 comment_length;
    u8 rest[12];
    char name[name_length];
    u8 extra[extra_length];
    u8 comment[comment_length];
};

EOCD eocd @ std::mem::size() - 22;
u64 block_size @ eocd.cd_offset - 24;
SigningBlock signing_block @ eocd.cd_offset - block_size - 8;
CentralEntry central[eocd.entries] @ eocd.cd_offset;
