meta:
  id: tga
  title: Truevision TGA (TARGA) image
  file-extension: [tga, icb, vda, vst]
  xref:
    mime: image/x-tga
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An 18-byte header, an optional image ID and colour map, then pixel data (uncompressed or
  run-length encoded). TGA 2.0 files end with a 26-byte footer whose signature
  "TRUEVISION-XFILE." points back to an optional 495-byte extension area.
doc-ref: https://www.dca.fee.unicamp.br/~martino/disciplinas/ea978/tgaffs.pdf
seq:
  - id: header
    type: header
  - id: image_id
    size: header.id_len
  - id: color_map
    size: header.color_map_len * ((header.color_map_depth + 7) / 8)
    if: header.color_map_type == 1
instances:
  footer:
    pos: _io.size - 26
    type: footer
    if: _io.size >= 18 + 26
  has_footer:
    value: '_io.size >= 18 + 26 and footer.signature == "TRUEVISION-XFILE."'
  extension_area:
    pos: footer.ext_area_ofs
    type: extension_area
    if: has_footer and footer.ext_area_ofs != 0
types:
  header:
    seq:
      - id: id_len
        type: u1
      - id: color_map_type
        type: u1
      - id: image_type
        type: u1
        enum: image_type
      - id: color_map_first
        type: u2
      - id: color_map_len
        type: u2
      - id: color_map_depth
        type: u1
      - id: x_origin
        type: u2
      - id: y_origin
        type: u2
      - id: width
        type: u2
      - id: height
        type: u2
      - id: pixel_depth
        type: u1
      - id: descriptor
        type: u1
    instances:
      alpha_bits:
        value: descriptor & 0x0f
      top_to_bottom:
        value: (descriptor & 0x20) != 0
  footer:
    seq:
      - id: ext_area_ofs
        type: u4
      - id: dev_dir_ofs
        type: u4
      - id: signature
        type: strz
        size: 18
        encoding: ASCII
  extension_area:
    seq:
      - id: size
        type: u2
      - id: author_name
        type: strz
        size: 41
        encoding: ASCII
      - id: author_comments
        size: 324
      - id: timestamp
        type: u2
        repeat: expr
        repeat-expr: 6
      - id: job_name
        type: strz
        size: 41
        encoding: ASCII
      - id: job_time
        type: u2
        repeat: expr
        repeat-expr: 3
      - id: software_id
        type: strz
        size: 41
        encoding: ASCII
      - id: software_version
        size: 3
      - id: key_color
        type: u4
      - id: pixel_aspect
        type: u2
        repeat: expr
        repeat-expr: 2
      - id: gamma
        type: u2
        repeat: expr
        repeat-expr: 2
      - id: color_corr_ofs
        type: u4
      - id: postage_stamp_ofs
        type: u4
        doc: Small copy of the image (width byte, height byte, uncompressed pixels); 0 if none.
      - id: scan_line_ofs
        type: u4
      - id: attributes_type
        type: u1
        doc: 3 = real alpha, 4 = premultiplied alpha; with 0, 1 or 2 there is no usable alpha.
enums:
  image_type:
    0: no_image
    1: color_mapped
    2: true_color
    3: grayscale
    9: rle_color_mapped
    10: rle_true_color
    11: rle_grayscale
