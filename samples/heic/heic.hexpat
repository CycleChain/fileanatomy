// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description High Efficiency Image File Format (HEIC, HEIF)
#pragma MIME image/heic
#pragma endian big

// HEIF items in ISO base media boxes: 32-bit size (1 = 64-bit size follows, 0 = to end), type, body.
// Spec: ISO/IEC 14496-12, ISO/IEC 23008-12 (HEIF), ISO/IEC 14496-15 (hvcC)

import std.mem;

struct NalUnit {
    u16 length;
    u8 data[length];
};

struct NalArray {
    u8 completenessAndType;
    u16 count;
    NalUnit units[count];
};

struct HevcConfig {
    u8 version;
    u8 profileSpaceTierIdc;
    u32 profileCompatibility;
    u8 constraints[6];
    u8 level;
    u16 minSpatialSegmentation;
    u8 parallelism;
    u8 chromaFormat;
    u8 lumaDepthMinus8;
    u8 chromaDepthMinus8;
    u16 averageFrameRate;
    u8 layersAndLengthSize;
    u8 numArrays;
    NalArray arrays[numArrays];
};

struct Box {
    u32 size32;
    char type[4];
    u64 size = size32;
    if (size32 == 1) {
        u64 size64;
        size = size64;
    } else if (size32 == 0) {
        size = std::mem::size() - addressof(size32);
    }
    u64 end = addressof(size32) + size;
    if (type == "meta") {
        u8 version;
        u24 flags;
        Box children[while($ < end)];
    } else if (type == "iinf") {
        u8 version;
        u24 flags;
        if (version == 0) {
            u16 count;
        } else {
            u32 count;
        }
        Box entries[while($ < end)];
    } else if (type == "iprp" || type == "ipco") {
        Box children[while($ < end)];
    } else if (type == "ispe") {
        u8 version;
        u24 flags;
        u32 width;
        u32 height;
    } else if (type == "hvcC") {
        HevcConfig config;
    } else {
        u8 data[end - $];
    }
};

Box boxes[while(!std::mem::eof())] @ 0x00;
