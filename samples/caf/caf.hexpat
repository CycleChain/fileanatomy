// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description CAF
#pragma MIME audio/x-caf
#pragma endian big

// Apple Core Audio Format. Spec:
//   https://developer.apple.com/library/archive/documentation/MusicAudio/Reference/CAFSpec/CAF_spec/CAF_spec.html
// A chunk that runs past the end of the file is cut there, a data size of -1
// reaches to the end of the file, and a zero byte that some programs write
// after an odd chunk is noticed; the specification has no padding.

import std.mem;

fn is_chunk(u128 at) {
    if (at + 12 > std::mem::size()) return false;
    u8 first = std::mem::read_unsigned(at, 1);
    if (first < 0x20 || first > 0x7E) return false;
    s64 len = std::mem::read_signed(at + 4, 8, std::mem::Endian::Big);
    if (len == -1) return true;
    return len >= 0 && at + 12 + len <= std::mem::size();
};

fn is_stray_zero(u128 at) {
    if (at >= std::mem::size()) return false;
    if (std::mem::read_unsigned(at, 1) != 0) return false;
    return at + 1 == std::mem::size() || is_chunk(at + 1);
};

struct AudioDescription {
    double sample_rate [[comment("Frames per second")]];
    char format_id[4] [[comment("lpcm, ima4, aac, alac, ulaw, alaw, opus...")]];
    u32 format_flags [[comment("lpcm: bit 0 floating point, bit 1 little-endian; aac: MPEG-4 audio object type")]];
    u32 bytes_per_packet [[comment("0 when packets differ in size; pakt then lists the sizes")]];
    u32 frames_per_packet [[comment("1 for lpcm; 0 when it differs from packet to packet")]];
    u32 channels_per_frame;
    u32 bits_per_channel [[comment("0 for compressed formats")]];
};

// 7 bits a byte, high bits first; the top bit is set on every byte but the last.
fn varint_value(ref auto v) {
    u64 x = 0;
    for (u32 i = 0, i < sizeof(v.groups), i = i + 1)
        x = (x << 7) | (v.groups[i] & 0x7F);
    return x;
};

struct Varint {
    u8 groups[while($ == addressof(this) || std::mem::read_unsigned($ - 1, 1) >= 0x80)];
} [[format("varint_value")]];

struct PacketTable {
    auto end = parent.end;
    s64 num_packets [[comment("Entries in the table; 0 when all packets have the same size")]];
    s64 num_valid_frames [[comment("Length of the audio without the frames below")]];
    s32 priming_frames;
    s32 remainder_frames;
    Varint entries[while($ < end)] [[comment("Bytes of each packet, or its frames, or both in turn, whichever desc leaves at 0")]];
};

struct ChannelDescription {
    u32 label;
    u32 flags [[comment("Bit 0 rectangular coordinates, bit 1 spherical, bit 2 metres")]];
    float coordinates[3];
};

struct ChannelLayout {
    u32 layout_tag [[comment("0: descriptions; 0x10000: bitmap; else a fixed layout, channel count in the low 16 bits")]];
    u32 channel_bitmap [[comment("Bit 0 left, 1 right, 2 centre, 3 LFE, 4 left surround, 5 right surround...")]];
    u32 num_descriptions;
    ChannelDescription descriptions[num_descriptions];
};

struct KeyValue {
    char key[];
    char value[];
};

struct KeyValues {
    u32 num_entries;
    KeyValue entries[num_entries];
};

struct StringId {
    u32 id;
    s64 offset [[comment("Counted from the end of this table")]];
};

struct Text {
    char text[];
};

struct Strings {
    u32 num_strings;
    StringId ids[num_strings];
    Text texts[num_strings];
};

struct Marker {
    char type[4] [[comment("0 for a generic marker, or a code such as tbeg, slbg, slen")]];
    double frame_position;
    u32 marker_id [[comment("ID of a text in strg")]];
    u8 smpte_time[8] [[comment("Hours, minutes, seconds, video frames and an offset in samples; FF when not set")]];
    u32 channel [[comment("0 for all channels")]];
};

struct Markers {
    u32 smpte_type;
    u32 num_markers;
    Marker markers[num_markers];
};

struct Region {
    u32 region_id;
    u32 flags [[comment("Bit 0 loop, bit 1 play forward, bit 2 play backward")]];
    u32 num_markers;
    Marker markers[num_markers];
};

struct Regions {
    u32 smpte_type;
    u32 num_regions;
    Region regions[num_regions];
};

struct Instrument {
    float base_note [[comment("MIDI note, 60 is middle C")]];
    u8 low_note;
    u8 high_note;
    u8 low_velocity;
    u8 high_velocity;
    float gain_db;
    u32 start_region_id;
    u32 sustain_region_id;
    u32 release_region_id;
    u32 name_id [[comment("ID of a text in strg")]];
};

struct Peak {
    float value;
    u64 frame;
};

struct OverviewSample {
    s16 lowest;
    s16 highest;
};

struct FormatItem {
    AudioDescription format;
    u32 layout_tag;
};

struct Chunk {
    char id[4] [[color("4F9DDE"), comment("desc format, data audio, pakt packet table, chan layout, kuki codec setup, info text, free reserved space")]];
    s64 len [[color("E0A040"), comment("Size of the data after this header; -1 in data: not known, up to the end of the file")]];
    u128 here = std::mem::size() - $;
    if (len >= 0 && len < here) here = len;
    u128 end = $ + here;
    if (id == "desc" && here >= 32) {
        AudioDescription description;
    } else if (id == "data" && here >= 4) {
        u32 edit_count [[comment("Goes up each time the audio changes")]];
        if ($ < end) u8 audio[end - $];
    } else if (id == "pakt" && here >= 24) {
        PacketTable table;
    } else if (id == "chan" && here >= 12) {
        ChannelLayout layout;
    } else if ((id == "info" || id == "edct") && here >= 4) {
        KeyValues texts;
    } else if (id == "strg" && here >= 4) {
        Strings strings;
    } else if (id == "mark" && here >= 8) {
        Markers markers;
    } else if (id == "regn" && here >= 8) {
        Regions regions;
    } else if (id == "inst" && here >= 28) {
        Instrument instrument;
    } else if (id == "peak" && here >= 4) {
        u32 edit_count;
        Peak peaks[(end - $) / 12];
    } else if (id == "ovvw" && here >= 8) {
        u32 edit_count;
        u32 frames_per_sample;
        OverviewSample samples[(end - $) / 4];
    } else if (id == "uuid" && here >= 16) {
        u8 uuid[16];
        if ($ < end) u8 data[end - $];
    } else if (id == "ldsc") {
        FormatItem formats[here / 36];
    }
    if ($ < end) u8 rest[end - $] [[comment("Undecoded data, or room kept for more entries")]];
    if (len > 0 && len % 2 == 1 && is_stray_zero($)) u8 stray_zero;
};

struct CAF {
    char magic[4] [[comment("caff")]];
    u16 version [[comment("1")]];
    u16 flags [[comment("Reserved; 0")]];
    Chunk chunks[while(is_chunk($))];
    if ($ < std::mem::size()) u8 trailing[std::mem::size() - $] [[comment("Bytes that start no chunk, or a chunk cut short")]];
};

CAF file @ 0x00;
