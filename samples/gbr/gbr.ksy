meta:
  id: gbr
  title: GIMP brush
  file-extension: gbr
  xref:
    mime: image/x-gimp-gbr
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  A big-endian header (size, version, width, height, bytes per pixel), for version 2 the
  "GIMP" magic and the spacing, a zero-terminated UTF-8 brush name filling the rest of the
  header, then width * height * bytes-per-pixel pixel bytes, row by row from the top.
doc-ref: https://gitlab.gnome.org/GNOME/gimp/-/blob/master/devel-docs/gbr.txt
seq:
  - id: header_size
    type: u4
  - id: version
    type: u4
  - id: width
    type: u4
  - id: height
    type: u4
  - id: bytes_per_pixel
    type: u4
  - id: magic
    contents: GIMP
    if: version != 1
  - id: spacing
    type: u4
    if: version != 1
  - id: name
    type: strz
    encoding: UTF-8
    size: 'header_size - (version == 1 ? 20 : 28)'
  - id: pixels
    size: width * height * bytes_per_pixel
