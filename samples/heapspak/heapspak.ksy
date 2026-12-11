meta:
  id: heapspak
  title: Heaps engine resource pak (hxd.fmt.pak)
  file-extension: pak
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  "PAK", a version byte, the header size and the data size, then a tree of entries starting
  with an unnamed root directory. Each entry has a 1-byte name length, the name and a flags
  byte: bit 0 marks a directory (a child count and that many entries follow), bit 1 a file
  whose data position is a 64-bit double. Files store position, size and an Adler-32
  checksum. Alignment padding and the "DATA" marker end the header; file positions count
  from the header size.
doc-ref: https://github.com/HeapsIO/heaps/blob/master/hxd/fmt/pak/Reader.hx
seq:
  - id: magic
    contents: PAK
  - id: version
    type: u1
  - id: header_size
    type: u4
  - id: data_size
    type: u4
  - id: root
    type: entry
instances:
  data_marker:
    pos: header_size - 4
    contents: DATA
  data:
    pos: header_size
    size: data_size
types:
  entry:
    seq:
      - id: name_len
        type: u1
      - id: name
        type: str
        size: name_len
        encoding: UTF-8
      - id: flags
        type: u1
      - id: num_children
        type: u4
        if: is_dir
      - id: children
        type: entry
        repeat: expr
        repeat-expr: num_children
        if: is_dir
      - id: pos32
        type: u4
        if: not is_dir and not is_wide
      - id: pos64
        type: f8
        if: not is_dir and is_wide
      - id: size
        type: u4
        if: not is_dir
      - id: checksum
        type: u4
        if: not is_dir
        doc: Adler-32 of the file's bytes
    instances:
      is_dir:
        value: flags & 1 != 0
      is_wide:
        value: flags & 2 != 0
