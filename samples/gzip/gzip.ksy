meta:
  id: gzip
  title: gzip compressed file (single member)
  file-extension:
    - gz
    - tgz
  xref:
    mime: application/gzip
    rfc: 1952
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  A gzip file is one or more members; each member is a header, a DEFLATE
  stream (RFC 1951) and an 8-byte trailer. Without inflating, the end of the
  DEFLATE stream is unknown, so this spec maps one member and takes the last
  8 bytes of the file as its trailer.
doc-ref: https://www.rfc-editor.org/rfc/rfc1952
seq:
  - id: magic
    contents: [0x1f, 0x8b]
    doc: ID1 ID2.
  - id: compression_method
    type: u1
    enum: compression_methods
    doc: CM. 8 is DEFLATE; 0-7 are reserved.
  - id: flags
    type: flags
  - id: mtime
    type: u4
    doc: Unix time of the original file; 0 means no time stamp.
  - id: extra_flags
    type: u1
    enum: extra_flags_values
    doc: XFL. Compressor hint for DEFLATE.
  - id: os
    type: u1
    enum: oses
    doc: File system on which compression took place.
  - id: extra
    type: extra_field
    if: flags.has_extra
  - id: name
    type: strz
    encoding: ISO-8859-1
    if: flags.has_name
    doc: Original file name, without directory.
  - id: comment
    type: strz
    encoding: ISO-8859-1
    if: flags.has_comment
  - id: header_crc16
    type: u2
    if: flags.has_header_crc
    doc: Low 16 bits of the CRC-32 of all header bytes before it.
  - id: deflate_data
    size: _io.size - _io.pos - 8
    doc: DEFLATE blocks (RFC 1951).
  - id: trailer
    type: trailer
instances:
  first_block_byte:
    pos: _io.size - deflate_data.size - 8
    type: u1
    if: deflate_data.size > 0
    doc: First byte of the DEFLATE stream.
  first_block_final:
    value: (first_block_byte & 1) == 1
    if: deflate_data.size > 0
    doc: BFINAL of the first block.
  first_block_type:
    value: (first_block_byte >> 1) & 3
    enum: block_types
    if: deflate_data.size > 0
    doc: BTYPE of the first block.
types:
  flags:
    doc: FLG. Bits are listed from bit 7 down to bit 0.
    seq:
      - id: reserved
        type: b3
        doc: Bits 5-7, must be zero.
      - id: has_comment
        type: b1
        doc: FCOMMENT.
      - id: has_name
        type: b1
        doc: FNAME.
      - id: has_extra
        type: b1
        doc: FEXTRA.
      - id: has_header_crc
        type: b1
        doc: FHCRC.
      - id: is_text
        type: b1
        doc: FTEXT, a hint that the data is text.
  extra_field:
    seq:
      - id: len_subfields
        type: u2
        doc: XLEN.
      - id: subfields
        type: subfields
        size: len_subfields
  subfields:
    seq:
      - id: entries
        type: subfield
        repeat: eos
  subfield:
    seq:
      - id: id
        type: str
        size: 2
        encoding: ASCII
        doc: SI1 SI2, e.g. "AP" (Apollo) or "RA" (random access).
      - id: len_data
        type: u2
      - id: data
        size: len_data
  trailer:
    seq:
      - id: crc32
        type: u4
        doc: CRC-32 of the uncompressed data.
      - id: len_uncompressed
        type: u4
        doc: ISIZE, size of the original data modulo 2^32.
enums:
  compression_methods:
    8: deflate
  extra_flags_values:
    0: none
    2: maximum_compression
    4: fastest_compression
  block_types:
    0: stored
    1: fixed_huffman
    2: dynamic_huffman
    3: reserved
  oses:
    0: fat
    1: amiga
    2: vms
    3: unix
    4: vm_cms
    5: atari_tos
    6: hpfs
    7: macintosh
    8: z_system
    9: cp_m
    10: tops_20
    11: ntfs
    12: qdos
    13: acorn_riscos
    255: unknown
