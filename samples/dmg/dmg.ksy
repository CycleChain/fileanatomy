meta:
  id: dmg
  title: Apple disk image (UDIF .dmg)
  file-extension: dmg
  xref:
    mime: application/x-apple-diskimage
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A compressed .dmg (UDIF) is a data fork of compressed chunks, an XML property list whose
  blkx entries hold base64 "mish" chunk tables, and the 512-byte "koly" trailer at the end of
  the file that gives the offsets and lengths of both.
doc-ref: https://newosxbook.com/DMG.html
seq:
  - id: data_fork
    size: koly.data_fork_length
instances:
  koly:
    pos: _io.size - 512
    type: koly
  xml:
    pos: koly.xml_offset
    size: koly.xml_length
    type: str
    encoding: UTF-8
types:
  checksum:
    seq:
      - id: type
        type: u4
      - id: bits
        type: u4
      - id: data
        size: 128
  koly:
    seq:
      - id: magic
        contents: koly
      - id: version
        type: u4
      - id: header_size
        type: u4
      - id: flags
        type: u4
      - id: running_data_fork_offset
        type: u8
      - id: data_fork_offset
        type: u8
      - id: data_fork_length
        type: u8
      - id: rsrc_fork_offset
        type: u8
      - id: rsrc_fork_length
        type: u8
      - id: segment_number
        type: u4
      - id: segment_count
        type: u4
      - id: segment_id
        size: 16
      - id: data_checksum
        type: checksum
      - id: xml_offset
        type: u8
      - id: xml_length
        type: u8
      - id: reserved1
        size: 120
      - id: master_checksum
        type: checksum
      - id: image_variant
        type: u4
      - id: sector_count
        type: u8
      - id: reserved2
        size: 12
