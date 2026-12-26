// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Safetensors tensor file
#pragma MIME application/octet-stream
#pragma endian little
#pragma array_limit 0x10000000

// Named arrays of numbers: length of the JSON header, the header, the data. The header has a member for
// each tensor with dtype, shape and data_offsets, which count from the end of the header. No signature.
// Spec: https://github.com/huggingface/safetensors#format

import std.core;
import std.mem;

u64 header_size @ 0x00;
std::assert(header_size >= 2 && header_size <= 100000000, "the header length is not possible");

char header[header_size] @ 0x08;
std::assert(header[0] == '{', "the header must begin with {");

u8 data[std::mem::size() - 8 - header_size] @ 8 + header_size;
