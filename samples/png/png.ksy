meta:
  id: png
  title: Portable Network Graphics (PNG / APNG)
  file-extension:
    - png
    - apng
  xref:
    mime: image/png
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A PNG file is an 8-byte signature followed by a sequence of chunks. Each
  chunk has a 4-byte big-endian data length, a 4-letter type, the data and a
  CRC-32 over the type and data. The letter case of the type carries flags:
  upper-case first letter = critical, upper-case second = public, upper-case
  fourth = unsafe to copy. IHDR comes first and IEND ends the file.
  Compressed IDAT/zTXt/iTXt payloads are kept as raw bytes (not inflated).
doc-ref: https://www.w3.org/TR/png-3/
seq:
  - id: signature
    contents: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    doc: 0x89 catches 7-bit transfers, CR LF and LF catch line-ending conversion, 0x1A stops DOS `type`.
  - id: chunks
    type: chunk
    repeat: until
    repeat-until: _.type == "IEND" or _io.eof
types:
  chunk:
    seq:
      - id: len
        type: u4
        doc: Length of the data field only (excludes type and CRC).
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: body
        size: len
        type:
          switch-on: type
          cases:
            '"IHDR"': ihdr_chunk
            '"PLTE"': plte_chunk
            '"tEXt"': text_chunk
            '"pHYs"': phys_chunk
            '"gAMA"': gama_chunk
            '"sRGB"': srgb_chunk
            '"tIME"': time_chunk
            '"cHRM"': chrm_chunk
            '"acTL"': actl_chunk
        doc: Chunk data. Unknown types, IDAT (zlib stream, raw DEFLATE after CgBI), IEND and others stay raw bytes.
      - id: crc
        type: u4
        doc: CRC-32 (ISO 3309) over the type and data bytes.
    instances:
      is_critical:
        value: type.substring(0, 1) < "a"
        doc: Upper-case first letter (bit 5 clear) means critical.
      is_public:
        value: type.substring(1, 2) < "a"
        doc: Upper-case second letter means a registered public type.
      is_safe_to_copy:
        value: type.substring(3, 4) >= "a"
        doc: Lower-case fourth letter means editors may copy the chunk unchanged.
  ihdr_chunk:
    seq:
      - id: width
        type: u4
        doc: Width in pixels.
      - id: height
        type: u4
        doc: Height in pixels.
      - id: bit_depth
        type: u1
        doc: Bits per channel or per palette index (1, 2, 4, 8 or 16).
      - id: color_type
        type: u1
        enum: color_type
        doc: Bit 0 palette, bit 1 colour, bit 2 alpha channel.
      - id: compression_method
        type: u1
        doc: Always 0 (deflate).
      - id: filter_method
        type: u1
        doc: Always 0 (adaptive, 5 filters per row).
      - id: interlace_method
        type: u1
        enum: interlace_method
  plte_chunk:
    seq:
      - id: entries
        type: rgb
        repeat: eos
  rgb:
    seq:
      - id: r
        type: u1
      - id: g
        type: u1
      - id: b
        type: u1
  text_chunk:
    doc: Keyword, 0x00 separator, Latin-1 text.
    seq:
      - id: keyword
        type: strz
        encoding: ISO-8859-1
        eos-error: false
      - id: text
        type: str
        size-eos: true
        encoding: ISO-8859-1
  phys_chunk:
    seq:
      - id: pixels_per_unit_x
        type: u4
      - id: pixels_per_unit_y
        type: u4
      - id: unit
        type: u1
        enum: phys_unit
  gama_chunk:
    seq:
      - id: gamma_int
        type: u4
        doc: Gamma times 100000.
  srgb_chunk:
    seq:
      - id: render_intent
        type: u1
        enum: srgb_intent
  time_chunk:
    doc: Last modification time (UTC).
    seq:
      - id: year
        type: u2
      - id: month
        type: u1
      - id: day
        type: u1
      - id: hour
        type: u1
      - id: minute
        type: u1
      - id: second
        type: u1
  chrm_chunk:
    doc: Chromaticities, each value times 100000.
    seq:
      - id: white_x
        type: u4
      - id: white_y
        type: u4
      - id: red_x
        type: u4
      - id: red_y
        type: u4
      - id: green_x
        type: u4
      - id: green_y
        type: u4
      - id: blue_x
        type: u4
      - id: blue_y
        type: u4
  actl_chunk:
    doc: APNG animation control.
    seq:
      - id: num_frames
        type: u4
      - id: num_plays
        type: u4
        doc: 0 means loop forever.
enums:
  color_type:
    0: greyscale
    2: truecolor
    3: indexed
    4: greyscale_alpha
    6: truecolor_alpha
  interlace_method:
    0: none
    1: adam7
  phys_unit:
    0: unknown
    1: meter
  srgb_intent:
    0: perceptual
    1: relative_colorimetric
    2: saturation
    3: absolute_colorimetric
