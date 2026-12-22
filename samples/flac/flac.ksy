meta:
  id: flac
  title: FLAC (Free Lossless Audio Codec) native stream
  file-extension:
    - flac
  xref:
    mime: audio/flac
    rfc: 9639
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A native FLAC stream: the "fLaC" signature, a chain of metadata blocks
  (STREAMINFO first, the last one flagged), then audio frames. Everything is
  big-endian except the Vorbis comment lengths, which are little-endian.
  Frames have no length field: a decoder finds the end of a frame by decoding
  its subframes or by checking CRC-16 before the next sync code. This spec
  therefore maps only the header of the first frame and keeps the frames as
  one raw block. This spec reads files without an ID3v2 tag in front.
doc-ref: https://www.rfc-editor.org/rfc/rfc9639
seq:
  - id: magic
    contents: fLaC
  - id: blocks
    type: metadata_block
    repeat: until
    repeat-until: _.is_last or _io.eof
  - id: frames
    type: frames
    size-eos: true
    doc: Audio frames, from the first frame header to the end of the file.
types:
  metadata_block:
    seq:
      - id: is_last
        type: b1
        doc: Set on the last metadata block; audio frames follow it.
      - id: block_type
        type: b7
        enum: block_type
      - id: len_body
        type: b24
        doc: Size of the block data in bytes, not counting this 4-byte header.
      - id: body
        size: len_body
        type:
          switch-on: block_type
          cases:
            'block_type::streaminfo': streaminfo
            'block_type::application': application
            'block_type::seektable': seektable
            'block_type::vorbis_comment': vorbis_comment
            'block_type::cuesheet': cuesheet
            'block_type::picture': picture
        doc: PADDING, reserved and unknown types stay raw bytes.
  streaminfo:
    doc: Stream properties. Always the first metadata block.
    seq:
      - id: min_block_size
        type: u2
        doc: Minimum block size in samples.
      - id: max_block_size
        type: u2
        doc: Maximum block size in samples. Equal to the minimum for a fixed block size.
      - id: min_frame_size
        type: b24
        doc: Minimum frame size in bytes; 0 means unknown.
      - id: max_frame_size
        type: b24
        doc: Maximum frame size in bytes; 0 means unknown.
      - id: sample_rate
        type: b20
        doc: Sample rate in Hz.
      - id: num_channels_minus1
        type: b3
      - id: bits_per_sample_minus1
        type: b5
      - id: total_samples_hi
        type: b4
        doc: Top 4 bits of the 36-bit total sample count.
      - id: total_samples_lo
        type: u4
      - id: md5
        size: 16
        doc: MD5 of the decoded samples; all zeros means not set.
      - id: extra
        size-eos: true
    instances:
      num_channels:
        value: num_channels_minus1 + 1
      bits_per_sample:
        value: bits_per_sample_minus1 + 1
      total_samples:
        value: total_samples_hi * 0x1_0000_0000 + total_samples_lo
        doc: Samples per channel in the whole stream; 0 means unknown.
  application:
    seq:
      - id: app_id
        type: str
        size: 4
        encoding: ASCII
        doc: Application ID registered with xiph.org.
      - id: data
        size-eos: true
  seektable:
    seq:
      - id: seek_points
        type: seek_point
        repeat: expr
        repeat-expr: _io.size / 18
        doc: 18 bytes per point; a trailing partial point is ignored.
  seek_point:
    seq:
      - id: sample_number
        type: u8
        doc: First sample of the target frame; 0xFFFFFFFFFFFFFFFF marks a placeholder.
      - id: byte_offset
        type: u8
        doc: Offset of the target frame header from the first frame header.
      - id: num_samples
        type: u2
        doc: Samples in the target frame.
    instances:
      is_placeholder:
        value: sample_number == 0xffffffffffffffff
  vorbis_comment:
    doc: Tags as NAME=value pairs. Lengths are little-endian here, unlike the rest of FLAC.
    seq:
      - id: len_vendor
        type: u4le
      - id: vendor
        type: str
        size: len_vendor
        encoding: UTF-8
        doc: Name and version of the encoder library.
      - id: num_comments
        type: u4le
      - id: comments
        type: vorbis_comment_entry
        repeat: expr
        repeat-expr: num_comments
  vorbis_comment_entry:
    seq:
      - id: len_comment
        type: u4le
      - id: comment
        type: str
        size: len_comment
        encoding: UTF-8
        doc: Field name, "=", UTF-8 value. Names are case-insensitive ASCII.
  cuesheet:
    doc: CD cue sheet with tracks and their index points.
    seq:
      - id: media_catalog_number
        type: str
        size: 128
        encoding: ASCII
        doc: Media catalog number, NUL-padded.
      - id: num_lead_in_samples
        type: u8
      - id: is_cd
        type: b1
      - id: reserved1
        type: b7
      - id: reserved2
        size: 258
      - id: num_tracks
        type: u1
      - id: tracks
        type: cuesheet_track
        repeat: expr
        repeat-expr: num_tracks
  cuesheet_track:
    seq:
      - id: offset
        type: u8
        doc: Track offset in samples from the start of the audio.
      - id: number
        type: u1
        doc: Track number; 170 (CD) or 255 is the lead-out track.
      - id: isrc
        type: str
        size: 12
        encoding: ASCII
      - id: is_non_audio
        type: b1
      - id: pre_emphasis
        type: b1
      - id: reserved1
        type: b6
      - id: reserved2
        size: 13
      - id: num_indices
        type: u1
      - id: indices
        type: cuesheet_index
        repeat: expr
        repeat-expr: num_indices
  cuesheet_index:
    seq:
      - id: offset
        type: u8
        doc: Offset in samples relative to the track offset.
      - id: number
        type: u1
      - id: reserved
        size: 3
  picture:
    doc: Embedded picture such as cover art.
    seq:
      - id: picture_type
        type: u4
        enum: picture_type
      - id: len_mime
        type: u4
      - id: mime
        type: str
        size: len_mime
        encoding: ASCII
      - id: len_description
        type: u4
      - id: description
        type: str
        size: len_description
        encoding: UTF-8
      - id: width
        type: u4
        doc: Width in pixels.
      - id: height
        type: u4
        doc: Height in pixels.
      - id: color_depth
        type: u4
        doc: Bits per pixel.
      - id: num_colors
        type: u4
        doc: Palette size for indexed pictures, 0 otherwise.
      - id: len_data
        type: u4
      - id: data
        size: len_data
        doc: The image file itself (JPEG, PNG, ...).
  frames:
    seq:
      - id: first_frame_header
        type: frame_header
        if: not _io.eof
      - id: rest
        size-eos: true
        doc: Subframes, CRC-16 and every following frame (not split here).
  frame_header:
    doc: Header of one audio frame, ending in a CRC-8 over the header bytes.
    seq:
      - id: sync_code
        type: b15
        doc: Always 0b111111111111100 (0x7FFC).
      - id: is_variable_block_size
        type: b1
        doc: 0 = fixed block size (coded number is a frame number), 1 = variable (sample number).
      - id: block_size_code
        type: b4
      - id: sample_rate_code
        type: b4
        doc: 0 = take it from STREAMINFO; 12-14 store the rate after the coded number.
      - id: channel_assignment
        type: b4
        enum: channel_assignment
        doc: 0-7 = 1-8 independent channels; 8-10 = stereo decorrelation modes.
      - id: sample_size_code
        type: b3
        doc: 0 = take it from STREAMINFO.
      - id: reserved2
        type: b1
      - id: coded_number_first
        type: u1
        doc: First byte of the UTF-8 style frame or sample number (1 to 7 bytes).
      - id: coded_number_rest
        size: num_coded_extra
      - id: block_size_8
        type: u1
        if: block_size_code == 6
        doc: Block size minus 1.
      - id: block_size_16
        type: u2
        if: block_size_code == 7
        doc: Block size minus 1.
      - id: sample_rate_khz
        type: u1
        if: sample_rate_code == 12
      - id: sample_rate_hz
        type: u2
        if: sample_rate_code == 13
      - id: sample_rate_10hz
        type: u2
        if: sample_rate_code == 14
      - id: crc8
        type: u1
        doc: CRC-8 (polynomial 0x07) of the header bytes before it.
    instances:
      num_coded_extra:
        value: |
          coded_number_first < 0xc0 ? 0 :
          coded_number_first < 0xe0 ? 1 :
          coded_number_first < 0xf0 ? 2 :
          coded_number_first < 0xf8 ? 3 :
          coded_number_first < 0xfc ? 4 :
          coded_number_first < 0xfe ? 5 : 6
      block_size:
        value: |
          block_size_code == 1 ? 192 :
          block_size_code >= 2 and block_size_code <= 5 ? 576 << (block_size_code - 2) :
          block_size_code == 6 ? block_size_8 + 1 :
          block_size_code == 7 ? block_size_16 + 1 :
          block_size_code >= 8 ? 256 << (block_size_code - 8) : 0
        doc: Samples in this frame; 0 for the reserved code 0.
enums:
  block_type:
    0: streaminfo
    1: padding
    2: application
    3: seektable
    4: vorbis_comment
    5: cuesheet
    6: picture
    127: invalid
  picture_type:
    0: other
    1: file_icon_32x32
    2: other_file_icon
    3: front_cover
    4: back_cover
    5: leaflet_page
    6: media
    7: lead_artist
    8: artist
    9: conductor
    10: band
    11: composer
    12: lyricist
    13: recording_location
    14: during_recording
    15: during_performance
    16: video_screen_capture
    17: bright_colored_fish
    18: illustration
    19: band_logo
    20: publisher_logo
  channel_assignment:
    0: mono
    1: stereo
    2: three_channels
    3: four_channels
    4: five_channels
    5: six_channels
    6: seven_channels
    7: eight_channels
    8: left_side
    9: side_right
    10: mid_side
