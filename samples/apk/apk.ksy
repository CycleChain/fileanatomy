meta:
  id: apk
  title: Android package (APK)
  file-extension: apk
  xref:
    mime: application/vnd.android.package-archive
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An APK is a ZIP archive (AndroidManifest.xml, classes.dex, resources.arsc, res/, lib/,
  META-INF/) with an APK Signing Block inserted right before the central directory. The block
  holds ID-value pairs: 0x7109871A for scheme v2, 0xF05368C0 for v3, 0x42726577 padding. It is
  found from the end: the end of central directory record gives the central directory offset,
  and the 16 bytes before it read "APK Sig Block 42". This description assumes no ZIP comment.
doc-ref: https://source.android.com/docs/security/features/apksigning/v2
seq:
  - id: first_local_header_magic
    contents: [0x50, 0x4b, 0x03, 0x04]
    doc: The archive starts with the first local file header, as any ZIP.
instances:
  eocd:
    pos: _io.size - 22
    type: eocd
  block_size_footer:
    pos: eocd.cd_offset - 24
    type: u8
  signing_block:
    pos: eocd.cd_offset - block_size_footer - 8
    size: block_size_footer + 8
    type: signing_block
  central_directory:
    pos: eocd.cd_offset
    size: eocd.cd_size
    type: central_directory
types:
  eocd:
    seq:
      - id: magic
        contents: [0x50, 0x4b, 0x05, 0x06]
      - id: disk
        type: u2
      - id: cd_disk
        type: u2
      - id: entries_on_disk
        type: u2
      - id: entries
        type: u2
      - id: cd_size
        type: u4
      - id: cd_offset
        type: u4
      - id: comment_length
        type: u2
  signing_block:
    seq:
      - id: size
        type: u8
      - id: pairs
        size: size - 24
        type: pairs
      - id: size_again
        type: u8
      - id: magic
        contents: 'APK Sig Block 42'
  pairs:
    seq:
      - id: pairs
        type: pair
        repeat: eos
  pair:
    seq:
      - id: length
        type: u8
      - id: id
        type: u4
      - id: value
        size: length - 4
  central_directory:
    seq:
      - id: entries
        type: cd_entry
        repeat: eos
  cd_entry:
    seq:
      - id: magic
        contents: [0x50, 0x4b, 0x01, 0x02]
      - id: fixed
        size: 24
      - id: name_length
        type: u2
      - id: extra_length
        type: u2
      - id: comment_length
        type: u2
      - id: rest
        size: 12
      - id: name
        type: str
        size: name_length
        encoding: UTF-8
      - id: extra
        size: extra_length
      - id: comment
        size: comment_length
