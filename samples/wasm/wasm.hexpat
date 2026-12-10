// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description WebAssembly
#pragma MIME application/wasm
#pragma endian little

// WebAssembly binary module: header, then sections of id byte, LEB128 size and contents.
// Spec: https://webassembly.github.io/spec/core/binary/index.html

import std.mem;
import std.io;

// Value of the unsigned LEB128 starting at `off`.
fn uleb_at(u128 off) {
    u128 p = off;
    u128 result = 0;
    u128 shift = 0;
    u8 b = 0;
    while (true) {
        b = std::mem::read_unsigned(p, 1);
        result = result | ((b & 0x7F) << shift);
        shift = shift + 7;
        p = p + 1;
        if ((b & 0x80) == 0) break;
    }
    return result;
};

// Byte length of the LEB128 starting at `off`.
fn leb_len(u128 off) {
    u128 p = off;
    while ((std::mem::read_unsigned(p, 1) & 0x80) != 0) p = p + 1;
    return p - off + 1;
};

fn fmt_uleb(auto v) {
    return std::format("{}", uleb_at(addressof(v)));
};

enum SectionId : u8 {
    Custom = 0,
    Type = 1,
    Import = 2,
    Function = 3,
    Table = 4,
    Memory = 5,
    Global = 6,
    Export = 7,
    Start = 8,
    Element = 9,
    Code = 10,
    Data = 11,
    DataCount = 12,
    Tag = 13
};

enum ExternalKind : u8 {
    Func = 0,
    Table = 1,
    Memory = 2,
    Global = 3,
    Tag = 4
};

enum TypeCode : u8 {
    I32 = 0x7F,
    I64 = 0x7E,
    F32 = 0x7D,
    F64 = 0x7C,
    V128 = 0x7B,
    NullExnRef = 0x74,
    NullFuncRef = 0x73,
    NullExternRef = 0x72,
    NullRef = 0x71,
    FuncRef = 0x70,
    ExternRef = 0x6F,
    AnyRef = 0x6E,
    EqRef = 0x6D,
    I31Ref = 0x6C,
    StructRef = 0x6B,
    ArrayRef = 0x6A,
    ExnRef = 0x69,
    Ref = 0x64,
    RefNull = 0x63
};

enum NameSubId : u8 {
    Module = 0,
    Functions = 1,
    Locals = 2,
    Labels = 3,
    Types = 4,
    Tables = 5,
    Memories = 6,
    Globals = 7,
    ElemSegments = 8,
    DataSegments = 9,
    Fields = 10,
    Tags = 11
};

enum Opcode : u8 {
    End = 0x0B,
    GlobalGet = 0x23,
    I32Const = 0x41,
    I64Const = 0x42,
    F32Const = 0x43,
    F64Const = 0x44,
    I32Add = 0x6A,
    I32Sub = 0x6B,
    I32Mul = 0x6C,
    I64Add = 0x7C,
    I64Sub = 0x7D,
    I64Mul = 0x7E,
    RefNull = 0xD0,
    RefFunc = 0xD2
};

// Unsigned LEB128: continuation groups (bit 7 set), then the last group.
struct ULEB {
    u8 groups[while((std::mem::read_unsigned($, 1) & 0x80) != 0)];
    u8 last;
} [[format("fmt_uleb")]];

// Signed LEB128 (constants, heap types); bit 6 of the last group is the sign.
struct SLEB {
    u8 groups[while((std::mem::read_unsigned($, 1) & 0x80) != 0)];
    u8 last;
};

struct Name {
    auto n = uleb_at($);
    ULEB len;
    char value[n];
};

struct ValType {
    TypeCode code;
    if (code == TypeCode::RefNull || code == TypeCode::Ref)
        SLEB heap_type [[comment("Type index, or a negative one-byte code for an abstract heap type")]];
};

struct Limits {
    u8 flags [[comment("Bit 0: a maximum follows. Bit 1: shared memory. Bit 2: 64-bit addresses.")]];
    ULEB min;
    if ((flags & 1) != 0)
        ULEB max;
};

struct TableType {
    ValType elem_type;
    Limits limits;
};

struct GlobalType {
    ValType val_type;
    u8 mutability [[comment("0 const, 1 var")]];
};

struct TagType {
    u8 attribute [[comment("0 for an exception tag")]];
    ULEB type_index;
};

struct FuncType {
    u8 form [[comment("0x60 introduces a function type")]];
    auto np = uleb_at($);
    ULEB num_params;
    ValType params[np];
    auto nr = uleb_at($);
    ULEB num_results;
    ValType results[nr];
};

struct ImportEntry {
    Name module_name;
    Name field_name;
    ExternalKind kind;
    if (kind == ExternalKind::Func) ULEB type_index;
    else if (kind == ExternalKind::Table) TableType table;
    else if (kind == ExternalKind::Memory) Limits memory;
    else if (kind == ExternalKind::Global) GlobalType global;
    else if (kind == ExternalKind::Tag) TagType tag;
};

struct ConstInstr {
    Opcode opcode;
    if (opcode == Opcode::I32Const || opcode == Opcode::I64Const || opcode == Opcode::RefNull) SLEB arg;
    else if (opcode == Opcode::F32Const) float arg;
    else if (opcode == Opcode::F64Const) double arg;
    else if (opcode == Opcode::GlobalGet || opcode == Opcode::RefFunc) ULEB arg;
};

// Constant expression evaluated at instantiation, ended by 0x0B.
struct InitExpr {
    ConstInstr instructions[while(std::mem::read_unsigned($, 1) != 0x0B)];
    Opcode end_op;
};

struct Global {
    GlobalType global_type;
    InitExpr init;
};

struct ExportEntry {
    Name name;
    ExternalKind kind;
    ULEB index [[comment("Index into the space of that kind; imports come first")]];
};

struct LocalDecl {
    ULEB count;
    ValType val_type;
};

struct FuncBody {
    auto body_size = uleb_at($);
    ULEB len;
    auto body_end = $ + body_size;
    auto nd = uleb_at($);
    ULEB num_local_decls;
    LocalDecl locals[nd];
    u8 code[body_end - $] [[comment("Instructions, ending with 0x0B (end)")]];
};

struct DataSegment {
    auto mode = uleb_at($);
    ULEB segment_mode [[comment("0 active in memory 0, 1 passive, 2 active with a memory index")]];
    if (mode == 2) ULEB memory_index;
    if (mode != 1) InitExpr offset;
    auto n = uleb_at($);
    ULEB len;
    u8 data[n] [[comment("Initial memory contents")]];
};

struct NameSub {
    NameSubId id;
    auto n = uleb_at($);
    ULEB len;
    u8 body[n] [[comment("The module name, or a vector of index and name pairs")]];
};

struct Section {
    SectionId id;
    auto section_size = uleb_at($);
    ULEB len [[comment("Size of the section contents in bytes")]];
    auto section_end = $ + section_size;
    if (id == SectionId::Custom) {
        auto custom_name = std::mem::read_string($ + leb_len($), uleb_at($));
        Name name;
        if (custom_name == "name")
            NameSub subsections[while($ < section_end)];
    } else if (id == SectionId::Type) {
        ULEB count;
        // GC rec/sub/struct/array forms stop the list; the rest stays raw below
        FuncType types[while($ < section_end && std::mem::read_unsigned($, 1) == 0x60)];
    } else if (id == SectionId::Import) {
        auto n = uleb_at($);
        ULEB count;
        ImportEntry imports[n];
    } else if (id == SectionId::Function) {
        auto n = uleb_at($);
        ULEB count;
        ULEB type_indices[n];
    } else if (id == SectionId::Table) {
        auto n = uleb_at($);
        ULEB count;
        TableType tables[n];
    } else if (id == SectionId::Memory) {
        auto n = uleb_at($);
        ULEB count;
        Limits memories[n] [[comment("Limits in 64 KiB pages")]];
    } else if (id == SectionId::Global) {
        auto n = uleb_at($);
        ULEB count;
        Global globals[n];
    } else if (id == SectionId::Export) {
        auto n = uleb_at($);
        ULEB count;
        ExportEntry exports[n];
    } else if (id == SectionId::Start) {
        ULEB func_index;
    } else if (id == SectionId::Element) {
        ULEB count;
        // element segments (8 encodings) stay raw below
    } else if (id == SectionId::Code) {
        auto n = uleb_at($);
        ULEB count;
        FuncBody bodies[n];
    } else if (id == SectionId::Data) {
        auto n = uleb_at($);
        ULEB count;
        DataSegment segments[n];
    } else if (id == SectionId::DataCount) {
        ULEB count;
    } else if (id == SectionId::Tag) {
        auto n = uleb_at($);
        ULEB count;
        TagType tags[n];
    }
    if ($ < section_end)
        u8 rest[section_end - $];
};

struct WASM {
    char magic[4] [[comment("\\0asm")]];
    u16 version [[comment("Binary format version; 1 for core modules")]];
    u16 layer [[comment("0 core module, 1 component-model binary")]];
    if (layer == 0)
        Section sections[while(!std::mem::eof())];
    else
        u8 component_body[while(!std::mem::eof())] [[comment("Component-model sections, not decoded")]];
};

WASM file @ 0x00;
