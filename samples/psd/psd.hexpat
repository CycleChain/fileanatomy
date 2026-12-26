// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Adobe Photoshop document (PSD, PSB)
#pragma MIME image/vnd.adobe.photoshop
#pragma endian big
#pragma array_limit 0x1000000

// A 26-byte header and four sections, each after its length: colour mode data, image resources, layers and
// masks, and the merged image, which runs to the end of the file. In a PSB (version 2) some lengths take 8
// bytes instead of 4. Spec: https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/

import std.core;
import std.mem;

bool psb = false;

enum ColorMode : u16 {
    Bitmap = 0, Grayscale = 1, Indexed = 2, RGB = 3, CMYK = 4, Multichannel = 7, Duotone = 8, Lab = 9
};

enum Compression : u16 {
    Raw = 0, RLE = 1, ZIP = 2, ZIPPrediction = 3
};

struct Header {
    char signature[4];
    u16 version;
    u8 reserved[6];
    u16 channels;
    u32 height;
    u32 width;
    u16 bits_per_channel;
    ColorMode color_mode;
    psb = version == 2;
};

// a length of 8 bytes in a PSB, of 4 in a PSD
struct Length {
    if (psb)
        u64 value;
    else
        u32 value;
};

struct ImageResource {
    char signature[4];
    u16 id;
    u8 name_length;
    char name[name_length];
    padding[(name_length + 1) % 2];
    u32 size;
    u8 data[size];
    padding[size % 2];
};

struct ChannelInfo {
    s16 id;
    Length length;
};

struct TaggedBlock {
    char signature[4];
    char key[4];
    u32 size;
    u8 data[size];
};

struct LayerRecord {
    s32 top;
    s32 left;
    s32 bottom;
    s32 right;
    u16 channel_count;
    ChannelInfo channels[channel_count];
    char blend_signature[4];
    char blend_mode[4];
    u8 opacity;
    u8 clipping;
    u8 flags; // bit 1: hidden
    u8 filler;
    u32 extra_size;
    u64 extra_end = $ + extra_size;
    u32 mask_size;
    u8 mask[mask_size];
    u32 blending_ranges_size;
    u8 blending_ranges[blending_ranges_size];
    u8 name_length;
    char name[name_length];
    padding[(3 - name_length % 4) % 4];
    TaggedBlock blocks[while($ < extra_end)];
};

struct ChannelData<auto Size> {
    Compression compression;
    u8 data[Size - 2];
};

struct LayerPixels<auto Index> {
    ChannelData<parent.records[Index].channels[std::core::array_index()].length.value> channels[parent.records[Index].channel_count];
};

struct LayerInfo {
    s16 layer_count;
    s16 count = layer_count < 0 ? -layer_count : layer_count;
    LayerRecord records[count];
    LayerPixels<std::core::array_index()> pixels[count];
};

struct LayerSection {
    Length info_length;
    u64 info_end = $ + info_length.value;
    if (info_length.value != 0)
        LayerInfo info;
    $ = info_end;
    u32 global_mask_size;
    u8 global_mask[global_mask_size];
};

struct Document {
    Header header;
    u32 color_mode_size;
    u8 color_mode_data[color_mode_size];
    u32 resources_size;
    u64 resources_end = $ + resources_size;
    ImageResource resources[while($ < resources_end)];
    Length layers_length;
    u64 layers_end = $ + layers_length.value;
    if (layers_length.value != 0)
        LayerSection layers;
    $ = layers_end;
    Compression compression;
    u8 image[while(!std::mem::eof())];
};

Document document @ 0x00;
