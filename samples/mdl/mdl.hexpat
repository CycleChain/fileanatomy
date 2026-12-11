// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Quake MDL (alias model, IDPO version 6)

// Header, skins, texture coordinates, triangles and frames of a Quake 1 model.
// Spec: id Software Quake source, WinQuake/modelgen.h (mdl_t, daliasframe_t) and model.c (Mod_LoadAliasModel)

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

struct Vec3 { float x, y, z; };

struct Header {
    char magic[4];
    s32 version;
    Vec3 scale;
    Vec3 origin;
    float bounding_radius;
    Vec3 eye_position;
    s32 num_skins;
    s32 skin_width;
    s32 skin_height;
    s32 num_verts;
    s32 num_tris;
    s32 num_frames;
    s32 sync_type;
    s32 flags;
    float size;
};

Header header @ 0x00;

struct Skin {
    s32 type;
    if (type == 0) {
        u8 pixels[header.skin_width * header.skin_height];
    } else {
        s32 count;
        float intervals[count];
        u8 pixels[header.skin_width * header.skin_height * count];
    }
};

struct StVert { s32 on_seam; s32 s; s32 t; };
struct Triangle { s32 faces_front; s32 vertices[3]; };
struct TriVertX { u8 x, y, z, normal_index; };

struct Pose {
    TriVertX bbox_min;
    TriVertX bbox_max;
    char name[16];
    TriVertX verts[header.num_verts];
};

struct Frame {
    s32 type;
    if (type == 0) {
        Pose pose;
    } else {
        s32 count;
        TriVertX bbox_min;
        TriVertX bbox_max;
        float intervals[count];
        Pose poses[count];
    }
};

Skin skins[header.num_skins] @ 0x54;
StVert st_verts[header.num_verts] @ $;
Triangle triangles[header.num_tris] @ $;
Frame frames[header.num_frames] @ $;
