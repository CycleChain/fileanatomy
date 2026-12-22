meta:
  id: gr2
  title: Granny 3D file (.gr2, little-endian 32-bit, header version 7)
  file-extension: gr2
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A Granny file starts with a 32-byte magic block: a 16-byte signature that gives the byte order
  and pointer size, the size of all headers and the header format. The file header follows
  (version, file size, CRC-32 of the rest, section header offset and count, root type and root
  object references, tags), then 44-byte section headers. Each section has its data, a
  relocation table of 12-byte entries and a mixed-marshalling table of 16-byte entries.
  Sections compressed with BitKnit2 (4) have both tables compressed too, each after a uint32 size.
  Layout as described by LSLib.
doc-ref: https://github.com/Norbyte/lslib/blob/master/LSLib/Granny/GR2/Format.cs
seq:
  - id: signature
    size: 16
  - id: headers_size
    type: u4
  - id: header_format
    type: u4
  - id: reserved
    size: 8
  - id: header
    type: file_header
  - id: sections
    type: section_header
    repeat: expr
    repeat-expr: header.num_sections
types:
  section_ref:
    seq:
      - id: section
        type: u4
      - id: offset
        type: u4
  file_header:
    seq:
      - id: version
        type: u4
      - id: file_size
        type: u4
      - id: crc
        type: u4
      - id: sections_offset
        type: u4
      - id: num_sections
        type: u4
      - id: root_type
        type: section_ref
      - id: root_node
        type: section_ref
      - id: tag
        type: u4
      - id: extra_tags
        type: u4
        repeat: expr
        repeat-expr: 4
      - id: string_table_crc
        type: u4
        if: version >= 7
      - id: reserved
        size: 12
        if: version >= 7
  section_header:
    seq:
      - id: compression
        type: u4
      - id: data_offset
        type: u4
      - id: data_size
        type: u4
      - id: uncompressed_size
        type: u4
      - id: alignment
        type: u4
      - id: first_16bit
        type: u4
      - id: first_8bit
        type: u4
      - id: relocations_offset
        type: u4
      - id: num_relocations
        type: u4
      - id: marshalling_offset
        type: u4
      - id: num_marshalling
        type: u4
    instances:
      data:
        pos: data_offset
        size: data_size
      relocations:
        pos: relocations_offset
        type: relocation
        repeat: expr
        repeat-expr: num_relocations
        if: compression == 0
      marshalling:
        pos: marshalling_offset
        type: marshalling_entry
        repeat: expr
        repeat-expr: num_marshalling
        if: compression == 0
      packed_relocations:
        pos: relocations_offset
        type: packed_table
        if: compression == 4 and num_relocations != 0
      packed_marshalling:
        pos: marshalling_offset
        type: packed_table
        if: compression == 4 and num_marshalling != 0
  relocation:
    seq:
      - id: offset_in_section
        type: u4
      - id: target
        type: section_ref
  marshalling_entry:
    seq:
      - id: count
        type: u4
      - id: offset_in_section
        type: u4
      - id: object_type
        type: section_ref
  packed_table:
    seq:
      - id: len_data
        type: u4
      - id: data
        size: len_data
