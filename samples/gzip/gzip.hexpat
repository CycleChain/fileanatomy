// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description gzip
#pragma MIME application/gzip
#pragma endian little

import std.mem;

// RFC 1952. One member is mapped: the end of the DEFLATE stream is only known
// after inflating, so the last 8 bytes of the file are taken as the trailer.

enum CompressionMethod : u8 {
    Deflate = 8
};

enum ExtraFlags : u8 {
    None = 0,
    MaximumCompression = 2,
    FastestCompression = 4
};

enum OS : u8 {
    FAT = 0,
    Amiga = 1,
    VMS = 2,
    Unix = 3,
    VM_CMS = 4,
    AtariTOS = 5,
    HPFS = 6,
    Macintosh = 7,
    Z_System = 8,
    CP_M = 9,
    TOPS_20 = 10,
    NTFS = 11,
    QDOS = 12,
    AcornRISCOS = 13,
    Unknown = 255
};

enum BlockType : u8 {
    Stored = 0,
    FixedHuffman = 1,
    DynamicHuffman = 2,
    Reserved = 3
};

// bit 0 first
bitfield Flags {
    FTEXT : 1;
    FHCRC : 1;
    FEXTRA : 1;
    FNAME : 1;
    FCOMMENT : 1;
    reserved : 3;
};

bitfield FirstBlockHeader {
    BFINAL : 1;
    BlockType BTYPE : 2;
    padding : 5;
};

struct Subfield {
    char id[2] [[comment("SI1 SI2, e.g. AP (Apollo) or RA (random access)")]];
    u16 length;
    u8 data[length];
};

struct ExtraField {
    u16 xlen [[comment("XLEN, total size of the subfields")]];
    auto end = $ + xlen;
    Subfield subfields[while($ + 4 <= end)];
    if ($ < end)
        u8 rest[end - $] [[comment("Bytes that do not form a whole subfield")]];
};

struct CString {
    char text[while(std::mem::read_unsigned($, 1) != 0x00)];
    u8 terminator;
};

struct Trailer {
    u32 crc32 [[comment("CRC-32 of the uncompressed data")]];
    u32 isize [[comment("Size of the original data modulo 2^32")]];
};

struct GZIP {
    u8 id[2] [[comment("1F 8B"), color("FF6B6B")]];
    CompressionMethod cm;
    Flags flags;
    u32 mtime [[comment("Unix time of the original file; 0 means not set")]];
    ExtraFlags xfl [[comment("XFL, compressor hint for DEFLATE")]];
    OS os;
    if (flags.FEXTRA)
        ExtraField extra;
    if (flags.FNAME)
        CString name [[comment("Original file name, ISO 8859-1")]];
    if (flags.FCOMMENT)
        CString comment [[comment("Comment, ISO 8859-1")]];
    if (flags.FHCRC)
        u16 header_crc16 [[comment("Low 16 bits of the CRC-32 of the header bytes before it")]];
    auto data_size = std::mem::size() - $ - 8;
    if (data_size > 0)
        FirstBlockHeader first_block @ $ [[comment("Low 3 bits of the first DEFLATE byte")]];
    u8 deflate_data[data_size] [[comment("DEFLATE blocks (RFC 1951)"), color("4D96FF")]];
    Trailer trailer;
};

GZIP file @ 0x00;
