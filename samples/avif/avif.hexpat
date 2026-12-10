// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description AV1 Image File Format (AVIF)
#pragma MIME image/avif
#pragma endian big

// ISO base media / QuickTime boxes: 32-bit size (1 = 64-bit size follows, 0 = to end), type, body.
// Spec: ISO/IEC 14496-12, ISO/IEC 23008-12 (HEIF), Apple QuickTime File Format

import std.mem;

fn is_container(str type) {
    return type == "moov" || type == "trak" || type == "mdia" || type == "minf" || type == "stbl" ||
           type == "edts" || type == "dinf" || type == "udta" || type == "iprp" || type == "ipco";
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
    } else if (is_container(type)) {
        Box children[while($ < end)];
    } else {
        u8 data[end - $];
    }
};

Box boxes[while(!std::mem::eof())] @ 0x00;
