meta:
  id: mkv
  title: Matroska multimedia container
  file-extension: [mkv, mka, mks, mk3d]
  xref:
    mime: video/x-matroska
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  EBML: every element is a variable-length ID (marker bits kept), a variable-length size and
  the data. The file is an EBML header element followed by one Segment element that holds
  SeekHead, Info, Tracks, Clusters, Cues and Tags. This spec reads the element tree generically;
  master elements are recognised by ID.
doc-ref: https://www.rfc-editor.org/rfc/rfc9559
seq:
  - id: elements
    type: element
    repeat: eos
types:
  vint:
    seq:
      - id: first
        type: u1
      - id: rest
        size: len - 1
    instances:
      len:
        value: 'first >= 0x80 ? 1 : first >= 0x40 ? 2 : first >= 0x20 ? 3 : first >= 0x10 ? 4 : first >= 0x08 ? 5 : first >= 0x04 ? 6 : first >= 0x02 ? 7 : 8'
      value:
        value: '(first & (0xff >> len)) * (len > 1 ? (1 << (8 * (len - 1))) : 1) + (len > 1 ? rest[0] * (len > 2 ? (1 << (8 * (len - 2))) : 1) : 0) + (len > 2 ? rest[1] * (len > 3 ? (1 << (8 * (len - 3))) : 1) : 0) + (len > 3 ? rest[2] * (len > 4 ? (1 << (8 * (len - 4))) : 1) : 0) + (len > 4 ? rest[3] * (len > 5 ? (1 << (8 * (len - 5))) : 1) : 0) + (len > 5 ? rest[4] * (len > 6 ? (1 << (8 * (len - 6))) : 1) : 0) + (len > 6 ? rest[5] * (len > 7 ? 256 : 1) : 0) + (len > 7 ? rest[6] : 0)'
  element:
    seq:
      - id: id_first
        type: u1
      - id: id_rest
        size: 'id_first >= 0x80 ? 0 : id_first >= 0x40 ? 1 : id_first >= 0x20 ? 2 : 3'
      - id: size
        type: vint
      - id: body
        size: size.value
        type:
          switch-on: is_master
          cases:
            true: master
    instances:
      id:
        value: '(id_first << (8 * id_rest.size)) + (id_rest.size > 0 ? id_rest[0] << (8 * (id_rest.size - 1)) : 0) + (id_rest.size > 1 ? id_rest[1] << (8 * (id_rest.size - 2)) : 0) + (id_rest.size > 2 ? id_rest[2] : 0)'
      is_master:
        value: 'id == 0x1a45dfa3 or id == 0x18538067 or id == 0x114d9b74 or id == 0x4dbb or id == 0x1549a966 or id == 0x1654ae6b or id == 0xae or id == 0xe0 or id == 0xe1 or id == 0x1f43b675 or id == 0xa0 or id == 0x1c53bb6b or id == 0xbb or id == 0xb7 or id == 0x1254c367 or id == 0x7373 or id == 0x63c0 or id == 0x67c8'
  master:
    seq:
      - id: children
        type: element
        repeat: eos
