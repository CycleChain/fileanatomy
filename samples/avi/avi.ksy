meta:
  id: avi
  title: Audio Video Interleave (AVI)
  file-extension: avi
  xref:
    mime: video/x-msvideo
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A RIFF form of type "AVI ": a LIST hdrl with the main header (avih) and one LIST strl per
  stream (strh, strf), a LIST movi with the interleaved audio and video chunks, and an optional
  idx1 index. Chunks are padded to an even size.
doc-ref: https://learn.microsoft.com/en-us/windows/win32/directshow/avi-riff-file-reference
seq:
  - id: magic
    contents: RIFF
  - id: file_size
    type: u4
  - id: form_type
    contents: 'AVI '
  - id: chunks
    type: chunk
    repeat: eos
types:
  chunk:
    seq:
      - id: id
        type: str
        size: 4
        encoding: ASCII
      - id: len
        type: u4
      - id: body
        size: len
        type:
          switch-on: id
          cases:
            '"LIST"': list
            '"avih"': avih
            '"strh"': strh
      - id: pad
        size: len % 2
  list:
    seq:
      - id: list_type
        type: str
        size: 4
        encoding: ASCII
      - id: chunks
        type: chunk
        repeat: eos
  avih:
    seq:
      - id: micro_sec_per_frame
        type: u4
      - id: max_bytes_per_sec
        type: u4
      - id: padding_granularity
        type: u4
      - id: flags
        type: u4
      - id: total_frames
        type: u4
      - id: initial_frames
        type: u4
      - id: streams
        type: u4
      - id: suggested_buffer_size
        type: u4
      - id: width
        type: u4
      - id: height
        type: u4
      - id: reserved
        size: 16
  strh:
    seq:
      - id: fcc_type
        type: str
        size: 4
        encoding: ASCII
      - id: fcc_handler
        size: 4
      - id: flags
        type: u4
      - id: priority
        type: u2
      - id: language
        type: u2
      - id: initial_frames
        type: u4
      - id: scale
        type: u4
      - id: rate
        type: u4
      - id: start
        type: u4
      - id: length
        type: u4
      - id: suggested_buffer_size
        type: u4
      - id: quality
        type: u4
      - id: sample_size
        type: u4
      - id: frame
        type: s2
        repeat: expr
        repeat-expr: 4
