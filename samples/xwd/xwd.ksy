meta:
  id: xwd
  title: X Window Dump (XWD version 7)
  file-extension: [xwd]
  xref:
    mime: image/x-xwindowdump
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A 100-byte big-endian header of 25 32-bit fields, the window name (header size - 100 bytes,
  zero-terminated), number-of-colours colour map entries of 12 bytes, then the pixel data in the
  byte order the header gives: bytes per line x height (x depth bit planes for XYPixmap).
doc-ref: https://gitlab.freedesktop.org/xorg/proto/xorgproto/-/blob/master/include/X11/XWDFile.h
seq:
  - id: header
    type: header
  - id: window_name
    type: strz
    size: header.header_size - 100
    encoding: ASCII
  - id: colors
    type: color
    repeat: expr
    repeat-expr: header.ncolors
  - id: pixels
    size: 'header.bytes_per_line * header.pixmap_height * (header.pixmap_format == pixmap_format::xy_pixmap ? header.pixmap_depth : 1)'
types:
  header:
    seq:
      - id: header_size
        type: u4
      - id: file_version
        contents: [0, 0, 0, 7]
      - id: pixmap_format
        type: u4
        enum: pixmap_format
      - id: pixmap_depth
        type: u4
      - id: pixmap_width
        type: u4
      - id: pixmap_height
        type: u4
      - id: xoffset
        type: u4
      - id: byte_order
        type: u4
        enum: order
      - id: bitmap_unit
        type: u4
      - id: bitmap_bit_order
        type: u4
        enum: order
      - id: bitmap_pad
        type: u4
      - id: bits_per_pixel
        type: u4
      - id: bytes_per_line
        type: u4
      - id: visual_class
        type: u4
        enum: visual_class
      - id: red_mask
        type: u4
      - id: green_mask
        type: u4
      - id: blue_mask
        type: u4
      - id: bits_per_rgb
        type: u4
      - id: colormap_entries
        type: u4
      - id: ncolors
        type: u4
      - id: window_width
        type: u4
      - id: window_height
        type: u4
      - id: window_x
        type: s4
      - id: window_y
        type: s4
      - id: window_bdrwidth
        type: u4
  color:
    seq:
      - id: pixel
        type: u4
      - id: red
        type: u2
      - id: green
        type: u2
      - id: blue
        type: u2
      - id: flags
        type: u1
      - id: pad
        type: u1
    instances:
      do_red:
        value: (flags & 1) != 0
      do_green:
        value: (flags & 2) != 0
      do_blue:
        value: (flags & 4) != 0
enums:
  pixmap_format:
    0: xy_bitmap
    1: xy_pixmap
    2: z_pixmap
  order:
    0: lsb_first
    1: msb_first
  visual_class:
    0: static_gray
    1: gray_scale
    2: static_color
    3: pseudo_color
    4: true_color
    5: direct_color
