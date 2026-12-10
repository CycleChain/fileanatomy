meta:
  id: java_class
  title: Java class file
  file-extension:
    - class
  xref:
    mime: application/java-vm
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A compiled Java class: the 0xCAFEBABE magic, minor and major version, the
  constant pool, the class access flags, this and super class, the interface
  list, fields, methods and the class attributes. Everything is big-endian.

  constant_pool_count is the pool size plus one: entries are numbered from 1.
  Long and Double constants take two slots. This spec keeps the array
  slot-indexed: the slot after a Long or Double is an empty placeholder, so
  pool index i is `constant_pool[i - 1]`.

  Attributes are dispatched on their name (looked up in the pool). Code,
  ConstantValue, SourceFile, Signature, LineNumberTable, Exceptions and
  BootstrapMethods are decoded; any other attribute is kept as raw bytes.
  Bytecode is not disassembled. Modified UTF-8 is read as UTF-8.
doc-ref: https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html
seq:
  - id: magic
    contents: [0xca, 0xfe, 0xba, 0xbe]
  - id: minor_version
    type: u2
    doc: 0xFFFF together with the current major version marks preview features.
  - id: major_version
    type: u2
    doc: 45 = JDK 1.1 … 52 = Java 8; from 49 on, Java release = major - 44.
  - id: constant_pool_count
    type: u2
    doc: Pool size plus one; index 0 is never used.
  - id: constant_pool
    type: cp_slot(_index)
    repeat: expr
    repeat-expr: constant_pool_count - 1
    doc: Slot-indexed pool; pool index i is element i - 1.
  - id: access_flags
    type: u2
    doc: Class flags, see class_flags.
  - id: this_class
    type: u2
    doc: Pool index of a Class entry naming this class.
  - id: super_class
    type: u2
    doc: Pool index of the direct superclass; 0 only for java.lang.Object and module-info.
  - id: interfaces_count
    type: u2
  - id: interfaces
    type: u2
    repeat: expr
    repeat-expr: interfaces_count
    doc: Pool indexes of Class entries for the direct superinterfaces.
  - id: fields_count
    type: u2
  - id: fields
    type: member_info
    repeat: expr
    repeat-expr: fields_count
  - id: methods_count
    type: u2
  - id: methods
    type: member_info
    repeat: expr
    repeat-expr: methods_count
  - id: attributes_count
    type: u2
  - id: attributes
    type: attribute_info
    repeat: expr
    repeat-expr: attributes_count
instances:
  this_class_name:
    value: constant_pool[constant_pool[this_class - 1].body.as<cp_class>.name_index - 1].text
  java_release:
    value: 'major_version >= 49 ? major_version - 44 : 1'
    doc: Java SE release for major >= 49; 1 stands for JDK 1.1 to J2SE 1.4.
  is_public:
    value: access_flags & 0x0001 != 0
  is_final:
    value: access_flags & 0x0010 != 0
  is_super:
    value: access_flags & 0x0020 != 0
  is_interface:
    value: access_flags & 0x0200 != 0
  is_abstract:
    value: access_flags & 0x0400 != 0
  is_synthetic:
    value: access_flags & 0x1000 != 0
  is_annotation:
    value: access_flags & 0x2000 != 0
  is_enum:
    value: access_flags & 0x4000 != 0
  is_module:
    value: access_flags & 0x8000 != 0
types:
  cp_slot:
    doc: |
      One constant pool slot. The slot right after a Long or Double reads no
      bytes (is_placeholder), which keeps array index = pool index - 1.
    params:
      - id: i
        type: u2
    seq:
      - id: tag
        type: u1
        enum: cp_tag
        if: not is_placeholder
      - id: body
        if: not is_placeholder
        type:
          switch-on: tag
          cases:
            'cp_tag::utf8': cp_utf8
            'cp_tag::integer': cp_integer
            'cp_tag::float_value': cp_float
            'cp_tag::long_value': cp_long
            'cp_tag::double_value': cp_double
            'cp_tag::class_ref': cp_class
            'cp_tag::string_ref': cp_string
            'cp_tag::fieldref': cp_member_ref
            'cp_tag::methodref': cp_member_ref
            'cp_tag::interface_methodref': cp_member_ref
            'cp_tag::name_and_type': cp_name_and_type
            'cp_tag::method_handle': cp_method_handle
            'cp_tag::method_type': cp_method_type
            'cp_tag::dynamic': cp_dynamic
            'cp_tag::invoke_dynamic': cp_dynamic
            'cp_tag::module': cp_class
            'cp_tag::package': cp_class
    instances:
      is_placeholder:
        value: i > 0 and _root.constant_pool[i - 1].is_wide
        doc: True for the unused second slot of a Long or Double.
      is_wide:
        value: tag == cp_tag::long_value or tag == cp_tag::double_value
      text:
        value: 'not is_placeholder and tag == cp_tag::utf8 ? body.as<cp_utf8>.value : ""'
        doc: The string of a Utf8 entry, empty for any other entry.
  cp_utf8:
    seq:
      - id: len
        type: u2
      - id: value
        type: str
        size: len
        encoding: UTF-8
        doc: Modified UTF-8 (NUL as C0 80, astral characters as surrogate pairs).
  cp_integer:
    seq:
      - id: value
        type: s4
  cp_float:
    seq:
      - id: value
        type: f4
  cp_long:
    seq:
      - id: value
        type: s8
        doc: high_bytes then low_bytes.
  cp_double:
    seq:
      - id: value
        type: f8
  cp_class:
    doc: Class, Module or Package entry.
    seq:
      - id: name_index
        type: u2
        doc: Pool index of a Utf8 name (internal form, e.g. java/lang/Object).
  cp_string:
    seq:
      - id: string_index
        type: u2
  cp_member_ref:
    doc: Fieldref, Methodref or InterfaceMethodref.
    seq:
      - id: class_index
        type: u2
      - id: name_and_type_index
        type: u2
  cp_name_and_type:
    seq:
      - id: name_index
        type: u2
      - id: descriptor_index
        type: u2
  cp_method_handle:
    seq:
      - id: reference_kind
        type: u1
        enum: reference_kind
      - id: reference_index
        type: u2
  cp_method_type:
    seq:
      - id: descriptor_index
        type: u2
  cp_dynamic:
    doc: Dynamic (condy) or InvokeDynamic.
    seq:
      - id: bootstrap_method_attr_index
        type: u2
        doc: Index into the BootstrapMethods attribute.
      - id: name_and_type_index
        type: u2
  member_info:
    doc: A field or a method.
    seq:
      - id: access_flags
        type: u2
        doc: |
          Fields: public 1, private 2, protected 4, static 8, final 0x10,
          volatile 0x40, transient 0x80, synthetic 0x1000, enum 0x4000.
          Methods: also synchronized 0x20, bridge 0x40, varargs 0x80,
          native 0x100, abstract 0x400, strict 0x800.
      - id: name_index
        type: u2
      - id: descriptor_index
        type: u2
        doc: Type descriptor, e.g. I for int, (Ljava/lang/String;)V for a method.
      - id: attributes_count
        type: u2
      - id: attributes
        type: attribute_info
        repeat: expr
        repeat-expr: attributes_count
    instances:
      name:
        value: _root.constant_pool[name_index - 1].text
      descriptor:
        value: _root.constant_pool[descriptor_index - 1].text
  attribute_info:
    seq:
      - id: name_index
        type: u2
      - id: len
        type: u4
      - id: info
        size: len
        type:
          switch-on: name
          cases:
            '"Code"': attr_code
            '"ConstantValue"': attr_index
            '"SourceFile"': attr_index
            '"Signature"': attr_index
            '"LineNumberTable"': attr_line_number_table
            '"Exceptions"': attr_exceptions
            '"BootstrapMethods"': attr_bootstrap_methods
    instances:
      name:
        value: _root.constant_pool[name_index - 1].text
  attr_index:
    doc: ConstantValue, SourceFile or Signature, one pool index.
    seq:
      - id: index
        type: u2
  attr_code:
    seq:
      - id: max_stack
        type: u2
        doc: Deepest operand stack the code needs.
      - id: max_locals
        type: u2
        doc: Local variable slots, parameters included.
      - id: code_length
        type: u4
      - id: code
        size: code_length
        doc: JVM bytecode (not disassembled).
      - id: exception_table_length
        type: u2
      - id: exception_table
        type: exception_entry
        repeat: expr
        repeat-expr: exception_table_length
      - id: attributes_count
        type: u2
      - id: attributes
        type: attribute_info
        repeat: expr
        repeat-expr: attributes_count
  exception_entry:
    seq:
      - id: start_pc
        type: u2
      - id: end_pc
        type: u2
      - id: handler_pc
        type: u2
      - id: catch_type
        type: u2
        doc: Pool index of the caught Class; 0 catches everything (finally).
  attr_line_number_table:
    seq:
      - id: line_number_table_length
        type: u2
      - id: entries
        type: line_number
        repeat: expr
        repeat-expr: line_number_table_length
  line_number:
    seq:
      - id: start_pc
        type: u2
      - id: line_number
        type: u2
  attr_exceptions:
    seq:
      - id: number_of_exceptions
        type: u2
      - id: exception_index_table
        type: u2
        repeat: expr
        repeat-expr: number_of_exceptions
  attr_bootstrap_methods:
    seq:
      - id: num_bootstrap_methods
        type: u2
      - id: bootstrap_methods
        type: bootstrap_method
        repeat: expr
        repeat-expr: num_bootstrap_methods
  bootstrap_method:
    seq:
      - id: bootstrap_method_ref
        type: u2
        doc: Pool index of a MethodHandle.
      - id: num_bootstrap_arguments
        type: u2
      - id: bootstrap_arguments
        type: u2
        repeat: expr
        repeat-expr: num_bootstrap_arguments
enums:
  cp_tag:
    1: utf8
    3: integer
    4: float_value
    5: long_value
    6: double_value
    7: class_ref
    8: string_ref
    9: fieldref
    10: methodref
    11: interface_methodref
    12: name_and_type
    15: method_handle
    16: method_type
    17: dynamic
    18: invoke_dynamic
    19: module
    20: package
  reference_kind:
    1: get_field
    2: get_static
    3: put_field
    4: put_static
    5: invoke_virtual
    6: invoke_static
    7: invoke_special
    8: new_invoke_special
    9: invoke_interface
