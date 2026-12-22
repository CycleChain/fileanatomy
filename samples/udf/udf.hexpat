// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description UDF disc image
#pragma endian little

// System area (32768 bytes), volume recognition sequence, the anchor in sector 256, the volume
// descriptor sequences, then the file set, root directory and space bitmap of a physical partition.
// Tries sectors of 2048, 512 and 4096 bytes. The block numbers of virtual, sparable and metadata
// partitions are not translated.
// Spec: ECMA-167 and OSTA UDF

import std.mem;

enum TagId : u16 {
    None = 0, Primary = 1, Anchor = 2, Pointer = 3, ImplementationUse = 4, Partition = 5,
    LogicalVolume = 6, UnallocatedSpace = 7, Terminating = 8, Integrity = 9,
    FileSet = 256, FileIdentifier = 257, AllocationExtent = 258, IndirectEntry = 259,
    TerminalEntry = 260, FileEntry = 261, ExtendedAttributes = 262, UnallocatedSpaceEntry = 263,
    SpaceBitmap = 264, PartitionIntegrity = 265, ExtendedFileEntry = 266
};

struct Tag {
    TagId identifier;
    u16 version;
    u8 checksum;
    padding[1];
    u16 serial;
    u16 crc;
    u16 crc_length;
    u32 location;
};

struct Extent { u32 length; u32 location; };
struct ShortAd { u32 type_and_length; u32 block; };
struct LongAd { u32 type_and_length; u32 block; u16 partition; u8 implementation_use[6]; };
struct Regid { u8 flags; char identifier[23]; u8 suffix[8]; };
struct Charspec { u8 type; char info[63]; };
struct Timestamp { u16 type_and_zone; s16 year; u8 month; u8 day; u8 hour; u8 minute; u8 second; u8 fraction[3]; };

struct Vsd { u8 type; char identifier[5]; u8 version; u8 data[2041]; };

struct Anchor {
    Tag tag;
    Extent main;
    Extent reserve;
    padding[480];
};

fn sector_size() {
    for (u32 i = 0, i < 3, i = i + 1) {
        u32 size = i == 0 ? 2048 : (i == 1 ? 512 : 4096);
        if (std::mem::size() >= 257 * size) {
            if (std::mem::read_unsigned(256 * size, 2) == 2 && std::mem::read_unsigned(256 * size + 12, 4) == 256)
                return size;
        }
    }
    return 2048;
};

u32 SECTOR = sector_size();
// set by the descriptors as they are read
u64 partition_base = 0;
u32 bitmap_block = 0;
u32 bitmap_length = 0;
u32 file_set_block = 0;
u32 integrity_sector = 0;
bool plain = false;

struct PartitionMap {
    u8 type;
    u8 length;
    u8 body[length - 2];
};

struct Descriptor {
    u64 start = $;
    Tag tag;
    if (tag.identifier == TagId::Primary) {
        u32 sequence_number;
        u32 number;
        u8 volume_id[32];
        u16 volume_sequence_number;
        u16 max_volume_sequence_number;
        u16 interchange_level;
        u16 max_interchange_level;
        u32 charset_list;
        u32 max_charset_list;
        u8 volume_set_id[128];
        Charspec descriptor_charset;
        Charspec explanatory_charset;
        Extent abstract;
        Extent copyright;
        Regid application;
        Timestamp recorded;
        Regid implementation;
    } else if (tag.identifier == TagId::ImplementationUse) {
        u32 sequence_number;
        Regid implementation;
        u8 data[460];
    } else if (tag.identifier == TagId::Partition) {
        u32 sequence_number;
        u16 flags;
        u16 number;
        Regid contents;
        ShortAd unallocated_table;
        ShortAd unallocated_bitmap;
        ShortAd integrity_table;
        ShortAd freed_table;
        ShortAd freed_bitmap;
        padding[88];
        u32 access_type;
        u32 first_sector;
        u32 length;
        Regid implementation;
        partition_base = first_sector * SECTOR;
        bitmap_block = unallocated_bitmap.block;
        bitmap_length = unallocated_bitmap.type_and_length & 0x3FFFFFFF;
    } else if (tag.identifier == TagId::LogicalVolume) {
        u32 sequence_number;
        Charspec charset;
        u8 volume_id[128];
        u32 block_size;
        Regid domain;
        LongAd file_set;
        u32 map_table_length;
        u32 num_maps;
        Regid implementation;
        u8 implementation_use[128];
        Extent integrity_sequence;
        PartitionMap maps[num_maps];
        file_set_block = file_set.block;
        integrity_sector = integrity_sequence.location;
        plain = num_maps == 1 && maps[0].type == 1;
    } else if (tag.identifier == TagId::UnallocatedSpace) {
        u32 sequence_number;
        u32 num_extents;
        Extent extents[num_extents];
    } else if (tag.identifier == TagId::Integrity) {
        Timestamp recorded;
        u32 integrity_type;
        Extent next;
        u64 next_unique_id;
        padding[24];
        u32 num_partitions;
        u32 len_implementation_use;
        u32 free_blocks[num_partitions];
        u32 partition_blocks[num_partitions];
        u8 implementation_use[len_implementation_use];
    }
    padding[start + SECTOR - $];
};

struct SpaceBitmap {
    Tag tag;
    u32 num_bits;
    u32 num_bytes;
    u8 bitmap[num_bytes];
};

struct FileSet {
    Tag tag;
    Timestamp recorded;
    u16 interchange_level;
    u16 max_interchange_level;
    u32 charset_list;
    u32 max_charset_list;
    u32 number;
    u32 descriptor_number;
    Charspec volume_charset;
    u8 volume_id[128];
    Charspec charset;
    u8 file_set_id[32];
    u8 copyright_file[32];
    u8 abstract_file[32];
    LongAd root;
    Regid domain;
    LongAd next;
    LongAd system_streams;
    padding[32];
};

struct FileIdentifier {
    Tag tag;
    u16 version;
    u8 characteristics;
    u8 len_name;
    LongAd icb;
    u16 len_implementation_use;
    u8 implementation_use[len_implementation_use];
    u8 name[len_name];
    padding[(4 - (38 + len_implementation_use + len_name) % 4) % 4];
};

struct FileEntry {
    Tag tag;
    bool extended = tag.identifier == TagId::ExtendedFileEntry;
    u32 prior_entries;
    u16 strategy;
    u16 strategy_parameter;
    u16 max_entries;
    padding[1];
    u8 file_type;
    u8 parent[6];
    u16 flags;
    u32 uid;
    u32 gid;
    u32 permissions;
    u16 links;
    u8 record_format;
    u8 record_display;
    u32 record_length;
    u64 information_length;
    if (extended) u64 object_size;
    u64 blocks_recorded;
    Timestamp accessed;
    Timestamp modified;
    if (extended) Timestamp created;
    Timestamp attributes_changed;
    u32 checkpoint;
    if (extended) padding[4];
    LongAd extended_attributes_icb;
    if (extended) LongAd streams_icb;
    Regid implementation;
    u64 unique_id;
    u32 len_extended_attributes;
    u32 len_allocation;
    u8 extended_attributes[len_extended_attributes];
    if ((flags & 7) == 0) {
        ShortAd allocation[len_allocation / 8];
        if (file_type == 4 && len_allocation == 8) {
            u64 data = partition_base + allocation[0].block * SECTOR;
            FileIdentifier entries[while($ < data + information_length)] @ data;
        }
    } else if ((flags & 7) == 3 && file_type == 4) {
        u64 end = $ + len_allocation;
        FileIdentifier entries[while($ < end)];
    } else {
        u8 allocation[len_allocation];
    }
};

u8 system_area[32768] @ 0x00;
Vsd recognition[while(std::mem::read_unsigned($ + 1, 1) != 0)] @ 0x8000;
Anchor anchor @ 256 * SECTOR;
Descriptor main_sequence[while(std::mem::read_unsigned($, 2) != 8 && std::mem::read_unsigned($, 2) != 0)] @ anchor.main.location * SECTOR;
Descriptor reserve_sequence[while(std::mem::read_unsigned($, 2) != 8 && std::mem::read_unsigned($, 2) != 0)] @ anchor.reserve.location * SECTOR;
if (integrity_sector != 0) {
    Descriptor integrity @ integrity_sector * SECTOR;
}
if (plain) {
    if (bitmap_length != 0) {
        SpaceBitmap bitmap @ partition_base + bitmap_block * SECTOR;
    }
    FileSet file_set @ partition_base + file_set_block * SECTOR;
    FileEntry root @ partition_base + file_set.root.block * SECTOR;
}
