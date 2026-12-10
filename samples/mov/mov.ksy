meta:
  id: mov
  title: QuickTime movie (MOV)
  file-extension: [mov, qt]
  xref:
    mime: video/quicktime
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  QuickTime files are a sequence of atoms: a 32-bit size, a 4-character type and a body, with a
  64-bit size when size is 1. ftyp has the major brand "qt  " (older files have none), wide is an
  8-byte placeholder, mdat holds the media and moov the tracks and sample tables.
doc-ref: https://developer.apple.com/documentation/quicktime-file-format
seq:
  - id: atoms
    type: atom
    repeat: eos
types:
  atom:
    seq:
      - id: size32
        type: u4
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: size64
        type: u8
        if: size32 == 1
      - id: body
        size: '(size32 == 1 ? size64 - 16 : size32 == 0 ? _io.size - _io.pos : size32 - 8)'
        type:
          switch-on: type
          cases:
            '"moov"': container
            '"trak"': container
            '"mdia"': container
            '"minf"': container
            '"stbl"': container
            '"ftyp"': ftyp
  container:
    seq:
      - id: atoms
        type: atom
        repeat: eos
  ftyp:
    seq:
      - id: major_brand
        type: str
        size: 4
        encoding: ASCII
      - id: minor_version
        type: u4
      - id: compatible_brands
        type: str
        size: 4
        encoding: ASCII
        repeat: eos
