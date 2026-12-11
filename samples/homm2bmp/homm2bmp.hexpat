// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Heroes of Might and Magic II BMP image
#pragma endian little

// Raw image from the HEROES2.AGG archive: magic bytes 21 00, width, height, then
// width × height pixel bytes, top row first (1 white, 2 black, others transparent).
// Not a Windows bitmap.
// Community-documented (fheroes2 project, Kaitai format gallery).

struct Row {
    u8 pixel[parent.width];
};

struct Image {
    u16 magic;
    u16 width;
    u16 height;
    Row rows[height];
};

Image image @ 0x00;
