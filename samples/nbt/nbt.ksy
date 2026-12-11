meta:
  id: nbt
  title: Minecraft NBT (Named Binary Tag, Java edition, uncompressed)
  application: Minecraft
  file-extension: [nbt, dat]
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
  encoding: UTF-8
doc: |
  A single named root tag, normally TAG_Compound (10). A named tag is a type byte, a
  u2 name length, the name and the payload. Compounds hold named tags until TAG_End (0);
  lists hold an element type, an s4 count and unnamed payloads. Java edition is
  big-endian; files on disk are usually gzip-compressed and must be decompressed first.
doc-ref: https://minecraft.wiki/w/NBT_format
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
