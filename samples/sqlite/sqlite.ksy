meta:
  id: sqlite
  title: SQLite 3 database file
  file-extension:
    - sqlite
    - sqlite3
    - db
  xref:
    mime: application/vnd.sqlite3
  license: Apache-2.0
  endian: be
  ks-version: '0.11'
doc: |
  An SQLite 3 database is a sequence of equal-sized pages. Page 1 starts with
  a 100-byte database header; the rest of page 1 and every other page is a
  b-tree page (table or index, interior or leaf), an overflow page, a
  freelist trunk or leaf page, or a pointer-map page (auto-vacuum only).
  B-tree pages hold a small header, a cell pointer array and cells packed
  from the end of the usable area. Table cells carry a rowid and a record;
  a record is a header of serial-type varints followed by the column values.
  Payloads too large for a cell continue on a chain of overflow pages.

  This spec walks every page and parses it as a b-tree page when its type
  byte says so. Pages are not classified first, so a freelist leaf page
  that still holds an old b-tree is parsed as one too.
doc-ref: https://www.sqlite.org/fileformat.html
seq:
  - id: header
    type: database_header
instances:
  page_size:
    value: 'header.page_size_raw == 1 ? 65536 : header.page_size_raw'
    doc: Page size in bytes; the stored value 1 means 65536.
  usable_size:
    value: page_size - header.reserved_space
    doc: Page size minus the reserved bytes at the end of every page.
  num_pages:
    value: _io.size / page_size
    doc: Whole pages in the file (the header's page count may be stale).
  pages:
    pos: 0
    size: page_size
    type: page(_index + 1)
    repeat: expr
    repeat-expr: num_pages
  first_freelist_trunk:
    pos: (header.first_freelist_trunk - 1) * page_size
    size: page_size
    type: freelist_trunk_page
    if: header.first_freelist_trunk != 0 and header.first_freelist_trunk <= num_pages
types:
  database_header:
    seq:
      - id: magic
        contents: ["SQLite format 3", 0]
      - id: page_size_raw
        type: u2
        doc: Power of two from 512 to 32768, or 1 for 65536.
      - id: write_version
        type: u1
        enum: format_version
      - id: read_version
        type: u1
        enum: format_version
      - id: reserved_space
        type: u1
        doc: Bytes kept at the end of each page for extensions (encryption, checksums).
      - id: max_payload_fraction
        type: u1
        doc: Must be 64.
      - id: min_payload_fraction
        type: u1
        doc: Must be 32.
      - id: leaf_payload_fraction
        type: u1
        doc: Must be 32.
      - id: file_change_counter
        type: u4
        doc: Incremented on each committed transaction in rollback-journal mode.
      - id: database_size_pages
        type: u4
        doc: Valid only when version_valid_for equals file_change_counter.
      - id: first_freelist_trunk
        type: u4
        doc: Page number of the first freelist trunk page, 0 if none.
      - id: freelist_page_count
        type: u4
      - id: schema_cookie
        type: u4
        doc: Incremented whenever the schema changes.
      - id: schema_format
        type: u4
        doc: 1 to 4; 4 adds descending indexes and boolean constants.
      - id: default_cache_size
        type: u4
      - id: largest_root_btree_page
        type: u4
        doc: Non-zero only in auto-vacuum and incremental-vacuum databases.
      - id: text_encoding
        type: u4
        enum: text_encoding
      - id: user_version
        type: u4
        doc: PRAGMA user_version.
      - id: incremental_vacuum
        type: u4
        doc: Non-zero for incremental-vacuum mode.
      - id: application_id
        type: u4
        doc: PRAGMA application_id; identifies file formats built on SQLite.
      - id: reserved_expansion
        size: 20
        doc: Must be zero.
      - id: version_valid_for
        type: u4
        doc: Change counter value when sqlite_version last wrote the file.
      - id: sqlite_version
        type: u4
        doc: SQLITE_VERSION_NUMBER of the library that last wrote the file (X*1000000 + Y*1000 + Z).
  page:
    doc: One page; parsed as a b-tree page when its type byte is a b-tree type.
    params:
      - id: page_number
        type: u4
    instances:
      header_offset:
        value: 'page_number == 1 ? 100 : 0'
      type_byte:
        pos: header_offset
        type: u1
      is_ptrmap:
        value: _root.header.largest_root_btree_page != 0 and page_number >= 2 and (page_number - 2) % (_root.usable_size / 5 + 1) == 0
        doc: Pointer-map pages exist only in auto-vacuum databases, at page 2 and every usable_size/5 + 1 pages after.
      ptrmap:
        pos: 0
        type: ptrmap_entry
        repeat: expr
        repeat-expr: _root.usable_size / 5
        if: is_ptrmap
        doc: One entry per following page, in page order.
      btree:
        pos: header_offset
        type: btree_page
        if: not is_ptrmap and (type_byte == 2 or type_byte == 5 or type_byte == 10 or type_byte == 13)
      reserved_tail:
        pos: _root.usable_size
        size: _root.header.reserved_space
        if: _root.header.reserved_space != 0
  btree_page:
    seq:
      - id: page_type
        type: u1
        enum: btree_page_type
      - id: first_freeblock
        type: u2
        doc: Page offset of the first freeblock, 0 if none.
      - id: num_cells
        type: u2
      - id: cell_content_start
        type: u2
        doc: Page offset where the cell content area begins; 0 means 65536.
      - id: fragmented_free_bytes
        type: u1
        doc: Free bytes in holes of 1 to 3 bytes, too small to be freeblocks.
      - id: right_most_child
        type: u4
        if: is_interior
        doc: Child page holding keys larger than every cell on this page.
      - id: cell_pointers
        type: cell_pointer(page_type)
        repeat: expr
        repeat-expr: num_cells
        doc: Page offsets of the cells, in key order.
    instances:
      is_interior:
        value: page_type == btree_page_type::index_interior or page_type == btree_page_type::table_interior
      first_free:
        pos: first_freeblock
        type: freeblock
        if: first_freeblock != 0
  cell_pointer:
    params:
      - id: page_type
        type: u1
        enum: btree_page_type
    seq:
      - id: offset
        type: u2
    instances:
      cell:
        pos: offset
        type: cell(page_type)
  cell:
    params:
      - id: page_type
        type: u1
        enum: btree_page_type
    seq:
      - id: left_child
        type: u4
        if: page_type == btree_page_type::index_interior or page_type == btree_page_type::table_interior
        doc: Page holding keys less than or equal to this cell's key.
      - id: payload_size
        type: varint
        if: page_type != btree_page_type::table_interior
        doc: Total bytes of the record, overflow part included.
      - id: rowid
        type: varint
        if: is_table
        doc: 64-bit integer key of the table row.
      - id: payload
        size: local_size
        type: record
        if: has_payload and not has_overflow
      - id: payload_local
        size: local_size
        if: has_payload and has_overflow
        doc: First part of a record that continues on overflow pages.
      - id: first_overflow_page
        type: u4
        if: has_payload and has_overflow
    instances:
      is_table:
        value: page_type == btree_page_type::table_interior or page_type == btree_page_type::table_leaf
      has_payload:
        value: page_type != btree_page_type::table_interior
      total:
        value: 'has_payload ? payload_size.value : 0'
      max_local:
        value: 'page_type == btree_page_type::table_leaf ? _root.usable_size - 35 : (_root.usable_size - 12) * 64 / 255 - 23'
      min_local:
        value: (_root.usable_size - 12) * 32 / 255 - 23
      has_overflow:
        value: total > max_local
      k:
        value: 'has_overflow ? min_local + (total - min_local) % (_root.usable_size - 4) : total'
      local_size:
        value: 'has_overflow ? (k <= max_local ? k : min_local) : total'
        doc: Bytes of the payload stored in the cell itself.
      overflow:
        io: _root._io
        pos: (first_overflow_page - 1) * _root.page_size
        size: _root.page_size
        type: overflow_page
        if: has_payload and has_overflow and first_overflow_page != 0 and first_overflow_page <= _root.num_pages
  record:
    seq:
      - id: header_size
        type: varint
        doc: Size of the record header, this varint included.
      - id: serial_types
        size: header_size.value - _io.pos
        type: serial_type_list
      - id: values
        type: column(serial_types.types[_index].value)
        repeat: expr
        repeat-expr: serial_types.types.size
  serial_type_list:
    seq:
      - id: types
        type: varint
        repeat: eos
        doc: |
          0 NULL, 1-4 int of 1/2/3/4 bytes, 5 int48, 6 int64, 7 float64,
          8 constant 0, 9 constant 1, N>=12 even BLOB of (N-12)/2 bytes,
          N>=13 odd TEXT of (N-13)/2 bytes.
  column:
    params:
      - id: serial_type
        type: u8
    seq:
      - id: int_value
        type:
          switch-on: serial_type
          cases:
            1: s1
            2: s2
            4: s4
            6: s8
        if: serial_type == 1 or serial_type == 2 or serial_type == 4 or serial_type == 6
      - id: int_bytes
        size: 'serial_type == 3 ? 3 : 6'
        if: serial_type == 3 or serial_type == 5
        doc: Big-endian two's-complement 24- or 48-bit integer.
      - id: real_value
        type: f8
        if: serial_type == 7
      - id: text_value
        size: (serial_type - 13) / 2
        type: str
        encoding: UTF-8
        if: serial_type >= 13 and serial_type % 2 == 1 and _root.header.text_encoding == text_encoding::utf_8
      - id: raw_value
        size: '(serial_type - 12 - serial_type % 2) / 2'
        if: serial_type >= 12 and (serial_type % 2 == 0 or _root.header.text_encoding != text_encoding::utf_8)
        doc: BLOB bytes, or TEXT in a UTF-16 database.
  freeblock:
    seq:
      - id: next
        type: u2
        doc: Page offset of the next freeblock, 0 for the last.
      - id: size
        type: u2
        doc: Size of this freeblock, these 4 bytes included.
      - id: free_bytes
        size: 'size > 4 ? size - 4 : 0'
    instances:
      next_block:
        pos: next
        type: freeblock
        if: next > _io.pos
  overflow_page:
    seq:
      - id: next_page
        type: u4
        doc: Next overflow page, 0 for the last.
      - id: data
        size: _root.usable_size - 4
        doc: Payload continuation; the last page of a chain may be only partly used.
    instances:
      next:
        io: _root._io
        pos: (next_page - 1) * _root.page_size
        size: _root.page_size
        type: overflow_page
        if: next_page != 0 and next_page <= _root.num_pages
  ptrmap_entry:
    seq:
      - id: page_type
        type: u1
        enum: ptrmap_type
      - id: parent_page
        type: u4
        doc: Parent page number; 0 for root pages and free pages.
  freelist_trunk_page:
    seq:
      - id: next_trunk
        type: u4
        doc: Next trunk page, 0 for the last.
      - id: num_leaves
        type: u4
      - id: leaf_pages
        type: u4
        repeat: expr
        repeat-expr: num_leaves
        doc: Free pages listed by this trunk; their content is stale.
    instances:
      next:
        io: _root._io
        pos: (next_trunk - 1) * _root.page_size
        size: _root.page_size
        type: freelist_trunk_page
        if: next_trunk != 0 and next_trunk <= _root.num_pages
  varint:
    doc: |
      Big-endian base-128 integer of 1 to 9 bytes. The first 8 bytes give 7
      bits each with the high bit as a continuation flag; a 9th byte gives 8 bits.
    seq:
      - id: groups
        type: u1
        repeat: until
        repeat-until: (_ & 0x80) == 0 or _index == 8
    instances:
      len:
        value: groups.size
      v1:
        value: groups[0] & 0x7f
      v2:
        value: 'len > 1 ? v1 * 128 + (groups[1] & 0x7f) : v1'
      v3:
        value: 'len > 2 ? v2 * 128 + (groups[2] & 0x7f) : v2'
      v4:
        value: 'len > 3 ? v3 * 128 + (groups[3] & 0x7f) : v3'
      v5:
        value: 'len > 4 ? v4 * 128 + (groups[4] & 0x7f) : v4'
      v6:
        value: 'len > 5 ? v5 * 128 + (groups[5] & 0x7f) : v5'
      v7:
        value: 'len > 6 ? v6 * 128 + (groups[6] & 0x7f) : v6'
      v8:
        value: 'len > 7 ? v7 * 128 + (groups[7] & 0x7f) : v7'
      value:
        value: 'len > 8 ? v8 * 256 + groups[8] : v8'
        doc: Unsigned value; rowids above 2^53 lose precision in JavaScript.
enums:
  format_version:
    1: legacy
    2: wal
  text_encoding:
    1: utf_8
    2: utf_16le
    3: utf_16be
  ptrmap_type:
    1: root_page
    2: free_page
    3: overflow_first
    4: overflow_next
    5: btree_child
  btree_page_type:
    2: index_interior
    5: table_interior
    10: index_leaf
    13: table_leaf
