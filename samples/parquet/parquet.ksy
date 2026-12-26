meta:
  id: parquet
  title: Apache Parquet columnar file
  file-extension: parquet
  xref:
    mime: application/vnd.apache.parquet
  license: Apache-2.0
  ks-version: '0.11'
  encoding: UTF-8
  endian: le
doc: |
  A table stored column by column. PAR1 stands at both ends; the 4 bytes in front of the last one are the
  length of the footer, a FileMetaData structure in the Thrift compact protocol. The footer holds the schema
  and, for every row group and column, where its pages are. Files that start and end with PARE have an
  encrypted footer. This spec decodes any Thrift structure by its wire types; the names of the field numbers
  are in parquet.thrift. The pages are found through the footer, so only the first one is laid out here.
doc-ref: https://github.com/apache/parquet-format
seq:
  - id: magic
    size: 4
    type: str
    encoding: ASCII
    valid:
      any-of: ['"PAR1"', '"PARE"']
instances:
  is_encrypted:
    value: magic == "PARE"
  len_footer:
    pos: _io.size - 8
    type: u4
  magic_end:
    pos: _io.size - 4
    size: 4
    type: str
    encoding: ASCII
    valid: magic
  ofs_footer:
    value: _io.size - 8 - len_footer
  file_metadata:
    pos: ofs_footer
    size: len_footer
    type: thrift_struct
    if: not is_encrypted
    doc: FileMetaData; 28 bytes with a nonce and a tag follow when a readable footer is signed.
  crypto_metadata:
    pos: ofs_footer
    size: len_footer
    type: encrypted_footer
    if: is_encrypted
  first_page:
    pos: 4
    type: page
    if: not is_encrypted and ofs_footer > 4
types:
  encrypted_footer:
    seq:
      - id: metadata
        type: thrift_struct
        doc: FileCryptoMetaData, the cipher and a hint for the key.
      - id: footer
        type: encrypted_module
  encrypted_module:
    seq:
      - id: len_module
        type: u4
      - id: nonce
        size: 12
      - id: ciphertext
        size: len_module - 28
      - id: tag
        size: 16
  page:
    seq:
      - id: header
        type: thrift_struct
        doc: PageHeader; its fields 1 to 3 are the page type, the uncompressed and the compressed size.
      - id: data
        size: header.fields[2].value.as<varint>.signed
  thrift_struct:
    seq:
      - id: fields
        type: thrift_field
        repeat: until
        repeat-until: _.type == wire::stop
  thrift_field:
    seq:
      - id: id_delta
        type: b4
        doc: Distance from the number of the field before; 0 when the number itself follows.
      - id: type
        type: b4
        enum: wire
      - id: id
        type: varint
        if: id_delta == 0 and type != wire::stop
      - id: value
        type:
          switch-on: type
          cases:
            'wire::int8': int8
            'wire::int16': varint
            'wire::int32': varint
            'wire::int64': varint
            'wire::double': float64
            'wire::binary': binary
            'wire::list': list
            'wire::set': list
            'wire::struct': thrift_struct
        doc: Booleans have no value; the type itself says true or false.
  list:
    seq:
      - id: short_size
        type: b4
      - id: type
        type: b4
        enum: wire
      - id: long_size
        type: varint
        if: short_size == 15
      - id: elements
        type:
          switch-on: type
          cases:
            'wire::bool_true': int8
            'wire::bool_false': int8
            'wire::int8': int8
            'wire::int16': varint
            'wire::int32': varint
            'wire::int64': varint
            'wire::double': float64
            'wire::binary': binary
            'wire::list': list
            'wire::set': list
            'wire::struct': thrift_struct
        repeat: expr
        repeat-expr: 'short_size == 15 ? long_size.unsigned : short_size'
  binary:
    seq:
      - id: len
        type: varint
      - id: body
        size: len.unsigned
  int8:
    seq:
      - id: value
        type: s1
  float64:
    seq:
      - id: value
        type: f8
  varint:
    doc: Seven bits per byte, the lowest first; the top bit says that another byte follows.
    seq:
      - id: groups
        type: varint_byte
        repeat: until
        repeat-until: not _.has_next
    instances:
      unsigned:
        value: >-
          groups[0].value
          + (groups.size > 1 ? groups[1].value * 128 : 0)
          + (groups.size > 2 ? groups[2].value * 16384 : 0)
          + (groups.size > 3 ? groups[3].value * 2097152 : 0)
          + (groups.size > 4 ? groups[4].value * 268435456 : 0)
        doc: Of the first five bytes, enough for sizes and 32-bit numbers.
      signed:
        value: 'unsigned % 2 == 0 ? unsigned / 2 : -(unsigned + 1) / 2'
        doc: Integers are zigzag coded, so 0, 1, 2, 3 stand for 0, -1, 1, -2.
  varint_byte:
    seq:
      - id: has_next
        type: b1
      - id: value
        type: b7
enums:
  wire:
    0: stop
    1: bool_true
    2: bool_false
    3: int8
    4: int16
    5: int32
    6: int64
    7: double
    8: binary
    9: list
    10: set
    11: map
    12: struct
    13: uuid
