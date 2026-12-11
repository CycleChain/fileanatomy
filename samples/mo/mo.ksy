meta:
  id: mo
  title: GNU gettext MO (compiled message catalog)
  file-extension: [mo, gmo]
  xref:
    mime: application/x-gettext-translation
  license: Apache-2.0
  ks-version: '0.11'
doc: |
  A 28-byte header (magic 0x950412DE in the writer's byte order, revision, string count, offsets
  of the original and translation tables, hash table size and offset), two tables of
  (length, offset) pairs, a hash table of 32-bit slots, then NUL-terminated strings. The
  translation of the empty msgid is the PO header.
doc-ref: https://www.gnu.org/software/gettext/manual/html_node/MO-Files.html
seq:
  - id: magic
    type: u4le
    valid:
      any-of: [0x950412de, 0xde120495]
  - id: body
    type: body
types:
  body:
    meta:
      endian:
        switch-on: _root.magic
        cases:
          0x950412de: le
          0xde120495: be
    seq:
      - id: revision
        type: u4
      - id: num_strings
        type: u4
      - id: ofs_originals
        type: u4
      - id: ofs_translations
        type: u4
      - id: hash_size
        type: u4
      - id: ofs_hash
        type: u4
    instances:
      originals:
        pos: ofs_originals
        type: entry
        repeat: expr
        repeat-expr: num_strings
      translations:
        pos: ofs_translations
        type: entry
        repeat: expr
        repeat-expr: num_strings
      hash_table:
        pos: ofs_hash
        type: u4
        repeat: expr
        repeat-expr: hash_size
    types:
      entry:
        seq:
          - id: len
            type: u4
          - id: ofs
            type: u4
        instances:
          str:
            io: _root._io
            pos: ofs
            size: len
            type: str
            encoding: UTF-8
