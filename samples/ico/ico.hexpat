// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description ICO
#pragma MIME image/vnd.microsoft.icon
#pragma endian little

// Windows icon / cursor: ICONDIR, one ICONDIRENTRY per image, then the images.
// Each image is a BMP without its file header (DIB header, palette, XOR bitmap,
// AND mask) or, since Windows Vista, a complete PNG file.
// Spec: https://learn.microsoft.com/en-us/previous-versions/ms997538(v=msdn.10)

import std.mem;

enum FileType : u16 {
    Icon = 1,
    Cursor = 2
};

enum Compression : u32 {
    RGB = 0,
    RLE8 = 1,
    RLE4 = 2,
    Bitfields = 3,
    JPEG = 4,
    PNG = 5,
    AlphaBitfields = 6
};

struct PngChunk {
    be u32 length;
    char chunk_type[4];
    u8 data[length];
    be u32 crc [[comment("CRC-32 over type and data")]];
};

struct PngImage {
    u8 signature[8] [[color("FF8000")]];
    PngChunk chunks[while($ < parent.ofs_img + parent.len_img)];
};

struct BitmapInfoHeader {
    u32 len_header;
    s32 width;
    s32 height [[comment("Twice the image height: XOR bitmap plus AND mask")]];
    u16 planes;
    u16 bpp;
    Compression compression;
    u32 len_image;
    s32 x_px_per_m;
    s32 y_px_per_m;
    u32 num_colors_used;
    u32 num_colors_important;
    if (len_header > 40)
        u8 rest[len_header - 40];
};

struct RgbQuad {
    u8 blue;
    u8 green;
    u8 red;
    u8 reserved;
};

struct BmpImage {
    auto end = parent.ofs_img + parent.len_img;
    BitmapInfoHeader header [[color("4080FF")]];
    auto w = header.width < 0 ? -header.width : header.width;
    auto h = (header.height < 0 ? -header.height : header.height) / 2;
    auto num_palette = 0;
    if (header.bpp <= 8)
        num_palette = header.num_colors_used != 0 ? header.num_colors_used : 1 << header.bpp;
    if (header.len_header == 40 && (header.compression == Compression::Bitfields || header.compression == Compression::AlphaBitfields))
        u32 masks[header.compression == Compression::AlphaBitfields ? 4 : 3] [[comment("Channel masks: R, G, B (and A)")]];
    RgbQuad color_table[num_palette];
    auto len_xor = ((w * header.bpp + 31) / 32) * 4 * h;
    auto len_and = ((w + 31) / 32) * 4 * h;
    if ($ >= end) len_xor = 0; else if (len_xor > end - $) len_xor = end - $;
    u8 xor_bitmap[len_xor] [[comment("Colour pixels, bottom row first, rows padded to 4 bytes")]];
    if ($ >= end) len_and = 0; else if (len_and > end - $) len_and = end - $;
    u8 and_mask[len_and] [[comment("1 bit per pixel, 1 = transparent")]];
    if ($ < end)
        u8 extra[end - $];
};

struct DirEntry {
    u8 width [[comment("0 means 256")]];
    u8 height [[comment("0 means 256")]];
    u8 num_colors [[comment("0 = no palette, or 256 or more colours")]];
    u8 reserved;
    if (parent.file_type == FileType::Cursor) {
        u16 hotspot_x;
        u16 hotspot_y;
    } else {
        u16 planes;
        u16 bpp [[comment("Often 0; the image header holds the real value")]];
    }
    u32 len_img;
    u32 ofs_img;
    if (ofs_img + len_img <= std::mem::size() && len_img >= 8) {
        if (std::mem::read_unsigned(ofs_img, 8, std::mem::Endian::Big) == 0x89504E470D0A1A0A)
            PngImage png @ ofs_img;
        else
            BmpImage bmp @ ofs_img;
    }
};

struct ICO {
    u16 reserved [[comment("Always 0")]];
    FileType file_type;
    u16 num_images;
    DirEntry entries[num_images];
};

ICO file @ 0x00;
