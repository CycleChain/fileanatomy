// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Wavefront OBJ
#pragma MIME model/obj

// Plain text, one statement per line: v, vt, vn, f, o, g, s, mtllib, usemtl, # comments.
// Reference: https://paulbourke.net/dataformats/obj/

import std.mem;

struct Line {
    char text[while(std::mem::read_unsigned($, 1) != 0x0A && !std::mem::eof())];
    if (!std::mem::eof()) char newline;
};

Line lines[while(!std::mem::eof())] @ 0x00;
