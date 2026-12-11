meta:
  id: icc
  title: ICC colour profile (version 2 and 4)
  file-extension: [icc, icm]
  xref:
    mime: application/vnd.iccprofile
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A 128-byte header with "acsp" at offset 36, a tag count and a table of 12-byte entries
  (signature, offset, size), then the tag data elements. Each element starts with a 4-byte
  type signature and 4 reserved bytes. Several entries may point at the same element.
doc-ref: https://www.color.org/specification/ICC.1-2022-05.pdf
seq:
  - id: header
    type: header
  - id: tag_count
    type: u4
  - id: tags
    type: tag_entry
    repeat: expr
    repeat-expr: tag_count
types:
  header:
    seq:
      - id: size
        type: u4
      - id: cmm
        type: str
        size: 4
        encoding: ASCII
      - id: version_major
        type: u1
      - id: version_minor_bugfix
        type: u1
      - id: version_reserved
        size: 2
      - id: device_class
        type: str
        size: 4
        encoding: ASCII
      - id: colour_space
        type: str
        size: 4
        encoding: ASCII
      - id: pcs
        type: str
        size: 4
        encoding: ASCII
      - id: date
        type: u2
        repeat: expr
        repeat-expr: 6
      - id: magic
        contents: acsp
      - id: platform
        size: 4
      - id: flags
        type: u4
      - id: manufacturer
        size: 4
      - id: model
        size: 4
      - id: attributes
        type: u8
      - id: rendering_intent
        type: u4
      - id: illuminant
        type: xyz
      - id: creator
        size: 4
      - id: profile_id
        size: 16
      - id: reserved
        size: 28
  xyz:
    seq:
      - id: x
        type: s4
      - id: y
        type: s4
      - id: z
        type: s4
  tag_entry:
    seq:
      - id: signature
        type: str
        size: 4
        encoding: ASCII
      - id: offset
        type: u4
      - id: size
        type: u4
    instances:
      data:
        pos: offset
        size: size
        type: tag_data
  tag_data:
    seq:
      - id: type_signature
        type: str
        size: 4
        encoding: ASCII
      - id: reserved
        type: u4
      - id: body
        size-eos: true
