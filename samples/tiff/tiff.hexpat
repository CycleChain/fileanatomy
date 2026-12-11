// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description TIFF image and the Exif TIFF structure
#pragma MIME image/tiff

// Header, the IFD0 -> IFD1 chain, Exif and GPS sub-IFDs and out-of-line values (strips are not followed).
// Offsets count from the byte-order field; a raw Exif blob ("Exif\0\0") is shifted by 6.
// Spec: TIFF Revision 6.0 (1992), Exif 2.32 (CIPA DC-008)

import std.mem;
import std.core;

enum FieldType : u16 {
    BYTE = 1, ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, SBYTE = 6, UNDEFINED = 7,
    SSHORT = 8, SLONG = 9, SRATIONAL = 10, FLOAT = 11, DOUBLE = 12, IFD = 13
};

enum Tag : u16 {
    ImageWidth = 0x100, ImageLength = 0x101, BitsPerSample = 0x102, Compression = 0x103,
    PhotometricInterpretation = 0x106, ImageDescription = 0x10E, Make = 0x10F, Model = 0x110,
    StripOffsets = 0x111, Orientation = 0x112, SamplesPerPixel = 0x115, RowsPerStrip = 0x116,
    StripByteCounts = 0x117, XResolution = 0x11A, YResolution = 0x11B, PlanarConfiguration = 0x11C,
    ResolutionUnit = 0x128, Software = 0x131, DateTime = 0x132, TileOffsets = 0x144,
    TileByteCounts = 0x145, SubIFDs = 0x14A, ExifIFD = 0x8769, GPSIFD = 0x8825,
    ExposureTime = 0x829A, FNumber = 0x829D, ISOSpeedRatings = 0x8827, ExifVersion = 0x9000,
    DateTimeOriginal = 0x9003, ColorSpace = 0xA001
};

u32 base = std::mem::read_string(0, 6) == "Exif\x00\x00" ? 6 : 0;

fn type_size(FieldType t) {
    match (t) {
        (FieldType::SHORT | FieldType::SSHORT): return 2;
        (FieldType::LONG | FieldType::SLONG | FieldType::FLOAT | FieldType::IFD): return 4;
        (FieldType::RATIONAL | FieldType::SRATIONAL | FieldType::DOUBLE): return 8;
        (_): return 1;
    }
};

struct IFD;

struct Entry {
    Tag tag;
    FieldType type;
    u32 count;
    u32 value_or_offset;
    u32 size = type_size(type) * count;
    if (size > 4 && base + value_or_offset + size <= std::mem::size())
        u8 data[size] @ base + value_or_offset;
    if ((tag == Tag::ExifIFD || tag == Tag::GPSIFD) && value_or_offset >= 8)
        IFD sub_ifd @ base + value_or_offset;
};

struct IFD {
    u16 entry_count;
    Entry entries[entry_count];
    u32 next_ifd;
    if (next_ifd != 0 && base + next_ifd + 2 <= std::mem::size())
        IFD next @ base + next_ifd;
};

struct Header {
    char byte_order[2];
    u16 magic;
    u32 ifd0_offset;
};

if (std::mem::read_string(base, 2) == "MM")
    std::core::set_endian(std::mem::Endian::Big);
else
    std::core::set_endian(std::mem::Endian::Little);

if (base == 6) char exif_id[6] @ 0x00;
Header header @ base;
IFD ifd0 @ base + header.ifd0_offset;
