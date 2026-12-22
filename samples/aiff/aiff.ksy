meta:
  id: aiff
  title: AIFF and AIFF-C (Audio Interchange File Format)
  file-extension:
    - aif
    - aiff
    - aifc
  xref:
    mime: audio/aiff
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  Sound in an EA IFF 85 container: a 12-byte FORM header followed by big-endian
  chunks (ID, size, data, one pad byte when the size is odd). `COMM` describes
  the sound, `SSND` holds it; markers, loops, comments and names have chunks of
  their own. Form type AIFC (AIFF-C) adds `FVER` and a compression type.

  A chunk that runs past the end of the file is cut there, and bytes after the
  end of the FORM chunk end up in `trailing`.
doc-ref:
  - https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/AIFF/Docs/AIFF-1.3.pdf
  - https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/AIFF/Docs/AIFF-C.9.26.91.pdf
seq:
  - id: magic
    contents: FORM
  - id: form_size
    type: u4
    doc: Size of everything after this field; file size minus 8. A program that writes a stream leaves 0.
  - id: form_type
    type: u4
    enum: form_type
  - id: chunks
    type: chunk
    repeat: until
    repeat-until: _io.size - _io.pos < 8 or _io.pos >= form_end
    if: _io.size >= 20
  - id: trailing
    size-eos: true
    doc: Fewer bytes than a chunk header takes, or data appended after the FORM chunk.
instances:
  form_end:
    value: 'form_size == 0 ? _io.size : form_size + 8'
    doc: Offset where the FORM chunk ends by its own size.
enums:
  form_type:
    0x41494646: aiff
    0x41494643: aifc
  play_mode:
    0: no_loop
    1: forward
    2: forward_backward
types:
  chunk:
    seq:
      - id: id
        type: str
        size: 4
        encoding: ISO-8859-1
        doc: |
          Four-character chunk ID. `COMM` format, `SSND` sound, `FVER` AIFF-C
          version, `MARK` markers, `INST` instrument and loops, `COMT` comments,
          `NAME`, `AUTH`, `(c) ` and `ANNO` text, `MIDI` MIDI data, `AESD` channel
          status, `APPL` application data, `SAXL` decoder state, `CHAN` channel
          layout, `ID3 ` an ID3v2 tag. Readers skip an ID they do not know.
      - id: len
        type: u4
        doc: Size of the chunk data, excluding this 8-byte header and the pad byte.
      - id: body
        size: len_body
        type:
          switch-on: 'len_body < len_min ? "" : id'
          cases:
            '"FVER"': fver_chunk
            '"COMM"': comm_chunk
            '"SSND"': ssnd_chunk
            '"MARK"': mark_chunk
            '"INST"': inst_chunk
            '"COMT"': comt_chunk
            '"NAME"': text_chunk
            '"AUTH"': text_chunk
            '"(c) "': text_chunk
            '"ANNO"': text_chunk
            '"APPL"': appl_chunk
      - id: pad
        size: 1
        if: len % 2 == 1 and not _io.eof
        doc: Odd-sized chunks get one pad byte to keep 2-byte alignment.
    instances:
      len_body:
        value: '_io.size - ofs_body < len ? _io.size - ofs_body : len'
        doc: Data size, cut at the end of the file.
      ofs_body:
        value: _io.pos
      len_min:
        value: 'id == "COMM" ? 18 : id == "SSND" ? 8 : id == "INST" ? 20 : id == "FVER" or id == "APPL" ? 4 : id == "MARK" or id == "COMT" ? 2 : 0'
        doc: Bytes a decoded chunk needs at least; a shorter one stays raw.
  extended:
    doc: 80-bit extended float; the value is mantissa × 2^(exponent − 16383 − 63).
    seq:
      - id: sign
        type: b1
      - id: exponent
        type: b15
        doc: Biased by 16383.
      - id: mantissa
        type: u8
        doc: 64 bits; the top bit is the integer part.
  pstring:
    doc: Pascal string, padded so that length byte, text and pad byte are an even total.
    seq:
      - id: len
        type: u1
      - id: text
        type: str
        size: len
        encoding: UTF-8
      - id: pad
        size: 1
        if: len % 2 == 0 and not _io.eof
  fver_chunk:
    seq:
      - id: timestamp
        type: u4
        doc: 0xA2805140, the one version the AIFF-C draft defines; seconds since 1904-01-01.
  comm_chunk:
    seq:
      - id: num_channels
        type: u2
      - id: num_sample_frames
        type: u4
        doc: Frames in the sound data; for packet codecs such as ima4, packets.
      - id: sample_size
        type: u2
        doc: Bits per sample, 1 to 32 for PCM; for compressed sound, the size before compression.
      - id: sample_rate
        type: extended
      - id: compression_type
        type: str
        size: 4
        encoding: ISO-8859-1
        if: _root.form_type == form_type::aifc and _io.size >= 22
        doc: |
          `NONE` and `twos` big-endian PCM, `sowt` little-endian PCM, `fl32` and
          `fl64` floats, `ulaw`, `alaw`, `ima4` IMA ADPCM, `MAC3` and `MAC6` MACE.
      - id: compression_name
        type: pstring
        if: _root.form_type == form_type::aifc and _io.size >= 23
      - id: extra
        size-eos: true
  ssnd_chunk:
    seq:
      - id: ofs_first_frame
        type: u4
        doc: Bytes to skip before the first frame.
      - id: block_size
        type: u4
        doc: Size of the blocks the sound is aligned to; 0 when it is not aligned.
      - id: sound_data
        size-eos: true
        doc: The unused offset bytes, the frames that COMM counts and any unused bytes after them.
  mark_chunk:
    seq:
      - id: num_markers
        type: u2
      - id: markers
        type: marker
        repeat: expr
        repeat-expr: num_markers
      - id: extra
        size-eos: true
  marker:
    seq:
      - id: id
        type: u2
        doc: Positive and unique in the file; loops and comments refer to it.
      - id: position
        type: u4
        doc: In sample frames; the marker lies just before that frame.
      - id: name
        type: pstring
  inst_chunk:
    seq:
      - id: base_note
        type: u1
        doc: MIDI note at which the sound plays unchanged; middle C is 60.
      - id: detune
        type: s1
        doc: Hundredths of a semitone, -50 to 50.
      - id: low_note
        type: u1
      - id: high_note
        type: u1
      - id: low_velocity
        type: u1
      - id: high_velocity
        type: u1
      - id: gain
        type: s2
        doc: Decibels.
      - id: sustain_loop
        type: loop
      - id: release_loop
        type: loop
      - id: extra
        size-eos: true
  loop:
    seq:
      - id: play_mode
        type: u2
        enum: play_mode
      - id: begin_marker
        type: u2
      - id: end_marker
        type: u2
  comt_chunk:
    seq:
      - id: num_comments
        type: u2
      - id: comments
        type: comment
        repeat: expr
        repeat-expr: num_comments
      - id: extra
        size-eos: true
  comment:
    seq:
      - id: timestamp
        type: u4
        doc: Seconds since 1904-01-01 00:00; 0 when not set.
      - id: marker
        type: u2
        doc: Marker the comment is about, or 0.
      - id: len_text
        type: u2
      - id: text
        type: str
        size: len_text
        encoding: UTF-8
      - id: pad
        size: 1
        if: len_text % 2 == 1 and not _io.eof
  text_chunk:
    seq:
      - id: text
        type: str
        size-eos: true
        encoding: UTF-8
  appl_chunk:
    seq:
      - id: signature
        type: str
        size: 4
        encoding: ISO-8859-1
        doc: Names the application; with `pdos` and `stoc` its name follows as a Pascal string.
      - id: data
        size-eos: true
