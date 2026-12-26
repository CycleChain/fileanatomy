// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description GGUF model file
#pragma MIME application/octet-stream
#pragma endian little
#pragma array_limit 0x1000000
#pragma pattern_limit 0x4000000

// A model for ggml programs such as llama.cpp: header, metadata pairs, one record for each tensor, then
// the data from the next multiple of general.alignment (32 when missing) on. The byte order shows in the
// version. Version 1 has lengths of 4 bytes, versions 2 and 3 of 8.
// Spec: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md

import std.core;
import std.mem;

u32 version_le @ 0x04;
bool v1 = version_le == 1;
if ((version_le & 0xFFFF) == 0)
    std::core::set_endian(std::mem::Endian::Big);

u64 alignment = 32;

enum ValueType : u32 {
    UINT8, INT8, UINT16, INT16, UINT32, INT32, FLOAT32, BOOL, STRING, ARRAY, UINT64, INT64, FLOAT64
};

enum GgmlType : u32 {
    F32 = 0, F16 = 1, Q4_0 = 2, Q4_1 = 3, Q5_0 = 6, Q5_1 = 7, Q8_0 = 8, Q8_1 = 9,
    Q2_K = 10, Q3_K = 11, Q4_K = 12, Q5_K = 13, Q6_K = 14, Q8_K = 15,
    IQ2_XXS = 16, IQ2_XS = 17, IQ3_XXS = 18, IQ1_S = 19, IQ4_NL = 20, IQ3_S = 21, IQ2_S = 22, IQ4_XS = 23,
    I8 = 24, I16 = 25, I32 = 26, I64 = 27, F64 = 28, IQ1_M = 29, BF16 = 30, TQ1_0 = 34, TQ2_0 = 35,
    MXFP4 = 39, NVFP4 = 40, Q1_0 = 41, Q2_0 = 42, F8_E4M3 = 43, PTQ1_0 = 143
};

struct Size {
    if (v1)
        u32 value;
    else
        u64 value;
};

struct Text {
    Size length;
    char text[length.value];
};

using Array;

struct Value<auto type> {
    match (type) {
        (ValueType::UINT8): u8 value;
        (ValueType::INT8): s8 value;
        (ValueType::UINT16): u16 value;
        (ValueType::INT16): s16 value;
        (ValueType::UINT32): u32 value;
        (ValueType::INT32): s32 value;
        (ValueType::FLOAT32): float value;
        (ValueType::BOOL): bool value;
        (ValueType::STRING): Text value;
        (ValueType::ARRAY): Array value;
        (ValueType::UINT64): u64 value;
        (ValueType::INT64): s64 value;
        (ValueType::FLOAT64): double value;
        (_): std::error("unknown value type");
    }
};

struct Array {
    ValueType element_type;
    Size count;
    Value<element_type> elements[count.value];
};

struct Pair {
    Text key;
    ValueType value_type;
    Value<value_type> value;
    if (key.text == "general.alignment")
        alignment = value.value;
};

struct Tensor {
    Text name;
    u32 dimension_count;
    Size dimensions[dimension_count]; // the first one is the length of a row
    GgmlType type;
    u64 offset; // from the start of the tensor data
};

struct File {
    char magic[4];
    u32 version;
    Size tensor_count;
    Size pair_count;
    Pair metadata[pair_count.value];
    Tensor tensors[tensor_count.value];
    padding[(alignment - $ % alignment) % alignment];
    u8 tensor_data[std::mem::size() - $];
};

File file @ 0x00;
std::assert(file.magic == "GGUF", "not a GGUF file");
