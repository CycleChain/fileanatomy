meta:
  id: swf
  title: Shockwave Flash movie (SWF), uncompressed
  file-extension: swf
  xref:
    mime: application/vnd.adobe.flash.movie
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An uncompressed movie (FWS): an 8-byte header, the stage size as a bit-packed RECT,
  the frame rate, the frame count and tags up to the End tag. CWS and ZWS files hold
  the same bytes from offset 8 on, packed with zlib or LZMA.
doc-ref: https://open-flash.github.io/mirrors/swf-spec-19.pdf
seq:
  - id: magic
    contents: FWS
  - id: version
    type: u1
  - id: len_file
    type: u4
  - id: frame_size
    type: rect
  - id: frame_rate_raw
    type: u2
    doc: Fixed-point 8.8 frames per second.
  - id: frame_count
    type: u2
  - id: tags
    type: tag
    repeat: until
    repeat-until: _.code == 0 or _io.eof
types:
  rect:
    seq:
      - id: first
        type: u1
        doc: The high 5 bits give the width of the four numbers.
      - id: rest
        size: (4 * num_bits + 5 + 7) / 8 - 1
    instances:
      num_bits:
        value: first >> 3
  tag:
    seq:
      - id: code_and_length
        type: u2
      - id: len_long
        type: u4
        if: (code_and_length & 63) == 63
      - id: body
        size: len_body
    instances:
      code:
        value: code_and_length >> 6
      len_body:
        value: '(code_and_length & 63) == 63 ? len_long : (code_and_length & 63)'
