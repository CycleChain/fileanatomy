// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description InfluxDB TSM
#pragma endian big

// InfluxDB TSM file (tsm1 storage engine):
// https://docs.influxdata.com/influxdb/v1/concepts/storage_engine/
// https://github.com/influxdata/influxdb/tree/1.8/tsdb/engine/tsm1
// Header, data blocks, an index sorted by key, and an 8-byte footer with the index offset.
// Blocks are placed from the index entries; section encodings are named, not decoded.

import std.mem;

enum BlockType : u8 {
    Float = 0,
    Integer = 1,
    Boolean = 2,
    String = 3,
    Unsigned = 4
};

fn uvarint_len(u64 at) {
    u64 i = 0;
    while (i < 10 && (std::mem::read_unsigned(at + i, 1) & 0x80) != 0) i += 1;
    return i + 1;
};

fn uvarint_value(u64 at) {
    u64 v = 0;
    u64 i = 0;
    while (i < 10) {
        u8 b = std::mem::read_unsigned(at + i, 1);
        v |= u64(b & 0x7F) << (7 * i);
        if ((b & 0x80) == 0) break;
        i += 1;
    }
    return v;
};

bitfield Encoding {
    low : 4 [[comment("Timestamps: log10 of the divisor; values: unused")]];
    kind : 4 [[comment("Timestamps/integers: 0 raw, 1 simple8b, 2 RLE; float 1 Gorilla; bool 1 bit-packed; string 1 Snappy")]];
};

struct Section<auto Size> {
    Encoding encoding;
    u8 body[Size - 1];
};

struct Block<auto Size> {
    u32 crc32;
    BlockType type;
    u8 ts_len_bytes[uvarint_len($)];
    u64 ts_len = uvarint_value(addressof(ts_len_bytes));
    Section<ts_len> timestamps;
    Section<Size - 5 - sizeof(ts_len_bytes) - ts_len> values;
};

struct IndexEntry {
    s64 min_time;
    s64 max_time;
    u64 offset;
    u32 size;
    Block<size> block @ offset;
};

struct IndexKey {
    u16 key_len;
    char key[key_len];
    BlockType type;
    u16 count;
    IndexEntry entries[count];
};

struct Header {
    u32 magic;
    u8 version;
};

Header header @ 0x00;
u64 index_offset @ std::mem::size() - 8;
IndexKey index[while($ < std::mem::size() - 8)] @ index_offset;
