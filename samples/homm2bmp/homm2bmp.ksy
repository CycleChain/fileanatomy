meta:
  id: homm2bmp
  title: Heroes of Might and Magic II BMP image
  file-extension: bmp
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  Raw image stored inside the HEROES2.AGG archive of Heroes of Might and Magic II
  (not a Windows bitmap), used for the black-and-white cursor images. A 6-byte header
  (magic bytes 21 00, width, height) is followed by width × height bytes, one per pixel,
  row by row from the top. fheroes2 reads the first magic byte as the palette index for
  pixels of value 2, draws 1 as white and every other value as transparent; the palette
  (KB.PAL) lives in a separate entry. Community-documented.
doc-ref: https://github.com/ihhub/fheroes2
seq:
  - id: magic
    contents: [0x21, 0x00]
  - id: width
    type: u2
  - id: height
    type: u2
  - id: rows
    size: width
    repeat: expr
    repeat-expr: height
    doc: One byte per pixel, left to right; 1 white, 2 black, other values transparent
