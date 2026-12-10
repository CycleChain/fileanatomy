meta:
  id: gif
  title: GIF (Graphics Interchange Format) 87a/89a
  file-extension:
    - gif
  xref:
    mime: image/gif
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  A GIF data stream: a 6-byte header, a logical screen descriptor, an
  optional global colour table, then a sequence of blocks (extensions and
  images) closed by a trailer byte 0x3B. Variable-length payloads are
  stored as chains of data sub-blocks, each led by its size byte and ended
  by a zero-length sub-block. LZW pixel data is kept compressed.
doc-ref: https://www.w3.org/Graphics/GIF/spec-gif89a.txt
seq:
  - id: magic
    contents: GIF
  - id: version
    type: str
    size: 3
    encoding: ASCII
    doc: 87a or 89a. 89a adds extensions (transparency, delays, comments, looping).
  - id: logical_screen
    type: logical_screen_descriptor
  - id: global_color_table
    size: logical_screen.color_table_size * 3
    type: color_table
    if: logical_screen.has_color_table
  - id: blocks
    type: block
    repeat: until
    repeat-until: _.block_type == block_type::trailer or _io.eof
  - id: trailing_data
    size-eos: true
    doc: Bytes after the trailer; decoders ignore them.
types:
  logical_screen_descriptor:
    seq:
      - id: screen_width
        type: u2
        doc: Canvas width in pixels.
      - id: screen_height
        type: u2
        doc: Canvas height in pixels.
      - id: flags
        type: u1
        doc: |
          Bit 7 global colour table present, bits 6-4 colour resolution - 1,
          bit 3 sorted, bits 2-0 table size as 2^(n+1).
      - id: bg_color_index
        type: u1
      - id: pixel_aspect_ratio
        type: u1
        doc: If non-zero, aspect = (value + 15) / 64.
    instances:
      has_color_table:
        value: (flags & 0x80) != 0
      color_resolution:
        value: ((flags >> 4) & 7) + 1
      is_sorted:
        value: (flags & 0x08) != 0
      color_table_size:
        value: 2 << (flags & 7)
        doc: Number of entries in the global colour table.
  color_table:
    seq:
      - id: entries
        type: rgb
        repeat: eos
  rgb:
    seq:
      - id: red
        type: u1
      - id: green
        type: u1
      - id: blue
        type: u1
  block:
    seq:
      - id: block_type
        type: u1
        enum: block_type
      - id: body
        type:
          switch-on: block_type
          cases:
            'block_type::extension': extension
            'block_type::image_descriptor': image
  image:
    seq:
      - id: left
        type: u2
        doc: Position on the logical screen.
      - id: top
        type: u2
      - id: width
        type: u2
      - id: height
        type: u2
      - id: flags
        type: u1
        doc: Bit 7 local colour table, bit 6 interlaced, bit 5 sorted, bits 2-0 table size.
      - id: local_color_table
        size: color_table_size * 3
        type: color_table
        if: has_color_table
      - id: lzw_min_code_size
        type: u1
        doc: Initial LZW code width minus one; usually the colour depth.
      - id: image_data
        type: subblocks
        doc: Compressed pixel indexes in sub-blocks of up to 255 bytes.
    instances:
      has_color_table:
        value: (flags & 0x80) != 0
      is_interlaced:
        value: (flags & 0x40) != 0
      is_sorted:
        value: (flags & 0x20) != 0
      color_table_size:
        value: 2 << (flags & 7)
  extension:
    seq:
      - id: label
        type: u1
        enum: extension_label
      - id: body
        type:
          switch-on: label
          cases:
            'extension_label::graphic_control': ext_graphic_control
            'extension_label::application': ext_application
            _: subblocks
        doc: Comment, plain text and unknown extensions are read as raw sub-blocks.
  ext_graphic_control:
    seq:
      - id: block_size
        type: u1
        doc: Always 4 in valid files.
      - id: flags
        type: u1
        if: block_size == 4
        doc: |
          Bits 4-2 disposal method (1 keep, 2 restore background, 3 restore
          previous), bit 1 wait for user input, bit 0 transparent colour set.
      - id: delay_time
        type: u2
        if: block_size == 4
        doc: Delay before the next frame, in 1/100 s.
      - id: transparent_index
        type: u1
        if: block_size == 4
      - id: odd_body
        size: block_size
        if: block_size != 4
      - id: rest
        type: subblocks
        doc: Normally just the zero-length terminator.
    instances:
      disposal_method:
        value: (flags >> 2) & 7
        enum: disposal_method
        if: block_size == 4
      has_transparent_color:
        value: (flags & 1) != 0
        if: block_size == 4
  ext_application:
    seq:
      - id: block_size
        type: u1
        doc: Always 11 in valid files.
      - id: application_id
        type: str
        size: 8
        encoding: ASCII
        if: block_size == 11
        doc: For example NETSCAPE, ANIMEXTS or XMP Data.
      - id: auth_code
        size: 3
        if: block_size == 11
        doc: "For example 2.0 (NETSCAPE2.0 holds the loop count: sub-block id 1, u2 count, 0 = forever)."
      - id: odd_body
        size: block_size
        if: block_size != 11
      - id: data
        type: subblocks
  subblocks:
    seq:
      - id: entries
        type: subblock
        repeat: until
        repeat-until: _.len_bytes == 0 or _io.eof
  subblock:
    seq:
      - id: len_bytes
        type: u1
        doc: Size of this sub-block; 0 ends the chain.
      - id: bytes
        size: len_bytes
enums:
  block_type:
    0x21: extension
    0x2c: image_descriptor
    0x3b: trailer
  extension_label:
    0x01: plain_text
    0xf9: graphic_control
    0xfe: comment
    0xff: application
  disposal_method:
    0: unspecified
    1: do_not_dispose
    2: restore_background
    3: restore_previous
