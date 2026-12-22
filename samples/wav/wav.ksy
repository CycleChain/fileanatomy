meta:
  id: wav
  title: WAV (RIFF WAVE audio)
  file-extension:
    - wav
    - wave
  xref:
    mime: audio/wav
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  Waveform audio in a RIFF container: a 12-byte RIFF header followed by
  little-endian chunks (ID, size, data, one pad byte when the size is odd).
  `fmt ` describes the codec, `data` holds the audio, `LIST`/INFO carries text
  metadata and `fact` the sample count of compressed audio.

  Written to read real files too: a chunk that runs past the end of the file is
  cut there, a missing pad byte is noticed, and bytes appended after the RIFF
  chunk end up in `trailing`. RF64 and BW64 have a definition of their own.
doc-ref:
  - https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf
  - https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible
  - https://tech.ebu.ch/docs/tech/tech3285.pdf
seq:
  - id: magic
    contents: RIFF
  - id: riff_size
    type: u4
    doc: |
      Size of everything after this field (form type plus all chunks); file size
      minus 8. 0 or 0xFFFFFFFF is left by programs that write a stream and
      cannot go back to fill it in.
  - id: form_type
    contents: WAVE
  - id: chunks
    type: chunk(_io.pos)
    repeat: until
    repeat-until: not _.next.is_chunk
    if: first.is_chunk
  - id: trailing
    size-eos: true
    doc: Fewer bytes than a chunk header takes, or data appended after the RIFF chunk.
instances:
  riff_end:
    value: 'riff_size == 0 or riff_size == 0xffffffff ? _io.size : riff_size + 8'
    doc: Offset where the RIFF chunk ends by its own size.
  first:
    type: chunk_peek(12)
    pos: 12
types:
  chunk_peek:
    doc: Looks at the chunk header at an offset without reading on.
    params:
      - id: ofs
        type: u4
    instances:
      fits:
        value: ofs + 8 <= _io.size
      id:
        pos: ofs
        type: str
        size: 4
        encoding: ISO-8859-1
        if: fits
      len:
        pos: ofs + 4
        type: u4
        if: fits
      is_whole:
        value: fits and ofs + 8 + len <= _io.size
      is_chunk:
        value: fits and (is_whole or ofs < _root.riff_end or id == "data")
        doc: |
          Past the end of the RIFF chunk only a chunk that fits the file counts;
          audio that runs past the end is a file cut short.
      is_known:
        value: |
          is_whole and (id == "fmt " or id == "data" or id == "LIST" or id == "fact"
          or id == "cue " or id == "smpl" or id == "bext" or id == "iXML"
          or id == "id3 " or id == "JUNK" or id == "PAD " or id == "ds64" or id == "chna"
          or id == "axml" or id == "bxml" or id == "sxml" or id == "r64m")
  chunk:
    params:
      - id: ofs
        type: u4
        doc: Offset of this chunk in the file.
    seq:
      - id: id
        type: str
        size: 4
        encoding: ISO-8859-1
        doc: |
          Four-character chunk ID. `fmt ` codec, channels, sample rate; `data` the
          audio; `LIST` metadata; `fact` sample count; `cue ` marked positions;
          `smpl` sampler settings (MIDI note, loops); `bext` Broadcast Wave
          description and timestamps; `iXML` production metadata; `id3 ` an ID3
          tag; `JUNK` and `PAD ` filler. Readers skip an ID they do not know.
      - id: len
        type: u4
        doc: |
          Size of the chunk data, excluding this 8-byte header and the pad byte.
          0xFFFFFFFF in `data` means the size was not known (stream): the audio
          runs to the end of the file.
      - id: body
        size: len_body
        type:
          switch-on: 'len_body < len_min ? "" : id'
          cases:
            '"fmt "': fmt_chunk
            '"LIST"': list_chunk
            '"fact"': fact_chunk
            '"bext"': bext_chunk
        doc: Chunk data; `data` and all other chunks stay raw bytes.
      - id: pad
        size: 1
        if: has_pad
        doc: Odd-sized chunks get one pad byte to keep 2-byte alignment.
    instances:
      len_body:
        value: 'ofs + 8 + len > _io.size ? _io.size - ofs - 8 : len'
        doc: Data size, cut at the end of the file.
      len_min:
        value: 'id == "fmt " ? 16 : id == "bext" ? 602 : id == "data" ? 0 : 4'
        doc: Bytes a decoded chunk needs at least; a shorter one stays raw.
      after:
        type: chunk_peek(ofs + 8 + len_body)
        pos: 0
        doc: What stands right after the data.
      has_pad:
        value: len % 2 == 1 and ofs + 8 + len_body < _io.size and not after.is_known
        doc: Some writers leave the pad byte out; then the next chunk starts at once.
      next:
        type: 'chunk_peek(ofs + 8 + len_body + (has_pad ? 1 : 0))'
        pos: 0
  fmt_chunk:
    doc: WAVEFORMAT (16 bytes), WAVEFORMATEX (18 and up) or WAVEFORMATEXTENSIBLE (40).
    seq:
      - id: format_tag
        type: u2
        enum: wave_format
        doc: Codec of the data chunk; 0xFFFE means the real codec is in sub_format.
      - id: channels
        type: u2
        doc: 1 mono, 2 stereo; samples of all channels are interleaved.
      - id: sample_rate
        type: u4
        doc: Samples per second per channel (Hz).
      - id: byte_rate
        type: u4
        doc: Average bytes per second; for PCM, sample_rate * block_align.
      - id: block_align
        type: u2
        doc: Bytes in one sample frame (all channels), or in one block of ADPCM.
      - id: bits_per_sample
        type: u2
      - id: cb_size
        type: u2
        if: _io.size >= 18
        doc: Bytes of codec-specific data that follow.
      - id: extensible
        type: extension
        if: is_extensible
      - id: samples_per_block
        type: u2
        if: is_adpcm and cb_size >= 2 and _io.size >= 20
        doc: Samples per channel that one ADPCM block decodes to.
      - id: extra
        size-eos: true
        doc: Any remaining codec-specific bytes.
    instances:
      is_extensible:
        value: format_tag == wave_format::extensible and _io.size >= 40 and cb_size >= 22
      is_adpcm:
        value: (format_tag == wave_format::ms_adpcm or format_tag == wave_format::ima_adpcm) and _io.size >= 18
      codec:
        value: 'is_extensible ? extensible.sub_format.format_tag : format_tag'
        doc: The real format tag; for WAVE_FORMAT_EXTENSIBLE only when sub_format.is_format_tag.
  extension:
    seq:
      - id: valid_bits_per_sample
        type: u2
        doc: Bits of precision inside each sample; at most bits_per_sample.
      - id: channel_mask
        type: channel_mask
      - id: sub_format
        type: guid
  channel_mask:
    doc: |
      Speaker of each channel, one bit per speaker; channels are stored in bit
      order, starting from the least significant bit.
    seq:
      - id: value
        type: u4
    instances:
      front_left:
        value: value & 0x1 != 0
      front_right:
        value: value & 0x2 != 0
      front_center:
        value: value & 0x4 != 0
      low_frequency:
        value: value & 0x8 != 0
      back_left:
        value: value & 0x10 != 0
      back_right:
        value: value & 0x20 != 0
      front_left_of_center:
        value: value & 0x40 != 0
      front_right_of_center:
        value: value & 0x80 != 0
      back_center:
        value: value & 0x100 != 0
      side_left:
        value: value & 0x200 != 0
      side_right:
        value: value & 0x400 != 0
      top_center:
        value: value & 0x800 != 0
      top_front_left:
        value: value & 0x1000 != 0
      top_front_center:
        value: value & 0x2000 != 0
      top_front_right:
        value: value & 0x4000 != 0
      top_back_left:
        value: value & 0x8000 != 0
      top_back_center:
        value: value & 0x10000 != 0
      top_back_right:
        value: value & 0x20000 != 0
  guid:
    doc: |
      KSDATAFORMAT_SUBTYPE GUID. When it stands for a format tag, its first two
      bytes are that tag and the rest is fixed.
    seq:
      - id: format_tag
        type: u2
        enum: wave_format
      - id: suffix
        size: 14
    instances:
      is_format_tag:
        value: suffix == [0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]
  fact_chunk:
    seq:
      - id: sample_length
        type: u4
        doc: Number of samples per channel; required for non-PCM data.
      - id: extra
        size-eos: true
  bext_chunk:
    doc: Broadcast Wave extension, EBU Tech 3285. Texts end with a NUL when they are shorter than their field.
    seq:
      - id: description
        type: strz
        size: 256
        encoding: ISO-8859-1
      - id: originator
        type: strz
        size: 32
        encoding: ISO-8859-1
      - id: originator_reference
        type: strz
        size: 32
        encoding: ISO-8859-1
      - id: origination_date
        type: strz
        size: 10
        encoding: ISO-8859-1
      - id: origination_time
        type: strz
        size: 8
        encoding: ISO-8859-1
      - id: time_reference
        type: u8
        doc: First sample, counted in samples since midnight.
      - id: version
        type: u2
      - id: umid
        size: 64
        if: version >= 1
        doc: SMPTE Unique Material Identifier; zero when there is none.
      - id: loudness
        type: loudness
        if: version >= 2
      - id: reserved
        size: 602 - _io.pos
      - id: coding_history
        type: str
        size-eos: true
        encoding: ISO-8859-1
        doc: One line per coding step.
  loudness:
    doc: Values times 100; 0x7FFF means not used.
    seq:
      - id: integrated
        type: s2
        doc: LUFS
      - id: range
        type: s2
        doc: LU
      - id: max_true_peak
        type: s2
        doc: dBTP
      - id: max_momentary
        type: s2
        doc: LUFS
      - id: max_short_term
        type: s2
        doc: LUFS
  list_chunk:
    seq:
      - id: list_type
        type: str
        size: 4
        encoding: ASCII
        doc: INFO holds text metadata; adtl holds cue point labels and notes.
      - id: subchunks
        type: subchunk
        repeat: until
        repeat-until: _io.size - _io.pos < 8
        if: _io.size - _io.pos >= 8
      - id: rest
        size-eos: true
        doc: Bytes after the last complete sub-chunk.
  subchunk:
    seq:
      - id: id
        type: str
        size: 4
        encoding: ASCII
        doc: |
          For INFO: INAM title, IART artist, IPRD album, ICMT comment, ICRD creation
          date, IGNR genre, ISFT software, ICOP copyright, IENG engineer, ITRK track.
      - id: len
        type: u4
        doc: Size of the data, excluding this header and the pad byte.
      - id: body
        size: '_io.size - _io.pos < len ? _io.size - _io.pos : len'
        type:
          switch-on: _parent.list_type
          cases:
            '"INFO"': info_text
      - id: pad
        size: 1
        if: len % 2 == 1 and not _io.eof
  info_text:
    seq:
      - id: value
        type: str
        size-eos: true
        terminator: 0
        encoding: UTF-8
        doc: Zero-terminated text.
enums:
  wave_format:
    0x0001: pcm
    0x0002: ms_adpcm
    0x0003: ieee_float
    0x0006: alaw
    0x0007: mulaw
    0x0011: ima_adpcm
    0x0055: mpeg_layer3
    0xfffe: extensible
