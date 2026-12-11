meta:
  id: tiff
  title: TIFF image (and the Exif TIFF structure)
  file-extension: [tif, tiff]
  xref:
    mime: image/tiff
  license: Apache-2.0
  ks-version: '0.11'
doc: |
  An 8-byte header (byte order "II" or "MM", the number 42, the offset of IFD0), then a chain of
  image file directories. Each IFD holds 12-byte entries (tag, type, count, value or offset) and
  the offset of the next IFD; StripOffsets and StripByteCounts point to the pixel strips. Exif
  metadata in JPEG files is the same structure after "Exif\0\0". Offsets count from byte 0.
doc-ref: https://www.itu.int/itudoc/itu-t/com16/tiff-fx/docs/tiff6.pdf
seq:
  - id: byte_order
    type: u2be
    enum: byte_order
  - id: body
    type: body
types:
  body:
    meta:
      endian:
        switch-on: _root.byte_order
        cases:
          byte_order::le: le
          byte_order::be: be
    seq:
      - id: magic
        contents: [0x2a, 0]
        if: _root.byte_order == byte_order::le
      - id: magic_be
        contents: [0, 0x2a]
        if: _root.byte_order == byte_order::be
      - id: ofs_ifd0
        type: u4
    instances:
      ifd0:
        pos: ofs_ifd0
        type: ifd
    types:
      ifd:
        seq:
          - id: num_entries
            type: u2
          - id: entries
            type: entry
            repeat: expr
            repeat-expr: num_entries
          - id: ofs_next
            type: u4
        instances:
          next:
            pos: ofs_next
            type: ifd
            if: ofs_next != 0
      entry:
        seq:
          - id: tag
            type: u2
            enum: tag
          - id: field_type
            type: u2
            enum: field_type
          - id: count
            type: u4
          - id: value_or_offset
            type: u4
            doc: The value itself when it fits in 4 bytes (left-aligned), else the offset of the values.
        instances:
          type_size:
            value: |
              field_type == field_type::short or field_type == field_type::sshort ? 2 :
              field_type == field_type::long or field_type == field_type::slong or field_type == field_type::float or field_type == field_type::ifd ? 4 :
              field_type == field_type::rational or field_type == field_type::srational or field_type == field_type::double ? 8 : 1
          is_inline:
            value: type_size * count <= 4
          external:
            pos: value_or_offset
            size: type_size * count
            io: _root._io
            if: not is_inline
          sub_ifd:
            pos: value_or_offset
            type: ifd
            io: _root._io
            if: tag == tag::exif_ifd or tag == tag::gps_ifd
      # Pixel strips are not read here: StripOffsets and StripByteCounts hold one value per strip.
enums:
  byte_order:
    0x4949: le
    0x4d4d: be
  field_type:
    1: byte
    2: ascii
    3: short
    4: long
    5: rational
    6: sbyte
    7: undefined
    8: sshort
    9: slong
    10: srational
    11: float
    12: double
    13: ifd
  tag:
    0x100: image_width
    0x101: image_length
    0x102: bits_per_sample
    0x103: compression
    0x106: photometric_interpretation
    0x10e: image_description
    0x10f: make
    0x110: model
    0x111: strip_offsets
    0x112: orientation
    0x115: samples_per_pixel
    0x116: rows_per_strip
    0x117: strip_byte_counts
    0x11a: x_resolution
    0x11b: y_resolution
    0x11c: planar_configuration
    0x128: resolution_unit
    0x131: software
    0x132: date_time
    0x142: tile_width
    0x143: tile_length
    0x144: tile_offsets
    0x145: tile_byte_counts
    0x14a: sub_ifds
    0x8769: exif_ifd
    0x8825: gps_ifd
