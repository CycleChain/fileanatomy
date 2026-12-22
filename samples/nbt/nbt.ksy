meta:
  id: nbt
  title: Minecraft NBT (Named Binary Tag, uncompressed)
  application: Minecraft
  file-extension: [nbt, dat, mcstructure]
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
  encoding: UTF-8
doc: |
  A single named root tag, normally TAG_Compound (10). A named tag is a type byte, a
  u2 name length, the name and the payload. Compounds hold named tags until TAG_End (0);
  lists hold an element type, an s4 count and unnamed payloads. Java edition is
  big-endian; files on disk are usually gzip-compressed and must be decompressed first.
  Bedrock edition is little-endian, and its level.dat has a version and a length before
  the root. Nothing in the file names the byte order: it is told here by the first name
  with a length, whose high byte is zero as long as the name is under 256 bytes.
doc-ref: https://minecraft.wiki/w/NBT_format
seq:
  - id: header
    type: level_header
    if: is_level
  - id: tree
    type: tree
instances:
  is_level:
    value: _io.size >= 12 and probe.b[0] != 0 and probe.b[1] == 0 and probe.b[2] == 0 and probe.b[3] == 0 and probe.b[8] == 10
  probe:
    pos: 0
    type: probe
  is_le:
    value: 'is_level or (_io.size > 5 and (probe.b[1] != 0 or (probe.b[2] == 0 and probe.b[4] != 0)))'
types:
  probe:
    seq:
      - id: b
        type: u1
        repeat: expr
        repeat-expr: '_io.size < 12 ? _io.size : 12'
  level_header:
    seq:
      - id: version
        type: u4
      - id: len_tree
        type: u4
        doc: Size of the tree after this header.
  tree:
    meta:
      endian:
        switch-on: _root.is_le
        cases:
          true: le
          _: be
    seq:
      - id: root
        type: named_tag
    types:
      named_tag:
        seq:
          - id: type
            type: u1
            enum: tag_type
          - id: len_name
            type: u2
            if: type != tag_type::end
          - id: name
            type: str
            size: len_name
            if: type != tag_type::end
          - id: payload
            type: payload(type)
            if: type != tag_type::end
      payload:
        params:
          - id: type
            type: u1
            enum: tag_type
        seq:
          - id: value
            type:
              switch-on: type
              cases:
                'tag_type::byte': s1
                'tag_type::short': s2
                'tag_type::int': s4
                'tag_type::long': s8
                'tag_type::float': f4
                'tag_type::double': f8
                'tag_type::byte_array': byte_array
                'tag_type::string': nbt_string
                'tag_type::list': list
                'tag_type::compound': compound
                'tag_type::int_array': int_array
                'tag_type::long_array': long_array
      nbt_string:
        seq:
          - id: len
            type: u2
          - id: value
            type: str
            size: len
      byte_array:
        seq:
          - id: count
            type: s4
          - id: values
            type: s1
            repeat: expr
            repeat-expr: count
      int_array:
        seq:
          - id: count
            type: s4
          - id: values
            type: s4
            repeat: expr
            repeat-expr: count
      long_array:
        seq:
          - id: count
            type: s4
          - id: values
            type: s8
            repeat: expr
            repeat-expr: count
      list:
        seq:
          - id: element_type
            type: u1
            enum: tag_type
          - id: count
            type: s4
          - id: elements
            type: payload(element_type)
            repeat: expr
            repeat-expr: 'element_type == tag_type::end ? 0 : count'
      compound:
        seq:
          - id: tags
            type: named_tag
            repeat: until
            repeat-until: _.type == tag_type::end
enums:
  tag_type:
    0: end
    1: byte
    2: short
    3: int
    4: long
    5: float
    6: double
    7: byte_array
    8: string
    9: list
    10: compound
    11: int_array
    12: long_array
