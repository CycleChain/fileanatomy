// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description MP4
#pragma MIME video/mp4
#pragma endian big

// ISO base media file format (MP4, M4A, MOV, 3GP). Specs:
//   https://www.iso.org/standard/83102.html (ISO/IEC 14496-12)
//   https://developer.apple.com/documentation/quicktime-file-format
// A file is a list of big-endian boxes: 32-bit size (header included), four-character type,
// 64-bit size when size is 1, to end of parent when size is 0, 16-byte UUID for type "uuid".
// Not decoded field by field: mdat samples, fragment boxes (moof/traf/trun bodies), esds, colr, hvcC, sgpd.

import std.mem;
import std.io;

fn fixed16(u32 v) {
    return std::format("{}", v / 65536.0);
};

fn fixed8(s16 v) {
    return std::format("{}", v / 256.0);
};

fn mac_time(u64 v) {
    if (v == 0) return "not set";
    return std::format("{} s since 1904-01-01 UTC", v);
};

enum GraphicsMode : u16 {
    Copy = 0x0000,
    DitherCopy = 0x0040,
    Blend = 0x0100,
    Transparent = 0x0101,
    StraightAlpha = 0x0103,
    PremulWhiteAlpha = 0x0104,
    PremulBlackAlpha = 0x0105,
    Composition = 0x0110
};

enum AvcProfile : u8 {
    Baseline = 66,
    Main = 77,
    Extended = 88,
    High = 100,
    High10 = 110,
    High422 = 122,
    High444 = 244
};

struct FullHeader {
    u8 version [[comment("FullBox version; 1 usually means 64-bit times and durations")]];
    u8 flags[3];
};

fn iso_language(u16 v) {
    return std::format("letters - 0x60: {}, {}, {}", (v >> 10) & 0x1F, (v >> 5) & 0x1F, v & 0x1F);
};

struct Brand {
    char code[4];
};

struct Ftyp {
    char major_brand[4] [[comment("Specification the file is best read with (isom, mp42, M4A, qt)")]];
    u32 minor_version;
};

struct Mvhd {
    FullHeader header;
    if (header.version == 1) {
        u64 creation_time [[format("mac_time")]];
        u64 modification_time [[format("mac_time")]];
        u32 timescale [[comment("Time units per second for the movie")]];
        u64 duration;
    } else {
        u32 creation_time [[format("mac_time")]];
        u32 modification_time [[format("mac_time")]];
        u32 timescale [[comment("Time units per second for the movie")]];
        u32 duration;
    }
    u32 rate [[format("fixed16"), comment("16.16 fixed point; 1 is normal speed")]];
    s16 volume [[format("fixed8"), comment("8.8 fixed point; 1 is full volume")]];
    padding[10];
    s32 matrix[9] [[comment("a, b, u, c, d, v, x, y, w")]];
    u8 pre_defined[24];
    u32 next_track_id;
};

struct Tkhd {
    FullHeader header [[comment("Flags 1 enabled, 2 in movie, 4 in preview")]];
    if (header.version == 1) {
        u64 creation_time [[format("mac_time")]];
        u64 modification_time [[format("mac_time")]];
        u32 track_id;
        u32 reserved1;
        u64 duration [[comment("In the movie timescale")]];
    } else {
        u32 creation_time [[format("mac_time")]];
        u32 modification_time [[format("mac_time")]];
        u32 track_id;
        u32 reserved1;
        u32 duration [[comment("In the movie timescale")]];
    }
    padding[8];
    s16 layer;
    s16 alternate_group;
    s16 volume [[format("fixed8")]];
    u16 reserved2;
    s32 matrix[9];
    u32 width [[format("fixed16"), comment("16.16 fixed point pixels")]];
    u32 height [[format("fixed16"), comment("16.16 fixed point pixels")]];
};

struct Mdhd {
    FullHeader header;
    if (header.version == 1) {
        u64 creation_time [[format("mac_time")]];
        u64 modification_time [[format("mac_time")]];
        u32 timescale [[comment("Time units per second for this track's media")]];
        u64 duration;
    } else {
        u32 creation_time [[format("mac_time")]];
        u32 modification_time [[format("mac_time")]];
        u32 timescale [[comment("Time units per second for this track's media")]];
        u32 duration;
    }
    u16 language [[format("iso_language"), comment("ISO 639-2/T code as three 5-bit letters (char - 0x60); 21,14,4 = und; in QuickTime below 0x400 is a Macintosh code, 0x7FFF unspecified")]];
    u16 pre_defined;
};

struct Hdlr {
    FullHeader header;
    u32 pre_defined;
    char handler_type[4] [[comment("vide, soun, subt, text, meta, hint, mdir")]];
    padding[12];
};

struct Vmhd {
    FullHeader header;
    GraphicsMode graphics_mode;
    u16 opcolor[3];
};

struct Smhd {
    FullHeader header;
    s16 balance [[format("fixed8"), comment("0 centre, -1 full left")]];
    u16 reserved;
};

struct SttsEntry {
    u32 sample_count;
    u32 sample_delta;
};

struct CttsEntry {
    u32 sample_count;
    u32 sample_offset [[comment("Signed in version 1")]];
};

struct StscEntry {
    u32 first_chunk;
    u32 samples_per_chunk;
    u32 sample_description_index;
};

struct ElstEntry {
    if (parent.header.version == 1) {
        u64 segment_duration;
        s64 media_time [[comment("-1 marks an empty edit")]];
    } else {
        u32 segment_duration;
        s32 media_time [[comment("-1 marks an empty edit")]];
    }
    s16 media_rate_integer;
    s16 media_rate_fraction;
};

struct Stts {
    FullHeader header;
    u32 entry_count;
    SttsEntry entries[entry_count];
};

struct Ctts {
    FullHeader header;
    u32 entry_count;
    CttsEntry entries[entry_count];
};

struct Stsc {
    FullHeader header;
    u32 entry_count;
    StscEntry entries[entry_count];
};

struct Elst {
    FullHeader header;
    u32 entry_count;
    ElstEntry entries[entry_count];
};

struct U32Table {
    FullHeader header;
    u32 entry_count;
    u32 entries[entry_count] [[comment("stss: sync sample numbers; stco: absolute chunk offsets")]];
};

struct Co64 {
    FullHeader header;
    u32 entry_count;
    u64 chunk_offsets[entry_count];
};

struct Stsz {
    FullHeader header;
    u32 sample_size [[comment("Non-zero when every sample has this size")]];
    u32 sample_count;
    if (sample_size == 0)
        u32 entry_sizes[sample_count];
};

struct ParameterSet {
    u16 length;
    u8 data[length];
};

struct AvcC {
    u8 configuration_version;
    AvcProfile profile;
    u8 profile_compatibility;
    u8 level [[comment("Level times 10")]];
    u8 nal_length_size [[comment("Low 2 bits + 1 = NAL length prefix size")]];
    u8 num_sps [[comment("Low 5 bits = number of SPS")]];
    ParameterSet sps[num_sps & 0x1F];
    u8 num_pps;
    ParameterSet pps[num_pps];
};

struct VisualSampleEntry {
    padding[6];
    u16 data_reference_index [[comment("1-based index into dref")]];
    u8 pre_defined1[16];
    u16 width;
    u16 height;
    u32 horiz_resolution [[format("fixed16")]];
    u32 vert_resolution [[format("fixed16")]];
    u32 reserved;
    u16 frame_count;
    u8 compressor_name_length;
    char compressor_name[31];
    u16 depth [[comment("0x18 = colour without alpha")]];
    s16 pre_defined2;
};

struct AudioSampleEntry {
    padding[6];
    u16 data_reference_index;
    u16 qt_version [[comment("0 in ISO files; QuickTime sound description version")]];
    u16 qt_revision;
    u32 qt_vendor;
    u16 channel_count;
    u16 sample_size;
    u16 pre_defined;
    u16 reserved;
    u32 sample_rate [[format("fixed16"), comment("16.16 fixed point Hz")]];
    if (qt_version == 1)
        u8 qt_extra[16];
    else if (qt_version == 2)
        u8 qt_extra[36];
};

struct Box {
    u32 box_size [[comment("1 = 64-bit size follows, 0 = to end of parent")]];
    char box_type[4];
    if (box_size == 1)
        u64 large_size;
    auto end = 0;
    if (box_size == 1)
        end = addressof(box_size) + large_size;
    else if (box_size == 0)
        end = std::mem::size();
    else
        end = addressof(box_size) + box_size;
    if (box_type == "uuid")
        u8 usertype[16];

    if (box_type == "moov" || box_type == "trak" || box_type == "edts" || box_type == "mdia" ||
        box_type == "minf" || box_type == "dinf" || box_type == "stbl" || box_type == "udta" ||
        box_type == "mvex" || box_type == "moof" || box_type == "traf" || box_type == "mfra" ||
        box_type == "ilst" || box_type == "sinf" || box_type == "schi") {
        Box children[while($ + 8 <= end)];
    } else if (box_type == "ftyp" || box_type == "styp") {
        Ftyp ftyp;
        Brand compatible_brands[while($ + 4 <= end)];
    } else if (box_type == "mvhd") {
        Mvhd mvhd;
    } else if (box_type == "tkhd") {
        Tkhd tkhd;
    } else if (box_type == "mdhd") {
        Mdhd mdhd;
    } else if (box_type == "hdlr") {
        Hdlr hdlr;
        if ($ < end)
            char name[end - $] [[comment("Null-terminated track name")]];
    } else if (box_type == "vmhd") {
        Vmhd vmhd;
    } else if (box_type == "smhd") {
        Smhd smhd;
    } else if (box_type == "url ") {
        FullHeader header [[comment("Flag 1 = data in this file, no location")]];
        if ($ < end)
            char location[end - $];
    } else if (box_type == "dref" || box_type == "stsd") {
        FullHeader header;
        u32 entry_count;
        Box entries[while($ + 8 <= end)];
    } else if (box_type == "meta") {
        // ISO meta is a full box; QuickTime writes it without version/flags
        if (std::mem::read_unsigned($, 4, std::mem::Endian::Big) == 0)
            FullHeader header;
        Box children[while($ + 8 <= end)];
    } else if (box_type == "stsz") {
        Stsz stsz;
    } else if (box_type == "stts") {
        Stts stts;
    } else if (box_type == "ctts") {
        Ctts ctts;
    } else if (box_type == "stss" || box_type == "stco") {
        U32Table table;
    } else if (box_type == "co64") {
        Co64 co64;
    } else if (box_type == "stsc") {
        Stsc stsc;
    } else if (box_type == "elst") {
        Elst elst;
    } else if (box_type == "avc1" || box_type == "avc3" || box_type == "hvc1" || box_type == "hev1" ||
               box_type == "av01" || box_type == "vp09" || box_type == "mp4v" || box_type == "encv") {
        VisualSampleEntry entry;
        Box children[while($ + 8 <= end)];
    } else if (box_type == "mp4a" || box_type == "Opus" || box_type == "fLaC" || box_type == "ac-3" ||
               box_type == "ec-3" || box_type == "alac" || box_type == "enca") {
        AudioSampleEntry entry;
        Box children[while($ + 8 <= end)];
    } else if (box_type == "avcC") {
        AvcC avcc;
    } else if (box_type == "pasp") {
        u32 h_spacing;
        u32 v_spacing;
    } else if (box_type == "btrt") {
        u32 buffer_size_db;
        u32 max_bitrate [[comment("bit/s")]];
        u32 avg_bitrate [[comment("bit/s")]];
    }

    // mdat samples, free/skip padding, unknown bodies and any unread tail
    if ($ < end)
        u8 data[end - $];
};

Box boxes[while(!std::mem::eof())] @ 0x00;
