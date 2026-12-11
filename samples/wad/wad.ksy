meta:
  id: wad
  title: Doom WAD (IWAD / PWAD)
  file-extension: [wad]
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 12-byte header ("IWAD" or "PWAD", lump count, directory offset), the lumps as plain blocks,
  and a directory of 16-byte entries (offset, size, 8-byte NUL-padded name). Size-0 entries are
  markers such as MAP01 or S_START. THINGS, LINEDEFS, VERTEXES and SECTORS hold fixed-size records.
doc-ref: https://doomwiki.org/wiki/WAD
seq:
  - id: magic
    type: str
    size: 4
    encoding: ASCII
    valid:
      any-of: ['"IWAD"', '"PWAD"']
  - id: num_lumps
    type: u4
  - id: dir_offset
    type: u4
instances:
  directory:
    pos: dir_offset
    type: entry
    repeat: expr
    repeat-expr: num_lumps
types:
  entry:
    seq:
      - id: offset
        type: u4
      - id: size
        type: u4
      - id: name
        type: strz
        size: 8
        encoding: ASCII
    instances:
      is_marker:
        value: size == 0
      body:
        io: _root._io
        pos: offset
        size: size
        type:
          switch-on: name
          cases:
            '"THINGS"': things
            '"LINEDEFS"': linedefs
            '"VERTEXES"': vertexes
            '"SECTORS"': sectors
        if: size != 0
  things:
    seq:
      - id: entries
        type: thing
        repeat: eos
  thing:
    seq:
      - id: x
        type: s2
      - id: y
        type: s2
      - id: angle
        type: s2
      - id: type
        type: u2
      - id: flags
        type: u2
  linedefs:
    seq:
      - id: entries
        type: linedef
        repeat: eos
  linedef:
    seq:
      - id: vertex_start
        type: u2
      - id: vertex_end
        type: u2
      - id: flags
        type: u2
      - id: special
        type: u2
      - id: tag
        type: u2
      - id: sidedef_right
        type: u2
      - id: sidedef_left
        type: u2
  vertexes:
    seq:
      - id: entries
        type: vertex
        repeat: eos
  vertex:
    seq:
      - id: x
        type: s2
      - id: y
        type: s2
  sectors:
    seq:
      - id: entries
        type: sector
        repeat: eos
  sector:
    seq:
      - id: floor_height
        type: s2
      - id: ceiling_height
        type: s2
      - id: floor_flat
        type: strz
        size: 8
        encoding: ASCII
      - id: ceiling_flat
        type: strz
        size: 8
        encoding: ASCII
      - id: light_level
        type: s2
      - id: special
        type: u2
      - id: tag
        type: u2
