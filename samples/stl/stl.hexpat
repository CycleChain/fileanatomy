// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description STL 3D model, binary
#pragma MIME model/stl
#pragma endian little

// 80-byte header, triangle count, 50 bytes per triangle. No signature: check the size.
// Reference: http://www.fabbers.com/tech/STL_Format

import std.core;
import std.mem;

struct Vec3 {
    float x;
    float y;
    float z;
};

struct Triangle {
    Vec3 normal;
    Vec3 vertices[3];
    u16 attribute; // zero in standard files; some programs keep a 15-bit colour here
};

struct Stl {
    char header[80];
    u32 num_triangles;
    std::assert(std::mem::size() == 84 + 50 * num_triangles, "the size does not fit the triangle count: ASCII STL, or a cut file");
    Triangle triangles[num_triangles];
};

Stl stl @ 0x00;
