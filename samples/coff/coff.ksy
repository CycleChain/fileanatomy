meta:
  id: coff
  title: Windows COFF object file
  file-extension:
    - obj
    - o
  xref:
    mime: application/x-coff
  license: Apache-2.0
  ks-version: '0.11'
  encoding: ASCII
  endian: le
doc: |
  What compilers for Windows write before linking. An ordinary object has no signature: it starts with
  the machine type, then come section headers of 40 bytes, the section data with its relocations, a
  symbol table with records of 18 bytes and a string table. Files that start with 00 00 FF FF are
  anonymous objects: import records (version 0), and objects with a class id, of which the one made
  with /bigobj has 32-bit section numbers and symbol records of 20 bytes.
doc-ref: https://learn.microsoft.com/en-us/windows/win32/debug/pe-format
seq:
  - id: sig1
    type: u2
    doc: Machine type; 0 in an anonymous object.
  - id: sig2
    type: u2
    doc: Number of sections; 0xFFFF in an anonymous object.
  - id: header
    type: file_header
    if: not is_anonymous
  - id: anonymous
    type: anonymous_header
    if: is_anonymous
  - id: section_headers
    type: section_header
    repeat: expr
    repeat-expr: num_sections
    if: has_sections
instances:
  is_anonymous:
    value: sig1 == 0 and sig2 == 0xffff
  is_bigobj:
    value: 'is_anonymous and anonymous.version >= 2 and anonymous.class_id == [0xc7, 0xa1, 0xba, 0xd1, 0xee, 0xba, 0xa9, 0x4b, 0xaf, 0x20, 0xfa, 0xf6, 0x6a, 0xa4, 0xdc, 0xb8]'
  has_sections:
    value: not is_anonymous or is_bigobj
  num_sections:
    value: 'is_anonymous ? (is_bigobj ? anonymous.big.num_sections : 0) : sig2'
  ofs_symbols:
    value: 'is_anonymous ? (is_bigobj ? anonymous.big.ofs_symbols : 0) : header.ofs_symbols'
  num_symbols:
    value: 'is_anonymous ? (is_bigobj ? anonymous.big.num_symbols : 0) : header.num_symbols'
  len_symbol:
    value: 'is_bigobj ? 20 : 18'
  symbols:
    pos: ofs_symbols
    type: symbol
    size: len_symbol
    repeat: expr
    repeat-expr: num_symbols
    if: ofs_symbols != 0
    doc: Auxiliary records are counted too; the one before says how many follow.
  strings:
    pos: ofs_symbols + num_symbols * len_symbol
    type: string_table
    if: ofs_symbols != 0
types:
  file_header:
    seq:
      - id: timestamp
        type: u4
      - id: ofs_symbols
        type: u4
      - id: num_symbols
        type: u4
      - id: len_optional_header
        type: u2
      - id: characteristics
        type: u2
      - id: optional_header
        size: len_optional_header
        doc: Empty but in the objects Visual C++ 6 put into import libraries.
  anonymous_header:
    seq:
      - id: version
        type: u2
      - id: machine
        type: u2
      - id: timestamp
        type: u4
      - id: import_record
        type: import_record
        if: version == 0
      - id: class_id
        size: 16
        if: version != 0
      - id: len_data
        type: u4
        if: version != 0
      - id: big
        type: big_header
        if: version >= 2
  big_header:
    seq:
      - id: flags
        type: u4
      - id: len_metadata
        type: u4
      - id: ofs_metadata
        type: u4
      - id: num_sections
        type: u4
      - id: ofs_symbols
        type: u4
      - id: num_symbols
        type: u4
  import_record:
    seq:
      - id: len_data
        type: u4
      - id: ordinal_or_hint
        type: u2
      - id: flags
        type: u2
        doc: Bits 0-1 the import type (code, data, const), bits 2-4 the name type.
      - id: symbol_name
        type: strz
      - id: dll_name
        type: strz
  section_header:
    seq:
      - id: name
        type: strz
        size: 8
        doc: '"/" and a decimal number is an offset into the string table.'
      - id: virtual_size
        type: u4
      - id: virtual_address
        type: u4
      - id: len_raw_data
        type: u4
      - id: ofs_raw_data
        type: u4
      - id: ofs_relocations
        type: u4
      - id: ofs_line_numbers
        type: u4
      - id: num_relocations
        type: u2
      - id: num_line_numbers
        type: u2
      - id: characteristics
        type: u4
    instances:
      raw_data:
        io: _root._io
        pos: ofs_raw_data
        size: len_raw_data
        if: ofs_raw_data != 0
      many_relocations:
        value: num_relocations == 0xffff and (characteristics & 0x1000000) != 0
        doc: The real count, itself included, is then the address of the first relocation.
      relocations:
        io: _root._io
        pos: ofs_relocations
        type: relocation
        repeat: expr
        repeat-expr: num_relocations
        if: num_relocations != 0 and not many_relocations
  relocation:
    seq:
      - id: virtual_address
        type: u4
      - id: symbol_index
        type: u4
      - id: type
        type: u2
        doc: The meaning depends on the machine.
  symbol:
    seq:
      - id: name
        size: 8
        doc: Four zero bytes and an offset into the string table, or up to 8 characters.
      - id: value
        type: u4
      - id: section_number
        type: s2
        if: not _root.is_bigobj
      - id: section_number_big
        type: s4
        if: _root.is_bigobj
      - id: type
        type: u2
      - id: storage_class
        type: u1
      - id: num_aux_records
        type: u1
  string_table:
    seq:
      - id: len_table
        type: u4
        doc: These four bytes are counted too.
      - id: strings
        size: len_table - 4
        type: string_list
  string_list:
    seq:
      - id: names
        type: strz
        repeat: eos
