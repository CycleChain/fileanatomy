meta:
  id: webp
  title: WebP image (RIFF container)
  file-extension:
    - webp
  xref:
    mime: image/webp
    rfc: 9649
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  WebP stores a lossy (VP8) or lossless (VP8L) image inside a little-endian
  RIFF container. The simple format holds one image chunk; the extended format
  starts with VP8X and may add ALPH, ICCP, ANIM/ANMF, EXIF and XMP chunks.
  Every chunk is a FourCC, a 32-bit size and the data, padded to an even size.
  VP8 partitions and VP8L entropy-coded data are kept as raw bytes.
doc-ref:
  - https://developers.google.com/speed/webp/docs/riff_container
  - https://www.rfc-editor.org/rfc/rfc9649
seq:
  - id: magic
    contents: RIFF
  - id: file_size
    type: u4
    doc: Bytes after this field (file size minus 8).
  - id: form_type
    contents: WEBP
  - id: chunks
    type: chunk_list
    size: file_size - 4
    doc: All chunks inside the RIFF form; bytes past the RIFF size are ignored.
types:
  chunk_list:
    seq:
      - id: chunks
        type: chunk
        repeat: eos
  chunk:
    seq:
      - id: fourcc
        type: str
        size: 4
        encoding: ASCII
      - id: len_data
        type: u4
        doc: Size of the data, excluding this header and the pad byte.
      - id: data
        size: len_data
        type:
          switch-on: fourcc
          cases:
            '"VP8X"': vp8x_chunk
            '"VP8 "': vp8_chunk
            '"VP8L"': vp8l_chunk
            '"ALPH"': alph_chunk
            '"ANIM"': anim_chunk
            '"ANMF"': anmf_chunk
            '"XMP "': xmp_chunk
      - id: pad
        size: 1
        if: len_data % 2 == 1 and not _io.eof
        doc: Chunks are padded to an even size.
  vp8x_chunk:
    doc: Extended header with feature flags and canvas size.
    seq:
      - id: reserved1
        type: b2
      - id: has_icc
        type: b1
      - id: has_alpha
        type: b1
      - id: has_exif
        type: b1
      - id: has_xmp
        type: b1
      - id: has_animation
        type: b1
      - id: reserved2
        type: b1
      - id: reserved3
        type: b24le
        doc: Must be 0.
      - id: canvas_width_minus_1
        type: b24le
      - id: canvas_height_minus_1
        type: b24le
    instances:
      canvas_width:
        value: canvas_width_minus_1 + 1
      canvas_height:
        value: canvas_height_minus_1 + 1
  vp8_chunk:
    doc: Lossy image, one VP8 key frame.
    seq:
      - id: frame_tag
        type: b24le
        doc: Bit 0 frame type, bits 1-3 version, bit 4 show frame, bits 5-23 first partition size.
      - id: start_code
        contents: [0x9d, 0x01, 0x2a]
        if: is_key_frame
      - id: width_raw
        type: u2
        if: is_key_frame
      - id: height_raw
        type: u2
        if: is_key_frame
      - id: data
        size-eos: true
        doc: Boolean-coded partitions (modes, DCT coefficients).
    instances:
      is_key_frame:
        value: (frame_tag & 1) == 0
      version:
        value: (frame_tag >> 1) & 7
      show_frame:
        value: (frame_tag >> 4) & 1
      first_partition_size:
        value: frame_tag >> 5
      width:
        value: width_raw & 0x3fff
        if: is_key_frame
      horizontal_scale:
        value: width_raw >> 14
        if: is_key_frame
      height:
        value: height_raw & 0x3fff
        if: is_key_frame
      vertical_scale:
        value: height_raw >> 14
        if: is_key_frame
  vp8l_chunk:
    doc: Lossless image (WebP lossless bitstream).
    seq:
      - id: signature
        contents: [0x2f]
      - id: image_info
        type: u4
        doc: 14 bits width-1, 14 bits height-1, 1 bit alpha used, 3 bits version.
      - id: data
        size-eos: true
        doc: Entropy-coded transforms, colour cache and pixels.
    instances:
      width:
        value: (image_info & 0x3fff) + 1
      height:
        value: ((image_info >> 14) & 0x3fff) + 1
      alpha_is_used:
        value: (image_info >> 28) & 1
      version:
        value: image_info >> 29
  alph_chunk:
    doc: Alpha channel for a lossy image.
    seq:
      - id: reserved
        type: b2
      - id: preprocessing
        type: b2
      - id: filtering
        type: b2
        enum: alpha_filter
      - id: compression
        type: b2
        enum: alpha_compression
      - id: data
        size-eos: true
  anim_chunk:
    doc: Animation parameters.
    seq:
      - id: background_color
        type: u4
        doc: Byte order blue, green, red, alpha.
      - id: loop_count
        type: u2
        doc: 0 means infinite.
  anmf_chunk:
    doc: One animation frame with its own image chunks.
    seq:
      - id: frame_x_div_2
        type: b24le
      - id: frame_y_div_2
        type: b24le
      - id: frame_width_minus_1
        type: b24le
      - id: frame_height_minus_1
        type: b24le
      - id: duration
        type: b24le
        doc: Milliseconds.
      - id: reserved
        type: b6
      - id: no_blend
        type: b1
        doc: 1 = do not blend, 0 = alpha blend.
      - id: dispose_to_background
        type: b1
      - id: frame_data
        type: chunk_list
        size-eos: true
        doc: Nested ALPH/VP8/VP8L and unknown chunks.
    instances:
      frame_x:
        value: frame_x_div_2 * 2
      frame_y:
        value: frame_y_div_2 * 2
      frame_width:
        value: frame_width_minus_1 + 1
      frame_height:
        value: frame_height_minus_1 + 1
  xmp_chunk:
    doc: XMP metadata (XML).
    seq:
      - id: xml
        type: str
        size-eos: true
        encoding: UTF-8
enums:
  alpha_compression:
    0: none
    1: lossless
  alpha_filter:
    0: none
    1: horizontal
    2: vertical
    3: gradient
