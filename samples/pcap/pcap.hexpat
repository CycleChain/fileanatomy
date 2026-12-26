// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PCAP and pcapng packet captures
#pragma MIME application/vnd.tcpdump.pcap
#pragma array_limit 0x1000000
#pragma pattern_limit 0x1000000

// pcap: a header of 24 bytes, then packets behind headers of 16 bytes. pcapng: blocks with their length
// at both ends. The first bytes give the byte order. Packet data is left as bytes.
// A later pcapng section in the other byte order is not followed.
// Spec: https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcap/
//       https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcapng/

import std.core;
import std.mem;

struct Packet {
    u32 seconds;
    u32 fraction;
    u32 captured_length;
    u32 original_length;
    u8 data[captured_length];
};

struct Pcap {
    u32 magic;
    u16 version_major;
    u16 version_minor;
    u32 reserved1;
    u32 reserved2;
    u32 snap_len;
    u32 link_type;
    Packet packets[while(!std::mem::eof())];
};

struct Option {
    u16 code;
    u16 length;
    u8 value[length];
    padding[(4 - length % 4) % 4];
};

struct Block {
    u32 type;
    u32 length;
    u32 body_end = addressof(this) + length - 4;
    if (type == 0x0A0D0D0A) {
        // the byte order holds until the next section header
        be u32 order @ $;
        std::core::set_endian(order == 0x1A2B3C4D ? std::mem::Endian::Big : std::mem::Endian::Little);
        u32 byte_order_magic;
        u16 version_major;
        u16 version_minor;
        s64 section_length;
        Option options[while($ < body_end)];
    } else if (type == 1) {
        u16 link_type;
        u16 reserved;
        u32 snap_len;
        Option options[while($ < body_end)];
    } else if (type == 6) {
        u32 interface_id;
        u32 timestamp_high;
        u32 timestamp_low;
        u32 captured_length;
        u32 original_length;
        u8 data[captured_length];
        padding[(4 - captured_length % 4) % 4];
        Option options[while($ < body_end)];
    } else if (type == 5) {
        u32 interface_id;
        u32 timestamp_high;
        u32 timestamp_low;
        Option options[while($ < body_end)];
    } else {
        u8 body[body_end - $];
    }
    u32 length_again;
};

be u32 first @ 0x00;
if (first == 0x0A0D0D0A) {
    // the lengths of the first block need the byte order that stands behind them
    be u32 first_order @ 0x08;
    std::core::set_endian(first_order == 0x1A2B3C4D ? std::mem::Endian::Big : std::mem::Endian::Little);
    Block blocks[while(!std::mem::eof())] @ 0x00;
} else {
    std::core::set_endian(first == 0xA1B2C3D4 || first == 0xA1B23C4D ? std::mem::Endian::Big : std::mem::Endian::Little);
    Pcap capture @ 0x00;
}
