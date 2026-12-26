meta:
  id: psd
  title: Adobe Photoshop document (PSD, PSB)
  file-extension:
    - psd
    - psb
  xref:
    mime: image/vnd.adobe.photoshop
  license: Apache-2.0
  ks-version: '0.11'
  encoding: ASCII
  endian: be
doc: |
  A 26-byte header and four sections, each after its length: colour mode data, image resources, layers
  and masks, and the merged image, which runs to the end of the file. In a PSB (version 2) the lengths
  of the layer section, of the layer info and of the channel data take 8 bytes instead of 4.
doc-ref: https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/
seq:
  - id: header
    type: header
  - id: len_color_mode_data
    type: u4
  - id: color_mode_data
    size: len_color_mode_data
    doc: The 768-byte colour table of an indexed image, or the settings of a duotone.
  - id: len_image_resources
    type: u4
  - id: image_resources
    size: len_image_resources
    type: image_resources
  - id: len_layers
    type:
      switch-on: header.version
      cases:
        2: u8
        _: u4
  - id: layers
    size: len_layers
    type: layer_section
    if: len_layers != 0
  - id: image
    type: merged_image
types:
  header:
    seq:
      - id: magic
        contents: 8BPS
      - id: version
        type: u2
        doc: 1 for PSD, 2 for PSB.
      - id: reserved
        size: 6
      - id: num_channels
        type: u2
      - id: height
        type: u4
      - id: width
        type: u4
      - id: bits_per_channel
        type: u2
      - id: color_mode
        type: u2
        enum: color_mode
  image_resources:
    seq:
      - id: blocks
        type: image_resource
        repeat: eos
  image_resource:
    seq:
      - id: signature
        size: 4
        type: str
      - id: id
        type: u2
      - id: len_name
        type: u1
      - id: name
        size: len_name
      - id: pad_name
        size: (len_name + 1) % 2
      - id: len_data
        type: u4
      - id: data
        size: len_data
      - id: pad_data
        size: len_data % 2
        if: not _io.eof
  layer_section:
    seq:
      - id: len_layer_info
        type:
          switch-on: _root.header.version
          cases:
            2: u8
            _: u4
      - id: layer_info
        size: len_layer_info
        type: layer_info
        if: len_layer_info != 0
        doc: Absent with 16 or 32 bits per channel; a block Lr16 or Lr32 among the others holds it then.
      - id: len_global_mask
        type: u4
        if: not _io.eof
      - id: global_mask
        size: len_global_mask
        if: not _io.eof
      - id: blocks
        size-eos: true
        doc: Tagged blocks of the whole document.
  layer_info:
    seq:
      - id: num_layers_raw
        type: s2
        doc: Negative when the first alpha channel of the merged image is its transparency.
      - id: records
        type: layer_record
        repeat: expr
        repeat-expr: num_layers
      - id: channel_data
        type: layer_channels(_index)
        repeat: expr
        repeat-expr: num_layers
    instances:
      num_layers:
        value: 'num_layers_raw < 0 ? -num_layers_raw : num_layers_raw'
  layer_record:
    seq:
      - id: top
        type: s4
      - id: left
        type: s4
      - id: bottom
        type: s4
      - id: right
        type: s4
      - id: num_channels
        type: u2
      - id: channels
        type: channel_info
        repeat: expr
        repeat-expr: num_channels
      - id: blend_signature
        contents: 8BIM
      - id: blend_mode
        size: 4
        type: str
      - id: opacity
        type: u1
      - id: clipping
        type: u1
      - id: flags
        type: u1
        doc: Bit 1 is set in a hidden layer.
      - id: filler
        type: u1
      - id: len_extra
        type: u4
      - id: extra
        size: len_extra
        type: layer_extra
  channel_info:
    seq:
      - id: id
        type: s2
        doc: 0, 1, 2 are colours, -1 the transparency, -2 the layer mask, -3 the real user mask.
      - id: len_data
        type:
          switch-on: _root.header.version
          cases:
            2: u8
            _: u4
  layer_extra:
    seq:
      - id: len_mask
        type: u4
      - id: mask
        size: len_mask
      - id: len_blending_ranges
        type: u4
      - id: blending_ranges
        size: len_blending_ranges
      - id: len_name
        type: u1
      - id: name
        size: len_name
      - id: pad_name
        size: (3 - len_name % 4) % 4
      - id: blocks
        type: tagged_block
        repeat: eos
  tagged_block:
    seq:
      - id: signature
        size: 4
        type: str
      - id: key
        size: 4
        type: str
      - id: len_data
        type: u4
        doc: A few keys have a length of 8 bytes in a PSB; none of them belongs to a single layer here.
      - id: data
        size: len_data
  layer_channels:
    params:
      - id: index
        type: s4
    seq:
      - id: channels
        size: _parent.records[index].channels[_index].len_data
        type: channel_data
        repeat: expr
        repeat-expr: _parent.records[index].num_channels
  channel_data:
    seq:
      - id: compression
        type: u2
        enum: compression
      - id: data
        size-eos: true
  merged_image:
    seq:
      - id: compression
        type: u2
        enum: compression
      - id: data
        size-eos: true
        doc: All rows of the first channel, then of the next. With RLE the sizes of all rows come first.
enums:
  color_mode:
    0: bitmap
    1: grayscale
    2: indexed
    3: rgb
    4: cmyk
    7: multichannel
    8: duotone
    9: lab
  compression:
    0: raw
    1: rle
    2: zip
    3: zip_prediction
