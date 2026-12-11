// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Quake II MD2 model

// 68-byte header, then skins, texture coordinates, triangles, frames and GL commands.
// Spec: id Software Quake II source, qcommon/qfiles.h (dmdl_t, dstvert_t, dtriangle_t, daliasframe_t)

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

struct Header {
    char magic[4];
    s32 version;
    s32 skin_width;
    s32 skin_height;
    s32 frame_size;
    s32 num_skins;
    s32 num_vertices;
    s32 num_texcoords;
    s32 num_triangles;
    s32 num_glcmds;
    s32 num_frames;
    s32 ofs_skins;
    s32 ofs_texcoords;
    s32 ofs_triangles;
    s32 ofs_frames;
    s32 ofs_glcmds;
    s32 ofs_end;
};

struct TexCoord { s16 s; s16 t; };
struct Triangle { u16 vertex[3]; u16 texcoord[3]; };
struct Vertex { u8 x; u8 y; u8 z; u8 normal_index; };

struct Frame {
    float scale[3];
    float translate[3];
    char name[16];
    Vertex vertices[parent.header.num_vertices];
    padding[parent.header.frame_size - 40 - 4 * parent.header.num_vertices];
};

struct GlVertex { float s; float t; s32 vertex_index; };

struct GlCommand {
    s32 count;
    GlVertex vertices[count < 0 ? -count : count];
};

struct Md2 {
    Header header;
    char skins[header.num_skins][64] @ header.ofs_skins;
    TexCoord texcoords[header.num_texcoords] @ header.ofs_texcoords;
    Triangle triangles[header.num_triangles] @ header.ofs_triangles;
    Frame frames[header.num_frames] @ header.ofs_frames;
    GlCommand glcmds[while(std::mem::read_signed($, 4) != 0)] @ header.ofs_glcmds;
};

Md2 md2 @ 0x00;
