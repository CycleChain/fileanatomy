meta:
  id: fbx
  title: Autodesk FBX binary (versions before 7500)
  file-extension: fbx
  xref:
    mime: application/vnd.autodesk.fbx
  license: Apache-2.0
  ks-version: '0.11'
doc: |
  Binary FBX is a 27-byte header ("Kaydara FBX Binary  ", 0x00, 0x1A, byte order, version)
  and a tree of node records. The byte order flag covers every number after it. Each record has
  the absolute offset of its end, a property count, the property list length, a name, typed
  properties and, if it ends after them, child records closed by a null record. From version
  7500 the three leading fields are 64-bit; this definition reads the 32-bit layout of 7400
  and earlier. Text FBX, which starts with a comment such as "; FBX 7.4.0 project file", is not
  a binary layout and is not covered.
doc-ref: https://code.blender.org/2013/08/fbx-binary-file-format-specification/
seq:
  - id: magic
    contents: ["Kaydara FBX Binary  ", 0]
  - id: unknown
    contents: [0x1a]
  - id: byte_order
    type: u1
    enum: byte_order
  - id: body
    type: body
types:
  body:
    meta:
      endian:
        switch-on: _root.byte_order
        cases:
          'byte_order::big': be
          _: le
    seq:
      - id: version
        type: u4
      - id: nodes
        type: node
        repeat: until
        repeat-until: _.end_offset == 0
      - id: footer
        size-eos: true
    types:
      node:
        seq:
          - id: end_offset
            type: u4
          - id: num_properties
            type: u4
          - id: property_list_len
            type: u4
          - id: name_len
            type: u1
          - id: name
            type: str
            size: name_len
            encoding: ASCII
          - id: properties
            size: property_list_len
            doc: |
              Each property is a type code and a value: Y int16, C one byte (0 or 1, or a letter), Z int8,
              I int32, F float, D double, L int64, S string, R raw, and f, d, l, i, b arrays.
          - id: children
            type: node
            repeat: until
            repeat-until: _.end_offset == 0
            if: end_offset != 0 and end_offset > _io.pos
enums:
  byte_order:
    0: little
    1: big
