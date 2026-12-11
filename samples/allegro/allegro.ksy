meta:
  id: allegro
  title: Allegro 4 datafile
  file-extension: dat
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  An Allegro 4 datafile: the packfile magic "slh." (stored) or "slh!" (the rest is one LZSS
  stream), then "ALL.", a big-endian object count and the objects. Each object is a list of
  "prop" chunks followed by a 4-character type, the compressed and uncompressed sizes and the
  data. FILE objects hold a nested object list (count and objects, no "ALL."); BMP objects start with depth, width, height.
doc-ref: https://liballeg.org/stabledocs/en/grabber.html
seq:
  - id: pack_magic
    type: str
    size: 4
    encoding: ASCII
  - id: datafile
    type: datafile
    if: pack_magic == "slh."
  - id: packed
    size-eos: true
    if: pack_magic == "slh!"
types:
  datafile:
    seq:
      - id: magic
        contents: 'ALL.'
      - id: list
        type: object_list
  object_list:
    seq:
      - id: num_objects
        type: u4
      - id: objects
        type: object
        repeat: expr
        repeat-expr: num_objects
  object:
    seq:
      - id: chunks
        type: chunk
        repeat: until
        repeat-until: _.tag != "prop"
  chunk:
    seq:
      - id: tag
        type: str
        size: 4
        encoding: ASCII
      - id: prop
        type: property
        if: tag == "prop"
      - id: body
        type: object_body(tag)
        if: tag != "prop"
  property:
    seq:
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: len
        type: u4
      - id: value
        type: str
        size: len
        encoding: UTF-8
  object_body:
    params:
      - id: type
        type: str
    seq:
      - id: compressed_size
        type: u4
      - id: uncompressed_size
        type: s4
        doc: Negative when this object alone is LZSS-compressed.
      - id: data
        size: compressed_size
        type:
          switch-on: 'uncompressed_size < 0 ? "" : type'
          cases:
            '"FILE"': object_list
            '"BMP "': bitmap
  bitmap:
    seq:
      - id: bits
        type: s2
        doc: 8, 15, 16, 24 or 32; -32 is 32-bit with alpha.
      - id: width
        type: u2
      - id: height
        type: u2
      - id: pixels
        size-eos: true
