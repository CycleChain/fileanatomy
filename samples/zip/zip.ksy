meta:
  id: zip
  title: ZIP archive
  file-extension:
    - zip
    - jar
    - apk
    - docx
    - xlsx
    - pptx
    - epub
    - odt
  xref:
    mime: application/zip
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  ZIP archive as described by PKWARE's APPNOTE. The file is read front to back
  as a list of "PK" records: local file headers (each followed by its name,
  extra field and file data), optional data descriptors, central directory
  entries, ZIP64 end records and the end of central directory record (EOCD).
  Each central directory entry also exposes the local header it points to.
  All integers are little-endian.
doc-ref: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
seq:
  - id: sections
    type: pk_section
    repeat: eos
types:
  pk_section:
    seq:
      - id: magic
        contents: 'PK'
      - id: section_type
        type: u2
        enum: section_types
        doc: Second half of the 4-byte signature (0x04034B50 and friends).
      - id: body
        type:
          switch-on: section_type
          cases:
            'section_types::local_file': local_file
            'section_types::central_dir_entry': central_dir_entry
            'section_types::end_of_central_dir': end_of_central_dir
            'section_types::data_descriptor': data_descriptor
            'section_types::zip64_end_of_central_dir': zip64_end_of_central_dir
            'section_types::zip64_end_of_central_dir_locator': zip64_locator
            'section_types::digital_signature': digital_signature
            _: unknown_section
  local_file:
    doc: Local file header (PK 03 04) followed by the file's name, extra field and data.
    seq:
      - id: header
        type: local_file_header
      - id: body
        size: header.len_body_compressed
        doc: |
          File data, compressed with header.compression_method. When flag bit 3
          is set the sizes here are usually 0 and the real ones follow in a
          data descriptor; such entries cannot be walked sequentially.
  local_file_header:
    seq:
      - id: version_needed
        type: u2
        doc: Minimum ZIP spec version needed to extract (major*10 + minor).
      - id: flags
        type: gp_flags
      - id: compression_method
        type: u2
        enum: compression
      - id: last_modified
        type: dos_datetime
      - id: crc32
        type: u4
        doc: CRC-32 of the uncompressed data.
      - id: len_body_compressed
        type: u4
      - id: len_body_uncompressed
        type: u4
      - id: len_file_name
        type: u2
      - id: len_extra
        type: u2
      - id: file_name
        type: str
        size: len_file_name
        encoding: UTF-8
        doc: UTF-8 when flag bit 11 is set, otherwise IBM437 by the spec.
      - id: extra
        type: extras
        size: len_extra
  data_descriptor:
    doc: |
      Data descriptor with its optional signature (PK 07 08), written after the
      file data when flag bit 3 is set. ZIP64 archives use 8-byte sizes here.
    seq:
      - id: crc32
        type: u4
      - id: len_body_compressed
        type: u4
      - id: len_body_uncompressed
        type: u4
  central_dir_entry:
    doc: Central directory file header (PK 01 02). Archivers read the file list from here.
    seq:
      - id: version_made_by
        type: u1
        doc: ZIP spec version of the creating tool (major*10 + minor).
      - id: os_made_by
        type: u1
        enum: host_os
      - id: version_needed
        type: u2
      - id: flags
        type: gp_flags
      - id: compression_method
        type: u2
        enum: compression
      - id: last_modified
        type: dos_datetime
      - id: crc32
        type: u4
      - id: len_body_compressed
        type: u4
      - id: len_body_uncompressed
        type: u4
      - id: len_file_name
        type: u2
      - id: len_extra
        type: u2
      - id: len_comment
        type: u2
      - id: disk_number_start
        type: u2
      - id: internal_attrs
        type: u2
        doc: Bit 0 set means the file is probably text.
      - id: external_attrs
        type: u4
        doc: Host-specific. On Unix the high 16 bits are the file mode.
      - id: ofs_local_header
        type: u4
        doc: Offset of this entry's local file header from the start of the archive (0xFFFFFFFF means ZIP64).
      - id: file_name
        type: str
        size: len_file_name
        encoding: UTF-8
      - id: extra
        type: extras
        size: len_extra
      - id: comment
        type: str
        size: len_comment
        encoding: UTF-8
    instances:
      unix_mode:
        value: (external_attrs >> 16) & 0xffff
        doc: Unix st_mode (type and permission bits) when os_made_by is unix.
      local_header:
        io: _root._io
        pos: ofs_local_header + 4
        type: local_file
        if: ofs_local_header != 0xffffffff
        doc: The local file header (after its 4-byte signature) this entry points to.
  end_of_central_dir:
    doc: End of central directory record (PK 05 06). Readers search backwards from the end for it.
    seq:
      - id: disk_number
        type: u2
      - id: disk_of_central_dir
        type: u2
      - id: num_entries_on_disk
        type: u2
      - id: num_entries_total
        type: u2
      - id: len_central_dir
        type: u4
      - id: ofs_central_dir
        type: u4
        doc: 0xFFFFFFFF means the real value is in the ZIP64 end record.
      - id: len_comment
        type: u2
      - id: comment
        type: str
        size: len_comment
        encoding: UTF-8
  zip64_end_of_central_dir:
    doc: ZIP64 end of central directory record (PK 06 06).
    seq:
      - id: len_record
        type: u8
        doc: Size of the rest of this record (after this field).
      - id: record
        type: zip64_eocd_body
        size: len_record
  zip64_eocd_body:
    seq:
      - id: version_made_by
        type: u2
      - id: version_needed
        type: u2
      - id: disk_number
        type: u4
      - id: disk_of_central_dir
        type: u4
      - id: num_entries_on_disk
        type: u8
      - id: num_entries_total
        type: u8
      - id: len_central_dir
        type: u8
      - id: ofs_central_dir
        type: u8
      - id: extensible_data
        size-eos: true
  zip64_locator:
    doc: ZIP64 end of central directory locator (PK 06 07).
    seq:
      - id: disk_of_zip64_eocd
        type: u4
      - id: ofs_zip64_eocd
        type: u8
      - id: num_disks
        type: u4
  digital_signature:
    doc: Central directory digital signature (PK 05 05).
    seq:
      - id: len_data
        type: u2
      - id: data
        size: len_data
  unknown_section:
    doc: Unrecognised signature; the rest of the file is kept as raw bytes.
    seq:
      - id: rest
        size-eos: true
  gp_flags:
    doc: General purpose bit flags (16 bits, little-endian, so bit 0 is the low bit of the first byte).
    seq:
      - id: encrypted
        type: b1le
        doc: Bit 0.
      - id: deflate_mode
        type: b2le
        doc: Bits 1-2, compression options (e.g. deflate level).
      - id: has_data_descriptor
        type: b1le
        doc: Bit 3, CRC and sizes are zero here and follow the data.
      - id: reserved_4
        type: b1le
      - id: compressed_patched
        type: b1le
      - id: strong_encrypt
        type: b1le
      - id: reserved_7_10
        type: b4le
      - id: utf8_names
        type: b1le
        doc: Bit 11, name and comment are UTF-8.
      - id: reserved_12
        type: b1le
      - id: mask_header_values
        type: b1le
      - id: reserved_14_15
        type: b2le
  dos_datetime:
    doc: MS-DOS time then date, 2 bytes each.
    seq:
      - id: time
        type: u2
      - id: date
        type: u2
    instances:
      second:
        value: (time & 0x1f) * 2
      minute:
        value: (time >> 5) & 0x3f
      hour:
        value: (time >> 11) & 0x1f
      day:
        value: date & 0x1f
      month:
        value: (date >> 5) & 0xf
      year:
        value: ((date >> 9) & 0x7f) + 1980
  extras:
    seq:
      - id: entries
        type: extra_field
        repeat: eos
  extra_field:
    doc: One tag-length record of the extra field.
    seq:
      - id: header_id
        type: u2
        enum: extra_codes
      - id: len_body
        type: u2
      - id: body
        size: len_body
        type:
          switch-on: header_id
          cases:
            'extra_codes::extended_timestamp': extra_extended_timestamp
            'extra_codes::infozip_unix_new': extra_infozip_unix_new
            'extra_codes::ntfs': extra_ntfs
  extra_extended_timestamp:
    doc: Extended timestamp (0x5455). Unix seconds; the local header has all flagged times, the central one only mtime.
    seq:
      - id: flags
        type: u1
        doc: Bit 0 mtime, bit 1 atime, bit 2 ctime present.
      - id: times
        type: u4
        repeat: eos
  extra_infozip_unix_new:
    doc: Info-ZIP Unix UID/GID (0x7875).
    seq:
      - id: version
        type: u1
      - id: len_uid
        type: u1
      - id: uid
        size: len_uid
      - id: len_gid
        type: u1
      - id: gid
        size: len_gid
  extra_ntfs:
    doc: NTFS times (0x000A), as tagged attributes.
    seq:
      - id: reserved
        type: u4
      - id: attributes
        type: ntfs_attribute
        repeat: eos
  ntfs_attribute:
    seq:
      - id: tag
        type: u2
        doc: 1 means mtime, atime, ctime as 64-bit FILETIMEs.
      - id: len_body
        type: u2
      - id: body
        size: len_body
enums:
  section_types:
    0x0201: central_dir_entry
    0x0403: local_file
    0x0505: digital_signature
    0x0606: zip64_end_of_central_dir
    0x0706: zip64_end_of_central_dir_locator
    0x0605: end_of_central_dir
    0x0807: data_descriptor
  compression:
    0: none
    1: shrunk
    2: reduced_1
    3: reduced_2
    4: reduced_3
    5: reduced_4
    6: imploded
    8: deflated
    9: deflate64
    10: pkware_dcl_imploded
    12: bzip2
    14: lzma
    18: ibm_terse
    19: ibm_lz77_z
    20: zstd_deprecated
    93: zstd
    94: mp3
    95: xz
    96: jpeg
    97: wavpack
    98: ppmd
    99: aex_encryption_marker
  host_os:
    0: ms_dos
    1: amiga
    2: openvms
    3: unix
    4: vm_cms
    5: atari_st
    6: os2_hpfs
    7: macintosh
    8: z_system
    9: cp_m
    10: ntfs
    11: mvs
    12: vse
    13: acorn_risc
    14: vfat
    15: alternate_mvs
    16: beos
    17: tandem
    18: os_400
    19: os_x
  extra_codes:
    0x0001: zip64
    0x0007: av_info
    0x0009: os2
    0x000a: ntfs
    0x000c: openvms
    0x000d: pkware_unix
    0x0017: strong_encryption
    0x5455: extended_timestamp
    0x5855: infozip_unix
    0x6375: infozip_unicode_comment
    0x7075: infozip_unicode_path
    0x7875: infozip_unix_new
    0x9901: aex_encryption
    0xcafe: jar_marker
