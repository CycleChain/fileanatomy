meta:
  id: ftldat
  title: FTL Faster Than Light resource archive (.dat, 1.x layout)
  file-extension: dat
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  The resource archive of FTL: Faster Than Light before version 1.6.1 (data.dat and resource.dat).
  No magic: a u4 slot count, that many u4 offsets (0 marks an empty slot), and at each used
  offset an entry of data size, path length, the path with forward slashes and the raw file data.
doc-ref: https://github.com/Vhati/Slipstream-Mod-Manager
seq:
  - id: num_slots
    type: u4
  - id: slots
    type: slot
    repeat: expr
    repeat-expr: num_slots
types:
  slot:
    seq:
      - id: ofs_entry
        type: u4
    instances:
      entry:
        io: _root._io
        pos: ofs_entry
        type: entry
        if: ofs_entry != 0
  entry:
    seq:
      - id: len_data
        type: u4
      - id: len_path
        type: u4
      - id: path
        type: str
        size: len_path
        encoding: ASCII
      - id: data
        size: len_data
