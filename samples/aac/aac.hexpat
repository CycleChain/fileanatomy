// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description AAC audio in ADTS frames
#pragma MIME audio/aac
#pragma endian big

// ADTS frames: 7-byte header (9 with CRC, plus 2 per block after the first), then the raw AAC data blocks.
// Reads files without ID3v2 tags.
// Spec: ISO/IEC 13818-7 / 14496-3, https://wiki.multimedia.cx/index.php/ADTS

import std.mem;

bitfield AdtsHeader {
    sync : 12;
    mpeg2 : 1;
    layer : 2;
    protection_absent : 1;
    profile : 2;
    sample_rate_index : 4;
    private_bit : 1;
    channel_config : 3;
    original : 1;
    home : 1;
    copyright_id_bit : 1;
    copyright_id_start : 1;
    frame_length : 13;
    buffer_fullness : 11;
    raw_blocks_minus_1 : 2;
};

struct Frame {
    be AdtsHeader header;
    if (header.protection_absent == 0) {
        if (header.raw_blocks_minus_1 > 0)
            u16 raw_data_block_positions[header.raw_blocks_minus_1];
        u16 crc;
    }
    u8 data[header.frame_length - (header.protection_absent ? 7 : 9 + 2 * header.raw_blocks_minus_1)];
};

Frame frames[while(!std::mem::eof())] @ 0x00;
