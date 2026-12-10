meta:
  id: sevenzip
  title: 7-Zip archive (7z)
  file-extension: 7z
  xref:
    mime: application/x-7z-compressed
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 7z archive starts with a 32-byte signature header: the signature, the format version, a
  CRC of the next 20 bytes, and the offset, size and CRC of the header at the end of the file.
  The packed streams sit between the two. The header itself is a stream of property IDs and
  7z variable-length numbers; it is described here as raw bytes.
doc-ref: https://py7zr.readthedocs.io/en/latest/archive_format.html
seq:
  - id: signature
    contents: ['7z', 0xbc, 0xaf, 0x27, 0x1c]
  - id: version_major
    type: u1
  - id: version_minor
    type: u1
  - id: start_header_crc
    type: u4
  - id: next_header_offset
    type: u8
  - id: next_header_size
    type: u8
  - id: next_header_crc
    type: u4
  - id: packed_streams
    size: next_header_offset
instances:
  next_header:
    pos: 32 + next_header_offset
    size: next_header_size
    type: header
types:
  header:
    seq:
      - id: property_id
        type: u1
        doc: 0x01 a plain header, 0x17 an encoded (compressed) header
      - id: body
        size-eos: true
