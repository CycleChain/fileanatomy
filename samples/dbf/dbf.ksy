meta:
  id: dbf
  title: dBASE / FoxPro DBF table
  file-extension: dbf
  xref:
    mime: application/x-dbf
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 32-byte header, one 32-byte descriptor per column ended by 0x0D, a 263-byte database
  backlink in Visual FoxPro tables, then fixed-length records that each start with a
  deletion flag (space or *), and usually a 0x1A end-of-file marker.
doc-ref: https://www.clicketyclick.dk/databases/xbase/format/dbf.html
seq:
  - id: header
    type: header
  - id: columns
    type: column
    repeat: expr
    repeat-expr: num_columns
  - id: terminator
    contents: [0x0d]
  - id: backlink
    size: 263
    if: is_vfp
  - id: records
    type: record
    repeat: expr
    repeat-expr: header.num_records
  - id: eof_marker
    type: u1
    if: not _io.eof
instances:
  is_vfp:
    value: header.version >= 0x30 and header.version <= 0x32
  num_columns:
    value: '(header.header_len - 33 - (is_vfp ? 263 : 0)) / 32'
types:
  header:
    seq:
      - id: version
        type: u1
      - id: year
        type: u1
        doc: The year minus 1900, or only its last two digits; a value below 80 means 20xx.
      - id: month
        type: u1
      - id: day
        type: u1
      - id: num_records
        type: u4
      - id: header_len
        type: u2
      - id: record_len
        type: u2
      - id: reserved1
        size: 2
      - id: incomplete_transaction
        type: u1
      - id: encryption
        type: u1
      - id: multi_user
        size: 12
      - id: table_flags
        type: u1
      - id: language_driver
        type: u1
        doc: Code page of the text, such as 0x03 for Windows 1252 or 0xc9 for Windows 1251; 0 when not set.
      - id: reserved2
        size: 2
    instances:
      has_memo:
        value: version != 0xfb and (version & 0x80) != 0
  column:
    seq:
      - id: name
        type: strz
        size: 11
        encoding: ISO-8859-1
        doc: In the code page that language_driver names; names are ASCII in most tables.
      - id: type
        type: str
        size: 1
        encoding: ASCII
      - id: address
        type: u4
      - id: length
        type: u1
      - id: decimals
        type: u1
      - id: reserved
        size: 14
  record:
    seq:
      - id: deletion_flag
        type: u1
      - id: data
        size: _root.header.record_len - 1
    instances:
      is_deleted:
        value: deletion_flag == 0x2a
