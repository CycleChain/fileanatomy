// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description GIF
#pragma MIME image/gif
#pragma endian little

import std.mem;

// GIF89a: https://www.w3.org/Graphics/GIF/spec-gif89a.txt

enum BlockType : u8 {
    Extension = 0x21,
    ImageDescriptor = 0x2C,
    Trailer = 0x3B
};

enum ExtensionLabel : u8 {
    PlainText = 0x01,
    GraphicControl = 0xF9,
    Comment = 0xFE,
    Application = 0xFF
};

enum DisposalMethod : u8 {
    Unspecified = 0,
    DoNotDispose = 1,
    RestoreBackground = 2,
    RestorePrevious = 3
};

bitfield ScreenFlags {
    table_size : 3 [[comment("Global colour table holds 2^(n+1) entries")]];
    sorted : 1;
    color_resolution : 3 [[comment("Bits per primary colour minus one")]];
    has_color_table : 1;
};

bitfield ImageFlags {
    table_size : 3;
    reserved : 2;
    sorted : 1;
    interlaced : 1;
    has_color_table : 1;
};

bitfield GraphicControlFlags {
    transparent : 1;
    user_input : 1;
    disposal : 3 [[comment("1 keep, 2 restore background, 3 restore previous")]];
    reserved : 3;
};

struct RGB {
    u8 red;
    u8 green;
    u8 blue;
} [[color("E0A040")]];

struct SubBlock {
    u8 len_bytes;
    u8 bytes[len_bytes];
};

// A chain of [size][data] sub-blocks ended by a zero-length one.
struct SubBlocks {
    SubBlock entries[while(!std::mem::eof() && std::mem::read_unsigned($, 1) != 0)];
    u8 terminator [[comment("Zero-length sub-block")]];
};

struct LogicalScreenDescriptor {
    u16 screen_width [[comment("Canvas width in pixels")]];
    u16 screen_height [[comment("Canvas height in pixels")]];
    ScreenFlags flags;
    u8 bg_color_index;
    u8 pixel_aspect_ratio [[comment("If non-zero, aspect = (value + 15) / 64")]];
};

struct GraphicControlExtension {
    u8 block_size [[comment("Always 4 in valid files")]];
    if (block_size == 4) {
        GraphicControlFlags flags;
        u16 delay_time [[comment("Delay before the next frame, in 1/100 s")]];
        u8 transparent_index;
    } else {
        u8 odd_body[block_size];
    }
    SubBlocks rest;
};

struct ApplicationExtension {
    u8 block_size [[comment("Always 11 in valid files")]];
    if (block_size == 11) {
        char application_id[8] [[comment("For example NETSCAPE or XMP Data")]];
        char auth_code[3];
    } else {
        u8 odd_body[block_size];
    }
    SubBlocks data [[comment("NETSCAPE2.0: sub-block id 1, u16 loop count, 0 = forever")]];
};

struct Extension {
    ExtensionLabel label;
    match (label) {
        (ExtensionLabel::GraphicControl): GraphicControlExtension body;
        (ExtensionLabel::Application): ApplicationExtension body;
        (_): SubBlocks body [[comment("Comment, plain text or unknown extension")]];
    }
};

struct Image {
    u16 left [[comment("Position on the logical screen")]];
    u16 top;
    u16 width;
    u16 height;
    ImageFlags flags;
    if (flags.has_color_table)
        RGB local_color_table[2 << flags.table_size];
    u8 lzw_min_code_size [[comment("Initial LZW code width minus one")]];
    SubBlocks image_data [[comment("LZW-compressed pixel indexes")]];
};

struct Block {
    BlockType block_type;
    match (block_type) {
        (BlockType::Extension): Extension body;
        (BlockType::ImageDescriptor): Image body;
    }
};

struct GIF {
    char magic[3] [[color("FF4040")]];
    char version[3] [[comment("87a or 89a")]];
    LogicalScreenDescriptor logical_screen;
    if (logical_screen.flags.has_color_table)
        RGB global_color_table[2 << logical_screen.flags.table_size];
    Block blocks[while(!std::mem::eof() && std::mem::read_unsigned($, 1) != 0x3B)];
    if (!std::mem::eof())
        u8 trailer [[comment("0x3B ends the data stream")]];
    if (!std::mem::eof())
        u8 trailing_data[std::mem::size() - $] [[comment("Ignored by decoders")]];
};

GIF file @ 0x00;
