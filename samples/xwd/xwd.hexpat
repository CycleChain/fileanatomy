// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description X Window Dump (XWD version 7)
#pragma MIME image/x-xwindowdump
#pragma endian big

// Header, window name, colour map and pixel data of an X11 window dump.
// Spec: X11 XWDFile.h (XWD_FILE_VERSION 7)

enum PixmapFormat : u32 { XYBitmap = 0, XYPixmap = 1, ZPixmap = 2 };
enum Order : u32 { LSBFirst = 0, MSBFirst = 1 };
enum VisualClass : u32 {
    StaticGray = 0, GrayScale = 1, StaticColor = 2,
    PseudoColor = 3, TrueColor = 4, DirectColor = 5
};

struct Header {
    u32 header_size;
    u32 file_version;
    PixmapFormat pixmap_format;
    u32 pixmap_depth;
    u32 pixmap_width;
    u32 pixmap_height;
    u32 xoffset;
    Order byte_order;
    u32 bitmap_unit;
    Order bitmap_bit_order;
    u32 bitmap_pad;
    u32 bits_per_pixel;
    u32 bytes_per_line;
    VisualClass visual_class;
    u32 red_mask;
    u32 green_mask;
    u32 blue_mask;
    u32 bits_per_rgb;
    u32 colormap_entries;
    u32 ncolors;
    u32 window_width;
    u32 window_height;
    s32 window_x;
    s32 window_y;
    u32 window_bdrwidth;
};

bitfield ColorFlags {
    do_red : 1;
    do_green : 1;
    do_blue : 1;
    padding : 5;
};

struct Color {
    u32 pixel;
    u16 red;
    u16 green;
    u16 blue;
    ColorFlags flags;
    u8 pad;
};

Header header @ 0x00;
char window_name[header.header_size - 100] @ 100;
Color colors[header.ncolors] @ header.header_size;
u32 planes = header.pixmap_format == PixmapFormat::XYPixmap ? header.pixmap_depth : 1;
u8 pixels[header.bytes_per_line * header.pixmap_height * planes] @ header.header_size + header.ncolors * 12;
