// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description ZSoft PCX image
#pragma MIME image/x-pcx
#pragma endian little

// 128-byte header, RLE scan lines and the 256-colour VGA palette at the end of 8-bit files.
// Spec: ZSoft PCX File Format Technical Reference Manual

import std.mem;

enum Version : u8 {
    V2_5 = 0, V2_8_Palette = 2, V2_8_NoPalette = 3, PaintbrushWindows = 4, V3_0 = 5
};

struct RGB {
    u8 r;
    u8 g;
    u8 b;
};

struct Header {
    u8 manufacturer;
    Version version;
    u8 encoding;
    u8 bits_per_pixel;
    u16 xmin;
    u16 ymin;
    u16 xmax;
    u16 ymax;
    u16 hdpi;
    u16 vdpi;
    RGB ega_palette[16]; // 4 bits per pixel or fewer; versions 0 and 3 store no palette here
    u8 reserved;
    u8 num_planes;
    u16 bytes_per_line;
    u16 palette_info;
    u16 h_screen_size;
    u16 v_screen_size;
    u8 filler[54];
};

Header header @ 0x00;

u32 size = std::mem::size();
bool has_vga = header.bits_per_pixel == 8 && header.num_planes == 1 && size >= 128 + 769
    && std::mem::read_unsigned(size - 769, 1) == 0x0C;
u8 image_data[size - 128 - (has_vga ? 769 : 0)] @ 0x80;
if (has_vga) {
    u8 vga_marker @ size - 769;
    RGB vga_palette[256] @ size - 768;
}
