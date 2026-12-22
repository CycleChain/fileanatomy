meta:
  id: ico
  title: Windows icon and cursor (ICO, CUR)
  file-extension:
    - ico
    - cur
  xref:
    mime: image/vnd.microsoft.icon
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An ICO or CUR file is a 6-byte ICONDIR followed by one 16-byte
  ICONDIRENTRY per image. Each entry gives the image size, colour info
  (or, for cursors, the hotspot) and the offset and length of the image
  data. Each image is either a BMP without its file header (a DIB header
  whose height covers both the XOR colour bitmap and the AND mask) or,
  since Windows Vista, a complete PNG file.
doc-ref: https://learn.microsoft.com/en-us/previous-versions/ms997538(v=msdn.10)
seq:
  - id: reserved
    contents: [0, 0]
  - id: type
    type: u2
    enum: file_type
  - id: num_images
    type: u2
    doc: Number of directory entries; each points to one image size or depth.
  - id: entries
    type: dir_entry
    repeat: expr
    repeat-expr: num_images
enums:
  file_type:
    1: icon
    2: cursor
  compression:
    0: rgb
    1: rle8
    2: rle4
    3: bitfields
    4: jpeg
    5: png
    6: alphabitfields
types:
  dir_entry:
    seq:
      - id: width_raw
        type: u1
        doc: Width in pixels; 0 means 256.
      - id: height_raw
        type: u1
        doc: Height in pixels; 0 means 256.
      - id: num_colors
        type: u1
        doc: Palette colours; 0 when there is no palette, or 256 or more colours.
      - id: reserved
        type: u1
        doc: Should be 0.
      - id: planes_or_hotspot_x
        type: u2
        doc: Icon - colour planes (0 or 1). Cursor - hotspot X from the left.
      - id: bpp_or_hotspot_y
        type: u2
        doc: Icon - bits per pixel (often 0; the image header has the real value). Cursor - hotspot Y from the top.
      - id: len_img
        type: u4
        doc: Size of the image data in bytes.
      - id: ofs_img
        type: u4
        doc: Offset of the image data from the start of the file.
    instances:
      width:
        value: 'width_raw == 0 ? 256 : width_raw'
      height:
        value: 'height_raw == 0 ? 256 : height_raw'
      is_cursor:
        value: _root.type == file_type::cursor
      hotspot_x:
        value: planes_or_hotspot_x
        if: is_cursor
      hotspot_y:
        value: bpp_or_hotspot_y
        if: is_cursor
      image:
        io: _root._io
        pos: ofs_img
        size: len_img
        type: image
        if: ofs_img + len_img <= _root._io.size
        doc: The image data, bounded by the entry's declared size.
  image:
    seq:
      - id: body
        type:
          switch-on: is_png
          cases:
            true: png_image
            false: bmp_image
    instances:
      png_sig:
        pos: 0
        size: 8
        if: _io.size >= 8
      is_png:
        value: _io.size >= 8 and png_sig == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  png_image:
    doc: A complete PNG file (signature, IHDR, ..., IEND); see the PNG spec.
    seq:
      - id: signature
        contents: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      - id: chunks
        type: png_chunk
        repeat: until
        repeat-until: _.type == 'IEND' or _io.eof
  png_chunk:
    seq:
      - id: len_data
        type: u4be
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: data
        size: len_data
      - id: crc
        type: u4be
        doc: CRC-32 over type and data.
  bmp_image:
    doc: A DIB without the 14-byte BMP file header.
    seq:
      - id: header
        type: bitmap_info_header
      - id: masks
        type: u4
        repeat: expr
        repeat-expr: 'header.compression == compression::alphabitfields ? 4 : 3'
        if: header.len_header == 40 and (header.compression == compression::bitfields or header.compression == compression::alphabitfields)
        doc: Channel masks that follow a 40-byte header for BI_BITFIELDS (RGB) and BI_ALPHABITFIELDS (RGBA).
      - id: color_table
        type: rgb_quad
        repeat: expr
        repeat-expr: num_palette
        doc: Palette for 1, 4 and 8 bpp images.
      - id: xor_bitmap
        size: 'len_xor <= _io.size - _io.pos ? len_xor : _io.size - _io.pos'
        doc: Colour pixels, bottom row first, rows padded to 4 bytes. 32-bit images carry alpha here.
      - id: and_mask
        size: 'len_and <= _io.size - _io.pos ? len_and : _io.size - _io.pos'
        doc: 1 bit per pixel, 1 means transparent; rows padded to 4 bytes.
      - id: extra
        size-eos: true
        doc: Bytes past the mask inside the entry's declared size.
    instances:
      real_height:
        value: 'header.height < 0 ? -header.height / 2 : header.height / 2'
        doc: The header height covers XOR bitmap and AND mask, so it is twice the image height.
      abs_width:
        value: 'header.width < 0 ? -header.width : header.width'
      num_palette:
        value: 'header.bpp > 8 ? 0 : (header.num_colors_used != 0 ? header.num_colors_used : 1 << header.bpp)'
      len_xor:
        value: ((abs_width * header.bpp + 31) / 32) * 4 * real_height
      len_and:
        value: ((abs_width + 31) / 32) * 4 * real_height
  bitmap_info_header:
    doc: BITMAPINFOHEADER (40 bytes); larger versions keep their extra fields in `rest`.
    seq:
      - id: len_header
        type: u4
      - id: width
        type: s4
      - id: height
        type: s4
        doc: Twice the image height (XOR bitmap plus AND mask).
      - id: planes
        type: u2
      - id: bpp
        type: u2
      - id: compression
        type: u4
        enum: compression
      - id: len_image
        type: u4
      - id: x_px_per_m
        type: s4
      - id: y_px_per_m
        type: s4
      - id: num_colors_used
        type: u4
      - id: num_colors_important
        type: u4
      - id: rest
        size: len_header - 40
        if: len_header > 40
  rgb_quad:
    seq:
      - id: blue
        type: u1
      - id: green
        type: u1
      - id: red
        type: u1
      - id: reserved
        type: u1
