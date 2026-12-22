// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PlayStation TIM image
#pragma endian little

// Header, optional CLUT block and image block. Reserved flag bits should be 0, but may hold leftover values.
// Some files store an image block length too small for width * height * 2; the rows then go on after the block.
// Spec: PlayStation file formats, TIM (Sony, Run-Time Library file format documentation)

enum PixelMode : u8 { Bpp4 = 0, Bpp8 = 1, Bpp16 = 2, Bpp24 = 3, Mixed = 4 };

bitfield Flags {
    PixelMode mode : 3;
    clut : 1;
    reserved : 28;
};

struct Block {
    u32 len;
    u16 x;
    u16 y;
    u16 width; // 16-bit units
    u16 height;
    u8 body[len - 12];
};

struct Tim {
    u32 id;
    Flags flags;
    if (flags.clut) Block clut;
    Block image;
};

Tim tim @ 0x00;
