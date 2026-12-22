// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description dBASE / FoxPro DBF table
#pragma endian little

// Header, column descriptors ended by 0x0D, the Visual FoxPro backlink, records and the 0x1A marker.
// Spec: dBASE III PLUS / dBASE IV table file structure, Visual FoxPro table file structure

import std.mem;

struct Header {
    u8 version;
    u8 year;      // year minus 1900, or its last two digits (below 80 means 20xx)
    u8 month;
    u8 day;
    u32 num_records;
    u16 header_len;
    u16 record_len;
    padding[2];
    u8 incomplete_transaction;
    u8 encryption;
    padding[12];
    u8 table_flags;
    u8 language_driver;
    padding[2];
};

struct Column {
    char name[11];   // in the code page of language_driver
    char type;
    u32 address;
    u8 length;
    u8 decimals;
    padding[14];
};

Header header @ 0x00;
u32 num_columns = (header.header_len - 33 - (header.version >= 0x30 && header.version <= 0x32 ? 263 : 0)) / 32;
Column columns[num_columns] @ 0x20;
u8 terminator @ 0x20 + num_columns * 32;
if (header.version >= 0x30 && header.version <= 0x32)
    char backlink[263] @ 0x21 + num_columns * 32;

struct Record {
    char deletion_flag;   // ' ' live, '*' deleted
    u8 data[header.record_len - 1];
};

Record records[header.num_records] @ header.header_len;
u32 eof_at = header.header_len + header.num_records * header.record_len;
if (eof_at < std::mem::size())
    u8 eof_marker @ eof_at;
