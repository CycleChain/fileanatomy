// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description DirectDraw Surface (DDS) texture
#pragma MIME image/vnd-ms.dds
#pragma endian little

// DDS_HEADER, DDS_PIXELFORMAT and the optional DDS_HEADER_DX10, then the surface bytes.
// Spec: https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-header

import std.mem;

struct PixelFormat {
    u32 size;
    u32 flags;
    char four_cc[4];
    u32 rgb_bit_count;
    u32 r_mask;
    u32 g_mask;
    u32 b_mask;
    u32 a_mask;
};

struct Header {
    u32 size;
    u32 flags;
    u32 height;
    u32 width;
    u32 pitch_or_linear_size;
    u32 depth;
    u32 mip_map_count;
    u32 reserved1[11];
    PixelFormat pixel_format;
    u32 caps;
    u32 caps2;
    u32 caps3;
    u32 caps4;
    u32 reserved2;
};

struct HeaderDX10 {
    u32 dxgi_format;
    u32 resource_dimension;
    u32 misc_flag;
    u32 array_size;
    u32 misc_flags2;
};

char magic[4] @ 0x00;
Header header @ 0x04;
bool is_dx10 = header.pixel_format.four_cc == "DX10";
if (is_dx10)
    HeaderDX10 header_dx10 @ 0x80;
u32 data_at = is_dx10 ? 0x94 : 0x80;
u8 surfaces[std::mem::size() - data_at] @ data_at;
