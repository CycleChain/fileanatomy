// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Minecraft NBT (Named Binary Tag, Java edition, uncompressed)

// One named root tag, normally TAG_Compound; big-endian. Decompress gzip files first.
// Spec: https://minecraft.wiki/w/NBT_format

import std.mem;
import std.core;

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

NamedTag root @ 0x00;
