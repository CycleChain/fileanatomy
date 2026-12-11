meta:
  id: blend
  title: Blender file (.blend, 17-byte header of Blender 4.1+)
  file-extension: blend
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A .blend file is a header and a list of file blocks. Since Blender 4.1 the header is
  "BLENDER17-01v" and a 4-digit version, and every block header is 32 bytes: a 4-byte code,
  the SDNA struct index, the block's old memory address, a 64-bit length and a 64-bit count.
  The DNA1 block describes every struct; ENDB ends the file. Older files use a 12-byte header
  and 20- or 24-byte block headers.
doc-ref: https://developer.blender.org/docs/features/core/blend_file/
seq:
  - id: magic
    contents: BLENDER
  - id: header_size
    contents: "17"
  - id: separator
    contents: "-"
  - id: file_format_version
    type: str
    size: 2
    encoding: ASCII
  - id: endianness
    contents: v
  - id: blender_version
    type: str
    size: 4
    encoding: ASCII
  - id: blocks
    type: block
    repeat: until
    repeat-until: _.code == "ENDB"
types:
  block:
    seq:
      - id: code
        type: strz
        size: 4
        encoding: ASCII
      - id: sdna_index
        type: u4
      - id: old_address
        type: u8
      - id: length
        type: u8
      - id: count
        type: u8
      - id: data
        size: length
