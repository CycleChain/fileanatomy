// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PNG
#pragma MIME image/png
#pragma endian big

// PNG / APNG: 8-byte signature, then chunks (length, type, data, CRC-32) until IEND.
// Spec: https://www.w3.org/TR/png-3/
// Compressed payloads (IDAT, zTXt, iTXt, iCCP) are shown as raw bytes, not inflated.

import std.mem;

enum ColorType : u8 {
    Greyscale = 0,
    Truecolor = 2,
    Indexed = 3,
    GreyscaleAlpha = 4,
    TruecolorAlpha = 6
};

enum Interlace : u8 {
    None = 0,
    Adam7 = 1
};

enum PhysUnit : u8 {
    Unknown = 0,
    Meter = 1
};

enum SrgbIntent : u8 {
    Perceptual = 0,
    RelativeColorimetric = 1,
    Saturation = 2,
    AbsoluteColorimetric = 3
};

struct IHDR {
    u32 width [[comment("Width in pixels")]];
    u32 height [[comment("Height in pixels")]];
    u8 bit_depth [[comment("Bits per channel or palette index: 1, 2, 4, 8 or 16")]];
    ColorType color_type [[comment("Bit 0 palette, bit 1 colour, bit 2 alpha")]];
    u8 compression_method [[comment("Always 0: deflate")]];
    u8 filter_method [[comment("Always 0: adaptive, 5 filters per row")]];
    Interlace interlace_method;
};

struct RGB {
    u8 r;
    u8 g;
    u8 b;
};

struct pHYs {
    u32 pixels_per_unit_x;
    u32 pixels_per_unit_y;
    PhysUnit unit;
};

struct gAMA {
    u32 gamma [[comment("Gamma times 100000")]];
};

struct sRGB {
    SrgbIntent render_intent;
};

struct tIME {
    u16 year;
    u8 month;
    u8 day;
    u8 hour;
    u8 minute;
    u8 second;
};

struct cHRM {
    u32 white_x;
    u32 white_y;
    u32 red_x;
    u32 red_y;
    u32 green_x;
    u32 green_y;
    u32 blue_x;
    u32 blue_y;
};

struct acTL {
    u32 num_frames;
    u32 num_plays [[comment("0 means loop forever")]];
};

struct tEXt {
    auto end = $ + parent.length;
    char keyword[while($ < end && std::mem::read_unsigned($, 1) != 0x00)];
    if ($ < end) {
        u8 separator [[comment("0x00")]];
    }
    char text[end - $] [[comment("Latin-1 text")]];
};

fn chunk_name(auto c) {
    return c.chunk_type;
};

struct Chunk {
    u32 length [[comment("Length of the data field only (excludes type and CRC)")]];
    char chunk_type[4] [[comment("Letter case: 1st upper = critical, 2nd upper = public, 4th lower = safe to copy")]];
    auto data_start = $;
    auto data_end = data_start + length;

    match (chunk_type) {
        ("IHDR"): IHDR ihdr [[color("E06C75")]];
        ("PLTE"): RGB palette[length / 3] [[color("C678DD")]];
        ("tEXt"): tEXt text;
        ("pHYs"): pHYs phys;
        ("gAMA"): gAMA gama;
        ("sRGB"): sRGB srgb;
        ("tIME"): tIME time;
        ("cHRM"): cHRM chrm;
        ("acTL"): acTL actl;
        (_): u8 data[length] [[comment("Raw chunk data (IDAT is a zlib stream, raw DEFLATE after CgBI)")]];
    }

    // Skip any bytes a known chunk did not consume, so the CRC lines up.
    if ($ < data_end) {
        padding[data_end - $];
    }

    u32 crc [[comment("CRC-32 over type and data")]];
} [[format("chunk_name")]];

struct PNG {
    u8 signature[8] [[comment("89 50 4E 47 0D 0A 1A 0A")]];
    Chunk chunks[while(!std::mem::eof())];
};

PNG file @ 0x00;
