// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description WAV
#pragma MIME audio/wav
#pragma endian little

// RIFF WAVE audio. Specs:
//   https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf
//   https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible
//   https://tech.ebu.ch/docs/tech/tech3285.pdf
// A chunk that runs past the end of the file is cut there, a missing pad byte is
// noticed, and bytes appended after the RIFF chunk are shown as trailing.
// RF64 and BW64 have a pattern of their own.

import std.mem;

enum WaveFormat : u16 {
    PCM = 0x0001,
    MS_ADPCM = 0x0002,
    IEEE_Float = 0x0003,
    ALaw = 0x0006,
    MuLaw = 0x0007,
    IMA_ADPCM = 0x0011,
    MPEG_Layer3 = 0x0055,
    Extensible = 0xFFFE
};

fn read_u32(u128 at) {
    return std::mem::read_unsigned(at, 4, std::mem::Endian::Little);
};

// Whether a chunk that fits the file starts at this offset.
fn is_whole(u128 at) {
    if (at + 8 > std::mem::size()) return false;
    return at + 8 + read_u32(at + 4) <= std::mem::size();
};

fn is_known(u128 at) {
    if (!is_whole(at)) return false;
    str id = std::mem::read_string(at, 4);
    return id == "fmt " || id == "data" || id == "LIST" || id == "fact" || id == "cue " || id == "smpl"
        || id == "bext" || id == "iXML" || id == "id3 " || id == "JUNK" || id == "PAD "
        || id == "ds64" || id == "chna" || id == "axml" || id == "bxml" || id == "sxml" || id == "r64m";
};

// Past the end of the RIFF chunk only a chunk that fits the file counts;
// audio that runs past the end is a file cut short.
fn is_chunk(u128 at) {
    if (at + 8 > std::mem::size()) return false;
    if (is_whole(at)) return true;
    u32 riff_size = read_u32(4);
    if (riff_size == 0 || riff_size == 0xFFFFFFFF || at < 8 + riff_size) return true;
    return std::mem::read_string(at, 4) == "data";
};

// One bit per speaker, from the least significant bit; channels are stored in this order.
bitfield ChannelMask {
    front_left : 1;
    front_right : 1;
    front_center : 1;
    low_frequency : 1;
    back_left : 1;
    back_right : 1;
    front_left_of_center : 1;
    front_right_of_center : 1;
    back_center : 1;
    side_left : 1;
    side_right : 1;
    top_center : 1;
    top_front_left : 1;
    top_front_center : 1;
    top_front_right : 1;
    top_back_left : 1;
    top_back_center : 1;
    top_back_right : 1;
    reserved : 14;
};

struct SubFormatGuid {
    WaveFormat format_tag [[comment("The real format tag, when the rest is the fixed tail")]];
    u8 suffix[14] [[comment("00 00 00 00 10 00 80 00 00 AA 00 38 9B 71 in a GUID that stands for a format tag")]];
};

struct SubChunk {
    char id[4] [[comment("INFO: INAM title, IART artist, IPRD album, ICMT comment, ICRD date, IGNR genre, ISFT software, ICOP copyright, IENG engineer, ITRK track")]];
    u32 len [[comment("Size of the data, excluding this header and the pad byte")]];
    auto here = parent.end - $;
    if (len < here) here = len;
    if (here > 0) {
        if (parent.list_type == "INFO")
            char text[here] [[comment("Zero-terminated text")]];
        else
            u8 data[here];
    }
    if (len % 2 == 1 && $ < parent.end)
        padding[1];
};

struct Loudness {
    s16 integrated [[comment("LUFS x 100; 7FFF in any of these: not used")]];
    s16 range [[comment("LU x 100")]];
    s16 max_true_peak [[comment("dBTP x 100")]];
    s16 max_momentary [[comment("LUFS x 100")]];
    s16 max_short_term [[comment("LUFS x 100")]];
};

// The first 602 bytes of a Broadcast Wave extension (EBU Tech 3285).
struct Bext {
    char description[256];
    char originator[32];
    char originator_reference[32];
    char origination_date[10];
    char origination_time[8];
    u64 time_reference [[comment("First sample, counted in samples since midnight")]];
    u16 version;
    if (version >= 1)
        u8 umid[64] [[comment("SMPTE Unique Material Identifier; zero when there is none")]];
    if (version >= 2)
        Loudness loudness;
    u8 reserved[version >= 2 ? 180 : version == 1 ? 190 : 254];
};

struct Chunk {
    char id[4] [[color("4F9DDE"), comment("fmt codec, data audio, LIST metadata, fact sample count, cue positions, smpl sampler settings, bext Broadcast Wave, iXML metadata, id3 tag, JUNK/PAD filler")]];
    u32 len [[color("E0A040"), comment("Size of the chunk data, excluding header and pad byte; FFFFFFFF in data: not known (stream)")]];
    auto here = std::mem::size() - $;
    if (len < here) here = len;
    auto end = $ + here;
    if (id == "fmt " && here >= 16) {
        WaveFormat format_tag [[comment("Codec; 0xFFFE means the real codec is in sub_format")]];
        u16 channels [[comment("1 mono, 2 stereo; interleaved")]];
        u32 sample_rate [[comment("Samples per second per channel (Hz)")]];
        u32 byte_rate [[comment("Average bytes per second; for PCM, sample_rate * block_align")]];
        u16 block_align [[comment("Bytes in one sample frame (all channels), or in one block of ADPCM")]];
        u16 bits_per_sample;
        if (here >= 18) {
            u16 cb_size [[comment("Bytes of codec-specific data that follow")]];
            if (format_tag == WaveFormat::Extensible && cb_size >= 22 && here >= 40) {
                u16 valid_bits_per_sample [[comment("Bits of precision inside each sample")]];
                ChannelMask channel_mask [[comment("Speaker of each channel")]];
                SubFormatGuid sub_format;
            } else if ((format_tag == WaveFormat::MS_ADPCM || format_tag == WaveFormat::IMA_ADPCM) && cb_size >= 2 && here >= 20) {
                u16 samples_per_block [[comment("Samples per channel that one ADPCM block decodes to")]];
            }
        }
        if ($ < end)
            u8 extra[end - $] [[comment("Remaining codec-specific bytes")]];
    } else if (id == "LIST" && here >= 4) {
        char list_type[4] [[comment("INFO: text metadata; adtl: cue labels and notes")]];
        SubChunk subchunks[while($ + 8 <= end)];
        if ($ < end)
            u8 rest[end - $] [[comment("Bytes after the last complete sub-chunk")]];
    } else if (id == "fact" && here >= 4) {
        u32 sample_length [[comment("Samples per channel; required for non-PCM data")]];
        if ($ < end)
            u8 extra[end - $];
    } else if (id == "bext" && here >= 602) {
        Bext bext;
        if ($ < end)
            char coding_history[end - $] [[comment("One line per coding step")]];
    } else if (here > 0) {
        u8 data[here] [[comment("Raw chunk data: the audio in data; other chunks undecoded")]];
    }
    // some writers leave the pad byte out; then the next chunk starts at once
    if (len % 2 == 1 && $ < std::mem::size() && !is_known($))
        padding[1] [[comment("Pad byte for 2-byte alignment")]];
};

struct WAV {
    char magic[4] [[comment("RIFF")]];
    u32 riff_size [[comment("File size minus 8; 0 or FFFFFFFF is left by programs that write a stream")]];
    char form_type[4] [[comment("WAVE")]];
    Chunk chunks[while(is_chunk($))];
    if ($ < std::mem::size())
        u8 trailing[std::mem::size() - $] [[comment("Fewer bytes than a chunk header, or data appended after the RIFF chunk")]];
};

WAV file @ 0x00;
