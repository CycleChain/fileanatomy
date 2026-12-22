// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Autodesk FBX binary (versions before 7500)
#pragma endian little

// 27-byte header, then node records: end offset, property count, property list length, name,
// properties, child records closed by a null record. 7500+ uses 64-bit leading fields.
// Byte 22 gives the byte order of every number after it (1 = big-endian); the pragma is only the default.
// Text FBX, which starts with a comment such as "; FBX 7.4.0 project file", is not covered.
// Reference: https://code.blender.org/2013/08/fbx-binary-file-format-specification/

import std.mem;
import std.core;

struct Node {
    u32 end_offset;
    u32 num_properties;
    u32 property_list_len;
    u8 name_len;
    char name[name_len];
    u8 properties[property_list_len];
    if (end_offset != 0 && end_offset > $) {
        Node children[while(std::mem::read_unsigned($, 4) != 0)];
        u8 null_record[13];
    }
};

struct Header {
    char magic[21];
    u8 unknown;
    u8 byte_order;
    if (byte_order == 1)
        std::core::set_endian(std::mem::Endian::Big);
    u32 version;
};

Header header @ 0x00;
Node nodes[while(std::mem::read_unsigned($, 4) != 0)] @ 0x1B;
