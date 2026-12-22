// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Minecraft NBT (Named Binary Tag, uncompressed)

// One named root tag, normally TAG_Compound: big-endian in Java edition, little-endian in Bedrock edition,
// whose level.dat also has a version and a length before it. Decompress gzip files first.
// Spec: https://minecraft.wiki/w/NBT_format

import std.mem;
import std.core;

u32 dataSize = std::mem::size();
bool isLevel = dataSize >= 12 && std::mem::read_unsigned(0, 1) != 0 && std::mem::read_unsigned(1, 3) == 0 && std::mem::read_unsigned(8, 1) == 10;
// nothing names the byte order: the first name length that is not zero has a zero high byte
bool isLittle = isLevel || (dataSize > 5 && (std::mem::read_unsigned(1, 1) != 0 || (std::mem::read_unsigned(2, 1) == 0 && std::mem::read_unsigned(4, 1) != 0)));

if (isLittle)
    std::core::set_endian(std::mem::Endian::Little);
else
    std::core::set_endian(std::mem::Endian::Big);

enum TagType : u8 {
    End, Byte, Short, Int, Long, Float, Double,
    ByteArray, String, List, Compound, IntArray, LongArray
};

struct NbtString {
    u16 length;
    char value[length];
};

struct ByteArray { s32 count; s8 values[count]; };
struct IntArray { s32 count; s32 values[count]; };
struct LongArray { s32 count; s64 values[count]; };

// forward declarations for the recursive types
using Value;
using NamedTag;

// list elements read their type from the list's `tag` field
struct List {
    TagType tag;
    s32 count;
    if (tag != TagType::End && count > 0)
        Value elements[count];
};

struct Compound {
    NamedTag tags[while(std::mem::read_unsigned($, 1) != 0)];
    TagType end;
};

// the payload of parent.tag: a named tag's type or a list's element type
struct Value {
    match (parent.tag) {
        (TagType::Byte): s8 value;
        (TagType::Short): s16 value;
        (TagType::Int): s32 value;
        (TagType::Long): s64 value;
        (TagType::Float): float value;
        (TagType::Double): double value;
        (TagType::ByteArray): ByteArray value;
        (TagType::String): NbtString value;
        (TagType::List): List value;
        (TagType::Compound): Compound value;
        (TagType::IntArray): IntArray value;
        (TagType::LongArray): LongArray value;
    }
};

struct NamedTag {
    TagType tag;
    if (tag != TagType::End) {
        NbtString name;
        Value payload;
    }
};

struct LevelHeader {
    u32 version;
    u32 length;
};

if (isLevel)
    LevelHeader header @ 0x00;

NamedTag root @ (isLevel ? 8 : 0);
