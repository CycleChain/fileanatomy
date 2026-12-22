meta:
  id: caf
  title: CAF (Apple Core Audio Format)
  file-extension:
    - caf
    - caff
  xref:
    mime: audio/x-caf
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
  encoding: UTF-8
doc: |
  Apple's container for sound: an 8-byte header and then chunks, each a 4-byte
  type, a signed 64-bit size and that many bytes of data. `desc` comes first and
  names the format, `data` holds an edit count and the audio, `pakt` the size of
  every packet when packets differ. All fields are big-endian.

  A chunk that runs past the end of the file is cut there, a data size of -1
  reaches to the end of the file, and bytes that start no chunk after the last
  one end up in `trailing`. The specification has no padding between chunks; a
  zero byte some programs write after an odd chunk is read as `stray_zero`.
doc-ref: https://developer.apple.com/library/archive/documentation/MusicAudio/Reference/CAFSpec/CAF_spec/CAF_spec.html
seq:
  - id: magic
    contents: caff
  - id: version
    type: u2
    doc: 1 for files that follow the CAF 1.0 specification.
  - id: flags
    type: u2
    doc: Reserved; 0 in version 1.
  - id: chunks
    type: chunk
    repeat: until
    repeat-until: not _.following.ok
    if: _io.size >= 20
  - id: trailing
    size-eos: true
    doc: Bytes that do not start a chunk.
types:
  peek:
    doc: Looks at the chunk header at an offset without reading on.
    params:
      - id: ofs
        type: u4
    instances:
      fits:
        value: ofs + 12 <= _io.size
      first:
        pos: ofs
        type: u1
        if: fits
      len:
        pos: ofs + 4
        type: s8
        if: fits
      ok:
        value: fits and first >= 0x20 and first < 0x7f and len >= -1 and (len == -1 or ofs + 12 + len <= _io.size)
  chunk:
    seq:
      - id: id
        type: str
        size: 4
        encoding: ISO-8859-1
      - id: len
        type: s8
        doc: Size of the data after this header; -1 in `data` means not known, up to the end of the file.
      - id: body
        size: 'len < 0 or len > _io.size - _io.pos ? _io.size - _io.pos : len'
        type:
          switch-on: id
          cases:
            '"desc"': audio_description
            '"data"': audio_data
            '"pakt"': packet_table
            '"chan"': channel_layout
            '"info"': key_values
            '"edct"': key_values
            '"strg"': strings
            '"mark"': markers
            '"regn"': regions
            '"inst"': instrument
            '"peak"': peaks
            '"ovvw"': overview
            '"umid"': umid
            '"uuid"': user_defined
            '"ldsc"': format_list
      - id: stray_zero
        type: u1
        if: is_odd and next.fits_zero
    instances:
      is_odd:
        value: len > 0 and len % 2 == 1
      next:
        type: after(_io.pos)
      following:
        type: peek(_io.pos)
        doc: The header after this chunk, looked at once the chunk is read.
  after:
    doc: Whether a zero byte stands here, with a chunk or the end of the file after it.
    params:
      - id: ofs
        type: u4
    instances:
      value_here:
        pos: ofs
        type: u1
        if: ofs < _io.size
      follow:
        type: peek(ofs + 1)
      fits_zero:
        value: ofs < _io.size and value_here == 0 and (ofs + 1 == _io.size or follow.ok)
  audio_description:
    seq:
      - id: sample_rate
        type: f8
        doc: Frames per second.
      - id: format_id
        type: str
        size: 4
        encoding: ISO-8859-1
        doc: lpcm, ima4, aac, alac, ulaw, alaw, opus and so on.
      - id: format_flags
        type: u4
        doc: |
          For lpcm, bit 0 is set for floating point and bit 1 for little-endian
          samples; for aac it is the MPEG-4 audio object type.
      - id: bytes_per_packet
        type: u4
        doc: 0 when packets differ in size; `pakt` then lists the sizes.
      - id: frames_per_packet
        type: u4
        doc: 1 for lpcm; 0 when it differs from packet to packet.
      - id: channels_per_frame
        type: u4
      - id: bits_per_channel
        type: u4
        doc: 0 for compressed formats.
    instances:
      is_float:
        value: format_id == "lpcm" and (format_flags & 1) != 0
      is_little_endian:
        value: format_id == "lpcm" and (format_flags & 2) != 0
  audio_data:
    seq:
      - id: edit_count
        type: u4
        doc: Goes up each time the audio changes.
      - id: audio
        size-eos: true
  packet_table:
    seq:
      - id: num_packets
        type: s8
        doc: Entries in the table; 0 when all packets have the same size.
      - id: num_valid_frames
        type: s8
      - id: priming_frames
        type: s4
      - id: remainder_frames
        type: s4
      - id: table
        size-eos: true
        type: varints
        doc: |
          One number for each packet, its size in bytes, or its frames when only
          those vary; two numbers, bytes then frames, when both do.
  varints:
    seq:
      - id: entries
        type: varint
        repeat: eos
  varint:
    doc: 7 bits a byte, high bits first; the top bit is set on every byte but the last.
    seq:
      - id: groups
        type: u1
        repeat: until
        repeat-until: _ < 128 or _io.eof
    instances:
      value:
        value: |
          (groups[groups.size - 1] & 127)
          + (groups.size > 1 ? (groups[groups.size - 2] & 127) * 128 : 0)
          + (groups.size > 2 ? (groups[groups.size - 3] & 127) * 16384 : 0)
          + (groups.size > 3 ? (groups[groups.size - 4] & 127) * 2097152 : 0)
        doc: Holds for numbers of up to 28 bits.
  channel_layout:
    seq:
      - id: layout_tag
        type: u4
        doc: |
          0: see the descriptions; 0x10000: see the bitmap; anything else is a
          fixed layout, with its channel count in the low 16 bits.
      - id: channel_bitmap
        type: u4
        doc: Bit 0 left, 1 right, 2 centre, 3 LFE, 4 left surround, 5 right surround and so on.
      - id: num_descriptions
        type: u4
      - id: descriptions
        type: channel_description
        repeat: expr
        repeat-expr: num_descriptions
  channel_description:
    seq:
      - id: label
        type: u4
      - id: flags
        type: u4
        doc: Bit 0 rectangular coordinates, bit 1 spherical, bit 2 metres.
      - id: coordinates
        type: f4
        repeat: expr
        repeat-expr: 3
  key_values:
    doc: Text pairs; in `edct` the key is an ISO 8601 time.
    seq:
      - id: num_entries
        type: u4
      - id: entries
        type: key_value
        repeat: expr
        repeat-expr: num_entries
  key_value:
    seq:
      - id: key
        type: strz
        eos-error: false
      - id: value
        type: strz
        eos-error: false
  strings:
    seq:
      - id: num_strings
        type: u4
      - id: ids
        type: string_id
        repeat: expr
        repeat-expr: num_strings
      - id: texts
        type: strz
        repeat: expr
        repeat-expr: num_strings
        eos-error: false
  string_id:
    seq:
      - id: id
        type: u4
      - id: ofs_text
        type: s8
        doc: Counted from the end of the table of IDs.
  markers:
    seq:
      - id: smpte_type
        type: u4
        doc: Video frame rate of the SMPTE times; 0 for none.
      - id: num_markers
        type: u4
      - id: markers
        type: marker
        repeat: expr
        repeat-expr: num_markers
  marker:
    seq:
      - id: type
        size: 4
        doc: 0 for a generic marker, or a code such as tbeg, slbg or slen.
      - id: frame_position
        type: f8
      - id: marker_id
        type: u4
        doc: ID of a text in `strg`.
      - id: smpte_time
        size: 8
        doc: Hours, minutes, seconds, video frames and an offset in samples; all FF when not set.
      - id: channel
        type: u4
        doc: 0 for all channels.
  regions:
    seq:
      - id: smpte_type
        type: u4
      - id: num_regions
        type: u4
      - id: regions
        type: region
        repeat: expr
        repeat-expr: num_regions
  region:
    seq:
      - id: region_id
        type: u4
      - id: flags
        type: u4
        doc: Bit 0 loop, bit 1 play forward, bit 2 play backward.
      - id: num_markers
        type: u4
      - id: markers
        type: marker
        repeat: expr
        repeat-expr: num_markers
  instrument:
    seq:
      - id: base_note
        type: f4
        doc: MIDI note, 60 is middle C; the fraction is part of a semitone.
      - id: low_note
        type: u1
      - id: high_note
        type: u1
      - id: low_velocity
        type: u1
      - id: high_velocity
        type: u1
      - id: gain_db
        type: f4
      - id: start_region_id
        type: u4
      - id: sustain_region_id
        type: u4
      - id: release_region_id
        type: u4
      - id: name_id
        type: u4
        doc: ID of a text in `strg`.
  peaks:
    seq:
      - id: edit_count
        type: u4
      - id: peaks
        type: peak
        repeat: eos
  peak:
    seq:
      - id: value
        type: f4
      - id: frame
        type: u8
  overview:
    seq:
      - id: edit_count
        type: u4
      - id: frames_per_sample
        type: u4
      - id: samples
        type: overview_sample
        repeat: eos
  overview_sample:
    seq:
      - id: lowest
        type: s2
      - id: highest
        type: s2
  umid:
    seq:
      - id: basic
        size: 32
      - id: source_pack
        size: 32
  user_defined:
    seq:
      - id: uuid
        size: 16
      - id: data
        size-eos: true
  format_list:
    doc: Not in the specification; Apple's CAFFile.h describes it.
    seq:
      - id: formats
        type: format_item
        repeat: eos
  format_item:
    seq:
      - id: format
        type: audio_description
      - id: layout_tag
        type: u4
