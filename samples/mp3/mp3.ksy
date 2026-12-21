meta:
  id: mp3
  title: MP3 (MPEG audio with ID3 tags)
  file-extension:
    - mp3
  xref:
    mime: audio/mpeg
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
  bit-endian: be
doc: |
  An MPEG-1/2/2.5 audio elementary stream (Layer I, II or III), optionally
  preceded by an ID3v2 tag and followed by a 128-byte ID3v1 tag. Each MPEG
  frame starts with a 4-byte header (11 sync bits) from which the frame length
  is computed; there is no container. The first Layer III frame may carry a
  Xing/Info VBR header (and LAME extension) instead of audio.
  Not covered: free-format bitrate (index 0), undoing ID3v2 unsynchronisation,
  APEv2 tags and ID3v2 tags at the end of the file. A 4-byte run that is not a
  valid frame header is kept as an invalid frame with an empty body, so lost
  sync advances 4 bytes at a time.
doc-ref:
  - https://www.iso.org/standard/22412.html
  - https://id3.org/id3v2.3.0
  - https://id3.org/id3v2.4.0-structure
  - https://id3.org/ID3v1
seq:
  - id: id3v2
    type: id3v2_tag
    if: has_id3v2
  - id: audio
    size: '_io.size - _io.pos - (has_id3v1 ? 128 : 0)'
    type: audio_stream
    doc: MPEG frames between the tags.
instances:
  id3v2_magic:
    pos: 0
    type: str
    size: 3
    encoding: ASCII
    if: _io.size >= 10
  has_id3v2:
    value: '_io.size >= 10 and id3v2_magic == "ID3"'
  id3v1_magic:
    pos: _io.size - 128
    type: str
    size: 3
    encoding: ASCII
    if: _io.size >= 128
  has_id3v1:
    value: '_io.size >= 128 and id3v1_magic == "TAG"'
  id3v1:
    pos: _io.size - 128
    type: id3v1_tag
    if: has_id3v1
    doc: Fixed 128-byte ID3v1/1.1 tag at the very end of the file.
types:
  syncsafe_u4:
    doc: 28-bit integer stored as 4 bytes of 7 bits each, so it never contains a false MPEG sync.
    seq:
      - id: b
        type: u1
        repeat: expr
        repeat-expr: 4
    instances:
      value:
        value: '(b[0] & 0x7f) << 21 | (b[1] & 0x7f) << 14 | (b[2] & 0x7f) << 7 | (b[3] & 0x7f)'
  id3v2_tag:
    seq:
      - id: magic
        contents: ID3
      - id: version_major
        type: u1
        doc: 2, 3 or 4 (ID3v2.2, 2.3, 2.4).
      - id: version_revision
        type: u1
      - id: flags
        type: u1
        doc: Bit 7 unsynchronisation, bit 6 extended header, bit 5 experimental, bit 4 footer (2.4).
      - id: size
        type: syncsafe_u4
        doc: Size of the tag after this 10-byte header (excluding the footer).
      - id: body
        size: 'size.value < _io.size - _io.pos ? size.value : _io.size - _io.pos'
        type: id3v2_body(version_major, flags)
      - id: footer
        size: 10
        if: 'version_major >= 4 and flags & 0x10 != 0 and _io.size - _io.pos >= 10'
        doc: Copy of the header with the signature "3DI"; lets readers find the tag from the end.
  id3v2_body:
    params:
      - id: major
        type: u1
      - id: flags
        type: u1
    seq:
      - id: ext_header
        type: id3v2_ext_header(major)
        if: 'flags & 0x40 != 0'
      - id: items
        type: id3v2_item(major)
        repeat: eos
        doc: Frames, then optional zero padding (consumed as one item).
  id3v2_ext_header:
    params:
      - id: major
        type: u1
    seq:
      - id: len_raw
        type: u4
        doc: 2.4 syncsafe size including this field; 2.3 plain size excluding it.
      - id: data
        size: '(major >= 4 ? ((len_raw >> 24 & 0x7f) << 21 | (len_raw >> 16 & 0x7f) << 14 | (len_raw >> 8 & 0x7f) << 7 | (len_raw & 0x7f)) - 4 : len_raw)'
        doc: Optional CRC and tag restrictions.
  id3v2_item:
    params:
      - id: major
        type: u1
    seq:
      - id: first
        type: u1
      - id: padding
        size-eos: true
        if: first == 0
        doc: Zero bytes reserved so the tag can grow without rewriting the audio.
      - id: frame
        type: id3v2_frame(major, first)
        if: first != 0
  id3v2_frame:
    params:
      - id: major
        type: u1
      - id: first
        type: u1
    seq:
      - id: id_rest
        type: str
        size: 'major <= 2 ? 2 : 3'
        encoding: ASCII
        doc: Frame ID after its first character, e.g. "IT2" of TIT2.
      - id: len_raw
        type:
          switch-on: 'major <= 2'
          cases:
            true: b24
            false: u4
        doc: Frame size excluding the header; syncsafe in ID3v2.4.
      - id: flags
        type: u2
        if: major >= 3
        doc: First byte status (discard on change, read-only), second byte format (grouping, compression, encryption...).
      - id: body
        size: 'len < _io.size - _io.pos ? len : _io.size - _io.pos'
        type:
          switch-on: kind
          cases:
            '"text"': id3v2_text
            '"url"': id3v2_url
            '"comm"': id3v2_comm
            '"apic"': id3v2_apic
            '"pic"': id3v2_pic
    instances:
      first_char:
        value: '[first].as<bytes>.to_s("ASCII")'
      id:
        value: first_char + id_rest
        doc: TIT2 title, TPE1 artist, TALB album, TRCK track, TCON genre, COMM comment, APIC picture, PRIV private...
      len:
        value: '(major >= 4 ? ((len_raw >> 24 & 0x7f) << 21 | (len_raw >> 16 & 0x7f) << 14 | (len_raw >> 8 & 0x7f) << 7 | (len_raw & 0x7f)) : len_raw)'
      is_packed:
        value: 'major >= 4 ? flags & 0x4f != 0 : major == 3 ? flags & 0xe0 != 0 : false'
        doc: Compressed, encrypted, grouped or unsynchronised frame data stays raw.
      kind:
        value: 'is_packed ? "raw" : (first_char == "T" or id == "WXXX" or id == "WXX") ? "text" : first_char == "W" ? "url" : (id == "COMM" or id == "USLT" or id == "COM" or id == "ULT") ? "comm" : id == "APIC" ? "apic" : id == "PIC" ? "pic" : "raw"'
  id3v2_text:
    doc: Text frames (T***) and WXXX; TXXX/WXXX put a description and terminator before the value.
    seq:
      - id: encoding
        type: u1
        enum: text_encoding
      - id: text
        size-eos: true
        type:
          switch-on: encoding
          cases:
            text_encoding::latin1: text_latin1
            text_encoding::utf16be: text_utf16be
            text_encoding::utf8: text_utf8
        doc: Encoded text; several values are separated by a terminator in 2.4. UTF-16 with BOM stays raw.
  id3v2_url:
    seq:
      - id: url
        type: str
        size-eos: true
        encoding: ISO-8859-1
  id3v2_comm:
    doc: COMM comment and USLT lyrics.
    seq:
      - id: encoding
        type: u1
        enum: text_encoding
      - id: language
        type: str
        size: 3
        encoding: ASCII
        doc: ISO 639-2 language code.
      - id: text
        size-eos: true
        doc: Short description, terminator, then the full text.
  id3v2_apic:
    seq:
      - id: encoding
        type: u1
        enum: text_encoding
      - id: mime_type
        type: strz
        encoding: ISO-8859-1
        doc: e.g. image/jpeg, image/png.
      - id: picture_type
        type: u1
        enum: picture_type
      - id: description
        type: id3v2_desc(encoding.to_i)
      - id: picture
        size-eos: true
        doc: The image file itself (JPEG, PNG...).
  id3v2_pic:
    doc: ID3v2.2 attached picture.
    seq:
      - id: encoding
        type: u1
        enum: text_encoding
      - id: image_format
        type: str
        size: 3
        encoding: ASCII
        doc: JPG or PNG.
      - id: picture_type
        type: u1
        enum: picture_type
      - id: description
        type: id3v2_desc(encoding.to_i)
      - id: picture
        size-eos: true
  id3v2_desc:
    doc: Terminated description; one zero byte for Latin-1/UTF-8, two for UTF-16.
    params:
      - id: encoding
        type: u1
    seq:
      - id: narrow
        type: strz
        encoding: ISO-8859-1
        if: encoding == 0 or encoding == 3
      - id: wide
        type: u2
        repeat: until
        repeat-until: _ == 0 or _io.eof
        if: encoding == 1 or encoding == 2
  text_latin1:
    seq:
      - id: value
        type: str
        size-eos: true
        encoding: ISO-8859-1
  text_utf8:
    seq:
      - id: value
        type: str
        size-eos: true
        encoding: UTF-8
  text_utf16be:
    seq:
      - id: value
        type: str
        size-eos: true
        encoding: UTF-16BE
  audio_stream:
    seq:
      - id: frames
        type: mpeg_frame
        repeat: until
        repeat-until: _io.size - _io.pos < 4
        if: _io.size >= 4
      - id: trailing
        size-eos: true
        doc: Bytes too short for a frame header.
  mpeg_frame:
    seq:
      - id: header
        type: mpeg_header
      - id: body
        size: 'header.is_valid ? (header.frame_len - 4 < _io.size - _io.pos ? header.frame_len - 4 : _io.size - _io.pos) : 0'
        type: mpeg_body
        doc: Rest of the frame; empty when the header is not valid (lost sync).
  mpeg_header:
    seq:
      - id: sync
        type: b11
        doc: All 11 bits set (0x7FF).
      - id: version
        type: b2
        enum: mpeg_version
      - id: layer
        type: b2
        enum: mpeg_layer
      - id: no_crc
        type: b1
        doc: 0 means a 16-bit CRC follows the header.
      - id: bitrate_index
        type: b4
        doc: Index into the bitrate table of this version and layer; 0 free format, 15 invalid.
      - id: sample_rate_index
        type: b2
        doc: 44100/48000/32000 Hz for MPEG-1, halved for MPEG-2, quartered for MPEG-2.5; 3 reserved.
      - id: padding
        type: b1
        doc: One extra slot (4 bytes in Layer I, 1 byte otherwise).
      - id: private_bit
        type: b1
      - id: channel_mode
        type: b2
        enum: channel_mode
      - id: mode_extension
        type: b2
        doc: Joint stereo only; which stereo tools are on.
      - id: copyright
        type: b1
      - id: original
        type: b1
      - id: emphasis
        type: b2
        enum: emphasis
    instances:
      is_valid:
        value: 'sync == 0x7ff and version != mpeg_version::reserved and layer != mpeg_layer::reserved and bitrate_index != 0 and bitrate_index != 15 and sample_rate_index != 3'
      is_v1:
        value: version == mpeg_version::mpeg1
      layer_num:
        value: '4 - layer.to_i'
        doc: 1, 2 or 3.
      kbps:
        value: 'not is_valid ? 0 : is_v1 ? (layer_num == 1 ? [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0][bitrate_index] : layer_num == 2 ? [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0][bitrate_index] : [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0][bitrate_index]) : (layer_num == 1 ? [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0][bitrate_index] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0][bitrate_index])'
        doc: Bitrate in kbit/s.
      sample_rate:
        value: 'not is_valid ? 0 : [44100, 48000, 32000, 0][sample_rate_index] / (is_v1 ? 1 : version == mpeg_version::mpeg2 ? 2 : 4)'
        doc: Hz.
      frame_len:
        value: 'not is_valid ? 4 : layer_num == 1 ? (12000 * kbps / sample_rate + (padding ? 1 : 0)) * 4 : (layer_num == 3 and not is_v1 ? 72000 : 144000) * kbps / sample_rate + (padding ? 1 : 0)'
        doc: Frame size in bytes including this header.
      side_info_len:
        value: 'layer_num != 3 ? 0 : is_v1 ? (channel_mode == channel_mode::mono ? 17 : 32) : (channel_mode == channel_mode::mono ? 9 : 17)'
        doc: Layer III side information size.
  mpeg_body:
    seq:
      - id: crc
        type: u2
        if: 'not _parent.header.no_crc and _io.size - _io.pos >= 2'
        doc: CRC-16 (polynomial 0x8005, init 0xFFFF) of header bytes 3-4 and the Layer III side information.
      - id: side_info
        size: _parent.header.side_info_len
        if: '_parent.header.side_info_len > 0 and _io.size - _io.pos >= _parent.header.side_info_len'
        doc: 'Layer III: main_data_begin (bit reservoir), granule sizes, Huffman tables, scale factor setup.'
      - id: main_data
        size-eos: true
        type: main_data
  main_data:
    seq:
      - id: data
        size-eos: true
        doc: Huffman-coded spectral data (Layer III) or quantised subband samples (Layer I/II).
    instances:
      vbr_magic:
        pos: 0
        type: str
        size: 4
        encoding: ASCII
        if: _io.size >= 8
      vbr:
        pos: 0
        type: xing_header
        if: '_io.size >= 8 and (vbr_magic == "Xing" or vbr_magic == "Info")'
        doc: Xing (VBR) or Info (CBR) header; usually only in the first frame, which then carries no audio.
  xing_header:
    seq:
      - id: magic
        type: str
        size: 4
        encoding: ASCII
      - id: flags
        type: u4
        doc: Bit 0 frame count, bit 1 byte count, bit 2 seek TOC, bit 3 quality.
      - id: num_frames
        type: u4
        if: 'flags & 1 != 0 and _io.size - _io.pos >= 4'
        doc: Audio frames in the stream, excluding this one.
      - id: num_bytes
        type: u4
        if: 'flags & 2 != 0 and _io.size - _io.pos >= 4'
        doc: Size of the audio stream.
      - id: toc
        size: 100
        if: 'flags & 4 != 0 and _io.size - _io.pos >= 100'
        doc: Byte position (/256 of the size) at each percent of the duration.
      - id: quality
        type: u4
        if: 'flags & 8 != 0 and _io.size - _io.pos >= 4'
        doc: Encoder quality indicator, 0 best to 100 worst.
      - id: lame
        type: lame_tag
        if: '_io.size - _io.pos >= 36'
  lame_tag:
    seq:
      - id: encoder
        type: str
        size: 9
        encoding: ASCII
        doc: Encoder name and version, e.g. "LAME3.100".
      - id: info
        size: 27
        doc: Revision, VBR method, replay gain, encoder delay and padding, music length and CRCs.
  id3v1_tag:
    seq:
      - id: magic
        contents: TAG
      - id: title
        type: strz
        size: 30
        encoding: ISO-8859-1
      - id: artist
        type: strz
        size: 30
        encoding: ISO-8859-1
      - id: album
        type: strz
        size: 30
        encoding: ISO-8859-1
      - id: year
        type: strz
        size: 4
        encoding: ISO-8859-1
      - id: comment
        type: strz
        size: 28
        encoding: ISO-8859-1
      - id: zero_or_comment
        type: u1
        doc: ID3v1.1 puts 0 here so the next byte is the track number.
      - id: track_or_comment
        type: u1
      - id: genre
        type: u1
        doc: Index into the fixed ID3v1 genre list. Programs such as FFmpeg write 255 when the genre is unknown.
    instances:
      is_v1_1:
        value: zero_or_comment == 0 and track_or_comment != 0
enums:
  mpeg_version:
    0: mpeg2_5
    1: reserved
    2: mpeg2
    3: mpeg1
  mpeg_layer:
    0: reserved
    1: layer3
    2: layer2
    3: layer1
  channel_mode:
    0: stereo
    1: joint_stereo
    2: dual_channel
    3: mono
  emphasis:
    0: none
    1: ms_50_15
    2: reserved
    3: ccitt_j17
  text_encoding:
    0: latin1
    1: utf16_bom
    2: utf16be
    3: utf8
  picture_type:
    0: other
    1: file_icon
    2: other_file_icon
    3: front_cover
    4: back_cover
    5: leaflet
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
    16: video_capture
    17: bright_coloured_fish
    18: illustration
    19: band_logo
    20: publisher_logo
