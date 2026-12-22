meta:
  id: mca
  title: Minecraft region file (Anvil .mca, McRegion .mcr)
  application: Minecraft
  file-extension: [mca, mcr]
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
  encoding: UTF-8
doc: |
  Up to 32x32 chunks in 4096-byte sectors. Sector 0 holds 1024 chunk locations, sector 1
  holds 1024 timestamps, both at index x + 32 * z. A chunk is its length, a compression
  byte and its NBT data, padded to a whole sector. There is no magic number.
doc-ref: https://minecraft.wiki/w/Region_file_format
seq:
  - id: locations
    type: location(_index)
    repeat: expr
    repeat-expr: 1024
  - id: timestamps
    type: u4
    repeat: expr
    repeat-expr: 1024
    doc: Last write of each chunk, in seconds since 1970.
types:
  location:
    params:
      - id: index
        type: s4
    seq:
      - id: ofs_sector
        type: b24
      - id: num_sectors
        type: b8
    instances:
      x:
        value: index % 32
      z:
        value: index / 32
      timestamp:
        value: _parent.timestamps[index]
      chunk:
        io: _root._io
        pos: ofs_sector * 4096
        size: num_sectors * 4096
        type: chunk
        if: ofs_sector >= 2 and num_sectors > 0 and (ofs_sector + num_sectors) * 4096 <= _root._io.size
  chunk:
    seq:
      - id: len_chunk
        type: u4
        doc: Size of the compression byte and the data, without the padding.
      - id: is_external
        type: b1
        doc: The data is in a .mcc file of its own.
      - id: compression
        type: b7
        enum: compression
      - id: data
        size: len_chunk - 1
        type:
          switch-on: compression
          cases:
            'compression::zlib': zlib_data
            'compression::custom': custom_data
        if: not is_external and len_chunk > 1 and len_chunk + 4 <= _io.size
      - id: padding
        size-eos: true
  zlib_data:
    seq:
      - id: cmf
        type: u1
      - id: flg
        type: u1
      - id: deflate
        size: _io.size - 6
      - id: adler32
        type: u4
        doc: Adler-32 of the uncompressed NBT.
  custom_data:
    seq:
      - id: len_algorithm
        type: u2
      - id: algorithm
        type: str
        size: len_algorithm
      - id: data
        size-eos: true
enums:
  compression:
    1: gzip
    2: zlib
    3: none
    4: lz4
    127: custom
