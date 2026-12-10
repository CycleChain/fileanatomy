meta:
  id: bmp
  title: Windows / OS/2 bitmap (BMP, DIB)
  file-extension:
    - bmp
    - dib
  xref:
    mime: image/bmp
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A BMP file is a 14-byte BITMAPFILEHEADER followed by a device-independent
  bitmap: a DIB header whose size tells its version (12 core, 40 info,
  52/56 V2/V3, 108 V4, 124 V5), optional bit masks, an optional colour table
  and the pixel array at the offset the file header gives. V5 headers may
  point at an embedded or linked ICC profile.
doc-ref: https://learn.microsoft.com/en-us/windows/win32/gdi/bitmap-structures
seq:
  - id: file_header
    type: file_header
  - id: dib_header
    type: dib_header
  - id: masks
    type: bit_masks(dib_header.compression == 6)
    if: dib_header.len_header == 40 and (dib_header.compression == 3 or dib_header.compression == 6)
    doc: BI_BITFIELDS / BI_ALPHABITFIELDS masks that follow a 40-byte header.
  - id: color_table
    type:
      switch-on: dib_header.is_core
      cases:
        true: rgb_triple
        false: rgb_quad
    repeat: expr
    repeat-expr: num_colors_fit
    doc: Palette; never read past the pixel data offset.
instances:
  ofs_color_table:
    value: '14 + dib_header.len_header + (dib_header.len_header == 40 ? (dib_header.compression == 6 ? 16 : (dib_header.compression == 3 ? 12 : 0)) : 0)'
  len_color_entry:
    value: 'dib_header.is_core ? 3 : 4'
  num_colors:
    value: 'dib_header.colors_used != 0 ? dib_header.colors_used : (dib_header.bits_per_pixel >= 1 and dib_header.bits_per_pixel <= 8 ? 1 << dib_header.bits_per_pixel : 0)'
    doc: 0 colours used means the maximum for the bit depth; bpp 0 (JPEG/PNG) has no table.
  color_room:
    value: 'file_header.ofs_bitmap >= ofs_color_table and file_header.ofs_bitmap <= _io.size ? file_header.ofs_bitmap - ofs_color_table : (_io.size > ofs_color_table ? _io.size - ofs_color_table : 0)'
  num_colors_fit:
    value: 'num_colors < color_room / len_color_entry ? num_colors : color_room / len_color_entry'
  is_raw:
    value: 'dib_header.compression == 0 or dib_header.compression == 3 or dib_header.compression == 6 or dib_header.compression == 11'
  row_stride:
    value: '(dib_header.width * dib_header.bits_per_pixel + 31) / 32 * 4'
    doc: Rows are padded to a multiple of 4 bytes.
  len_pixels_wanted:
    value: 'is_raw ? row_stride * dib_header.abs_height : (dib_header.size_image != 0 ? dib_header.size_image : _io.size - file_header.ofs_bitmap)'
  pixels:
    pos: file_header.ofs_bitmap
    size: 'len_pixels_wanted < _io.size - file_header.ofs_bitmap ? len_pixels_wanted : _io.size - file_header.ofs_bitmap'
    if: file_header.ofs_bitmap < _io.size
    doc: Pixel array (B, G, R or palette indices; RLE/JPEG/PNG when compressed). Not decoded.
  icc_profile:
    pos: 14 + dib_header.v5.ofs_profile
    size: dib_header.v5.len_profile
    if: |
      dib_header.len_header == 124 and dib_header.v5.len_profile != 0
      and (dib_header.v5.color_space == color_spaces::embedded or dib_header.v5.color_space == color_spaces::linked)
      and 14 + dib_header.v5.ofs_profile + dib_header.v5.len_profile <= _io.size
    doc: Embedded ICC profile (MBED) or a profile file name (LINK); offset is from the DIB header start.
types:
  file_header:
    doc: BITMAPFILEHEADER
    seq:
      - id: magic
        contents: BM
        doc: Windows bitmap. OS/2 also used BA, CI, CP, IC and PT.
      - id: len_file
        type: u4
        doc: Size of the whole file in bytes.
      - id: reserved1
        type: u2
      - id: reserved2
        type: u2
      - id: ofs_bitmap
        type: u4
        doc: Offset of the pixel array from the start of the file.
  dib_header:
    seq:
      - id: len_header
        type: u4
        doc: Header size; tells the version.
      - id: body
        size: len_header - 4
        type:
          switch-on: len_header
          cases:
            12: core_header
            _: info_header(len_header)
    instances:
      is_core:
        value: len_header == 12
      core:
        value: body.as<core_header>
        if: is_core
      info:
        value: body.as<info_header>
        if: not is_core
      v5:
        value: body.as<info_header>
        if: len_header == 124
      width:
        value: 'is_core ? core.width : info.width'
      height:
        value: 'is_core ? core.height : info.height'
      abs_height:
        value: 'height < 0 ? -height : height'
      bits_per_pixel:
        value: 'is_core ? core.bits_per_pixel : info.bits_per_pixel'
      compression:
        value: 'is_core ? 0 : (len_header >= 20 ? info.compression.to_i : 0)'
      size_image:
        value: 'is_core ? 0 : (len_header >= 24 ? info.size_image : 0)'
      colors_used:
        value: 'is_core ? 0 : (len_header >= 36 ? info.colors_used : 0)'
  core_header:
    doc: BITMAPCOREHEADER (OS/2 1.x), after the size field.
    seq:
      - id: width
        type: u2
      - id: height
        type: u2
      - id: planes
        type: u2
        doc: Always 1.
      - id: bits_per_pixel
        type: u2
  info_header:
    doc: BITMAPINFOHEADER and its V2-V5 extensions, after the size field. Fields beyond len_header are absent.
    params:
      - id: len_header
        type: u4
    seq:
      - id: width
        type: s4
      - id: height
        type: s4
        doc: Positive means bottom-up rows, negative top-down.
      - id: planes
        type: u2
        doc: Always 1.
      - id: bits_per_pixel
        type: u2
        doc: 1, 4, 8 use the colour table; 16, 24, 32 store colours directly.
      - id: compression
        type: u4
        enum: compressions
        if: len_header >= 20
      - id: size_image
        type: u4
        if: len_header >= 24
        doc: Size of the pixel data; may be 0 for BI_RGB.
      - id: x_pixels_per_meter
        type: s4
        if: len_header >= 28
      - id: y_pixels_per_meter
        type: s4
        if: len_header >= 32
      - id: colors_used
        type: u4
        if: len_header >= 36
        doc: Colour table entries; 0 means the maximum for the bit depth.
      - id: colors_important
        type: u4
        if: len_header >= 40
        doc: 0 means all colours are important.
      - id: masks
        type: bit_masks(len_header >= 56)
        if: has_masks
        doc: V2 has red/green/blue, V3 and later also alpha.
      - id: color_space
        type: u4
        enum: color_spaces
        if: len_header >= 108
      - id: endpoints
        type: ciexyz
        repeat: expr
        repeat-expr: 3
        if: len_header >= 108
        doc: Red, green and blue endpoints, used with calibrated RGB.
      - id: gamma_red
        type: u4
        if: len_header >= 108
        doc: 16.16 fixed point.
      - id: gamma_green
        type: u4
        if: len_header >= 108
      - id: gamma_blue
        type: u4
        if: len_header >= 108
      - id: intent
        type: u4
        enum: intents
        if: len_header >= 124
      - id: ofs_profile
        type: u4
        if: len_header >= 124
        doc: ICC profile offset from the start of the DIB header.
      - id: len_profile
        type: u4
        if: len_header >= 124
      - id: reserved
        type: u4
        if: len_header >= 124
      - id: extra
        size-eos: true
        doc: Header bytes past the known fields (e.g. OS/2 2.x halftoning).
    instances:
      has_masks:
        value: len_header == 52 or len_header == 56 or len_header == 108 or len_header == 124
  bit_masks:
    params:
      - id: has_alpha
        type: bool
    seq:
      - id: red
        type: u4
      - id: green
        type: u4
      - id: blue
        type: u4
      - id: alpha
        type: u4
        if: has_alpha
  ciexyz:
    doc: CIEXYZTRIPLE entry, 2.30 fixed point.
    seq:
      - id: x
        type: s4
      - id: y
        type: s4
      - id: z
        type: s4
  rgb_triple:
    seq:
      - id: blue
        type: u1
      - id: green
        type: u1
      - id: red
        type: u1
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
enums:
  compressions:
    0: rgb
    1: rle8
    2: rle4
    3: bitfields
    4: jpeg
    5: png
    6: alpha_bitfields
    11: cmyk
    12: cmyk_rle8
    13: cmyk_rle4
  color_spaces:
    0: calibrated_rgb
    0x73524742: srgb
    0x57696e20: windows
    0x4c494e4b: linked
    0x4d424544: embedded
  intents:
    1: business
    2: graphics
    4: images
    8: abs_colorimetric
