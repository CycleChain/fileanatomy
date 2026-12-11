// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description ZSoft multi-page PCX (DCX)
#pragma MIME image/x-dcx
#pragma endian little

// Magic, the page offset table ended by 0, and the PCX header of every page.
// Spec: ZSoft PCX technical reference, DCX section

import std.mem;

struct PcxHeader {
    u8 manufacturer;
    u8 version;
    u8 encoding;
    u8 bits_per_pixel;
    u16 x_min;
    u16 y_min;
    u16 x_max;
    u16 y_max;
    u16 h_dpi;
    u16 v_dpi;
    u8 ega_palette[48];
    u8 reserved;
    u8 planes;
    u16 bytes_per_line;
    u16 palette_info;
    u8 filler[58];
};

struct Page {
    u32 offset;
    if (offset != 0)
        PcxHeader header @ offset;
};

u32 magic @ 0x00;
Page pages[while(std::mem::read_unsigned($, 4) != 0 && $ < 4100)] @ 0x04;
u32 end_of_table @ $;
