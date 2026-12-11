// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description DICOM Part 10 file (explicit VR little endian)
#pragma MIME application/dicom
#pragma endian little

// Preamble, "DICM" prefix, then data elements: tag, VR, length, value.
// Items and delimiters (group FFFE) have no VR; undefined lengths (FFFFFFFF) are walked
// element by element. Implicit VR files (1.2.840.10008.1.2) have a 32-bit length after the tag.
// Spec: DICOM PS3.5 section 7 (data set encoding) and PS3.10 section 7 (file format).

import std.mem;

fn is_long(str vr) {
    return vr == "OB" || vr == "OD" || vr == "OF" || vr == "OL" || vr == "OV" || vr == "OW"
        || vr == "SQ" || vr == "SV" || vr == "UC" || vr == "UN" || vr == "UR" || vr == "UT" || vr == "UV";
};

struct Element {
    u16 group;
    u16 element;
    if (group == 0xFFFE) {
        u32 length;
        if (element == 0xE000 && length != 0xFFFFFFFF)
            u8 value[length];
    } else {
        char vr[2];
        if (is_long(vr)) {
            u16 reserved;
            u32 length;
        } else {
            u16 length;
        }
        if (length != 0xFFFFFFFF)
            u8 value[length];
    }
} [[format("format_tag")]];

fn format_tag(Element e) {
    return std::format("({:04X},{:04X})", e.group, e.element);
};

u8 preamble[128] @ 0x00;
char magic[4] @ 0x80;
Element elements[while(!std::mem::eof())] @ 0x84;
