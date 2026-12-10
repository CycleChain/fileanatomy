// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description WAV
#pragma MIME audio/wav
#pragma endian little

// RIFF WAVE audio. Specs:
//   https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf
//   https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible
// RF64/BW64 (ds64 64-bit sizes) is not covered.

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

struct SubFormatGuid {
    WaveFormat format_tag [[comment("The real format tag")]];
    u8 suffix[14] [[comment("Fixed GUID tail 00 00 00 00 10 00 80 00 00 AA 00 38 9B 71")]];
};

struct SubChunk {
    char id[4] [[comment("INFO: INAM title, IART artist, ISFT software, ICMT comment...")]];
    u32 len;
    if (parent.list_type == "INFO")
        char text[len] [[comment("Zero-terminated text")]];
    else
        u8 data[len];
    if (len % 2 == 1 && $ < std::mem::size())
        padding[1];
};

struct Chunk {
    char id[4] [[color("4F9DDE"), comment("Chunk ID")]];
    u32 len [[color("E0A040"), comment("Size of the chunk data, excluding header and pad byte")]];
    auto end = $ + len;
    if (id == "fmt ") {
        WaveFormat format_tag [[comment("Codec; 0xFFFE means the real codec is in sub_format")]];
        u16 channels [[comment("1 mono, 2 stereo; interleaved")]];
        u32 sample_rate [[comment("Samples per second per channel (Hz)")]];
        u32 byte_rate [[comment("sample_rate * block_align")]];
        u16 block_align [[comment("Bytes in one sample frame (all channels)")]];
        u16 bits_per_sample;
        if ($ < end) {
            u16 cb_size [[comment("Bytes of codec-specific data that follow")]];
            if (format_tag == WaveFormat::Extensible && cb_size >= 22 && len >= 40) {
                u16 valid_bits_per_sample [[comment("Bits actually used inside each container sample")]];
                u32 channel_mask [[comment("Speaker positions: bit 0 front left, bit 1 front right, bit 2 centre...")]];
                SubFormatGuid sub_format;
            }
        }
        if ($ < end)
            u8 extra[end - $];
    } else if (id == "LIST") {
        char list_type[4] [[comment("INFO: text metadata; adtl: cue labels and notes")]];
        SubChunk subchunks[while($ < end)];
    } else if (id == "fact") {
        u32 sample_length [[comment("Samples per channel; required for non-PCM data")]];
        if ($ < end)
            u8 extra[end - $];
    } else {
        u8 data[len] [[comment("Raw chunk data: samples for data; cue, smpl, bext, iXML, id3, JUNK... undecoded")]];
    }
    if (len % 2 == 1 && $ < std::mem::size())
        padding[1] [[comment("Pad byte for 2-byte alignment")]];
};

struct WAV {
    char magic[4] [[comment("RIFF")]];
    u32 riff_size [[comment("File size minus 8")]];
    char form_type[4] [[comment("WAVE")]];
    Chunk chunks[while(!std::mem::eof())];
};

WAV file @ 0x00;
