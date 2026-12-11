meta:
  id: pif
  title: Portable Image Format (PIF)
  file-extension: pif
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A small bitmap format for embedded displays: a 12-byte file header with the "PIF\0" signature,
  a 16-byte information header, an optional colour table at 0x1C and the pixel data, raw or
  run-length encoded (compression 0x7DDE).
doc-ref: https://github.com/gfcwfzkm/PIF-Image-Format/tree/main/Specification
seq:
  - id: file_header
    type: file_header
  - id: info_header
    type: info_header
  - id: color_table
    size: info_header.color_table_size
instances:
  image_data:
    pos: file_header.image_offset
    size: info_header.image_size
types:
  file_header:
    seq:
      - id: signature
        contents: [0x50, 0x49, 0x46, 0x00]
      - id: file_size
        type: u4
      - id: image_offset
        type: u4
  info_header:
    seq:
      - id: image_type
        type: u2
        enum: image_type
      - id: bits_per_pixel
        type: u2
      - id: width
        type: u2
      - id: height
        type: u2
      - id: image_size
        type: u4
      - id: color_table_size
        type: u2
      - id: compression
        type: u2
        enum: compression
enums:
  image_type:
    0x433c: rgb888
    0xe5c5: rgb565
    0x1e53: rgb332
    0xb895: rgb16c
    0x7daa: black_white
    0x4952: indexed_rgb888
    0x4947: indexed_rgb565
    0x4942: indexed_rgb332
  compression:
    0: none
    0x7dde: rle
