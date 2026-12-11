// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description GIMP brush (.gbr)
#pragma MIME image/x-gimp-gbr
#pragma endian big

// Header, GIMP magic and spacing (version 2), brush name and pixels.
// Spec: GIMP devel-docs/gbr.txt

struct Header {
    u32 header_size;
    u32 version;
    u32 width;
    u32 height;
    u32 bytes_per_pixel;
    if (version != 1) {
        char magic[4];
        u32 spacing;
    }
};

Header header @ 0x00;
u32 fixed = header.version == 1 ? 20 : 28;
char name[header.header_size - fixed] @ fixed;
u8 pixels[header.width * header.height * header.bytes_per_pixel] @ header.header_size;
