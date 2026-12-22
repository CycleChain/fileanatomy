meta:
  id: wmf
  title: Windows Metafile (WMF)
  file-extension: wmf
  xref:
    mime: image/wmf
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An optional 22-byte Aldus placeable header (key 0x9AC6CDD7), the 18-byte META_HEADER, then
  records: a 32-bit size in 16-bit words, a 16-bit function number and parameters, up to META_EOF.
doc-ref: https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-wmf/4813e7fd-52d0-4f42-965f-228c8b7488d2
seq:
  - id: placeable
    type: placeable_header
    if: has_placeable
  - id: header
    type: meta_header
  - id: records
    type: record
    repeat: until
    repeat-until: _.function == func::eof or _io.eof
instances:
  first_u4:
    pos: 0
    type: u4
  has_placeable:
    value: first_u4 == 0x9ac6cdd7
types:
  placeable_header:
    seq:
      - id: key
        contents: [0xd7, 0xcd, 0xc6, 0x9a]
      - id: handle
        type: u2
      - id: left
        type: s2
      - id: top
        type: s2
      - id: right
        type: s2
      - id: bottom
        type: s2
      - id: units_per_inch
        type: u2
      - id: reserved
        type: u4
      - id: checksum
        type: u2
  meta_header:
    seq:
      - id: type
        type: u2
      - id: header_size_words
        type: u2
      - id: version
        type: u2
      - id: size_words
        type: u4
        doc: Without the placeable header; some writers count it too.
      - id: num_objects
        type: u2
      - id: max_record_words
        type: u4
      - id: num_members
        type: u2
  record:
    seq:
      - id: size_words
        type: u4
      - id: function
        type: u2
        enum: func
      - id: params
        size: size_words * 2 - 6
enums:
  func:
    0x0000: eof
    0x0102: setbkmode
    0x0103: setmapmode
    0x012d: selectobject
    0x01f0: deleteobject
    0x0201: setbkcolor
    0x0209: settextcolor
    0x020b: setwindoworg
    0x020c: setwindowext
    0x0213: lineto
    0x0214: moveto
    0x02fa: createpenindirect
    0x02fc: createbrushindirect
    0x0324: polygon
    0x0325: polyline
    0x0418: ellipse
    0x041b: rectangle
    0x0521: textout
    0x061c: roundrect
    0x0f43: stretchdib
