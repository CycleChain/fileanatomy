// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description LZMA alone (.lzma)
#pragma MIME application/x-lzma
#pragma endian little

import std.mem;

// The older LZMA file format: 13 bytes of header, then range-coded data. No
// signature, no checksum. The data is not decoded.

struct LZMA {
    u8 properties [[comment("(pb * 5 + lp) * 9 + lc"), color("FF6B6B")]];
    u32 dictionary_size;
    u64 unpacked_size [[comment("All bits set: not known, an end marker closes the data")]];
    u8 range_coder_start [[comment("Always 0")]];
    u8 data[while(!std::mem::eof())] [[color("4D96FF")]];
};

LZMA lzma @ 0x00;
