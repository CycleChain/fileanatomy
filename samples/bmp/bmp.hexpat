// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description BMP
#pragma MIME image/bmp
#pragma endian little

// Windows / OS/2 bitmap: BITMAPFILEHEADER, a DIB header whose size gives its version,
// optional bit masks, a colour table and the pixel array.
// Spec: https://learn.microsoft.com/en-us/windows/win32/gdi/bitmap-structures

import std.mem;

enum Compression : u32 {
    BI_RGB = 0,
    BI_RLE8 = 1,
    BI_RLE4 = 2,
    BI_BITFIELDS = 3,
    BI_JPEG = 4,
    BI_PNG = 5,
    BI_ALPHABITFIELDS = 6,
    BI_CMYK = 11,
    BI_CMYKRLE8 = 12,
    BI_CMYKRLE4 = 13
};

enum ColorSpace : u32 {
    LCS_CALIBRATED_RGB = 0x00000000,
    LCS_sRGB = 0x73524742,
    LCS_WINDOWS_COLOR_SPACE = 0x57696E20,
    PROFILE_LINKED = 0x4C494E4B,
    PROFILE_EMBEDDED = 0x4D424544
};

enum Intent : u32 {
    LCS_GM_BUSINESS = 1,
    LCS_GM_GRAPHICS = 2,
    LCS_GM_IMAGES = 4,
    LCS_GM_ABS_COLORIMETRIC = 8
};

struct FileHeader {
    char magic[2] [[comment("BM for a Windows bitmap; OS/2 also used BA, CI, CP, IC, PT")]];
    u32 fileSize [[comment("Size of the whole file in bytes")]];
    u16 reserved1;
    u16 reserved2;
    u32 pixelOffset [[comment("Offset of the pixel array from the start of the file")]];
} [[color("E57373")]];

struct CIEXYZ {
    s32 x;
    s32 y;
    s32 z;
} [[comment("2.30 fixed point")]];

struct CoreHeader {
    u16 width;
    u16 height;
    u16 planes [[comment("Always 1")]];
    u16 bitsPerPixel;
};

struct InfoHeader {
    auto hs = parent.headerSize;
    s32 width;
    s32 height [[comment("Positive: bottom-up rows. Negative: top-down")]];
    u16 planes [[comment("Always 1")]];
    u16 bitsPerPixel [[comment("1, 4, 8 use the colour table; 16, 24, 32 store colours directly")]];
    if (hs >= 20) Compression compression;
    if (hs >= 24) u32 sizeImage [[comment("Pixel data size; may be 0 for BI_RGB")]];
    if (hs >= 28) s32 xPixelsPerMeter;
    if (hs >= 32) s32 yPixelsPerMeter;
    if (hs >= 36) u32 colorsUsed [[comment("0 means the maximum for the bit depth")]];
    if (hs >= 40) u32 colorsImportant [[comment("0 means all colours are important")]];
    if (hs == 52 || hs == 56 || hs == 108 || hs == 124) {
        u32 redMask;
        u32 greenMask;
        u32 blueMask;
        if (hs >= 56) u32 alphaMask;
    }
    if (hs >= 108) {
        ColorSpace colorSpace;
        CIEXYZ endpoints[3] [[comment("Red, green, blue endpoints for calibrated RGB")]];
        u32 gammaRed [[comment("16.16 fixed point")]];
        u32 gammaGreen;
        u32 gammaBlue;
    }
    if (hs >= 124) {
        Intent intent;
        u32 profileOffset [[comment("ICC profile offset from the start of the DIB header")]];
        u32 profileSize;
        u32 reserved;
    }
};

struct DIBHeader {
    u32 headerSize [[comment("12 core, 40 info, 52/56 V2/V3, 108 V4, 124 V5")]];
    if (headerSize == 12) CoreHeader core;
    else InfoHeader info;
    auto headerEnd = 14 + headerSize;
    if ($ < headerEnd) u8 extra[headerEnd - $] [[comment("Header bytes past the known fields")]];
} [[color("64B5F6")]];

struct RGBTriple {
    u8 blue;
    u8 green;
    u8 red;
};

struct RGBQuad {
    u8 blue;
    u8 green;
    u8 red;
    u8 reserved;
};

struct BMP {
    FileHeader fileHeader;
    DIBHeader dib;

    auto hs = dib.headerSize;
    auto isCore = hs == 12;
    auto width = 0;
    auto height = 0;
    auto bpp = 0;
    auto comp = 0;
    auto sizeImage = 0;
    auto colorsUsed = 0;
    if (isCore) {
        width = dib.core.width;
        height = dib.core.height;
        bpp = dib.core.bitsPerPixel;
    } else {
        width = dib.info.width;
        height = dib.info.height;
        bpp = dib.info.bitsPerPixel;
        if (hs >= 20) comp = dib.info.compression;
        if (hs >= 24) sizeImage = dib.info.sizeImage;
        if (hs >= 36) colorsUsed = dib.info.colorsUsed;
    }
    if (height < 0) height = -height;

    // BI_BITFIELDS / BI_ALPHABITFIELDS masks after a 40-byte header
    if (hs == 40 && (comp == 3 || comp == 6)) {
        u32 redMask;
        u32 greenMask;
        u32 blueMask;
        if (comp == 6) u32 alphaMask;
    }

    // colour table: 0 colours used means the maximum for the bit depth; stops at the pixel data
    auto fileSize = std::mem::size();
    auto numColors = colorsUsed;
    if (numColors == 0 && bpp >= 1 && bpp <= 8) numColors = 1 << bpp;
    auto entrySize = 4;
    if (isCore) entrySize = 3;
    auto limit = fileSize;
    if (fileHeader.pixelOffset >= $ && fileHeader.pixelOffset <= fileSize) limit = fileHeader.pixelOffset;
    auto room = 0;
    if (limit > $) room = (limit - $) / entrySize;
    if (numColors > room) numColors = room;
    if (numColors > 0) {
        if (isCore) RGBTriple colorTable[numColors] [[color("FFB74D")]];
        else RGBQuad colorTable[numColors] [[color("FFB74D")]];
    }

    // embedded (MBED) ICC profile or linked (LINK) profile file name, offset from the DIB header
    if (hs == 124 && dib.info.profileSize > 0 && 14 + dib.info.profileOffset + dib.info.profileSize <= fileSize) {
        if (dib.info.colorSpace == ColorSpace::PROFILE_EMBEDDED)
            u8 iccProfile[dib.info.profileSize] @ 14 + dib.info.profileOffset [[color("BA68C8")]];
        else if (dib.info.colorSpace == ColorSpace::PROFILE_LINKED)
            char profileFileName[dib.info.profileSize] @ 14 + dib.info.profileOffset [[color("BA68C8")]];
    }

    // pixel array: rows padded to 4 bytes when uncompressed; RLE/JPEG/PNG streams are not decoded
    if (fileHeader.pixelOffset < fileSize) {
        auto rowStride = (width * bpp + 31) / 32 * 4;
        auto pixelSize = fileSize - fileHeader.pixelOffset;
        if (comp == 0 || comp == 3 || comp == 6 || comp == 11) pixelSize = rowStride * height;
        else if (sizeImage != 0) pixelSize = sizeImage;
        if (pixelSize > fileSize - fileHeader.pixelOffset) pixelSize = fileSize - fileHeader.pixelOffset;
        u8 pixels[pixelSize] @ fileHeader.pixelOffset [[color("81C784")]];
    }
};

BMP bmp @ 0x00;
