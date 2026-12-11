meta:
  id: fallout2dat
  title: Fallout 2 DAT archive
  file-extension: dat
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  File data from offset 0, then the directory tree (file count and one entry per file:
  name length, backslash path, compressed flag, unpacked size, packed size, data offset),
  then an 8-byte footer: tree size (counting the file count) and the archive size, which
  equals the file length. Readers start at the footer. Compressed files are zlib streams.
doc-ref: https://falloutmods.fandom.com/wiki/DAT_file_format
seq:
  - id: file_data
    size: _io.size - 8 - tree_size
  - id: tree
    type: tree
    size: tree_size
  - id: footer_tree_size
    type: u4
  - id: archive_size
    type: u4
instances:
  tree_size:
    pos: _io.size - 8
    type: u4
types:
  tree:
    seq:
      - id: num_files
        type: u4
      - id: entries
        type: entry
        repeat: expr
        repeat-expr: num_files
  entry:
    seq:
      - id: name_len
        type: u4
      - id: name
        type: str
        size: name_len
        encoding: ASCII
      - id: compressed
        type: u1
      - id: unpacked_size
        type: u4
      - id: packed_size
        type: u4
      - id: offset
        type: u4
    instances:
      body:
        io: _root._io
        pos: offset
        size: packed_size
