meta:
  id: fallout1dat
  title: Fallout 1 DAT archive
  file-extension: dat
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  Big-endian archive of the first Fallout game: a 16-byte header, the directory names
  (length-prefixed), then one block per directory listing its files. Each file entry gives
  its storage mode (0x20 plain, 0x40 LZSS blocks, 0x10 one LZSS stream), absolute offset,
  original size and packed size. Community-documented; there is no official specification.
doc-ref: https://fodev.net/files/fo2/dat.html
seq:
  - id: dir_count
    type: u4
  - id: unknown1
    type: u4
    doc: Usually 0x0A; read as an allocation hint of at least dir_count.
  - id: unknown2
    type: u4
    doc: 0 in known archives.
  - id: timestamp
    type: u4
  - id: dir_names
    type: pstr
    repeat: expr
    repeat-expr: dir_count
  - id: dirs
    type: dir
    repeat: expr
    repeat-expr: dir_count
types:
  pstr:
    seq:
      - id: len
        type: u1
      - id: str
        type: str
        size: len
        encoding: ASCII
  dir:
    seq:
      - id: file_count
        type: u4
      - id: unknown1
        type: u4
      - id: unknown2
        type: u4
        doc: Always 0x10 in known archives.
      - id: timestamp
        type: u4
      - id: files
        type: file
        repeat: expr
        repeat-expr: file_count
  file:
    seq:
      - id: name
        type: pstr
      - id: attributes
        type: u4
      - id: offset
        type: u4
      - id: size
        type: u4
      - id: packed_size
        type: u4
    instances:
      is_plain:
        value: (attributes & 0xf0) == 0x20
      data:
        io: _root._io
        pos: offset
        size: 'is_plain ? size : packed_size'
