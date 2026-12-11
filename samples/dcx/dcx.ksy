meta:
  id: dcx
  title: ZSoft multi-page PCX (DCX)
  file-extension: dcx
  xref:
    mime: image/x-dcx
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 4-byte magic 0x3ADE68B1, then a table of up to 1023 page offsets ended by a zero
  offset (writers often reserve all 1024 slots), then each page as a complete PCX image.
  A page runs from its offset to the next page or the end of the file.
doc-ref: https://www.fileformat.info/format/pcx/egff.htm
seq:
  - id: magic
    contents: [0xb1, 0x68, 0xde, 0x3a]
  - id: page_offsets
    type: u4
    repeat: until
    repeat-until: _ == 0 or _index == 1023
types:
  pcx_header:
    seq:
      - id: manufacturer
        contents: [0x0a]
      - id: version
        type: u1
      - id: encoding
        type: u1
      - id: bits_per_pixel
        type: u1
      - id: x_min
        type: u2
      - id: y_min
        type: u2
      - id: x_max
        type: u2
      - id: y_max
        type: u2
      - id: h_dpi
        type: u2
      - id: v_dpi
        type: u2
      - id: ega_palette
        size: 48
      - id: reserved
        type: u1
      - id: planes
        type: u1
      - id: bytes_per_line
        type: u2
      - id: palette_info
        type: u2
    instances:
      width:
        value: x_max - x_min + 1
      height:
        value: y_max - y_min + 1
instances:
  first_page:
    pos: page_offsets[0]
    type: pcx_header
    if: page_offsets[0] != 0
  second_page:
    pos: page_offsets[1]
    type: pcx_header
    if: page_offsets.size > 2 and page_offsets[1] != 0
