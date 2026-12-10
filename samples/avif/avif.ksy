meta:
  id: avif
  title: AV1 Image File Format (AVIF)
  file-extension: [avif, avifs]
  xref:
    mime: image/avif
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  AVIF is HEIF with AV1 images, stored in ISO base media file format boxes: each box is a 32-bit
  size, a 4-character type and a body. ftyp carries the avif brand, meta (a FullBox) holds hdlr
  "pict", pitm, iloc, iinf and iprp, and mdat holds the AV1 data that iloc points to.
doc-ref: https://aomediacodec.github.io/av1-avif/
seq:
  - id: boxes
    type: box
    repeat: eos
types:
  box:
    seq:
      - id: size
        type: u4
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: body
        size: size - 8
        type:
          switch-on: type
          cases:
            '"ftyp"': ftyp
            '"meta"': full_container
            '"iprp"': container
            '"ipco"': container
            '"ispe"': ispe
  container:
    seq:
      - id: boxes
        type: box
        repeat: eos
  full_container:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: boxes
        type: box
        repeat: eos
  ftyp:
    seq:
      - id: major_brand
        type: str
        size: 4
        encoding: ASCII
      - id: minor_version
        type: u4
      - id: compatible_brands
        type: str
        size: 4
        encoding: ASCII
        repeat: eos
  ispe:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: width
        type: u4
      - id: height
        type: u4
