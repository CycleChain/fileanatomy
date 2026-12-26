meta:
  id: pcap
  title: PCAP and pcapng packet captures
  file-extension:
    - pcap
    - pcapng
    - cap
  xref:
    mime: application/vnd.tcpdump.pcap
  license: Apache-2.0
  ks-version: '0.11'
  encoding: UTF-8
  endian: be
doc: |
  Two formats that hold captured network packets. A pcap file has a header of 24 bytes and then packets,
  each behind a header of 16 bytes. A pcapng file is a chain of blocks that state their length at both
  ends. The first bytes tell the format, the byte order and, in pcap, the unit of the times. Here the
  byte order of the first section is used for a whole pcapng file. Packet data is left as bytes.
doc-ref:
  - https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcap/
  - https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcapng/
seq:
  - id: blocks
    type: pcapng
    if: is_pcapng
  - id: capture
    type: classic
    if: not is_pcapng
instances:
  magic:
    pos: 0
    type: u4
  is_pcapng:
    value: magic == 0x0a0d0d0a
  block_order:
    pos: 8
    type: u4
    if: is_pcapng
types:
  classic:
    meta:
      endian:
        switch-on: _root.magic
        cases:
          0xa1b2c3d4: be
          0xa1b23c4d: be
          0xd4c3b2a1: le
          0x4d3cb2a1: le
    seq:
      - id: magic
        type: u4
        valid:
          any-of: [0xa1b2c3d4, 0xa1b23c4d]
        doc: The second value means nanoseconds instead of microseconds.
      - id: version_major
        type: u2
      - id: version_minor
        type: u2
      - id: reserved1
        type: u4
      - id: reserved2
        type: u4
      - id: snap_len
        type: u4
      - id: link_info
        type: u4
        doc: The low 16 bits are the link type; the high bits may describe a frame check sequence.
      - id: packets
        type: packet
        repeat: eos
    instances:
      link_type:
        value: link_info & 0xffff
    types:
      packet:
        seq:
          - id: seconds
            type: u4
          - id: fraction
            type: u4
          - id: len_captured
            type: u4
          - id: len_original
            type: u4
          - id: data
            size: len_captured
  pcapng:
    meta:
      endian:
        switch-on: _root.block_order
        cases:
          0x1a2b3c4d: be
          0x4d3c2b1a: le
    seq:
      - id: blocks
        type: block
        repeat: eos
    types:
      block:
        seq:
          - id: type
            type: u4
          - id: len_block
            type: u4
          - id: body
            size: len_block - 12
            type:
              switch-on: type
              cases:
                0x0a0d0d0a: section_header
                1: interface_description
                3: simple_packet
                5: interface_statistics
                6: enhanced_packet
          - id: len_block_again
            type: u4
      section_header:
        seq:
          - id: byte_order_magic
            type: u4
          - id: version_major
            type: u2
          - id: version_minor
            type: u2
          - id: len_section
            type: s8
          - id: options
            type: option
            repeat: eos
      interface_description:
        seq:
          - id: link_type
            type: u2
          - id: reserved
            type: u2
          - id: snap_len
            type: u4
          - id: options
            type: option
            repeat: eos
      enhanced_packet:
        seq:
          - id: interface_id
            type: u4
          - id: timestamp_high
            type: u4
          - id: timestamp_low
            type: u4
          - id: len_captured
            type: u4
          - id: len_original
            type: u4
          - id: data
            size: len_captured
          - id: padding
            size: '(4 - len_captured % 4) % 4'
          - id: options
            type: option
            repeat: eos
      simple_packet:
        seq:
          - id: len_original
            type: u4
          - id: data
            size-eos: true
      interface_statistics:
        seq:
          - id: interface_id
            type: u4
          - id: timestamp_high
            type: u4
          - id: timestamp_low
            type: u4
          - id: options
            type: option
            repeat: eos
      option:
        seq:
          - id: code
            type: u2
          - id: len_value
            type: u2
          - id: value
            size: len_value
          - id: padding
            size: '(4 - len_value % 4) % 4'
