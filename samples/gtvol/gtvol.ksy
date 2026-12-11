meta:
  id: gtvol
  title: Gran Turismo GTFS volume (.vol)
  file-extension: vol
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  Gran Turismo 2 (PlayStation) volume: "GTFS" and four zero bytes, the offset and entry counts, a zero
  reserved word, then a table of 32-bit offsets. Bits 11-31 of an offset are a 2048-byte block
  address; the low 11 bits are the padding after that block's data. Offset 1 is the directory:
  32-byte entries with a Unix-time timestamp, an offset index, flags (bit 0 directory, bit 7 last entry)
  and a 25-byte name. Community-documented layout; field meanings beyond these are unknown.
doc-ref: https://www.wikidata.org/wiki/Q32096599
seq:
  - id: magic
    contents: [0x47, 0x54, 0x46, 0x53, 0, 0, 0, 0]
  - id: num_offsets
    type: u2
  - id: num_entries
    type: u2
  - id: reserved
    type: u4
  - id: offsets
    type: u4
    repeat: expr
    repeat-expr: num_offsets
instances:
  directory:
    pos: offsets[1] & 0xfffff800
    type: entry
    repeat: expr
    repeat-expr: num_entries
types:
  entry:
    seq:
      - id: timestamp
        type: u4
      - id: offset_index
        type: u2
      - id: flags
        type: u1
      - id: name
        type: strz
        size: 25
        encoding: ASCII
    instances:
      is_dir:
        value: (flags & 1) != 0
      is_last:
        value: (flags & 0x80) != 0
      start:
        value: _root.offsets[offset_index] & 0xfffff800
      size:
        value: (_root.offsets[offset_index + 1] & 0xfffff800) - _root.offsets[offset_index]
      body:
        pos: start
        size: size
        if: not is_dir
