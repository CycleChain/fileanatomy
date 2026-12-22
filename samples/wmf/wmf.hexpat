// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Windows Metafile (WMF)
#pragma MIME image/wmf
#pragma endian little

// Optional Aldus placeable header, META_HEADER and records up to META_EOF.
// Spec: [MS-WMF] Windows Metafile Format

import std.mem;

enum Function : u16 {
    EOF = 0x0000, SETBKMODE = 0x0102, SETMAPMODE = 0x0103, SELECTOBJECT = 0x012D,
    DELETEOBJECT = 0x01F0, SETBKCOLOR = 0x0201, SETTEXTCOLOR = 0x0209,
    SETWINDOWORG = 0x020B, SETWINDOWEXT = 0x020C, LINETO = 0x0213, MOVETO = 0x0214,
    CREATEPENINDIRECT = 0x02FA, CREATEBRUSHINDIRECT = 0x02FC, POLYGON = 0x0324,
    POLYLINE = 0x0325, ELLIPSE = 0x0418, RECTANGLE = 0x041B, TEXTOUT = 0x0521,
    ROUNDRECT = 0x061C, STRETCHDIB = 0x0F43
};

struct PlaceableHeader {
    u32 key;
    u16 handle;
    s16 left, top, right, bottom;
    u16 units_per_inch;
    u32 reserved;
    u16 checksum;
};

struct MetaHeader {
    u16 type;
    u16 header_size_words;
    u16 version;
    u32 size_words; // without the placeable header; some writers count it too
    u16 num_objects;
    u32 max_record_words;
    u16 num_members;
};

bool done = false;
struct Record {
    u32 size_words;
    Function function;
    u8 params[size_words * 2 - 6];
    if (function == Function::EOF) done = true;
};

u32 start = 0;
if (std::mem::read_unsigned(0, 4) == 0x9AC6CDD7) {
    PlaceableHeader placeable @ 0x00;
    start = 22;
}
MetaHeader header @ start;
Record records[while(!done && $ + 6 <= std::mem::size())] @ start + 18;
