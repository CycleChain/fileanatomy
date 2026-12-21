meta:
  id: aac
  title: AAC audio in ADTS frames
  file-extension: [aac, adts]
  xref:
    mime: audio/aac
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
  bit-endian: be
doc: |
  A raw AAC stream as a sequence of ADTS frames. Each frame has a 7-byte header (9 bytes with
  a CRC, plus 2 per block after the first) holding the 0xFFF sync word, the profile, sample rate index, channel configuration and
  the frame length, followed by the encoded audio. This spec reads files without an ID3v2 tag.
doc-ref: https://wiki.multimedia.cx/index.php/ADTS
seq:
  - id: frames
    type: frame
    repeat: eos
types:
  frame:
    seq:
      - id: sync
        type: b12
        valid: 0xfff
      - id: mpeg2
        type: b1
      - id: layer
        type: b2
      - id: protection_absent
        type: b1
      - id: profile
        type: b2
      - id: sample_rate_index
        type: b4
      - id: private_bit
        type: b1
      - id: channel_config
        type: b3
      - id: original
        type: b1
      - id: home
        type: b1
      - id: copyright_id_bit
        type: b1
      - id: copyright_id_start
        type: b1
      - id: frame_length
        type: b13
      - id: buffer_fullness
        type: b11
      - id: raw_blocks_minus_1
        type: b2
      - id: raw_data_block_positions
        type: u2
        repeat: expr
        repeat-expr: raw_blocks_minus_1
        if: not protection_absent
      - id: crc
        type: u2
        if: not protection_absent
      - id: data
        size: 'frame_length - (protection_absent ? 7 : 9 + 2 * raw_blocks_minus_1)'
