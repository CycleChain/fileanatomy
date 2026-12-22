meta:
  id: pcx
  title: ZSoft PCX image
  file-extension: [pcx, pcc]
  xref:
    mime: image/x-pcx
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 128-byte header (manufacturer 0x0A, version, encoding, bits per pixel, image window, DPI,
  16-colour EGA palette, plane count, bytes per line, palette info), then run-length encoded
  scan lines. Version 5 files with 8 bits per pixel in one plane end with a 0x0C marker and a
  256-colour VGA palette (769 bytes).
doc-ref: https://web.archive.org/web/20100206055706/http://www.qzx.com/pc-gpe/pcx.txt
seq:
  - id: header
    type: header
    size: 128
  - id: image_data
    size: '_io.size - 128 - (has_vga_palette ? 769 : 0)'
instances:
  width:
    value: header.xmax - header.xmin + 1
  height:
    value: header.ymax - header.ymin + 1
  has_vga_palette:
    value: >-
      header.bits_per_pixel == 8 and header.num_planes == 1 and _io.size >= 128 + 769
      and vga_marker == 0x0c
  vga_marker:
    pos: _io.size - 769
    type: u1
  vga_palette:
    pos: _io.size - 768
    type: rgb
    repeat: expr
    repeat-expr: 256
    if: has_vga_palette
types:
  header:
    seq:
      - id: manufacturer
        contents: [0x0a]
      - id: version
        type: u1
        enum: versions
      - id: encoding
        type: u1
        doc: 1 = run-length encoding
      - id: bits_per_pixel
        type: u1
      - id: xmin
        type: u2
      - id: ymin
        type: u2
      - id: xmax
        type: u2
      - id: ymax
        type: u2
      - id: hdpi
        type: u2
      - id: vdpi
        type: u2
      - id: ega_palette
        type: rgb
        repeat: expr
        repeat-expr: 16
        doc: For 4 bits per pixel or fewer; versions 0 and 3 store no palette here.
      - id: reserved
        type: u1
      - id: num_planes
        type: u1
      - id: bytes_per_line
        type: u2
        doc: Decoded bytes of one plane of one scan line
      - id: palette_info
        type: u2
        doc: 1 = colour or black and white, 2 = greyscale
      - id: h_screen_size
        type: u2
      - id: v_screen_size
        type: u2
      - id: filler
        size: 54
  rgb:
    seq:
      - id: r
        type: u1
      - id: g
        type: u1
      - id: b
        type: u1
enums:
  versions:
    0: v2_5
    2: v2_8_with_palette
    3: v2_8_without_palette
    4: paintbrush_for_windows
    5: v3_0
