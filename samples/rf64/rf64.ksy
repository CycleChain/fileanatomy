meta:
  id: rf64
  title: RF64 and BW64 (WAVE audio with 64-bit sizes)
  file-extension:
    - wav
    - rf64
    - bw64
  xref:
    mime: audio/wav
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  WAVE audio that may pass 4 GiB. The file starts with RF64 (EBU Tech 3306) or
  BW64 (ITU-R BS.2088) in place of RIFF, and its first chunk is `ds64`, which
  holds 64-bit sizes. A 32-bit size of 0xFFFFFFFF means: take the size from
  ds64, `data_size` for the data chunk and the table for any other. All other
  chunks are those of WAV.

  Written to read real files too: a chunk that runs past the end of the file is
  cut there, a missing pad byte is noticed, and bytes appended after the outer
  chunk end up in `trailing`.
doc-ref:
  - https://tech.ebu.ch/docs/tech/tech3306v1_1.pdf
  - https://www.itu.int/rec/R-REC-BS.2088
  - https://tech.ebu.ch/docs/tech/tech3285.pdf
seq:
  - id: magic
    type: str
    size: 4
    encoding: ASCII
    valid:
      any-of: ['"RF64"', '"BW64"']
  - id: outer_size
    type: u4
    doc: 0xFFFFFFFF in a normal file; the size is then ds64.outer_size.
  - id: form_type
    contents: WAVE
  - id: ds64_id
    contents: ds64
  - id: len_ds64
    type: u4
    doc: 28 without table entries.
  - id: ds64
    type: ds64
    size: len_ds64
  - id: chunks
    type: chunk(_io.pos)
    repeat: until
    repeat-until: not _.next.is_chunk
    if: first.is_chunk
  - id: trailing
    size-eos: true
    doc: Fewer bytes than a chunk header takes, or data appended after the outer chunk.
instances:
  outer_len:
    value: 'outer_size == 0xffffffff ? ds64.outer_size : outer_size'
  outer_end:
    value: 'outer_len == 0 or outer_len > _io.size ? _io.size : outer_len + 8'
    doc: Offset where the outer chunk ends by its own size.
  first:
    type: chunk_peek(20 + len_ds64)
    pos: 0
types:
  ds64:
    seq:
      - id: outer_size
        type: u8
        doc: File size minus 8.
      - id: data_size
        type: u8
        doc: Size of the audio in the data chunk.
      - id: sample_count
        type: u8
        doc: RF64, the sample count that stands in for the one in `fact`. BW64, a dummy that is written as 0 and ignored.
      - id: num_entries
        type: u4
        if: _io.size >= 28
      - id: table
        type: ds64_entry
        repeat: expr
        repeat-expr: num_entries
        if: _io.size >= 28
      - id: rest
        size-eos: true
        doc: Room for more table entries.
  ds64_entry:
    seq:
      - id: id
        type: str
        size: 4
        encoding: ISO-8859-1
        doc: The chunk this size belongs to.
      - id: size
        type: u8
  table_search:
    doc: The first table entry for a chunk ID, from entry `i` on; `len` is 0xFFFFFFFF when there is none.
    params:
      - id: i
        type: u4
      - id: id
        type: str
    instances:
      in_table:
        value: _root.len_ds64 >= 28 and i < _root.ds64.num_entries
      is_hit:
        value: in_table and _root.ds64.table[i].id == id
      others:
        type: table_search(i + 1, id)
        pos: 0
        if: in_table and not is_hit
      len:
        value: 'is_hit ? _root.ds64.table[i].size : in_table ? others.len.as<u8> : 0xffffffff'
  chunk_peek:
    doc: Looks at the chunk header at an offset without reading on.
    params:
      - id: ofs
        type: u8
    instances:
      fits:
        value: ofs + 8 <= _io.size
      id:
        pos: ofs
        type: str
        size: 4
        encoding: ISO-8859-1
        if: fits
      len32:
        pos: ofs + 4
        type: u4
        if: fits
      search:
        type: table_search(0, id)
        pos: 0
        if: fits and len32 == 0xffffffff and id != "data"
      len:
        value: 'len32 != 0xffffffff ? len32 : id != "data" ? search.len.as<u8> : is_open ? _io.size - ofs - 8 : _root.ds64.data_size'
        if: fits
        doc: The size of the data, taken from ds64 when the 32-bit field says so.
      is_open:
        value: _root.ds64.data_size == 0 and _root.ds64.outer_size == 0
        doc: A program that wrote a stream left ds64 empty; the audio runs to the end of the file.
      is_whole:
        value: fits and ofs + 8 + len <= _io.size
      is_chunk:
        value: fits and (is_whole or ofs < _root.outer_end or id == "data")
        doc: |
          Past the end of the outer chunk only a chunk that fits the file counts;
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
        type: u8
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
          description and timestamps; `chna` the ADM IDs of the tracks; `axml` XML
          text, usually ADM; `iXML` production metadata; `id3 ` an ID3
          tag; `JUNK` and `PAD ` filler. Readers skip an ID they do not know.
      - id: len
        type: u4
        doc: |
          Size of the chunk data, excluding this 8-byte header and the pad byte.
          0xFFFFFFFF means that the size is in ds64.
      - id: body
        size: len_body
        type:
          switch-on: 'len_body < len_min ? "" : id'
          cases:
            '"fmt "': fmt_chunk
            '"LIST"': list_chunk
            '"fact"': fact_chunk
            '"bext"': bext_chunk
            '"chna"': chna_chunk
            '"axml"': xml_text
        doc: Chunk data; `data` and all other chunks stay raw bytes.
      - id: pad
        size: 1
        if: has_pad
        doc: Odd-sized chunks get one pad byte to keep 2-byte alignment.
    instances:
      here:
        type: chunk_peek(ofs)
        pos: 0
      len_body:
        value: 'here.is_whole ? here.len : _io.size - ofs - 8'
        doc: Data size, cut at the end of the file.
      len_min:
        value: 'id == "fmt " ? 16 : id == "bext" ? 602 : id == "data" ? 0 : 4'
        doc: Bytes a decoded chunk needs at least; a shorter one stays raw.
      after:
        type: chunk_peek(ofs + 8 + len_body)
        pos: 0
        doc: What stands right after the data.
      has_pad:
        value: here.len % 2 == 1 and ofs + 8 + len_body < _io.size and not after.is_known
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
        doc: Number of samples per channel; 0xFFFFFFFF means ds64.sample_count.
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
  chna_chunk:
    doc: ITU-R BS.2088, links tracks to IDs of the Audio Definition Model (ADM).
    seq:
      - id: num_tracks
        type: u2
      - id: num_uids
        type: u2
        doc: Entries in use; the rest are zero.
      - id: entries
        type: chna_entry
        repeat: expr
        repeat-expr: (_io.size - 4) / 40
      - id: extra
        size-eos: true
  chna_entry:
    seq:
      - id: track_index
        type: u2
        doc: Track in the data chunk, counted from 1; 0 in an unused entry.
      - id: uid
        type: strz
        size: 12
        encoding: ASCII
      - id: track_format
        type: strz
        size: 14
        encoding: ASCII
      - id: pack_format
        type: strz
        size: 11
        encoding: ASCII
      - id: pad
        size: 1
  xml_text:
    seq:
      - id: value
        type: str
        size-eos: true
        encoding: UTF-8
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
