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
  some carrying a "stream ... endstream" payload), a cross-reference table
  ("xref") giving the byte offset of every object, a trailer dictionary, and
  finally "startxref", the offset of that table, and "%%EOF".

  Kaitai cannot tokenize the body (keywords are multi-byte and streams hold
  raw binary), so the body is kept as raw bytes. The file is instead read the
  way a PDF reader starts: from the end. The last lines give the startxref
  offset; at that offset a classic xref table is parsed, its subsections and
  20-byte entries, and every in-use entry points at its object header.
  Files saved with incremental updates repeat xref/trailer sections; only
  the last one (the one startxref names) is followed here. Cross-reference
  streams (PDF 1.5+) are recognised but their compressed content is not decoded.
doc-ref: https://pdfa.org/resource/iso-32000-pdf/
seq:
  - id: header
    type: file_header
  - id: body
    size-eos: true
    doc: Indirect objects, streams, xref sections and trailers, as raw bytes.
instances:
  tail:
    pos: '_io.size > 1024 ? _io.size - 1024 : 0'
    size-eos: true
    type: lines
    doc: |
      The last 1024 bytes split into lines; the first line may be cut.
      Lines ending in LF or CRLF are assumed.
  eof_line_index:
    value: 'tail.lines.last.text == "" ? tail.lines.size - 1 : tail.lines.size'
    doc: Count of lines up to and including "%%EOF", ignoring one empty trailing line.
  eof_marker:
    value: tail.lines[eof_line_index - 1].text
    doc: Should read "%%EOF".
  startxref_value:
    value: tail.lines[eof_line_index - 2].text.to_i
    doc: Byte offset of the last cross-reference section, written on the line after "startxref".
  xref_kind:
    pos: startxref_value
    type: str
    size: 4
    encoding: ASCII
    doc: '"xref" for a classic table; otherwise startxref points at an xref stream object.'
  xref:
    pos: startxref_value
    type: xref_section
    if: xref_kind == "xref"
  xref_stream_head:
    pos: startxref_value
    type: line
    if: xref_kind != "xref"
    doc: '"N G obj" header of a cross-reference stream (PDF 1.5+); the stream itself is compressed.'
types:
  file_header:
    seq:
      - id: magic
        contents: '%PDF-'
      - id: version
        type: str
        terminator: 0x0a
        encoding: ASCII
        doc: Declared version, e.g. "1.7" (a trailing CR is kept). The catalog's /Version can raise it.
      - id: binary_marker
        type: str
        terminator: 0x0a
        encoding: ISO-8859-1
        if: next_byte == 0x25
        doc: |
          A comment line ("%" plus at least four bytes above 127) that makes
          transfer tools treat the file as binary.
    instances:
      next_byte:
        pos: _io.pos
        type: u1
  lines:
    seq:
      - id: lines
        type: line
        repeat: eos
  line:
    seq:
      - id: text
        type: str
        terminator: 0x0a
        eos-error: false
        encoding: ISO-8859-1
        doc: One line without its LF; a CR before the LF stays in the text.
  xref_section:
    doc: |
      Classic cross-reference table: the "xref" keyword, then subsections
      each starting with "first count" and holding count 20-byte entries,
      then the trailer.
    seq:
      - id: keyword
        contents: xref
      - id: keyword_eol
        type: str
        terminator: 0x0a
        encoding: ASCII
      - id: subsections
        type: xref_subsection
        repeat: until
        repeat-until: _.is_last or _io.eof
      - id: trailer
        type: trailer
        if: not _io.eof
  xref_subsection:
    seq:
      - id: first_object
        type: str
        terminator: 0x20
        encoding: ASCII
        doc: Object number of the first entry.
      - id: count
        type: str
        terminator: 0x0a
        encoding: ASCII
        doc: Number of entries (a trailing CR is kept; to_i ignores it).
      - id: entries
        type: xref_entry(first_object.to_i + _index)
        repeat: expr
        repeat-expr: count.to_i
    instances:
      next_is_trailer:
        pos: _io.pos
        type: str
        size: 7
        encoding: ASCII
        if: _io.pos + 7 <= _io.size
      is_last:
        value: next_is_trailer == "trailer"
  xref_entry:
    doc: One fixed-width 20-byte entry, "oooooooooo ggggg n" plus a 2-byte end-of-line.
    params:
      - id: object_number
        type: u4
    seq:
      - id: offset
        type: str
        size: 10
        encoding: ASCII
        doc: For "n" entries, byte offset of the object; for "f", the next free object number.
      - id: sep1
        contents: ' '
      - id: generation
        type: str
        size: 5
        encoding: ASCII
      - id: sep2
        contents: ' '
      - id: kind
        type: u1
        enum: entry_kind
      - id: eol
        size: 2
        doc: '" \n", " \r" or "\r\n".'
    instances:
      object_head:
        io: _root._io
        pos: offset.to_i
        type: line
        if: kind == entry_kind::in_use and offset.to_i < _root._io.size
        doc: First line at the object's offset; should start with "N G obj".
    enums:
      entry_kind:
        0x6e: in_use
        0x66: free
  trailer:
    seq:
      - id: keyword
        contents: trailer
      - id: dictionary
        type: line
        repeat: until
        repeat-until: '_.text.length >= 9 and _.text.substring(0, 9) == "startxref" or _io.eof'
        doc: |
          Lines of the trailer dictionary (/Size, /Root, /Info, /ID, /Prev...),
          up to and including the "startxref" line.
