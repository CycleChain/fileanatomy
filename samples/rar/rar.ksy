meta:
  id: rar
  title: RAR 5 archive
  file-extension: rar
  xref:
    mime: application/vnd.rar
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A RAR 5 archive is the 8-byte signature followed by blocks. Each block is a CRC-32, a header
  size, a header type and flags (all variable-length integers), optional extra-area and data
  sizes, the type-specific fields, the extra area, and then the data. Types: 1 main header,
  2 file, 3 service, 4 encryption, 5 end of archive.
doc-ref: https://www.rarlab.com/technote.htm
seq:
  - id: signature
    contents: ['Rar!', 0x1a, 0x07, 0x01, 0x00]
  - id: blocks
    type: block
    repeat: until
    repeat-until: _.header.type.value == 5 or _io.eof
types:
  vint:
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
          + (groups.size > 4 ? (groups[4] & 0x7f) << 28 : 0)
  block:
    seq:
      - id: crc32
        type: u4
      - id: header_size
        type: vint
      - id: header
        type: header
        size: header_size.value
      - id: data
        size: 'header.has_data ? header.data_size.value : 0'
  header:
    seq:
      - id: type
        type: vint
      - id: flags
        type: vint
      - id: extra_size
        type: vint
        if: (flags.value & 1) != 0
      - id: data_size
        type: vint
        if: (flags.value & 2) != 0
      - id: fields
        size-eos: true
    instances:
      has_data:
        value: (flags.value & 2) != 0
