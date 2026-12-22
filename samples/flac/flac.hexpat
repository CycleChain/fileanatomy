// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description FLAC
#pragma MIME audio/flac
#pragma endian big

// FLAC native stream (RFC 9639): "fLaC", metadata blocks, then audio frames.
// Frames carry no length field, so only the first frame header is mapped;
// the remaining audio is one byte array. Reads files without an ID3v2 tag in front.

import std.mem;
import std.io;

fn block_name(u8 t) {
    if (t == 0) return "STREAMINFO";
    else if (t == 1) return "PADDING";
    else if (t == 2) return "APPLICATION";
    else if (t == 3) return "SEEKTABLE";
    else if (t == 4) return "VORBIS_COMMENT";
    else if (t == 5) return "CUESHEET";
    else if (t == 6) return "PICTURE";
    else if (t == 127) return "invalid";
    return "reserved";
};

fn fmt_block_header(u8 h) {
    str last = "more follow";
    if (h >> 7) last = "last";
    return std::format("{} · {} {}", last, h & 0x7F, block_name(h & 0x7F));
};

fn fmt_streaminfo(u64 v) {
    return std::format("{} Hz · {} ch · {} bit · {} samples",
        v >> 44, ((v >> 41) & 0x07) + 1, ((v >> 36) & 0x1F) + 1, v & 0xFFFFFFFFF);
};

fn fmt_sync(u16 v) {
    if (v & 1) return std::format("0x{:04X} · variable block size", v);
    return std::format("0x{:04X} · fixed block size", v);
};

fn fmt_channels(u8 v) {
    u8 c = v >> 4;
    str bits = "from STREAMINFO";
    u8 s = (v >> 1) & 0x07;
    if (s == 1) bits = "8 bit";
    else if (s == 2) bits = "12 bit";
    else if (s == 4) bits = "16 bit";
    else if (s == 5) bits = "20 bit";
    else if (s == 6) bits = "24 bit";
    else if (s == 7) bits = "32 bit";
    else if (s == 3) bits = "reserved";
    if (c < 8) return std::format("{} independent channel(s) · {}", c + 1, bits);
    else if (c == 8) return std::format("left/side · {}", bits);
    else if (c == 9) return std::format("side/right · {}", bits);
    else if (c == 10) return std::format("mid/side · {}", bits);
    return std::format("reserved · {}", bits);
};

enum PictureType : u32 {
    Other = 0,
    FileIcon32x32 = 1,
    OtherFileIcon = 2,
    FrontCover = 3,
    BackCover = 4,
    LeafletPage = 5,
    Media = 6,
    LeadArtist = 7,
    Artist = 8,
    Conductor = 9,
    Band = 10,
    Composer = 11,
    Lyricist = 12,
    RecordingLocation = 13,
    DuringRecording = 14,
    DuringPerformance = 15,
    VideoScreenCapture = 16,
    BrightColouredFish = 17,
    Illustration = 18,
    BandLogo = 19,
    PublisherLogo = 20
};

struct StreamInfo {
    u16 min_block_size [[comment("Minimum block size in samples")]];
    u16 max_block_size [[comment("Maximum block size in samples; equal to the minimum for a fixed block size")]];
    u24 min_frame_size [[comment("Minimum frame size in bytes; 0 = unknown")]];
    u24 max_frame_size [[comment("Maximum frame size in bytes; 0 = unknown")]];
    u64 properties [[format("fmt_streaminfo"), comment("20 bits sample rate, 3 bits channels - 1, 5 bits bits per sample - 1, 36 bits total samples")]];
    auto sample_rate = properties >> 44;
    auto channels = ((properties >> 41) & 0x07) + 1;
    auto bits_per_sample = ((properties >> 36) & 0x1F) + 1;
    auto total_samples = properties & 0xFFFFFFFFF;
    u8 md5[16] [[comment("MD5 of the decoded samples; all zeros = not set")]];
};

struct SeekPoint {
    u64 sample_number [[comment("First sample of the target frame; 0xFFFFFFFFFFFFFFFF = placeholder")]];
    u64 byte_offset [[comment("Offset of the target frame from the first frame header")]];
    u16 num_samples [[comment("Samples in the target frame")]];
};

struct VorbisString {
    le u32 length [[comment("Little-endian, unlike the rest of FLAC")]];
    char text[length];
};

struct VorbisComment {
    VorbisString vendor [[comment("Encoder name and version")]];
    le u32 comment_count;
    VorbisString comments[comment_count] [[comment("NAME=value, UTF-8")]];
};

struct CueIndex {
    u64 offset [[comment("Samples from the track offset")]];
    u8 number;
    padding[3];
};

struct CueTrack {
    u64 offset [[comment("Track offset in samples")]];
    u8 number [[comment("170 or 255 = lead-out")]];
    char isrc[12];
    u8 flags [[comment("Bit 7: non-audio, bit 6: pre-emphasis")]];
    padding[13];
    u8 index_count;
    CueIndex indices[index_count];
};

struct CueSheet {
    char media_catalog_number[128];
    u64 lead_in_samples;
    u8 flags [[comment("Bit 7: is a CD")]];
    padding[258];
    u8 track_count;
    CueTrack tracks[track_count];
};

struct Picture {
    PictureType picture_type;
    u32 mime_length;
    char mime[mime_length];
    u32 description_length;
    char description[description_length];
    u32 width;
    u32 height;
    u32 color_depth;
    u32 palette_colors [[comment("0 for non-indexed pictures")]];
    u32 data_length;
    u8 data[data_length] [[comment("The image file itself")]];
};

struct MetadataBlock {
    u8 header [[format("fmt_block_header"), comment("Bit 7: last block; bits 0-6: block type")]];
    u24 length [[comment("Size of the block data in bytes")]];
    auto block_type = header & 0x7F;
    auto end = $ + length;
    if (block_type == 0) {
        StreamInfo streaminfo;
    } else if (block_type == 2 && length >= 4) {
        char application_id[4];
        u8 application_data[length - 4];
    } else if (block_type == 3) {
        SeekPoint seek_points[length / 18];
    } else if (block_type == 4) {
        VorbisComment vorbis_comment;
    } else if (block_type == 5) {
        CueSheet cuesheet;
    } else if (block_type == 6) {
        Picture picture;
    } else if (length > 0) {
        u8 data[length] [[comment("PADDING, reserved or unknown block")]];
    }
    if ($ < end) {
        u8 extra[end - $];
    }
} [[color("4A90D9")]];

struct FrameHeader {
    u16 sync [[format("fmt_sync"), comment("15-bit sync code 0x7FFC, blocking strategy bit")]];
    u8 size_rate [[comment("High nibble: block size code; low nibble: sample rate code")]];
    u8 channels_bits [[format("fmt_channels"), comment("High nibble: channel assignment; next 3 bits: sample size; last bit reserved")]];
    u8 coded_number_first [[comment("UTF-8 style frame or sample number, 1 to 7 bytes")]];
    auto bs_code = size_rate >> 4;
    auto sr_code = size_rate & 0x0F;
    auto extra = 0;
    if (coded_number_first >= 0xFE) extra = 6;
    else if (coded_number_first >= 0xFC) extra = 5;
    else if (coded_number_first >= 0xF8) extra = 4;
    else if (coded_number_first >= 0xF0) extra = 3;
    else if (coded_number_first >= 0xE0) extra = 2;
    else if (coded_number_first >= 0xC0) extra = 1;
    if (extra > 0) {
        u8 coded_number_rest[extra];
    }
    if (bs_code == 6) {
        u8 block_size_minus1;
    } else if (bs_code == 7) {
        u16 block_size_minus1;
    }
    if (sr_code == 12) {
        u8 sample_rate_khz;
    } else if (sr_code == 13) {
        u16 sample_rate_hz;
    } else if (sr_code == 14) {
        u16 sample_rate_10hz;
    }
    u8 crc8 [[comment("CRC-8 (polynomial 0x07) of the header bytes before it")]];
} [[color("D98E4A")]];

struct Frames {
    FrameHeader first_frame_header;
    u8 rest[std::mem::size() - $] [[comment("Subframes, CRC-16 and all following frames")]];
};

struct FLAC {
    char magic[4] [[comment("fLaC")]];
    // 0xFF cannot start a block header (type 127 is invalid), so it marks the first frame sync
    MetadataBlock blocks[while(!std::mem::eof() && std::mem::read_unsigned($, 1) != 0xFF)];
    if (!std::mem::eof()) {
        Frames frames;
    }
};

FLAC file @ 0x00;
