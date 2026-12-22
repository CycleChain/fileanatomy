meta:
  id: mp4
  title: MP4 / ISO base media file format (QuickTime-compatible)
  file-extension:
    - mp4
    - m4a
    - m4v
    - mov
    - 3gp
  xref:
    mime: video/mp4
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  ISO base media file: a sequence of big-endian boxes. Each box starts with a
  32-bit size (header included) and a four-character type; size 1 means a
  64-bit size follows, size 0 means the box runs to the end of its parent, and
  type `uuid` adds a 16-byte extended type. Container boxes (moov, trak, mdia,
  minf, stbl...) hold child boxes; full boxes start with a version byte and 24
  bits of flags, and version 1 usually widens times and durations to 64 bits.
  `moov` holds the metadata (tracks, timing, sample tables) and `mdat` the
  media samples, which the tables locate by absolute file offset.
  QuickTime quirks covered: `meta` without version/flags and sound sample
  description versions 1 and 2.
doc-ref:
  - https://www.iso.org/standard/83102.html
  - https://developer.apple.com/documentation/quicktime-file-format
seq:
  - id: boxes
    type: box
    repeat: eos
types:
  box_list:
    seq:
      - id: boxes
        type: box
        repeat: eos
  box:
    seq:
      - id: size32
        type: u4
        doc: Size of the whole box, header included; 1 = 64-bit size follows, 0 = to end of parent.
      - id: box_type
        type: str
        size: 4
        encoding: ISO-8859-1
        doc: Four-character code; iTunes item boxes use 0xA9 ("©") as first byte.
      - id: size64
        type: u8
        if: size32 == 1
        doc: 64-bit box size, header included.
      - id: usertype
        size: 16
        if: box_type == "uuid"
        doc: Extended type (UUID) of a `uuid` box.
      - id: body
        size: 'size32 == 0 ? _io.size - _io.pos : (size32 == 1 ? size64 : size32) - header_len'
        type:
          switch-on: box_type
          cases:
            '"moov"': box_list
            '"trak"': box_list
            '"edts"': box_list
            '"mdia"': box_list
            '"minf"': box_list
            '"dinf"': box_list
            '"stbl"': box_list
            '"udta"': box_list
            '"mvex"': box_list
            '"moof"': box_list
            '"traf"': box_list
            '"mfra"': box_list
            '"ilst"': box_list
            '"sinf"': box_list
            '"schi"': box_list
            '"ftyp"': ftyp_body
            '"styp"': ftyp_body
            '"mvhd"': mvhd_body
            '"tkhd"': tkhd_body
            '"mdhd"': mdhd_body
            '"hdlr"': hdlr_body
            '"vmhd"': vmhd_body
            '"smhd"': smhd_body
            '"url "': url_body
            '"dref"': entries_body
            '"stsd"': entries_body
            '"meta"': meta_body
            '"stsz"': stsz_body
            '"stts"': stts_body
            '"ctts"': ctts_body
            '"stss"': u4_table_body
            '"stco"': u4_table_body
            '"co64"': co64_body
            '"stsc"': stsc_body
            '"elst"': elst_body
            '"avc1"': visual_sample_entry
            '"avc3"': visual_sample_entry
            '"hvc1"': visual_sample_entry
            '"hev1"': visual_sample_entry
            '"av01"': visual_sample_entry
            '"vp09"': visual_sample_entry
            '"mp4v"': visual_sample_entry
            '"encv"': visual_sample_entry
            '"mp4a"': audio_sample_entry
            '"Opus"': audio_sample_entry
            '"fLaC"': audio_sample_entry
            '"ac-3"': audio_sample_entry
            '"ec-3"': audio_sample_entry
            '"alac"': audio_sample_entry
            '"enca"': audio_sample_entry
            '"avcC"': avcc_body
            '"pasp"': pasp_body
            '"btrt"': btrt_body
        doc: |
          Box body. Unknown types, `mdat` (media samples) and `free`/`skip`
          (padding) stay raw bytes.
    instances:
      header_len:
        value: '8 + (size32 == 1 ? 8 : 0) + (box_type == "uuid" ? 16 : 0)'

  full_header:
    seq:
      - id: version
        type: u1
        doc: FullBox version; 1 usually means 64-bit times and durations.
      - id: flags
        type: b24

  ftyp_body:
    seq:
      - id: major_brand
        type: str
        size: 4
        encoding: ASCII
        doc: Specification the file is best read with (isom, mp42, M4A , qt  ...).
      - id: minor_version
        type: u4
      - id: compatible_brands
        type: str
        size: 4
        encoding: ASCII
        repeat: eos
        doc: A reader supporting any one of these brands can play the file.

  mvhd_body:
    seq:
      - id: header
        type: full_header
      - id: creation_time
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
        doc: Seconds since 1904-01-01 00:00 UTC.
      - id: modification_time
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
        doc: Seconds since 1904-01-01 00:00 UTC.
      - id: timescale
        type: u4
        doc: Time units per second for the whole movie.
      - id: duration
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
        doc: Length of the longest track, in timescale units.
      - id: rate
        type: s4
        doc: Preferred playback rate, 16.16 fixed point (0x00010000 = 1.0).
      - id: volume
        type: s2
        doc: Preferred volume, 8.8 fixed point (0x0100 = full).
      - id: reserved
        size: 10
      - id: matrix
        type: s4
        repeat: expr
        repeat-expr: 9
        doc: Transformation matrix (a, b, u, c, d, v, x, y, w); u, v, w are 2.30, the rest 16.16.
      - id: pre_defined
        size: 24
        doc: Zero in ISO files; QuickTime preview, poster and selection times.
      - id: next_track_id
        type: u4
        doc: Larger than every track ID in use.

  tkhd_body:
    seq:
      - id: header
        type: full_header
        doc: Flags 1 = enabled, 2 = in movie, 4 = in preview.
      - id: creation_time
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
      - id: modification_time
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
      - id: track_id
        type: u4
        doc: Unique, non-zero track number.
      - id: reserved1
        type: u4
      - id: duration
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
        doc: In the movie timescale (mvhd).
      - id: reserved2
        size: 8
      - id: layer
        type: s2
        doc: Front-to-back order; lower is closer to the viewer.
      - id: alternate_group
        type: s2
      - id: volume
        type: s2
        doc: 8.8 fixed point; 0x0100 for audio tracks, 0 otherwise.
      - id: reserved3
        type: u2
      - id: matrix
        type: s4
        repeat: expr
        repeat-expr: 9
      - id: width
        type: u4
        doc: Presentation width, 16.16 fixed point pixels.
      - id: height
        type: u4
        doc: Presentation height, 16.16 fixed point pixels.

  mdhd_body:
    seq:
      - id: header
        type: full_header
      - id: creation_time
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
      - id: modification_time
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
      - id: timescale
        type: u4
        doc: Time units per second for this track's media.
      - id: duration
        type:
          switch-on: header.version
          cases:
            1: u8
            _: u4
      - id: pad
        type: b1
      - id: language
        type: b5
        repeat: expr
        repeat-expr: 3
        doc: ISO 639-2/T code, each letter stored as (char - 0x60); in QuickTime, a 16-bit value below 0x400 is a Macintosh language code and 0x7FFF is unspecified.
      - id: pre_defined
        type: u2

  hdlr_body:
    seq:
      - id: header
        type: full_header
      - id: pre_defined
        type: u4
        doc: Zero in ISO files; QuickTime component type (mhlr/dhlr).
      - id: handler_type
        type: str
        size: 4
        encoding: ASCII
        doc: vide video, soun audio, subt/text subtitles, meta metadata, hint hints, mdir iTunes metadata.
      - id: reserved
        size: 12
      - id: name
        type: str
        size-eos: true
        encoding: UTF-8
        doc: Human-readable, null-terminated name (QuickTime may use a Pascal string).

  vmhd_body:
    seq:
      - id: header
        type: full_header
      - id: graphics_mode
        type: u2
        enum: graphics_mode
      - id: opcolor
        type: u2
        repeat: expr
        repeat-expr: 3
        doc: Red, green, blue used by some graphics modes.

  smhd_body:
    seq:
      - id: header
        type: full_header
      - id: balance
        type: s2
        doc: Stereo balance, 8.8 fixed point; 0 centre, -1.0 full left.
      - id: reserved
        type: u2

  url_body:
    seq:
      - id: header
        type: full_header
        doc: Flag 1 means the media data is in this same file and no location follows.
      - id: location
        type: str
        size-eos: true
        encoding: UTF-8

  entries_body:
    doc: dref or stsd body; each entry is itself a box.
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: entries
        type: box
        repeat: eos

  meta_body:
    doc: ISO meta is a full box; QuickTime writes it without version/flags.
    seq:
      - id: header
        type: full_header
        if: first_word == 0
      - id: boxes
        type: box
        repeat: eos
    instances:
      first_word:
        pos: 0
        type: u4

  stsz_body:
    seq:
      - id: header
        type: full_header
      - id: sample_size
        type: u4
        doc: Non-zero when every sample has this same size; then no table follows.
      - id: sample_count
        type: u4
      - id: entry_sizes
        type: u4
        repeat: expr
        repeat-expr: sample_count
        if: sample_size == 0

  stts_body:
    doc: Decoding time to sample.
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: entries
        type: stts_entry
        repeat: expr
        repeat-expr: entry_count
  stts_entry:
    seq:
      - id: sample_count
        type: u4
      - id: sample_delta
        type: u4
        doc: Duration of each of these samples, in media timescale units.

  ctts_body:
    doc: Composition time offsets (presentation minus decoding time).
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: entries
        type: ctts_entry
        repeat: expr
        repeat-expr: entry_count
  ctts_entry:
    seq:
      - id: sample_count
        type: u4
      - id: sample_offset
        type: u4
        doc: Unsigned in version 0, signed (two's complement) in version 1.

  u4_table_body:
    doc: stss (1-based sync sample numbers) or stco (absolute 32-bit chunk offsets).
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: entries
        type: u4
        repeat: expr
        repeat-expr: entry_count

  co64_body:
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: chunk_offsets
        type: u8
        repeat: expr
        repeat-expr: entry_count
        doc: Absolute 64-bit file offsets of each chunk.

  stsc_body:
    doc: Sample to chunk.
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: entries
        type: stsc_entry
        repeat: expr
        repeat-expr: entry_count
  stsc_entry:
    seq:
      - id: first_chunk
        type: u4
        doc: 1-based index of the first chunk of this run.
      - id: samples_per_chunk
        type: u4
      - id: sample_description_index
        type: u4
        doc: 1-based index into stsd.

  elst_body:
    doc: Edit list; maps the presentation timeline onto the media timeline.
    seq:
      - id: header
        type: full_header
      - id: entry_count
        type: u4
      - id: entries
        type: elst_entry(header.version)
        repeat: expr
        repeat-expr: entry_count
  elst_entry:
    params:
      - id: version
        type: u1
    seq:
      - id: segment_duration
        type:
          switch-on: version
          cases:
            1: u8
            _: u4
        doc: In the movie timescale.
      - id: media_time
        type:
          switch-on: version
          cases:
            1: s8
            _: s4
        doc: Start in media time; -1 marks an empty edit.
      - id: media_rate_integer
        type: s2
      - id: media_rate_fraction
        type: s2

  visual_sample_entry:
    seq:
      - id: reserved1
        size: 6
      - id: data_reference_index
        type: u2
        doc: 1-based index into dref.
      - id: pre_defined1
        size: 16
      - id: width
        type: u2
        doc: Coded width in pixels.
      - id: height
        type: u2
        doc: Coded height in pixels.
      - id: horiz_resolution
        type: u4
        doc: 16.16 fixed point dpi, usually 72.
      - id: vert_resolution
        type: u4
      - id: reserved2
        type: u4
      - id: frame_count
        type: u2
        doc: Frames per sample; 1 for normal video.
      - id: compressor_name_len
        type: u1
      - id: compressor_name
        type: str
        size: 31
        encoding: ISO-8859-1
        doc: Pascal string padded to 32 bytes; the first compressor_name_len bytes count.
      - id: depth
        type: u2
        doc: 0x0018 = colour without alpha.
      - id: pre_defined2
        type: s2
      - id: boxes
        type: box
        repeat: eos
        doc: Codec configuration (avcC, hvcC, av1C...), pasp, btrt, colr...

  audio_sample_entry:
    seq:
      - id: reserved1
        size: 6
      - id: data_reference_index
        type: u2
      - id: qt_version
        type: u2
        doc: Zero in ISO files; QuickTime sound description version 0, 1 or 2.
      - id: qt_revision
        type: u2
      - id: qt_vendor
        type: u4
      - id: channel_count
        type: u2
      - id: sample_size
        type: u2
        doc: Bits per sample.
      - id: pre_defined
        type: u2
      - id: reserved2
        type: u2
      - id: sample_rate
        type: u4
        doc: 16.16 fixed point; the integer part is the rate in Hz.
      - id: qt_extra
        size: 'qt_version == 1 ? 16 : (qt_version == 2 ? 36 : 0)'
        doc: |
          QuickTime v1: samples per packet, bytes per packet/frame/sample.
          v2: 64-bit float rate, channel count and format details.
      - id: boxes
        type: box
        repeat: eos
        doc: Codec configuration (esds, dOps, dfLa...).
    instances:
      sample_rate_hz:
        value: sample_rate >> 16

  avcc_body:
    doc: AVC decoder configuration record (ISO/IEC 14496-15).
    seq:
      - id: configuration_version
        type: u1
      - id: profile
        type: u1
        enum: avc_profile
      - id: profile_compatibility
        type: u1
      - id: level
        type: u1
        doc: Level times 10 (30 = 3.0).
      - id: reserved1
        type: b6
      - id: nal_length_size_minus_one
        type: b2
        doc: Length prefix before each NAL unit in mdat is this plus one bytes.
      - id: reserved2
        type: b3
      - id: num_sps
        type: b5
      - id: sps
        type: parameter_set
        repeat: expr
        repeat-expr: num_sps
        doc: Sequence parameter sets.
      - id: num_pps
        type: u1
      - id: pps
        type: parameter_set
        repeat: expr
        repeat-expr: num_pps
        doc: Picture parameter sets.
      - id: rest
        size-eos: true
        doc: High-profile chroma/bit-depth fields and SPS extensions, if any.
  parameter_set:
    seq:
      - id: len
        type: u2
      - id: data
        size: len

  pasp_body:
    doc: Pixel aspect ratio.
    seq:
      - id: h_spacing
        type: u4
      - id: v_spacing
        type: u4

  btrt_body:
    seq:
      - id: buffer_size_db
        type: u4
      - id: max_bitrate
        type: u4
        doc: Bits per second.
      - id: avg_bitrate
        type: u4
        doc: Bits per second.

enums:
  graphics_mode:
    0: copy
    0x40: dither_copy
    0x100: blend
    0x101: transparent
    0x103: straight_alpha
    0x104: premul_white_alpha
    0x105: premul_black_alpha
    0x110: composition
  avc_profile:
    66: baseline
    77: main
    88: extended
    100: high
    110: high_10
    122: high_422
    244: high_444
