meta:
  id: udf
  title: UDF disc image
  file-extension:
    - udf
    - iso
    - img
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A Universal Disk Format volume: ECMA-167 with the rules of OSTA UDF. The volume recognition
  sequence is at byte 32768; the anchor in sector 256 leads to the volume descriptor sequence, which
  gives the partition and the logical volume. This spec tries sectors of 2048, 512 and 4096 bytes and
  follows a volume whose file set is in a physical partition down to the root directory. It does not
  translate the block numbers of virtual, sparable and metadata partitions.
doc-ref: https://ecma-international.org/publications-and-standards/standards/ecma-167/
seq:
  - id: system_area
    size: 32768
  - id: beginning
    type: vsd
    size: 2048
instances:
  try_2048:
    pos: 256 * 2048
    type: tag
    if: _io.size >= 257 * 2048
  try_512:
    pos: 256 * 512
    type: tag
    if: _io.size >= 257 * 512
  try_4096:
    pos: 256 * 4096
    type: tag
    if: _io.size >= 257 * 4096
  sector_size:
    value: >-
      _io.size >= 257 * 2048 and try_2048.is_anchor ? 2048 :
      _io.size >= 257 * 512 and try_512.is_anchor ? 512 :
      _io.size >= 257 * 4096 and try_4096.is_anchor ? 4096 : 0
  recognition:
    pos: 32768
    size: 'sector_size > 2048 ? sector_size : 2048'
    type: vsd
    repeat: expr
    repeat-expr: 3
  anchor:
    pos: 256 * sector_size
    type: anchor
    if: sector_size != 0
  main_sequence:
    pos: anchor.main.location * sector_size
    size: anchor.main.length
    type: sequence
    if: sector_size != 0
  reserve_sequence:
    pos: anchor.reserve.location * sector_size
    size: anchor.reserve.length
    type: sequence
    if: sector_size != 0 and (anchor.reserve.location * sector_size + anchor.reserve.length) <= _io.size
types:
  vsd:
    seq:
      - id: type
        type: u1
      - id: identifier
        type: str
        size: 5
        encoding: ASCII
      - id: version
        type: u1
      - id: data
        size: 2041
  tag:
    seq:
      - id: identifier
        type: u2
        enum: tag_id
      - id: version
        type: u2
      - id: checksum
        type: u1
      - id: reserved
        type: u1
      - id: serial
        type: u2
      - id: crc
        type: u2
      - id: crc_length
        type: u2
      - id: location
        type: u4
    instances:
      is_anchor:
        value: identifier == tag_id::anchor and location == 256
  extent:
    seq:
      - id: length
        type: u4
      - id: location
        type: u4
  short_ad:
    seq:
      - id: type_and_length
        type: u4
      - id: block
        type: u4
    instances:
      length:
        value: type_and_length & 0x3fffffff
      type:
        value: type_and_length >> 30
  long_ad:
    seq:
      - id: type_and_length
        type: u4
      - id: block
        type: u4
      - id: partition
        type: u2
      - id: implementation_use
        size: 6
    instances:
      length:
        value: type_and_length & 0x3fffffff
      type:
        value: type_and_length >> 30
  regid:
    seq:
      - id: flags
        type: u1
      - id: identifier
        type: strz
        size: 23
        encoding: ASCII
      - id: suffix
        size: 8
  charspec:
    seq:
      - id: type
        type: u1
      - id: info
        type: strz
        size: 63
        encoding: ASCII
  timestamp:
    seq:
      - id: type_and_zone
        type: u2
      - id: year
        type: s2
      - id: month
        type: u1
      - id: day
        type: u1
      - id: hour
        type: u1
      - id: minute
        type: u1
      - id: second
        type: u1
      - id: fraction
        size: 3
  anchor:
    seq:
      - id: tag
        type: tag
      - id: main
        type: extent
      - id: reserve
        type: extent
  sequence:
    seq:
      - id: descriptors
        type: descriptor
        size: _root.sector_size
        repeat: until
        repeat-until: _.tag.identifier == tag_id::terminating or _.tag.identifier == tag_id::none or _io.eof
  descriptor:
    seq:
      - id: tag
        type: tag
      - id: body
        size-eos: true
        type:
          switch-on: tag.identifier
          cases:
            'tag_id::primary': primary
            'tag_id::implementation_use': implementation_use
            'tag_id::partition': partition
            'tag_id::logical_volume': logical_volume
            'tag_id::unallocated_space': unallocated_space
            'tag_id::integrity': integrity
  primary:
    seq:
      - id: sequence_number
        type: u4
      - id: number
        type: u4
      - id: volume_id
        size: 32
      - id: volume_sequence_number
        type: u2
      - id: max_volume_sequence_number
        type: u2
      - id: interchange_level
        type: u2
      - id: max_interchange_level
        type: u2
      - id: charset_list
        type: u4
      - id: max_charset_list
        type: u4
      - id: volume_set_id
        size: 128
      - id: descriptor_charset
        type: charspec
      - id: explanatory_charset
        type: charspec
      - id: abstract
        type: extent
      - id: copyright
        type: extent
      - id: application
        type: regid
      - id: recorded
        type: timestamp
      - id: implementation
        type: regid
  implementation_use:
    seq:
      - id: sequence_number
        type: u4
      - id: implementation
        type: regid
      - id: data
        size: 460
  partition:
    seq:
      - id: sequence_number
        type: u4
      - id: flags
        type: u2
      - id: number
        type: u2
      - id: contents
        type: regid
      - id: unallocated_table
        type: short_ad
      - id: unallocated_bitmap
        type: short_ad
      - id: integrity_table
        type: short_ad
      - id: freed_table
        type: short_ad
      - id: freed_bitmap
        type: short_ad
      - id: reserved
        size: 88
      - id: access_type
        type: u4
      - id: start
        type: u4
      - id: length
        type: u4
      - id: implementation
        type: regid
  logical_volume:
    seq:
      - id: sequence_number
        type: u4
      - id: charset
        type: charspec
      - id: volume_id
        size: 128
      - id: block_size
        type: u4
      - id: domain
        type: regid
      - id: file_set
        type: long_ad
      - id: map_table_length
        type: u4
      - id: num_maps
        type: u4
      - id: implementation
        type: regid
      - id: implementation_use
        size: 128
      - id: integrity_sequence
        type: extent
      - id: maps
        type: partition_map
        repeat: expr
        repeat-expr: num_maps
    instances:
      integrity:
        io: _root._io
        pos: integrity_sequence.location * _root.sector_size
        size: integrity_sequence.length
        type: sequence
        if: integrity_sequence.length > 0
      plain:
        doc: The file set is in a physical partition, whose block numbers need no table.
        value: file_set.partition < num_maps and maps[file_set.partition].type == 1
      file_systems:
        doc: One for each descriptor of the main sequence; only the one of the partition has a body.
        type: file_system(_index)
        repeat: expr
        repeat-expr: _root.main_sequence.descriptors.size
        if: plain
  file_system:
    params:
      - id: index
        type: s4
    instances:
      volume:
        value: _parent
      is_partition:
        value: _root.main_sequence.descriptors[index].tag.identifier == tag_id::partition
      partition:
        value: _root.main_sequence.descriptors[index].body.as<partition>
        if: is_partition
      base:
        value: partition.start * _root.sector_size
        if: is_partition
      bitmap:
        io: _root._io
        pos: base + partition.unallocated_bitmap.block * volume.block_size
        size: partition.unallocated_bitmap.length
        type: space_bitmap
        if: is_partition and partition.unallocated_bitmap.length > 0
      file_set:
        io: _root._io
        pos: base + volume.file_set.block * volume.block_size
        type: file_set
        if: is_partition
      root:
        io: _root._io
        pos: base + file_set.root.block * volume.block_size
        size: volume.block_size
        type: file_entry(base, volume.block_size)
        if: is_partition
  partition_map:
    seq:
      - id: type
        type: u1
      - id: length
        type: u1
      - id: body
        size: length - 2
  unallocated_space:
    seq:
      - id: sequence_number
        type: u4
      - id: num_extents
        type: u4
      - id: extents
        type: extent
        repeat: expr
        repeat-expr: num_extents
  integrity:
    seq:
      - id: recorded
        type: timestamp
      - id: type
        type: u4
        enum: integrity_type
      - id: next
        type: extent
      - id: next_unique_id
        type: u8
      - id: reserved
        size: 24
      - id: num_partitions
        type: u4
      - id: len_implementation_use
        type: u4
      - id: free_blocks
        type: u4
        repeat: expr
        repeat-expr: num_partitions
      - id: partition_blocks
        type: u4
        repeat: expr
        repeat-expr: num_partitions
      - id: implementation_use
        size: len_implementation_use
  space_bitmap:
    seq:
      - id: tag
        type: tag
      - id: num_bits
        type: u4
      - id: num_bytes
        type: u4
      - id: bitmap
        size: num_bytes
        doc: One bit for each block, the lowest bit first; 1 means free.
  file_set:
    seq:
      - id: tag
        type: tag
      - id: recorded
        type: timestamp
      - id: interchange_level
        type: u2
      - id: max_interchange_level
        type: u2
      - id: charset_list
        type: u4
      - id: max_charset_list
        type: u4
      - id: number
        type: u4
      - id: descriptor_number
        type: u4
      - id: volume_charset
        type: charspec
      - id: volume_id
        size: 128
      - id: charset
        type: charspec
      - id: file_set_id
        size: 32
      - id: copyright_file
        size: 32
      - id: abstract_file
        size: 32
      - id: root
        type: long_ad
      - id: domain
        type: regid
      - id: next
        type: long_ad
      - id: system_streams
        type: long_ad
  file_entry:
    params:
      - id: base
        type: s8
      - id: block_size
        type: u4
    seq:
      - id: tag
        type: tag
      - id: prior_entries
        type: u4
      - id: strategy
        type: u2
      - id: strategy_parameter
        type: u2
      - id: max_entries
        type: u2
      - id: reserved
        type: u1
      - id: file_type
        type: u1
      - id: parent
        size: 6
      - id: flags
        type: u2
      - id: uid
        type: u4
      - id: gid
        type: u4
      - id: permissions
        type: u4
      - id: links
        type: u2
      - id: record_format
        type: u1
      - id: record_display
        type: u1
      - id: record_length
        type: u4
      - id: information_length
        type: u8
      - id: object_size
        type: u8
        if: extended
      - id: blocks_recorded
        type: u8
      - id: accessed
        type: timestamp
      - id: modified
        type: timestamp
      - id: created
        type: timestamp
        if: extended
      - id: attributes_changed
        type: timestamp
      - id: checkpoint
        type: u4
      - id: reserved2
        type: u4
        if: extended
      - id: extended_attributes_icb
        type: long_ad
      - id: streams_icb
        type: long_ad
        if: extended
      - id: implementation
        type: regid
      - id: unique_id
        type: u8
      - id: len_extended_attributes
        type: u4
      - id: len_allocation
        type: u4
      - id: extended_attributes
        size: len_extended_attributes
      - id: allocation
        size: len_allocation
        type:
          switch-on: flags & 7
          cases:
            0: short_ads
            1: long_ads
            3: directory
    instances:
      extended:
        value: tag.identifier == tag_id::extended_file_entry
      in_one_extent:
        value: (flags & 7) == 0 and len_allocation == 8
      entries:
        doc: The directory when it lies in one extent outside the entry.
        io: _root._io
        pos: base + allocation.as<short_ads>.items[0].block * block_size
        size: allocation.as<short_ads>.items[0].length
        type: directory
        if: file_type == 4 and in_one_extent
  short_ads:
    seq:
      - id: items
        type: short_ad
        repeat: eos
  long_ads:
    seq:
      - id: items
        type: long_ad
        repeat: eos
  directory:
    seq:
      - id: entries
        type: file_identifier
        repeat: eos
  file_identifier:
    seq:
      - id: tag
        type: tag
      - id: version
        type: u2
      - id: characteristics
        type: u1
        doc: 1 hidden, 2 directory, 4 deleted, 8 parent, 16 metadata
      - id: len_name
        type: u1
      - id: icb
        type: long_ad
      - id: len_implementation_use
        type: u2
      - id: implementation_use
        size: len_implementation_use
      - id: name
        size: len_name
        doc: A byte 8 or 16, the bits of a character, then the characters; 16-bit ones are big-endian.
      - id: padding
        size: (4 - (38 + len_implementation_use + len_name) % 4) % 4
enums:
  tag_id:
    0: none
    1: primary
    2: anchor
    3: pointer
    4: implementation_use
    5: partition
    6: logical_volume
    7: unallocated_space
    8: terminating
    9: integrity
    256: file_set
    257: file_identifier
    258: allocation_extent
    259: indirect_entry
    260: terminal_entry
    261: file_entry
    262: extended_attributes
    263: unallocated_space_entry
    264: space_bitmap
    265: partition_integrity
    266: extended_file_entry
  integrity_type:
    0: open
    1: close
