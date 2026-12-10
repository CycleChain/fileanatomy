meta:
  id: ogg
  title: Ogg encapsulation (Opus, Vorbis)
  file-extension:
    - ogg
    - opus
    - oga
  xref:
    mime: audio/ogg
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  Ogg is a page-based container. Each page starts with the capture
  pattern "OggS", carries a 27-byte header and a lacing (segment) table,
  then the page body. Packets are cut from the body by the lacing values:
  a packet is a run of 255s ended by a value below 255. A final 255 means
  the packet continues on the next page of the same logical stream.

  This spec walks pages to the end of the file and, for every packet that
  starts and ends on one page, decodes the Opus (OpusHead, OpusTags) and
  Vorbis (identification, comment, setup) codec headers. Other packets,
  and packets split across pages, stay raw bytes.
doc-ref:
  - https://www.rfc-editor.org/rfc/rfc3533
  - https://www.rfc-editor.org/rfc/rfc7845
  - https://www.rfc-editor.org/rfc/rfc6716
  - https://xiph.org/vorbis/doc/Vorbis_I_spec.html
seq:
  - id: pages
    type: page
    repeat: eos
types:
  page:
    seq:
      - id: capture_pattern
        contents: OggS
        doc: Marks the start of every page; lets a reader resynchronise after damage.
      - id: version
        type: u1
        doc: Stream structure version, always 0.
      - id: header_type
        type: header_type
      - id: granule_position
        type: s8
        doc: |
          Codec-defined position of the last packet that ends on this page;
          for Opus and Vorbis a sample count. -1 means no packet ends here.
      - id: serial_number
        type: u4
        doc: Identifies the logical stream this page belongs to.
      - id: sequence_number
        type: u4
        doc: Page counter per logical stream; a gap reveals a lost page.
      - id: crc32
        type: u4
        doc: |
          CRC-32 (polynomial 0x04C11DB7, not reflected, init 0, no final xor)
          over the whole page with this field taken as zero.
      - id: num_segments
        type: u1
        doc: Number of entries in the lacing table.
      - id: segments
        type: 'segment(_index, _index == 0 ? 0 : segments[_index - 1].end, _index == 0 ? 0 : (segments[_index - 1].len < 255 ? segments[_index - 1].end : segments[_index - 1].start_of_packet))'
        repeat: expr
        repeat-expr: num_segments
        doc: Lacing table, one byte per segment.
      - id: body
        size: body_size
        type: page_body
    instances:
      body_size:
        value: 'num_segments == 0 ? 0 : segments[num_segments - 1].end'
        doc: Sum of all lacing values.
  header_type:
    seq:
      - id: reserved
        type: b5
      - id: eos
        type: b1
        doc: Last page of the logical stream.
      - id: bos
        type: b1
        doc: First page of the logical stream.
      - id: continued
        type: b1
        doc: The first packet on this page continues one from the previous page.
  segment:
    params:
      - id: idx
        type: u1
      - id: prev_end
        type: u4
        doc: Body offset where this segment begins (sum of earlier lacing values).
      - id: start_of_packet
        type: u4
        doc: Body offset where the packet holding this segment begins.
    seq:
      - id: len
        type: u1
        doc: Lacing value; below 255 ends a packet.
    instances:
      end:
        value: prev_end + len
        doc: End offset of this segment within the page body.
      ends_packet:
        value: len < 255
      is_last:
        value: idx == _parent.num_segments - 1
      packet:
        io: _parent.body._io
        pos: start_of_packet
        size: end - start_of_packet
        type: packet(start_of_packet == 0 and _parent.header_type.continued, ends_packet)
        if: ends_packet or is_last
        doc: The packet (or packet piece) that ends at this segment.
  page_body:
    seq:
      - id: data
        size-eos: true
  packet:
    params:
      - id: is_continuation
        type: bool
        doc: Tail of a packet begun on an earlier page.
      - id: is_complete
        type: bool
        doc: False when the packet continues on the next page.
    seq:
      - id: body
        size-eos: true
        type:
          switch-on: kind
          cases:
            packet_kind::opus_head: opus_head
            packet_kind::opus_tags: opus_tags
            packet_kind::vorbis_identification: vorbis_identification
            packet_kind::vorbis_comment: vorbis_comment
            packet_kind::vorbis_setup: vorbis_setup
    instances:
      sig_opus:
        pos: 0
        type: u4be
        if: _io.size >= 8
      sig_opus_kind:
        pos: 4
        type: u4be
        if: _io.size >= 8
      packet_type:
        pos: 0
        type: u1
        if: _io.size >= 7
      sig_vorbis:
        pos: 1
        type: u4be
        if: _io.size >= 7
      sig_vorbis_tail:
        pos: 5
        type: u2be
        if: _io.size >= 7
      is_opus:
        value: '_io.size >= 8 and sig_opus == 0x4f707573'
      is_vorbis:
        value: '_io.size >= 7 and sig_vorbis == 0x766f7262 and sig_vorbis_tail == 0x6973'
      kind:
        value: >-
          is_continuation or not is_complete ? 0 :
          is_opus and sig_opus_kind == 0x48656164 ? 1 :
          is_opus and sig_opus_kind == 0x54616773 ? 2 :
          is_vorbis and packet_type == 1 ? 3 :
          is_vorbis and packet_type == 3 ? 4 :
          is_vorbis and packet_type == 5 ? 5 : 0
        enum: packet_kind
  opus_head:
    doc-ref: https://www.rfc-editor.org/rfc/rfc7845#section-5.1
    seq:
      - id: magic
        contents: OpusHead
      - id: version
        type: u1
      - id: channel_count
        type: u1
      - id: pre_skip
        type: u2
        doc: Samples at 48 kHz to drop from the start of the decoded output.
      - id: input_sample_rate
        type: u4
        doc: Rate of the original audio; informational, Opus always decodes at 48 kHz.
      - id: output_gain
        type: s2
        doc: Q7.8 dB gain to apply when decoding.
      - id: mapping_family
        type: u1
        doc: 0 = mono/stereo with no mapping table.
      - id: stream_count
        type: u1
        if: mapping_family != 0
      - id: coupled_count
        type: u1
        if: mapping_family != 0
      - id: channel_mapping
        size: channel_count
        if: mapping_family != 0
  opus_tags:
    doc-ref: https://www.rfc-editor.org/rfc/rfc7845#section-5.2
    seq:
      - id: magic
        contents: OpusTags
      - id: comments
        type: comment_block
      - id: extra
        size-eos: true
        doc: Optional binary data after the comments.
  vorbis_identification:
    seq:
      - id: packet_type
        contents: [0x01]
      - id: magic
        contents: vorbis
      - id: vorbis_version
        type: u4
      - id: channel_count
        type: u1
      - id: sample_rate
        type: u4
      - id: bitrate_maximum
        type: s4
        doc: Hint; 0 or -1 means not set.
      - id: bitrate_nominal
        type: s4
      - id: bitrate_minimum
        type: s4
      - id: block_sizes
        type: u1
        doc: Low nibble = log2 short window, high nibble = log2 long window.
      - id: framing
        type: u1
    instances:
      blocksize_0:
        value: '1 << (block_sizes & 15)'
      blocksize_1:
        value: '1 << (block_sizes >> 4)'
  vorbis_comment:
    seq:
      - id: packet_type
        contents: [0x03]
      - id: magic
        contents: vorbis
      - id: comments
        type: comment_block
      - id: framing
        type: u1
        if: not _io.eof
  vorbis_setup:
    seq:
      - id: packet_type
        contents: [0x05]
      - id: magic
        contents: vorbis
      - id: setup_data
        size-eos: true
        doc: Codebooks, floors, residues, mappings and modes (bit-packed).
  comment_block:
    doc: Vorbis-style comment list, shared by OpusTags and the Vorbis comment header.
    seq:
      - id: vendor_length
        type: u4
      - id: vendor
        type: str
        size: vendor_length
        encoding: UTF-8
        doc: Name of the encoder library.
      - id: comment_count
        type: u4
      - id: comments
        type: user_comment
        repeat: expr
        repeat-expr: comment_count
  user_comment:
    seq:
      - id: length
        type: u4
      - id: value
        type: str
        size: length
        encoding: UTF-8
        doc: NAME=value pair, e.g. TITLE=... or ARTIST=...
enums:
  packet_kind:
    0: raw
    1: opus_head
    2: opus_tags
    3: vorbis_identification
    4: vorbis_comment
    5: vorbis_setup
