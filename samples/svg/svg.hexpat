// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Scalable Vector Graphics (SVG) document
#pragma MIME image/svg+xml
#pragma endian little

// SVG is XML text: the structure is markup, not fixed binary fields. This pattern marks the
// optional UTF-8 byte order mark and shows the rest as text; File Anatomy's map splits the tags.
// Spec: https://www.w3.org/TR/SVG2/struct.html

import std.mem;

bool has_bom = std::mem::size() >= 3 && std::mem::read_unsigned(0, 3, std::mem::Endian::Big) == 0xEFBBBF;

if (has_bom)
    u8 bom[3] @ 0x00;

char document[std::mem::size() - (has_bom ? 3 : 0)] @ (has_bom ? 3 : 0);
