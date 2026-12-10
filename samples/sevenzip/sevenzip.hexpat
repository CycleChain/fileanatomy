// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description 7-Zip archive (7z)
#pragma MIME application/x-7z-compressed
#pragma endian little

// 32-byte signature header, packed streams, then the header (plain 0x01 or encoded 0x17).
// Spec: 7-Zip DOC/7zFormat.txt

import std.mem;

struct SignatureHeader {
    u8 signature[6];
    u8 version_major;
    u8 version_minor;
    u32 start_header_crc;
    u64 next_header_offset;
    u64 next_header_size;
    u32 next_header_crc;
};

SignatureHeader sig @ 0x00;
u8 packed_streams[sig.next_header_offset] @ 0x20;
u8 next_header[sig.next_header_size] @ 0x20 + sig.next_header_offset;
