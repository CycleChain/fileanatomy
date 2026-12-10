// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Ogg
#pragma MIME audio/ogg
#pragma endian little

// Ogg encapsulation (RFC 3533) with Opus (RFC 7845) and Vorbis I codec headers.
// Every page: 27-byte header, lacing table, then one data run per lacing value.
// A packet is a run of 255s ended by a value below 255; a final 255 continues it on the next page.

import std.mem;
import std.core;

bitfield HeaderType {
    continued : 1;
    bos : 1;
    eos : 1;
    reserved : 5;
};

struct UserComment {
    u32 length;
    char value[length] [[comment("NAME=value pair, UTF-8")]];
};

struct CommentBlock {
    u32 vendor_length;
    char vendor[vendor_length] [[comment("Encoder library name")]];
    u32 comment_count;
    UserComment comments[comment_count];
};

struct OpusHead {
    char magic[8];
    u8 version;
    u8 channel_count;
    u16 pre_skip [[comment("Samples at 48 kHz to drop from the start of the output")]];
    u32 input_sample_rate [[comment("Informational; Opus always decodes at 48 kHz")]];
    s16 output_gain [[comment("Q7.8 dB")]];
    u8 mapping_family [[comment("0 = mono/stereo, no mapping table")]];
    if (mapping_family != 0) {
        u8 stream_count;
        u8 coupled_count;
        u8 channel_mapping[channel_count];
    }
};

struct OpusTags {
    char magic[8];
    CommentBlock comments;
};

struct VorbisIdentification {
    u8 packet_type;
    char magic[6];
    u32 vorbis_version;
    u8 channel_count;
    u32 sample_rate;
    s32 bitrate_maximum [[comment("0 or -1 means not set")]];
    s32 bitrate_nominal;
    s32 bitrate_minimum;
    u8 block_sizes [[comment("Low nibble: log2 short window; high nibble: log2 long window")]];
    u8 framing;
};

struct VorbisComment {
    u8 packet_type;
    char magic[6];
    CommentBlock comments;
    u8 framing;
};

struct VorbisSetup {
    u8 packet_type;
    char magic[6];
};

// One lacing value's worth of body bytes. When a segment starts a packet that ends on
// this page, the codec header is overlaid on it by placement.
struct Segment {
    auto idx = std::core::array_index();
    auto len = parent.lacing[idx];
    auto starts = false;
    if (idx == 0) {
        starts = parent.header_type.continued == 0;
    } else {
        starts = parent.lacing[idx - 1] < 255;
    }
    // shortcut: a multi-segment packet is only decoded when the page's last packet is complete
    auto completes = len < 255 || parent.lacing[parent.num_segments - 1] < 255;
    auto a = $;
    if (starts && completes) {
        if (len >= 8 && std::mem::read_string(a, 8) == "OpusHead") {
            OpusHead opus_head @ a;
        } else if (len >= 8 && std::mem::read_string(a, 8) == "OpusTags") {
            OpusTags opus_tags @ a;
        } else if (len >= 7 && std::mem::read_string(a + 1, 6) == "vorbis") {
            match (std::mem::read_unsigned(a, 1)) {
                (1): VorbisIdentification vorbis_identification @ a;
                (3): VorbisComment vorbis_comment @ a;
                (5): VorbisSetup vorbis_setup @ a;
            }
        }
    }
    u8 data[len];
};

struct Page {
    char capture_pattern[4] [[comment("OggS"), color("FF8040")]];
    u8 version [[comment("Always 0")]];
    HeaderType header_type;
    s64 granule_position [[comment("Codec position of the last packet ending here; -1 = none")]];
    u32 serial_number [[comment("Logical stream id")]];
    u32 sequence_number;
    u32 crc32 [[comment("CRC-32, poly 0x04C11DB7, not reflected, this field as zero")]];
    u8 num_segments;
    u8 lacing[num_segments] [[comment("Lacing values")]];
    Segment segments[num_segments];
};

struct Ogg {
    Page pages[while(!std::mem::eof())];
};

Ogg ogg @ 0x00;
