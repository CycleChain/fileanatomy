meta:
  id: heic
  title: High Efficiency Image File Format (HEIC, HEIF)
  file-extension: [heic, heif, hif]
  xref:
    mime: [image/heic, image/heif]
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  HEIF stores images as items in ISO base media file format boxes: each box is a 32-bit size, a
  4-character type and a body. meta lists the items (iinf), links them (iref), gives their
  properties (iprp) and says where their bytes are (iloc): in mdat, or in idat for small ones.
  HEIC is HEIF with images coded in HEVC.
doc-ref: https://www.iso.org/standard/83650.html
seq:
  - id: boxes
    type: box
    repeat: eos
types:
  box:
    seq:
      - id: size
        type: u4
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: body
        size: size - 8
        type:
          switch-on: type
          cases:
            '"ftyp"': ftyp
            '"meta"': full_container
            '"iref"': item_references
            '"iprp"': container
            '"ipco"': container
            '"pitm"': pitm
            '"iinf"': iinf
            '"infe"': infe
            '"iloc"': iloc
            '"ispe"': ispe
            '"irot"': irot
            '"hvcC"': hvcc
  container:
    seq:
      - id: boxes
        type: box
        repeat: eos
  full_container:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: boxes
        type: box
        repeat: eos
  ftyp:
    seq:
      - id: major_brand
        type: str
        size: 4
        encoding: ASCII
      - id: minor_version
        type: u4
      - id: compatible_brands
        type: str
        size: 4
        encoding: ASCII
        repeat: eos
  pitm:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: item_id
        type:
          switch-on: version
          cases:
            0: u2
            _: u4
  iinf:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: num_entries
        type:
          switch-on: version
          cases:
            0: u2
            _: u4
      - id: entries
        type: box
        repeat: eos
  infe:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
        doc: Bit 0 marks a hidden item, such as a tile.
      - id: item_id
        type:
          switch-on: version
          cases:
            3: u4
            _: u2
      - id: protection_index
        type: u2
      - id: item_type
        type: str
        size: 4
        encoding: ASCII
        if: version >= 2
      - id: rest
        size-eos: true
  item_references:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: references
        type: item_reference(version)
        repeat: eos
  item_reference:
    params:
      - id: version
        type: u1
    seq:
      - id: size
        type: u4
      - id: type
        type: str
        size: 4
        encoding: ASCII
      - id: from_item
        type:
          switch-on: version
          cases:
            0: u2
            _: u4
      - id: num_to_items
        type: u2
      - id: to_items
        type:
          switch-on: version
          cases:
            0: u2
            _: u4
        repeat: expr
        repeat-expr: num_to_items
  iloc:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: offset_size
        type: b4
      - id: length_size
        type: b4
      - id: base_offset_size
        type: b4
      - id: index_size
        type: b4
      - id: num_items
        type:
          switch-on: version
          cases:
            2: u4
            _: u2
      - id: items
        type: item_location
        repeat: expr
        repeat-expr: num_items
        if: offset_size == 4 and length_size == 4 and (version == 0 or index_size == 0)
  item_location:
    seq:
      - id: item_id
        type:
          switch-on: _parent.version
          cases:
            2: u4
            _: u2
      - id: construction_method
        type: u2
        if: _parent.version > 0
        doc: 0 counts from the start of the file, 1 from the idat data, 2 inside another item.
      - id: data_reference_index
        type: u2
      - id: base_offset
        size: _parent.base_offset_size
      - id: num_extents
        type: u2
      - id: extents
        type: extent
        repeat: expr
        repeat-expr: num_extents
  extent:
    seq:
      - id: offset
        type: u4
      - id: length
        type: u4
  ispe:
    seq:
      - id: version
        type: u1
      - id: flags
        type: b24
      - id: width
        type: u4
      - id: height
        type: u4
  irot:
    seq:
      - id: reserved
        type: b6
      - id: angle
        type: b2
        doc: Steps of 90 degrees anticlockwise.
  hvcc:
    seq:
      - id: configuration_version
        type: u1
      - id: profile_space
        type: b2
      - id: tier
        type: b1
      - id: profile
        type: b5
      - id: profile_compatibility
        type: u4
      - id: constraints
        size: 6
      - id: level
        type: u1
      - id: min_spatial_segmentation
        type: u2
      - id: parallelism
        type: u1
      - id: chroma_format
        type: u1
      - id: luma_depth
        type: u1
      - id: chroma_depth
        type: u1
      - id: average_frame_rate
        type: u2
      - id: constant_frame_rate
        type: b2
      - id: num_temporal_layers
        type: b3
      - id: temporal_id_nested
        type: b1
      - id: length_size_minus_one
        type: b2
      - id: num_arrays
        type: u1
      - id: arrays
        type: nal_array
        repeat: expr
        repeat-expr: num_arrays
  nal_array:
    seq:
      - id: completeness
        type: b1
      - id: reserved
        type: b1
      - id: nal_unit_type
        type: b6
      - id: num_units
        type: u2
      - id: units
        type: nal_unit
        repeat: expr
        repeat-expr: num_units
  nal_unit:
    seq:
      - id: len_unit
        type: u2
      - id: unit
        size: len_unit
