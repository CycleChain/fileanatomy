meta:
  id: xz
  title: XZ compressed data
  file-extension:
    - xz
    - txz
  xref:
    mime: application/x-xz
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
  bit-endian: le
doc: |
  An .xz file is one or more streams, with zero bytes in fours between or after
  them. A stream is a header, blocks, an index that lists the blocks and a
  footer. A block is a header with its filters, LZMA2 chunks and a check of the
  unpacked data. The LZMA data itself is not decoded here.
doc-ref: https://tukaani.org/xz/xz-file-format.txt
seq:
  - id: streams
    type: stream
    repeat: eos
types:
  stream:
    seq:
      - id: magic
        contents: [0xfd, '7zXZ', 0]
      - id: flags
        type: stream_flags
      - id: header_crc32
        type: u4
        doc: CRC-32 of the two flags bytes.
      - id: blocks
        type: block_or_index
        repeat: until
        repeat-until: _.is_index
      - id: footer
        type: footer
      - id: padding
        type: zero_word
        repeat: until
        repeat-until: _io.eof or _.next != 0
        if: not _io.eof and next_byte == 0
        doc: Stream padding, a multiple of four zero bytes.
    instances:
      next_byte:
        pos: _io.pos
        type: u1
        if: not _io.eof
  zero_word:
    seq:
      - id: zeros
        contents: [0, 0, 0, 0]
    instances:
      next:
        pos: _io.pos
        type: u1
        if: not _io.eof
  stream_flags:
    seq:
      - id: reserved
        contents: [0]
      - id: check
        type: b4
        enum: checks
      - id: reserved2
        type: b4
    instances:
      len_check:
        value: 'check.to_i == 0 ? 0 : 4 << ((check.to_i - 1) / 3)'
        doc: Size in bytes of the check after each block.
  vli:
    doc: A number of 7 bits per byte, low ones first; bit 7 says that another byte follows.
    seq:
      - id: bytes
        type: u1
        repeat: until
        repeat-until: _ < 0x80
    instances:
      value:
        value: >-
          (bytes[0] & 0x7f)
          + (bytes.size > 1 ? (bytes[1] & 0x7f) * 0x80 : 0)
          + (bytes.size > 2 ? (bytes[2] & 0x7f) * 0x4000 : 0)
          + (bytes.size > 3 ? (bytes[3] & 0x7f) * 0x200000 : 0)
          + (bytes.size > 4 ? (bytes[4] & 0x7f) * 0x10000000 : 0)
          + (bytes.size > 5 ? (bytes[5] & 0x7f) * 0x800000000 : 0)
        doc: Read up to 42 bits, which is 4 TiB.
  block_or_index:
    seq:
      - id: size_byte
        type: u1
        doc: Block header size / 4 - 1; zero is the index indicator.
      - id: block
        type: block(size_byte)
        if: size_byte != 0
      - id: index
        type: index
        if: size_byte == 0
    instances:
      is_index:
        value: size_byte == 0
  block:
    params:
      - id: size_byte
        type: u1
    seq:
      - id: header
        type: block_header
        size: size_byte * 4 - 1
      - id: header_crc32
        type: u4
        doc: CRC-32 of the header from its size byte on.
      - id: chunks
        type: chunk
        repeat: until
        repeat-until: _.control == 0
      - id: padding
        size: (4 - _io.pos % 4) % 4
        doc: Zero bytes; blocks start at a multiple of 4.
      - id: check
        size: _parent._parent.as<stream>.flags.len_check
        doc: Check of the unpacked data.
  block_header:
    seq:
      - id: num_filters_minus_one
        type: b2
      - id: reserved
        type: b4
      - id: has_compressed_size
        type: b1
      - id: has_unpacked_size
        type: b1
      - id: compressed_size
        type: vli
        if: has_compressed_size
      - id: unpacked_size
        type: vli
        if: has_unpacked_size
      - id: filters
        type: filter
        repeat: expr
        repeat-expr: num_filters_minus_one + 1
      - id: padding
        size-eos: true
  filter:
    seq:
      - id: id
        type: vli
        doc: 0x03 Delta, 0x04 to 0x0B branch filters, 0x21 LZMA2.
      - id: len_properties
        type: vli
      - id: properties
        size: len_properties.value
  chunk:
    seq:
      - id: control
        type: u1
        doc: 0 ends the chunks, 1 and 2 are stored data, 0x80 and up LZMA data.
      - id: len_unpacked_low
        type: u2be
        if: control != 0
      - id: len_packed_minus_one
        type: u2be
        if: control >= 0x80
      - id: lzma_properties
        type: u1
        if: control >= 0xc0
        doc: (pb * 5 + lp) * 9 + lc.
      - id: data
        size: 'control >= 0x80 ? len_packed_minus_one + 1 : len_unpacked_low + 1'
        if: control != 0
    instances:
      len_unpacked:
        value: '(control >= 0x80 ? (control & 0x1f) << 16 : 0) + len_unpacked_low + 1'
        if: control != 0
  index:
    seq:
      - id: num_records
        type: vli
      - id: records
        type: record
        repeat: expr
        repeat-expr: num_records.value
      - id: padding
        size: (4 - _io.pos % 4) % 4
      - id: crc32
        type: u4
        doc: CRC-32 of the index from its indicator on.
  record:
    seq:
      - id: unpadded_size
        type: vli
        doc: Header, chunks and check of the block, without its padding.
      - id: unpacked_size
        type: vli
  footer:
    seq:
      - id: crc32
        type: u4
        doc: CRC-32 of the six bytes after it.
      - id: backward_size_stored
        type: u4
      - id: flags
        type: stream_flags
      - id: magic
        contents: YZ
    instances:
      backward_size:
        value: (backward_size_stored + 1) * 4
        doc: Size of the index.
enums:
  checks:
    0: none
    1: crc32
    4: crc64
    10: sha256
