meta:
  id: tim
  title: PlayStation TIM image
  file-extension: tim
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  Sony PlayStation texture: an 8-byte header (ID 0x10 and flags), an optional CLUT block when
  flags bit 3 is set, then the image block. Each block has a 12-byte header: length (including
  the header), VRAM X and Y, width in 16-bit units and height. Flag bits above bit 3 should be 0,
  but some files have leftover values there. Some files also store an image block length too small
  for width * height * 2; the rows then go on past the end of this spec's image block.
doc-ref: https://psx-spx.consoledev.net/cdromfileformats/
seq:
  - id: magic
    contents: [0x10, 0, 0, 0]
  - id: flags
    type: u4
  - id: clut
    type: block
    if: has_clut
  - id: image
    type: block
instances:
  pixel_mode:
    value: flags & 7
    enum: pixel_mode
  has_clut:
    value: (flags & 8) != 0
types:
  block:
    seq:
      - id: len
        type: u4
      - id: x
        type: u2
      - id: y
        type: u2
      - id: width
        type: u2
        doc: In 16-bit units.
      - id: height
        type: u2
      - id: body
        size: len - 12
enums:
  pixel_mode:
    0: bpp4
    1: bpp8
    2: bpp16
    3: bpp24
    4: mixed
