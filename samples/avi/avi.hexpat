// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Audio Video Interleave (AVI)
#pragma MIME video/x-msvideo
#pragma endian little

// RIFF "AVI " form: LIST hdrl (avih, LIST strl...), LIST movi (data chunks), idx1.
// Spec: https://learn.microsoft.com/en-us/windows/win32/directshow/avi-riff-file-reference

import std.mem;

struct MainHeader {
    u32 micro_sec_per_frame;
    u32 max_bytes_per_sec;
    u32 padding_granularity;
    u32 flags;
    u32 total_frames;
    u32 initial_frames;
    u32 streams;
    u32 suggested_buffer_size;
    u32 width;
    u32 height;
    u32 reserved[4];
};

struct StreamHeader {
    char fcc_type[4];
    char fcc_handler[4];
    u32 flags;
    u16 priority;
    u16 language;
    u32 initial_frames;
    u32 scale;
    u32 rate;
    u32 start;
    u32 length;
    u32 suggested_buffer_size;
    u32 quality;
    u32 sample_size;
    s16 frame[4];
};

struct IndexEntry {
    char chunk_id[4];
    u32 flags;
    u32 offset;
    u32 size;
};

struct Chunk {
    char id[4];
    u32 size;
    if (id == "LIST") {
        char list_type[4];
        Chunk chunks[while($ < addressof(size) + 4 + size)];
    } else if (id == "avih") {
        MainHeader header;
    } else if (id == "strh") {
        StreamHeader header;
        padding[size - sizeof(header)];
    } else if (id == "idx1") {
        IndexEntry entries[size / 16];
    } else {
        u8 data[size];
    }
    if (size % 2 == 1)
        padding[1];
};

char magic[4] @ 0x00;
u32 file_size @ 0x04;
char form_type[4] @ 0x08;
Chunk chunks[while($ < std::mem::size())] @ 0x0C;
