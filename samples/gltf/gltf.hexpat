// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description glTF binary (GLB)
#pragma MIME model/gltf-binary
#pragma endian little

// 12-byte header, then chunks: JSON (scene description) and BIN (binary buffer).
// Spec: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html

import std.mem;

enum ChunkType : u32 {
    JSON = 0x4E4F534A,
    BIN = 0x004E4942
};

struct Chunk {
    u32 length;
    ChunkType type;
    if (type == ChunkType::JSON) char json[length];
    else u8 data[length];
};

struct GLB {
    char magic[4];
    u32 version;
    u32 length;
    Chunk chunks[while(!std::mem::eof())];
};

GLB file @ 0x00;
