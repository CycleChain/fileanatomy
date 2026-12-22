meta:
  id: tar
  title: tar archive (POSIX ustar / pax / GNU)
  file-extension:
    - tar
  xref:
    mime: application/x-tar
  license: Apache-2.0
  endian: be
  ks-version: '0.11'
doc: |
  tar archive: a sequence of entries, each a 512-byte header followed by the
  entry's data padded with zeros to the next 512-byte boundary. Numbers in the
  header are octal ASCII terminated by NUL or space; GNU tar stores numbers
  that do not fit as base-256 (high bit of the first byte set). POSIX ustar
  headers carry the magic "ustar\0" and "00", old GNU headers "ustar  \0".
  Typeflag 'x' / 'g' entries hold PAX "length key=value\n" records, 'L' / 'K'
  entries hold a GNU long name or long link name for the next entry. Two
  blocks of zeros end the archive; the first of them ends the entry list here
  and everything after it (second zero block, record padding to 10240 bytes,
  trailing data) is kept as `trailer`.
doc-ref:
  - https://pubs.opengroup.org/onlinepubs/9699919799/utilities/pax.html#tag_20_92_13_06
  - https://www.gnu.org/software/tar/manual/html_node/Standard.html
seq:
  - id: entries
    type: entry
    repeat: until
    repeat-until: _.is_end or _io.size - _io.pos < 512
  - id: trailer
    size-eos: true
    doc: Second end-of-archive block, record padding and any trailing data.
types:
  entry:
    seq:
      - id: header
        size: 512
        type: header
      - id: sparse_maps
        type: sparse_map
        repeat: until
        repeat-until: _.is_extended == 0 or _io.size - _io.pos < 512
        if: header.type_flag == type_flag::gnu_sparse and header.is_gnu and header.gnu_sparse[113] != 0
        doc: The sparse map goes on here when byte 482 of the header is not zero; the size field does not count these blocks.
      - id: body
        size: body_size
        if: not is_end and body_size > 0
        type:
          switch-on: header.type_flag
          cases:
            'type_flag::pax_extended': pax_records
            'type_flag::pax_global': pax_records
            'type_flag::gnu_long_name': text
            'type_flag::gnu_long_link': text
      - id: block_padding
        size: padded_size - body_size
        if: not is_end and body_size > 0
        doc: Zeros up to the next 512-byte boundary.
    instances:
      is_end:
        value: header.name.length == 0 and header.checksum_str.length == 0
        doc: An all-zero block (no name, no checksum) marks the end of the archive.
      has_data:
        value: >-
          header.type_flag != type_flag::hard_link and
          header.type_flag != type_flag::symlink and
          header.type_flag != type_flag::char_device and
          header.type_flag != type_flag::block_device and
          header.type_flag != type_flag::directory and
          header.type_flag != type_flag::fifo
        doc: These types carry no data blocks whatever the size field says.
      body_size:
        value: 'has_data ? header.size : 0'
      padded_size:
        value: (body_size + 511) / 512 * 512
  sparse_map:
    seq:
      - id: entries
        size: 504
        doc: 21 pairs of offset and length, 12 octal bytes each.
      - id: is_extended
        type: u1
        doc: Not zero when another block follows.
      - id: padding
        size: 7
  header:
    seq:
      - id: name
        type: strz
        size: 100
        encoding: UTF-8
        doc: Path of the entry; with ustar the prefix field holds the leading directories.
      - id: mode_str
        type: strz
        size: 8
        encoding: ASCII
        doc: Permission bits, octal.
      - id: uid_str
        type: strz
        size: 8
        encoding: ASCII
      - id: gid_str
        type: strz
        size: 8
        encoding: ASCII
      - id: size_raw
        size: 12
        doc: Length of the data that follows, octal ASCII or GNU base-256.
      - id: mtime_str
        type: strz
        size: 12
        encoding: ASCII
        doc: Modification time, Unix seconds in octal.
      - id: checksum_str
        type: strz
        size: 8
        encoding: ASCII
        doc: Sum of all 512 header bytes, counting this field as 8 spaces; octal.
      - id: type_flag
        type: u1
        enum: type_flag
      - id: link_name
        type: strz
        size: 100
        encoding: UTF-8
        doc: Target of a hard or symbolic link.
      - id: magic
        size: 6
        doc: '"ustar\0" for POSIX ustar/pax, "ustar " for old GNU tar, zeros for V7.'
      - id: version
        size: 2
        doc: '"00" in POSIX archives, " \0" in old GNU ones.'
      - id: user_name
        type: strz
        size: 32
        encoding: UTF-8
        if: is_ustar
      - id: group_name
        type: strz
        size: 32
        encoding: UTF-8
        if: is_ustar
      - id: dev_major_str
        type: strz
        size: 8
        encoding: ASCII
        if: is_ustar
      - id: dev_minor_str
        type: strz
        size: 8
        encoding: ASCII
        if: is_ustar
      - id: prefix
        type: strz
        size: 155
        encoding: UTF-8
        if: is_posix
        doc: Leading directories of a long path; joined to the name with "/".
      - id: posix_padding
        size: 12
        if: is_posix
      - id: atime_str
        type: strz
        size: 12
        encoding: ASCII
        if: is_gnu
        doc: GNU access time, octal, usually zero.
      - id: ctime_str
        type: strz
        size: 12
        encoding: ASCII
        if: is_gnu
        doc: GNU status change time, octal, usually zero.
      - id: gnu_sparse
        size: 143
        if: is_gnu
        doc: Multi-volume offset, four sparse map entries, extension flag, real size, padding.
      - id: v7_padding
        size: 247
        if: not is_ustar
        doc: Pre-POSIX (V7) headers end at byte 257; the rest is zero.
    instances:
      is_posix:
        value: magic == [0x75, 0x73, 0x74, 0x61, 0x72, 0x00]
      is_gnu:
        value: magic == [0x75, 0x73, 0x74, 0x61, 0x72, 0x20] and version == [0x20, 0x00]
      is_ustar:
        value: is_posix or is_gnu
      is_base256:
        value: size_raw[0] & 0x80 != 0
      size_base256:
        pos: 124 + 4
        type: u8
        if: is_base256
        doc: Low 8 bytes of a GNU base-256 size.
      size_str:
        pos: 124
        type: strz
        size: 12
        encoding: ASCII
        if: not is_base256
      size:
        value: >-
          is_base256 ? size_base256 :
          (size_str.length == 0 ? 0 : size_str.to_i(8))
      mode:
        value: 'mode_str.length == 0 ? 0 : mode_str.to_i(8)'
      uid:
        value: 'uid_str.length == 0 ? 0 : uid_str.to_i(8)'
      gid:
        value: 'gid_str.length == 0 ? 0 : gid_str.to_i(8)'
      mtime:
        value: 'mtime_str.length == 0 ? 0 : mtime_str.to_i(8)'
      checksum:
        value: 'checksum_str.length == 0 ? 0 : checksum_str.to_i(8)'
  pax_records:
    seq:
      - id: records
        type: pax_record
        repeat: eos
  pax_record:
    doc: '"length key=value\n"; length counts the whole record in decimal.'
    seq:
      - id: length_str
        type: str
        terminator: 0x20
        encoding: ASCII
      - id: body
        size: length_str.to_i(10) - length_str.length - 1
        type: pax_key_value
  pax_key_value:
    seq:
      - id: key
        type: str
        terminator: 0x3d
        encoding: UTF-8
      - id: value
        type: str
        terminator: 0x0a
        eos-error: false
        encoding: UTF-8
        doc: Overrides the matching header field of the next entry (all entries for 'g').
  text:
    seq:
      - id: value
        type: strz
        size-eos: true
        encoding: UTF-8
enums:
  type_flag:
    0: regular_old
    0x30: regular
    0x31: hard_link
    0x32: symlink
    0x33: char_device
    0x34: block_device
    0x35: directory
    0x36: fifo
    0x37: contiguous
    0x44: gnu_dump_dir
    0x4b: gnu_long_link
    0x4c: gnu_long_name
    0x4d: gnu_multi_volume
    0x53: gnu_sparse
    0x56: gnu_volume_label
    0x67: pax_global
    0x78: pax_extended
