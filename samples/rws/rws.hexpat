// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description RenderWare binary stream (.dff, .txd, .rws)

// Nested chunks: a 12-byte header (type, body size without the header, library ID stamp)
// and a body that is either more chunks or the chunk's own data.
// Spec: community documentation, gtamods.com/wiki/RenderWare_binary_stream_file

import std.mem;
import std.core;

std::core::set_endian(std::mem::Endian::Little);

enum ChunkType : u32 {
    Struct = 0x01, String = 0x02, Extension = 0x03, Camera = 0x05, Texture = 0x06,
    Material = 0x07, MaterialList = 0x08, World = 0x0B, FrameList = 0x0E, Geometry = 0x0F,
    Clump = 0x10, Light = 0x12, Atomic = 0x14, TextureNative = 0x15,
    TextureDictionary = 0x16, GeometryList = 0x1A
};

bitfield LibraryId {
    build : 16;
    binary_version : 6;
    revision : 4;
    minor : 4;
    major_minus_3 : 2;
};

fn is_container(ChunkType t) {
    return t == ChunkType::Extension || t == ChunkType::Texture || t == ChunkType::Material
        || t == ChunkType::MaterialList || t == ChunkType::World || t == ChunkType::FrameList
        || t == ChunkType::Geometry || t == ChunkType::Clump || t == ChunkType::Atomic
        || t == ChunkType::TextureNative || t == ChunkType::TextureDictionary
        || t == ChunkType::GeometryList;
};

struct Chunk {
    ChunkType type;
    u32 size;
    LibraryId library_id;
    if (is_container(type)) {
        u64 end = $ + size;
        Chunk children[while($ < end)];
    } else if (type == ChunkType::String) {
        char text[size];
    } else {
        u8 data[size];
    }
};

Chunk chunks[while(!std::mem::eof())] @ 0x00;
