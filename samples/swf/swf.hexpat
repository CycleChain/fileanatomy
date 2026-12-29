// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Shockwave Flash movie (SWF), uncompressed
#pragma MIME application/vnd.adobe.flash.movie
#pragma endian little

// FWS movies only: CWS and ZWS files hold the same bytes from offset 8 on, packed with zlib or LZMA.
// Spec: https://open-flash.github.io/mirrors/swf-spec-19.pdf

struct Rect {
    u8 first;
    u8 rest[(4 * (first >> 3) + 12) / 8 - 1];
};

struct Header {
    char magic[3];
    u8 version;
    u32 file_length;
    Rect frame_size;
    u16 frame_rate;
    u16 frame_count;
};

struct Tag {
    u16 code_and_length;
    u32 length = code_and_length & 63;
    if (length == 63) {
        u32 long_length;
        length = long_length;
    }
    u8 data[length];
    if ((code_and_length >> 6) == 0)
        break;
};

Header header @ 0x00;
Tag tags[while($ < header.file_length)] @ sizeof(header);
