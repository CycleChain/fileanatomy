meta:
  id: iso
  title: ISO 9660 disc image
  file-extension: iso
  xref:
    mime: application/x-iso9660-image
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An ISO 9660 image is a sequence of 2048-byte sectors. Sectors 0 to 15 are the system area;
  volume descriptors start at sector 16 and end with a terminator (type 255). The primary
  descriptor points at the root directory, whose records point at files and subdirectories.
  Numbers are stored both-endian: little-endian, then big-endian. A disc written in several
  sessions has more descriptor sets later on; this spec reads the first.
doc-ref: https://wiki.osdev.org/ISO_9660
seq:
  - id: system_area
    size: 32768
  - id: descriptors
    type: descriptor
    repeat: until
    repeat-until: _.type == 255 or _io.eof
types:
  descriptor:
    seq:
      - id: type
        type: u1
      - id: magic
        contents: CD001
      - id: version
        type: u1
      - id: body
        size: 2041
        type:
          switch-on: type
          cases:
            1: volume
            2: volume
  volume:
    seq:
      - id: flags
        type: u1
      - id: system_id
        type: str
        size: 32
        encoding: ASCII
      - id: volume_id
        type: str
        size: 32
        encoding: ASCII
      - id: unused
        size: 8
      - id: volume_space_size
        type: u4
      - id: volume_space_size_be
        type: u4be
      - id: escape_sequences
        size: 32
      - id: set_size
        type: u4
      - id: sequence_number
        type: u4
      - id: block_size
        type: u2
      - id: block_size_be
        type: u2be
      - id: path_table_size
        type: u4
      - id: path_table_size_be
        type: u4be
      - id: l_path_table
        type: u4
      - id: opt_l_path_table
        type: u4
      - id: m_path_table
        type: u4be
      - id: opt_m_path_table
        type: u4be
      - id: root
        type: dir_record
        size: 34
    instances:
      root_dir:
        io: _root._io
        pos: root.extent * 2048
        size: root.data_length
        type: directory
  dir_record:
    seq:
      - id: length
        type: u1
      - id: ext_attr_length
        type: u1
      - id: extent
        type: u4
      - id: extent_be
        type: u4be
      - id: data_length
        type: u4
      - id: data_length_be
        type: u4be
      - id: time
        size: 7
      - id: flags
        type: u1
      - id: unit_size
        type: u1
      - id: gap_size
        type: u1
      - id: sequence
        type: u4
      - id: name_length
        type: u1
      - id: name
        size: name_length
      - id: rest
        size-eos: true
  directory:
    seq:
      - id: records
        type: record_slot
        repeat: eos
  record_slot:
    seq:
      - id: length
        type: u1
      - id: body
        size: 'length > 0 ? length - 1 : 0'
