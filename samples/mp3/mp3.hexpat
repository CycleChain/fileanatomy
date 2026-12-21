// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description MP3
#pragma MIME audio/mpeg
#pragma endian big

// MPEG-1/2/2.5 audio (Layer I/II/III) with optional ID3v2 and ID3v1 tags. Specs:
//   https://www.iso.org/standard/22412.html (ISO/IEC 11172-3, 13818-3)
//   https://id3.org/id3v2.3.0
//   https://id3.org/id3v2.4.0-structure
//   https://id3.org/ID3v1
// Not covered: free-format bitrate, undoing ID3v2 unsynchronisation, APEv2 and
// ID3v2 tags at the end of the file. A 4-byte run that is not a valid frame
// header becomes an invalid frame with no body (lost sync advances 4 bytes).

import std.mem;

enum TextEncoding : u8 {
    Latin1 = 0,
    UTF16_BOM = 1,
    UTF16BE = 2,
    UTF8 = 3
};

enum PictureType : u8 {
    Other = 0,
    FileIcon = 1,
    OtherFileIcon = 2,
    FrontCover = 3,
    BackCover = 4,
    Leaflet = 5,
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
    VideoCapture = 16,
    BrightColouredFish = 17,
    Illustration = 18,
    BandLogo = 19,
    PublisherLogo = 20
};

fn syncsafe(u32 v) {
    return ((v >> 24) & 0x7F) << 21 | ((v >> 16) & 0x7F) << 14 | ((v >> 8) & 0x7F) << 7 | (v & 0x7F);
};

// ---------- ID3v2 ----------

struct ID3v2Text {
    TextEncoding encoding;
    if ($ < parent.data_end)
        char text[parent.data_end - $] [[comment("Encoded text; UTF-16 shows as raw pairs")]];
};

struct ID3v2Comment {
    TextEncoding encoding;
    char language[3] [[comment("ISO 639-2 language code")]];
    if ($ < parent.data_end)
        char text[parent.data_end - $] [[comment("Short description, terminator, then the full text")]];
};

struct ID3v2Picture {
    TextEncoding encoding;
    if (parent.is_v22)
        char image_format[3] [[comment("JPG or PNG")]];
    else {
        char mime_type[while($ < parent.data_end && std::mem::read_unsigned($, 1) != 0)];
        u8 mime_terminator;
    }
    PictureType picture_type;
    if (encoding == TextEncoding::UTF16_BOM || encoding == TextEncoding::UTF16BE) {
        u16 description[while($ + 1 < parent.data_end && std::mem::read_unsigned($, 2) != 0)];
        u16 description_terminator;
    } else {
        char description[while($ < parent.data_end && std::mem::read_unsigned($, 1) != 0)];
        u8 description_terminator;
    }
    if ($ < parent.data_end)
        u8 picture[parent.data_end - $] [[comment("The image file itself (JPEG, PNG...)")]];
};

struct ID3v2Frame {
    auto major = parent.parent.major;
    auto is_v22 = major <= 2;
    if (is_v22) {
        char id[3];
        u24 size [[comment("Frame size excluding the 6-byte header")]];
    } else {
        char id[4] [[comment("TIT2 title, TPE1 artist, TALB album, COMM comment, APIC picture...")]];
        u32 size [[comment("Excludes the 10-byte header; syncsafe in ID3v2.4")]];
        u16 flags [[comment("Status byte (discard on change, read-only), format byte (grouping, compression, encryption...)")]];
    }
    auto len = (major >= 4) ? syncsafe(size) : size;
    auto data_end = $ + len;
    if (data_end > parent.parent.body_end)
        data_end = parent.parent.body_end;
    if (data_end < $)
        data_end = $; // header ran past the tag end: never seek backwards
    auto packed = false;
    if (major >= 4)
        packed = (flags & 0x4F) != 0;
    else if (major == 3)
        packed = (flags & 0xE0) != 0;
    auto first = std::mem::read_unsigned(addressof(id), 1);

    if (data_end > $) {
        if (packed)
            u8 data[data_end - $] [[comment("Compressed, encrypted or grouped content")]];
        else if (first == 'T' || id == "WXXX" || id == "WXX")
            ID3v2Text text;
        else if (first == 'W')
            char url[data_end - $];
        else if (id == "COMM" || id == "USLT" || id == "COM" || id == "ULT")
            ID3v2Comment comment;
        else if (id == "APIC" || id == "PIC")
            ID3v2Picture picture;
        else
            u8 data[data_end - $];
    }
    $ = data_end;
};

struct ID3v2Item {
    if (std::mem::read_unsigned($, 1) == 0)
        padding[parent.body_end - $] [[comment("Zero bytes so the tag can grow without rewriting the audio")]];
    else
        ID3v2Frame frame;
};

struct ID3v2Tag {
    char magic[3] [[comment("\"ID3\"")]];
    u8 major [[comment("2, 3 or 4")]];
    u8 revision;
    u8 flags [[comment("Bit 7 unsynchronisation, bit 6 extended header, bit 5 experimental, bit 4 footer (2.4)")]];
    u32 size_raw [[comment("Syncsafe: 7 bits per byte; excludes the 10-byte header")]];
    auto body_end = $ + syncsafe(size_raw);
    if (body_end > std::mem::size())
        body_end = std::mem::size();
    if (flags & 0x40) {
        u32 ext_size [[comment("2.4: syncsafe, includes itself; 2.3: plain, excludes itself")]];
        if (major >= 4)
            u8 ext_data[syncsafe(ext_size) - 4];
        else
            u8 ext_data[ext_size];
    }
    ID3v2Item items[while($ < body_end)];
    if (major >= 4 && (flags & 0x10) && $ + 10 <= std::mem::size())
        u8 footer[10] [[comment("Header copy with signature \"3DI\"")]];
} [[color("4E9A06")]];

// ---------- MPEG audio frames ----------

fn kbps_table(u8 t, u8 i) {
    if (t == 0) {        // MPEG-1 Layer I
        return i * 32;
    } else if (t == 1) { // MPEG-1 Layer II
        match (i) {
            (1): return 32;  (2): return 48;  (3): return 56;  (4): return 64;
            (5): return 80;  (6): return 96;  (7): return 112; (8): return 128;
            (9): return 160; (10): return 192; (11): return 224; (12): return 256;
            (13): return 320; (14): return 384;
        }
    } else if (t == 2) { // MPEG-1 Layer III
        match (i) {
            (1): return 32;  (2): return 40;  (3): return 48;  (4): return 56;
            (5): return 64;  (6): return 80;  (7): return 96;  (8): return 112;
            (9): return 128; (10): return 160; (11): return 192; (12): return 224;
            (13): return 256; (14): return 320;
        }
    } else if (t == 3) { // MPEG-2/2.5 Layer I
        match (i) {
            (1): return 32;  (2): return 48;  (3): return 56;  (4): return 64;
            (5): return 80;  (6): return 96;  (7): return 112; (8): return 128;
            (9): return 144; (10): return 160; (11): return 176; (12): return 192;
            (13): return 224; (14): return 256;
        }
    } else {             // MPEG-2/2.5 Layer II and III
        match (i) {
            (1): return 8;   (2): return 16;  (3): return 24;  (4): return 32;
            (5): return 40;  (6): return 48;  (7): return 56;  (8): return 64;
            (9): return 80;  (10): return 96; (11): return 112; (12): return 128;
            (13): return 144; (14): return 160;
        }
    }
    return 0;
};

struct XingHeader {
    char magic[4] [[comment("Xing marks VBR, Info CBR; this frame carries no audio")]];
    u32 flags [[comment("Bit 0 frame count, bit 1 byte count, bit 2 seek TOC, bit 3 quality")]];
    if ((flags & 1) && $ + 4 <= parent.frame_end)
        u32 num_frames [[comment("Audio frames, excluding this one")]];
    if ((flags & 2) && $ + 4 <= parent.frame_end)
        u32 num_bytes [[comment("Size of the audio stream")]];
    if ((flags & 4) && $ + 100 <= parent.frame_end)
        u8 toc[100] [[comment("Byte position (/256 of the size) at each percent of the duration")]];
    if ((flags & 8) && $ + 4 <= parent.frame_end)
        u32 quality [[comment("0 best to 100 worst")]];
    if ($ + 36 <= parent.frame_end) {
        char encoder[9] [[comment("LAME extension: encoder name and version")]];
        u8 lame_tag[27] [[comment("Revision, VBR method, replay gain, delay/padding, length, CRCs")]];
    }
};

struct MPEGFrame {
    u8 sync_hi [[comment("0xFF: first 8 of the 11 sync bits")]];
    u8 b1 [[comment("3 sync bits, 2 bits version, 2 bits layer, 1 bit no-CRC")]];
    u8 b2 [[comment("4 bits bitrate index, 2 bits sample rate index, padding, private")]];
    u8 b3 [[comment("2 bits channel mode, 2 bits mode extension, copyright, original, 2 bits emphasis")]];

    auto ver = (b1 >> 3) & 3;     // 0 MPEG-2.5, 1 reserved, 2 MPEG-2, 3 MPEG-1
    auto layer = 4 - ((b1 >> 1) & 3);
    auto bi = b2 >> 4;
    auto si = (b2 >> 2) & 3;
    auto pad = (b2 >> 1) & 1;
    auto mode = b3 >> 6;          // 0 stereo, 1 joint, 2 dual, 3 mono
    auto valid = sync_hi == 0xFF && (b1 & 0xE0) == 0xE0 && ver != 1 && layer != 4 && bi != 0 && bi != 15 && si != 3;

    auto frame_end = $;
    if (valid) {
        auto v1 = ver == 3;
        auto t = 4;
        if (v1) t = layer - 1;
        else if (layer == 1) t = 3;
        auto kbps = kbps_table(t, bi);
        auto hz = 44100;
        if (si == 1) hz = 48000;
        else if (si == 2) hz = 32000;
        if (ver == 2) hz = hz / 2;
        else if (ver == 0) hz = hz / 4;
        auto len = 0;
        if (layer == 1)
            len = (12000 * kbps / hz + pad) * 4;
        else if (layer == 3 && !v1)
            len = 72000 * kbps / hz + pad;
        else
            len = 144000 * kbps / hz + pad;
        auto side = 0;
        if (layer == 3) {
            if (v1) side = (mode == 3) ? 17 : 32;
            else side = (mode == 3) ? 9 : 17;
        }
        frame_end = addressof(sync_hi) + len;
        if (frame_end > parent.audio_end)
            frame_end = parent.audio_end;

        if (!(b1 & 1) && $ + 2 <= frame_end)
            u16 crc [[comment("CRC-16 (0x8005) of header bytes 3-4 and the side information")]];
        if (side > 0 && $ + side <= frame_end)
            u8 side_info[side] [[comment("Layer III: main_data_begin, granule sizes, Huffman tables, scale factors")]];
        if ($ + 8 <= frame_end && (std::mem::read_string($, 4) == "Xing" || std::mem::read_string($, 4) == "Info"))
            XingHeader vbr;
        if ($ < frame_end)
            u8 audio_data[frame_end - $] [[comment("Huffman-coded spectral data or subband samples")]];
    }
} [[color("3465A4")]];

// ---------- ID3v1 ----------

struct ID3v1Tag {
    char magic[3] [[comment("\"TAG\"")]];
    char title[30];
    char artist[30];
    char album[30];
    char year[4];
    char comment[28];
    u8 zero_or_comment [[comment("ID3v1.1: 0 means the next byte is the track number")]];
    u8 track_or_comment;
    u8 genre [[comment("Index into the ID3v1 genre list; FFmpeg writes 255 for unknown")]];
} [[color("C4A000")]];

// ---------- File ----------

struct MP3 {
    auto file_size = std::mem::size();
    if (file_size >= 10 && std::mem::read_string(0, 3) == "ID3")
        ID3v2Tag id3v2;
    auto has_v1 = file_size >= 128 && std::mem::read_string(file_size - 128, 3) == "TAG";
    auto audio_end = has_v1 ? file_size - 128 : file_size;
    MPEGFrame frames[while($ + 4 <= audio_end)];
    if ($ < audio_end)
        u8 trailing[audio_end - $] [[comment("Bytes too short for a frame header")]];
    if (has_v1)
        ID3v1Tag id3v1 @ file_size - 128;
};

MP3 file @ 0x00;
