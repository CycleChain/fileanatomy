// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Flash Video (FLV)
#pragma MIME video/x-flv
#pragma endian big

// A 9-byte header, then tags; every tag is followed by its own size.
// Spec: https://veovera.org/docs/legacy/video-file-format-v10-1-spec.pdf

import std.mem;

enum TagType : u8 {
    Audio = 8,
    Video = 9,
    ScriptData = 18
};

struct Header {
    char magic[3];
    u8 version;
    u8 flags;
    u32 header_length;
    padding[header_length - 9];
};

struct Tag {
    TagType type;
    u24 data_size;
    u24 timestamp;
    u8 timestamp_high;
    u24 stream_id;
    u8 data[data_size];
    u32 previous_tag_size;
};

Header header @ 0x00;
u32 previous_tag_size_0 @ header.header_length;
Tag tags[while($ < std::mem::size())] @ header.header_length + 4;
