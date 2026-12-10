meta:
  id: dds
  title: DirectDraw Surface (DDS) texture
  file-extension: dds
  xref:
    mime: image/vnd-ms.dds
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  "DDS " magic, a 124-byte DDS_HEADER with a 32-byte pixel format, an optional 20-byte
  DDS_HEADER_DX10 when the FourCC is "DX10", then every surface: for each array slice and cube
  face, the mip levels from largest to smallest.
doc-ref: https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-header
seq:
  - id: magic
    contents: 'DDS '
  - id: header
    type: header
  - id: header_dx10
    type: header_dx10
    if: header.pixel_format.four_cc == 'DX10'
  - id: surfaces
    size-eos: true
types:
  header:
    seq:
      - id: size
        type: u4
        valid: 124
      - id: flags
        type: u4
      - id: height
        type: u4
      - id: width
        type: u4
      - id: pitch_or_linear_size
        type: u4
      - id: depth
        type: u4
      - id: mip_map_count
        type: u4
      - id: reserved1
        size: 44
      - id: pixel_format
        type: pixel_format
      - id: caps
        type: u4
      - id: caps2
        type: u4
      - id: caps3
        type: u4
      - id: caps4
        type: u4
      - id: reserved2
        type: u4
  pixel_format:
    seq:
      - id: size
        type: u4
      - id: flags
        type: u4
      - id: four_cc
        type: str
        size: 4
        encoding: ASCII
      - id: rgb_bit_count
        type: u4
      - id: r_mask
        type: u4
      - id: g_mask
        type: u4
      - id: b_mask
        type: u4
      - id: a_mask
        type: u4
  header_dx10:
    seq:
      - id: dxgi_format
        type: u4
      - id: resource_dimension
        type: u4
      - id: misc_flag
        type: u4
      - id: array_size
        type: u4
      - id: misc_flags2
        type: u4
