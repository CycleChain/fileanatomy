meta:
  id: pdf
  title: PDF (Portable Document Format)
  file-extension:
    - pdf
  xref:
    mime: application/pdf
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  A PDF file is text-structured: a "%PDF-x.y" header line, an optional
  binary-marker comment, a body of indirect objects ("N G obj ... endobj",
  some carrying a "stream ... endstream" payload), a cross-reference section
  giving the byte offset of every object, a trailer dictionary, and finally
  "startxref", the offset of that section, and "%%EOF".

  Kaitai cannot tokenize the body, so it is kept as raw bytes, and the file is
  read the way a PDF reader starts: from the end. The last "startxref" gives the
  offset of the newest cross-reference section. A classic table is read entry by
  entry, and every in-use entry leads to its object header; of a cross-reference
  stream (PDF 1.5+) the object header and the dictionary are read, its compressed
  entries are not. /Prev and /XRefStm in the dictionary lead to the other
  sections, so all of an updated or linearized file can be followed.

  Written to read real files too: line ends may be LF, CR or CR LF, white space
  may stand before a section, and table entries of 19 bytes are accepted.
doc-ref: https://pdfa.org/resource/iso-32000-pdf/
seq:
  - id: header
    type: file_header
  - id: body
    size-eos: true
    doc: Indirect objects, streams, xref sections and trailers, as raw bytes.
instances:
  tail:
    pos: 0
    type: find(_io.size - 9, -1, "startxref", "startxref")
    doc: Searches backwards from the end of the file for the last "startxref".
  startxref:
    pos: tail.ofs
    type: startxref
    if: tail.is_found
  xref:
    pos: startxref.xref_offset.value
    type: xref_section
    if: tail.is_found and startxref.xref_offset.value < _io.size
    doc: The newest cross-reference section, the one a reader opens first.
types:
  byte_at:
    doc: Looks at the byte at an offset without reading on.
    params:
      - id: ofs
        type: s8
    instances:
      byte:
        pos: ofs
        type: u1
        if: ofs < _io.size
      code:
        value: 'ofs < _io.size ? byte : -1'
      is_digit:
        value: code >= 0x30 and code <= 0x39
      is_space:
        value: code == 0x20 or code == 0x0a or code == 0x0d or code == 0x09 or code == 0x0c or code == 0
      ends_line:
        value: code == 0x0a or code == 0x0d or code == -1
  spaces:
    doc: White space, possibly none (NUL, tab, LF, form feed, CR, space).
    seq:
      - id: scan
        type: byte_at(_io.pos + _index)
        repeat: until
        repeat-until: not _.is_space
      - id: raw
        size: scan.size - 1
  decimal:
    doc: An unsigned decimal number; white space in front of it is skipped.
    seq:
      - id: lead
        type: spaces
      - id: scan
        type: byte_at(_io.pos + _index)
        repeat: until
        repeat-until: not _.is_digit
      - id: digits
        type: str
        size: scan.size - 1
        encoding: ASCII
    instances:
      value:
        value: 'digits.length > 0 ? digits.to_i : 0'
  line:
    seq:
      - id: scan
        type: byte_at(_io.pos + _index)
        repeat: until
        repeat-until: _.ends_line
      - id: text
        type: str
        size: scan.size - 1
        encoding: ISO-8859-1
      - id: cr
        size: 1
        if: scan.last.code == 0x0d
      - id: after_cr
        type: byte_at(_io.pos)
      - id: lf
        size: 1
        if: after_cr.code == 0x0a
  word_at:
    doc: Compares the bytes at an offset with a word, and with a second one that stops the search.
    params:
      - id: ofs
        type: s8
      - id: word
        type: str
      - id: stop
        type: str
    instances:
      text:
        pos: ofs
        type: str
        size: word.length
        encoding: ISO-8859-1
        if: ofs >= 0 and ofs + word.length <= _io.size
      stop_text:
        pos: ofs
        type: str
        size: stop.length
        encoding: ISO-8859-1
        if: ofs >= 0 and ofs + stop.length <= _io.size
      is_found:
        value: ofs >= 0 and ofs + word.length <= _io.size and text == word
      is_stop:
        value: ofs < 0 or ofs + stop.length > _io.size or stop_text == stop
  find:
    doc: |
      Kaitai has no text search, so a word is looked for one offset after the
      other, for at most 64 KiB.
    params:
      - id: start
        type: s8
      - id: step
        type: s4
        doc: 1 searches forwards, -1 backwards.
      - id: word
        type: str
      - id: stop
        type: str
        doc: The search ends at this word.
    seq:
      - id: tries
        type: word_at(start + step * _index, word, stop)
        repeat: until
        repeat-until: _.is_found or _.is_stop or _index == 65535
    instances:
      is_found:
        value: tries.last.is_found
      ofs:
        value: tries.last.ofs
        doc: Where the word starts, or where the search ended.
  file_header:
    seq:
      - id: magic
        contents: '%PDF-'
      - id: version
        type: line
        doc: Declared version, e.g. "1.7". The catalog's /Version can raise it.
      - id: marker_start
        type: byte_at(_io.pos)
      - id: marker_next
        type: byte_at(_io.pos + 1)
      - id: binary_marker
        type: line
        if: marker_start.code == 0x25 and marker_next.code >= 0x80
        doc: |
          A comment line ("%" plus at least four bytes above 127) that makes
          transfer tools treat the file as binary.
  startxref:
    doc: The last lines of the file.
    seq:
      - id: keyword
        contents: startxref
      - id: xref_offset
        type: decimal
        doc: Byte offset of the newest cross-reference section.
      - id: after_offset
        type: spaces
      - id: eof_marker
        type: line
        doc: Should read "%%EOF".
  object_head:
    doc: '"N G obj", the start of an indirect object.'
    seq:
      - id: object_number
        type: decimal
      - id: generation
        type: decimal
      - id: before_keyword
        type: spaces
      - id: keyword
        type: str
        size: '_io.size - _io.pos < 3 ? _io.size - _io.pos : 3'
        encoding: ISO-8859-1
    instances:
      is_object:
        value: object_number.digits.length > 0 and generation.digits.length > 0 and keyword == "obj"
  xref_section:
    doc: What "startxref", /Prev and /XRefStm point to, a table or a stream object.
    seq:
      - id: lead
        type: spaces
        doc: Readers skip white space before the section.
      - id: first
        type: byte_at(_io.pos)
      - id: table
        type: xref_table
        if: is_table
      - id: stream
        type: xref_stream
        if: first.is_digit
    instances:
      is_table:
        value: first.code == 0x78
        doc: The "x" of "xref"; a stream object starts with its number.
  xref_table:
    doc: |
      Classic cross-reference table: the "xref" keyword, then subsections
      each starting with "first count" and holding count entries, then the
      trailer dictionary.
    seq:
      - id: keyword
        contents: xref
      - id: after_keyword
        type: spaces
      - id: first
        type: byte_at(_io.pos)
      - id: subsections
        type: xref_subsection
        repeat: until
        repeat-until: not _.after.is_digit
        if: first.is_digit
      - id: trailer
        type: trailer
        if: 'first.is_digit ? subsections.last.after.code == 0x74 : first.code == 0x74'
  xref_subsection:
    seq:
      - id: first_object
        type: decimal
        doc: Object number of the first entry.
      - id: count
        type: decimal
        doc: Number of entries.
      - id: after_count
        type: spaces
      - id: line_end
        type: byte_at(_io.pos + 18)
      - id: next_entry
        type: byte_at(_io.pos + 19)
      - id: entries
        type: xref_entry(first_object.value + _index, len_entry)
        repeat: expr
        repeat-expr: 'max_entries < count.value ? max_entries : count.value'
      - id: after_entries
        type: spaces
      - id: after
        type: byte_at(_io.pos)
    instances:
      len_entry:
        value: |
          line_end.code != -1 and line_end.ends_line and (next_entry.is_digit or next_entry.code == 0x74) ? 19 : 20
        doc: |
          20 by the specification. Some writers end the entries with one byte
          instead of two, and readers accept those 19-byte entries.
      max_entries:
        value: (_io.size - line_end.ofs + 18) / len_entry
        doc: Entries that fit before the end of the file; a wrong count cannot run past it.
  xref_entry:
    doc: One entry, "oooooooooo ggggg n" plus an end-of-line.
    params:
      - id: object_number
        type: u4
      - id: len_entry
        type: u4
    seq:
      - id: offset
        type: str
        size: 10
        encoding: ISO-8859-1
        doc: For "n" entries, byte offset of the object; for "f", the next free object number.
      - id: sep1
        size: 1
      - id: generation
        type: str
        size: 5
        encoding: ISO-8859-1
      - id: sep2
        size: 1
      - id: kind
        type: u1
        enum: entry_kind
      - id: eol
        size: len_entry - 18
        doc: '" \n", " \r" or "\r\n"; one byte in 19-byte entries.'
    instances:
      is_missing:
        value: kind == entry_kind::in_use and offset == "0000000000"
        doc: |
          Some writers list objects they never wrote at offset 0; readers take
          those as missing.
      object:
        pos: offset.to_i
        type: object_head
        if: kind == entry_kind::in_use and not is_missing and offset.to_i < _io.size
        doc: What stands at the offset.
      is_valid:
        value: |
          kind != entry_kind::in_use or is_missing or (offset.to_i < _io.size and object.is_object
          and object.object_number.value == object_number and object.generation.value == generation.to_i)
        doc: Whether an in-use entry really leads to its object.
    enums:
      entry_kind:
        0x6e: in_use
        0x66: free
  trailer:
    seq:
      - id: keyword
        contents: trailer
      - id: lead
        type: spaces
      - id: dictionary
        type: dictionary("startxref")
        doc: /Size, /Root, /Info, /ID, /Encrypt, /Prev, /XRefStm.
  xref_stream:
    doc: |
      Cross-reference stream (PDF 1.5+): a stream object whose dictionary also
      holds the trailer entries. /W gives the field widths of an entry, /Index
      the object numbers; the entries are usually compressed.
    seq:
      - id: head
        type: object_head
      - id: lead
        type: spaces
      - id: dictionary
        type: dictionary("stream")
        if: head.is_object
  dictionary:
    params:
      - id: end_word
        type: str
        doc: Keyword that follows the dictionary.
    seq:
      - id: end
        type: find(_io.pos, 1, end_word, end_word)
      - id: prev_key
        type: find(_io.pos, 1, "/Prev", end_word)
      - id: xref_stm_key
        type: find(_io.pos, 1, "/XRefStm", end_word)
      - id: text
        type: str
        size: end.ofs - _io.pos
        encoding: ISO-8859-1
        doc: The dictionary as text, up to the keyword that follows it.
    instances:
      prev:
        pos: prev_key.ofs + 5
        type: decimal
        if: prev_key.is_found
        doc: Offset of the section before this one.
      prev_section:
        pos: prev.value
        type: xref_section
        if: prev_key.is_found and prev.value < _io.size
      xref_stm:
        pos: xref_stm_key.ofs + 8
        type: decimal
        if: xref_stm_key.is_found
        doc: |
          Offset of a cross-reference stream for the objects an older reader
          cannot find (hybrid file); read before /Prev.
      xref_stm_section:
        pos: xref_stm.value
        type: xref_section
        if: xref_stm_key.is_found and xref_stm.value < _io.size
