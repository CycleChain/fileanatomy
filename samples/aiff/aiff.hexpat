// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description AIFF and AIFF-C
#pragma MIME audio/aiff
#pragma endian big

// Audio Interchange File Format. Specs:
//   https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/AIFF/Docs/AIFF-1.3.pdf
//   https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/AIFF/Docs/AIFF-C.9.26.91.pdf
// A chunk that runs past the end of the file is cut there, and bytes after the
// end of the FORM chunk are shown as trailing.

import std.mem;

enum PlayMode : u16 {
    NoLoop = 0,
    Forward = 1,
    ForwardBackward = 2
};

// Value = mantissa * 2^(exponent - 16383 - 63); the top mantissa bit is the integer part.
struct Extended {
    u16 sign_exponent [[comment("Sign bit and 15-bit exponent, biased by 16383")]];
    u64 mantissa;
};

struct PString {
    u8 len;
    if (len > 0)
        char text[len];
    if (len % 2 == 0 && $ < std::mem::size())
        padding[1];
};

struct Loop {
    PlayMode play_mode;
    u16 begin_marker [[comment("Marker ID")]];
    u16 end_marker [[comment("Marker ID")]];
};

struct Marker {
    u16 id;
    u32 position [[comment("In sample frames; the marker lies just before that frame")]];
    PString name;
};

struct Comment {
    u32 timestamp [[comment("Seconds since 1904-01-01 00:00; 0 when not set")]];
    u16 marker [[comment("Marker the comment is about, or 0")]];
    u16 len;
    if (len > 0)
        char text[len];
    if (len % 2 == 1 && $ < parent.end)
        padding[1];
};

struct Chunk {
    char id[4] [[color("4F9DDE"), comment("COMM format, SSND sound, FVER AIFF-C version, MARK markers, INST instrument, COMT comments, NAME/AUTH/(c) /ANNO text, MIDI, AESD, APPL, SAXL, CHAN, ID3")]];
    u32 len [[color("E0A040"), comment("Size of the chunk data, excluding header and pad byte")]];
    auto here = std::mem::size() - $;
    if (len < here) here = len;
    auto end = $ + here;
    if (id == "COMM" && here >= 18) {
        u16 num_channels;
        u32 num_sample_frames [[comment("Frames in the sound data; for packet codecs such as ima4, packets")]];
        u16 sample_size [[comment("Bits per sample; for compressed sound, the size before compression")]];
        Extended sample_rate;
        if (parent.form_type == "AIFC" && $ + 4 <= end)
            char compression_type[4] [[comment("NONE/twos big-endian PCM, sowt little-endian PCM, fl32/fl64 floats, ulaw, alaw, ima4, MAC3, MAC6")]];
        if (parent.form_type == "AIFC" && $ < end)
            PString compression_name;
    } else if (id == "SSND" && here >= 8) {
        u32 offset [[comment("Bytes to skip before the first frame")]];
        u32 block_size [[comment("Size of the blocks the sound is aligned to; 0 when not aligned")]];
        if ($ < end)
            u8 sound_data[end - $];
    } else if (id == "FVER" && here >= 4) {
        u32 timestamp [[comment("0xA2805140, the one version the AIFF-C draft defines")]];
    } else if (id == "MARK" && here >= 2) {
        u16 num_markers;
        if (num_markers > 0)
            Marker markers[num_markers];
    } else if (id == "INST" && here >= 20) {
        u8 base_note [[comment("MIDI note at which the sound plays unchanged")]];
        s8 detune [[comment("Hundredths of a semitone")]];
        u8 low_note;
        u8 high_note;
        u8 low_velocity;
        u8 high_velocity;
        s16 gain [[comment("Decibels")]];
        Loop sustain_loop;
        Loop release_loop;
    } else if (id == "COMT" && here >= 2) {
        u16 num_comments;
        if (num_comments > 0)
            Comment comments[num_comments];
    } else if ((id == "NAME" || id == "AUTH" || id == "(c) " || id == "ANNO") && here > 0) {
        char text[here];
    } else if (id == "APPL" && here >= 4) {
        char signature[4] [[comment("Names the application")]];
    }
    if ($ < end)
        u8 data[end - $] [[comment("Undecoded or left-over chunk data")]];
    if (len % 2 == 1 && $ < std::mem::size())
        padding[1] [[comment("Pad byte for 2-byte alignment")]];
};

fn form_end(u32 form_size) {
    if (form_size == 0 || form_size + 8 > std::mem::size()) return std::mem::size();
    return form_size + 8;
};

struct AIFF {
    char magic[4] [[comment("FORM")]];
    u32 form_size [[comment("File size minus 8; 0 is left by a program that writes a stream")]];
    char form_type[4] [[comment("AIFF, or AIFC for AIFF-C")]];
    Chunk chunks[while($ + 8 <= std::mem::size() && $ < form_end(form_size))];
    if ($ < std::mem::size())
        u8 trailing[std::mem::size() - $] [[comment("Fewer bytes than a chunk header, or data appended after the FORM chunk")]];
};

AIFF file @ 0x00;
