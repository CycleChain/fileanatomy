meta:
  id: msi
  title: Windows Installer package (MSI, Compound File Binary)
  file-extension: [msi, msp, msm]
  xref:
    mime: application/x-msi
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An MSI file is a Compound File Binary: a 512-byte header, then sectors of 512 (version 3) or
  4096 bytes (version 4). The header's DIFAT lists the FAT sectors; FAT chains link the sectors
  of the directory, the mini FAT and large streams. The directory is an array of 128-byte
  entries; the root entry's CLSID {000C1084-0000-0000-C000-000000000046} marks an MSI.
doc-ref: https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/
seq:
  - id: header
    type: header
instances:
  sector_size:
    value: 1 << header.sector_shift
  first_directory_sector:
    pos: (header.first_dir_sector + 1) * sector_size
    size: sector_size
    type: directory_sector
types:
  header:
    seq:
      - id: signature
        contents: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
      - id: clsid
        size: 16
      - id: minor_version
        type: u2
      - id: major_version
        type: u2
      - id: byte_order
        contents: [0xfe, 0xff]
      - id: sector_shift
        type: u2
      - id: mini_sector_shift
        type: u2
      - id: reserved
        size: 6
      - id: num_dir_sectors
        type: u4
      - id: num_fat_sectors
        type: u4
      - id: first_dir_sector
        type: u4
      - id: transaction_signature
        type: u4
      - id: mini_stream_cutoff
        type: u4
      - id: first_mini_fat_sector
        type: u4
      - id: num_mini_fat_sectors
        type: u4
      - id: first_difat_sector
        type: u4
      - id: num_difat_sectors
        type: u4
      - id: difat
        type: u4
        repeat: expr
        repeat-expr: 109
  directory_sector:
    seq:
      - id: entries
        type: dir_entry
        repeat: eos
  dir_entry:
    seq:
      - id: name
        size: 64
      - id: name_length
        type: u2
      - id: object_type
        type: u1
        doc: 0 unused, 1 storage, 2 stream, 5 root
      - id: color
        type: u1
      - id: left_sibling
        type: u4
      - id: right_sibling
        type: u4
      - id: child
        type: u4
      - id: clsid
        size: 16
      - id: state_bits
        type: u4
      - id: created
        type: u8
      - id: modified
        type: u8
      - id: start_sector
        type: u4
      - id: stream_size
        type: u8
