meta:
  id: jpeg
  title: JPEG (JFIF / Exif) image
  file-extension:
    - jpg
    - jpeg
    - jfif
    - jpe
  xref:
    mime: image/jpeg
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A JPEG file is a list of marker segments. Every marker is 0xFF followed by
  a code byte; extra 0xFF fill bytes may come before it. Most markers carry a
  2-byte big-endian length that counts itself but not the marker. After each
  SOS header comes entropy-coded scan data, which runs until the next marker
  that is not a stuffed FF 00 or an RST0-RST7. APP0 usually holds JFIF and
  APP1 usually holds Exif, a little TIFF file with its own byte order.
doc-ref:
  - https://www.w3.org/Graphics/JPEG/itu-t81.pdf
  - https://www.w3.org/Graphics/JPEG/jfif3.pdf
  - https://www.cipa.jp/std/documents/e/DC-008-Translation-2019-E.pdf
seq:
  - id: segments
    type: segment
    repeat: until
    repeat-until: _.marker == marker_code::eoi or _io.eof
  - id: trailing_data
    size-eos: true
    if: not _io.eof
    doc: Bytes after EOI, for example an appended MPF image or a motion-photo video.
types:
  segment:
    seq:
      - id: magic
        contents: [0xff]
      - id: codes
        type: u1
        repeat: until
        repeat-until: _ != 0xff
        doc: Optional 0xFF fill bytes, then the marker code (the last item).
      - id: length
        type: u2
        if: has_length
        doc: Segment length including these 2 bytes, excluding the marker.
      - id: body
        size: length - 2
        if: has_length
        type:
          switch-on: marker
          cases:
            'marker_code::sof0': sof
            'marker_code::sof1': sof
            'marker_code::sof2': sof
            'marker_code::sof3': sof
            'marker_code::sof5': sof
            'marker_code::sof6': sof
            'marker_code::sof7': sof
            'marker_code::sof9': sof
            'marker_code::sof10': sof
            'marker_code::sof11': sof
            'marker_code::sof13': sof
            'marker_code::sof14': sof
            'marker_code::sof15': sof
            'marker_code::dht': dht
            'marker_code::dqt': dqt
            'marker_code::sos': sos
            'marker_code::dri': dri
            'marker_code::com': com
            'marker_code::app0': app
            'marker_code::app1': app
            'marker_code::app2': app
            'marker_code::app3': app
            'marker_code::app4': app
            'marker_code::app5': app
            'marker_code::app6': app
            'marker_code::app7': app
            'marker_code::app8': app
            'marker_code::app9': app
            'marker_code::app10': app
            'marker_code::app11': app
            'marker_code::app12': app
            'marker_code::app13': app
            'marker_code::app14': app
            'marker_code::app15': app
      - id: scan_data
        type: entropy_coded_data
        if: marker == marker_code::sos
        doc: Huffman- or arithmetic-coded coefficients that follow the SOS header.
    instances:
      code:
        value: codes.last
      marker:
        value: codes.last
        enum: marker_code
      has_length:
        value: 'not (code == 0x01 or (code >= 0xd0 and code <= 0xd9))'
        doc: TEM, RST0-RST7, SOI and EOI stand alone with no length.

  entropy_coded_data:
    seq:
      - id: chunks
        type: ecs_chunk
        repeat: until
        repeat-until: _.is_marker
  ecs_chunk:
    doc: Coded bytes up to the next 0xFF, plus the FF 00 stuffing or RST marker that follows.
    seq:
      - id: data
        terminator: 0xff
        consume: false
        include: false
        eos-error: false
      - id: escape
        size: 2
        if: not is_marker
        doc: FF 00 is a literal 0xFF byte; FF D0-FF D7 are restart markers.
    instances:
      # read while the stream sits on the 0xFF, straight after `data`
      next_code:
        pos: _io.pos + 1
        type: u1
        if: _io.pos + 2 <= _io.size
      is_marker:
        value: '_io.pos + 2 > _io.size or (next_code != 0 and (next_code < 0xd0 or next_code > 0xd7))'

  sof:
    doc: Start of frame (any SOFn); image size, precision and components.
    seq:
      - id: precision
        type: u1
        doc: Bits per sample, 8 for baseline.
      - id: height
        type: u2
        doc: Number of lines; 0 means a DNL marker gives it later.
      - id: width
        type: u2
      - id: num_components
        type: u1
        doc: 1 greyscale, 3 YCbCr, 4 CMYK.
      - id: components
        type: frame_component
        repeat: expr
        repeat-expr: num_components
  frame_component:
    seq:
      - id: id
        type: u1
      - id: sampling_h
        type: b4
      - id: sampling_v
        type: b4
      - id: quant_table_id
        type: u1

  dht:
    seq:
      - id: tables
        type: huffman_table
        repeat: eos
  huffman_table:
    seq:
      - id: table_class
        type: b4
        enum: huffman_class
      - id: table_id
        type: b4
      - id: code_counts
        type: u1
        repeat: expr
        repeat-expr: 16
        doc: Number of codes of each length, 1 to 16 bits.
      - id: symbols
        size: num_symbols
        doc: Values assigned to the codes, shortest code first.
    instances:
      num_symbols:
        value: >-
          code_counts[0] + code_counts[1] + code_counts[2] + code_counts[3] +
          code_counts[4] + code_counts[5] + code_counts[6] + code_counts[7] +
          code_counts[8] + code_counts[9] + code_counts[10] + code_counts[11] +
          code_counts[12] + code_counts[13] + code_counts[14] + code_counts[15]

  dqt:
    seq:
      - id: tables
        type: quant_table
        repeat: eos
  quant_table:
    seq:
      - id: precision
        type: b4
        doc: 0 for 8-bit values, 1 for 16-bit values.
      - id: table_id
        type: b4
      - id: values
        type:
          switch-on: precision
          cases:
            0: u1
            _: u2
        repeat: expr
        repeat-expr: 64
        doc: 64 coefficients in zig-zag order.

  sos:
    seq:
      - id: num_components
        type: u1
      - id: components
        type: scan_component
        repeat: expr
        repeat-expr: num_components
      - id: spectral_start
        type: u1
      - id: spectral_end
        type: u1
        doc: 63 for a baseline scan; a narrower range means a progressive scan.
      - id: approx_high
        type: b4
      - id: approx_low
        type: b4
  scan_component:
    seq:
      - id: id
        type: u1
      - id: dc_table_id
        type: b4
      - id: ac_table_id
        type: b4

  dri:
    seq:
      - id: restart_interval
        type: u2
        doc: MCUs between RST markers; 0 turns them off.

  com:
    seq:
      - id: text
        type: str
        size-eos: true
        encoding: ISO-8859-1

  app:
    doc: Application segment; a null-terminated identifier names its content.
    seq:
      - id: identifier
        type: strz
        encoding: ISO-8859-1
        eos-error: false
      - id: data
        size-eos: true
        type:
          switch-on: identifier
          cases:
            '"JFIF"': jfif
            '"Exif"': exif

  jfif:
    seq:
      - id: version_major
        type: u1
      - id: version_minor
        type: u1
      - id: density_units
        type: u1
        enum: density_unit
      - id: density_x
        type: u2
      - id: density_y
        type: u2
      - id: thumbnail_width
        type: u1
      - id: thumbnail_height
        type: u1
      - id: thumbnail_rgb
        size: 3 * thumbnail_width * thumbnail_height
        doc: Uncompressed 24-bit RGB thumbnail.

  exif:
    seq:
      - id: pad
        type: u1
        doc: Second null after "Exif".
      - id: tiff
        type: tiff
        size-eos: true
        doc: TIFF structure; every offset inside is from its first byte.
  tiff:
    seq:
      - id: byte_order
        size: 2
        doc: II little-endian, MM big-endian.
      - id: header
        type: tiff_body
        if: byte_order == [0x49, 0x49] or byte_order == [0x4d, 0x4d]
  tiff_body:
    meta:
      endian:
        switch-on: _parent.byte_order
        cases:
          '[0x49, 0x49]': le
          '[0x4d, 0x4d]': be
    seq:
      - id: magic
        type: u2
        doc: Always 42.
      - id: ifd0_offset
        type: u4
    instances:
      ifd0:
        pos: ifd0_offset
        type: ifd(ifd0_offset)
        if: ifd0_offset >= 8 and ifd0_offset + 2 <= _io.size
    types:
      ifd:
        params:
          - id: ofs
            type: u4
        seq:
          - id: num_entries
            type: u2
          - id: entries
            type: ifd_entry
            repeat: expr
            repeat-expr: num_entries
          - id: next_ifd_offset
            type: u4
            doc: 0 ends the chain; after IFD0 it points to IFD1 (thumbnail).
        instances:
          next_ifd:
            pos: next_ifd_offset
            type: ifd(next_ifd_offset)
            if: next_ifd_offset > ofs and next_ifd_offset + 2 <= _io.size
      ifd_entry:
        seq:
          - id: tag
            type: u2
            enum: tiff_tag
          - id: field_type
            type: u2
            enum: field_type
          - id: count
            type: u4
          - id: value_or_offset
            type: u4
            doc: The value itself when it fits in 4 bytes, else an offset to it.
        instances:
          type_size:
            value: >-
              field_type == field_type::short or field_type == field_type::sshort ? 2 :
              field_type == field_type::long or field_type == field_type::slong or field_type == field_type::float ? 4 :
              field_type == field_type::rational or field_type == field_type::srational or field_type == field_type::double ? 8 :
              field_type.to_i >= 1 and field_type.to_i <= 7 ? 1 : 0
          byte_length:
            value: type_size * count
          is_inline:
            value: byte_length <= 4
          data:
            pos: value_or_offset
            size: byte_length
            if: not is_inline and value_or_offset + byte_length <= _io.size
            doc: Out-of-line value.
          sub_ifd:
            pos: value_or_offset
            type: ifd(value_or_offset)
            if: >-
              (tag == tiff_tag::exif_ifd_pointer or tag == tiff_tag::gps_info_ifd_pointer or
              tag == tiff_tag::interoperability_ifd_pointer) and
              field_type == field_type::long and value_or_offset >= 8 and
              value_or_offset + 2 <= _io.size

enums:
  marker_code:
    0x01: tem
    0xc0: sof0
    0xc1: sof1
    0xc2: sof2
    0xc3: sof3
    0xc4: dht
    0xc5: sof5
    0xc6: sof6
    0xc7: sof7
    0xc8: jpg
    0xc9: sof9
    0xca: sof10
    0xcb: sof11
    0xcc: dac
    0xcd: sof13
    0xce: sof14
    0xcf: sof15
    0xd0: rst0
    0xd1: rst1
    0xd2: rst2
    0xd3: rst3
    0xd4: rst4
    0xd5: rst5
    0xd6: rst6
    0xd7: rst7
    0xd8: soi
    0xd9: eoi
    0xda: sos
    0xdb: dqt
    0xdc: dnl
    0xdd: dri
    0xde: dhp
    0xdf: exp
    0xe0: app0
    0xe1: app1
    0xe2: app2
    0xe3: app3
    0xe4: app4
    0xe5: app5
    0xe6: app6
    0xe7: app7
    0xe8: app8
    0xe9: app9
    0xea: app10
    0xeb: app11
    0xec: app12
    0xed: app13
    0xee: app14
    0xef: app15
    0xf0: jpg0
    0xf1: jpg1
    0xf2: jpg2
    0xf3: jpg3
    0xf4: jpg4
    0xf5: jpg5
    0xf6: jpg6
    0xf7: jpg7
    0xf8: jpg8
    0xf9: jpg9
    0xfa: jpg10
    0xfb: jpg11
    0xfc: jpg12
    0xfd: jpg13
    0xfe: com
  huffman_class:
    0: dc
    1: ac
  density_unit:
    0: aspect_ratio_only
    1: dots_per_inch
    2: dots_per_cm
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
  tiff_tag:
    0x010e: image_description
    0x010f: make
    0x0110: model
    0x0112: orientation
    0x011a: x_resolution
    0x011b: y_resolution
    0x0128: resolution_unit
    0x0131: software
    0x0132: date_time
    0x013b: artist
    0x0201: jpeg_interchange_format
    0x0202: jpeg_interchange_format_length
    0x0213: y_cb_cr_positioning
    0x8298: copyright
    0x829a: exposure_time
    0x829d: f_number
    0x8769: exif_ifd_pointer
    0x8825: gps_info_ifd_pointer
    0x8827: iso_speed_ratings
    0x9000: exif_version
    0x9003: date_time_original
    0x9004: date_time_digitized
    0x920a: focal_length
    0x927c: maker_note
    0x9286: user_comment
    0xa000: flashpix_version
    0xa001: color_space
    0xa002: pixel_x_dimension
    0xa003: pixel_y_dimension
    0xa005: interoperability_ifd_pointer
