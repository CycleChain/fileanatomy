meta:
  id: quakepak
  title: Quake PAK (PACK archive)
  application: [Quake, Quake II]
  file-extension: pak
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 12-byte header ('PACK', directory offset, directory length), the files stored
  uncompressed, and a directory of 64-byte entries: a 56-byte NUL-padded path, the file
  offset and the file size. Quake and Quake II use the same layout.
doc-ref: https://github.com/id-Software/Quake/blob/master/WinQuake/common.c
seq:
  - id: magic
    contents: PACK
  - id: ofs_dir
    type: u4
  - id: len_dir
    type: u4
instances:
  entries:
    pos: ofs_dir
    type: entry
    repeat: expr
    repeat-expr: len_dir / 64
types:
  entry:
    seq:
      - id: name
        type: strz
        size: 56
        encoding: ASCII
      - id: ofs
        type: u4
      - id: len
        type: u4
    instances:
      body:
        io: _root._io
        pos: ofs
        size: len
