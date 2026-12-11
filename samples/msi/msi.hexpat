// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Windows Installer package (MSI, Compound File Binary)
#pragma MIME application/x-msi
#pragma endian little

// Compound File Binary: 512-byte header, FAT sectors, directory of 128-byte entries, streams.
// Spec: [MS-CFB] https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/

import std.mem;

struct Header {
    u8 signature[8];
    u8 clsid[16];
    u16 minor_version;
    u16 major_version;
    u16 byte_order;
    u16 sector_shift;
    u16 mini_sector_shift;
    padding[6];
    u32 num_dir_sectors;
    u32 num_fat_sectors;
    u32 first_dir_sector;
    u32 transaction_signature;
    u32 mini_stream_cutoff;
    u32 first_mini_fat_sector;
    u32 num_mini_fat_sectors;
    u32 first_difat_sector;
    u32 num_difat_sectors;
    u32 difat[109];
};

struct DirEntry {
    char16 name[32];
    u16 name_length;
    u8 object_type;
    u8 color;
    u32 left_sibling;
    u32 right_sibling;
    u32 child;
    u8 clsid[16];
    u32 state_bits;
    u64 created;
    u64 modified;
    u32 start_sector;
    u64 stream_size;
};

Header header @ 0x00;
u32 sector_size = 1 << header.sector_shift;
u32 fat[sector_size / 4] @ (header.difat[0] + 1) * sector_size;
DirEntry directory[sector_size / 128] @ (header.first_dir_sector + 1) * sector_size;
