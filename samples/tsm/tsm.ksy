meta:
  id: tsm
  title: InfluxDB TSM (time-structured merge tree) file
  file-extension: tsm
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A 5-byte header (magic 0x16D116D1 and version 1), data blocks, an index sorted by key,
  and an 8-byte footer holding the index offset. Each block is a CRC-32 (IEEE) of the
  block bytes, a block type, a varint timestamp-section length, the encoded timestamps
  and the encoded values. Each section's first byte names its encoding in the high 4 bits.
doc-ref:
  - https://docs.influxdata.com/influxdb/v1/concepts/storage_engine/
  - https://github.com/influxdata/influxdb/tree/1.8/tsdb/engine/tsm1
seq:
  - id: magic
    contents: [0x16, 0xd1, 0x16, 0xd1]
  - id: version
    type: u1
  - id: data
    size: index_offset - 5
instances:
  index_offset:
    pos: _io.size - 8
    type: u8
  index:
    pos: index_offset
    size: _io.size - 8 - index_offset
    type: index
types:
  index:
    seq:
      - id: keys
        type: index_key
        repeat: eos
  index_key:
    seq:
      - id: key_len
        type: u2
      - id: key
        type: str
        size: key_len
        encoding: UTF-8
        doc: Series key, the separator "#!~#", then the field name.
      - id: block_type
        type: u1
        enum: block_type
      - id: count
        type: u2
      - id: entries
        type: index_entry
        repeat: expr
        repeat-expr: count
  index_entry:
    seq:
      - id: min_time
        type: s8
      - id: max_time
        type: s8
      - id: offset
        type: u8
      - id: size
        type: u4
    instances:
      block:
        io: _root._io
        pos: offset
        size: size
        type: block
  block:
    seq:
      - id: crc32
        type: u4
      - id: block_type
        type: u1
        enum: block_type
      - id: ts_len
        type: uvarint
      - id: timestamps
        size: ts_len.value
        type: section
      - id: values
        size-eos: true
        type: section
  section:
    seq:
      - id: header
        type: u1
      - id: body
        size-eos: true
    instances:
      encoding:
        value: header >> 4
        doc: Timestamps and integers 0 uncompressed, 1 simple8b, 2 RLE; floats 1 Gorilla XOR; booleans 1 bit-packed; strings 1 Snappy.
  uvarint:
    seq:
      - id: groups
        type: u1
        repeat: until
        repeat-until: (_ & 0x80) == 0
    instances:
      value:
        value: >-
          (groups[0] & 0x7f)
          + (groups.size > 1 ? (groups[1] & 0x7f) << 7 : 0)
          + (groups.size > 2 ? (groups[2] & 0x7f) << 14 : 0)
          + (groups.size > 3 ? (groups[3] & 0x7f) << 21 : 0)
enums:
  block_type:
    0: float
    1: integer
    2: boolean
    3: string
    4: unsigned
