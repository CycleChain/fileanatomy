meta:
  id: flv
  title: Flash Video (FLV)
  file-extension: flv
  xref:
    mime: video/x-flv
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A 9-byte header, then tags. Each tag is followed by its own size, and a zero stands
  before the first one. Tag bodies start with a codec byte for audio (8) and video (9),
  and hold AMF0 values for script data (18).
doc-ref: https://veovera.org/docs/legacy/video-file-format-v10-1-spec.pdf
seq:
  - id: magic
    contents: FLV
  - id: version
    type: u1
  - id: flags
    type: u1
    doc: Bit 2 for audio tags, bit 0 for video tags.
  - id: len_header
    type: u4
  - id: header_extension
    size: len_header - 9
  - id: previous_tag_size_0
    type: u4
  - id: tags
    type: tag
    repeat: eos
types:
  tag:
    seq:
      - id: type_byte
        type: u1
      - id: len_data
        type: b24
      - id: timestamp_low
        type: b24
      - id: timestamp_high
        type: u1
      - id: stream_id
        type: b24
      - id: data
        size: len_data
      - id: previous_tag_size
        type: u4
    instances:
      tag_type:
        value: type_byte & 31
      is_filtered:
        value: (type_byte & 32) != 0
      timestamp:
        value: (timestamp_high << 24) | timestamp_low
        doc: Milliseconds.
