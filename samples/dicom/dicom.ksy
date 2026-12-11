meta:
  id: dicom
  title: DICOM Part 10 file (explicit VR little endian)
  file-extension: [dcm, dicom]
  xref:
    mime: application/dicom
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 128-byte preamble, the prefix "DICM", then data elements: a tag (group, element), a two-letter
  value representation, a length and the value. OB, OD, OF, OL, OV, OW, SQ, SV, UC, UN, UR, UT and UV
  have two reserved bytes and a 32-bit length; the others a 16-bit length. Items and delimiters
  (group FFFE) carry no VR. This spec reads explicit VR little-endian data sets, as in the sample;
  implicit VR files (transfer syntax 1.2.840.10008.1.2) have a 32-bit length right after the tag.
doc-ref: https://dicom.nema.org/medical/dicom/current/output/html/part10.html#chapter_7
seq:
  - id: preamble
    size: 128
  - id: magic
    contents: DICM
  - id: elements
    type: data_element
    repeat: eos
types:
  data_element:
    seq:
      - id: tag_group
        type: u2
      - id: tag_elem
        type: u2
      - id: vr
        type: str
        size: 2
        encoding: ASCII
        if: not is_marker
      - id: reserved
        type: u2
        if: is_long
      - id: len_short
        type: u2
        if: not is_marker and not is_long
      - id: len_long
        type: u4
        if: is_marker or is_long
      - id: items
        type: data_element
        repeat: until
        repeat-until: _.tag_group == 0xfffe and _.tag_elem == 0xe0dd
        if: is_undefined and not is_marker
      - id: item_elements
        type: data_element
        repeat: until
        repeat-until: _.tag_group == 0xfffe and _.tag_elem == 0xe00d
        if: is_undefined and is_marker and tag_elem == 0xe000
      - id: value
        size: length
        if: not is_undefined
    instances:
      is_marker:
        value: tag_group == 0xfffe
      is_long:
        value: >-
          not is_marker and (vr == "OB" or vr == "OD" or vr == "OF" or vr == "OL" or vr == "OV"
          or vr == "OW" or vr == "SQ" or vr == "SV" or vr == "UC" or vr == "UN" or vr == "UR"
          or vr == "UT" or vr == "UV")
      length:
        value: 'is_marker or is_long ? len_long : len_short'
      is_undefined:
        value: length == 0xffffffff
