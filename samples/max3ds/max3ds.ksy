meta:
  id: max3ds
  title: 3D Studio mesh (.3ds)
  file-extension: 3ds
  xref:
    mime: application/x-3ds
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A .3ds file is one tree of chunks. Every chunk is a 2-byte ID, a 4-byte length that counts
  the 6-byte header, then data or sub-chunks. The main chunk 0x4D4D holds a version (0x0002)
  and the 3D editor chunk 0x3D3D with materials (0xAFFF) and named objects (0x4000) whose
  triangle mesh (0x4100) lists vertices (0x4110), faces (0x4120) and texture coordinates (0x4140).
doc-ref: https://en.wikipedia.org/wiki/.3ds
seq:
  - id: main
    type: chunk
types:
  chunk:
    seq:
      - id: id
        type: u2
      - id: length
        type: u4
      - id: body
        size: length - 6
        type:
          switch-on: id
          cases:
            0x4d4d: chunks
            0x3d3d: chunks
            0x4100: chunks
            0xafff: chunks
            0xa010: chunks
            0xa020: chunks
            0xa030: chunks
            0xb000: chunks
            0x4000: named_object
            0x4110: vertices
  chunks:
    seq:
      - id: chunks
        type: chunk
        repeat: eos
  named_object:
    seq:
      - id: name
        type: strz
        encoding: ASCII
      - id: chunks
        type: chunk
        repeat: eos
  vertices:
    seq:
      - id: count
        type: u2
      - id: vertices
        type: f4
        repeat: expr
        repeat-expr: count * 3
