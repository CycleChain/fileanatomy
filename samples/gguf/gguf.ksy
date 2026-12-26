meta:
  id: gguf
  title: GGUF model file
  file-extension: gguf
  license: Apache-2.0
  ks-version: '0.11'
  encoding: UTF-8
doc: |
  A model for ggml programs such as llama.cpp: a small header, metadata as key and value pairs, one record
  for each tensor, then the tensor data from the next multiple of the alignment on. The byte order is not
  stored; it shows in the version, which is a small number. Counts and lengths take 4 bytes in version 1 and
  8 bytes in versions 2 and 3. Tensor offsets count from the end of the records rounded up to a multiple of
  general.alignment, or of 32 when there is no such pair.
doc-ref: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md
seq:
  - id: magic
    contents: GGUF
  - id: body
    type: body
instances:
  version_le:
    pos: 4
    type: u4le
    doc: The version read little-endian; its low half is 0 in a big-endian file.
  is_big_endian:
    value: (version_le & 0xffff) == 0
types:
  body:
    meta:
      endian:
        switch-on: _root.is_big_endian
        cases:
          true: be
          false: le
    seq:
      - id: version
        type: u4
      - id: num_tensors
        type: size_field
      - id: num_pairs
        type: size_field
      - id: pairs
        type: pair
        repeat: expr
        repeat-expr: num_pairs.value
      - id: tensors
        type: tensor
        repeat: expr
        repeat-expr: num_tensors.value
    types:
      size_field:
        seq:
          - id: value32
            type: u4
            if: _root.version_le == 1
          - id: value64
            type: u8
            if: _root.version_le != 1
        instances:
          value:
            value: '_root.version_le == 1 ? value32 : value64'
      text:
        seq:
          - id: len
            type: size_field
          - id: value
            type: str
            size: len.value
      pair:
        seq:
          - id: key
            type: text
          - id: value_type
            type: u4
            enum: value_type
          - id: value
            type:
              switch-on: value_type
              cases:
                value_type::uint8: u1
                value_type::int8: s1
                value_type::uint16: u2
                value_type::int16: s2
                value_type::uint32: u4
                value_type::int32: s4
                value_type::float32: f4
                value_type::bool: u1
                value_type::string: text
                value_type::array: array
                value_type::uint64: u8
                value_type::int64: s8
                value_type::float64: f8
      array:
        seq:
          - id: element_type
            type: u4
            enum: value_type
          - id: num_elements
            type: size_field
          - id: elements
            repeat: expr
            repeat-expr: num_elements.value
            type:
              switch-on: element_type
              cases:
                value_type::uint8: u1
                value_type::int8: s1
                value_type::uint16: u2
                value_type::int16: s2
                value_type::uint32: u4
                value_type::int32: s4
                value_type::float32: f4
                value_type::bool: u1
                value_type::string: text
                value_type::array: array
                value_type::uint64: u8
                value_type::int64: s8
                value_type::float64: f8
      tensor:
        seq:
          - id: name
            type: text
          - id: num_dimensions
            type: u4
          - id: dimensions
            type: size_field
            repeat: expr
            repeat-expr: num_dimensions
            doc: The first one is the length of a row.
          - id: type
            type: u4
            enum: ggml_type
          - id: ofs_data
            type: u8
            doc: From the start of the tensor data.
enums:
  value_type:
    0: uint8
    1: int8
    2: uint16
    3: int16
    4: uint32
    5: int32
    6: float32
    7: bool
    8: string
    9: array
    10: uint64
    11: int64
    12: float64
  ggml_type:
    0: f32
    1: f16
    2: q4_0
    3: q4_1
    6: q5_0
    7: q5_1
    8: q8_0
    9: q8_1
    10: q2_k
    11: q3_k
    12: q4_k
    13: q5_k
    14: q6_k
    15: q8_k
    16: iq2_xxs
    17: iq2_xs
    18: iq3_xxs
    19: iq1_s
    20: iq4_nl
    21: iq3_s
    22: iq2_s
    23: iq4_xs
    24: i8
    25: i16
    26: i32
    27: i64
    28: f64
    29: iq1_m
    30: bf16
    34: tq1_0
    35: tq2_0
    39: mxfp4
    40: nvfp4
    41: q1_0
    42: q2_0
    43: f8_e4m3
    143: ptq1_0
