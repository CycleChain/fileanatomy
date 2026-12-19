meta:
  id: vpp
  title: Saints Row 2 VPP_PC package
  file-extension: vpp_pc
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  Volition packfile version 4, as written for Saints Row 2 on PC. A header padded to 2048
  bytes, then the directory (28-byte entries), the file names pool, the extensions pool and
  the data block, each starting on a 2048-byte boundary. With bits 0 and 1 of the
  flags both set, the data block is one zlib stream. With only bit 0 set, each file is its
  own zlib stream at its offset. Fields nobody has documented are named unknown.
doc-ref:
  - https://saintsrowmods.com/forum/threads/asm-and-vpp-file-formats.8448
  - https://formats.kaitai.io/saints_row_2_vpp_pc/
seq:
  - id: magic
    contents: [0xce, 0x0a, 0x89, 0x51]
  - id: version
    type: u4
    valid: 4
  - id: short_name
    type: strz
    size: 65
    encoding: ASCII
  - id: path_name
    type: strz
    size: 256
    encoding: ASCII
  - id: align
    size: 3
  - id: flags
    type: u4
  - id: unknown_150
    type: u4
  - id: num_files
    type: u4
  - id: package_size
    type: u4
  - id: len_directory
    type: u4
  - id: len_names
    type: u4
  - id: len_extensions
    type: u4
  - id: len_data
    type: u4
  - id: len_compressed_data
    type: u4
    doc: 0xFFFFFFFF when the data block is stored.
  - id: unknown_170
    type: u4
    repeat: expr
    repeat-expr: 3
instances:
  ofs_names:
    value: ((0x800 + len_directory + 0x7ff) / 0x800) * 0x800
  ofs_extensions:
    value: ((ofs_names + len_names + 0x7ff) / 0x800) * 0x800
  ofs_data:
    value: ((ofs_extensions + len_extensions + 0x7ff) / 0x800) * 0x800
  is_one_stream:
    value: (flags & 3) == 3
    doc: The whole data block is one zlib stream; entry offsets count into the inflated bytes.
  is_stream_per_file:
    value: (flags & 3) == 1
  directory:
    pos: 0x800
    type: entry
    repeat: expr
    repeat-expr: num_files
  compressed_data:
    pos: ofs_data
    size: len_compressed_data
    if: is_one_stream
types:
  entry:
    seq:
      - id: ofs_name
        type: u4
      - id: ofs_extension
        type: u4
      - id: unknown
        type: u4
      - id: ofs_data
        type: u4
        doc: From the start of the data block.
      - id: len_data
        type: u4
      - id: len_compressed
        type: u4
      - id: package_pointer
        type: u4
        doc: Set by the game at run time; 0 on disk.
    instances:
      name:
        io: _root._io
        pos: _root.ofs_names + ofs_name
        type: strz
        encoding: ASCII
      extension:
        io: _root._io
        pos: _root.ofs_extensions + ofs_extension
        type: strz
        encoding: ASCII
      body:
        io: _root._io
        pos: _root.ofs_data + ofs_data
        size: '_root.is_stream_per_file and len_compressed != 0xffffffff ? len_compressed : len_data'
        if: not _root.is_one_stream
        doc: A zlib stream when is_stream_per_file is true, else the stored file.
