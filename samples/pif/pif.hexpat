// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Portable Image Format (PIF)
#pragma endian little

// File header, information header, optional colour table and raw or RLE pixel data.
// Spec: https://github.com/gfcwfzkm/PIF-Image-Format/tree/main/Specification

enum ImageType : u16 {
    RGB888 = 0x433C, RGB565 = 0xE5C5, RGB332 = 0x1E53, RGB16C = 0xB895, BlackWhite = 0x7DAA,
    IndexedRGB888 = 0x4952, IndexedRGB565 = 0x4947, IndexedRGB332 = 0x4942
};

enum Compression : u16 { None = 0x0000, RLE = 0x7DDE };

struct FileHeader {
    char signature[4];
    u32 file_size;
    u32 image_offset;
};

struct InfoHeader {
    ImageType image_type;
    u16 bits_per_pixel;
    u16 width;
    u16 height;
    u32 image_size;
    u16 color_table_size;
    Compression compression;
};

struct RlePacket {
    s8 count;
    u8 unit = info.bits_per_pixel > 16 ? 3 : (info.bits_per_pixel > 8 ? 2 : 1);
    if (count > 0) u8 pixel[unit];
    else if (count < 0) u8 pixels[-count * unit];
};

FileHeader header @ 0x00;
InfoHeader info @ 0x0C;
u8 color_table[info.color_table_size] @ 0x1C;
if (info.compression == Compression::RLE) {
    RlePacket packets[while($ < header.image_offset + info.image_size)] @ header.image_offset;
} else {
    u8 pixels[info.image_size] @ header.image_offset;
}
