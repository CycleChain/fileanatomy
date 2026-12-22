// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description tar
#pragma MIME application/x-tar
#pragma endian big

import std.mem;

// POSIX.1 ustar / pax and GNU tar. Each entry is a 512-byte header followed by
// its data, padded with zeros to the next 512-byte boundary. Header numbers are
// octal ASCII ending in NUL or space; GNU base-256 numbers have the high bit
// of the first byte set. The first all-zero block ends the entry list; it, the
// second zero block, record padding and any trailing bytes form the trailer.

enum TypeFlag : u8 {
    RegularOld = 0x00,
    Regular = 0x30,
    HardLink = 0x31,
    Symlink = 0x32,
    CharDevice = 0x33,
    BlockDevice = 0x34,
    Directory = 0x35,
    FIFO = 0x36,
    Contiguous = 0x37,
    GnuDumpDir = 0x44,
    GnuLongLink = 0x4B,
    GnuLongName = 0x4C,
    GnuMultiVolume = 0x4D,
    GnuSparse = 0x53,
    GnuVolumeLabel = 0x56,
    PaxGlobal = 0x67,
    PaxExtended = 0x78
};

// Octal ASCII (leading spaces allowed) or GNU base-256 number at off, len bytes.
fn num_at(u128 off, u128 len) {
    u128 x = 0;
    u128 i = 0;
    u8 c = 0;
    u8 first = std::mem::read_unsigned(off, 1);
    if (first & 0x80) {
        x = first & 0x3F;
        i = 1;
        while (i < len) {
            x = x * 256 + std::mem::read_unsigned(off + i, 1);
            i = i + 1;
        }
        return x;
    }
    while (i < len && std::mem::read_unsigned(off + i, 1) == 0x20) {
        i = i + 1;
    }
    while (i < len) {
        c = std::mem::read_unsigned(off + i, 1);
        if (c < 0x30 || c > 0x37) {
            break;
        }
        x = x * 8 + (c - 0x30);
        i = i + 1;
    }
    return x;
};

// Decimal ASCII number at off; returns 0 when there is no digit.
fn dec_at(u128 off, u128 end) {
    u128 x = 0;
    u128 i = off;
    u8 c = 0;
    while (i < end && i - off < 20) {
        c = std::mem::read_unsigned(i, 1);
        if (c < 0x30 || c > 0x39) {
            break;
        }
        x = x * 10 + (c - 0x30);
        i = i + 1;
    }
    return x;
};

// "ustar" at off+257; byte 262 is NUL for POSIX and a space for old GNU.
fn ustar_kind(u128 off) {
    if (std::mem::read_unsigned(off + 257, 1) != 0x75 ||
        std::mem::read_unsigned(off + 258, 1) != 0x73 ||
        std::mem::read_unsigned(off + 259, 1) != 0x74 ||
        std::mem::read_unsigned(off + 260, 1) != 0x61 ||
        std::mem::read_unsigned(off + 261, 1) != 0x72)
        return 0;
    u8 c = std::mem::read_unsigned(off + 262, 1);
    if (c == 0x00)
        return 1;
    if (c == 0x20)
        return 2;
    return 0;
};

// An all-zero block has no name and no checksum.
fn is_zero_block(u128 off) {
    return std::mem::read_unsigned(off, 1) == 0 && std::mem::read_unsigned(off + 148, 1) == 0;
};

struct Header {
    auto kind = ustar_kind($);
    char name[100] [[comment("Path of the entry; with ustar the prefix field holds the leading directories")]];
    char mode[8] [[comment("Permission bits, octal")]];
    char uid[8] [[comment("Owner user ID, octal")]];
    char gid[8] [[comment("Owner group ID, octal")]];
    char size[12] [[comment("Data length, octal ASCII or GNU base-256")]];
    char mtime[12] [[comment("Modification time, Unix seconds in octal")]];
    char checksum[8] [[comment("Sum of all 512 header bytes with this field counted as spaces, octal")]];
    TypeFlag type_flag;
    char link_name[100] [[comment("Target of a hard or symbolic link")]];
    char magic[6] [[comment("ustar\\0 for POSIX, ustar + space for old GNU, zeros for V7")]];
    char version[2] [[comment("00 for POSIX, space + NUL for old GNU")]];
    if (kind != 0) {
        char user_name[32];
        char group_name[32];
        char dev_major[8] [[comment("Device major number, octal")]];
        char dev_minor[8] [[comment("Device minor number, octal")]];
        if (kind == 1) {
            char prefix[155] [[comment("Leading directories of a long path, joined to the name with /")]];
            padding[12];
        } else {
            char atime[12] [[comment("GNU access time, octal, usually zero")]];
            char ctime[12] [[comment("GNU status change time, octal, usually zero")]];
            u8 gnu_sparse[143] [[comment("Multi-volume offset, four sparse map entries, extension flag, real size, padding")]];
        }
    } else {
        padding[247];
    }
} [[color("4A90D9")]];

struct PaxRecord {
    auto n = dec_at($, parent.data_end);
    if (n == 0 || $ + n > parent.data_end)
        n = parent.data_end - $;
    char record[n] [[comment("length key=value\\n; overrides the matching header field of the next entry (all entries for 'g')")]];
};

struct SparseMap {
    u8 entries[504] [[comment("21 pairs of offset and length, 12 octal bytes each")]];
    u8 is_extended [[comment("Not zero when another block follows")]];
    padding[7];
};

struct Entry {
    auto base = $;
    Header header;
    auto t = header.type_flag;
    auto size = num_at(base + 124, 12);
    // these types carry no data blocks whatever the size field says
    if (t == TypeFlag::HardLink || t == TypeFlag::Symlink || t == TypeFlag::CharDevice || t == TypeFlag::BlockDevice ||
        t == TypeFlag::Directory || t == TypeFlag::FIFO)
        size = 0;
    // byte 482 of an old GNU sparse header, then byte 504 of each block, say that the map goes on
    if (t == TypeFlag::GnuSparse && header.kind == 2 && std::mem::read_unsigned(base + 482, 1) != 0)
        SparseMap sparse_maps[while($ == base + 512 || std::mem::read_unsigned($ - 8, 1) != 0)];
    auto data = $;
    if (data + size > std::mem::size())
        size = std::mem::size() - data;
    auto data_end = data + size;
    if (size > 0) {
        match (t) {
            (TypeFlag::PaxExtended | TypeFlag::PaxGlobal):
                PaxRecord records[while($ < data_end)];
            (TypeFlag::GnuLongName | TypeFlag::GnuLongLink):
                char long_name[size] [[color("E0A030")]];
            (_):
                u8 content[size] [[color("50B060")]];
        }
        auto pad = (512 - size % 512) % 512;
        if (data_end + pad > std::mem::size())
            pad = std::mem::size() - data_end;
        if (pad > 0)
            padding[pad];
    }
};

struct TAR {
    Entry entries[while($ + 512 <= std::mem::size() && !is_zero_block($))];
    u8 trailer[while(!std::mem::eof())] [[comment("End-of-archive zero blocks, record padding, trailing data")]];
};

TAR file @ 0x00;
