// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Apache Parquet columnar file
#pragma MIME application/vnd.apache.parquet
#pragma endian little
#pragma array_limit 0x100000

// A table stored column by column. PAR1 at both ends; in front of the last one the length of the footer, a
// FileMetaData structure in the Thrift compact protocol that says where the pages of every column are. PARE
// marks an encrypted footer. Any Thrift structure is decoded here by its wire types; the names of the field
// numbers are in parquet.thrift. Spec: https://github.com/apache/parquet-format

import std.mem;
import std.sys;

enum Wire : u8 {
    Stop = 0,
    True = 1,
    False = 2,
    Int8 = 3,
    Int16 = 4,
    Int32 = 5,
    Int64 = 6,
    Double = 7,
    Binary = 8,
    List = 9,
    Set = 10,
    Map = 11,
    Struct = 12,
    Uuid = 13
};

// Bytes of the variable-length number at `at`: the top bit says that another byte follows.
fn varint_len(u64 at) {
    u64 i = 0;
    while (i < 9 && (std::mem::read_unsigned(at + i, 1) & 0x80) != 0) i += 1;
    return i + 1;
};

// Its value: seven bits per byte, the lowest first.
fn varint_value(u64 at) {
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

// Integers are zigzag coded: 0, 1, 2, 3 stand for 0, -1, 1, -2.
fn zigzag_value(u64 at) {
    u64 v = varint_value(at);
    s128 half = v >> 1;
    if ((v & 1) == 1) return -half - 1;
    return half;
};

fn fmt_size(auto v) { return std::format("{}", varint_value(addressof(v))); };
fn fmt_int(auto v) { return std::format("{}", zigzag_value(addressof(v))); };

struct Size { u8 bytes[varint_len($)]; } [[format("fmt_size")]];
struct Int { u8 bytes[varint_len($)]; } [[format("fmt_int")]];

struct Binary {
    u64 length = varint_value($);
    Size size;
    char data[length];
};

// forward declarations for the recursive types
using Item;
using ThriftStruct;

// list elements read their type from the list's `type`
struct List {
    u8 header;
    u8 type = header & 0x0F;
    u64 count = header >> 4;
    if (count == 15) {
        count = varint_value($);
        Size size;
    }
    if (count > 0)
        Item elements[count];
};

struct Item {
    match (parent.type) {
        (Wire::True | Wire::False | Wire::Int8): s8 value;
        (Wire::Int16 | Wire::Int32 | Wire::Int64): Int value;
        (Wire::Double): double value;
        (Wire::Binary): Binary value;
        (Wire::List | Wire::Set): List value;
        (Wire::Struct): ThriftStruct value;
    }
};

struct Field {
    u8 header;
    u8 type = header & 0x0F;
    // the high half is the distance from the field number before; 0 when the number itself follows
    if ((header >> 4) == 0) Int id;
    // a boolean has no value here: the type says true or false
    match (type) {
        (Wire::Int8): s8 value;
        (Wire::Int16 | Wire::Int32 | Wire::Int64): Int value;
        (Wire::Double): double value;
        (Wire::Binary): Binary value;
        (Wire::List | Wire::Set): List value;
        (Wire::Struct): ThriftStruct value;
    }
};

struct ThriftStruct {
    Field fields[while(std::mem::read_unsigned($, 1) != 0)];
    u8 stop;
};

struct EncryptedModule {
    u32 length;
    u8 nonce[12];
    u8 ciphertext[length - 28];
    u8 tag[16];
};

// PageHeader: fields 1 to 3 are the page type, the uncompressed and the compressed size
struct Page {
    ThriftStruct header;
    u8 data[zigzag_value(addressof(header.fields[2].value))];
};

struct EncryptedFooter {
    ThriftStruct crypto_metadata;
    EncryptedModule footer;
};

char magic[4] @ 0;
std::assert(magic == "PAR1" || magic == "PARE", "Not a Parquet file");
u32 footer_length @ std::mem::size() - 8;
char magic_end[4] @ std::mem::size() - 4;
u64 footer_offset = std::mem::size() - 8 - footer_length;

if (magic_end == "PARE") {
    EncryptedFooter encrypted_footer @ footer_offset;
} else {
    ThriftStruct file_metadata @ footer_offset;
    if (footer_offset > 4)
        Page first_page @ 4;
}
