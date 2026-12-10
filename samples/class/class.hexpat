// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Java class
#pragma MIME application/java-vm
#pragma endian big

// Java class file: magic, versions, constant pool, class info, fields, methods, attributes.
// Spec: https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html
// Long and Double take two pool slots, so pool index i is not array element i - 1 here;
// cp_offset() walks the pool to find an entry by its index.
// Code, ConstantValue, SourceFile, Signature, LineNumberTable, Exceptions and
// BootstrapMethods are decoded; other attributes are raw bytes. Bytecode is not disassembled.

import std.mem;
import std.io;

enum CpTag : u8 {
    Utf8 = 1,
    Integer = 3,
    Float = 4,
    Long = 5,
    Double = 6,
    Class = 7,
    String = 8,
    Fieldref = 9,
    Methodref = 10,
    InterfaceMethodref = 11,
    NameAndType = 12,
    MethodHandle = 15,
    MethodType = 16,
    Dynamic = 17,
    InvokeDynamic = 18,
    Module = 19,
    Package = 20
};

enum ReferenceKind : u8 {
    getField = 1,
    getStatic = 2,
    putField = 3,
    putStatic = 4,
    invokeVirtual = 5,
    invokeStatic = 6,
    invokeSpecial = 7,
    newInvokeSpecial = 8,
    invokeInterface = 9
};

// File offset of constant pool entry `index` (1-based); with index = constant_pool_count, the pool end.
fn cp_offset(u16 index) {
    u128 off = 0x0A;
    u32 slot = 1;
    while (slot < index) {
        u8 tag = std::mem::read_unsigned(off, 1);
        u32 size = 0;
        if (tag == 1)
            size = 2 + std::mem::read_unsigned(off + 1, 2, std::mem::Endian::Big);
        else if (tag == 5 || tag == 6)
            size = 8;
        else if (tag == 3 || tag == 4 || (tag >= 9 && tag <= 12) || tag == 17 || tag == 18)
            size = 4;
        else if (tag == 15)
            size = 3;
        else if (tag == 7 || tag == 8 || tag == 16 || tag == 19 || tag == 20)
            size = 2;
        else
            break; // unknown tag: later entries cannot be located
        off += 1 + size;
        if (tag == 5 || tag == 6)
            slot += 2;
        else
            slot += 1;
    }
    return off;
};

// Text of a Utf8 entry, "?" for anything else.
fn cp_utf8(u16 index) {
    auto off = cp_offset(index);
    if (std::mem::read_unsigned(off, 1) != 1)
        return "?";
    auto len = std::mem::read_unsigned(off + 1, 2, std::mem::Endian::Big);
    return std::mem::read_string(off + 3, len);
};

// Name of a Class/Module/Package entry, or the text of a Utf8 entry.
fn cp_name(u16 index) {
    auto off = cp_offset(index);
    auto tag = std::mem::read_unsigned(off, 1);
    if (tag == 7 || tag == 19 || tag == 20)
        return cp_utf8(std::mem::read_unsigned(off + 1, 2, std::mem::Endian::Big));
    return cp_utf8(index);
};

fn fmt_ref(u16 index) {
    if (index == 0)
        return "0 · none";
    return std::format("#{} → {}", index, cp_name(index));
};

fn fmt_major(u16 major) {
    if (major >= 49)
        return std::format("{} · Java {}", major, major - 44);
    return std::format("{} · JDK 1.{}", major, major - 44);
};

fn fmt_class_flags(u16 f) {
    str s = std::format("0x{:04X}", f);
    if (f & 0x0001) s = s + " public";
    if (f & 0x0010) s = s + " final";
    if (f & 0x0020) s = s + " super";
    if (f & 0x0200) s = s + " interface";
    if (f & 0x0400) s = s + " abstract";
    if (f & 0x1000) s = s + " synthetic";
    if (f & 0x2000) s = s + " annotation";
    if (f & 0x4000) s = s + " enum";
    if (f & 0x8000) s = s + " module";
    return s;
};

fn fmt_member_flags(u16 f) {
    str s = std::format("0x{:04X}", f);
    if (f & 0x0001) s = s + " public";
    if (f & 0x0002) s = s + " private";
    if (f & 0x0004) s = s + " protected";
    if (f & 0x0008) s = s + " static";
    if (f & 0x0010) s = s + " final";
    if (f & 0x0020) s = s + " synchronized";
    if (f & 0x0040) s = s + " volatile/bridge";
    if (f & 0x0080) s = s + " transient/varargs";
    if (f & 0x0100) s = s + " native";
    if (f & 0x0400) s = s + " abstract";
    if (f & 0x0800) s = s + " strict";
    if (f & 0x1000) s = s + " synthetic";
    if (f & 0x4000) s = s + " enum";
    return s;
};

struct CpInfo {
    CpTag tag;
    match (tag) {
        (CpTag::Utf8): {
            u16 length;
            char bytes[length] [[comment("Modified UTF-8")]];
        }
        (CpTag::Integer): s32 value;
        (CpTag::Float): float value;
        (CpTag::Long): s64 value [[comment("Takes two pool slots")]];
        (CpTag::Double): double value [[comment("Takes two pool slots")]];
        (CpTag::Class | CpTag::Module | CpTag::Package): u16 name_index [[format("fmt_ref")]];
        (CpTag::String): u16 string_index [[format("fmt_ref")]];
        (CpTag::Fieldref | CpTag::Methodref | CpTag::InterfaceMethodref): {
            u16 class_index [[format("fmt_ref")]];
            u16 name_and_type_index;
        }
        (CpTag::NameAndType): {
            u16 name_index [[format("fmt_ref")]];
            u16 descriptor_index [[format("fmt_ref")]];
        }
        (CpTag::MethodHandle): {
            ReferenceKind reference_kind;
            u16 reference_index;
        }
        (CpTag::MethodType): u16 descriptor_index [[format("fmt_ref")]];
        (CpTag::Dynamic | CpTag::InvokeDynamic): {
            u16 bootstrap_method_attr_index [[comment("Index into BootstrapMethods")]];
            u16 name_and_type_index;
        }
    }
};

using Attribute; // forward declaration: Code holds nested attributes

struct ExceptionEntry {
    u16 start_pc;
    u16 end_pc;
    u16 handler_pc;
    u16 catch_type [[format("fmt_ref"), comment("0 catches everything (finally)")]];
};

struct CodeAttr {
    u16 max_stack [[comment("Deepest operand stack the code needs")]];
    u16 max_locals [[comment("Local variable slots, parameters included")]];
    u32 code_length;
    u8 code[code_length] [[comment("JVM bytecode")]];
    u16 exception_table_length;
    ExceptionEntry exception_table[exception_table_length];
    u16 attributes_count;
    Attribute attributes[attributes_count];
};

struct LineNumber {
    u16 start_pc;
    u16 line_number;
};

struct BootstrapMethod {
    u16 bootstrap_method_ref [[comment("Pool index of a MethodHandle")]];
    u16 num_bootstrap_arguments;
    u16 bootstrap_arguments[num_bootstrap_arguments];
};

fn fmt_attribute(auto a) {
    return cp_utf8(a.attribute_name_index);
};

struct Attribute {
    u16 attribute_name_index [[format("fmt_ref")]];
    u32 attribute_length;
    auto name = cp_utf8(attribute_name_index);
    auto end = $ + attribute_length;
    if (name == "Code") {
        CodeAttr code;
    } else if (name == "ConstantValue" || name == "SourceFile" || name == "Signature") {
        u16 index [[format("fmt_ref")]];
    } else if (name == "LineNumberTable") {
        u16 line_number_table_length;
        LineNumber line_number_table[line_number_table_length];
    } else if (name == "Exceptions") {
        u16 number_of_exceptions;
        u16 exception_index_table[number_of_exceptions];
    } else if (name == "BootstrapMethods") {
        u16 num_bootstrap_methods;
        BootstrapMethod bootstrap_methods[num_bootstrap_methods];
    }
    if ($ < end) {
        u8 info[end - $];
    }
} [[format("fmt_attribute")]];

fn fmt_member(auto m) {
    return cp_utf8(m.name_index) + " " + cp_utf8(m.descriptor_index);
};

struct Member {
    u16 access_flags [[format("fmt_member_flags")]];
    u16 name_index [[format("fmt_ref")]];
    u16 descriptor_index [[format("fmt_ref"), comment("e.g. I for int, (Ljava/lang/String;)V for a method")]];
    u16 attributes_count;
    Attribute attributes[attributes_count];
} [[format("fmt_member")]];

struct ClassFile {
    u32 magic [[comment("0xCAFEBABE"), color("FF8040")]];
    u16 minor_version [[comment("0xFFFF marks preview features")]];
    u16 major_version [[format("fmt_major")]];
    u16 constant_pool_count [[comment("Pool size plus one; index 0 is never used")]];
    auto cp_end = cp_offset(constant_pool_count);
    CpInfo constant_pool[while($ < cp_end)];
    u16 access_flags [[format("fmt_class_flags")]];
    u16 this_class [[format("fmt_ref")]];
    u16 super_class [[format("fmt_ref"), comment("0 only for java.lang.Object and module-info")]];
    u16 interfaces_count;
    u16 interfaces[interfaces_count] [[comment("Pool indexes of Class entries")]];
    u16 fields_count;
    Member fields[fields_count];
    u16 methods_count;
    Member methods[methods_count];
    u16 attributes_count;
    Attribute attributes[attributes_count];
};

ClassFile file @ 0x00;
