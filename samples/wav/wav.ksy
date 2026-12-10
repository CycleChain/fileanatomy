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
  `fmt ` describes the codec, `data` holds interleaved samples, `LIST`/INFO
  carries text metadata and `fact` the sample count of compressed audio.
  RF64/BW64 (ds64 64-bit sizes) is not covered.
doc-ref:
  - https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf
  - https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible
seq:
  - id: magic
    contents: RIFF
  - id: riff_size
    type: u4
    doc: Size of everything after this field (form type plus all chunks); file size minus 8.
  - id: form_type
    contents: WAVE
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
        doc: Four-character chunk ID, e.g. "fmt ", "data", "LIST", "fact".
      - id: len
        type: u4
        doc: Size of the chunk data, excluding this 8-byte header and the pad byte.
      - id: body
        size: len
        type:
          switch-on: id
          cases:
            '"fmt "': fmt_chunk
            '"LIST"': list_chunk
            '"fact"': fact_chunk
        doc: Chunk data; `data` and unknown chunks (cue, smpl, bext, iXML, id3, JUNK...) stay raw bytes.
      - id: pad
        size: 1
        if: len % 2 == 1 and not _io.eof
        doc: Odd-sized chunks get one pad byte to keep 2-byte alignment.
  fmt_chunk:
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
        doc: sample_rate * block_align.
      - id: block_align
        type: u2
        doc: Bytes in one sample frame (all channels).
      - id: bits_per_sample
        type: u2
      - id: cb_size
        type: u2
        if: not _io.eof
        doc: Bytes of codec-specific data that follow (WAVEFORMATEX only).
      - id: valid_bits_per_sample
        type: u2
        if: is_extensible
        doc: Bits actually used inside each container sample.
      - id: channel_mask
        type: u4
        if: is_extensible
        doc: Speaker positions; bit 0 front left, bit 1 front right, bit 2 centre...
      - id: sub_format
        type: guid
        if: is_extensible
      - id: extra
        size-eos: true
        doc: Any remaining codec-specific bytes.
    instances:
      is_extensible:
        value: format_tag == wave_format::extensible and cb_size >= 22 and _io.size >= 40
  guid:
    doc: KSDATAFORMAT_SUBTYPE GUID; its first two bytes are the real format tag.
    seq:
      - id: format_tag
        type: u2
        enum: wave_format
      - id: suffix
        size: 14
        doc: Fixed GUID tail 00 00 00 00 10 00 80 00 00 AA 00 38 9B 71.
  fact_chunk:
    seq:
      - id: sample_length
        type: u4
        doc: Number of samples per channel; required for non-PCM data.
      - id: extra
        size-eos: true
  list_chunk:
    seq:
      - id: list_type
        type: str
        size: 4
        encoding: ASCII
        doc: INFO holds text metadata; adtl holds cue point labels and notes.
      - id: subchunks
        type: subchunk
        repeat: eos
  subchunk:
    seq:
      - id: id
        type: str
        size: 4
        encoding: ASCII
        doc: For INFO, e.g. INAM title, IART artist, ISFT software, ICMT comment.
      - id: len
        type: u4
      - id: body
        size: len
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
