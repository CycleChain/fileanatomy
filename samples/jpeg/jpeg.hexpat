// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description JPEG
#pragma MIME image/jpeg
#pragma endian big

// JPEG: a list of marker segments (ITU-T T.81), with JFIF in APP0 and Exif (TIFF) in APP1.
// https://www.w3.org/Graphics/JPEG/itu-t81.pdf
// https://www.w3.org/Graphics/JPEG/jfif3.pdf
// https://www.cipa.jp/std/documents/e/DC-008-Translation-2019-E.pdf

import std.mem;
import std.io;

enum MarkerCode : u8 {
    TEM = 0x01,
    SOF0 = 0xC0, SOF1 = 0xC1, SOF2 = 0xC2, SOF3 = 0xC3,
    DHT = 0xC4,
    SOF5 = 0xC5, SOF6 = 0xC6, SOF7 = 0xC7,
    JPG = 0xC8,
    SOF9 = 0xC9, SOF10 = 0xCA, SOF11 = 0xCB,
    DAC = 0xCC,
    SOF13 = 0xCD, SOF14 = 0xCE, SOF15 = 0xCF,
    RST0 = 0xD0, RST1 = 0xD1, RST2 = 0xD2, RST3 = 0xD3,
    RST4 = 0xD4, RST5 = 0xD5, RST6 = 0xD6, RST7 = 0xD7,
    SOI = 0xD8, EOI = 0xD9, SOS = 0xDA, DQT = 0xDB,
    DNL = 0xDC, DRI = 0xDD, DHP = 0xDE, EXP = 0xDF,
    APP0 = 0xE0, APP1 = 0xE1, APP2 = 0xE2, APP3 = 0xE3,
    APP4 = 0xE4, APP5 = 0xE5, APP6 = 0xE6, APP7 = 0xE7,
    APP8 = 0xE8, APP9 = 0xE9, APP10 = 0xEA, APP11 = 0xEB,
    APP12 = 0xEC, APP13 = 0xED, APP14 = 0xEE, APP15 = 0xEF,
    JPG0 = 0xF0, JPG1 = 0xF1, JPG2 = 0xF2, JPG3 = 0xF3,
    JPG4 = 0xF4, JPG5 = 0xF5, JPG6 = 0xF6, JPG7 = 0xF7,
    JPG8 = 0xF8, JPG9 = 0xF9, JPG10 = 0xFA, JPG11 = 0xFB,
    JPG12 = 0xFC, JPG13 = 0xFD,
    COM = 0xFE
};

enum DensityUnit : u8 {
    AspectRatioOnly = 0,
    DotsPerInch = 1,
    DotsPerCm = 2
};

enum FieldType : u16 {
    BYTE = 1, ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, SBYTE = 6,
    UNDEFINED = 7, SSHORT = 8, SLONG = 9, SRATIONAL = 10, FLOAT = 11, DOUBLE = 12
};

enum TiffTag : u16 {
    ImageDescription = 0x010E,
    Make = 0x010F,
    Model = 0x0110,
    Orientation = 0x0112,
    XResolution = 0x011A,
    YResolution = 0x011B,
    ResolutionUnit = 0x0128,
    Software = 0x0131,
    DateTime = 0x0132,
    Artist = 0x013B,
    JPEGInterchangeFormat = 0x0201,
    JPEGInterchangeFormatLength = 0x0202,
    YCbCrPositioning = 0x0213,
    Copyright = 0x8298,
    ExposureTime = 0x829A,
    FNumber = 0x829D,
    ExifIFDPointer = 0x8769,
    GPSInfoIFDPointer = 0x8825,
    ISOSpeedRatings = 0x8827,
    ExifVersion = 0x9000,
    DateTimeOriginal = 0x9003,
    DateTimeDigitized = 0x9004,
    FocalLength = 0x920A,
    MakerNote = 0x927C,
    UserComment = 0x9286,
    FlashpixVersion = 0xA000,
    ColorSpace = 0xA001,
    PixelXDimension = 0xA002,
    PixelYDimension = 0xA003,
    InteroperabilityIFDPointer = 0xA005
};

// ---- helpers ----

fn fmt_nibbles(u8 v) {
    return std::format("{} / {}", v >> 4, v & 0x0F);
};

fn fmt_dht_class(u8 v) {
    if ((v >> 4) == 0) return std::format("DC / table {}", v & 0x0F);
    return std::format("AC / table {}", v & 0x0F);
};

fn sum16(u128 at) {
    u32 s = 0;
    u32 i = 0;
    while (i < 16) {
        s = s + std::mem::read_unsigned(at + i, 1);
        i = i + 1;
    }
    return s;
};

// End of entropy-coded data: the first 0xFF that is not FF 00 stuffing or an RST0-RST7 marker.
fn scan_end(u128 start) {
    u128 p = start;
    u128 total = std::mem::size();
    while (p + 1 < total) {
        if (std::mem::read_unsigned(p, 1) == 0xFF) {
            u8 n = std::mem::read_unsigned(p + 1, 1);
            if (n != 0x00 && (n < 0xD0 || n > 0xD7)) return p;
            p = p + 2;
        } else {
            p = p + 1;
        }
    }
    return total;
};

// TIFF numbers in either byte order, read byte by byte.
fn rd16(u128 at, bool little) {
    u32 b0 = std::mem::read_unsigned(at, 1);
    u32 b1 = std::mem::read_unsigned(at + 1, 1);
    if (little) return b0 | (b1 << 8);
    return (b0 << 8) | b1;
};

fn rd32(u128 at, bool little) {
    u32 lo = rd16(at, little);
    u32 hi = rd16(at + 2, little);
    if (little) return lo | (hi << 16);
    return (lo << 16) | hi;
};

// Offset stored by a LONG pointer tag (Exif, GPS, Interop IFD) in an IFD's entries, or 0.
fn find_pointer(u128 entries, u32 count, u32 tag, bool little) {
    u32 i = 0;
    while (i < count) {
        u128 e = entries + i * 12;
        if (rd16(e, little) == tag && rd16(e + 2, little) == 4) return rd32(e + 8, little);
        i = i + 1;
    }
    return 0;
};

fn type_size(u32 t) {
    if (t == 3 || t == 8) return 2;
    if (t == 4 || t == 9 || t == 11) return 4;
    if (t == 5 || t == 10 || t == 12) return 8;
    if (t >= 1 && t <= 7) return 1;
    return 0;
};

// ---- Exif / TIFF (offsets are from the TIFF header, Base) ----

struct IFDEntry<auto Base> {
    TiffTag tag;
    FieldType field_type;
    u32 count [[comment("Number of values of the given type")]];
    u32 value_or_offset [[comment("The value itself when it fits in 4 bytes, else an offset from the TIFF header")]];
    auto byte_length = type_size(field_type) * count;
    if (byte_length > 4 && Base + value_or_offset + byte_length <= std::mem::size()) {
        if (field_type == FieldType::ASCII)
            char text[byte_length] @ Base + value_or_offset;
        else
            u8 data[byte_length] @ Base + value_or_offset;
    }
};

struct IFD<auto Base, auto Little> {
    auto self_at = $;
    u16 num_entries [[comment("Number of 12-byte tag entries")]];
    auto entries_at = $;
    IFDEntry<Base> entries[num_entries];
    u32 next_ifd_offset [[comment("0 ends the chain; after IFD0 it points to IFD1 (thumbnail)")]];

    auto exif_at = find_pointer(entries_at, num_entries, 0x8769, Little);
    if (exif_at >= 8 && Base + exif_at + 2 <= std::mem::size()) {
        if (Little) le IFD<Base, Little> exif_ifd @ Base + exif_at;
        else be IFD<Base, Little> exif_ifd @ Base + exif_at;
    }
    auto gps_at = find_pointer(entries_at, num_entries, 0x8825, Little);
    if (gps_at >= 8 && Base + gps_at + 2 <= std::mem::size()) {
        if (Little) le IFD<Base, Little> gps_ifd @ Base + gps_at;
        else be IFD<Base, Little> gps_ifd @ Base + gps_at;
    }
    auto interop_at = find_pointer(entries_at, num_entries, 0xA005, Little);
    if (interop_at >= 8 && Base + interop_at + 2 <= std::mem::size()) {
        if (Little) le IFD<Base, Little> interop_ifd @ Base + interop_at;
        else be IFD<Base, Little> interop_ifd @ Base + interop_at;
    }
    // only forward links, so a looping chain cannot recurse forever
    if (next_ifd_offset != 0 && Base + next_ifd_offset > self_at && Base + next_ifd_offset + 2 <= std::mem::size()) {
        if (Little) le IFD<Base, Little> next_ifd @ Base + next_ifd_offset;
        else be IFD<Base, Little> next_ifd @ Base + next_ifd_offset;
    }
};

struct TiffHeader<auto Base, auto Little> {
    u16 magic [[comment("Always 42")]];
    u32 ifd0_offset [[comment("Offset of IFD0 from the byte-order field")]];
    if (ifd0_offset >= 8 && Base + ifd0_offset + 2 <= std::mem::size()) {
        if (Little) le IFD<Base, Little> ifd0 @ Base + ifd0_offset;
        else be IFD<Base, Little> ifd0 @ Base + ifd0_offset;
    }
};

struct Tiff {
    auto base = $;
    char byte_order[2] [[comment("II little-endian, MM big-endian")]];
    if (byte_order == "II")
        le TiffHeader<base, true> header;
    else
        be TiffHeader<base, false> header;
};

// ---- segment bodies ----

struct JFIF {
    u8 version_major;
    u8 version_minor;
    DensityUnit density_units;
    u16 density_x;
    u16 density_y;
    u8 thumbnail_width;
    u8 thumbnail_height;
    if (thumbnail_width * thumbnail_height > 0)
        u8 thumbnail_rgb[3 * thumbnail_width * thumbnail_height] [[comment("Uncompressed 24-bit RGB thumbnail")]];
};

struct FrameComponent {
    u8 id;
    u8 sampling [[format("fmt_nibbles"), comment("Horizontal / vertical sampling factors")]];
    u8 quant_table_id;
};

struct FrameHeader {
    u8 precision [[comment("Bits per sample, 8 for baseline")]];
    u16 height [[comment("Number of lines; 0 means a DNL marker gives it later")]];
    u16 width;
    u8 num_components [[comment("1 greyscale, 3 YCbCr, 4 CMYK")]];
    FrameComponent components[num_components];
};

struct HuffmanTable {
    u8 class_id [[format("fmt_dht_class"), comment("High nibble: 0 DC, 1 AC. Low nibble: destination 0-3")]];
    u8 code_counts[16] [[comment("Number of codes of each length, 1 to 16 bits")]];
    auto n = sum16(addressof(code_counts));
    if (n > 0)
        u8 symbols[n] [[comment("Values assigned to the codes, shortest code first")]];
};

struct QuantTable {
    u8 precision_id [[format("fmt_nibbles"), comment("High nibble: 0 for 8-bit, 1 for 16-bit values. Low nibble: destination 0-3")]];
    if ((precision_id >> 4) == 0)
        u8 values[64] [[comment("64 coefficients in zig-zag order")]];
    else
        u16 values[64] [[comment("64 coefficients in zig-zag order")]];
};

struct ScanComponent {
    u8 id;
    u8 tables [[format("fmt_nibbles"), comment("DC / AC Huffman table ids")]];
};

struct ScanHeader {
    u8 num_components;
    ScanComponent components[num_components];
    u8 spectral_start;
    u8 spectral_end [[comment("63 for a baseline scan; a narrower range means a progressive scan")]];
    u8 approximation [[format("fmt_nibbles"), comment("Successive approximation Ah / Al")]];
};

struct Segment {
    u8 magic [[color("FF5555"), comment("Always 0xFF")]];
    if (std::mem::read_unsigned($, 1) == 0xFF)
        u8 fill[while(std::mem::read_unsigned($, 1) == 0xFF)] [[comment("Extra 0xFF fill bytes")]];
    MarkerCode marker [[color("FF5555")]];
    auto code = std::mem::read_unsigned($ - 1, 1);

    // TEM, RST0-RST7, SOI and EOI stand alone with no length
    if (!(code == 0x01 || (code >= 0xD0 && code <= 0xD9))) {
        u16 length [[color("55AAFF"), comment("Segment length including these 2 bytes, excluding the marker")]];
        auto seg_end = $ + length - 2;

        if (code >= 0xC0 && code <= 0xCF && code != 0xC4 && code != 0xC8 && code != 0xCC) {
            FrameHeader frame;
        } else if (code == 0xC4) {
            HuffmanTable huffman_tables[while($ + 17 <= seg_end)];
        } else if (code == 0xDB) {
            QuantTable quant_tables[while($ + 65 <= seg_end)];
        } else if (code == 0xDA) {
            ScanHeader scan;
        } else if (code == 0xDD) {
            u16 restart_interval [[comment("MCUs between RST markers; 0 turns them off")]];
        } else if (code == 0xFE) {
            if (seg_end > $) char text[seg_end - $];
        } else if (code >= 0xE0 && code <= 0xEF && seg_end > $) {
            char identifier[while($ < seg_end && std::mem::read_unsigned($, 1) != 0x00)] [[comment("Names the content of this application segment")]];
            if ($ < seg_end) u8 identifier_terminator;
            if (code == 0xE0 && identifier == "JFIF") {
                JFIF jfif;
            } else if (code == 0xE1 && identifier == "Exif" && $ + 9 <= seg_end) {
                u8 pad [[comment("Second null after Exif")]];
                Tiff tiff;
            }
        }
        // anything the branches above left inside the segment, including the
        // area the Exif IFDs (placed above) live in
        if ($ < seg_end) u8 data[seg_end - $];

        if (code == 0xDA) {
            auto scan_stop = scan_end($);
            if (scan_stop > $)
                u8 scan_data[scan_stop - $] [[color("888888"), comment("Entropy-coded data; FF 00 is a literal 0xFF, FF D0-FF D7 are restart markers")]];
        }
    }
};

struct JPEG {
    // stop at EOI (the previous two bytes are FF D9) or at a byte that is not a marker
    Segment segments[while(!std::mem::eof() && std::mem::read_unsigned($, 1) == 0xFF &&
        ($ < 2 || !(std::mem::read_unsigned($ - 2, 1) == 0xFF && std::mem::read_unsigned($ - 1, 1) == 0xD9)))];
    if (!std::mem::eof())
        u8 trailing_data[std::mem::size() - $] [[comment("Bytes after EOI, for example an MPF image or a motion-photo video")]];
};

JPEG file @ 0x00;
