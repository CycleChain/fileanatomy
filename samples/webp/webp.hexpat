// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description WebP
#pragma MIME image/webp
#pragma endian little

// WebP: a little-endian RIFF container holding VP8 (lossy) or VP8L (lossless)
// image data plus optional VP8X, ALPH, ICCP, ANIM/ANMF, EXIF and XMP chunks.
// Spec: https://developers.google.com/speed/webp/docs/riff_container (RFC 9649)
// VP8 partitions and VP8L entropy-coded data stay raw bytes.

import std.mem;
import std.string;

enum AlphaCompression : u8 {
    None = 0,
    Lossless = 1
};

enum AlphaFilter : u8 {
    None = 0,
    Horizontal = 1,
    Vertical = 2,
    Gradient = 3
};

fn plus_one(u24 v) {
    return std::string::to_string(v + 1) + " px";
};

fn times_two(u24 v) {
    return std::string::to_string(v * 2) + " px";
};

// Bitfields fill from the least significant bit.
bitfield VP8XFlags {
    reserved2 : 1;
    animation : 1;
    xmp : 1;
    exif : 1;
    alpha : 1;
    icc : 1;
    reserved1 : 2;
};

struct VP8X {
    VP8XFlags flags [[comment("ICC profile, alpha, Exif, XMP, animation")]];
    u24 reserved [[comment("Must be 0")]];
    u24 canvas_width [[format("plus_one"), comment("Stored as width - 1")]];
    u24 canvas_height [[format("plus_one"), comment("Stored as height - 1")]];
};

bitfield VP8FrameTag {
    frame_type : 1;
    version : 3;
    show_frame : 1;
    first_partition_size : 19;
};

bitfield VP8Dimension {
    size : 14;
    scale : 2;
};

struct VP8 {
    VP8FrameTag frame_tag [[comment("Frame type 0 = key frame")]];
    if (frame_tag.frame_type == 0) {
        u8 start_code[3] [[comment("Always 9D 01 2A"), color("FF8040")]];
        VP8Dimension width;
        VP8Dimension height;
    }
};

bitfield VP8LInfo {
    width_minus_1 : 14;
    height_minus_1 : 14;
    alpha_is_used : 1;
    version : 3;
};

struct VP8L {
    u8 signature [[comment("Always 0x2F"), color("FF8040")]];
    VP8LInfo info;
};

bitfield ALPHHeader {
    AlphaCompression compression : 2;
    AlphaFilter filtering : 2;
    preprocessing : 2;
    reserved : 2;
};

struct ALPH {
    ALPHHeader header;
};

struct ANIM {
    u32 background_color [[comment("Byte order blue, green, red, alpha")]];
    u16 loop_count [[comment("0 = infinite")]];
};

bitfield ANMFFlags {
    dispose_to_background : 1;
    no_blend : 1;
    reserved : 6;
};

struct ANMF {
    u24 frame_x [[format("times_two"), comment("Stored divided by 2")]];
    u24 frame_y [[format("times_two"), comment("Stored divided by 2")]];
    u24 frame_width [[format("plus_one")]];
    u24 frame_height [[format("plus_one")]];
    u24 duration [[comment("Milliseconds")]];
    ANMFFlags flags;
};

struct Chunk {
    char fourcc[4] [[color("4080FF")]];
    u32 size [[comment("Data size, excluding header and pad byte")]];
    auto end = $ + size;

    if (fourcc == "VP8X") {
        VP8X vp8x;
    } else if (fourcc == "VP8 ") {
        VP8 vp8;
    } else if (fourcc == "VP8L") {
        VP8L vp8l;
    } else if (fourcc == "ALPH") {
        ALPH alph;
    } else if (fourcc == "ANIM") {
        ANIM anim;
    } else if (fourcc == "ANMF") {
        ANMF anmf;
        Chunk frame_chunks[while($ + 8 <= end)] [[comment("Nested ALPH/VP8/VP8L chunks")]];
    } else if (fourcc == "XMP ") {
        char xmp[size];
    }

    if ($ < end) {
        u8 data[end - $];
    }
    if (size % 2 == 1 && !std::mem::eof()) {
        padding[1];
    }
};

struct WEBP {
    char magic[4] [[comment("RIFF"), color("FF4040")]];
    u32 file_size [[comment("File size minus 8")]];
    char form_type[4] [[comment("WEBP"), color("FF4040")]];
    Chunk chunks[while($ + 8 <= 8 + file_size && $ + 8 <= std::mem::size())];
};

WEBP file @ 0x00;
