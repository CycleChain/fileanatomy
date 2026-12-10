meta:
  id: wasm
  title: WebAssembly binary module
  file-extension:
    - wasm
  xref:
    mime: application/wasm
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  A WebAssembly binary: the 8-byte header ("\0asm" magic, version, layer)
  followed by a list of sections. Every section is an id byte, a LEB128
  size and that many bytes of contents, so unknown sections can be skipped.
  Integers inside sections are LEB128 encoded. A layer of 1 marks a
  component-model binary, whose body is kept as raw bytes here.
doc-ref: https://webassembly.github.io/spec/core/binary/index.html
seq:
  - id: magic
    contents: [0x00, 0x61, 0x73, 0x6d]
    doc: '"\0asm"'
  - id: version
    type: u2
    doc: Binary format version; 1 for core modules.
  - id: layer
    type: u2
    doc: 0 for a core module, 1 for a component-model binary.
  - id: sections
    type: section
    repeat: eos
    if: layer == 0
  - id: component_body
    size-eos: true
    if: layer != 0
    doc: Component-model sections, not decoded.
types:
  uleb:
    doc: |
      Unsigned LEB128. `value` combines the first 5 groups (32 bits),
      enough for indexes and sizes; 64-bit memory limits keep their raw groups.
    seq:
      - id: groups
        type: u1
        repeat: until
        repeat-until: (_ & 0x80) == 0
    instances:
      value:
        value: >-
          (groups[0] & 0x7f)
          + (groups.size > 1 ? (groups[1] & 0x7f) * 0x80 : 0)
          + (groups.size > 2 ? (groups[2] & 0x7f) * 0x4000 : 0)
          + (groups.size > 3 ? (groups[3] & 0x7f) * 0x200000 : 0)
          + (groups.size > 4 ? (groups[4] & 0x7f) * 0x10000000 : 0)
  sleb:
    doc: Signed LEB128 (constants and heap types); kept as raw groups, bit 6 of the last group is the sign.
    seq:
      - id: groups
        type: u1
        repeat: until
        repeat-until: (_ & 0x80) == 0
  name:
    seq:
      - id: len
        type: uleb
      - id: value
        type: str
        size: len.value
        encoding: UTF-8
  section:
    seq:
      - id: id
        type: u1
        enum: section_id
      - id: len
        type: uleb
        doc: Size of the section contents in bytes.
      - id: body
        size: len.value
        type:
          switch-on: id
          cases:
            'section_id::custom': custom_section
            'section_id::type': type_section
            'section_id::import': import_section
            'section_id::function': function_section
            'section_id::table': table_section
            'section_id::memory': memory_section
            'section_id::global': global_section
            'section_id::export': export_section
            'section_id::start': start_section
            'section_id::element': element_section
            'section_id::code': code_section
            'section_id::data': data_section
            'section_id::data_count': data_count_section
            'section_id::tag': tag_section
  custom_section:
    doc: Named extra data that engines ignore; the "name" section holds debug names.
    seq:
      - id: name
        type: name
      - id: subsections
        type: name_subsection
        repeat: eos
        if: name.value == "name"
      - id: payload
        size-eos: true
        if: name.value != "name"
  name_subsection:
    seq:
      - id: id
        type: u1
        enum: name_subsection_id
      - id: len
        type: uleb
      - id: body
        size: len.value
        doc: The module name, or a vector of index and name pairs.
  type_section:
    seq:
      - id: count
        type: uleb
      - id: entries
        type: func_type
        repeat: until
        repeat-until: _io.eof or _.form != 0x60
        if: count.value > 0
        doc: Stops at the first non-function type form; that entry keeps the rest of the section raw.
  func_type:
    seq:
      - id: form
        type: u1
        doc: 0x60 introduces a function type; GC rec/sub/struct/array forms are not decoded.
      - id: num_params
        type: uleb
        if: form == 0x60
      - id: params
        type: val_type
        repeat: expr
        repeat-expr: num_params.value
        if: form == 0x60
      - id: num_results
        type: uleb
        if: form == 0x60
      - id: results
        type: val_type
        repeat: expr
        repeat-expr: num_results.value
        if: form == 0x60
      - id: rest
        size-eos: true
        if: form != 0x60
  val_type:
    seq:
      - id: code
        type: u1
        enum: type_code
      - id: heap_type
        type: sleb
        if: code == type_code::ref_null or code == type_code::ref
        doc: Type index, or a negative one-byte code for an abstract heap type.
  limits:
    seq:
      - id: flags
        type: u1
        doc: 'Bit 0: a maximum follows. Bit 1: shared memory. Bit 2: 64-bit addresses.'
      - id: min
        type: uleb
      - id: max
        type: uleb
        if: (flags & 1) != 0
  table_type:
    seq:
      - id: elem_type
        type: val_type
      - id: limits
        type: limits
  global_type:
    seq:
      - id: val_type
        type: val_type
      - id: mutable
        type: u1
        doc: 0 const, 1 var.
  import_section:
    seq:
      - id: count
        type: uleb
      - id: entries
        type: import_entry
        repeat: expr
        repeat-expr: count.value
  import_entry:
    seq:
      - id: module
        type: name
      - id: field
        type: name
      - id: kind
        type: u1
        enum: external_kind
      - id: desc
        type:
          switch-on: kind
          cases:
            'external_kind::func': uleb
            'external_kind::table': table_type
            'external_kind::memory': limits
            'external_kind::global': global_type
            'external_kind::tag': tag_type
        doc: Type index for functions; table, memory, global or tag type otherwise.
  function_section:
    seq:
      - id: count
        type: uleb
      - id: type_indices
        type: uleb
        repeat: expr
        repeat-expr: count.value
        doc: Type index of each function defined in the module.
  table_section:
    seq:
      - id: count
        type: uleb
      - id: tables
        type: table_type
        repeat: expr
        repeat-expr: count.value
  memory_section:
    seq:
      - id: count
        type: uleb
      - id: memories
        type: limits
        repeat: expr
        repeat-expr: count.value
        doc: Limits in 64 KiB pages.
  global_section:
    seq:
      - id: count
        type: uleb
      - id: globals
        type: global
        repeat: expr
        repeat-expr: count.value
  global:
    seq:
      - id: type
        type: global_type
      - id: init
        type: init_expr
  export_section:
    seq:
      - id: count
        type: uleb
      - id: entries
        type: export_entry
        repeat: expr
        repeat-expr: count.value
  export_entry:
    seq:
      - id: name
        type: name
      - id: kind
        type: u1
        enum: external_kind
      - id: index
        type: uleb
        doc: Index into the space of that kind; imports come first.
  start_section:
    seq:
      - id: func_index
        type: uleb
  element_section:
    seq:
      - id: count
        type: uleb
      - id: segments
        size-eos: true
        doc: Element segments in one of 8 encodings, kept raw.
  code_section:
    seq:
      - id: count
        type: uleb
      - id: bodies
        type: func_body
        repeat: expr
        repeat-expr: count.value
  func_body:
    seq:
      - id: len
        type: uleb
      - id: body
        size: len.value
        type: func_body_content
  func_body_content:
    seq:
      - id: num_local_decls
        type: uleb
      - id: locals
        type: local_decl
        repeat: expr
        repeat-expr: num_local_decls.value
      - id: code
        size-eos: true
        doc: Instructions, ending with 0x0B (end); not disassembled.
  local_decl:
    doc: Run-length encoded locals.
    seq:
      - id: count
        type: uleb
      - id: type
        type: val_type
  data_section:
    seq:
      - id: count
        type: uleb
      - id: segments
        type: data_segment
        repeat: expr
        repeat-expr: count.value
  data_segment:
    seq:
      - id: mode
        type: uleb
        doc: 0 active in memory 0, 1 passive, 2 active with a memory index.
      - id: memory_index
        type: uleb
        if: mode.value == 2
      - id: offset
        type: init_expr
        if: mode.value != 1
      - id: len
        type: uleb
      - id: data
        size: len.value
        doc: Initial memory contents.
  data_count_section:
    seq:
      - id: count
        type: uleb
  tag_section:
    seq:
      - id: count
        type: uleb
      - id: tags
        type: tag_type
        repeat: expr
        repeat-expr: count.value
  tag_type:
    seq:
      - id: attribute
        type: u1
        doc: 0 for an exception tag.
      - id: type_index
        type: uleb
  init_expr:
    doc: Constant expression evaluated at instantiation, ended by 0x0B.
    seq:
      - id: instructions
        type: const_instr
        repeat: until
        repeat-until: _.opcode == opcode::end
  const_instr:
    seq:
      - id: opcode
        type: u1
        enum: opcode
      - id: arg
        type:
          switch-on: opcode
          cases:
            'opcode::i32_const': sleb
            'opcode::i64_const': sleb
            'opcode::f32_const': f4
            'opcode::f64_const': f8
            'opcode::global_get': uleb
            'opcode::ref_func': uleb
            'opcode::ref_null': sleb
enums:
  section_id:
    0: custom
    1: type
    2: import
    3: function
    4: table
    5: memory
    6: global
    7: export
    8: start
    9: element
    10: code
    11: data
    12: data_count
    13: tag
  external_kind:
    0: func
    1: table
    2: memory
    3: global
    4: tag
  type_code:
    0x7f: i32
    0x7e: i64
    0x7d: f32
    0x7c: f64
    0x7b: v128
    0x74: nullexnref
    0x73: nullfuncref
    0x72: nullexternref
    0x71: nullref
    0x70: funcref
    0x6f: externref
    0x6e: anyref
    0x6d: eqref
    0x6c: i31ref
    0x6b: structref
    0x6a: arrayref
    0x69: exnref
    0x64: ref
    0x63: ref_null
  name_subsection_id:
    0: module
    1: functions
    2: locals
    3: labels
    4: types
    5: tables
    6: memories
    7: globals
    8: elem_segments
    9: data_segments
    10: fields
    11: tags
  opcode:
    0x0b: end
    0x23: global_get
    0x41: i32_const
    0x42: i64_const
    0x43: f32_const
    0x44: f64_const
    0x6a: i32_add
    0x6b: i32_sub
    0x6c: i32_mul
    0x7c: i64_add
    0x7d: i64_sub
    0x7e: i64_mul
    0xd0: ref_null
    0xd2: ref_func
