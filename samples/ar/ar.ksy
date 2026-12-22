meta:
  id: ar
  title: Unix ar archive (static library)
  file-extension:
    - a
    - lib
    - rlib
    - ar
  xref:
    mime: application/x-archive
  license: Apache-2.0
  ks-version: '0.11'
  encoding: ASCII
doc: |
  A static library is a Unix ar archive: the 8-byte signature "!<arch>\n", then members, each with a
  60-byte text header and its data, padded to an even offset with "\n". The first members are tables:
  "/" (GNU and Windows) or "__.SYMDEF" (BSD, macOS) lists the symbols with the offset of the member that
  defines each, and "//" holds names that do not fit in 16 characters. In a thin archive ("!<thin>\n")
  only the tables have data; the other headers name files outside the archive.
doc-ref:
  - https://man.freebsd.org/cgi/man.cgi?query=ar&sektion=5
  - https://learn.microsoft.com/en-us/windows/win32/debug/pe-format#archive-library-file-format
seq:
  - id: magic
    type: str
    size: 8
    valid:
      any-of: ['"!<arch>\n"', '"!<thin>\n"']
  - id: members
    type: member(_index)
    repeat: eos
instances:
  is_thin:
    value: magic == "!<thin>\n"
types:
  member:
    params:
      - id: index
        type: u4
    seq:
      - id: short_name
        type: str
        size: 16
        pad-right: 0x20
        doc: GNU names end with "/", "/<n>" is an offset into the "//" member, "#1/<n>" a BSD name of n bytes before the data.
      - id: mtime
        type: str
        size: 12
        pad-right: 0x20
        doc: Decimal seconds since 1970-01-01 UTC.
      - id: owner_id
        type: str
        size: 6
        pad-right: 0x20
      - id: group_id
        type: str
        size: 6
        pad-right: 0x20
      - id: mode
        type: str
        size: 8
        pad-right: 0x20
        doc: Octal permission bits.
      - id: size_str
        type: str
        size: 10
        pad-right: 0x20
      - id: end_marker
        contents: "`\n"
      - id: long_name
        size: len_long_name
        type: strz
        if: len_long_name > 0
      - id: data
        size: size - len_long_name
        if: has_data
        type:
          switch-on: name
          cases:
            '"/"': gnu_or_coff_symbols(index)
            '"/SYM64/"': gnu_symbols_64
            '"//"': long_names
            '"__.SYMDEF"': bsd_symbols
            '"__.SYMDEF SORTED"': bsd_symbols
            '"__.SYMDEF_64"': bsd_symbols_64
            '"__.SYMDEF_64 SORTED"': bsd_symbols_64
      - id: pad
        size: 1
        if: has_data and size % 2 == 1 and not _io.eof
        doc: One "\n" after an odd-sized member keeps headers at even offsets.
    instances:
      size:
        value: size_str.to_i
      len_long_name:
        value: 'short_name.length > 3 and short_name.substring(0, 3) == "#1/" ? short_name.substring(3, short_name.length).to_i : 0'
      name:
        value: 'len_long_name > 0 ? long_name : short_name'
      has_data:
        value: not _root.is_thin or short_name == "/" or short_name == "//" or short_name == "/SYM64/"
  gnu_or_coff_symbols:
    doc: The first "/" member is big-endian. A second one, which Windows libraries have, is little-endian.
    params:
      - id: index
        type: u4
    seq:
      - id: first
        type: gnu_symbols
        if: index == 0
      - id: second
        type: coff_symbols
        if: index > 0
  gnu_symbols:
    seq:
      - id: num_symbols
        type: u4be
      - id: ofs_members
        type: u4be
        repeat: expr
        repeat-expr: num_symbols
        doc: File offset of the header of the member that defines each symbol.
      - id: names
        type: strz
        repeat: expr
        repeat-expr: num_symbols
  gnu_symbols_64:
    seq:
      - id: num_symbols
        type: u8be
      - id: ofs_members
        type: u8be
        repeat: expr
        repeat-expr: num_symbols
      - id: names
        type: strz
        repeat: expr
        repeat-expr: num_symbols
  coff_symbols:
    seq:
      - id: num_members
        type: u4le
      - id: ofs_members
        type: u4le
        repeat: expr
        repeat-expr: num_members
      - id: num_symbols
        type: u4le
      - id: member_indexes
        type: u2le
        repeat: expr
        repeat-expr: num_symbols
        doc: Place of the member in ofs_members, counted from 1.
      - id: names
        type: strz
        repeat: expr
        repeat-expr: num_symbols
        doc: Sorted by name.
  bsd_symbols:
    doc: In the byte order of the computer that made the archive; read as little-endian here.
    seq:
      - id: len_entries
        type: u4le
      - id: entries
        type: bsd_entry
        repeat: expr
        repeat-expr: len_entries / 8
      - id: len_names
        type: u4le
      - id: names
        size: len_names
  bsd_entry:
    seq:
      - id: ofs_name
        type: u4le
        doc: Offset in names.
      - id: ofs_member
        type: u4le
        doc: File offset of the member header.
  bsd_symbols_64:
    seq:
      - id: len_entries
        type: u8le
      - id: entries
        type: bsd_entry_64
        repeat: expr
        repeat-expr: len_entries / 16
      - id: len_names
        type: u8le
      - id: names
        size: len_names
  bsd_entry_64:
    seq:
      - id: ofs_name
        type: u8le
      - id: ofs_member
        type: u8le
  long_names:
    seq:
      - id: text
        size-eos: true
        doc: GNU closes each name with "/" and a newline, Windows tools with a zero byte.
