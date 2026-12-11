meta:
  id: pud
  title: Warcraft II PUD map
  application: Warcraft II
  file-extension: pud
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A Warcraft II map is a chain of sections, each a 4-character name, a 32-bit
  little-endian length and that many bytes of data. The first section is TYPE
  with the text "WAR2 MAP". Community-documented format; undocumented bytes are
  named unknown.
doc-ref:
  - http://web.archive.org/web/20191231002028/http://cade.datamax.bg/war2x/pudspec.html
  - https://github.com/Wargus/wargus/blob/master/pud.cpp
seq:
  - id: sections
    type: section
    repeat: eos
types:
  section:
    seq:
      - id: name
        type: str
        size: 4
        encoding: ASCII
      - id: len_data
        type: u4
      - id: body
        size: len_data
        type:
          switch-on: name
          cases:
            '"TYPE"': type_section
            '"VER "': u2_value
            '"DESC"': desc_section
            '"OWNR"': per_player
            '"SIDE"': per_player
            '"ERA "': u2_value
            '"ERAX"': u2_value
            '"DIM "': dim_section
            '"UNIT"': unit_section
  type_section:
    seq:
      - id: file_type
        type: strz
        size: 10
        encoding: ASCII
      - id: unknown
        type: u2
      - id: id_tag
        type: u4
  u2_value:
    seq:
      - id: value
        type: u2
  desc_section:
    seq:
      - id: text
        type: strz
        size-eos: true
        encoding: ASCII
  per_player:
    seq:
      - id: slots
        type: u1
        repeat: eos
  dim_section:
    seq:
      - id: width
        type: u2
      - id: height
        type: u2
  unit_section:
    seq:
      - id: units
        type: unit
        repeat: eos
  unit:
    seq:
      - id: x
        type: u2
      - id: y
        type: u2
      - id: unit_type
        type: u1
      - id: owner
        type: u1
      - id: value
        type: u2
