meta:
  id: agg
  title: Heroes of Might and Magic II AGG resource archive
  file-extension: agg
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 16-bit file count, a table of 12-byte entries (name hash, offset, size), the
  files' bytes stored uncompressed, and at the very end one 15-byte entry per file:
  a 13-byte zero-ended DOS 8.3 name and 2 undocumented bytes, in table order.
  The name hash reads the name backwards, upper-cased:
  hash = rotl(hash, 5) + sum + c, where sum is the running total of the characters.
doc-ref: https://github.com/ihhub/fheroes2/blob/master/src/engine/agg_file.cpp
seq:
  - id: num_files
    type: u2
  - id: entries
    type: entry
    repeat: expr
    repeat-expr: num_files
instances:
  names:
    pos: _io.size - 15 * num_files
    type: name_entry
    repeat: expr
    repeat-expr: num_files
types:
  entry:
    seq:
      - id: hash
        type: u4
      - id: offset
        type: u4
      - id: size
        type: u4
    instances:
      body:
        pos: offset
        size: size
  name_entry:
    seq:
      - id: name
        type: strz
        size: 13
        encoding: ASCII
      - id: unknown
        type: u2
